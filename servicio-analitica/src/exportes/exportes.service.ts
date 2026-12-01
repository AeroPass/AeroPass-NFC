import {
  BadRequestException,
  GoneException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { DataSource } from 'typeorm';
import {
  COLUMNAS_DETALLE as SQL_COLUMNAS_DETALLE,
  CONDICION_VISIBLE,
  condicionesHechos,
  FROM_HECHOS_VISIBLES,
  resolverRango,
  sqlEstadisticasEstudiantes,
  type Rango,
} from '../analitica/consultas';
import { calcularMetricas, conteosDesdeFila, evaluarRiesgo } from '../analitica/metricas';
import { docenteDeAlcance, type UsuarioAutenticado } from '../auth/usuario-autenticado';
import { fechaEnZona } from '../comun/fechas';
import { ProgramadorService } from '../comun/programador.service';
import { numero } from '../comun/sql';
import { CONFIGURACION, type ConfiguracionAnalitica } from '../config/configuracion';
import { COLUMNAS_DETALLE, COLUMNAS_ESTUDIANTES } from './columnas';
import { escritorCsv, escritorPdf, type EscritorExporte } from './escritores';
import type { CrearExporteDto, FormatoExporte, TipoExporte } from './exportes.dto';

type Fila = Record<string, unknown>;

interface FiltrosGuardados extends Omit<CrearExporteDto, 'tipo' | 'formato'> {
  rango: Rango;
}

const LOTE_EXPORTE = 2000;
const MINUTOS_PROCESANDO_MAX = 30;

/**
 * Exportaciones en segundo plano: la petición solo encola; un trabajador
 * genera el archivo por lotes (sin límite de filas en CSV) y lo deja listo
 * para descargar durante EXPORTES_HORAS_EXPIRACION horas.
 */
@Injectable()
export class ExportesService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ExportesService.name);
  private readonly directorio: string;

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    @Inject(CONFIGURACION) private readonly config: ConfiguracionAnalitica,
    private readonly programador: ProgramadorService,
  ) {
    this.directorio = resolve(config.exportes.directorio);
  }

  async onApplicationBootstrap(): Promise<void> {
    await mkdir(this.directorio, { recursive: true });
    if (!this.config.aplicacion.tareasHabilitadas) return;
    this.programador.cadaIntervalo('exportes', this.config.tareas.intervaloExportesSegundos * 1000, () =>
      this.procesarPendientes(),
    );
    this.programador.cadaIntervalo('exportes-limpieza', 10 * 60_000, () => this.limpiar());
  }

  // ---------------------------------------------------------------- API

  async crear(dto: CrearExporteDto, usuario: UsuarioAutenticado) {
    const docente = docenteDeAlcance(usuario);
    const hoy = fechaEnZona(this.config.reglas.zonaHoraria);
    const rango = resolverRango(dto, hoy, this.config.reglas.diasConsultaPorDefecto, dto.tipo === 'detalle');
    const { tipo, formato, ...resto } = dto;
    const filtros: FiltrosGuardados = { ...resto, rango };

    if (formato === 'pdf') {
      const filas = await this.contarFilas(tipo, filtros, docente);
      if (filas > this.config.exportes.pdfMaxFilas) {
        throw new BadRequestException(
          `El PDF tendría ${filas} filas (máximo ${this.config.exportes.pdfMaxFilas}). Use CSV o acote los filtros.`,
        );
      }
    }

    const id = randomUUID();
    await this.ds.query(
      `INSERT INTO exportacion (id, estado, tipo, formato, filtros, usuario_id, docente_id, creado_en)
       VALUES (?, 'PENDIENTE', ?, ?, ?, ?, ?, NOW(3))`,
      [id, tipo, formato, JSON.stringify(filtros), usuario.id, docente],
    );
    return this.obtener(id, usuario);
  }

  async listar(usuario: UsuarioAutenticado) {
    const filas = (await this.ds.query(
      `SELECT * FROM exportacion WHERE usuario_id = ? ORDER BY creado_en DESC LIMIT 50`,
      [usuario.id],
    )) as Fila[];
    return filas.map((f) => this.formatear(f));
  }

  async obtener(id: string, usuario: UsuarioAutenticado) {
    return this.formatear(await this.buscarPropia(id, usuario));
  }

  async archivoParaDescarga(id: string, usuario: UsuarioAutenticado) {
    const fila = await this.buscarPropia(id, usuario);
    if (fila.estado === 'EXPIRADA') throw new GoneException('La exportación expiró; solicítela de nuevo.');
    if (fila.estado !== 'LISTA' || !fila.archivo) {
      throw new NotFoundException(`La exportación aún no está lista (estado ${String(fila.estado)}).`);
    }
    const ruta = join(this.directorio, String(fila.archivo));
    await stat(ruta).catch(() => {
      throw new GoneException('El archivo ya no está disponible; solicite la exportación de nuevo.');
    });
    const formato = fila.formato as FormatoExporte;
    return {
      ruta,
      nombre: `asistencia-${String(fila.tipo)}-${String(fila.creado_en).slice(0, 10)}.${formato}`,
      tipoContenido: formato === 'pdf' ? 'application/pdf' : 'text/csv; charset=utf-8',
    };
  }

  private async buscarPropia(id: string, usuario: UsuarioAutenticado): Promise<Fila> {
    const [fila] = (await this.ds.query('SELECT * FROM exportacion WHERE id = ? AND usuario_id = ?', [
      id,
      usuario.id,
    ])) as Fila[];
    if (!fila) throw new NotFoundException('La exportación no existe.');
    return fila;
  }

  // ---------------------------------------------------------------- trabajador

  /** Toma pendientes de a uno con SKIP LOCKED: varias réplicas reparten el trabajo. */
  async procesarPendientes(maximo = 5): Promise<number> {
    let procesadas = 0;
    while (procesadas < maximo) {
      const trabajo = await this.ds.transaction(async (gestor) => {
        const [fila] = (await gestor.query(
          `SELECT * FROM exportacion WHERE estado = 'PENDIENTE'
           ORDER BY creado_en LIMIT 1 FOR UPDATE SKIP LOCKED`,
        )) as Fila[];
        if (!fila) return null;
        await gestor.query(`UPDATE exportacion SET estado = 'PROCESANDO', iniciado_en = NOW(3) WHERE id = ?`, [
          fila.id,
        ]);
        return fila;
      });
      if (!trabajo) break;
      await this.generar(trabajo);
      procesadas += 1;
    }
    return procesadas;
  }

  private async generar(trabajo: Fila): Promise<void> {
    const id = String(trabajo.id);
    const tipo = trabajo.tipo as TipoExporte;
    const formato = trabajo.formato as FormatoExporte;
    const filtros = (typeof trabajo.filtros === 'string' ? JSON.parse(trabajo.filtros) : trabajo.filtros) as FiltrosGuardados;
    const docente = trabajo.docente_id === null ? null : numero(trabajo.docente_id);
    const archivo = `${id}.${formato}`;
    const ruta = join(this.directorio, archivo);

    try {
      const columnas = tipo === 'detalle' ? COLUMNAS_DETALLE : COLUMNAS_ESTUDIANTES;
      const titulo = tipo === 'detalle' ? 'Reporte detallado de asistencia' : 'Asistencia por estudiante y materia';
      const escritor: EscritorExporte =
        formato === 'csv' ? escritorCsv(ruta, columnas) : escritorPdf(ruta, titulo, this.describir(filtros), columnas);

      const filas =
        tipo === 'detalle'
          ? await this.escribirDetalle(escritor, filtros, docente)
          : await this.escribirEstudiantes(escritor, filtros, docente);
      await escritor.cerrar();

      await this.ds.query(
        `UPDATE exportacion
         SET estado = 'LISTA', archivo = ?, filas = ?, finalizado_en = NOW(3),
             expira_en = NOW(3) + INTERVAL ? HOUR, error = NULL
         WHERE id = ?`,
        [archivo, filas, this.config.exportes.horasExpiracion, id],
      );
      this.logger.log(`Exportación ${id} lista (${tipo}/${formato}, ${filas} filas).`);
    } catch (error) {
      await rm(ruta, { force: true }).catch(() => undefined);
      await this.ds.query(
        `UPDATE exportacion SET estado = 'ERROR', error = ?, finalizado_en = NOW(3) WHERE id = ?`,
        [String(error instanceof Error ? error.message : error).slice(0, 500), id],
      );
      this.logger.error(`Falló la exportación ${id}.`, error instanceof Error ? error.stack : String(error));
    }
  }

  private condicionesDetalle(filtros: FiltrosGuardados, docente: number | null) {
    const c = condicionesHechos(filtros, filtros.rango, docente).agregar(CONDICION_VISIBLE);
    c.agregarSi(filtros.estado, 'f.estado = ?', filtros.estado);
    return c;
  }

  private async escribirDetalle(escritor: EscritorExporte, filtros: FiltrosGuardados, docente: number | null) {
    const condiciones = this.condicionesDetalle(filtros, docente);
    let cursor: [string, number, number] = ['1000-01-01', 0, 0];
    let total = 0;
    // Paginación por clave (no OFFSET): cada lote cuesta lo mismo aunque haya millones de filas.
    for (;;) {
      const filas = (await this.ds.query(
        `SELECT ${SQL_COLUMNAS_DETALLE} ${FROM_HECHOS_VISIBLES}
         WHERE ${condiciones.sql()} AND (f.fecha_clase, f.horario_id, f.estudiante_id) > (?, ?, ?)
         ORDER BY f.fecha_clase, f.horario_id, f.estudiante_id
         LIMIT ?`,
        [...condiciones.parametros, ...cursor, LOTE_EXPORTE],
      )) as Fila[];
      if (!filas.length) break;
      await escritor.escribir(filas);
      total += filas.length;
      const ultima = filas[filas.length - 1];
      cursor = [String(ultima.fecha_clase), numero(ultima.horario_id), numero(ultima.estudiante_id)];
      if (filas.length < LOTE_EXPORTE) break;
    }
    if (!total) await escritor.escribir([]);
    return total;
  }

  private async escribirEstudiantes(escritor: EscritorExporte, filtros: FiltrosGuardados, docente: number | null) {
    const condiciones = condicionesHechos(filtros, filtros.rango, docente);
    const filas = (await this.ds.query(
      `SELECT r.*, e.codigo, e.nombre_completo
       FROM (${sqlEstadisticasEstudiantes(condiciones.sql())}) r
       INNER JOIN dim_estudiante e ON e.estudiante_id = r.estudiante_id
       ORDER BY r.grupo_codigo, r.materia, e.nombre_completo`,
      condiciones.parametros,
    )) as Fila[];
    const { umbralFallasPorcentaje, rachaAlerta } = this.config.reglas;
    const enriquecidas = filas.map((f) => {
      const metricas = calcularMetricas(conteosDesdeFila(f));
      return {
        ...f,
        porcentaje_asistencia: metricas.porcentajeAsistencia,
        porcentaje_ausencias: metricas.porcentajeAusencias,
        en_riesgo: evaluarRiesgo(metricas.porcentajeAusencias, numero(f.racha_actual), umbralFallasPorcentaje, rachaAlerta)
          .enRiesgo,
      };
    });
    await escritor.escribir(enriquecidas);
    return enriquecidas.length;
  }

  private async contarFilas(tipo: TipoExporte, filtros: FiltrosGuardados, docente: number | null): Promise<number> {
    if (tipo === 'detalle') {
      const condiciones = this.condicionesDetalle(filtros, docente);
      const [{ total }] = (await this.ds.query(
        `SELECT COUNT(*) AS total ${FROM_HECHOS_VISIBLES} WHERE ${condiciones.sql()}`,
        condiciones.parametros,
      )) as Array<{ total: unknown }>;
      return numero(total);
    }
    const condiciones = condicionesHechos(filtros, filtros.rango, docente);
    const [{ total }] = (await this.ds.query(
      `SELECT COUNT(*) AS total FROM (${sqlEstadisticasEstudiantes(condiciones.sql())}) r`,
      condiciones.parametros,
    )) as Array<{ total: unknown }>;
    return numero(total);
  }

  /** Borra archivos vencidos y reencola trabajos que quedaron colgados por un reinicio. */
  async limpiar(): Promise<void> {
    const vencidas = (await this.ds.query(
      `SELECT id, archivo FROM exportacion WHERE estado = 'LISTA' AND expira_en < NOW(3) LIMIT 500`,
    )) as Fila[];
    for (const fila of vencidas) {
      if (fila.archivo) await rm(join(this.directorio, String(fila.archivo)), { force: true });
      await this.ds.query(`UPDATE exportacion SET estado = 'EXPIRADA', archivo = NULL WHERE id = ?`, [fila.id]);
    }
    await this.ds.query(
      `UPDATE exportacion SET estado = 'PENDIENTE', iniciado_en = NULL
       WHERE estado = 'PROCESANDO' AND iniciado_en < NOW(3) - INTERVAL ? MINUTE`,
      [MINUTOS_PROCESANDO_MAX],
    );
  }

  private describir(filtros: FiltrosGuardados): string {
    const partes: string[] = [];
    if (filtros.rango.desde || filtros.rango.hasta) {
      partes.push(`Del ${filtros.rango.desde ?? 'inicio'} al ${filtros.rango.hasta ?? 'hoy'}`);
    }
    for (const [clave, etiqueta] of [
      ['periodoId', 'periodo'],
      ['carreraId', 'carrera'],
      ['semestreId', 'semestre'],
      ['grupoId', 'grupo'],
      ['materiaId', 'materia'],
      ['docenteId', 'docente'],
      ['estudianteId', 'estudiante'],
      ['estado', 'estado'],
    ] as const) {
      if (filtros[clave] !== undefined) partes.push(`${etiqueta} ${String(filtros[clave])}`);
    }
    partes.push(`Generado ${fechaEnZona(this.config.reglas.zonaHoraria)}`);
    return partes.join(' · ');
  }

  private formatear(f: Fila) {
    return {
      id: f.id,
      estado: f.estado,
      tipo: f.tipo,
      formato: f.formato,
      filtros: typeof f.filtros === 'string' ? JSON.parse(f.filtros) : f.filtros,
      filas: f.filas === null ? null : numero(f.filas),
      error: f.error ?? null,
      creadoEn: f.creado_en,
      finalizadoEn: f.finalizado_en ?? null,
      expiraEn: f.expira_en ?? null,
    };
  }
}

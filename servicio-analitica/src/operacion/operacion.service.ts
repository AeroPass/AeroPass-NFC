import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { resolverRango } from '../analitica/consultas';
import { porcentaje } from '../analitica/metricas';
import { BloqueoService } from '../comun/bloqueo.service';
import { EstadoSincronizacionService } from '../comun/estado-sincronizacion.service';
import { diferenciaDias, esFechaIso, fechaEnZona } from '../comun/fechas';
import { numero, numeroONulo } from '../comun/sql';
import { CONFIGURACION, type ConfiguracionAnalitica } from '../config/configuracion';
import { ConciliacionService } from '../conciliacion/conciliacion.service';
import { AsistenciasService, CLAVE_MARCA_ASISTENCIAS } from '../ingesta/asistencias.service';
import { CatalogosService } from '../ingesta/catalogos.service';
import { CierreService } from '../sesiones/cierre.service';
import { BLOQUEO_HECHOS } from '../tareas/tareas.service';

type Fila = Record<string, unknown>;
export const MAX_DIAS_RECALCULO = 120;

@Injectable()
export class OperacionService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    @Inject(CONFIGURACION) private readonly config: ConfiguracionAnalitica,
    private readonly bloqueo: BloqueoService,
    private readonly estado: EstadoSincronizacionService,
    private readonly catalogos: CatalogosService,
    private readonly asistencias: AsistenciasService,
    private readonly cierre: CierreService,
    private readonly conciliacion: ConciliacionService,
  ) {}

  async dispositivos(desde?: string, hasta?: string) {
    const rango = resolverRango(
      { desde, hasta },
      fechaEnZona(this.config.reglas.zonaHoraria),
      this.config.reglas.diasConsultaPorDefecto,
    );
    const parametros = [rango.desde, rango.hasta];

    const porDispositivo = (await this.ds.query(
      `SELECT d.dispositivo_id, d.codigo, d.nombre, d.ubicacion, d.estado,
              COALESCE(l.lecturas, 0) AS lecturas, COALESCE(l.dias_activos, 0) AS dias_activos,
              COALESCE(l.salones, 0) AS salones, l.ultima_lectura
       FROM dim_dispositivo d
       LEFT JOIN (
         SELECT f.dispositivo_id, COUNT(*) AS lecturas, COUNT(DISTINCT f.fecha_clase) AS dias_activos,
                COUNT(DISTINCT h.salon_id) AS salones, MAX(f.hora_registro) AS ultima_lectura
         FROM hecho_asistencia_sesion f
         INNER JOIN dim_horario h ON h.horario_id = f.horario_id
         WHERE f.fuente = 'NFC' AND f.dispositivo_id IS NOT NULL AND f.fecha_clase BETWEEN ? AND ?
         GROUP BY f.dispositivo_id
       ) l ON l.dispositivo_id = d.dispositivo_id
       ORDER BY lecturas DESC, d.codigo`,
      parametros,
    )) as Fila[];

    const porSalon = (await this.ds.query(
      `SELECT h.salon_id, MAX(h.salon_codigo) AS salon,
              SUM(f.estado IN ('PRESENTE', 'TARDE')) AS asistencias,
              SUM(f.estado IN ('PRESENTE', 'TARDE') AND f.fuente = 'NFC') AS nfc,
              SUM(f.estado IN ('PRESENTE', 'TARDE') AND f.fuente = 'MANUAL') AS manuales
       FROM hecho_asistencia_sesion f
       INNER JOIN dim_horario h ON h.horario_id = f.horario_id
       WHERE f.fecha_clase BETWEEN ? AND ?
       GROUP BY h.salon_id
       HAVING asistencias > 0
       ORDER BY nfc / asistencias, salon`,
      parametros,
    )) as Fila[];

    return {
      rango,
      dispositivos: porDispositivo.map((f) => ({
        id: numero(f.dispositivo_id),
        codigo: f.codigo,
        nombre: f.nombre,
        ubicacion: f.ubicacion ?? null,
        estado: f.estado,
        lecturas: numero(f.lecturas),
        diasActivos: numero(f.dias_activos),
        salones: numero(f.salones),
        ultimaLectura: f.ultima_lectura ?? null,
      })),
      // Salones con menor % de lecturas NFC primero: suele ser un lector dañado.
      salones: porSalon.map((f) => ({
        id: numero(f.salon_id),
        codigo: f.salon,
        asistencias: numero(f.asistencias),
        nfc: numero(f.nfc),
        manuales: numero(f.manuales),
        porcentajeLecturasNfc: porcentaje(numero(f.nfc), numero(f.asistencias)),
      })),
    };
  }

  async sincronizacion() {
    const estados = await this.estado.todos();
    const marca = numeroONulo(estados.find((e) => e.clave === CLAVE_MARCA_ASISTENCIAS)?.valor);
    const conciliaciones = (await this.ds.query(
      `SELECT id, iniciada_en, finalizada_en, desde, hasta, filas_nucleo, filas_eliminadas,
              diferencia_inicial, estado, error
       FROM conciliacion_ejecucion ORDER BY id DESC LIMIT 10`,
    )) as Fila[];
    const [tablas] = (await this.ds.query(
      `SELECT (SELECT COUNT(*) FROM hecho_asistencia_sesion) AS hechos,
              (SELECT COUNT(*) FROM sesion_clase WHERE estado = 'CERRADA') AS sesiones_cerradas,
              (SELECT COUNT(*) FROM sesion_clase WHERE estado = 'EXCLUIDA') AS sesiones_excluidas,
              (SELECT COUNT(*) FROM dim_horario) AS horarios,
              (SELECT COUNT(*) FROM dim_matricula) AS matriculas,
              (SELECT COUNT(*) FROM calendario_excepcion) AS excepciones`,
    )) as Fila[];
    return {
      tareasHabilitadas: this.config.aplicacion.tareasHabilitadas,
      ultimaAsistenciaVista: marca ? new Date(marca * 1000).toISOString() : null,
      retrasoSegundos: marca ? Math.max(0, Math.round(Date.now() / 1000 - marca)) : null,
      estados,
      conteos: Object.fromEntries(Object.entries(tablas ?? {}).map(([k, v]) => [k, numero(v)])),
      conciliaciones,
    };
  }

  async sincronizarAhora() {
    const catalogos = await this.catalogos.sincronizar(30);
    const resultado = await this.bloqueo.ejecutar(
      BLOQUEO_HECHOS,
      async () => ({
        asistencias: await this.asistencias.sincronizarIncremental(),
        cierre: await this.cierre.cerrarPendientes(),
      }),
      30,
    );
    if (!resultado.ejecutado) throw new ConflictException('Hay otra tarea en curso; intente en unos segundos.');
    return { catalogos, ...resultado.resultado };
  }

  /**
   * Recalcula un rango: refresca catálogos, concilia asistencias con el núcleo
   * y vuelve a cerrar las sesiones con el calendario vigente.
   */
  async recalcular(desde: string, hasta: string) {
    if (!esFechaIso(desde) || !esFechaIso(hasta) || desde > hasta) {
      throw new BadRequestException('Rango de fechas inválido.');
    }
    if (diferenciaDias(desde, hasta) >= MAX_DIAS_RECALCULO) {
      throw new BadRequestException(`El recálculo admite como máximo ${MAX_DIAS_RECALCULO} días por solicitud.`);
    }
    await this.catalogos.sincronizar(60);
    const resultado = await this.bloqueo.ejecutar(
      BLOQUEO_HECHOS,
      async () => ({
        conciliacion: await this.conciliacion.conciliar(desde, hasta),
        cierre: await this.cierre.recalcular(desde, hasta),
      }),
      60,
    );
    if (!resultado.ejecutado) throw new ConflictException('Hay otra tarea en curso; intente en unos minutos.');
    return resultado.resultado;
  }
}

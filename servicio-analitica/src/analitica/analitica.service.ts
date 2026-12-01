import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { docenteDeAlcance, type UsuarioAutenticado } from '../auth/usuario-autenticado';
import { esFechaIso, fechaEnZona, fechaHoraEnZona, sumarMinutos } from '../comun/fechas';
import { numero, numeroONulo } from '../comun/sql';
import { CONFIGURACION, type ConfiguracionAnalitica } from '../config/configuracion';
import {
  condicionHorarioProgramado,
  condicionMatriculaVigente,
  parametrosHorarioProgramado,
  parametrosMatriculaVigente,
  subconsultaExcepcion,
} from '../sesiones/programacion-sql';
import {
  COLUMNAS_DETALLE,
  CONDICION_VISIBLE,
  condicionesHechos,
  FROM_HECHOS_CERRADOS,
  FROM_HECHOS_VISIBLES,
  resolverRango,
  sqlEstadisticasEstudiantes,
} from './consultas';
import type {
  Agrupacion,
  EstudiantesGrupoDto,
  FiltrosDto,
  KpisDto,
  PaginacionFiltrosDto,
  RegistrosDto,
  SesionesDto,
} from './dto/filtros.dto';
import { calcularMetricas, conteosDesdeFila, evaluarRiesgo, SQL_CONTEOS } from './metricas';

type Fila = Record<string, unknown>;

const AGRUPACION_SQL: Record<Agrupacion, { id: string; nombre: string }> = {
  carrera: { id: 'h.carrera_id', nombre: 'MAX(h.carrera_nombre)' },
  semestre: { id: 'h.semestre_id', nombre: 'MAX(h.semestre_nombre)' },
  materia: { id: 'h.materia_id', nombre: "MAX(CONCAT(h.materia_codigo, ' - ', h.materia_nombre))" },
  grupo: { id: 'h.grupo_id', nombre: 'MAX(h.grupo_codigo)' },
  docente: { id: 'h.docente_id', nombre: 'MAX(h.docente_nombre)' },
  periodo: { id: 'h.periodo_id', nombre: 'MAX(h.periodo_codigo)' },
  salon: { id: 'h.salon_id', nombre: 'MAX(h.salon_codigo)' },
  fecha: { id: 'f.fecha_clase', nombre: 'MAX(f.fecha_clase)' },
};

@Injectable()
export class AnaliticaService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    @Inject(CONFIGURACION) private readonly config: ConfiguracionAnalitica,
  ) {}

  private hoy(): string {
    return fechaEnZona(this.config.reglas.zonaHoraria);
  }

  private rango(filtros: FiltrosDto, aplicarPorDefecto = true) {
    return resolverRango(filtros, this.hoy(), this.config.reglas.diasConsultaPorDefecto, aplicarPorDefecto);
  }

  // ---------------------------------------------------------------- resumen y KPIs

  async kpis(filtros: KpisDto, usuario: UsuarioAutenticado) {
    const rango = this.rango(filtros);
    const condiciones = condicionesHechos(filtros, rango, docenteDeAlcance(usuario));
    const [fila] = (await this.ds.query(
      `SELECT ${SQL_CONTEOS},
              COUNT(DISTINCT f.horario_id, f.fecha_clase) AS sesiones,
              COUNT(DISTINCT f.estudiante_id) AS estudiantes
       ${FROM_HECHOS_CERRADOS}
       WHERE ${condiciones.sql()}`,
      condiciones.parametros,
    )) as Fila[];
    const conteos = conteosDesdeFila(fila);

    let desglose: unknown[] | undefined;
    if (filtros.agruparPor) {
      const g = AGRUPACION_SQL[filtros.agruparPor];
      const filas = (await this.ds.query(
        `SELECT ${g.id} AS id, ${g.nombre} AS nombre, ${SQL_CONTEOS}
         ${FROM_HECHOS_CERRADOS}
         WHERE ${condiciones.sql()}
         GROUP BY ${g.id}
         ORDER BY nombre
         LIMIT 1000`,
        condiciones.parametros,
      )) as Fila[];
      desglose = filas.map((f) => {
        const c = conteosDesdeFila(f);
        return { id: f.id, nombre: f.nombre, conteos: c, metricas: calcularMetricas(c) };
      });
    }

    return {
      rango,
      sesiones: numero(fila?.sesiones),
      estudiantes: numero(fila?.estudiantes),
      conteos,
      metricas: calcularMetricas(conteos),
      ...(filtros.agruparPor ? { agrupadoPor: filtros.agruparPor, desglose } : {}),
    };
  }

  // ---------------------------------------------------------------- sesiones

  async sesionesDelDia(dto: SesionesDto, usuario: UsuarioAutenticado) {
    const fecha = dto.fecha ?? this.hoy();
    if (!esFechaIso(fecha)) throw new NotFoundException('Fecha inválida.');
    const docente = docenteDeAlcance(usuario) ?? dto.docenteId ?? null;
    const ahora = fechaHoraEnZona(this.config.reglas.zonaHoraria);

    const extra: string[] = [];
    const extraParametros: unknown[] = [];
    if (docente) {
      extra.push('h.docente_id = ?');
      extraParametros.push(docente);
    }
    if (dto.grupoId) {
      extra.push('h.grupo_id = ?');
      extraParametros.push(dto.grupoId);
    }

    const filas = (await this.ds.query(
      `SELECT h.horario_id, h.hora_inicio, h.hora_fin, h.grupo_id, h.grupo_codigo,
              h.materia_id, h.materia_codigo, h.materia_nombre, h.docente_id, h.docente_nombre,
              h.salon_codigo, s.estado AS estado_sesion, ${subconsultaExcepcion('h')} AS excepcion_id,
              COALESCE(es.esperados, 0) AS esperados,
              COALESCE(a.presentes, 0) AS presentes, COALESCE(a.tardes, 0) AS tardes,
              COALESCE(a.justificadas, 0) AS justificadas, COALESCE(a.ausentes, 0) AS ausentes
       FROM dim_horario h
       LEFT JOIN sesion_clase s ON s.horario_id = h.horario_id AND s.fecha = ?
       LEFT JOIN (
         SELECT m.grupo_id, COUNT(*) AS esperados FROM dim_matricula m
         WHERE ${condicionMatriculaVigente('m')} GROUP BY m.grupo_id
       ) es ON es.grupo_id = h.grupo_id
       LEFT JOIN (
         SELECT horario_id,
                SUM(estado = 'PRESENTE') AS presentes, SUM(estado = 'TARDE') AS tardes,
                SUM(estado = 'JUSTIFICADA') AS justificadas, SUM(estado = 'AUSENTE') AS ausentes
         FROM hecho_asistencia_sesion WHERE fecha_clase = ? GROUP BY horario_id
       ) a ON a.horario_id = h.horario_id
       WHERE ${condicionHorarioProgramado('h')} ${extra.length ? `AND ${extra.join(' AND ')}` : ''}
       ORDER BY h.hora_inicio, h.grupo_codigo`,
      [
        fecha, // subconsulta de excepción
        fecha, // sesion_clase
        ...parametrosMatriculaVigente(fecha),
        fecha, // hechos del día
        ...parametrosHorarioProgramado(fecha),
        ...extraParametros,
      ],
    )) as Fila[];

    const sesiones = filas.map((f) => {
      const inicio = `${fecha} ${String(f.hora_inicio)}`;
      const fin = sumarMinutos(fecha, String(f.hora_fin), 0);
      let estado: string;
      if (f.estado_sesion === 'EXCLUIDA' || f.excepcion_id !== null) estado = 'EXCLUIDA';
      else if (f.estado_sesion === 'CERRADA') estado = 'CERRADA';
      else if (ahora < inicio) estado = 'PROGRAMADA';
      else if (ahora < fin) estado = 'EN_CURSO';
      else estado = 'POR_CERRAR';
      const presentes = numero(f.presentes);
      const tardes = numero(f.tardes);
      const justificadas = numero(f.justificadas);
      const esperados = numero(f.esperados);
      return {
        horarioId: numero(f.horario_id),
        fecha,
        horaInicio: f.hora_inicio,
        horaFin: f.hora_fin,
        estado,
        grupo: { id: numero(f.grupo_id), codigo: f.grupo_codigo },
        materia: { id: numero(f.materia_id), codigo: f.materia_codigo, nombre: f.materia_nombre },
        docente: { id: numero(f.docente_id), nombre: f.docente_nombre },
        salon: f.salon_codigo,
        esperados,
        presentes,
        tardes,
        justificadas,
        ausentes: estado === 'CERRADA' ? numero(f.ausentes) : null,
        sinRegistro: estado === 'CERRADA' ? 0 : Math.max(0, esperados - presentes - tardes - justificadas),
      };
    });
    return { fecha, sesiones };
  }

  async detalleSesion(horarioId: number, fecha: string, usuario: UsuarioAutenticado) {
    if (!esFechaIso(fecha)) throw new NotFoundException('Fecha inválida.');
    const [horario] = (await this.ds.query(
      `SELECT horario_id, grupo_id, grupo_codigo, materia_codigo, materia_nombre, docente_id, docente_nombre,
              salon_codigo, hora_inicio, hora_fin
       FROM dim_horario WHERE horario_id = ?`,
      [horarioId],
    )) as Fila[];
    if (!horario) throw new NotFoundException('El horario no existe.');
    const docente = docenteDeAlcance(usuario);
    if (docente && numero(horario.docente_id) !== docente) {
      throw new ForbiddenException('La sesión no pertenece a sus grupos.');
    }

    const [sesion] = (await this.ds.query(
      'SELECT estado, esperados, cerrada_en FROM sesion_clase WHERE horario_id = ? AND fecha = ?',
      [horarioId, fecha],
    )) as Fila[];

    const estudiantes = (await this.ds.query(
      `SELECT e.estudiante_id, e.codigo, e.nombre_completo, f.estado, f.hora_registro, f.minutos_retraso,
              f.fuente, f.observaciones, (x.esperado = 1) AS esperado
       FROM (
         SELECT m.estudiante_id, 1 AS esperado FROM dim_matricula m
         WHERE m.grupo_id = ? AND ${condicionMatriculaVigente('m')}
         UNION
         SELECT f2.estudiante_id, 0 AS esperado FROM hecho_asistencia_sesion f2
         WHERE f2.horario_id = ? AND f2.fecha_clase = ?
           AND f2.estudiante_id NOT IN (
             SELECT m2.estudiante_id FROM dim_matricula m2
             WHERE m2.grupo_id = ? AND ${condicionMatriculaVigente('m2')}
           )
       ) x
       INNER JOIN dim_estudiante e ON e.estudiante_id = x.estudiante_id
       LEFT JOIN hecho_asistencia_sesion f
         ON f.horario_id = ? AND f.fecha_clase = ? AND f.estudiante_id = x.estudiante_id
       ORDER BY e.nombre_completo`,
      [
        horario.grupo_id,
        ...parametrosMatriculaVigente(fecha),
        horarioId,
        fecha,
        horario.grupo_id,
        ...parametrosMatriculaVigente(fecha),
        horarioId,
        fecha,
      ],
    )) as Fila[];

    return {
      horarioId,
      fecha,
      estadoSesion: sesion?.estado ?? 'ABIERTA',
      grupo: horario.grupo_codigo,
      materia: `${String(horario.materia_codigo)} - ${String(horario.materia_nombre)}`,
      docente: horario.docente_nombre,
      salon: horario.salon_codigo,
      horaInicio: horario.hora_inicio,
      horaFin: horario.hora_fin,
      estudiantes: estudiantes.map((e) => ({
        estudianteId: numero(e.estudiante_id),
        codigo: e.codigo,
        nombre: e.nombre_completo,
        estado: e.estado ?? 'SIN_REGISTRO',
        horaRegistro: e.hora_registro ?? null,
        minutosRetraso: numeroONulo(e.minutos_retraso),
        fuente: e.fuente ?? null,
        observaciones: e.observaciones ?? null,
        matriculado: numero(e.esperado) === 1,
      })),
    };
  }

  // ---------------------------------------------------------------- grupos

  private async verificarAccesoGrupo(grupoId: number, usuario: UsuarioAutenticado): Promise<Fila> {
    const [grupo] = (await this.ds.query(
      `SELECT grupo_id, MAX(grupo_codigo) AS grupo_codigo, MAX(grupo_nombre) AS grupo_nombre,
              MAX(carrera_nombre) AS carrera, MAX(semestre_nombre) AS semestre,
              MAX(periodo_id) AS periodo_id, MAX(periodo_codigo) AS periodo,
              MAX(periodo_inicio) AS periodo_inicio, MAX(periodo_fin) AS periodo_fin
       FROM dim_horario WHERE grupo_id = ? GROUP BY grupo_id`,
      [grupoId],
    )) as Fila[];
    if (!grupo) throw new NotFoundException('El grupo no existe o no tiene horarios.');
    const docente = docenteDeAlcance(usuario);
    if (docente) {
      const propio = (await this.ds.query(
        'SELECT 1 FROM dim_horario WHERE grupo_id = ? AND docente_id = ? LIMIT 1',
        [grupoId, docente],
      )) as Fila[];
      if (!propio.length) throw new ForbiddenException('El grupo no pertenece a sus asignaciones.');
    }
    return grupo;
  }

  async resumenGrupo(grupoId: number, filtros: FiltrosDto, usuario: UsuarioAutenticado) {
    const grupo = await this.verificarAccesoGrupo(grupoId, usuario);
    const kpis = await this.kpis({ ...filtros, grupoId, agruparPor: 'materia' }, usuario);
    return {
      grupo: {
        id: grupoId,
        codigo: grupo.grupo_codigo,
        nombre: grupo.grupo_nombre ?? null,
        carrera: grupo.carrera,
        semestre: grupo.semestre,
        periodo: { id: numero(grupo.periodo_id), codigo: grupo.periodo, inicio: grupo.periodo_inicio, fin: grupo.periodo_fin },
      },
      ...kpis,
    };
  }

  async estudiantesDeGrupo(grupoId: number, dto: EstudiantesGrupoDto, usuario: UsuarioAutenticado) {
    await this.verificarAccesoGrupo(grupoId, usuario);
    const filtros: FiltrosDto = { grupoId, materiaId: dto.materiaId, desde: dto.desde, hasta: dto.hasta };
    const rango = this.rango(filtros, false);
    const condiciones = condicionesHechos(filtros, rango, docenteDeAlcance(usuario));
    const filas = (await this.ds.query(
      `SELECT r.*, e.codigo, e.nombre_completo
       FROM (${sqlEstadisticasEstudiantes(condiciones.sql())}) r
       INNER JOIN dim_estudiante e ON e.estudiante_id = r.estudiante_id
       ORDER BY e.nombre_completo, r.materia`,
      condiciones.parametros,
    )) as Fila[];
    const estudiantes = filas.map((f) => this.filaEstadistica(f));
    return {
      grupoId,
      rango,
      reglas: this.reglasRiesgo(),
      estudiantes: dto.soloRiesgo === 'true' ? estudiantes.filter((e) => e.riesgo.enRiesgo) : estudiantes,
    };
  }

  // ---------------------------------------------------------------- estudiantes

  async historialEstudiante(estudianteId: number, filtros: PaginacionFiltrosDto, usuario: UsuarioAutenticado) {
    const [estudiante] = (await this.ds.query(
      'SELECT estudiante_id, codigo, nombre_completo, estado FROM dim_estudiante WHERE estudiante_id = ?',
      [estudianteId],
    )) as Fila[];
    if (!estudiante) throw new NotFoundException('El estudiante no existe.');
    const docente = docenteDeAlcance(usuario);
    if (docente) {
      const propio = (await this.ds.query(
        `SELECT 1 FROM dim_matricula m INNER JOIN dim_horario h ON h.grupo_id = m.grupo_id
         WHERE m.estudiante_id = ? AND h.docente_id = ? LIMIT 1`,
        [estudianteId, docente],
      )) as Fila[];
      if (!propio.length) throw new ForbiddenException('El estudiante no está en sus grupos.');
    }

    const filtrosEstudiante: FiltrosDto = { ...filtros, estudianteId };
    const rango = this.rango(filtrosEstudiante, false);
    const condiciones = condicionesHechos(filtrosEstudiante, rango, docente);

    const porMateria = (await this.ds.query(
      `${sqlEstadisticasEstudiantes(condiciones.sql())} ORDER BY materia`,
      condiciones.parametros,
    )) as Fila[];

    const visibles = condicionesHechos(filtrosEstudiante, rango, docente).agregar(CONDICION_VISIBLE);
    const [{ total }] = (await this.ds.query(
      `SELECT COUNT(*) AS total ${FROM_HECHOS_VISIBLES} WHERE ${visibles.sql()}`,
      visibles.parametros,
    )) as Array<{ total: unknown }>;
    const sesiones = (await this.ds.query(
      `SELECT ${COLUMNAS_DETALLE} ${FROM_HECHOS_VISIBLES}
       WHERE ${visibles.sql()}
       ORDER BY f.fecha_clase DESC, h.hora_inicio DESC
       LIMIT ? OFFSET ?`,
      [...visibles.parametros, filtros.limite, (filtros.pagina - 1) * filtros.limite],
    )) as Fila[];

    return {
      estudiante: {
        id: estudianteId,
        codigo: estudiante.codigo,
        nombre: estudiante.nombre_completo,
        estado: estudiante.estado,
      },
      rango,
      reglas: this.reglasRiesgo(),
      porMateria: porMateria.map((f) => this.filaEstadistica(f)),
      sesiones: { registros: sesiones.map((f) => this.filaDetalle(f)), total: numero(total), pagina: filtros.pagina, limite: filtros.limite },
    };
  }

  // ---------------------------------------------------------------- alertas

  /** Por defecto evalúa los periodos en curso completos, no una ventana de días. */
  async alertasRiesgo(filtros: PaginacionFiltrosDto, usuario: UsuarioAutenticado) {
    const rango = this.rango(filtros, false);
    const condiciones = condicionesHechos(filtros, rango, docenteDeAlcance(usuario));
    if (!filtros.periodoId && !rango.desde && !rango.hasta) {
      const hoy = this.hoy();
      condiciones.agregar(
        'h.periodo_id IN (SELECT DISTINCT periodo_id FROM dim_horario WHERE periodo_inicio <= ? AND periodo_fin >= ?)',
        hoy,
        hoy,
      );
    }
    const { umbralFallasPorcentaje, rachaAlerta } = this.config.reglas;
    const having = 'HAVING (SUM(t.estado = \'AUSENTE\') * 100 >= ? * COUNT(*)) OR (COALESCE(MIN(CASE WHEN t.estado <> \'AUSENTE\' THEN t.rn END) - 1, COUNT(*)) >= ?)';
    const base = sqlEstadisticasEstudiantes(condiciones.sql(), having);
    const parametros = [...condiciones.parametros, umbralFallasPorcentaje, rachaAlerta];

    const [{ total }] = (await this.ds.query(`SELECT COUNT(*) AS total FROM (${base}) r`, parametros)) as Array<{
      total: unknown;
    }>;
    const filas = (await this.ds.query(
      `SELECT r.*, e.codigo, e.nombre_completo
       FROM (${base}) r
       INNER JOIN dim_estudiante e ON e.estudiante_id = r.estudiante_id
       ORDER BY r.ausentes / r.registros DESC, r.racha_actual DESC, e.nombre_completo
       LIMIT ? OFFSET ?`,
      [...parametros, filtros.limite, (filtros.pagina - 1) * filtros.limite],
    )) as Fila[];

    return {
      reglas: this.reglasRiesgo(),
      rango,
      alertas: filas.map((f) => this.filaEstadistica(f)),
      total: numero(total),
      pagina: filtros.pagina,
      limite: filtros.limite,
    };
  }

  // ---------------------------------------------------------------- registros

  async registros(filtros: RegistrosDto, usuario: UsuarioAutenticado) {
    const rango = this.rango(filtros);
    const condiciones = condicionesHechos(filtros, rango, docenteDeAlcance(usuario)).agregar(CONDICION_VISIBLE);
    condiciones.agregarSi(filtros.estado, 'f.estado = ?', filtros.estado);
    const [{ total }] = (await this.ds.query(
      `SELECT COUNT(*) AS total ${FROM_HECHOS_VISIBLES} WHERE ${condiciones.sql()}`,
      condiciones.parametros,
    )) as Array<{ total: unknown }>;
    const filas = (await this.ds.query(
      `SELECT ${COLUMNAS_DETALLE} ${FROM_HECHOS_VISIBLES}
       WHERE ${condiciones.sql()}
       ORDER BY f.fecha_clase DESC, h.hora_inicio DESC, e.nombre_completo
       LIMIT ? OFFSET ?`,
      [...condiciones.parametros, filtros.limite, (filtros.pagina - 1) * filtros.limite],
    )) as Fila[];
    return {
      rango,
      registros: filas.map((f) => this.filaDetalle(f)),
      total: numero(total),
      pagina: filtros.pagina,
      limite: filtros.limite,
    };
  }

  // ---------------------------------------------------------------- formato

  private reglasRiesgo() {
    return {
      umbralFallasPorcentaje: this.config.reglas.umbralFallasPorcentaje,
      rachaAlerta: this.config.reglas.rachaAlerta,
    };
  }

  private filaEstadistica(f: Fila) {
    const conteos = conteosDesdeFila(f);
    const metricas = calcularMetricas(conteos);
    const rachaActual = numero(f.racha_actual);
    return {
      estudiante: f.codigo !== undefined
        ? { id: numero(f.estudiante_id), codigo: f.codigo, nombre: f.nombre_completo }
        : { id: numero(f.estudiante_id) },
      asignacionDocenteId: numero(f.asignacion_docente_id),
      materia: { id: numero(f.materia_id), codigo: f.materia_codigo, nombre: f.materia },
      grupo: { id: numero(f.grupo_id), codigo: f.grupo_codigo },
      docente: f.docente,
      conteos,
      metricas,
      rachaActual,
      ultimaSesion: f.ultima_sesion,
      riesgo: evaluarRiesgo(
        metricas.porcentajeAusencias,
        rachaActual,
        this.config.reglas.umbralFallasPorcentaje,
        this.config.reglas.rachaAlerta,
      ),
    };
  }

  private filaDetalle(f: Fila) {
    return {
      fechaClase: f.fecha_clase,
      horaInicio: f.hora_inicio,
      horaFin: f.hora_fin,
      estadoSesion: f.estado_sesion,
      horarioId: numero(f.horario_id),
      periodo: f.periodo,
      carrera: f.carrera,
      semestre: f.semestre,
      grupo: { id: numero(f.grupo_id), codigo: f.grupo_codigo },
      materia: { id: numero(f.materia_id), codigo: f.materia_codigo, nombre: f.materia },
      docente: { id: numero(f.docente_id), nombre: f.docente },
      salon: f.salon,
      estudiante: { id: numero(f.estudiante_id), codigo: f.codigo_estudiante, nombre: f.estudiante },
      estado: f.estado,
      horaRegistro: f.hora_registro ?? null,
      minutosRetraso: numeroONulo(f.minutos_retraso),
      fuente: f.fuente ?? null,
      dispositivoId: numeroONulo(f.dispositivo_id),
      observaciones: f.observaciones ?? null,
    };
  }
}

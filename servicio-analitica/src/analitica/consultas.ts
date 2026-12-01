import { BadRequestException } from '@nestjs/common';
import { diferenciaDias, esFechaIso, sumarDias } from '../comun/fechas';
import { Condiciones } from '../comun/sql';
import type { FiltrosDto } from './dto/filtros.dto';

export const MAX_DIAS_RANGO = 731;

export interface Rango {
  desde: string | null;
  hasta: string | null;
}

/**
 * Rango de fechas efectivo. Sin fechas, periodo ni grupo se usan los últimos
 * N días (ANALITICA_DIAS_CONSULTA) para no recorrer toda la historia.
 */
export function resolverRango(
  filtros: Pick<FiltrosDto, 'desde' | 'hasta' | 'periodoId' | 'grupoId'>,
  hoy: string,
  diasPorDefecto: number,
  aplicarPorDefecto = true,
): Rango {
  for (const [nombre, valor] of [['desde', filtros.desde], ['hasta', filtros.hasta]] as const) {
    if (valor !== undefined && !esFechaIso(valor)) {
      throw new BadRequestException(`${nombre} no es una fecha válida.`);
    }
  }
  let desde = filtros.desde ?? null;
  let hasta = filtros.hasta ?? null;
  if (!desde && !hasta && aplicarPorDefecto && !filtros.periodoId && !filtros.grupoId) {
    hasta = hoy;
    desde = sumarDias(hoy, -(diasPorDefecto - 1));
  }
  if (desde && hasta) {
    if (desde > hasta) throw new BadRequestException('desde no puede ser posterior a hasta.');
    if (diferenciaDias(desde, hasta) > MAX_DIAS_RANGO) {
      throw new BadRequestException(`El rango no puede superar ${MAX_DIAS_RANGO} días.`);
    }
  }
  return { desde, hasta };
}

/**
 * WHERE común sobre f (hecho_asistencia_sesion) y h (dim_horario).
 * docenteAlcance, si viene, se impone sobre cualquier docenteId del filtro.
 */
export function condicionesHechos(
  filtros: FiltrosDto,
  rango: Rango,
  docenteAlcance: number | null,
): Condiciones {
  const c = new Condiciones();
  c.agregarSi(rango.desde, 'f.fecha_clase >= ?', rango.desde);
  c.agregarSi(rango.hasta, 'f.fecha_clase <= ?', rango.hasta);
  c.agregarSi(filtros.periodoId, 'h.periodo_id = ?', filtros.periodoId);
  c.agregarSi(filtros.carreraId, 'h.carrera_id = ?', filtros.carreraId);
  c.agregarSi(filtros.semestreId, 'h.semestre_id = ?', filtros.semestreId);
  c.agregarSi(filtros.materiaId, 'h.materia_id = ?', filtros.materiaId);
  c.agregarSi(filtros.grupoId, 'h.grupo_id = ?', filtros.grupoId);
  c.agregarSi(filtros.estudianteId, 'f.estudiante_id = ?', filtros.estudianteId);
  const docente = docenteAlcance ?? filtros.docenteId;
  c.agregarSi(docente, 'h.docente_id = ?', docente);
  return c;
}

/** FROM para métricas: solo sesiones CERRADAS (con ausencias ya calculadas). */
export const FROM_HECHOS_CERRADOS = `FROM hecho_asistencia_sesion f
  INNER JOIN sesion_clase s ON s.horario_id = f.horario_id AND s.fecha = f.fecha_clase AND s.estado = 'CERRADA'
  INNER JOIN dim_horario h ON h.horario_id = f.horario_id`;

/** FROM para listados: sesiones cerradas y abiertas (sin las EXCLUIDAS). */
export const FROM_HECHOS_VISIBLES = `FROM hecho_asistencia_sesion f
  INNER JOIN dim_horario h ON h.horario_id = f.horario_id
  LEFT JOIN sesion_clase s ON s.horario_id = f.horario_id AND s.fecha = f.fecha_clase
  INNER JOIN dim_estudiante e ON e.estudiante_id = f.estudiante_id`;

export const CONDICION_VISIBLE = "(s.estado IS NULL OR s.estado = 'CERRADA')";

/** Columnas del listado detallado (API de registros y exportación). */
export const COLUMNAS_DETALLE = `f.fecha_clase, h.hora_inicio, h.hora_fin,
  h.carrera_nombre AS carrera, h.semestre_nombre AS semestre, h.periodo_codigo AS periodo,
  h.grupo_id, h.grupo_codigo, h.materia_id, h.materia_codigo, h.materia_nombre AS materia,
  h.docente_id, h.docente_nombre AS docente, h.salon_codigo AS salon,
  f.estudiante_id, e.codigo AS codigo_estudiante, e.nombre_completo AS estudiante,
  f.estado, f.hora_registro, f.minutos_retraso, f.fuente, f.dispositivo_id, f.observaciones,
  COALESCE(s.estado, 'ABIERTA') AS estado_sesion, f.horario_id`;

/**
 * Estadísticas por estudiante y asignación (materia de un grupo) con la racha
 * actual de ausencias consecutivas, calculada con ROW_NUMBER (MySQL 8).
 */
export function sqlEstadisticasEstudiantes(where: string, having = ''): string {
  return `SELECT t.estudiante_id, t.asignacion_docente_id,
      MAX(t.materia_id) AS materia_id, MAX(t.materia_codigo) AS materia_codigo, MAX(t.materia_nombre) AS materia,
      MAX(t.grupo_id) AS grupo_id, MAX(t.grupo_codigo) AS grupo_codigo, MAX(t.docente_nombre) AS docente,
      COUNT(*) AS registros,
      SUM(t.estado = 'PRESENTE') AS presentes,
      SUM(t.estado = 'TARDE') AS tardes,
      SUM(t.estado = 'JUSTIFICADA') AS justificadas,
      SUM(t.estado = 'AUSENTE') AS ausentes,
      SUM(t.estado IN ('PRESENTE', 'TARDE') AND t.fuente = 'NFC') AS nfc,
      COALESCE(MIN(CASE WHEN t.estado <> 'AUSENTE' THEN t.rn END) - 1, COUNT(*)) AS racha_actual,
      MAX(t.fecha_clase) AS ultima_sesion
    FROM (
      SELECT f.estudiante_id, h.asignacion_docente_id, h.materia_id, h.materia_codigo, h.materia_nombre,
             h.grupo_id, h.grupo_codigo, h.docente_nombre, f.estado, f.fuente, f.fecha_clase,
             ROW_NUMBER() OVER (
               PARTITION BY f.estudiante_id, h.asignacion_docente_id
               ORDER BY f.fecha_clase DESC, h.hora_inicio DESC
             ) AS rn
      ${FROM_HECHOS_CERRADOS}
      WHERE ${where}
    ) t
    GROUP BY t.estudiante_id, t.asignacion_docente_id
    ${having}`;
}

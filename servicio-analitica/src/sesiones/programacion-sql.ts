import { diaSemanaIso } from '../comun/fechas';

/**
 * Condición SQL "este horario tiene clase en la fecha ?" sobre dim_horario.
 * Es la misma regla que usa el núcleo para aceptar un tap, ampliada para que
 * las fechas pasadas sigan contando cuando el periodo o el grupo ya cerraron.
 */
export function condicionHorarioProgramado(alias = 'h'): string {
  return `${alias}.dia_semana = ?
    AND ${alias}.vigencia_inicio <= ? AND (${alias}.vigencia_fin IS NULL OR ${alias}.vigencia_fin >= ?)
    AND ${alias}.periodo_inicio <= ? AND ${alias}.periodo_fin >= ?
    AND ${alias}.periodo_estado IN ('ACTIVO', 'CERRADO')
    AND (${alias}.asignacion_inicio IS NULL OR ${alias}.asignacion_inicio <= ?)
    AND (${alias}.asignacion_fin IS NULL OR ${alias}.asignacion_fin >= ?)
    AND ${alias}.horario_estado = 'ACTIVO'
    AND ${alias}.asignacion_estado IN ('ACTIVA', 'FINALIZADA')
    AND ${alias}.grupo_estado IN ('ACTIVO', 'CERRADO')`;
}

export function parametrosHorarioProgramado(fecha: string): unknown[] {
  return [diaSemanaIso(fecha), fecha, fecha, fecha, fecha, fecha, fecha];
}

/** Matrículas que cuentan como "esperadas" en una fecha (alias m de dim_matricula). */
export function condicionMatriculaVigente(alias = 'm'): string {
  return `${alias}.estado IN ('ACTIVA', 'FINALIZADA')
    AND ${alias}.fecha_inicio <= ? AND (${alias}.fecha_fin IS NULL OR ${alias}.fecha_fin >= ?)`;
}

export function parametrosMatriculaVigente(fecha: string): unknown[] {
  return [fecha, fecha];
}

/** Id de la excepción de calendario que aplica a (horario h, fecha ?), o NULL. */
export function subconsultaExcepcion(alias = 'h'): string {
  return `(SELECT e.id FROM calendario_excepcion e
     WHERE ? BETWEEN e.fecha_inicio AND e.fecha_fin
       AND (e.alcance = 'GLOBAL'
            OR (e.alcance = 'GRUPO' AND e.grupo_id = ${alias}.grupo_id)
            OR (e.alcance = 'HORARIO' AND e.horario_id = ${alias}.horario_id))
     ORDER BY e.id LIMIT 1)`;
}

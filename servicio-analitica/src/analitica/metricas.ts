import { numero } from '../comun/sql';

/**
 * Definiciones únicas de las métricas (ver README, sección "Métricas").
 * El denominador son las filas de sesiones CERRADAS: esperados más cualquier
 * registro adicional. ANULADA nunca llega aquí y las sesiones EXCLUIDAS
 * (festivos, clases canceladas) no cuentan.
 */

export interface Conteos {
  registros: number;
  presentes: number;
  tardes: number;
  justificadas: number;
  ausentes: number;
  nfc: number;
}

export interface Metricas {
  porcentajeAsistencia: number | null;
  porcentajeAsistenciaEfectiva: number | null;
  porcentajePuntualidad: number | null;
  porcentajeAusencias: number | null;
  porcentajeLecturasNfc: number | null;
}

export function porcentaje(parte: number, total: number): number | null {
  if (!total) return null;
  return Math.round((parte * 10000) / total) / 100;
}

export function conteosDesdeFila(fila: Record<string, unknown> | undefined): Conteos {
  return {
    registros: numero(fila?.registros),
    presentes: numero(fila?.presentes),
    tardes: numero(fila?.tardes),
    justificadas: numero(fila?.justificadas),
    ausentes: numero(fila?.ausentes),
    nfc: numero(fila?.nfc),
  };
}

export function calcularMetricas(c: Conteos): Metricas {
  const asistieron = c.presentes + c.tardes;
  return {
    porcentajeAsistencia: porcentaje(asistieron, c.registros),
    porcentajeAsistenciaEfectiva: porcentaje(asistieron + c.justificadas, c.registros),
    porcentajePuntualidad: porcentaje(c.presentes, asistieron),
    porcentajeAusencias: porcentaje(c.ausentes, c.registros),
    porcentajeLecturasNfc: porcentaje(c.nfc, asistieron),
  };
}

export interface EvaluacionRiesgo {
  enRiesgo: boolean;
  motivos: Array<'UMBRAL_FALLAS' | 'RACHA_AUSENCIAS'>;
}

export function evaluarRiesgo(
  porcentajeAusencias: number | null,
  rachaActual: number,
  umbralFallasPorcentaje: number,
  rachaAlerta: number,
): EvaluacionRiesgo {
  const motivos: EvaluacionRiesgo['motivos'] = [];
  if (porcentajeAusencias !== null && porcentajeAusencias >= umbralFallasPorcentaje) motivos.push('UMBRAL_FALLAS');
  if (rachaActual >= rachaAlerta) motivos.push('RACHA_AUSENCIAS');
  return { enRiesgo: motivos.length > 0, motivos };
}

/** Columnas SQL que producen los conteos sobre el alias f (hecho_asistencia_sesion). */
export const SQL_CONTEOS = `COUNT(*) AS registros,
  SUM(f.estado = 'PRESENTE') AS presentes,
  SUM(f.estado = 'TARDE') AS tardes,
  SUM(f.estado = 'JUSTIFICADA') AS justificadas,
  SUM(f.estado = 'AUSENTE') AS ausentes,
  SUM(f.estado IN ('PRESENTE', 'TARDE') AND f.fuente = 'NFC') AS nfc`;

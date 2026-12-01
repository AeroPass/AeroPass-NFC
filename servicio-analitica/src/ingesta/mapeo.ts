import { minutosDeHora } from '../comun/fechas';
import type { ResultadoAsistencia } from '../nucleo/tipos-nucleo';

export type EstadoSesion = 'PRESENTE' | 'TARDE' | 'JUSTIFICADA' | 'AUSENTE';

/**
 * Resultado del núcleo → estado analítico. ANULADA devuelve null: la sesión
 * queda como si no tuviera registro (y será AUSENTE si ya cerró).
 */
export function estadoDesdeResultado(resultado: ResultadoAsistencia): Exclude<EstadoSesion, 'AUSENTE'> | null {
  switch (resultado) {
    case 'ASISTENCIA':
      return 'PRESENTE';
    case 'TARDANZA':
      return 'TARDE';
    case 'JUSTIFICADA':
      return 'JUSTIFICADA';
    case 'ANULADA':
      return null;
    default:
      throw new Error(`Resultado de asistencia desconocido: ${String(resultado)}`);
  }
}

/**
 * Minutos entre el inicio de la clase y el registro. Solo aplica a PRESENTE y
 * TARDE; nunca es negativo (llegar antes cuenta como 0).
 */
export function calcularMinutosRetraso(
  estado: EstadoSesion,
  horaRegistro: string | null,
  horaInicio: string | null | undefined,
): number | null {
  if ((estado !== 'PRESENTE' && estado !== 'TARDE') || !horaRegistro || !horaInicio) return null;
  const hora = horaRegistro.length > 10 ? horaRegistro.slice(11, 19) : horaRegistro;
  return Math.max(0, minutosDeHora(hora) - minutosDeHora(horaInicio));
}

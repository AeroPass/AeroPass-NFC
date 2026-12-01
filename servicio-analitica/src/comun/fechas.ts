/**
 * Utilidades de fecha en "hora de pared" de la zona académica.
 *
 * Todas las fechas viajan como texto: 'YYYY-MM-DD' para días y
 * 'YYYY-MM-DD HH:MM:SS' para instantes. Así se evita que la zona del servidor
 * altere la hora, igual que hace el núcleo al registrar asistencias.
 */

const PATRON_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const PATRON_HORA = /^\d{2}:\d{2}(:\d{2})?$/;
const MS_DIA = 86_400_000;

function aUtc(fecha: string): number {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  return Date.UTC(anio, mes - 1, dia);
}

function desdeUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function esFechaIso(valor: unknown): valor is string {
  if (typeof valor !== 'string' || !PATRON_FECHA.test(valor)) return false;
  const ms = aUtc(valor);
  return Number.isFinite(ms) && desdeUtc(ms) === valor;
}

export function esHora(valor: unknown): valor is string {
  if (typeof valor !== 'string' || !PATRON_HORA.test(valor)) return false;
  const [h, m, s = 0] = valor.split(':').map(Number);
  return h < 24 && m < 60 && s < 60;
}

/** Instante actual (o el indicado) como 'YYYY-MM-DD HH:MM:SS' en la zona dada. */
export function fechaHoraEnZona(zona: string, instante: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: zona,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instante);
  const valor = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? '00';
  return `${valor('year')}-${valor('month')}-${valor('day')} ${valor('hour')}:${valor('minute')}:${valor('second')}`;
}

export function fechaEnZona(zona: string, instante: Date = new Date()): string {
  return fechaHoraEnZona(zona, instante).slice(0, 10);
}

export function sumarDias(fecha: string, dias: number): string {
  return desdeUtc(aUtc(fecha) + dias * MS_DIA);
}

export function diferenciaDias(desde: string, hasta: string): number {
  return Math.round((aUtc(hasta) - aUtc(desde)) / MS_DIA);
}

/** Convención de horarios del núcleo: 1 = lunes … 7 = domingo (ISO-8601). */
export function diaSemanaIso(fecha: string): number {
  const dia = new Date(aUtc(fecha)).getUTCDay();
  return dia === 0 ? 7 : dia;
}

export function minutosDeHora(hora: string): number {
  const [h, m] = hora.slice(0, 5).split(':').map(Number);
  return h * 60 + m;
}

/** fecha + hora + minutos → 'YYYY-MM-DD HH:MM:SS', cruzando medianoche si hace falta. */
export function sumarMinutos(fecha: string, hora: string, minutos: number): string {
  const [h, m, s = 0] = hora.split(':').map(Number);
  const ms = aUtc(fecha) + ((h * 60 + m + minutos) * 60 + s) * 1000;
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

export function rangoFechas(desde: string, hasta: string): string[] {
  const dias = diferenciaDias(desde, hasta);
  const fechas: string[] = [];
  for (let i = 0; i <= dias; i += 1) fechas.push(sumarDias(desde, i));
  return fechas;
}

export function maxFecha(a: string, b: string): string {
  return a >= b ? a : b;
}

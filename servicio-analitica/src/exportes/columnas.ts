type Fila = Record<string, unknown>;

export interface ColumnaExporte {
  titulo: string;
  /** Ancho relativo en el PDF. */
  ancho: number;
  valor: (fila: Fila) => unknown;
}

export const COLUMNAS_DETALLE: ColumnaExporte[] = [
  { titulo: 'Fecha', ancho: 62, valor: (f) => f.fecha_clase },
  { titulo: 'Hora', ancho: 34, valor: (f) => String(f.hora_inicio ?? '').slice(0, 5) },
  { titulo: 'Carrera', ancho: 90, valor: (f) => f.carrera },
  { titulo: 'Grupo', ancho: 48, valor: (f) => f.grupo_codigo },
  { titulo: 'Materia', ancho: 110, valor: (f) => f.materia },
  { titulo: 'Docente', ancho: 90, valor: (f) => f.docente },
  { titulo: 'Salón', ancho: 40, valor: (f) => f.salon },
  { titulo: 'Código', ancho: 58, valor: (f) => f.codigo_estudiante },
  { titulo: 'Estudiante', ancho: 110, valor: (f) => f.estudiante },
  { titulo: 'Estado', ancho: 62, valor: (f) => f.estado },
  { titulo: 'Registro', ancho: 44, valor: (f) => (f.hora_registro ? String(f.hora_registro).slice(11, 16) : '') },
  { titulo: 'Retraso (min)', ancho: 40, valor: (f) => f.minutos_retraso ?? '' },
  { titulo: 'Fuente', ancho: 46, valor: (f) => f.fuente ?? '' },
  { titulo: 'Observaciones', ancho: 0, valor: (f) => f.observaciones ?? '' },
];

export const COLUMNAS_ESTUDIANTES: ColumnaExporte[] = [
  { titulo: 'Código', ancho: 60, valor: (f) => f.codigo },
  { titulo: 'Estudiante', ancho: 130, valor: (f) => f.nombre_completo },
  { titulo: 'Grupo', ancho: 50, valor: (f) => f.grupo_codigo },
  { titulo: 'Materia', ancho: 130, valor: (f) => f.materia },
  { titulo: 'Sesiones', ancho: 46, valor: (f) => f.registros },
  { titulo: 'Presente', ancho: 46, valor: (f) => f.presentes },
  { titulo: 'Tarde', ancho: 40, valor: (f) => f.tardes },
  { titulo: 'Justif.', ancho: 40, valor: (f) => f.justificadas },
  { titulo: 'Ausente', ancho: 44, valor: (f) => f.ausentes },
  { titulo: '% asist.', ancho: 46, valor: (f) => f.porcentaje_asistencia ?? '' },
  { titulo: '% ausen.', ancho: 46, valor: (f) => f.porcentaje_ausencias ?? '' },
  { titulo: 'Racha', ancho: 36, valor: (f) => f.racha_actual },
  { titulo: 'En riesgo', ancho: 0, valor: (f) => (f.en_riesgo ? 'SÍ' : 'NO') },
];

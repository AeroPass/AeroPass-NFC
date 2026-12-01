/** Filas tal como las devuelven las vistas contrato del núcleo (sql/01). */

export type ResultadoAsistencia = 'ASISTENCIA' | 'TARDANZA' | 'JUSTIFICADA' | 'ANULADA';
export type FuenteAsistencia = 'NFC' | 'MANUAL' | 'IMPORTACION';

export interface FilaAsistenciaNucleo {
  asistencia_id: number;
  estudiante_id: number;
  horario_id: number;
  fecha_clase: string;
  hora_registro: string;
  resultado: ResultadoAsistencia;
  fuente: FuenteAsistencia;
  tarjeta_id: number | null;
  dispositivo_id: number | null;
  observaciones: string | null;
  actualizado_epoch: number | string;
}

export interface FilaHorarioNucleo {
  horario_id: number;
  asignacion_docente_id: number;
  dia_semana: number;
  hora_inicio: string;
  hora_fin: string;
  vigencia_inicio: string;
  vigencia_fin: string | null;
  horario_estado: string;
  asignacion_estado: string;
  asignacion_inicio: string | null;
  asignacion_fin: string | null;
  docente_id: number;
  docente_nombre: string;
  materia_id: number;
  materia_codigo: string;
  materia_nombre: string;
  grupo_id: number;
  grupo_codigo: string;
  grupo_nombre: string | null;
  grupo_estado: string;
  carrera_id: number;
  carrera_nombre: string;
  semestre_id: number;
  semestre_nombre: string;
  periodo_id: number;
  periodo_codigo: string;
  periodo_inicio: string;
  periodo_fin: string;
  periodo_estado: string;
  salon_id: number;
  salon_codigo: string;
  salon_nombre: string;
}

export interface FilaEstudianteNucleo {
  estudiante_id: number;
  persona_id: number;
  codigo_estudiante: string;
  nombre_completo: string;
  estado: string;
}

export interface FilaMatriculaNucleo {
  matricula_id: number;
  estudiante_id: number;
  grupo_id: number;
  fecha_inicio: string;
  fecha_fin: string | null;
  estado: string;
}

export interface FilaDocenteNucleo {
  docente_id: number;
  persona_id: number;
  codigo_docente: string;
  nombre_completo: string;
  estado: string;
}

export interface FilaDispositivoNucleo {
  dispositivo_id: number;
  codigo: string;
  nombre: string;
  ubicacion: string | null;
  estado: string;
}

export interface FilaUsuarioNucleo {
  usuario_id: number;
  persona_id: number;
  username: string;
  usuario_estado: string;
  persona_estado: string;
  nombre_completo: string;
  rol_codigo: string;
  rol_estado: string;
}

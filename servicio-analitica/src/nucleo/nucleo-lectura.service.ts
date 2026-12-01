import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { NUCLEO } from '../persistencia/opciones-bd';
import type {
  FilaAsistenciaNucleo,
  FilaDispositivoNucleo,
  FilaDocenteNucleo,
  FilaEstudianteNucleo,
  FilaHorarioNucleo,
  FilaMatriculaNucleo,
  FilaUsuarioNucleo,
} from './tipos-nucleo';

const COLUMNAS_ASISTENCIA = `asistencia_id, estudiante_id, horario_id, fecha_clase, hora_registro,
  resultado, fuente, tarjeta_id, dispositivo_id, observaciones, actualizado_epoch`;

/**
 * Único punto de lectura de la base del núcleo. Solo consulta las vistas
 * v_analitica_* (sql/01), con un usuario que no tiene permiso de escritura.
 */
@Injectable()
export class NucleoLecturaService {
  constructor(@InjectDataSource(NUCLEO) private readonly ds: DataSource) {}

  async verificarConexion(): Promise<void> {
    await this.ds.query('SELECT 1 FROM v_analitica_permisos_rol LIMIT 1');
  }

  /** Página de asistencias modificadas después de (epoch, id), en orden estable. */
  leerAsistenciasDesde(epoch: number, asistenciaId: number, lote: number) {
    return this.ds.query(
      `SELECT ${COLUMNAS_ASISTENCIA}
       FROM v_analitica_asistencias
       WHERE (actualizado_en, asistencia_id) > (FROM_UNIXTIME(?), ?)
       ORDER BY actualizado_en, asistencia_id
       LIMIT ?`,
      [epoch, asistenciaId, lote],
    ) as Promise<FilaAsistenciaNucleo[]>;
  }

  leerAsistenciasDeFecha(fecha: string) {
    return this.ds.query(
      `SELECT ${COLUMNAS_ASISTENCIA}
       FROM v_analitica_asistencias
       WHERE fecha_clase = ?
       ORDER BY asistencia_id`,
      [fecha],
    ) as Promise<FilaAsistenciaNucleo[]>;
  }

  leerHorarios() {
    return this.ds.query('SELECT * FROM v_analitica_horarios') as Promise<FilaHorarioNucleo[]>;
  }

  leerEstudiantes() {
    return this.ds.query(
      'SELECT estudiante_id, persona_id, codigo_estudiante, nombre_completo, estado FROM v_analitica_estudiantes',
    ) as Promise<FilaEstudianteNucleo[]>;
  }

  leerMatriculas() {
    return this.ds.query(
      'SELECT matricula_id, estudiante_id, grupo_id, fecha_inicio, fecha_fin, estado FROM v_analitica_matriculas',
    ) as Promise<FilaMatriculaNucleo[]>;
  }

  leerDocentes() {
    return this.ds.query(
      'SELECT docente_id, persona_id, codigo_docente, nombre_completo, estado FROM v_analitica_docentes',
    ) as Promise<FilaDocenteNucleo[]>;
  }

  leerDispositivos() {
    return this.ds.query(
      'SELECT dispositivo_id, codigo, nombre, ubicacion, estado FROM v_analitica_dispositivos',
    ) as Promise<FilaDispositivoNucleo[]>;
  }

  async leerUsuario(usuarioId: number): Promise<FilaUsuarioNucleo | null> {
    const filas = (await this.ds.query(
      `SELECT usuario_id, persona_id, username, usuario_estado, persona_estado,
              nombre_completo, rol_codigo, rol_estado
       FROM v_analitica_usuarios WHERE usuario_id = ? LIMIT 1`,
      [usuarioId],
    )) as FilaUsuarioNucleo[];
    return filas[0] ?? null;
  }

  async leerPermisosDeRol(rolCodigo: string): Promise<string[]> {
    const filas = (await this.ds.query(
      'SELECT permiso_codigo FROM v_analitica_permisos_rol WHERE rol_codigo = ?',
      [rolCodigo],
    )) as Array<{ permiso_codigo: string }>;
    return filas.map((f) => f.permiso_codigo);
  }
}

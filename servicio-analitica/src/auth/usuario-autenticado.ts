import { ForbiddenException } from '@nestjs/common';

/** Roles técnicos del núcleo (backend/src/common/enums/role.enum.ts). */
export enum Rol {
  ADMIN = 'ADMIN',
  ADMINISTRATIVO = 'ADMINISTRATIVO',
  DOCENTE = 'DOCENTE',
  ESTUDIANTE = 'ESTUDIANTE',
}

export enum Permiso {
  ASISTENCIAS_LEER = 'ASISTENCIAS_LEER',
  REPORTES_EXPORTAR = 'REPORTES_EXPORTAR',
  ANALITICA_CALENDARIO = 'ANALITICA_CALENDARIO',
  ANALITICA_OPERATIVA = 'ANALITICA_OPERATIVA',
}

export interface UsuarioAutenticado {
  id: number;
  username: string;
  personaId: number;
  nombreCompleto: string;
  rol: Rol;
  permisos: string[];
  /** Solo para DOCENTE: su id en la tabla docentes. null si no está registrado como docente. */
  docenteId: number | null;
}

/**
 * Alcance de datos: un DOCENTE solo ve sus grupos. Devuelve su docente_id para
 * filtrar, o null cuando el rol puede ver todo.
 */
export function docenteDeAlcance(usuario: UsuarioAutenticado): number | null {
  if (usuario.rol !== Rol.DOCENTE) return null;
  if (!usuario.docenteId) {
    throw new ForbiddenException('Su usuario tiene rol DOCENTE pero no está registrado como docente.');
  }
  return usuario.docenteId;
}

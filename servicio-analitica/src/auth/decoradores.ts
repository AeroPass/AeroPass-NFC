import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Permiso, Rol, UsuarioAutenticado } from './usuario-autenticado';

export const CLAVE_PUBLICO = 'analitica:publico';
export const CLAVE_ROLES = 'analitica:roles';
export const CLAVE_PERMISOS = 'analitica:permisos';

/** Ruta sin autenticación (salud del servicio). */
export const Publico = () => SetMetadata(CLAVE_PUBLICO, true);

export const Roles = (...roles: Rol[]) => SetMetadata(CLAVE_ROLES, roles);

/** Todos los permisos indicados son obligatorios, igual que en el núcleo. */
export const Permisos = (...permisos: Permiso[]) => SetMetadata(CLAVE_PERMISOS, permisos);

export const UsuarioActual = createParamDecorator(
  (_dato: unknown, ctx: ExecutionContext): UsuarioAutenticado =>
    ctx.switchToHttp().getRequest<{ usuario: UsuarioAutenticado }>().usuario,
);

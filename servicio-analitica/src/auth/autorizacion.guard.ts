import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CLAVE_PERMISOS, CLAVE_PUBLICO, CLAVE_ROLES } from './decoradores';
import type { Permiso, Rol, UsuarioAutenticado } from './usuario-autenticado';

/** Roles y permisos, en ese orden, como los guards globales del núcleo. */
@Injectable()
export class AutorizacionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(contexto: ExecutionContext): boolean {
    const objetivos = [contexto.getHandler(), contexto.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(CLAVE_PUBLICO, objetivos)) return true;

    const usuario = contexto.switchToHttp().getRequest<{ usuario?: UsuarioAutenticado }>().usuario;
    if (!usuario) throw new ForbiddenException('No fue posible determinar el usuario.');

    const roles = this.reflector.getAllAndOverride<Rol[]>(CLAVE_ROLES, objetivos);
    if (roles?.length && !roles.includes(usuario.rol)) {
      throw new ForbiddenException('No tiene el rol requerido para esta operación.');
    }

    const permisos = this.reflector.getAllAndOverride<Permiso[]>(CLAVE_PERMISOS, objetivos);
    if (permisos?.length && !permisos.every((p) => usuario.permisos.includes(p))) {
      throw new ForbiddenException('No tiene el permiso requerido para esta operación.');
    }
    return true;
  }
}

import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { CLAVE_PUBLICO } from './decoradores';
import { IdentidadService } from './identidad.service';
import type { UsuarioAutenticado } from './usuario-autenticado';

interface CargaJwt {
  sub?: number | string;
}

/**
 * Valida el JWT que emite el núcleo (HS256, mismo secreto, emisor y audiencia)
 * y adjunta el usuario en request.usuario. El servicio no emite tokens.
 */
@Injectable()
export class AutenticacionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly identidad: IdentidadService,
  ) {}

  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    const publico = this.reflector.getAllAndOverride<boolean>(CLAVE_PUBLICO, [
      contexto.getHandler(),
      contexto.getClass(),
    ]);
    if (publico) return true;

    const solicitud = contexto.switchToHttp().getRequest<Request & { usuario?: UsuarioAutenticado }>();
    const encabezado = solicitud.headers.authorization ?? '';
    const [esquema, token] = encabezado.split(' ');
    if (esquema !== 'Bearer' || !token) {
      throw new UnauthorizedException('No autorizado. Token inválido o ausente.');
    }

    let carga: CargaJwt;
    try {
      carga = await this.jwt.verifyAsync<CargaJwt>(token);
    } catch {
      throw new UnauthorizedException('No autorizado. Token inválido o expirado.');
    }

    const usuarioId = Number(carga.sub);
    if (!Number.isSafeInteger(usuarioId) || usuarioId < 1) {
      throw new UnauthorizedException('No autorizado. Token inválido.');
    }
    const usuario = await this.identidad.obtener(usuarioId);
    if (!usuario) throw new UnauthorizedException('No autorizado. Usuario inactivo o sin acceso.');

    solicitud.usuario = usuario;
    return true;
  }
}

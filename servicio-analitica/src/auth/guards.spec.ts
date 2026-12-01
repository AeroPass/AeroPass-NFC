import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { AutenticacionGuard } from './autenticacion.guard';
import { AutorizacionGuard } from './autorizacion.guard';
import { CLAVE_PERMISOS, CLAVE_PUBLICO, CLAVE_ROLES } from './decoradores';
import type { IdentidadService } from './identidad.service';
import { docenteDeAlcance, Permiso, Rol, type UsuarioAutenticado } from './usuario-autenticado';

const SECRETO = 's'.repeat(40);
const OPCIONES = { algorithms: ['HS256' as const], issuer: 'AeroPass-NFC', audience: 'AeroPass-NFC-api' };

const docente: UsuarioAutenticado = {
  id: 2,
  username: 'docente',
  personaId: 20,
  nombreCompleto: 'Ana Docente',
  rol: Rol.DOCENTE,
  permisos: [Permiso.ASISTENCIAS_LEER],
  docenteId: 5,
};

function contexto(solicitud: Record<string, unknown>, metadatos: Record<string, unknown> = {}) {
  const handler = () => undefined;
  const reflector = {
    getAllAndOverride: (clave: string) => metadatos[clave],
  } as unknown as Reflector;
  const ctx = {
    getHandler: () => handler,
    getClass: () => Object,
    switchToHttp: () => ({ getRequest: () => solicitud }),
  } as unknown as ExecutionContext;
  return { ctx, reflector };
}

describe('AutenticacionGuard', () => {
  const jwt = new JwtService({ secret: SECRETO, verifyOptions: OPCIONES });
  const firmar = (carga: object, opciones: Record<string, unknown> = {}) =>
    jwt.sign(carga, { issuer: 'AeroPass-NFC', audience: 'AeroPass-NFC-api', expiresIn: '1h', ...opciones });
  const identidad = { obtener: jest.fn(async (id: number) => (id === 2 ? docente : null)) };

  const guard = (metadatos: Record<string, unknown> = {}, solicitud: Record<string, unknown> = {}) => {
    const { ctx, reflector } = contexto(solicitud, metadatos);
    return { ctx, guard: new AutenticacionGuard(reflector, jwt, identidad as unknown as IdentidadService) };
  };

  it('acepta el token del núcleo y adjunta el usuario', async () => {
    const solicitud: Record<string, unknown> = {
      headers: { authorization: `Bearer ${firmar({ sub: 2, username: 'docente', rol: 'DOCENTE' })}` },
    };
    const { ctx, guard: g } = guard({}, solicitud);
    await expect(g.canActivate(ctx)).resolves.toBe(true);
    expect(solicitud.usuario).toBe(docente);
  });

  it('rechaza sin token, con otro emisor o con otro secreto', async () => {
    const casos = [
      {},
      { authorization: 'Basic abc' },
      { authorization: `Bearer ${firmar({ sub: 2 }, { issuer: 'otro' })}` },
      { authorization: `Bearer ${new JwtService({ secret: 'x'.repeat(40) }).sign({ sub: 2 }, { issuer: 'AeroPass-NFC', audience: 'AeroPass-NFC-api' })}` },
    ];
    for (const headers of casos) {
      const { ctx, guard: g } = guard({}, { headers });
      await expect(g.canActivate(ctx)).rejects.toBeInstanceOf(UnauthorizedException);
    }
  });

  it('rechaza un usuario inactivo o inexistente aunque el token sea válido', async () => {
    const { ctx, guard: g } = guard({}, { headers: { authorization: `Bearer ${firmar({ sub: 9 })}` } });
    await expect(g.canActivate(ctx)).rejects.toThrow(/inactivo/);
  });

  it('deja pasar las rutas públicas', async () => {
    const { ctx, guard: g } = guard({ [CLAVE_PUBLICO]: true }, { headers: {} });
    await expect(g.canActivate(ctx)).resolves.toBe(true);
  });
});

describe('AutorizacionGuard', () => {
  it('exige el rol y todos los permisos', () => {
    const ok = contexto({ usuario: docente }, { [CLAVE_ROLES]: [Rol.DOCENTE], [CLAVE_PERMISOS]: [Permiso.ASISTENCIAS_LEER] });
    expect(new AutorizacionGuard(ok.reflector).canActivate(ok.ctx)).toBe(true);

    const sinRol = contexto({ usuario: docente }, { [CLAVE_ROLES]: [Rol.ADMIN] });
    expect(() => new AutorizacionGuard(sinRol.reflector).canActivate(sinRol.ctx)).toThrow(ForbiddenException);

    const sinPermiso = contexto(
      { usuario: docente },
      { [CLAVE_PERMISOS]: [Permiso.ASISTENCIAS_LEER, Permiso.REPORTES_EXPORTAR] },
    );
    expect(() => new AutorizacionGuard(sinPermiso.reflector).canActivate(sinPermiso.ctx)).toThrow(/permiso/);
  });
});

describe('docenteDeAlcance', () => {
  it('limita al DOCENTE a lo suyo y deja ver todo al resto', () => {
    expect(docenteDeAlcance(docente)).toBe(5);
    expect(docenteDeAlcance({ ...docente, rol: Rol.ADMINISTRATIVO, docenteId: null })).toBeNull();
    expect(() => docenteDeAlcance({ ...docente, docenteId: null })).toThrow(ForbiddenException);
  });
});

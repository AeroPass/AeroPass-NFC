import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { NucleoLecturaService } from '../nucleo/nucleo-lectura.service';
import { Rol, type UsuarioAutenticado } from './usuario-autenticado';

const TTL_MS = 30_000;
const MAX_ENTRADAS = 2000;

/**
 * Carga el usuario del token desde el núcleo con las mismas reglas que su
 * JwtStrategy: usuario, persona y rol activos, y nunca ESTUDIANTE. Una caché
 * de 30 s evita consultar el núcleo en cada petición; desactivar un usuario
 * o quitarle un permiso surte efecto como máximo en ese tiempo.
 */
@Injectable()
export class IdentidadService {
  private readonly cache = new Map<number, { usuario: UsuarioAutenticado | null; expira: number }>();

  constructor(
    private readonly nucleo: NucleoLecturaService,
    @InjectDataSource() private readonly ds: DataSource,
  ) {}

  async obtener(usuarioId: number): Promise<UsuarioAutenticado | null> {
    const ahora = Date.now();
    const enCache = this.cache.get(usuarioId);
    if (enCache && enCache.expira > ahora) return enCache.usuario;

    const usuario = await this.cargar(usuarioId);
    if (this.cache.size >= MAX_ENTRADAS) this.cache.clear();
    this.cache.set(usuarioId, { usuario, expira: ahora + TTL_MS });
    return usuario;
  }

  private async cargar(usuarioId: number): Promise<UsuarioAutenticado | null> {
    const fila = await this.nucleo.leerUsuario(usuarioId);
    if (!fila) return null;
    if (fila.usuario_estado !== 'ACTIVO' || fila.persona_estado !== 'ACTIVA' || fila.rol_estado !== 'ACTIVO') {
      return null;
    }
    if (!(Object.values(Rol) as string[]).includes(fila.rol_codigo) || fila.rol_codigo === Rol.ESTUDIANTE) {
      return null;
    }

    const permisos = await this.nucleo.leerPermisosDeRol(fila.rol_codigo);
    let docenteId: number | null = null;
    if (fila.rol_codigo === Rol.DOCENTE) {
      const docentes = (await this.ds.query(
        'SELECT docente_id FROM dim_docente WHERE persona_id = ? LIMIT 1',
        [fila.persona_id],
      )) as Array<{ docente_id: number }>;
      docenteId = docentes[0] ? Number(docentes[0].docente_id) : null;
    }

    return {
      id: Number(fila.usuario_id),
      username: fila.username,
      personaId: Number(fila.persona_id),
      nombreCompleto: fila.nombre_completo,
      rol: fila.rol_codigo as Rol,
      permisos,
      docenteId,
    };
  }
}

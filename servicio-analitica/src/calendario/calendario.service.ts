import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { UsuarioAutenticado } from '../auth/usuario-autenticado';
import { BloqueoService } from '../comun/bloqueo.service';
import { diferenciaDias, esFechaIso, fechaEnZona } from '../comun/fechas';
import { numero } from '../comun/sql';
import { CONFIGURACION, type ConfiguracionAnalitica } from '../config/configuracion';
import { CierreService } from '../sesiones/cierre.service';
import { BLOQUEO_HECHOS } from '../tareas/tareas.service';
import type { ConsultarExcepcionesDto, CrearExcepcionDto } from './calendario.dto';

type Fila = Record<string, unknown>;
const MAX_DIAS_EXCEPCION = 366;

/**
 * Festivos, recesos y clases canceladas. Una sesión que cae en una excepción
 * queda EXCLUIDA: nadie queda AUSENTE y no cuenta en ninguna métrica.
 * Crear o borrar una excepción recalcula al momento las sesiones ya cerradas.
 */
@Injectable()
export class CalendarioService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    @Inject(CONFIGURACION) private readonly config: ConfiguracionAnalitica,
    private readonly bloqueo: BloqueoService,
    private readonly cierre: CierreService,
  ) {}

  async listar(dto: ConsultarExcepcionesDto) {
    const condiciones: string[] = [];
    const parametros: unknown[] = [];
    if (dto.desde) {
      condiciones.push('e.fecha_fin >= ?');
      parametros.push(dto.desde);
    }
    if (dto.hasta) {
      condiciones.push('e.fecha_inicio <= ?');
      parametros.push(dto.hasta);
    }
    const filas = (await this.ds.query(
      `SELECT e.id, e.fecha_inicio, e.fecha_fin, e.alcance, e.grupo_id, e.horario_id, e.tipo, e.motivo,
              e.creado_por_usuario_id, e.creado_en,
              (SELECT MAX(h.grupo_codigo) FROM dim_horario h WHERE h.grupo_id = e.grupo_id) AS grupo_codigo
       FROM calendario_excepcion e
       ${condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : ''}
       ORDER BY e.fecha_inicio DESC, e.id DESC
       LIMIT 1000`,
      parametros,
    )) as Fila[];
    return filas.map((f) => this.formatear(f));
  }

  async crear(dto: CrearExcepcionDto, usuario: UsuarioAutenticado) {
    const fechaFin = dto.fechaFin ?? dto.fechaInicio;
    if (!esFechaIso(dto.fechaInicio) || !esFechaIso(fechaFin)) throw new BadRequestException('Fecha inválida.');
    if (fechaFin < dto.fechaInicio) throw new BadRequestException('fechaFin no puede ser anterior a fechaInicio.');
    if (diferenciaDias(dto.fechaInicio, fechaFin) >= MAX_DIAS_EXCEPCION) {
      throw new BadRequestException(`Una excepción no puede abarcar más de ${MAX_DIAS_EXCEPCION} días.`);
    }

    const grupoId = dto.alcance === 'GRUPO' ? dto.grupoId : null;
    const horarioId = dto.alcance === 'HORARIO' ? dto.horarioId : null;
    if (dto.alcance === 'GRUPO') {
      if (!grupoId) throw new BadRequestException('grupoId es obligatorio cuando el alcance es GRUPO.');
      await this.exigirExistencia('SELECT 1 FROM dim_horario WHERE grupo_id = ? LIMIT 1', grupoId, 'El grupo no existe.');
    }
    if (dto.alcance === 'HORARIO') {
      if (!horarioId) throw new BadRequestException('horarioId es obligatorio cuando el alcance es HORARIO.');
      await this.exigirExistencia('SELECT 1 FROM dim_horario WHERE horario_id = ?', horarioId, 'El horario no existe.');
    }

    const resultado = await this.bloqueo.ejecutar(
      BLOQUEO_HECHOS,
      async () => {
        const insercion = (await this.ds.query(
          `INSERT INTO calendario_excepcion
             (fecha_inicio, fecha_fin, alcance, grupo_id, horario_id, tipo, motivo, creado_por_usuario_id, creado_en)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(3))`,
          [dto.fechaInicio, fechaFin, dto.alcance, grupoId ?? null, horarioId ?? null, dto.tipo, dto.motivo, usuario.id],
        )) as { insertId?: number };
        const recalculo = await this.recalcularSiAplica(dto.fechaInicio, fechaFin, grupoId ?? null, horarioId ?? null);
        return { id: numero(insercion?.insertId), recalculo };
      },
      60,
    );
    if (!resultado.ejecutado || !resultado.resultado) {
      throw new ConflictException('Hay un recálculo en curso; intente en unos segundos.');
    }
    const [fila] = (await this.ds.query('SELECT * FROM calendario_excepcion WHERE id = ?', [
      resultado.resultado.id,
    ])) as Fila[];
    return { excepcion: this.formatear(fila), sesionesRecalculadas: resultado.resultado.recalculo };
  }

  async eliminar(id: number) {
    const [fila] = (await this.ds.query('SELECT * FROM calendario_excepcion WHERE id = ?', [id])) as Fila[];
    if (!fila) throw new NotFoundException('La excepción no existe.');

    const resultado = await this.bloqueo.ejecutar(
      BLOQUEO_HECHOS,
      async () => {
        await this.ds.query('DELETE FROM calendario_excepcion WHERE id = ?', [id]);
        return this.recalcularSiAplica(
          String(fila.fecha_inicio),
          String(fila.fecha_fin),
          fila.grupo_id === null ? null : numero(fila.grupo_id),
          fila.horario_id === null ? null : numero(fila.horario_id),
        );
      },
      60,
    );
    if (!resultado.ejecutado) throw new ConflictException('Hay un recálculo en curso; intente en unos segundos.');
    return { eliminada: this.formatear(fila), sesionesRecalculadas: resultado.resultado };
  }

  /** Solo las fechas que ya llegaron pueden tener sesiones cerradas que corregir. */
  private async recalcularSiAplica(desde: string, hasta: string, grupoId: number | null, horarioId: number | null) {
    const hoy = fechaEnZona(this.config.reglas.zonaHoraria);
    if (desde > hoy) return null;
    return this.cierre.recalcular(desde, hasta < hoy ? hasta : hoy, { grupoId, horarioId });
  }

  private async exigirExistencia(sql: string, id: number, mensaje: string): Promise<void> {
    const filas = (await this.ds.query(sql, [id])) as Fila[];
    if (!filas.length) throw new NotFoundException(mensaje);
  }

  private formatear(f: Fila) {
    return {
      id: numero(f.id),
      fechaInicio: f.fecha_inicio,
      fechaFin: f.fecha_fin,
      alcance: f.alcance,
      grupoId: f.grupo_id === null ? null : numero(f.grupo_id),
      grupoCodigo: f.grupo_codigo ?? null,
      horarioId: f.horario_id === null ? null : numero(f.horario_id),
      tipo: f.tipo,
      motivo: f.motivo,
      creadoPorUsuarioId: numero(f.creado_por_usuario_id),
      creadoEn: f.creado_en,
    };
  }
}

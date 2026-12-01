import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { fechaHoraEnZona, maxFecha, rangoFechas, sumarDias, sumarMinutos } from '../comun/fechas';
import { numero } from '../comun/sql';
import { CONFIGURACION, type ConfiguracionAnalitica } from '../config/configuracion';
import { HechosService } from '../ingesta/hechos.service';
import {
  condicionHorarioProgramado,
  condicionMatriculaVigente,
  parametrosHorarioProgramado,
  parametrosMatriculaVigente,
  subconsultaExcepcion,
} from './programacion-sql';

interface SesionCandidata {
  horario_id: number;
  hora_fin: string;
  excepcion_id: number | null;
}

export interface ResultadoCierre {
  fechas: number;
  cerradas: number;
  excluidas: number;
  ausentes: number;
}

/**
 * Cierre de sesiones: cuando una clase termina (hora_fin + margen), cada
 * esperado sin registro queda AUSENTE. Si la fecha tiene una excepción de
 * calendario (festivo, receso, clase cancelada) la sesión queda EXCLUIDA y no
 * cuenta en ninguna métrica.
 */
@Injectable()
export class CierreService {
  private readonly logger = new Logger(CierreService.name);

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    @Inject(CONFIGURACION) private readonly config: ConfiguracionAnalitica,
    private readonly hechos: HechosService,
  ) {}

  /** Revisa la ventana de días configurada y cierra lo que ya terminó. */
  async cerrarPendientes(instante: Date = new Date()): Promise<ResultadoCierre> {
    const ahora = fechaHoraEnZona(this.config.reglas.zonaHoraria, instante);
    const hoy = ahora.slice(0, 10);
    const desde = sumarDias(hoy, -(this.config.reglas.diasVentanaCierre - 1));
    return this.cerrarRango(desde, hoy, ahora);
  }

  async cerrarRango(desde: string, hasta: string, ahora?: string): Promise<ResultadoCierre> {
    const limite = ahora ?? fechaHoraEnZona(this.config.reglas.zonaHoraria);
    const total: ResultadoCierre = { fechas: 0, cerradas: 0, excluidas: 0, ausentes: 0 };
    for (const fecha of rangoFechas(desde, hasta)) {
      if (fecha > limite.slice(0, 10)) break;
      const parcial = await this.cerrarFecha(fecha, limite);
      total.fechas += 1;
      total.cerradas += parcial.cerradas;
      total.excluidas += parcial.excluidas;
      total.ausentes += parcial.ausentes;
    }
    if (total.cerradas || total.excluidas) {
      this.logger.log(`Sesiones cerradas ${desde}..${hasta}: ${JSON.stringify(total)}`);
    }
    return total;
  }

  async cerrarFecha(fecha: string, ahora: string): Promise<ResultadoCierre> {
    const candidatas = (await this.ds.query(
      `SELECT h.horario_id, h.hora_fin, ${subconsultaExcepcion('h')} AS excepcion_id
       FROM dim_horario h
       LEFT JOIN sesion_clase s ON s.horario_id = h.horario_id AND s.fecha = ?
       WHERE s.horario_id IS NULL AND ${condicionHorarioProgramado('h')}`,
      [fecha, fecha, ...parametrosHorarioProgramado(fecha)],
    )) as SesionCandidata[];

    const resultado: ResultadoCierre = { fechas: 1, cerradas: 0, excluidas: 0, ausentes: 0 };
    const margen = this.config.reglas.margenCierreMinutos;

    for (const sesion of candidatas) {
      const excepcionId = sesion.excepcion_id === null ? null : Number(sesion.excepcion_id);
      // Una sesión excluida se marca en cuanto la fecha llega; una normal, al terminar.
      if (excepcionId === null && sumarMinutos(fecha, sesion.hora_fin, margen) > ahora) continue;

      await this.ds.transaction(async (gestor) => {
        if (excepcionId !== null) {
          await gestor.query(
            `INSERT IGNORE INTO sesion_clase (horario_id, fecha, estado, esperados, excepcion_id, cerrada_en)
             VALUES (?, ?, 'EXCLUIDA', 0, ?, NOW(3))`,
            [sesion.horario_id, fecha, excepcionId],
          );
          resultado.excluidas += 1;
          return;
        }
        const [{ esperados }] = (await gestor.query(
          `SELECT COUNT(*) AS esperados
           FROM dim_matricula m
           INNER JOIN dim_horario h ON h.grupo_id = m.grupo_id
           WHERE h.horario_id = ? AND ${condicionMatriculaVigente('m')}`,
          [sesion.horario_id, ...parametrosMatriculaVigente(fecha)],
        )) as Array<{ esperados: string | number }>;
        const insercion = (await gestor.query(
          `INSERT IGNORE INTO sesion_clase (horario_id, fecha, estado, esperados, excepcion_id, cerrada_en)
           VALUES (?, ?, 'CERRADA', ?, NULL, NOW(3))`,
          [sesion.horario_id, fecha, numero(esperados)],
        )) as { affectedRows?: number };
        if (numero(insercion?.affectedRows) === 0) return; // otra réplica la cerró primero
        resultado.cerradas += 1;
        resultado.ausentes += await this.hechos.completarAusentes(
          [{ horarioId: Number(sesion.horario_id), fecha }],
          gestor,
        );
      });
    }
    return resultado;
  }

  /**
   * Reabre las sesiones de un rango (borra su cierre y sus AUSENTE) y las
   * vuelve a cerrar con el calendario actual. Se usa al crear o borrar una
   * excepción de calendario y en el recálculo manual.
   */
  async recalcular(
    desde: string,
    hasta: string,
    filtro: { grupoId?: number | null; horarioId?: number | null } = {},
  ): Promise<ResultadoCierre & { reabiertas: number }> {
    const ahora = fechaHoraEnZona(this.config.reglas.zonaHoraria);
    const hastaEfectivo = hasta > ahora.slice(0, 10) ? ahora.slice(0, 10) : hasta;
    let reabiertas = 0;
    if (desde <= hastaEfectivo) {
      const condiciones: string[] = ['s.fecha BETWEEN ? AND ?'];
      const parametros: unknown[] = [desde, hastaEfectivo];
      if (filtro.horarioId) {
        condiciones.push('s.horario_id = ?');
        parametros.push(filtro.horarioId);
      }
      if (filtro.grupoId) {
        condiciones.push('h.grupo_id = ?');
        parametros.push(filtro.grupoId);
      }
      await this.ds.transaction(async (gestor) => {
        await gestor.query(
          `DELETE f FROM hecho_asistencia_sesion f
           INNER JOIN sesion_clase s ON s.horario_id = f.horario_id AND s.fecha = f.fecha_clase
           INNER JOIN dim_horario h ON h.horario_id = s.horario_id
           WHERE ${condiciones.join(' AND ')} AND f.estado = 'AUSENTE' AND f.asistencia_id IS NULL`,
          parametros,
        );
        const borrado = (await gestor.query(
          `DELETE s FROM sesion_clase s
           INNER JOIN dim_horario h ON h.horario_id = s.horario_id
           WHERE ${condiciones.join(' AND ')}`,
          parametros,
        )) as { affectedRows?: number };
        reabiertas = numero(borrado?.affectedRows);
      });
    }
    const cierre = await this.cerrarRango(desde, maxFecha(desde, hastaEfectivo), ahora);
    return { ...cierre, reabiertas };
  }
}

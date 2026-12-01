import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { enLotes, numero } from '../comun/sql';
import type { FilaAsistenciaNucleo } from '../nucleo/tipos-nucleo';
import { condicionMatriculaVigente, parametrosMatriculaVigente } from '../sesiones/programacion-sql';
import { calcularMinutosRetraso, estadoDesdeResultado } from './mapeo';

export interface ClaveSesion {
  horarioId: number;
  fecha: string;
}

export interface ResultadoAplicacion {
  aplicadas: number;
  eliminadas: number;
  ausentesCompletados: number;
}

const LOTE = 500;
/** 12 valores por fila + la marca de actualización local. */
const FILA_HECHO = `(${Array.from({ length: 12 }, () => '?').join(', ')}, NOW(3))`;

/**
 * Escritura idempotente de la tabla de hechos. Toda ruta que cambia un hecho
 * (sincronización, conciliación, cierre) pasa por aquí, así que aplicar dos
 * veces la misma asistencia deja exactamente el mismo resultado.
 */
@Injectable()
export class HechosService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async aplicarAsistencias(filas: FilaAsistenciaNucleo[]): Promise<ResultadoAplicacion> {
    const total: ResultadoAplicacion = { aplicadas: 0, eliminadas: 0, ausentesCompletados: 0 };
    for (const lote of enLotes(filas, LOTE)) {
      const parcial = await this.ds.transaction((gestor) => this.aplicarLote(gestor, lote));
      total.aplicadas += parcial.aplicadas;
      total.eliminadas += parcial.eliminadas;
      total.ausentesCompletados += parcial.ausentesCompletados;
    }
    return total;
  }

  private async aplicarLote(
    gestor: EntityManager,
    lote: FilaAsistenciaNucleo[],
  ): Promise<ResultadoAplicacion> {
    if (!lote.length) return { aplicadas: 0, eliminadas: 0, ausentesCompletados: 0 };
    const ids = lote.map((f) => Number(f.asistencia_id));

    // 1. Claves donde estaban estas asistencias: si una se anula o cambia de
    //    sesión, esa sesión puede necesitar de nuevo su fila AUSENTE.
    const anteriores = (await gestor.query(
      `SELECT DISTINCT horario_id, fecha_clase FROM hecho_asistencia_sesion
       WHERE asistencia_id IN (?)`,
      [ids],
    )) as Array<{ horario_id: number; fecha_clase: string }>;
    await gestor.query('DELETE FROM hecho_asistencia_sesion WHERE asistencia_id IN (?)', [ids]);

    // 2. Hora de inicio de cada horario para calcular el retraso.
    const horarioIds = [...new Set(lote.map((f) => Number(f.horario_id)))];
    const horarios = (await gestor.query(
      'SELECT horario_id, hora_inicio FROM dim_horario WHERE horario_id IN (?)',
      [horarioIds],
    )) as Array<{ horario_id: number; hora_inicio: string }>;
    const inicioPorHorario = new Map(horarios.map((h) => [Number(h.horario_id), h.hora_inicio]));

    // 3. Upsert de las vigentes. Reemplaza una fila AUSENTE si ya existía.
    const vigentes: unknown[][] = [];
    const sesionesRevisar = new Map<string, ClaveSesion>();
    for (const fila of lote) {
      const estado = estadoDesdeResultado(fila.resultado);
      if (!estado) {
        const clave = { horarioId: Number(fila.horario_id), fecha: fila.fecha_clase };
        sesionesRevisar.set(`${clave.horarioId}|${clave.fecha}`, clave);
        continue;
      }
      vigentes.push([
        Number(fila.horario_id),
        fila.fecha_clase,
        Number(fila.estudiante_id),
        estado,
        Number(fila.asistencia_id),
        fila.fuente,
        fila.hora_registro,
        calcularMinutosRetraso(estado, fila.hora_registro, inicioPorHorario.get(Number(fila.horario_id))),
        fila.tarjeta_id === null ? null : Number(fila.tarjeta_id),
        fila.dispositivo_id === null ? null : Number(fila.dispositivo_id),
        fila.observaciones,
        numero(fila.actualizado_epoch),
      ]);
    }
    if (vigentes.length) {
      await gestor.query(
        `INSERT INTO hecho_asistencia_sesion
           (horario_id, fecha_clase, estudiante_id, estado, asistencia_id, fuente, hora_registro,
            minutos_retraso, tarjeta_id, dispositivo_id, observaciones, origen_actualizado_epoch,
            actualizado_en)
         VALUES ${Array.from({ length: vigentes.length }, () => FILA_HECHO).join(', ')}
         ON DUPLICATE KEY UPDATE
           estado = VALUES(estado),
           asistencia_id = VALUES(asistencia_id),
           fuente = VALUES(fuente),
           hora_registro = VALUES(hora_registro),
           minutos_retraso = VALUES(minutos_retraso),
           tarjeta_id = VALUES(tarjeta_id),
           dispositivo_id = VALUES(dispositivo_id),
           observaciones = VALUES(observaciones),
           origen_actualizado_epoch = VALUES(origen_actualizado_epoch),
           actualizado_en = VALUES(actualizado_en)`,
        vigentes.flat(),
      );
    }

    // 4. Las sesiones que perdieron un registro vuelven a tener AUSENTE si ya cerraron.
    for (const fila of anteriores) {
      const clave = { horarioId: Number(fila.horario_id), fecha: fila.fecha_clase };
      sesionesRevisar.set(`${clave.horarioId}|${clave.fecha}`, clave);
    }
    const ausentesCompletados = await this.completarAusentes([...sesionesRevisar.values()], gestor);

    return {
      aplicadas: vigentes.length,
      eliminadas: lote.length - vigentes.length,
      ausentesCompletados,
    };
  }

  /**
   * Inserta AUSENTE para cada esperado sin registro en las sesiones dadas, solo
   * si la sesión ya está CERRADA. No toca a quien ya tiene registro.
   */
  async completarAusentes(sesiones: ClaveSesion[], gestor?: EntityManager): Promise<number> {
    let insertadas = 0;
    for (const sesion of sesiones) {
      const resultado = (await (gestor ?? this.ds).query(
        `INSERT IGNORE INTO hecho_asistencia_sesion
           (horario_id, fecha_clase, estudiante_id, estado, actualizado_en)
         SELECT s.horario_id, s.fecha, m.estudiante_id, 'AUSENTE', NOW(3)
         FROM sesion_clase s
         INNER JOIN dim_horario h ON h.horario_id = s.horario_id
         INNER JOIN dim_matricula m ON m.grupo_id = h.grupo_id
         WHERE s.horario_id = ? AND s.fecha = ? AND s.estado = 'CERRADA'
           AND ${condicionMatriculaVigente('m')}`,
        [sesion.horarioId, sesion.fecha, ...parametrosMatriculaVigente(sesion.fecha)],
      )) as { affectedRows?: number };
      insertadas += numero(resultado?.affectedRows);
    }
    return insertadas;
  }

  /** Igual que completarAusentes, para todas las sesiones cerradas de una fecha. */
  async completarAusentesDeFecha(fecha: string): Promise<number> {
    const resultado = (await this.ds.query(
      `INSERT IGNORE INTO hecho_asistencia_sesion
         (horario_id, fecha_clase, estudiante_id, estado, actualizado_en)
       SELECT s.horario_id, s.fecha, m.estudiante_id, 'AUSENTE', NOW(3)
       FROM sesion_clase s
       INNER JOIN dim_horario h ON h.horario_id = s.horario_id
       INNER JOIN dim_matricula m ON m.grupo_id = h.grupo_id
       WHERE s.fecha = ? AND s.estado = 'CERRADA' AND ${condicionMatriculaVigente('m')}`,
      [fecha, ...parametrosMatriculaVigente(fecha)],
    )) as { affectedRows?: number };
    return numero(resultado?.affectedRows);
  }

  /** Quita las filas AUSENTE de una sesión (se recalculan al volver a cerrarla). */
  async quitarAusentes(sesion: ClaveSesion, gestor?: EntityManager): Promise<number> {
    const resultado = (await (gestor ?? this.ds).query(
      `DELETE FROM hecho_asistencia_sesion
       WHERE horario_id = ? AND fecha_clase = ? AND estado = 'AUSENTE' AND asistencia_id IS NULL`,
      [sesion.horarioId, sesion.fecha],
    )) as { affectedRows?: number };
    return numero(resultado?.affectedRows);
  }
}

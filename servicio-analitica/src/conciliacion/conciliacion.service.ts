import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { fechaEnZona, rangoFechas, sumarDias } from '../comun/fechas';
import { numero } from '../comun/sql';
import { CONFIGURACION, type ConfiguracionAnalitica } from '../config/configuracion';
import { HechosService } from '../ingesta/hechos.service';
import { NucleoLecturaService } from '../nucleo/nucleo-lectura.service';
import { CierreService } from '../sesiones/cierre.service';

export interface ResultadoConciliacion {
  id: number;
  desde: string;
  hasta: string;
  filasNucleo: number;
  filasEliminadas: number;
  diferenciaInicial: number;
}

/**
 * Red de seguridad nocturna: compara día por día las asistencias del núcleo con
 * la base analítica, reaplica todas (idempotente), elimina las que ya no existen
 * en el núcleo y vuelve a cerrar lo pendiente. Corrige cualquier cambio que la
 * lectura incremental no haya visto (por ejemplo, un borrado físico).
 */
@Injectable()
export class ConciliacionService {
  private readonly logger = new Logger(ConciliacionService.name);

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    @Inject(CONFIGURACION) private readonly config: ConfiguracionAnalitica,
    private readonly nucleo: NucleoLecturaService,
    private readonly hechos: HechosService,
    private readonly cierre: CierreService,
  ) {}

  async conciliarUltimosDias(): Promise<ResultadoConciliacion> {
    const hoy = fechaEnZona(this.config.reglas.zonaHoraria);
    return this.conciliar(sumarDias(hoy, -(this.config.tareas.diasConciliacion - 1)), hoy);
  }

  async conciliar(desde: string, hasta: string): Promise<ResultadoConciliacion> {
    const insercion = (await this.ds.query(
      `INSERT INTO conciliacion_ejecucion (iniciada_en, desde, hasta, estado)
       VALUES (NOW(3), ?, ?, 'EN_CURSO')`,
      [desde, hasta],
    )) as { insertId?: number };
    const id = numero(insercion?.insertId);
    const resultado: ResultadoConciliacion = {
      id,
      desde,
      hasta,
      filasNucleo: 0,
      filasEliminadas: 0,
      diferenciaInicial: 0,
    };

    try {
      for (const fecha of rangoFechas(desde, hasta)) {
        const filas = await this.nucleo.leerAsistenciasDeFecha(fecha);
        const vigentesNucleo = filas.filter((f) => f.resultado !== 'ANULADA').length;
        const [{ locales }] = (await this.ds.query(
          `SELECT COUNT(*) AS locales FROM hecho_asistencia_sesion
           WHERE fecha_clase = ? AND asistencia_id IS NOT NULL`,
          [fecha],
        )) as Array<{ locales: string | number }>;
        resultado.diferenciaInicial += Math.abs(vigentesNucleo - numero(locales));
        resultado.filasNucleo += filas.length;

        await this.hechos.aplicarAsistencias(filas);
        resultado.filasEliminadas += await this.eliminarHuerfanas(
          fecha,
          filas.map((f) => Number(f.asistencia_id)),
        );
        await this.hechos.completarAusentesDeFecha(fecha);
      }
      await this.cierre.cerrarRango(desde, hasta);

      await this.ds.query(
        `UPDATE conciliacion_ejecucion
         SET finalizada_en = NOW(3), estado = 'OK', filas_nucleo = ?, filas_eliminadas = ?, diferencia_inicial = ?
         WHERE id = ?`,
        [resultado.filasNucleo, resultado.filasEliminadas, resultado.diferenciaInicial, id],
      );
      const nivel = resultado.diferenciaInicial || resultado.filasEliminadas ? 'warn' : 'log';
      this.logger[nivel](`Conciliación ${desde}..${hasta}: ${JSON.stringify(resultado)}`);
      return resultado;
    } catch (error) {
      await this.ds
        .query(
          `UPDATE conciliacion_ejecucion SET finalizada_en = NOW(3), estado = 'ERROR', error = ? WHERE id = ?`,
          [String(error instanceof Error ? error.message : error).slice(0, 500), id],
        )
        .catch(() => undefined);
      throw error;
    }
  }

  /** Hechos con una asistencia que ya no existe en el núcleo para esa fecha. */
  private async eliminarHuerfanas(fecha: string, idsNucleo: number[]): Promise<number> {
    const locales = (await this.ds.query(
      `SELECT asistencia_id, horario_id FROM hecho_asistencia_sesion
       WHERE fecha_clase = ? AND asistencia_id IS NOT NULL`,
      [fecha],
    )) as Array<{ asistencia_id: number; horario_id: number }>;
    const existentes = new Set(idsNucleo);
    const huerfanas = locales.filter((f) => !existentes.has(Number(f.asistencia_id)));
    if (!huerfanas.length) return 0;

    await this.ds.transaction(async (gestor) => {
      await gestor.query('DELETE FROM hecho_asistencia_sesion WHERE asistencia_id IN (?)', [
        huerfanas.map((f) => Number(f.asistencia_id)),
      ]);
      const horarios = [...new Set(huerfanas.map((f) => Number(f.horario_id)))];
      await this.hechos.completarAusentes(
        horarios.map((horarioId) => ({ horarioId, fecha })),
        gestor,
      );
    });
    return huerfanas.length;
  }
}

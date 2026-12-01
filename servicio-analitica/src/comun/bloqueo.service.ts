import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

export interface ResultadoBloqueo<T> {
  ejecutado: boolean;
  resultado?: T;
}

/**
 * Exclusión mutua entre réplicas con los bloqueos con nombre de MySQL
 * (GET_LOCK). A diferencia del setInterval del núcleo, si se levantan varias
 * instancias del servicio solo una ejecuta cada tarea a la vez.
 */
@Injectable()
export class BloqueoService {
  private readonly logger = new Logger(BloqueoService.name);

  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async ejecutar<T>(
    nombre: string,
    tarea: () => Promise<T>,
    esperaSegundos = 0,
  ): Promise<ResultadoBloqueo<T>> {
    const clave = `aeropass_analitica:${nombre}`.slice(0, 64);
    const sesion = this.ds.createQueryRunner();
    await sesion.connect();
    try {
      const [fila] = (await sesion.query('SELECT GET_LOCK(?, ?) AS obtenido', [
        clave,
        esperaSegundos,
      ])) as Array<{ obtenido: number | string | null }>;
      if (Number(fila?.obtenido) !== 1) return { ejecutado: false };
      try {
        return { ejecutado: true, resultado: await tarea() };
      } finally {
        await sesion.query('SELECT RELEASE_LOCK(?)', [clave]).catch((error: unknown) => {
          this.logger.warn(`No se pudo liberar el bloqueo ${clave}: ${String(error)}`);
        });
      }
    } finally {
      await sesion.release();
    }
  }
}

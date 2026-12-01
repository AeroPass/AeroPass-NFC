import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

/** Marcas de agua y bitácora de las tareas (tabla sync_estado). */
@Injectable()
export class EstadoSincronizacionService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async leer(clave: string): Promise<string | null> {
    const filas = (await this.ds.query('SELECT valor FROM sync_estado WHERE clave = ?', [
      clave,
    ])) as Array<{ valor: string }>;
    return filas[0]?.valor ?? null;
  }

  async guardar(clave: string, valor: string, gestor?: EntityManager): Promise<void> {
    await (gestor ?? this.ds).query(
      `INSERT INTO sync_estado (clave, valor, actualizado_en) VALUES (?, ?, NOW(3))
       ON DUPLICATE KEY UPDATE valor = VALUES(valor), actualizado_en = VALUES(actualizado_en)`,
      [clave, valor],
    );
  }

  async todos(): Promise<Array<{ clave: string; valor: string; actualizadoEn: string }>> {
    const filas = (await this.ds.query(
      'SELECT clave, valor, actualizado_en FROM sync_estado ORDER BY clave',
    )) as Array<{ clave: string; valor: string; actualizado_en: string }>;
    return filas.map((f) => ({ clave: f.clave, valor: f.valor, actualizadoEn: f.actualizado_en }));
  }
}

import type { TypeOrmModuleOptions } from '@nestjs/typeorm';
import type { ConexionBd } from '../config/configuracion';
import { EsquemaInicial1764460800000 } from './migraciones/1764460800000-EsquemaInicial';

/** Nombre de la conexión de solo lectura hacia las vistas contrato del núcleo. */
export const NUCLEO = 'NUCLEO';

const comunes = {
  type: 'mysql' as const,
  // Fechas y horas como texto: evita conversiones por la zona del servidor.
  dateStrings: true,
  charset: 'utf8mb4',
  entities: [],
  synchronize: false,
};

export function opcionesBaseAnalitica(conexion: ConexionBd): TypeOrmModuleOptions {
  return {
    ...comunes,
    host: conexion.host,
    port: conexion.puerto,
    username: conexion.usuario,
    password: conexion.contrasena,
    database: conexion.nombre,
    logging: conexion.registrarConsultas,
    migrations: [EsquemaInicial1764460800000],
    migrationsRun: true,
    migrationsTableName: 'migraciones_analitica',
    extra: { connectionLimit: 10 },
  };
}

export function opcionesBaseNucleo(conexion: ConexionBd): TypeOrmModuleOptions {
  return {
    ...comunes,
    name: NUCLEO,
    host: conexion.host,
    port: conexion.puerto,
    username: conexion.usuario,
    password: conexion.contrasena,
    database: conexion.nombre,
    logging: conexion.registrarConsultas,
    migrationsRun: false,
    extra: { connectionLimit: 4 },
  };
}

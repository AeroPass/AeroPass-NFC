import { readFileSync } from 'node:fs';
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

/** TLS y autenticación caching_sha2_password (ver ConexionBd.permitirClavePublica). */
export function opcionesSeguridad(conexion: ConexionBd) {
  return {
    ssl: conexion.ssl
      ? {
          rejectUnauthorized: true,
          ...(conexion.sslCa ? { ca: readFileSync(conexion.sslCa, 'utf8') } : {}),
        }
      : undefined,
    allowPublicKeyRetrieval: conexion.permitirClavePublica,
  };
}

function conexionBase(conexion: ConexionBd, limite: number) {
  const { ssl, allowPublicKeyRetrieval } = opcionesSeguridad(conexion);
  return {
    ...comunes,
    host: conexion.host,
    port: conexion.puerto,
    username: conexion.usuario,
    password: conexion.contrasena,
    database: conexion.nombre,
    logging: conexion.registrarConsultas,
    ssl,
    // TypeORM entrega "extra" tal cual a mysql2.
    extra: { connectionLimit: limite, allowPublicKeyRetrieval },
  };
}

export function opcionesBaseAnalitica(conexion: ConexionBd): TypeOrmModuleOptions {
  return {
    ...conexionBase(conexion, 10),
    migrations: [EsquemaInicial1764460800000],
    migrationsRun: true,
    migrationsTableName: 'migraciones_analitica',
  };
}

export function opcionesBaseNucleo(conexion: ConexionBd): TypeOrmModuleOptions {
  return {
    ...conexionBase(conexion, 4),
    name: NUCLEO,
    migrationsRun: false,
  };
}

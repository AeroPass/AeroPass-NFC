import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConexionBd } from '../config/configuracion';
import { NUCLEO, opcionesBaseAnalitica, opcionesBaseNucleo, opcionesSeguridad } from './opciones-bd';

const conexion: ConexionBd = {
  host: 'localhost',
  puerto: 3306,
  usuario: 'u',
  contrasena: 'p',
  nombre: 'bd',
  registrarConsultas: false,
  ssl: false,
  sslCa: null,
  permitirClavePublica: false,
};

describe('opciones de conexión', () => {
  it('por defecto no usa TLS ni pide la clave pública del servidor', () => {
    expect(opcionesSeguridad(conexion)).toEqual({ ssl: undefined, allowPublicKeyRetrieval: false });
  });

  it('entrega allowPublicKeyRetrieval a mysql2 a través de extra', () => {
    const opciones = opcionesBaseAnalitica({ ...conexion, permitirClavePublica: true }) as { extra: object };
    expect(opciones.extra).toEqual({ connectionLimit: 10, allowPublicKeyRetrieval: true });
  });

  it('con ssl verifica el certificado y carga la CA indicada', () => {
    const carpeta = mkdtempSync(join(tmpdir(), 'ca-'));
    const ca = join(carpeta, 'ca.pem');
    writeFileSync(ca, 'CERTIFICADO');
    try {
      expect(opcionesSeguridad({ ...conexion, ssl: true }).ssl).toEqual({ rejectUnauthorized: true });
      expect(opcionesSeguridad({ ...conexion, ssl: true, sslCa: ca }).ssl).toEqual({
        rejectUnauthorized: true,
        ca: 'CERTIFICADO',
      });
    } finally {
      rmSync(carpeta, { recursive: true, force: true });
    }
  });

  it('la conexión del núcleo no ejecuta migraciones', () => {
    const opciones = opcionesBaseNucleo(conexion) as { name: string; migrationsRun: boolean };
    expect(opciones.name).toBe(NUCLEO);
    expect(opciones.migrationsRun).toBe(false);
  });
});

import { cargarConfiguracion } from './configuracion';

const base = {
  JWT_SECRET: 'x'.repeat(40),
  ANALITICA_DB_HOST: 'localhost',
  ANALITICA_DB_USERNAME: 'analitica_app',
  NUCLEO_DB_HOST: 'localhost',
  NUCLEO_DB_USERNAME: 'analitica_ro',
};

describe('cargarConfiguracion', () => {
  it('aplica valores por defecto razonables', () => {
    const config = cargarConfiguracion(base);
    expect(config.aplicacion.puerto).toBe(3100);
    expect(config.aplicacion.prefijoApi).toBe('api');
    expect(config.baseAnalitica.nombre).toBe('aeropass_analitica');
    expect(config.baseNucleo.nombre).toBe('control_acceso_nfc');
    expect(config.reglas).toMatchObject({
      zonaHoraria: 'America/Bogota',
      margenCierreMinutos: 15,
      umbralFallasPorcentaje: 20,
      rachaAlerta: 3,
    });
    expect(config.jwt).toMatchObject({ emisor: 'AeroPass-NFC', audiencia: 'AeroPass-NFC-api' });
  });

  it('exige un secreto JWT real', () => {
    expect(() => cargarConfiguracion({ ...base, JWT_SECRET: 'corto' })).toThrow(/JWT_SECRET/);
    expect(() => cargarConfiguracion({ ...base, JWT_SECRET: `CAMBIAR_${'x'.repeat(40)}` })).toThrow(/JWT_SECRET/);
  });

  it('rechaza zonas horarias, horas y números inválidos', () => {
    expect(() => cargarConfiguracion({ ...base, ATTENDANCE_TIME_ZONE: 'Marte/Olympus' })).toThrow(/ATTENDANCE_TIME_ZONE/);
    expect(() => cargarConfiguracion({ ...base, ANALITICA_HORA_CONCILIACION: '25:00' })).toThrow(/HORA_CONCILIACION/);
    expect(() => cargarConfiguracion({ ...base, ANALITICA_UMBRAL_FALLAS_PORCENTAJE: '0' })).toThrow(/UMBRAL/);
    expect(() => cargarConfiguracion({ ...base, ANALITICA_TAREAS_HABILITADAS: 'si' })).toThrow(/true/);
  });

  it('exige las conexiones', () => {
    const { NUCLEO_DB_HOST: _omitido, ...sinNucleo } = base;
    expect(() => cargarConfiguracion(sinNucleo)).toThrow(/NUCLEO_DB_HOST/);
  });

  it('lee TLS y la recuperación de clave pública por conexión', () => {
    const porDefecto = cargarConfiguracion(base);
    expect(porDefecto.baseAnalitica).toMatchObject({ ssl: false, sslCa: null, permitirClavePublica: false });

    const config = cargarConfiguracion({
      ...base,
      ANALITICA_DB_SSL: 'true',
      ANALITICA_DB_SSL_CA: '/certs/ca.pem',
      NUCLEO_DB_ALLOW_PUBLIC_KEY_RETRIEVAL: 'true',
    });
    expect(config.baseAnalitica).toMatchObject({ ssl: true, sslCa: '/certs/ca.pem', permitirClavePublica: false });
    expect(config.baseNucleo).toMatchObject({ ssl: false, permitirClavePublica: true });

    expect(() => cargarConfiguracion({ ...base, NUCLEO_DB_SSL_CA: '/certs/ca.pem' })).toThrow(/NUCLEO_DB_SSL=true/);
  });

  it('lee la lista de orígenes CORS', () => {
    const config = cargarConfiguracion({ ...base, CORS_ORIGENES: 'http://localhost:5500, http://127.0.0.1:5500' });
    expect(config.aplicacion.origenesCors).toEqual(['http://localhost:5500', 'http://127.0.0.1:5500']);
  });
});

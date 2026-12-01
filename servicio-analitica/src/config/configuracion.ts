/**
 * Configuración tipada del servicio, leída y validada una sola vez al arrancar.
 * Un valor inválido detiene el arranque con un mensaje claro, igual que el núcleo.
 */

export const CONFIGURACION = Symbol('CONFIGURACION');

export interface ConexionBd {
  host: string;
  puerto: number;
  usuario: string;
  contrasena: string;
  nombre: string;
  registrarConsultas: boolean;
  /** Conexión cifrada (TLS) con verificación del certificado del servidor. */
  ssl: boolean;
  /** Ruta a la CA que firmó el certificado del servidor (opcional, solo con ssl). */
  sslCa: string | null;
  /**
   * Con caching_sha2_password (por defecto en MySQL 8) y sin TLS, la primera
   * conexión tras reiniciar MySQL necesita la clave pública RSA del servidor.
   * mysql2 ≥ 3.25 no la pide salvo que se permita aquí. Úselo solo en redes
   * de confianza (localhost, contenedor de CI); en producción prefiera ssl.
   */
  permitirClavePublica: boolean;
}

export interface ConfiguracionAnalitica {
  aplicacion: {
    puerto: number;
    prefijoApi: string;
    origenesCors: string[];
    tareasHabilitadas: boolean;
  };
  baseAnalitica: ConexionBd;
  baseNucleo: ConexionBd;
  jwt: {
    secreto: string;
    emisor: string;
    audiencia: string;
  };
  reglas: {
    zonaHoraria: string;
    margenCierreMinutos: number;
    umbralFallasPorcentaje: number;
    rachaAlerta: number;
    diasVentanaCierre: number;
    diasConsultaPorDefecto: number;
  };
  tareas: {
    intervaloAsistenciasSegundos: number;
    solapeSegundos: number;
    loteSincronizacion: number;
    intervaloCatalogosMinutos: number;
    intervaloCierreMinutos: number;
    horaConciliacion: string;
    diasConciliacion: number;
    intervaloExportesSegundos: number;
  };
  exportes: {
    directorio: string;
    horasExpiracion: number;
    pdfMaxFilas: number;
  };
}

type Entorno = Record<string, string | undefined>;

class LectorEntorno {
  constructor(private readonly entorno: Entorno) {}

  texto(nombre: string, defecto?: string): string {
    const valor = this.entorno[nombre]?.trim();
    if (valor) return valor;
    if (defecto !== undefined) return defecto;
    throw new Error(`La variable de entorno ${nombre} es obligatoria.`);
  }

  entero(nombre: string, minimo: number, maximo: number, defecto?: number): number {
    const crudo = this.entorno[nombre]?.trim();
    if (!crudo && defecto !== undefined) return defecto;
    const valor = Number(this.texto(nombre));
    if (!Number.isSafeInteger(valor) || valor < minimo || valor > maximo) {
      throw new Error(`${nombre} debe ser un número entero entre ${minimo} y ${maximo}.`);
    }
    return valor;
  }

  booleano(nombre: string, defecto?: boolean): boolean {
    const crudo = this.entorno[nombre]?.trim();
    if (!crudo && defecto !== undefined) return defecto;
    const valor = this.texto(nombre).toLowerCase();
    if (valor !== 'true' && valor !== 'false') {
      throw new Error(`${nombre} debe ser "true" o "false".`);
    }
    return valor === 'true';
  }

  lista(nombre: string): string[] {
    return (this.entorno[nombre] ?? '')
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);
  }

  conexion(prefijo: string, nombrePorDefecto: string): ConexionBd {
    const ssl = this.booleano(`${prefijo}_DB_SSL`, false);
    const sslCa = this.entorno[`${prefijo}_DB_SSL_CA`]?.trim() || null;
    if (sslCa && !ssl) {
      throw new Error(`${prefijo}_DB_SSL_CA solo tiene efecto con ${prefijo}_DB_SSL=true.`);
    }
    return {
      host: this.texto(`${prefijo}_DB_HOST`),
      puerto: this.entero(`${prefijo}_DB_PORT`, 1, 65535, 3306),
      usuario: this.texto(`${prefijo}_DB_USERNAME`),
      contrasena: this.texto(`${prefijo}_DB_PASSWORD`, ''),
      nombre: this.texto(`${prefijo}_DB_DATABASE`, nombrePorDefecto),
      registrarConsultas: this.booleano(`${prefijo}_DB_LOGGING`, false),
      ssl,
      sslCa,
      permitirClavePublica: this.booleano(`${prefijo}_DB_ALLOW_PUBLIC_KEY_RETRIEVAL`, false),
    };
  }
}

export function esZonaHorariaValida(zona: string): boolean {
  try {
    new Intl.DateTimeFormat('es', { timeZone: zona });
    return true;
  } catch {
    return false;
  }
}

export function cargarConfiguracion(entorno: Entorno = process.env): ConfiguracionAnalitica {
  const leer = new LectorEntorno(entorno);

  const secretoJwt = leer.texto('JWT_SECRET');
  if (secretoJwt.length < 32 || secretoJwt.startsWith('CAMBIAR_')) {
    throw new Error('JWT_SECRET debe tener al menos 32 caracteres y ser el mismo del núcleo.');
  }

  const prefijoApi = leer.texto('API_PREFIX', 'api').replace(/^\/+|\/+$/g, '');
  if (!prefijoApi) throw new Error('API_PREFIX no puede estar vacío.');

  const zonaHoraria = leer.texto('ATTENDANCE_TIME_ZONE', 'America/Bogota');
  if (!esZonaHorariaValida(zonaHoraria)) {
    throw new Error('ATTENDANCE_TIME_ZONE debe ser una zona horaria IANA válida.');
  }

  const horaConciliacion = leer.texto('ANALITICA_HORA_CONCILIACION', '02:30');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(horaConciliacion)) {
    throw new Error('ANALITICA_HORA_CONCILIACION debe tener el formato HH:MM (24 h).');
  }

  return {
    aplicacion: {
      puerto: leer.entero('PORT', 1, 65535, 3100),
      prefijoApi,
      origenesCors: leer.lista('CORS_ORIGENES'),
      tareasHabilitadas: leer.booleano('ANALITICA_TAREAS_HABILITADAS', true),
    },
    baseAnalitica: leer.conexion('ANALITICA', 'aeropass_analitica'),
    baseNucleo: leer.conexion('NUCLEO', 'control_acceso_nfc'),
    jwt: {
      secreto: secretoJwt,
      emisor: leer.texto('JWT_ISSUER', 'AeroPass-NFC'),
      audiencia: leer.texto('JWT_AUDIENCE', 'AeroPass-NFC-api'),
    },
    reglas: {
      zonaHoraria,
      margenCierreMinutos: leer.entero('ANALITICA_MARGEN_CIERRE_MINUTOS', 0, 1440, 15),
      umbralFallasPorcentaje: leer.entero('ANALITICA_UMBRAL_FALLAS_PORCENTAJE', 1, 100, 20),
      rachaAlerta: leer.entero('ANALITICA_RACHA_ALERTA', 1, 100, 3),
      diasVentanaCierre: leer.entero('ANALITICA_DIAS_CIERRE', 1, 400, 14),
      diasConsultaPorDefecto: leer.entero('ANALITICA_DIAS_CONSULTA', 1, 400, 30),
    },
    tareas: {
      intervaloAsistenciasSegundos: leer.entero('ANALITICA_INTERVALO_ASISTENCIAS_SEGUNDOS', 2, 3600, 15),
      solapeSegundos: leer.entero('ANALITICA_SOLAPE_SEGUNDOS', 0, 3600, 60),
      loteSincronizacion: leer.entero('ANALITICA_LOTE_SINCRONIZACION', 50, 10000, 1000),
      intervaloCatalogosMinutos: leer.entero('ANALITICA_INTERVALO_CATALOGOS_MINUTOS', 1, 1440, 10),
      intervaloCierreMinutos: leer.entero('ANALITICA_INTERVALO_CIERRE_MINUTOS', 1, 120, 5),
      horaConciliacion,
      diasConciliacion: leer.entero('ANALITICA_DIAS_CONCILIACION', 1, 400, 35),
      intervaloExportesSegundos: leer.entero('EXPORTES_INTERVALO_SEGUNDOS', 1, 600, 5),
    },
    exportes: {
      directorio: leer.texto('EXPORTES_DIRECTORIO', './exportes'),
      horasExpiracion: leer.entero('EXPORTES_HORAS_EXPIRACION', 1, 720, 24),
      pdfMaxFilas: leer.entero('EXPORTES_PDF_MAX_FILAS', 100, 200000, 20000),
    },
  };
}

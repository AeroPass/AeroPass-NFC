/**
 * Prueba de integración de punta a punta contra un MySQL 8 real.
 *
 * Crea dos bases temporales (analitica_it_nucleo y analitica_it), aplica el
 * esquema del núcleo, las vistas contrato (sql/01) y los permisos (sql/03),
 * siembra datos, levanta el servicio completo y lo recorre por HTTP.
 * Al final borra ambas bases.
 *
 *   IT_MYSQL_HOST=localhost IT_MYSQL_USER=root IT_MYSQL_PASSWORD=... npm run test:integracion
 *
 * Sin IT_MYSQL_HOST la suite se omite.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mysql from 'mysql2/promise';
import { AppModule } from '../src/app.module';
import { FiltroExcepciones } from '../src/comun/filtro-excepciones';
import { diaSemanaIso, fechaEnZona, sumarDias } from '../src/comun/fechas';
import { ConciliacionService } from '../src/conciliacion/conciliacion.service';
import { ExportesService } from '../src/exportes/exportes.service';
import { CatalogosService } from '../src/ingesta/catalogos.service';
import { TareasService } from '../src/tareas/tareas.service';

const conexion = {
  host: process.env.IT_MYSQL_HOST ?? '',
  port: Number(process.env.IT_MYSQL_PORT ?? 3306),
  user: process.env.IT_MYSQL_USER ?? 'root',
  password: process.env.IT_MYSQL_PASSWORD ?? '',
  // MySQL de prueba (localhost o contenedor de CI) sin TLS y con caching_sha2_password:
  // la primera conexión necesita la clave pública RSA del servidor.
  allowPublicKeyRetrieval: true,
};
const BD_NUCLEO = 'analitica_it_nucleo';
const BD_ANALITICA = 'analitica_it';
const SECRETO = `integracion-${'x'.repeat(40)}`;
const raiz = join(__dirname, '..');

const describirSiHayMysql = conexion.host ? describe : describe.skip;
jest.setTimeout(120_000);

describirSiHayMysql('servicio de analítica · integración con MySQL', () => {
  const hoy = fechaEnZona('America/Bogota');
  const d8 = sumarDias(hoy, -8);
  const d1 = sumarDias(hoy, -1); // mismo día de la semana que d8
  let admin: mysql.Connection;
  let analitica: mysql.Connection;
  let app: INestApplication;
  let base: string;
  let directorioExportes: string;
  const token: Record<'admin' | 'docenteA' | 'administrativo', string> = { admin: '', docenteA: '', administrativo: '' };

  async function api(metodo: string, ruta: string, quien?: keyof typeof token, cuerpo?: unknown) {
    const respuesta = await fetch(`${base}${ruta}`, {
      method: metodo,
      headers: {
        ...(quien ? { Authorization: `Bearer ${token[quien]}` } : {}),
        ...(cuerpo ? { 'Content-Type': 'application/json' } : {}),
      },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });
    const texto = await respuesta.text();
    let json: any = null;
    try {
      json = JSON.parse(texto);
    } catch {
      json = null;
    }
    return { estado: respuesta.status, json, texto, tipo: respuesta.headers.get('content-type') ?? '' };
  }

  async function estados(): Promise<Record<string, number>> {
    const [filas] = await analitica.query(
      `SELECT f.estado, COUNT(*) AS n FROM hecho_asistencia_sesion f
       INNER JOIN sesion_clase s ON s.horario_id = f.horario_id AND s.fecha = f.fecha_clase AND s.estado = 'CERRADA'
       GROUP BY f.estado`,
    );
    return Object.fromEntries((filas as Array<{ estado: string; n: number }>).map((f) => [f.estado, Number(f.n)]));
  }

  async function estadoDe(estudiante: number, horario: number, fecha: string) {
    const [filas] = await analitica.query(
      'SELECT estado, minutos_retraso FROM hecho_asistencia_sesion WHERE estudiante_id = ? AND horario_id = ? AND fecha_clase = ?',
      [estudiante, horario, fecha],
    );
    return (filas as Array<{ estado: string; minutos_retraso: number | null }>)[0] ?? null;
  }

  async function sincronizar() {
    await app.get(TareasService).sincronizarAsistencias();
    await app.get(TareasService).cerrarSesiones();
  }

  beforeAll(async () => {
    admin = await mysql.createConnection({ ...conexion, multipleStatements: true });
    await admin.query(
      `DROP DATABASE IF EXISTS ${BD_NUCLEO}; DROP DATABASE IF EXISTS ${BD_ANALITICA};
       CREATE DATABASE ${BD_NUCLEO} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
       CREATE DATABASE ${BD_ANALITICA} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
       USE ${BD_NUCLEO};`,
    );
    await admin.query(readFileSync(join(raiz, 'test/fixtures/nucleo-esquema.sql'), 'utf8'));
    await admin.query(readFileSync(join(raiz, 'sql/01-nucleo-vistas-contrato.sql'), 'utf8'));

    const dia = diaSemanaIso(d8);
    const inicio = sumarDias(hoy, -30);
    await admin.query(`
      INSERT INTO tipos_documento (id, codigo, nombre) VALUES (1, 'CC', 'Cédula');
      INSERT INTO personas (id, tipo_documento_id, documento, nombres, apellidos) VALUES
        (1, 1, '1', 'Ada', 'Admin'), (2, 1, '2', 'Ana', 'Docente'), (3, 1, '3', 'Beto', 'Docente'),
        (4, 1, '4', 'Carla', 'Uno'), (5, 1, '5', 'Diego', 'Dos'), (6, 1, '6', 'Elena', 'Tres'),
        (7, 1, '7', 'Fabio', 'Cuatro'), (8, 1, '8', 'Gina', 'Administrativa');
      INSERT INTO roles (id, codigo, nombre) VALUES
        (1, 'ADMIN', 'Super Admin'), (2, 'ADMINISTRATIVO', 'Administrador'),
        (3, 'DOCENTE', 'Profesor'), (4, 'ESTUDIANTE', 'Estudiante');
      INSERT INTO permisos (id, codigo, nombre, modulo) VALUES (1, 'ASISTENCIAS_LEER', 'Leer asistencias', 'ASISTENCIA');
      INSERT INTO rol_permiso (rol_id, permiso_id) VALUES (1, 1), (2, 1), (3, 1);
      INSERT INTO usuarios (id, persona_id, rol_id, username, password_hash) VALUES
        (1, 1, 1, 'admin', 'x'), (2, 2, 3, 'ana', 'x'), (3, 3, 3, 'beto', 'x'), (4, 8, 2, 'gina', 'x');
      INSERT INTO docentes (id, persona_id, codigo_docente) VALUES (1, 2, 'D-ANA'), (2, 3, 'D-BETO');
      INSERT INTO estudiantes (id, persona_id, codigo_estudiante) VALUES (1, 4, 'E1'), (2, 5, 'E2'), (3, 6, 'E3'), (4, 7, 'E4');
      INSERT INTO carreras (id, codigo, nombre) VALUES (1, 'ING', 'Ingeniería de Software');
      INSERT INTO semestres (id, numero, nombre) VALUES (1, 1, 'Primero');
      INSERT INTO periodos_academicos (id, codigo, nombre, fecha_inicio, fecha_fin, estado)
        VALUES (1, 'P-IT', 'Periodo de prueba', '${sumarDias(hoy, -60)}', '${sumarDias(hoy, 60)}', 'ACTIVO');
      INSERT INTO grupos (id, carrera_id, semestre_id, periodo_id, codigo) VALUES (1, 1, 1, 1, 'G1'), (2, 1, 1, 1, 'G2');
      INSERT INTO materias (id, codigo, nombre) VALUES (1, 'MAT101', 'Cálculo'), (2, 'FIS101', 'Física');
      INSERT INTO salones (id, codigo, nombre) VALUES (1, 'A-101', 'Aula 101');
      INSERT INTO asignaciones_docente (id, docente_id, materia_id, grupo_id) VALUES (1, 1, 1, 1), (2, 2, 2, 2);
      INSERT INTO horarios (id, asignacion_docente_id, salon_id, dia_semana, hora_inicio, hora_fin, vigencia_inicio) VALUES
        (1, 1, 1, ${dia}, '08:00:00', '10:00:00', '${inicio}'),
        (2, 2, 1, ${dia}, '10:00:00', '12:00:00', '${inicio}');
      INSERT INTO matriculas_grupo (estudiante_id, grupo_id, fecha_inicio) VALUES
        (1, 1, '${inicio}'), (2, 1, '${inicio}'), (3, 1, '${inicio}'), (3, 2, '${inicio}'), (4, 2, '${inicio}');
      INSERT INTO dispositivos_nfc (id, codigo, nombre, modelo, ubicacion) VALUES (1, 'LECTOR-1', 'Lector aula 101', 'ACR122U', 'A-101');
      INSERT INTO asistencias (id, estudiante_id, horario_id, fecha_clase, hora_registro, resultado, fuente, dispositivo_id) VALUES
        (1, 1, 1, '${d8}', '${d8} 08:02:00', 'ASISTENCIA', 'NFC', 1),
        (2, 2, 1, '${d8}', '${d8} 08:25:00', 'TARDANZA', 'NFC', 1),
        (3, 1, 1, '${d1}', '${d1} 08:00:00', 'ASISTENCIA', 'MANUAL', NULL),
        (4, 3, 2, '${d8}', '${d8} 10:00:00', 'JUSTIFICADA', 'MANUAL', NULL);
    `);
    await admin.query(readFileSync(join(raiz, 'sql/03-nucleo-permisos-analitica.sql'), 'utf8'));

    directorioExportes = mkdtempSync(join(tmpdir(), 'analitica-it-'));
    Object.assign(process.env, {
      JWT_SECRET: SECRETO,
      ANALITICA_DB_HOST: conexion.host,
      ANALITICA_DB_PORT: String(conexion.port),
      ANALITICA_DB_USERNAME: conexion.user,
      ANALITICA_DB_PASSWORD: conexion.password,
      ANALITICA_DB_DATABASE: BD_ANALITICA,
      ANALITICA_DB_ALLOW_PUBLIC_KEY_RETRIEVAL: 'true',
      NUCLEO_DB_ALLOW_PUBLIC_KEY_RETRIEVAL: 'true',
      NUCLEO_DB_HOST: conexion.host,
      NUCLEO_DB_PORT: String(conexion.port),
      NUCLEO_DB_USERNAME: conexion.user,
      NUCLEO_DB_PASSWORD: conexion.password,
      NUCLEO_DB_DATABASE: BD_NUCLEO,
      ANALITICA_TAREAS_HABILITADAS: 'false',
      ANALITICA_RACHA_ALERTA: '2',
      EXPORTES_DIRECTORIO: directorioExportes,
    });

    const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = modulo.createNestApplication({ logger: ['error', 'warn'] });
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    app.useGlobalFilters(new FiltroExcepciones());
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/api`;

    analitica = await mysql.createConnection({ ...conexion, database: BD_ANALITICA, dateStrings: true });
    const jwt = new JwtService({ secret: SECRETO });
    const firmar = (sub: number, username: string, rol: string) =>
      jwt.sign({ sub, username, rol }, { issuer: 'AeroPass-NFC', audience: 'AeroPass-NFC-api', expiresIn: '1h' });
    token.admin = firmar(1, 'admin', 'ADMIN');
    token.docenteA = firmar(2, 'ana', 'DOCENTE');
    token.administrativo = firmar(4, 'gina', 'ADMINISTRATIVO');

    await app.get(CatalogosService).sincronizar(5);
    await sincronizar();
  });

  afterAll(async () => {
    await app?.close();
    await analitica?.end();
    if (admin) {
      await admin.query(`DROP DATABASE IF EXISTS ${BD_NUCLEO}; DROP DATABASE IF EXISTS ${BD_ANALITICA};`);
      await admin.end();
    }
    if (directorioExportes) rmSync(directorioExportes, { recursive: true, force: true });
  });

  it('calcula AUSENTE para cada esperado sin registro al cerrar la sesión', async () => {
    expect(await estados()).toEqual({ PRESENTE: 2, TARDE: 1, JUSTIFICADA: 1, AUSENTE: 6 });
    expect(await estadoDe(2, 1, d8)).toEqual({ estado: 'TARDE', minutos_retraso: 25 });
    expect((await estadoDe(3, 1, d8))?.estado).toBe('AUSENTE');
  });

  it('expone la salud sin token y exige token en el resto', async () => {
    expect((await api('GET', '/salud')).json).toEqual({ estado: 'ok', baseAnalitica: 'ok', baseNucleo: 'ok' });
    expect((await api('GET', '/analitica/kpis')).estado).toBe(401);
  });

  it('entrega KPIs con los esperados como denominador', async () => {
    const r = await api('GET', `/analitica/kpis?desde=${d8}&hasta=${hoy}&agruparPor=grupo`, 'admin');
    expect(r.estado).toBe(200);
    expect(r.json.conteos).toEqual({ registros: 10, presentes: 2, tardes: 1, justificadas: 1, ausentes: 6, nfc: 2 });
    expect(r.json.metricas).toEqual({
      porcentajeAsistencia: 30,
      porcentajeAsistenciaEfectiva: 40,
      porcentajePuntualidad: 66.67,
      porcentajeAusencias: 60,
      porcentajeLecturasNfc: 66.67,
    });
    expect(r.json.sesiones).toBe(4);
    expect(r.json.desglose.map((g: { nombre: string }) => g.nombre)).toEqual(['G1', 'G2']);
  });

  it('limita al DOCENTE a sus grupos', async () => {
    const kpis = await api('GET', `/analitica/kpis?desde=${d8}&hasta=${hoy}&docenteId=2`, 'docenteA');
    expect(kpis.json.conteos.registros).toBe(6);
    expect((await api('GET', '/analitica/grupos/2/resumen', 'docenteA')).estado).toBe(403);
    expect((await api('GET', `/analitica/sesiones/2/${d1}`, 'docenteA')).estado).toBe(403);
    expect((await api('GET', '/analitica/estudiantes/4/historial', 'docenteA')).estado).toBe(403);

    const grupo = await api('GET', '/analitica/grupos/1/estudiantes', 'docenteA');
    const elena = grupo.json.estudiantes.find((e: any) => e.estudiante.codigo === 'E3');
    expect(elena).toMatchObject({ rachaActual: 2, riesgo: { enRiesgo: true } });
    expect(elena.metricas.porcentajeAusencias).toBe(100);
  });

  it('muestra las sesiones de un día y la lista de cada sesión', async () => {
    const dia = await api('GET', `/analitica/sesiones?fecha=${d1}`, 'admin');
    expect(dia.json.sesiones.map((s: any) => [s.horarioId, s.estado])).toEqual([
      [1, 'CERRADA'],
      [2, 'CERRADA'],
    ]);
    const lista = await api('GET', `/analitica/sesiones/1/${d1}`, 'docenteA');
    expect(lista.json.estudiantes.map((e: any) => [e.codigo, e.estado])).toEqual([
      ['E1', 'PRESENTE'],
      ['E2', 'AUSENTE'],
      ['E3', 'AUSENTE'],
    ]);
  });

  it('una anulación en el núcleo deja AUSENTE; un registro tardío lo reemplaza', async () => {
    await admin.query(`UPDATE ${BD_NUCLEO}.asistencias SET resultado = 'ANULADA' WHERE id = 3`);
    await admin.query(
      `INSERT INTO ${BD_NUCLEO}.asistencias (id, estudiante_id, horario_id, fecha_clase, hora_registro, resultado, fuente)
       VALUES (5, 2, 1, '${d1}', '${d1} 09:00:00', 'JUSTIFICADA', 'MANUAL')`,
    );
    await sincronizar();
    expect((await estadoDe(1, 1, d1))?.estado).toBe('AUSENTE');
    expect((await estadoDe(2, 1, d1))?.estado).toBe('JUSTIFICADA');
    expect(await estados()).toEqual({ PRESENTE: 1, TARDE: 1, JUSTIFICADA: 2, AUSENTE: 6 });
  });

  it('un festivo o clase cancelada excluye la sesión y se puede revertir', async () => {
    expect(
      (await api('POST', '/analitica/calendario', 'docenteA', { fechaInicio: d1, alcance: 'GRUPO', grupoId: 2, tipo: 'CLASE_CANCELADA', motivo: 'x' }))
        .estado,
    ).toBe(403);
    const creada = await api('POST', '/analitica/calendario', 'administrativo', {
      fechaInicio: d1,
      alcance: 'GRUPO',
      grupoId: 2,
      tipo: 'CLASE_CANCELADA',
      motivo: 'Docente incapacitado',
    });
    expect(creada.estado).toBe(201);
    expect(await estados()).toEqual({ PRESENTE: 1, TARDE: 1, JUSTIFICADA: 2, AUSENTE: 4 });
    const [sesion] = await analitica.query('SELECT estado FROM sesion_clase WHERE horario_id = 2 AND fecha = ?', [d1]);
    expect((sesion as Array<{ estado: string }>)[0].estado).toBe('EXCLUIDA');

    const borrada = await api('DELETE', `/analitica/calendario/${creada.json.excepcion.id}`, 'administrativo');
    expect(borrada.estado).toBe(200);
    expect(await estados()).toEqual({ PRESENTE: 1, TARDE: 1, JUSTIFICADA: 2, AUSENTE: 6 });
  });

  it('la conciliación corrige un borrado físico que la lectura incremental no ve', async () => {
    await admin.query(`DELETE FROM ${BD_NUCLEO}.asistencias WHERE id = 4`);
    await sincronizar();
    expect((await estadoDe(3, 2, d8))?.estado).toBe('JUSTIFICADA'); // aún no lo sabe
    const resultado = await app.get(ConciliacionService).conciliar(d8, hoy);
    expect(resultado.filasEliminadas).toBe(1);
    expect((await estadoDe(3, 2, d8))?.estado).toBe('AUSENTE');
    expect(await estados()).toEqual({ PRESENTE: 1, TARDE: 1, JUSTIFICADA: 1, AUSENTE: 7 });
  });

  it('reprocesar todo desde cero no cambia el resultado (idempotencia)', async () => {
    await analitica.query(`UPDATE sync_estado SET valor = '0' WHERE clave = 'asistencias.marca_epoch'`);
    await sincronizar();
    await app.get(ConciliacionService).conciliar(d8, hoy);
    expect(await estados()).toEqual({ PRESENTE: 1, TARDE: 1, JUSTIFICADA: 1, AUSENTE: 7 });
  });

  it('genera exportaciones CSV y PDF en segundo plano, solo para quien las pidió', async () => {
    const csv = await api('POST', '/analitica/exportes', 'admin', { tipo: 'detalle', formato: 'csv', desde: d8, hasta: hoy });
    expect(csv.estado).toBe(201);
    expect(csv.json.estado).toBe('PENDIENTE');
    const pdf = await api('POST', '/analitica/exportes', 'docenteA', { tipo: 'estudiantes', formato: 'pdf' });
    expect(pdf.estado).toBe(201);

    await app.get(ExportesService).procesarPendientes();

    const estadoCsv = await api('GET', `/analitica/exportes/${csv.json.id}`, 'admin');
    expect(estadoCsv.json).toMatchObject({ estado: 'LISTA', filas: 10 });
    const archivo = await api('GET', `/analitica/exportes/${csv.json.id}/descarga`, 'admin');
    expect(archivo.tipo).toContain('text/csv');
    const lineas = archivo.texto.replace(/^﻿/, '').trim().split('\n');
    expect(lineas).toHaveLength(11);
    expect(lineas[0]).toContain('"Estudiante"');
    expect(archivo.texto).toContain('"AUSENTE"');

    expect((await api('GET', `/analitica/exportes/${pdf.json.id}`, 'docenteA')).json).toMatchObject({ estado: 'LISTA', filas: 3 });
    const documento = await api('GET', `/analitica/exportes/${pdf.json.id}/descarga`, 'docenteA');
    expect(documento.tipo).toContain('application/pdf');
    expect(documento.texto.startsWith('%PDF')).toBe(true);

    expect((await api('GET', `/analitica/exportes/${csv.json.id}`, 'docenteA')).estado).toBe(404);
  });

  it('lista alertas de riesgo y el detalle de registros', async () => {
    const alertas = await api('GET', '/analitica/alertas/riesgo', 'admin');
    expect(alertas.estado).toBe(200);
    const codigos = alertas.json.alertas.map((a: any) => `${a.estudiante.codigo}/${a.grupo.codigo}`);
    // E1 faltó 1 de 2 (50 % ≥ 20 %); E3 y E4 faltaron a todo.
    expect(codigos.sort()).toEqual(['E1/G1', 'E3/G1', 'E3/G2', 'E4/G2']);
    expect(alertas.json.alertas[0].metricas.porcentajeAusencias).toBe(100);
    const registros = await api('GET', `/analitica/registros?desde=${d8}&hasta=${hoy}&estado=AUSENTE`, 'administrativo');
    expect(registros.json.total).toBe(7);
  });

  it('reserva la operación del servicio al ADMIN con ANALITICA_OPERATIVA', async () => {
    expect((await api('GET', '/analitica/operacion/sincronizacion', 'administrativo')).estado).toBe(403);
    const sinc = await api('GET', '/analitica/operacion/sincronizacion', 'admin');
    expect(sinc.estado).toBe(200);
    expect(sinc.json.conteos.sesiones_cerradas).toBe(4);
    const dispositivos = await api('GET', `/analitica/operacion/dispositivos?desde=${d8}&hasta=${hoy}`, 'admin');
    expect(dispositivos.json.dispositivos[0]).toMatchObject({ codigo: 'LECTOR-1', lecturas: 2 });
  });

  it('valida la entrada', async () => {
    expect((await api('GET', '/analitica/kpis?desde=2026-02-30', 'admin')).estado).toBe(400);
    expect((await api('GET', '/analitica/kpis?campoRaro=1', 'admin')).estado).toBe(400);
    expect((await api('POST', '/analitica/exportes', 'admin', { tipo: 'detalle', formato: 'xls' })).estado).toBe(400);
  });
});

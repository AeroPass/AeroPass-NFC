import type { MigrationInterface, QueryRunner } from 'typeorm';

const OPCIONES_TABLA = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

/**
 * Esquema estrella de la base analítica.
 *
 * - dim_*: copias de catálogos del núcleo (se refrescan por sincronización).
 * - hecho_asistencia_sesion: una fila por estudiante × sesión (horario × fecha).
 * - sesion_clase: sesiones ya cerradas (con ausencias calculadas) o excluidas.
 * - calendario_excepcion: festivos, recesos y clases canceladas.
 */
export class EsquemaInicial1764460800000 implements MigrationInterface {
  name = 'EsquemaInicial1764460800000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE dim_horario (
        horario_id            BIGINT UNSIGNED  NOT NULL,
        asignacion_docente_id BIGINT UNSIGNED  NOT NULL,
        grupo_id              BIGINT UNSIGNED  NOT NULL,
        grupo_codigo          VARCHAR(30)      NOT NULL,
        grupo_nombre          VARCHAR(100)     NULL,
        grupo_estado          VARCHAR(20)      NOT NULL,
        materia_id            BIGINT UNSIGNED  NOT NULL,
        materia_codigo        VARCHAR(40)      NOT NULL,
        materia_nombre        VARCHAR(150)     NOT NULL,
        docente_id            BIGINT UNSIGNED  NOT NULL,
        docente_nombre        VARCHAR(201)     NOT NULL,
        carrera_id            BIGINT UNSIGNED  NOT NULL,
        carrera_nombre        VARCHAR(150)     NOT NULL,
        semestre_id           SMALLINT UNSIGNED NOT NULL,
        semestre_nombre       VARCHAR(60)      NOT NULL,
        periodo_id            BIGINT UNSIGNED  NOT NULL,
        periodo_codigo        VARCHAR(30)      NOT NULL,
        periodo_inicio        DATE             NOT NULL,
        periodo_fin           DATE             NOT NULL,
        periodo_estado        VARCHAR(20)      NOT NULL,
        salon_id              BIGINT UNSIGNED  NOT NULL,
        salon_codigo          VARCHAR(40)      NOT NULL,
        salon_nombre          VARCHAR(100)     NOT NULL,
        dia_semana            TINYINT UNSIGNED NOT NULL,
        hora_inicio           TIME             NOT NULL,
        hora_fin              TIME             NOT NULL,
        vigencia_inicio       DATE             NOT NULL,
        vigencia_fin          DATE             NULL,
        horario_estado        VARCHAR(20)      NOT NULL,
        asignacion_estado     VARCHAR(20)      NOT NULL,
        asignacion_inicio     DATE             NULL,
        asignacion_fin        DATE             NULL,
        sincronizado_en       DATETIME(3)      NOT NULL,
        PRIMARY KEY (horario_id),
        KEY idx_dim_horario_grupo (grupo_id),
        KEY idx_dim_horario_docente (docente_id),
        KEY idx_dim_horario_dia (dia_semana, horario_estado),
        KEY idx_dim_horario_periodo (periodo_id),
        KEY idx_dim_horario_asignacion (asignacion_docente_id)
      ) ${OPCIONES_TABLA}`);

    await q.query(`
      CREATE TABLE dim_estudiante (
        estudiante_id   BIGINT UNSIGNED NOT NULL,
        persona_id      BIGINT UNSIGNED NOT NULL,
        codigo          VARCHAR(50)     NOT NULL,
        nombre_completo VARCHAR(201)    NOT NULL,
        estado          VARCHAR(20)     NOT NULL,
        sincronizado_en DATETIME(3)     NOT NULL,
        PRIMARY KEY (estudiante_id),
        KEY idx_dim_estudiante_codigo (codigo)
      ) ${OPCIONES_TABLA}`);

    await q.query(`
      CREATE TABLE dim_docente (
        docente_id      BIGINT UNSIGNED NOT NULL,
        persona_id      BIGINT UNSIGNED NOT NULL,
        codigo          VARCHAR(50)     NOT NULL,
        nombre_completo VARCHAR(201)    NOT NULL,
        estado          VARCHAR(20)     NOT NULL,
        sincronizado_en DATETIME(3)     NOT NULL,
        PRIMARY KEY (docente_id),
        UNIQUE KEY uq_dim_docente_persona (persona_id)
      ) ${OPCIONES_TABLA}`);

    await q.query(`
      CREATE TABLE dim_matricula (
        matricula_id    BIGINT UNSIGNED NOT NULL,
        estudiante_id   BIGINT UNSIGNED NOT NULL,
        grupo_id        BIGINT UNSIGNED NOT NULL,
        fecha_inicio    DATE            NOT NULL,
        fecha_fin       DATE            NULL,
        estado          VARCHAR(20)     NOT NULL,
        sincronizado_en DATETIME(3)     NOT NULL,
        PRIMARY KEY (matricula_id),
        KEY idx_dim_matricula_grupo (grupo_id, estado),
        KEY idx_dim_matricula_estudiante (estudiante_id)
      ) ${OPCIONES_TABLA}`);

    await q.query(`
      CREATE TABLE dim_dispositivo (
        dispositivo_id  BIGINT UNSIGNED NOT NULL,
        codigo          VARCHAR(60)     NOT NULL,
        nombre          VARCHAR(100)    NOT NULL,
        ubicacion       VARCHAR(150)    NULL,
        estado          VARCHAR(20)     NOT NULL,
        sincronizado_en DATETIME(3)     NOT NULL,
        PRIMARY KEY (dispositivo_id)
      ) ${OPCIONES_TABLA}`);

    await q.query(`
      CREATE TABLE hecho_asistencia_sesion (
        horario_id               BIGINT UNSIGNED NOT NULL,
        fecha_clase              DATE            NOT NULL,
        estudiante_id            BIGINT UNSIGNED NOT NULL,
        estado                   ENUM('PRESENTE','TARDE','JUSTIFICADA','AUSENTE') NOT NULL,
        asistencia_id            BIGINT UNSIGNED NULL,
        fuente                   ENUM('NFC','MANUAL','IMPORTACION') NULL,
        hora_registro            DATETIME        NULL,
        minutos_retraso          SMALLINT UNSIGNED NULL,
        tarjeta_id               BIGINT UNSIGNED NULL,
        dispositivo_id           BIGINT UNSIGNED NULL,
        observaciones            VARCHAR(255)    NULL,
        origen_actualizado_epoch BIGINT          NULL,
        actualizado_en           DATETIME(3)     NOT NULL,
        PRIMARY KEY (horario_id, fecha_clase, estudiante_id),
        UNIQUE KEY uq_hecho_asistencia (asistencia_id),
        KEY idx_hecho_fecha (fecha_clase, horario_id, estudiante_id),
        KEY idx_hecho_estudiante (estudiante_id, fecha_clase),
        KEY idx_hecho_dispositivo (dispositivo_id, fecha_clase)
      ) ${OPCIONES_TABLA}`);

    await q.query(`
      CREATE TABLE sesion_clase (
        horario_id   BIGINT UNSIGNED NOT NULL,
        fecha        DATE            NOT NULL,
        estado       ENUM('CERRADA','EXCLUIDA') NOT NULL,
        esperados    INT UNSIGNED    NOT NULL DEFAULT 0,
        excepcion_id BIGINT UNSIGNED NULL,
        cerrada_en   DATETIME(3)     NOT NULL,
        PRIMARY KEY (horario_id, fecha),
        KEY idx_sesion_fecha (fecha, estado)
      ) ${OPCIONES_TABLA}`);

    await q.query(`
      CREATE TABLE calendario_excepcion (
        id                    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        fecha_inicio          DATE            NOT NULL,
        fecha_fin             DATE            NOT NULL,
        alcance               ENUM('GLOBAL','GRUPO','HORARIO') NOT NULL,
        grupo_id              BIGINT UNSIGNED NULL,
        horario_id            BIGINT UNSIGNED NULL,
        tipo                  ENUM('FESTIVO','RECESO','CLASE_CANCELADA','OTRO') NOT NULL,
        motivo                VARCHAR(255)    NOT NULL,
        creado_por_usuario_id BIGINT UNSIGNED NOT NULL,
        creado_en             DATETIME(3)     NOT NULL,
        PRIMARY KEY (id),
        KEY idx_excepcion_fechas (fecha_inicio, fecha_fin)
      ) ${OPCIONES_TABLA}`);

    await q.query(`
      CREATE TABLE sync_estado (
        clave          VARCHAR(80)  NOT NULL,
        valor          VARCHAR(255) NOT NULL,
        actualizado_en DATETIME(3)  NOT NULL,
        PRIMARY KEY (clave)
      ) ${OPCIONES_TABLA}`);

    await q.query(`
      CREATE TABLE exportacion (
        id            CHAR(36)        NOT NULL,
        estado        ENUM('PENDIENTE','PROCESANDO','LISTA','ERROR','EXPIRADA') NOT NULL,
        tipo          ENUM('detalle','estudiantes') NOT NULL,
        formato       ENUM('csv','pdf') NOT NULL,
        filtros       JSON            NOT NULL,
        usuario_id    BIGINT UNSIGNED NOT NULL,
        docente_id    BIGINT UNSIGNED NULL,
        archivo       VARCHAR(255)    NULL,
        filas         INT UNSIGNED    NULL,
        error         VARCHAR(500)    NULL,
        creado_en     DATETIME(3)     NOT NULL,
        iniciado_en   DATETIME(3)     NULL,
        finalizado_en DATETIME(3)     NULL,
        expira_en     DATETIME(3)     NULL,
        PRIMARY KEY (id),
        KEY idx_exportacion_estado (estado, creado_en),
        KEY idx_exportacion_usuario (usuario_id, creado_en)
      ) ${OPCIONES_TABLA}`);

    await q.query(`
      CREATE TABLE conciliacion_ejecucion (
        id                   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        iniciada_en          DATETIME(3)     NOT NULL,
        finalizada_en        DATETIME(3)     NULL,
        desde                DATE            NOT NULL,
        hasta                DATE            NOT NULL,
        filas_nucleo         INT UNSIGNED    NOT NULL DEFAULT 0,
        filas_eliminadas     INT UNSIGNED    NOT NULL DEFAULT 0,
        diferencia_inicial   INT             NOT NULL DEFAULT 0,
        estado               ENUM('EN_CURSO','OK','ERROR') NOT NULL,
        error                VARCHAR(500)    NULL,
        PRIMARY KEY (id),
        KEY idx_conciliacion_inicio (iniciada_en)
      ) ${OPCIONES_TABLA}`);
  }

  async down(q: QueryRunner): Promise<void> {
    for (const tabla of [
      'conciliacion_ejecucion',
      'exportacion',
      'sync_estado',
      'calendario_excepcion',
      'sesion_clase',
      'hecho_asistencia_sesion',
      'dim_dispositivo',
      'dim_matricula',
      'dim_docente',
      'dim_estudiante',
      'dim_horario',
    ]) {
      await q.query(`DROP TABLE IF EXISTS ${tabla}`);
    }
  }
}

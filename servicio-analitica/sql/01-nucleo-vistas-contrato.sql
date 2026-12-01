-- =============================================================================
-- AeroPass NFC · Servicio de analítica
-- 01. Vistas contrato en la base del NÚCLEO (control_acceso_nfc).
--
-- Ejecutar conectado a la base del núcleo, por ejemplo:
--   mysql -u root -p control_acceso_nfc < 01-nucleo-vistas-contrato.sql
--
-- El servicio de analítica SOLO lee estas vistas: nunca las tablas del núcleo
-- ni escribe en esa base. Si el núcleo cambia sus tablas, se ajustan las vistas
-- y el servicio no se entera. El script es idempotente.
-- =============================================================================

-- Índice para la lectura incremental de asistencias por fecha de actualización.
SET @existe_indice := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'asistencias'
    AND INDEX_NAME = 'idx_asistencia_actualizado'
);
SET @sql_indice := IF(
  @existe_indice = 0,
  'CREATE INDEX idx_asistencia_actualizado ON asistencias (updated_at, id)',
  'DO 0'
);
PREPARE crear_indice FROM @sql_indice;
EXECUTE crear_indice;
DEALLOCATE PREPARE crear_indice;

-- Asistencias registradas (todas las fuentes y resultados, incluida ANULADA).
CREATE OR REPLACE ALGORITHM = MERGE SQL SECURITY DEFINER VIEW v_analitica_asistencias AS
SELECT
  a.id                         AS asistencia_id,
  a.estudiante_id              AS estudiante_id,
  a.horario_id                 AS horario_id,
  a.fecha_clase                AS fecha_clase,
  a.hora_registro              AS hora_registro,
  a.resultado                  AS resultado,
  a.fuente                     AS fuente,
  a.tarjeta_id                 AS tarjeta_id,
  a.dispositivo_id             AS dispositivo_id,
  a.observaciones              AS observaciones,
  a.updated_at                 AS actualizado_en,
  UNIX_TIMESTAMP(a.updated_at) AS actualizado_epoch
FROM asistencias a;

-- Horarios con todo su contexto académico (una fila por horario).
CREATE OR REPLACE ALGORITHM = MERGE SQL SECURITY DEFINER VIEW v_analitica_horarios AS
SELECT
  h.id                                  AS horario_id,
  h.asignacion_docente_id               AS asignacion_docente_id,
  h.dia_semana                          AS dia_semana,
  h.hora_inicio                         AS hora_inicio,
  h.hora_fin                            AS hora_fin,
  h.vigencia_inicio                     AS vigencia_inicio,
  h.vigencia_fin                        AS vigencia_fin,
  h.estado                              AS horario_estado,
  ad.estado                             AS asignacion_estado,
  ad.fecha_inicio                       AS asignacion_inicio,
  ad.fecha_fin                          AS asignacion_fin,
  ad.docente_id                         AS docente_id,
  CONCAT(pd.nombres, ' ', pd.apellidos) AS docente_nombre,
  m.id                                  AS materia_id,
  m.codigo                              AS materia_codigo,
  m.nombre                              AS materia_nombre,
  g.id                                  AS grupo_id,
  g.codigo                              AS grupo_codigo,
  g.nombre                              AS grupo_nombre,
  g.estado                              AS grupo_estado,
  c.id                                  AS carrera_id,
  c.nombre                              AS carrera_nombre,
  se.id                                 AS semestre_id,
  se.nombre                             AS semestre_nombre,
  pa.id                                 AS periodo_id,
  pa.codigo                             AS periodo_codigo,
  pa.fecha_inicio                       AS periodo_inicio,
  pa.fecha_fin                          AS periodo_fin,
  pa.estado                             AS periodo_estado,
  s.id                                  AS salon_id,
  s.codigo                              AS salon_codigo,
  s.nombre                              AS salon_nombre
FROM horarios h
INNER JOIN asignaciones_docente ad ON ad.id = h.asignacion_docente_id
INNER JOIN docentes d              ON d.id = ad.docente_id
INNER JOIN personas pd             ON pd.id = d.persona_id
INNER JOIN materias m              ON m.id = ad.materia_id
INNER JOIN grupos g                ON g.id = ad.grupo_id
INNER JOIN carreras c              ON c.id = g.carrera_id
INNER JOIN semestres se            ON se.id = g.semestre_id
INNER JOIN periodos_academicos pa  ON pa.id = g.periodo_id
INNER JOIN salones s               ON s.id = h.salon_id;

CREATE OR REPLACE ALGORITHM = MERGE SQL SECURITY DEFINER VIEW v_analitica_estudiantes AS
SELECT
  e.id                                AS estudiante_id,
  e.persona_id                        AS persona_id,
  e.codigo_estudiante                 AS codigo_estudiante,
  CONCAT(p.nombres, ' ', p.apellidos) AS nombre_completo,
  e.estado                            AS estado
FROM estudiantes e
INNER JOIN personas p ON p.id = e.persona_id;

CREATE OR REPLACE ALGORITHM = MERGE SQL SECURITY DEFINER VIEW v_analitica_matriculas AS
SELECT
  mg.id            AS matricula_id,
  mg.estudiante_id AS estudiante_id,
  mg.grupo_id      AS grupo_id,
  mg.fecha_inicio  AS fecha_inicio,
  mg.fecha_fin     AS fecha_fin,
  mg.estado        AS estado
FROM matriculas_grupo mg;

CREATE OR REPLACE ALGORITHM = MERGE SQL SECURITY DEFINER VIEW v_analitica_docentes AS
SELECT
  d.id                                AS docente_id,
  d.persona_id                        AS persona_id,
  d.codigo_docente                    AS codigo_docente,
  CONCAT(p.nombres, ' ', p.apellidos) AS nombre_completo,
  d.estado                            AS estado
FROM docentes d
INNER JOIN personas p ON p.id = d.persona_id;

CREATE OR REPLACE ALGORITHM = MERGE SQL SECURITY DEFINER VIEW v_analitica_dispositivos AS
SELECT
  dn.id        AS dispositivo_id,
  dn.codigo    AS codigo,
  dn.nombre    AS nombre,
  dn.ubicacion AS ubicacion,
  dn.estado    AS estado
FROM dispositivos_nfc dn;

-- Identidad del usuario que llama a la API (sin hash de contraseña).
CREATE OR REPLACE ALGORITHM = MERGE SQL SECURITY DEFINER VIEW v_analitica_usuarios AS
SELECT
  u.id                                AS usuario_id,
  u.persona_id                        AS persona_id,
  u.username                          AS username,
  u.estado                            AS usuario_estado,
  p.estado                            AS persona_estado,
  CONCAT(p.nombres, ' ', p.apellidos) AS nombre_completo,
  r.codigo                            AS rol_codigo,
  r.estado                            AS rol_estado
FROM usuarios u
INNER JOIN personas p ON p.id = u.persona_id
INNER JOIN roles r    ON r.id = u.rol_id;

CREATE OR REPLACE ALGORITHM = MERGE SQL SECURITY DEFINER VIEW v_analitica_permisos_rol AS
SELECT
  r.codigo  AS rol_codigo,
  pe.codigo AS permiso_codigo
FROM rol_permiso rp
INNER JOIN roles r     ON r.id = rp.rol_id
INNER JOIN permisos pe ON pe.id = rp.permiso_id
WHERE pe.estado = 'ACTIVO';

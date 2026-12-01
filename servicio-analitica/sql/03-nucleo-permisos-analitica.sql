-- =============================================================================
-- AeroPass NFC · Servicio de analítica
-- 03. Permisos nuevos del servicio y su asignación a roles (base del NÚCLEO).
--
-- Ejecutar conectado a la base del núcleo. Es idempotente.
-- ASISTENCIAS_LEER ya existe en el núcleo y se reutiliza para las consultas.
-- =============================================================================

INSERT INTO permisos (codigo, nombre, modulo, descripcion, estado) VALUES
  ('REPORTES_EXPORTAR',    'Exportar reportes de asistencia',        'ANALITICA',
   'Solicitar y descargar exportaciones CSV/PDF del servicio de analítica', 'ACTIVO'),
  ('ANALITICA_CALENDARIO', 'Gestionar calendario académico',          'ANALITICA',
   'Registrar festivos, recesos y clases canceladas que no cuentan como inasistencia', 'ACTIVO'),
  ('ANALITICA_OPERATIVA',  'Ver operación del servicio de analítica', 'ANALITICA',
   'Métricas por dispositivo, estado de sincronización y recálculo de sesiones', 'ACTIVO')
ON DUPLICATE KEY UPDATE
  modulo      = VALUES(modulo),
  descripcion = VALUES(descripcion);

INSERT IGNORE INTO rol_permiso (rol_id, permiso_id)
SELECT r.id, p.id
FROM roles r
INNER JOIN permisos p
WHERE (r.codigo = 'ADMIN'          AND p.codigo IN ('REPORTES_EXPORTAR', 'ANALITICA_CALENDARIO', 'ANALITICA_OPERATIVA'))
   OR (r.codigo = 'ADMINISTRATIVO' AND p.codigo IN ('REPORTES_EXPORTAR', 'ANALITICA_CALENDARIO'))
   OR (r.codigo = 'DOCENTE'        AND p.codigo IN ('REPORTES_EXPORTAR'));

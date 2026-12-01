-- =============================================================================
-- AeroPass NFC · Servicio de analítica
-- 02. Usuario de SOLO LECTURA sobre las vistas contrato del núcleo.
--
-- Ejecutar conectado a la base del núcleo, después de 01-nucleo-vistas-contrato.sql.
-- Cambie la contraseña antes de ejecutar y úsela en NUCLEO_DB_PASSWORD.
-- Este usuario no puede leer tablas del núcleo ni escribir nada.
-- =============================================================================

CREATE USER IF NOT EXISTS 'analitica_ro'@'%' IDENTIFIED BY 'CAMBIAR_CONTRASENA_LECTURA';

GRANT SELECT ON v_analitica_asistencias  TO 'analitica_ro'@'%';
GRANT SELECT ON v_analitica_horarios     TO 'analitica_ro'@'%';
GRANT SELECT ON v_analitica_estudiantes  TO 'analitica_ro'@'%';
GRANT SELECT ON v_analitica_matriculas   TO 'analitica_ro'@'%';
GRANT SELECT ON v_analitica_docentes     TO 'analitica_ro'@'%';
GRANT SELECT ON v_analitica_dispositivos TO 'analitica_ro'@'%';
GRANT SELECT ON v_analitica_usuarios     TO 'analitica_ro'@'%';
GRANT SELECT ON v_analitica_permisos_rol TO 'analitica_ro'@'%';

FLUSH PRIVILEGES;

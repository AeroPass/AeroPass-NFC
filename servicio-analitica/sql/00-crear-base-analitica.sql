-- =============================================================================
-- AeroPass NFC · Servicio de analítica
-- 00. Base propia del servicio y su usuario de aplicación.
--
-- Ejecutar UNA vez con un usuario administrador de MySQL.
-- Cambie la contraseña antes de ejecutar y úsela en ANALITICA_DB_PASSWORD.
-- Las tablas las crea el propio servicio al arrancar (migraciones TypeORM).
-- =============================================================================

CREATE DATABASE IF NOT EXISTS aeropass_analitica
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

CREATE USER IF NOT EXISTS 'analitica_app'@'%' IDENTIFIED BY 'CAMBIAR_CONTRASENA_APP';

GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, DROP, REFERENCES
  ON aeropass_analitica.* TO 'analitica_app'@'%';

FLUSH PRIVILEGES;

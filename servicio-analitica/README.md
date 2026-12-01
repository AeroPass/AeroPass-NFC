# Servicio de analítica y reportes · AeroPass NFC

Microservicio que calcula la asistencia **por sesión de clase**, incluidas las **inasistencias**, y entrega indicadores, alertas de riesgo y exportaciones CSV/PDF **sin cargar la base operativa del núcleo**.

El núcleo (`backend/`) solo guarda lo que ocurrió: si un estudiante no pasa la tarjeta, no existe ninguna fila. Este servicio sabe quién debía estar en cada clase y, cuando la clase termina, marca como `AUSENTE` a cada esperado sin registro.

| Componente | Responsabilidad |
|---|---|
| `backend/` | Registra asistencias (taps NFC y manuales), usuarios, roles, catálogos. Fuente de verdad. |
| `agente-nfc/` | Lee el UID de la tarjeta en el equipo del salón. |
| **`servicio-analitica/`** | Sesiones, ausencias, métricas, alertas, calendario académico y exportaciones. Nunca escribe en el núcleo. |

## Arquitectura

```text
                ┌──────────────────────────── Base del núcleo (control_acceso_nfc) ─┐
backend ──────► │ asistencias, horarios, matrículas, usuarios…                      │
                │        │ vistas contrato v_analitica_* (sql/01)                   │
                └────────┼──────────────────────────────────────────────────────────┘
                         │ usuario analitica_ro: solo SELECT sobre las vistas
                         ▼
┌────────────────────── servicio-analitica (NestJS, puerto 3100) ─────────────────────┐
│ Catálogos (cada 10 min)      → dim_horario, dim_matricula, dim_estudiante…          │
│ Asistencias (cada 15 s)      → hecho_asistencia_sesion   (lectura incremental)      │
│ Cierre de sesiones (5 min)   → AUSENTE para esperados sin registro                  │
│ Conciliación (diaria 02:30)  → compara con el núcleo y corrige                      │
│ Exportes (cola, cada 5 s)    → CSV / PDF en disco, descarga con caducidad           │
│ API REST /api/analitica/*    → valida el mismo JWT que emite el núcleo              │
└──────────────────────────────────────┬──────────────────────────────────────────────┘
                                       ▼
                         Base propia aeropass_analitica (MySQL)
```

### Cómo llegan los datos

El servicio lee las asistencias del núcleo **de forma incremental por `updated_at`** a través de una vista. Así captura todo lo que cambia una asistencia —tap NFC, registro manual, corrección, anulación— **sin modificar el código del núcleo** ni añadir infraestructura (no requiere broker de mensajes).

- Cada lectura vuelve a revisar los últimos 60 s (`ANALITICA_SOLAPE_SEGUNDOS`) para no perder filas confirmadas en el mismo segundo. Aplicar dos veces la misma asistencia deja exactamente el mismo resultado.
- La **conciliación nocturna** compara día por día con el núcleo y corrige lo que la lectura incremental no puede ver (por ejemplo, un `DELETE` físico).
- Si en el futuro el núcleo publica eventos (outbox + broker), basta con añadir un consumidor que llame a `HechosService.aplicarAsistencias`. El resto no cambia.

### Varias instancias

Todas las tareas usan bloqueos con nombre de MySQL (`GET_LOCK`): con varias réplicas, solo una ejecuta cada tarea a la vez. Las exportaciones se reparten con `SELECT … FOR UPDATE SKIP LOCKED`. Con `ANALITICA_TAREAS_HABILITADAS=false` una instancia solo atiende la API.

## Concepto central: la sesión de clase

| Término | Definición |
|---|---|
| Sesión | Un horario en una fecha: coincide `dia_semana`, dentro de la vigencia del horario y de la asignación, con el periodo `ACTIVO` o `CERRADO` (cuenta hacia atrás aunque el periodo ya cerró). |
| Esperados | Matrículas `ACTIVA` o `FINALIZADA` del grupo vigentes en esa fecha. |
| Cierre | En `hora_fin` + `ANALITICA_MARGEN_CIERRE_MINUTOS` cada esperado sin registro queda `AUSENTE`. |
| Excluida | Si la fecha tiene una excepción de calendario (festivo, receso, clase cancelada), la sesión no genera ausencias ni cuenta en las métricas. |

| Estado por estudiante y sesión | Origen en el núcleo |
|---|---|
| `PRESENTE` | asistencia `ASISTENCIA` |
| `TARDE` | asistencia `TARDANZA` |
| `JUSTIFICADA` | asistencia `JUSTIFICADA` |
| `AUSENTE` | sin registro válido al cerrar la sesión |

Una asistencia `ANULADA` se trata como si no existiera: si la sesión ya cerró, el estudiante vuelve a quedar `AUSENTE`. Un registro que llega **después** del cierre reemplaza el `AUSENTE`.

## Métricas

Todas cuentan **solo sesiones cerradas** y usan como denominador las filas de esas sesiones (esperados más cualquier registro adicional).

| Métrica | Fórmula |
|---|---|
| `porcentajeAsistencia` | (PRESENTE + TARDE) / registros |
| `porcentajeAsistenciaEfectiva` | (PRESENTE + TARDE + JUSTIFICADA) / registros |
| `porcentajePuntualidad` | PRESENTE / (PRESENTE + TARDE) |
| `porcentajeAusencias` | AUSENTE / registros (regla de pérdida por fallas) |
| `porcentajeLecturasNfc` | asistencias con fuente NFC / (PRESENTE + TARDE) |
| `rachaActual` | AUSENTE consecutivas más recientes del estudiante en esa materia |

Un estudiante queda **en riesgo** por materia si `porcentajeAusencias ≥ ANALITICA_UMBRAL_FALLAS_PORCENTAJE` o `rachaActual ≥ ANALITICA_RACHA_ALERTA`. Sin datos, los porcentajes son `null` (no `0`).

## Instalación

Requisitos: Node.js 20+, MySQL 8.0+ (usa funciones de ventana y `SKIP LOCKED`) y el núcleo ya instalado.

### 1. Base de datos (una vez, con un usuario administrador de MySQL)

Cambie las contraseñas `CAMBIAR_…` dentro de cada script antes de ejecutarlo.

```bash
cd servicio-analitica
# Base propia y usuario de la aplicación
mysql -u root -p < sql/00-crear-base-analitica.sql
# En la base del NÚCLEO: vistas contrato e índice para la lectura incremental
mysql -u root -p control_acceso_nfc < sql/01-nucleo-vistas-contrato.sql
# En la base del NÚCLEO: usuario de solo lectura sobre esas vistas
mysql -u root -p control_acceso_nfc < sql/02-nucleo-usuario-lectura.sql
# En la base del NÚCLEO: permisos REPORTES_EXPORTAR, ANALITICA_CALENDARIO y ANALITICA_OPERATIVA
mysql -u root -p control_acceso_nfc < sql/03-nucleo-permisos-analitica.sql
```

Los scripts 01 y 03 son idempotentes. Si el núcleo cambia sus tablas, solo hay que ajustar las vistas de `sql/01`.

### 2. Configuración

```bash
cp .env.example .env            # Windows: Copy-Item .env.example .env
```

Complete las contraseñas y copie **`JWT_SECRET`, `JWT_ISSUER` y `JWT_AUDIENCE` del `backend/.env`**: el servicio valida los mismos tokens. Las variables están comentadas en `.env.example`.

**Conexión segura a MySQL.** MySQL 8 autentica por defecto con `caching_sha2_password`. Sin TLS, tras cada reinicio del servidor la primera conexión necesita la clave pública RSA del servidor, y `mysql2` solo la solicita si se permite. Elija una opción por conexión (`ANALITICA_DB_*` y `NUCLEO_DB_*`):

| Entorno | Variables |
|---|---|
| Producción | `*_DB_SSL=true` (y `*_DB_SSL_CA=/ruta/ca.pem` si el certificado no lo firma una CA pública) |
| MySQL local o red de confianza | `*_DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true` (valor de `.env.example`) |

Sin ninguna de las dos, el servicio falla al conectar con el mensaje `Server requested authentication using caching_sha2_password…`.

### 3. Ejecutar

```bash
npm install
npm run build
npm start                       # producción: node dist/main.js
# o en desarrollo:
npm run start:dev
```

Al arrancar, el servicio crea sus tablas (migraciones automáticas), copia los catálogos, lee las asistencias y cierra las sesiones de los últimos `ANALITICA_DIAS_CIERRE` días.

- API: `http://localhost:3100/api/analitica/...`
- Swagger: `http://localhost:3100/api/docs`
- Salud (sin token): `http://localhost:3100/api/salud`

Para cargar un histórico más antiguo, un ADMIN puede llamar a `POST /api/analitica/operacion/recalcular` con `{ "desde": "...", "hasta": "..." }` (máximo 120 días por llamada).

## API

Todas las rutas (salvo `/salud`) exigen `Authorization: Bearer <token del núcleo>`. Un **DOCENTE solo ve sus grupos**: el filtro se aplica en el servidor y cualquier `docenteId` que envíe se ignora.

| Método y ruta | Devuelve | Roles · permisos |
|---|---|---|
| `GET /analitica/kpis?desde&hasta&periodoId&carreraId&semestreId&materiaId&grupoId&docenteId&estudianteId&agruparPor` | Conteos y métricas; desglose opcional por `carrera`, `semestre`, `materia`, `grupo`, `docente`, `periodo`, `salon` o `fecha` | ADMIN, ADMINISTRATIVO, DOCENTE · `ASISTENCIAS_LEER` |
| `GET /analitica/sesiones/hoy` · `GET /analitica/sesiones?fecha&grupoId` | Sesiones del día con estado (`PROGRAMADA`, `EN_CURSO`, `POR_CERRAR`, `CERRADA`, `EXCLUIDA`), esperados, presentes y pendientes | ídem |
| `GET /analitica/sesiones/:horarioId/:fecha` | Lista de la sesión: estado de cada estudiante | ídem |
| `GET /analitica/grupos/:grupoId/resumen` | Métricas del grupo con desglose por materia | ídem |
| `GET /analitica/grupos/:grupoId/estudiantes?materiaId&soloRiesgo` | % por estudiante y materia, racha y riesgo | ídem |
| `GET /analitica/estudiantes/:id/historial?pagina&limite` | Resumen por materia e historial por sesión | ídem |
| `GET /analitica/alertas/riesgo?pagina&limite` | Estudiantes en riesgo (por defecto, periodos en curso completos) | ídem |
| `GET /analitica/registros?estado&pagina&limite` | Detalle por estudiante y sesión, incluye `AUSENTE` | ídem |
| `GET /analitica/calendario?desde&hasta` | Festivos, recesos y clases canceladas | ídem |
| `POST /analitica/calendario` · `DELETE /analitica/calendario/:id` | Registra o elimina una excepción y recalcula al instante las sesiones afectadas | ADMIN, ADMINISTRATIVO · `ANALITICA_CALENDARIO` |
| `POST /analitica/exportes` | Encola un CSV o PDF (`tipo`: `detalle` o `estudiantes`); responde con el `id` | ADMIN, ADMINISTRATIVO, DOCENTE · `ASISTENCIAS_LEER` + `REPORTES_EXPORTAR` |
| `GET /analitica/exportes` · `GET /analitica/exportes/:id` · `GET /analitica/exportes/:id/descarga` | Mis exportaciones, estado y descarga (solo quien la pidió) | ídem |
| `GET /analitica/operacion/dispositivos?desde&hasta` | Lecturas por lector y % NFC por salón | ADMIN · `ANALITICA_OPERATIVA` |
| `GET /analitica/operacion/sincronizacion` | Retraso frente al núcleo, marcas de agua, conciliaciones | ídem |
| `POST /analitica/operacion/sincronizar` · `POST /analitica/operacion/recalcular` | Ejecutar ya la sincronización o recalcular un rango | ídem |
| `GET /salud` | 200 si ambas bases responden, 503 si no | público |

Sin fechas, periodo ni grupo, las consultas usan los últimos `ANALITICA_DIAS_CONSULTA` días. El CSV no tiene límite de filas (se genera por lotes); el PDF admite hasta `EXPORTES_PDF_MAX_FILAS`. Las celdas del CSV se protegen contra inyección de fórmulas.

## Pruebas

```bash
npm run lint                    # verificación de tipos
npm test                        # unitarias, sin base de datos
```

La prueba de integración levanta el servicio completo contra un MySQL 8 real: crea las bases temporales `analitica_it_nucleo` y `analitica_it`, aplica el esquema del núcleo y los scripts `sql/01` y `sql/03`, siembra datos, recorre la API (KPIs, alcance del docente, anulaciones, calendario, conciliación, idempotencia, exportaciones, permisos) y borra ambas bases al terminar.

```bash
IT_MYSQL_HOST=localhost IT_MYSQL_USER=root IT_MYSQL_PASSWORD=... npm run test:integracion
```

```powershell
$env:IT_MYSQL_HOST="localhost"; $env:IT_MYSQL_USER="root"; $env:IT_MYSQL_PASSWORD="..."; npm run test:integracion
```

En CI se ejecutan ambas con un contenedor MySQL 8.

## Operación

| Síntoma | Qué revisar |
|---|---|
| No arranca: `Server requested authentication using caching_sha2_password…` | Active TLS (`*_DB_SSL=true`) o, solo en MySQL local, `*_DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true`. Ver "Conexión segura a MySQL". |
| Los tableros no reflejan taps recientes | `GET /analitica/operacion/sincronizacion` → `retrasoSegundos`. Si crece, revise la conexión `NUCLEO_DB_*` y los logs. |
| Un festivo aparece como ausencia masiva | Registre la excepción en `POST /analitica/calendario`; las sesiones se recalculan al instante. |
| Se corrigieron horarios o matrículas en el núcleo | `POST /analitica/operacion/recalcular` para el rango afectado. |
| `diferencia_inicial` > 0 en las conciliaciones | La conciliación ya corrigió la diferencia; si se repite a diario, revise que el índice `idx_asistencia_actualizado` exista en el núcleo. |

## Limitaciones conocidas

- Los catálogos se copian con su **estado actual**: si un horario se desactiva, sus sesiones pasadas que **ya cerraron** se conservan, pero las que no alcanzaron a cerrar no se generan.
- Las lecturas NFC **rechazadas** no se miden: el núcleo no las registra todavía (`lecturas_nfc` está vacía).
- El servicio valida tokens con el mismo secreto HMAC del núcleo. A mediano plazo conviene pasar el núcleo a RS256 para que este servicio solo tenga la clave pública.

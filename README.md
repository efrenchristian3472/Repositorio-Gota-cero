# Repositorio-Gota-cero
# Gota Cero · Control del agua escolar

Sistema web para registrar y vigilar el consumo de agua de una escuela: consumo diario, niveles de cisternas, reportes de fugas, mantenimiento y metas de reducción.

## Cómo arrancarlo

Requisitos: **Node 22.13 o superior**. Para usar solo el archivo local no hace falta instalar nada; para la base en línea hace falta `npm install` (ver más abajo).

```
cd "gota cero"
npm start
```

Abre http://localhost:3000 en el navegador.

- Usuario inicial: `admin@gotacero.mx`
- Contraseña inicial: `Admin1234` (cámbiala en **Más › Mi cuenta**)

Para elegir otra contraseña inicial o puerto, antes del primer arranque:

```
ADMIN_CLAVE="MiClaveSegura1" PORT=8080 npm start
```

En Windows (PowerShell): `$env:ADMIN_CLAVE="MiClaveSegura1"; npm start`

Para probar sin datos reales: **Más › Ajustes › Cargar datos de ejemplo** (se borran con un botón).

## Base de datos en línea (Turso) y publicación

Con las variables `TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN` **todos los datos viven en Turso** (SQLite en la nube) y ya no dependen de la computadora ni del disco del servidor. Sin ellas, el sistema usa el archivo local `data/gotacero.db` como antes.

### 1. Crear la base en Turso (gratis)
1. Crea una cuenta en https://turso.tech y entra al panel (Dashboard).
2. **Create database** → ponle un nombre, por ejemplo `gotacero`.
3. Copia la **URL** de la base (empieza con `libsql://`).
4. Abre la base → **Generate token** (o *Create token*) y copia el token. Guárdalo, es como una contraseña.

Las tablas, la configuración y el usuario administrador se crean solos la primera vez que arranca el servidor.

### 2. Probarlo en tu computadora con la base en línea
Define las variables en la terminal (ver comandos abajo) y ejecuta `npm install` y `npm start`.
```
npm install
```
Linux/Mac:
```
TURSO_DATABASE_URL="libsql://..." TURSO_AUTH_TOKEN="..." npm start
```
Windows (PowerShell):
```
npm install
$env:TURSO_DATABASE_URL="libsql://..."; $env:TURSO_AUTH_TOKEN="..."; npm start
```
Al iniciar debe decir `base de datos: Turso (en línea)`.

### 3. Publicarlo en Render
1. Sube esta carpeta a un repositorio de GitHub (el `.gitignore` ya evita subir `data/` y `node_modules/`).
2. En https://render.com → **New › Web Service** → elige el repositorio.
3. Build Command: `npm install` · Start Command: `npm start`.
4. En **Environment** agrega: `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` y `ADMIN_CLAVE` (la contraseña inicial del administrador, antes del primer arranque).
5. Health check path (opcional): `/healthz`.

En Railway es igual: conecta el repositorio y define las mismas variables. Render y Railway ya dan HTTPS, y el puerto lo toman de la variable `PORT`.

Notas:
- El reloj de la nube va en UTC; el servidor ya usa la hora de México (`TZ=America/Mexico_City`). Puedes cambiarla con la variable `TZ`.
- En línea no se hacen las copias diarias en `data/respaldos/`; Turso guarda sus propias copias. El respaldo JSON de **Más › Ajustes › Respaldo** sigue funcionando.
- Si ya tenías datos en `data/gotacero.db`, se pueden pasar a Turso (pídelo y se prepara el script de migración).
- En el plan gratuito de Render el servicio se "duerme" tras un rato sin uso y la primera visita tarda unos segundos; los datos no se pierden porque están en Turso.

## Estructura

```
server.js        servidor (API + base de datos Turso o SQLite local + inicio de sesión)
public/          lo que ve el navegador: index.html, css/, js/
data/            solo en modo local; se crea solo, aquí vive gotacero.db (¡respáldala!)
```

Variables opcionales: `PORT` (3000), `DATA_DIR` (carpeta de la base de datos), `ADMIN_CLAVE` (contraseña del administrador inicial).

## Roles

| Rol | Puede |
|---|---|
| Administrador | todo |
| Dirección | ver, metas, reportes, bitácora, reportar fugas |
| Administración | registrar consumo, configurar, reportes, borrar |
| Mantenimiento | registrar consumo y niveles, atender fugas y reparaciones |
| Informática | usuarios, configuración, bitácora, respaldo |
| Docente | ver y reportar fugas |
| Alumno | solo reportar fugas (y ver las suyas) |

## Base de datos

Todo lo que se captura se guarda solo, en el momento, en una base de datos **SQLite**: el archivo `data/gotacero.db` (se crea la primera vez que arrancas el servidor).

Tablas: `usuarios`, `sesiones`, `config`, `cisternas`, `lecturas`, `consumos`, `fugas`, `mantenimiento`, `metas`, `ubicaciones` y `bitacora`.

Para ver o consultar los datos, abre ese archivo con **DB Browser for SQLite** (gratuito) o con la extensión *SQLite Viewer* de VS Code. Para llevarlo a otra computadora basta copiar la carpeta `data/`.

## Respaldo

El servidor guarda **una copia automática por día** en `data/respaldos/` (conserva las últimas 14). Además:

**Más › Ajustes › Respaldo** descarga un JSON con los datos. Para un respaldo completo copia también la carpeta `data/`.

## Si se va a usar en internet

El servidor habla HTTP simple. Para usarlo fuera de la red de la escuela ponlo detrás de HTTPS (por ejemplo con Caddy o Nginx).


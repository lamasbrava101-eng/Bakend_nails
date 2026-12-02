# Despliegue en producción — NailStudio (Nb_nails)

Guía para publicar la app 24/7 con enlace permanente `https://...` (PWA instalable, compatible con PWABuilder para Google Play).

## Arquitectura recomendada
- **Frontend PWA (`apps/web`)** → Vercel (o Netlify) — HTTPS, CDN, SPA rewrites.
- **API (`apps/api`)** → Render o Railway — Node.js, CORS, cookies seguras. La API **no guarda nada en disco**: el plan gratuito sirve (no hace falta disco ni volumen).
- **Base de datos** → **PostgreSQL en Supabase**, solo a través de la API (Prisma 7). Todas las tablas tienen RLS activado sin políticas: la API REST pública de Supabase no puede leerlas.
- **Comprobantes de depósito** → **Supabase Storage**, bucket privado `vouchers`. La BD guarda solo la ruta y la API entrega URL firmadas de 15 min.
- Las claves de Supabase van **solo** en las variables de entorno de la API, nunca en la app móvil ni en la web.

> **Nunca ejecutes las pruebas (`npm test`) contra Supabase.** `vitest.config.ts` fuerza la base local `nailstudio_test`, y `resetData()` se niega a vaciar una base que no termine en `_test`.

---

## 1) Preparar el repositorio (GitHub)
1. Crea un repositorio en GitHub (o usa el tuyo) y sube el proyecto:
   ```bash
   git init
   git add .
   git commit -m "chore: prepare NailStudio for production deploy"
   git branch -M main
   git remote add origin https://github.com/<tu-usuario>/<tu-repo>.git
   git push -u origin main
   ```
2. Asegúrate de **no** subir `.env` (ya está en `.gitignore`). Sube `.env.example`.

---

## 2) Base de datos y Storage en Supabase (una sola vez)

### 2.1 Crear el proyecto
1. https://supabase.com → **New project**. Elige la región más cercana a la API (por ejemplo, `East US (North Virginia)` si la API va en Render Virginia).
2. Guarda la **contraseña de la base de datos** en un gestor de contraseñas: va dentro de las cadenas de conexión y Supabase no la vuelve a mostrar.

### 2.2 Cadenas de conexión
En el proyecto: botón **Connect** (arriba) → pestaña **Connection string**. Copia dos cadenas:

| Variable | Cuál copiar | Puerto | Quién la usa |
|---|---|---|---|
| `DATABASE_URL` | **Transaction pooler** | `6543` | La API en ejecución (muchas conexiones cortas) |
| `DIRECT_URL` | **Session pooler** | `5432` | Solo `prisma migrate deploy` |

Formato (reemplaza `<project-ref>`, `<region>` y `<password>`):
```
DATABASE_URL=postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres
DIRECT_URL=postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres
```
- Si la contraseña tiene caracteres especiales (`@`, `#`, `/`, `:`, `%`…), escríbelos codificados para URL (por ejemplo, `@` → `%40`).
- **¿Por qué dos?** El pooler en modo transacción (6543) reparte la misma conexión física entre clientes después de cada transacción. Las migraciones necesitan una sesión propia (Prisma toma un bloqueo consultivo de sesión para que no corran dos a la vez), por eso van por el 5432. La API sí puede usar el 6543: sus bloqueos (`SELECT … FOR UPDATE`, `pg_advisory_xact_lock`) siempre van dentro de una transacción y se liberan al terminarla, y el adaptador `pg` usa sentencias preparadas sin nombre, compatibles con el pooler.
- La conexión directa `db.<project-ref>.supabase.co` solo tiene IPv6 en el plan gratuito, y Render no sale por IPv6. Por eso `DIRECT_URL` usa el **Session pooler**.
- El parámetro `?pgbouncer=true` que muestran algunas guías de Prisma no hace falta con el adaptador `pg` (se ignora; tampoco molesta).

### 2.3 Aplicar las migraciones
Desde tu computadora, en `apps/api`, con la cadena de Supabase **solo en la terminal** (no la guardes en un archivo del repo):
```bash
# Git Bash
DIRECT_URL='postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres' npm run db:deploy
```
```powershell
# PowerShell
$env:DIRECT_URL='postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres'; npm run db:deploy; Remove-Item Env:DIRECT_URL
```
- Debe terminar con `All migrations have been successfully applied`. En **Table Editor** verás las tablas con la etiqueta **RLS enabled**.
- La restricción anti-solapamiento de citas (`appointments_no_overlap`) usa un índice GiST nativo de Postgres: no hace falta activar extensiones en Supabase.
- En despliegues posteriores no hace falta repetirlo a mano: el Build Command de Render (sección 3) ejecuta `npm run db:deploy`, que solo aplica las migraciones nuevas.
- **Nunca uses `prisma migrate dev` ni `prisma migrate reset` contra Supabase**: son solo para la base local y pueden borrar datos.

### 2.4 Bucket de comprobantes
1. **Project Settings → API Keys**: copia la **Project URL** (`https://<project-ref>.supabase.co`) y la clave **`service_role`** (secreta).
   - La clave `service_role` salta RLS y da acceso total: solo va en la API. Nunca en la app, en la web ni en un commit.
2. En `apps/api`, crea el bucket privado (idempotente: se puede repetir):
```bash
# Git Bash
SUPABASE_URL='https://<project-ref>.supabase.co' SUPABASE_SERVICE_ROLE_KEY='<service_role>' npm run storage:setup
```
```powershell
# PowerShell
$env:SUPABASE_URL='https://<project-ref>.supabase.co'; $env:SUPABASE_SERVICE_ROLE_KEY='<service_role>'; npm run storage:setup; Remove-Item Env:SUPABASE_URL, Env:SUPABASE_SERVICE_ROLE_KEY
```
3. En **Storage** debe aparecer el bucket `vouchers` **sin** la etiqueta *Public*, limitado a JPG/PNG/WebP de hasta 5 MB.

---

## 3) Desplegar la API (`apps/api`) — Render (recomendado)
1. Entra a https://render.com y crea cuenta → **New +** → **Web Service**.
2. Conecta tu repositorio de GitHub.
3. Configura:
   - **Name:** `nailstudio-api` (o el que prefieras)
   - **Root Directory:** `apps/api`
   - **Runtime:** Node
   - **Build Command:** `npm ci --include=dev && npm run build && npm run db:deploy`
     - `--include=dev` es necesario: con `NODE_ENV=production`, npm no instalaría `prisma` ni `typescript` (son dependencias de desarrollo) y el build fallaría.
     - `npm run db:deploy` aplica las migraciones pendientes con `DIRECT_URL` antes de arrancar la versión nueva.
   - **Start Command:** `npm start`
   - **Instance Type:** Free sirve (no hay disco que conservar).
4. **Environment Variables** (Environment → Add):
   | Key | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `DATABASE_URL` | cadena del **Transaction pooler** (puerto 6543), ver 2.2 |
   | `DIRECT_URL` | cadena del **Session pooler** (puerto 5432), ver 2.2 |
   | `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
   | `SUPABASE_SERVICE_ROLE_KEY` | clave `service_role` (secreta) |
   | `SEED_ADMIN_PASSWORD` | contraseña inicial de `admin@nailstudio.com` (fuerte, única) |
   | `SEED_MANICURIST_PASSWORD` | contraseña inicial de `manicurist@nailstudio.com` |
   | `JWT_SECRET` | una cadena larga y aleatoria (mín. 32 chars) |
   | `JWT_ACCESS_EXPIRES` | `15m` |
   | `REFRESH_TOKEN_EXPIRES_DAYS` | `7` |
   | `BCRYPT_ROUNDS` | `10` |
   | `CORS_ORIGINS` | `https://<tu-frontend>.vercel.app` (actualiza cuando tengas la URL) |
   | `COOKIE_SECURE` | `true` |
   | `COOKIE_SAME_SITE` | `none` |
   | `TRUST_PROXY` | `true` |

   Opcionales: `SUPABASE_VOUCHER_BUCKET` (por defecto `vouchers`), `VOUCHER_SIGNED_URL_TTL` (por defecto 900 s), `VOUCHER_MAX_BYTES` (por defecto 5 MB), `SMTP_*` (recordatorios por correo) y `WHATSAPP_*`/`TWILIO_*` (recordatorios por WhatsApp).
   - **Sin `DATABASE_URL`, `SUPABASE_URL` o `SUPABASE_SERVICE_ROLE_KEY`, la API no arranca en producción.** Es intencional: así nunca corre en producción sin base de datos o guardando comprobantes en memoria.
   - `SEED_CLIENT_PASSWORD` no se define en producción, así no se crea la clienta de demostración.
   - Las usuarias semilla, el catálogo y la configuración del estudio se crean en el primer arranque si faltan, y nunca se sobrescriben. Una vez creadas, cambiar `SEED_*_PASSWORD` **no** cambia la contraseña.
   - No definas `EXPOSE_RESET_TOKEN` en producción: haría que la API devolviera el código de recuperación de contraseña en la respuesta.
5. Crea el servicio y espera el deploy. Tu API quedará en: `https://<nailstudio-api>.onrender.com`
6. Verifica:
   - `https://<nailstudio-api>.onrender.com/health` → `{ "data": { "status": "ok" } }`.
   - Inicia sesión con `admin@nailstudio.com` y la contraseña de `SEED_ADMIN_PASSWORD`.
   - En Supabase → **Table Editor** → `users`: deben estar la administradora y la manicurista.

> **Plan gratuito de Render:** el servicio se duerme tras 15 min sin tráfico. Mientras duerme no corren los trabajos programados: la expiración de citas sin comprobante se pone al día cuando despierta, pero un recordatorio cuya ventana pasó durmiendo no se envía. Los datos no se pierden (están en Supabase).

### Alternativa: Railway
1. https://railway.app → New Project → Deploy from GitHub repo.
2. Configura el servicio con **Root Directory** `apps/api`.
3. **Build:** `npm ci --include=dev && npm run build && npm run db:deploy` — **Start:** `npm start`.
4. Variables: mismas que arriba. Railway asigna `PORT` automáticamente. No hace falta Volume.
5. Genera dominio público: Settings → Networking → Generate Domain.

---

## 4) Desplegar el Frontend PWA (`apps/web`) — Vercel (recomendado)
1. Entra a https://vercel.com → Add New → Project → importa tu repo.
2. Configura:
   - **Framework Preset:** Vite
   - **Root Directory:** `apps/web`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. **Environment Variables**:
   | Key | Value |
   |---|---|
   | `VITE_API_URL` | `https://<tu-api>.onrender.com/api/v1` |
4. Deploy. Obtendrás un enlace permanente: `https://<tu-proyecto>.vercel.app`
5. **Actualiza CORS en la API:** vuelve a Render/Railway y pon `CORS_ORIGINS=https://<tu-proyecto>.vercel.app`, luego redeploy/restart la API.

### Alternativa: Netlify
1. https://app.netlify.com → Add new site → Import from Git.
2. **Base directory:** `apps/web` — **Build command:** `npm run build` — **Publish directory:** `apps/web/dist`.
3. Variable: `VITE_API_URL=https://<tu-api>.onrender.com/api/v1`.
4. El archivo `public/_redirects` (incluido) asegura el routing SPA.

---

## 5) Validar PWA instalable (requisito PWABuilder / Play Store)
1. Abre tu URL `https://<tu-proyecto>.vercel.app` en Chrome (Android o desktop).
2. DevTools → **Lighthouse** → selecciona **Progressive Web App** → Analyze. Debe pasar los requisitos de instalabilidad (manifest, service worker, HTTPS, íconos 192/512).
3. Comprueba: botón "📲 Instalar App" funciona; en Android aparece el prompt; en iPhone muestra instrucciones "Agregar a pantalla de inicio".
4. Para empaquetar a Android (TWA): https://www.pwabuilder.com → ingresa tu URL → genera paquete para Google Play.

---

## 6) Checklist de producción
- [ ] Migraciones aplicadas en Supabase (`npm run db:deploy` con `DIRECT_URL`, puerto 5432) y todas las tablas con **RLS enabled**.
- [ ] Bucket `vouchers` creado con `npm run storage:setup` y **privado**.
- [ ] `DATABASE_URL` (6543), `DIRECT_URL` (5432), `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` solo en las variables de la API.
- [ ] `SEED_ADMIN_PASSWORD` y `SEED_MANICURIST_PASSWORD` fuertes; `SEED_CLIENT_PASSWORD` sin definir.
- [ ] `JWT_SECRET` fuerte y único (no usar el de `.env.example`).
- [ ] `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=none`, `TRUST_PROXY=true` en API.
- [ ] `CORS_ORIGINS` contiene exactamente la URL del frontend (https).
- [ ] `VITE_API_URL` (web) y `EXPO_PUBLIC_API_URL` (app) apuntan a la API con `/api/v1`.
- [ ] Probar flujo completo: cotizar → reservar → subir comprobante → aprobar en `/admin` → completar → resumen de ingresos.
- [ ] (Opcional) Configurar SMTP en la API para recordatorios por correo cuando falte 1 hora.

## Credenciales semilla
- Producción: `admin@nailstudio.com` y `manicurist@nailstudio.com`, con las contraseñas de `SEED_ADMIN_PASSWORD` y `SEED_MANICURIST_PASSWORD`. Si falta una de esas variables, esa usuaria no se crea (nunca hay claves por defecto en producción).
- Las contraseñas de desarrollo (`Admin1234`, etc.) solo existen en la base local.

## Notas
- **Comprobantes:** la BD guarda solo la ruta (`<idCita>/<uuid>.<ext>`); la API firma URL de 15 min al responder. Si un borrado de compensación falla, el archivo queda huérfano en el bucket (solo se registra en el log; no hay limpieza automática).
- **Respaldo:** el plan gratuito de Supabase no incluye backups descargables. Para un respaldo manual: `pg_dump` con la cadena del Session pooler (5432).
- El antiguo almacenamiento en archivo JSON (`DATA_DIR/store.json`) se eliminó en el Módulo 5 (P7): sus datos no se importan. `DATA_DIR` y `PERSISTENCE_ENABLED` ya no se usan.

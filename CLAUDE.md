# CLAUDE.md — NailStudio (Nb_nails)

Memoria y contexto del proyecto para Claude Code. Complementa `AGENTS.md` (mentoría DERCA, roles, marca) y `docs/DERCAS.md` (RF, RN, API, errores: **fuente de verdad**). Si algo aquí choca con el DERCAS, avisa antes de actuar.

## Regla de oro
**Nunca romper ni borrar los flujos ya funcionales de los Módulos 1 al 4.** Todo cambio nuevo debe ser aditivo o una migración que conserve el mismo comportamiento y el mismo contrato de la API (`/api/v1`, `{ data }` / `{ error: { code, message, details } }`).

## Monorepo
Raíz: `C:\Users\Naye\Downloads\desarrollo6to`

| Carpeta | Qué es |
|---|---|
| `apps/api` | Backend Node.js + Express + TypeScript (ESM, `tsx`), Zod, JWT, bcryptjs, node-cron, nodemailer, tesseract.js (OCR de comprobantes) |
| `apps/mobile` | App React Native + Expo SDK 58 + Expo Router (typed routes), TanStack Query, RHF + Zod, Luxon, expo-secure-store, expo-notifications, expo-image-picker |
| `apps/web` | PWA React + Vite + Tailwind (panel web / clienta). Desplegada en Vercel/Netlify |
| `docs/` | `DERCAS.md` (especificación), `DEPLOYMENT.md`, `AGENT-ORCHESTRATION.md` |
| `.agents/` | Agentes orquestador, diseño, backend, frontend |

API en producción: `https://frontend-nails.onrender.com/api/v1` (Render, plan Free: la primera petición puede tardar ~60 s). La app lee `EXPO_PUBLIC_API_URL`.

**Datos (decisión confirmada 2026-12-02):** la base oficial es **PostgreSQL en Supabase**, a la que solo entra la API, vía **Prisma**. Los comprobantes de depósito van a **Supabase Storage** (bucket privado): la BD guarda solo la ruta y la API entrega URL firmadas de corta duración. Las claves de Supabase viven solo en el `.env` de la API, nunca en la app ni en la web.

## Validación obligatoria antes de dar algo por terminado
- **API:** `cd apps/api && npx tsc --noEmit` (siempre). Además `npm test` (Vitest + Supertest) y `npm run lint`.
- **Mobile:** `cd apps/mobile && npx tsc --noEmit` y `npx expo lint`. Paquetes nuevos con `npx expo install` (ver `apps/mobile/AGENTS.md`: consultar docs de Expo v58, no la memoria).

## Base de datos local (desde P1)
- `cd apps/api && npm run db:up`: Postgres 17 en Docker (`nailstudio-pg`, `127.0.0.1:5433`) con las bases `nailstudio_dev` (`.env`) y `nailstudio_test` (Vitest). Usa `docker-compose.yml` y `docker/postgres/init/`.
- Prisma **7.10.1** (versión fijada; la etiqueta `latest` del CLI apunta a una 8.0 RC).
  - La configuración del CLI está en `prisma.config.ts`: usa `DIRECT_URL` y, si no existe, `DATABASE_URL`.
  - El cliente generado va en `src/generated/prisma` (en `.gitignore`); se regenera con `postinstall` y `build`.
  - En código se usa con `getPrisma()` de `src/db/prisma.ts` (adaptador `@prisma/adapter-pg`, creado al primer uso).
- Migraciones: `npm run db:migrate` (dev) y `npm run db:deploy` (Supabase/test).
  - Para SQL a mano: `prisma migrate dev --create-only`, editar y luego aplicar.
  - La migración `init` agrega a mano CHECKs y **RLS activado en todas las tablas**: sin políticas, la API REST de Supabase no puede leerlas con la clave anon. Toda tabla nueva debe llevar `ENABLE ROW LEVEL SECURITY`.
- **No ejecutar `prisma init` en el repo**: crea carpetas `.agents`, `.claude` y `.windsurf`.
- **Pruebas (desde P2):** necesitan el contenedor encendido (`npm run db:up`).
  - `vitest.config.ts` fuerza `DATABASE_URL`/`DIRECT_URL` a `nailstudio_test`, así un `.env` que apunte a Supabase nunca se usa en pruebas.
  - `tests/globalSetup.ts` aplica `migrate deploy`. Los archivos corren en serie (`fileParallelism: false`), unos 55 s en total.
  - `resetData()` hace un `TRUNCATE ... RESTART IDENTITY CASCADE` de todas las tablas y vuelve a sembrar. Se niega a ejecutarse si la base no termina en `_test`.
- **Semillas:** `src/db/seed.ts` (`seedAll`) es idempotente y solo crea lo que falta. Se ejecuta al arrancar la API, con `npm run db:seed` y en cada `resetData()`.
  - En producción, una usuaria semilla solo se crea si existe su `SEED_*_PASSWORD`.
  - Desde P2 la API **exige** `DATABASE_URL` al arrancar. **No desplegar en Render** hasta configurar Supabase (P7).
- **Concurrencia en repositorios:** usar `updateMany` con condición (por ejemplo `where: { id, revokedAt: null }`) y revisar `count`, nunca "leer y luego escribir". Una prueba de concurrencia se valida **también rompiendo el arreglo**: tiene que fallar sin él. Por HTTP las carreras casi no se reproducen; hay que llamar al servicio en paralelo.
- Prisma devuelve `Decimal` como objeto. El repositorio lo convierte a `number`, y los `Date` a ISO string, para no romper el contrato.
- Las columnas UUID (`@db.Uuid`) fallan con ids que no son UUID (por ejemplo `'no-existe'`). El repositorio debe validar el formato y devolver `null`, para que la API responda 404 y no 500.

## App móvil: rutas duplicadas (mantener sincronizadas)
Las rutas existen **en dos carpetas idénticas**: `apps/mobile/app/` y `apps/mobile/src/app/`. Cualquier cambio en una pantalla o layout se aplica en ambas, y al final se verifica con:
```bash
diff -rq apps/mobile/app apps/mobile/src/app   # debe no imprimir nada
```
Código que no es ruta (api, auth, components, features, lib, theme, types) vive solo en `apps/mobile/src/` (alias `@/*` → `src/*`).

Estructura de rutas:
- `index.tsx` redirige según rol: sin sesión → `(auth)/login`; `ADMIN`/`MANICURIST` → `(manicurist)/(tabs)`; `CLIENT` → `(client)/(tabs)`.
- `(auth)`: login, register, forgot-password, reset-password.
- `(client)/(tabs)`: index (inicio), catalog (catálogo tipo tienda: filtros Manos/Pies y técnica), appointments (Próximas / Historial, con "Pagar anticipo"), profile.
- Flujo de carrito (fase 3, rama `feature/carrito`): `(client)/service/[id]` (personalizar y agregar) → `cart` (máx. 3 servicios) → `schedule` (día y hora de inicio calculadas por la API) → `payment/[id]` (cuenta regresiva hasta `paymentDeadline`, copiar cuentas, subir comprobante) → `booking-success/[id]`. El carrito vive en memoria (`src/features/cart/CartContext.tsx`, `CartProvider` en `(client)/_layout`). `(client)/booking.tsx` es el flujo anterior de un servicio por turno: se conserva, pero el catálogo ya no enlaza ahí.
- `src/api/client.ts`: un 401 de `/auth/login` (`INVALID_CREDENTIALS`) se muestra como "Correo o contraseña incorrectos"; las rutas `/auth/*` no intentan renovar la sesión.
- `(manicurist)/(tabs)`: index (agenda), clients, manage-catalog y reports (estas dos solo visibles a ADMIN vía `href: isAdmin ? undefined : null`) y account ("Mi cuenta", visible para ADMIN y MANICURIST).
- **Mi cuenta (2026-12-08):** `src/features/account/AccountScreen.tsx` (ruta delgada `(tabs)/account.tsx`, ícono `user`). Muestra nombre, correo y rol ("Administradora" / "Manicurista") y un botón "Cerrar sesión" con el mismo aviso que la clienta ("¿Deseas salir de tu cuenta?" → `signOut()` → `(auth)/login`). Es el único lugar del personal para salir: se quitó el "Salir" de la Agenda.
- **Letra, orden y texto completo (2026-12-08):**
  - Todo tamaño, letra e interlineado sale de `src/theme/theme.ts`: `typography.size` (agrega `xxs` 11 y `display` 40), `typography.lineHeight` (≈1,4 × la letra), `headerTitleStyle`/`headerOptions` (Cormorant, centrado), `cardStyle`, `cardTitleStyle` y `emptyTextStyle`. No escribir `fontSize`, `lineHeight` ni `fontFamily` con números o nombres sueltos (la única excepción es la línea temporal "dev" del login, que no se commitea).
  - Centrados: títulos de encabezado (`headerTitleAlign: 'center'`), títulos de tarjeta, mensajes de "no hay…" y pestañas. También el bloque de arriba de cada pantalla (frase pequeña, título y descripción) con `centerText` del tema: Inicio, Catálogo, Mis citas, Perfil, Reserva, Clientas, Agenda, Gestión, Finanzas, Recuperar y Nueva contraseña. A la izquierda a propósito: listas (citas, clientas, ingresos/egresos, servicios, filas del carrito), formularios, textos de ayuda, notas, direcciones y filas con monto a la derecha.
  - Sin `numberOfLines` ni "…": el texto baja de línea (Finanzas, línea de tiempo, visor de fotos, `IconLabel`). Única excepción: etiquetas de pestañas (`src/components/navigation/tabBar.tsx`).
  - **Barra de pestañas** (`tabBar.tsx`, la usan clienta y personal): `TabIcon`, `TabLabel` y `useTabBarStyle()`. Alto calculado con `fontScale` + `useSafeAreaInsets().bottom` (no queda bajo los botones de Android). Etiquetas con tope `maxFontSizeMultiplier` 1,25; las de dos palabras pueden usar 2 líneas y, si una palabra no cabe en un celular angosto, se achica (`adjustsFontSizeToFit`, mínimo 0,75) en vez de cortarse. Pensado para las 5 pestañas de la Administradora.
  - Finanzas: Ingresos y Egresos se apilan si `fontScale > 1.15` o el ancho es < 360; el monto ya no se achica solo.
  - Calendario: números y días de la semana con tope 1,4; los círculos crecen con el número (`minWidth`/`minHeight`). Línea de tiempo: el alto por minuto se multiplica por `fontScale` y los bloques usan `minHeight`. Horario: la fila del día se parte en dos (`flexWrap`) en vez de cortar el nombre.
- **Gestión ordenada (2026-12-08):**
  - `manage-catalog.tsx` es solo un menú de tarjetas (`ManageMenuScreen`). Cada tarjeta abre `(manicurist)/manage/[section]` (`ManageSectionScreen`, botón atrás "Gestión" en `(manicurist)/_layout`).
  - Registro de secciones en `src/features/manage/sections.tsx`, en este orden: services, effects, lengths, hours, blocked, payment, web-shifts, location, texts.
  - Componentes: `ServicesSection`, `EffectsSection`, `ConfigSections.tsx` (Hours, Blocked, Payment, WebShifts, Location, Texts) y `shared.tsx` (ayudas, estilos, `useSaveConfig`, `WithStudioConfig`). `CatalogExtrasEditor` exporta `EffectsListEditor` y `LengthsEditor`.
  - **Cada sección de configuración guarda solo su parte** (`PUT /studio-config` conserva el resto). Antes un único botón guardaba anticipo, cuentas, turnos web, bloqueos y WhatsApp juntos.
  - Los formularios toman su estado inicial al montarse (`WithStudioConfig` espera la configuración), sin `useEffect` que copie datos al estado. Por eso `expo lint` bajó de 18 a 12 problemas.
  - El bloqueo de turnos por fecha usa los turnos **guardados** en "Turnos de la reserva web".
  - Gestión sigue siendo solo ADMIN (`AdminGate`).
- **Equipo (2026-12-08):** décima tarjeta de Gestión (`team`, `src/features/team`: `TeamSection` y `api.ts`).
  - **Cómo se crean manicuristas:** el registro (`/auth/register`) siempre crea CLIENT y su schema `.strict()` rechaza `role`. Antes solo existía la de la semilla; ahora la Administradora la crea desde "+ Nueva manicurista".
  - API (`admin.routes.ts`, `staff.service.ts`, `staff.validators.ts`; solo ADMIN, sin sesión 401, otros roles 403):
    - `GET /admin/staff`: manicuristas vigentes (`usersRepo.listByRole`), de la más nueva a la más antigua. Solo `id`, `firstName`, `lastName`, `email`, `phone` y `createdAt`.
    - `POST /admin/staff`: `firstName`, `lastName?`, `email`, `phone` (7 a 20, dígitos, espacios, `+`, `-` y paréntesis) y `password` (8 a 72), con `.strict()`. Se crea con `usersRepo.create` (bcrypt, igual que el registro) y rol MANICURIST. Correo repetido (sin importar mayúsculas, aunque sea de una clienta) → 409.
    - Nunca se devuelve la contraseña ni su hash. Ningún middleware registra cuerpos de petición.
  - App: lista con nombre, correo, teléfono y "Cuenta creada el …", o "Todavía no hay manicuristas registradas". El formulario usa RHF + Zod y `PasswordInput`. Un 409 marca el correo con "Este correo ya está registrado". Al crear, un aviso muestra solo el correo; la contraseña no se vuelve a mostrar.
  - Pruebas: `tests/db/staff.db.test.ts` (7), incluida "la nueva manicurista inicia sesión y ve la Agenda (`GET /appointments` 200), pero no Finanzas ni Equipo (403)".
- Fase 4 (carrito): la agenda tiene filtro "Día" con línea de tiempo (`src/features/agenda/`: `buildTimeline` + `DayTimeline`; amarillo pendiente, verde confirmada, gris completada, huecos libres y franja de limpieza). En Gestión: servicios con zona Manos/Pies y duración mínima/máxima; efectos y largos solo precio (los minutos guardados no se tocan); `src/features/manage/OpeningHoursEditor` (horario por día, intervalo, limpieza, plazo de pago, ejemplo en vivo) y `SalonLocationEditor` (expo-location, enlace de Maps). La clienta ve `src/features/location/SalonLocationCard` ("Cómo llegar" con enlaces `google.com/maps/dir/?api=1`, sin SDK ni claves).
- Fase 4.5 (diseño por servicio): `src/features/design/`. En el detalle del servicio, hasta 3 fotos (Galería/Cámara, comprimidas con `expo-image-manipulator` a 1600 px y JPG 0.7) y una nota de 300 caracteres que viajan en el `CartItem`. Al crear la cita, `DesignUploadProvider` (en `(client)/_layout`) las sube a cada ítem en segundo plano ("Subiendo diseños 2/3", "Reintentar"), sin frenar el pago. En Mis citas → detalle se agregan o quitan fotos y se edita la nota hasta antes del inicio. La agenda muestra miniaturas y nota por servicio, un visor a pantalla completa y "📸 N" en la tarjeta y en la línea de tiempo.
- Fase 4.6 (cómo pide el diseño): `src/features/design/preference.tsx`. Con al menos 1 foto aparecen los chips "Igual a la foto" / "Con cambios" (ninguno por defecto; "Con cambios" muestra "Cuéntanos qué cambiarías"). El campo se llama "¿Cómo lo quieres?", es opcional y admite 300 caracteres. La opción viaja en el `CartItem` (`designPreference`) y se guarda con la nota. La agenda muestra "✅ Igual a la foto" / "✏️ Con cambios" bajo las fotos.

- **Subir archivos desde la app (corregido en la fase 4.5):** en Expo SDK 58 el `fetch` global es `expo/fetch` (salvo `EXPO_PUBLIC_USE_RN_FETCH`). Su FormData solo acepta texto, `Blob` o un `File` de `expo-file-system`. El `{ uri, name, type }` de React Native clásico falla en el teléfono con "Unsupported FormDataPart implementation" y la petición nunca llega a la API. Usar `form.append('photo', new File(uri))`, como en `src/features/design/api.ts`. `expo-file-system` es dependencia directa desde entonces (`npx expo install`). Las tareas de subida se arman en `src/features/design/tasks.ts` (lógica pura: cada foto va al ítem de su servicio, con tope de 3 por servicio, y cada tarea lleva una etiqueta para el aviso de error).

- **Fase 4.7 (avisos a la clienta):**
  - `src/features/notifications/ClientNotices.tsx` (`ClientNoticesProvider` en `(client)/_layout`, aviso flotante en `(client)/(tabs)/_layout` y puntito dorado en la pestaña Citas) lee `GET /me/notifications`. Se refresca al volver a primer plano (AppState), al entrar a Citas y cada 60 s con la app abierta.
  - Abrir la cita (Mis citas, `?open=<id>`) la marca vista con `POST /me/notifications/seen`.
  - Push (`src/lib/pushNotifications.ts`), solo fuera de Expo Go mediante `getNotifications()`: crea el canal `appointment-updates`, pide permiso, obtiene el token con `extra.eas.projectId` (sin él no registra), hace `POST /me/push-tokens` y al tocar la notificación abre la cita. `signOut` llama primero a `DELETE /me/push-tokens`.

Tokens solo en `expo-secure-store` (`src/auth/storage.ts`); refresh token enviado en el body para móvil.

## Backend: arquitectura actual
`routes → controllers → services → repositories → Prisma (PostgreSQL)`. Todo montado en `src/app.ts` bajo `/api/v1`.

- **Ya en PostgreSQL (P2):** usuarias, refresh tokens, códigos de recuperación y ficha técnica (repositorios con `getPrisma()` y mapeo en `src/db/mappers.ts`). Los mapas de usuarias del store en memoria quedan sin uso hasta P7.
- **Ya en PostgreSQL (P3):** catálogo (`catalog.repo.ts`, ahora **async**) y configuración del estudio (`studioConfig.repo.ts`).
  - **Catálogo:** el orden lo da `sort_order` (orden de alta). Servicios y efectos usan borrado lógico: no se listan ni se cotizan, pero el historial los conserva (`effectNamesByIds` incluye borrados). Los largos se borran físicamente y un código duplicado da 409.
  - **Configuración:** se lee de Postgres en cada petición, sin caché (decisión de la usuaria: con varias instancias, un bloqueo debe aplicarse de inmediato). Se carga **una vez por operación** y se pasa como parámetro (`getActiveShifts(cfg)`, `isDateBlocked(cfg, …)`, `loadSalonLocation()`). `update()` usa `SELECT … FOR UPDATE` para que guardados simultáneos no se pisen.
  - `normalizeStudioConfig` vive en `src/domain/studioConfig.ts`, movido tal cual; ese archivo desactiva `no-explicit-any` hasta que se tipe.
  - **Semillas:** cada tabla del catálogo solo se siembra si está **vacía**, así lo borrado no reaparece. En producción, la configuración se siembra **sin** la cuenta bancaria de demostración.
- **Cuidado con async:** `tsc` no detecta `res.json({ data: promesa })` ni `if (!promesa)`. Al volver async un repositorio, revisar a mano cada llamada (`grep` de `repo.` sin `await`).
- **Ya en PostgreSQL (P4):** citas, bitácora e inventario (`appointment.repo.ts`, `inventory.repo.ts`, async). El store en memoria ya no guarda datos de negocio; se borra en P7.
  - **RN-04 en la BD:** restricción `appointments_no_overlap` = `EXCLUDE USING gist (tstzrange(start_at, end_at, '[)') WITH &&) WHERE status IN (PENDING_PAYMENT, CONFIRMED) AND deleted_at IS NULL`. Escrita a mano en la migración `appointments_no_overlap` (Prisma no la expresa). Su violación llega como P2039 con `cause.code = '23P01'` (`isOverlapViolation`) y se responde 409 `APPOINTMENT_OVERLAP`. El chequeo previo del servicio solo evita correr el OCR en vano.
  - **Deadlock con EXCLUDE:** INSERT simultáneos del mismo turno se esperan entre sí y Postgres aborta uno tras ~1 s (40P01 → P2034). A veces fallaban todas y el turno quedaba libre. Por eso `create` toma `pg_advisory_xact_lock` en una transacción antes del INSERT (las reservas se ponen en fila, milisegundos) y reintenta ante P2034 como respaldo. Es intermitente: se prueba con 15 rondas × 20 INSERT.
  - **OCR fuera de la transacción**, antes del INSERT. La subida de comprobante solo se guarda si la cita sigue activa (si expiró durante el OCR → 409 `APPOINTMENT_EXPIRED`).
  - **Cambios de estado:** `appointmentRepo.transition(id, estadosOrigen, patch, nota?)` = `updateMany` condicionado al estado (+ nota de bitácora en la misma transacción). Si `count = 0`, se relee para responder 404 o 409 como antes.
  - **Expiración (RN-05):** un solo `updateMany` (PENDING_PAYMENT, sin comprobante, `created_at` < ahora − 15 min).
  - **Recordatorios:** correo y WhatsApp se "reclaman" con `updateMany` condicionado (`reminded_at`/`reminder_1h_sent_at IS NULL`) antes de enviar: una sola instancia envía cada uno.
  - `depositAmount` se copia de la configuración al reservar (no sale en el JSON; lo usará P6). La bitácora se ordena por `seq` (dos notas pueden caer en el mismo milisegundo).
  - **Cambios de comportamiento (bordes, para no dar 500):** `clientId` inexistente o no UUID en `POST /appointments` → 422; `attendedAt` inválido al completar → 422; `purchasedAt` de inventario debe ser fecha (→ 422) y se devuelve en ISO.
- **P5: comprobantes en Storage y privacidad de citas (RN-01):**
  - **Storage** (`src/storage/voucherStorage.ts`): la BD guarda solo `voucher_path` (`<idCita>/<uuid>.<ext>`). La columna `voucher_url` ya no existe.
    - En las respuestas, `voucherUrl` es una URL firmada de `VOUCHER_SIGNED_URL_TTL` segundos (por defecto 900, acotado a 60–900). Las listas se firman en un solo pedido. Si la firma falla, `voucherUrl` va en `null` y la cita se responde igual.
    - Drivers: `supabase` (producción, obligatorio: sin él la API no arranca) y `local` (memoria, o disco con `VOUCHER_LOCAL_DIR`; su "URL firmada" es un data URI).
    - Bucket privado `vouchers`: `npm run storage:setup` (idempotente: privado, JPG/PNG/WebP, tamaño máximo). **No se ha probado contra un proyecto real.** El driver se prueba con un `fetch` falso.
  - **Validación** (`src/utils/voucherImage.ts`): solo bytes de imagen (data URI base64 o base64 puro). El tipo se detecta por la firma de los bytes (JPG/PNG/WebP), máximo `VOUCHER_MAX_BYTES` (5 MB). Los enlaces http(s) se rechazan con 422 (evita SSRF: antes Tesseract descargaba la URL). El OCR recibe el `Buffer`.
  - **Orden y compensación:** validar → OCR → subir → INSERT/UPDATE. Si la BD no guarda la referencia (409 por RN-04, cita expirada durante el OCR, error), se borra el archivo recién subido. Al reemplazar un comprobante se borra el anterior. Storage caído → 503 `STORAGE_UNAVAILABLE` (código nuevo).
  - **Acceso a `GET /appointments/:id` y `POST /appointments/:id/voucher`:** staff, dueña con sesión (misma regla `isOwnedBy` que "Mis citas") o token de reserva en el header `X-Appointment-Token`. Cualquier otra persona recibe 404, aunque tenga el UUID. Un Bearer vencido sin token → 401, para que la app renueve la sesión.
  - **Token de reserva** (`accessToken`): 32 bytes base64url. Solo viene en la respuesta de `POST /appointments`; la BD guarda su SHA-256 (`access_token_hash`).
  - **`clientId` al reservar:**
    - Sin sesión → 401.
    - Clienta con sesión: la cita es suya; un `clientId` ajeno → 403.
    - Staff: puede indicarlo y debe existir (422 si no).
  - **Clientes:** la web (`BookingModal`) envía el token al subir el comprobante; el panel web muestra la imagen firmada. La app móvil no cambió: reserva siempre con sesión.
- **P6: resumen de caja** (la pestaña ahora es "Finanzas", ver "Finanzas" más abajo; `GET /reports/cash`, `src/services/report.service.ts`, ruta `reports.routes.ts`; solo ADMIN):
  - `deposits` = Σ `deposit_amount` de CONFIRMED + COMPLETED (el depósito copiado al reservar: cambiar el depósito no altera meses pasados). `completedServices` = Σ `price_total` de COMPLETED. Además, la cantidad de citas por estado.
  - **Rango:** `from`/`to` son días de America/Guayaquil (sin horario de verano): `[localDayStartUtc(from), localDayStartUtc(to + 1 día))`. Cada cita cuenta por su `start_at`. Sin parámetros = mes en curso hasta hoy. Máximo 366 días; fechas inválidas, `from > to`, uno solo o parámetro repetido → 422.
  - Una sola consulta `groupBy(status)`: Postgres suma cada estado en `numeric` y el servicio junta CONFIRMED + COMPLETED con `Prisma.Decimal`. Recién al final se pasa a `number`, redondeado a 2 decimales.
  - **App:** pestaña "Resumen" (`(manicurist)/(tabs)/reports.tsx`, solo ADMIN con `href: isAdmin ? undefined : null`), por mes con navegación ‹ ›. Muestra los dos montos por separado y las citas por estado.
- **P7: store en memoria eliminado.** Se borraron `src/store/inMemoryStore.ts` y `persistence.ts`, más `DATA_DIR` y `PERSISTENCE_ENABLED` (en `env.ts` y `.env.example`). Todo dato vive en Postgres; las semillas (`seedAll`) crean usuarias, catálogo y configuración. Comprobado con el servidor compilado (`node dist/index.js`): registro, reserva, aprobación, "Mis citas" y reporte sin escribir nada en `data/`. El `apps/api/data/store.json` local (de noviembre, ignorado por git) quedó sin tocar; no se importa (decisión c).
  - `tsc` no limpia `dist/`: tras borrar un archivo de `src`, su `.js` viejo queda en `dist/` hasta borrarlo a mano (en Render el build parte de cero).
  - **Despliegue con Supabase:** guía paso a paso en `docs/DEPLOYMENT.md` (secciones 2 y 3). Build en Render: `npm ci --include=dev && npm run build && npm run db:deploy` (`prisma` y `typescript` son devDependencies y `NODE_ENV=production` las omitiría). **No probado aún contra un proyecto Supabase real.**
- **Tipos de dominio:** `src/types/index.ts` (`UserRecord`, `AppointmentRecord`, `StudioConfigRecord` con turnos, días laborables, bloqueos, textos, WhatsApp y ubicación privada, etc.).
- **Comprobantes:** llegan como `voucherData` (o `voucherUrl` con un data URI) en `POST /appointments` o `POST /appointments/:id/voucher`, y van a Storage (ver P5). OCR en `src/utils/voucherOcr.ts`.
- **Jobs (`src/jobs/scheduler.ts`):** cron cada minuto → `expirePendingAppointments()` + recordatorio por correo 55–65 min antes; `setInterval` cada 5 min → recordatorios WhatsApp 1h (`reminder.service.ts`, idempotente).
- **`prisma/schema.prisma` (P1):** PostgreSQL, con todos los campos reales de `src/types` más:
  - `deletedAt` en el catálogo (el DELETE será lógico desde P3).
  - `depositAmount` en citas, copiado al reservar, para P6.
  - `voucherPath` para P5. `voucherUrl` es transitorio: guarda el base64 en P4 y se elimina en P5.
  
  Todavía no lo usa ningún repositorio (eso empieza en P2).
- Tests: `apps/api/tests/auth.test.ts`, `catalog.test.ts`, `contract/*` (M1–M4) y `db/*` (P2 auth, P3 catálogo/config, P4 citas/inventario).

### Endpoints principales
- Auth: `/auth/register|login|refresh|logout|forgot-password|reset-password`; `/me`; `/clients/:id/tech-sheet`.
- Catálogo: `/catalog/services|effects|lengths` (lectura pública, escritura ADMIN), `/quote` y `/catalog/quote`.
- Citas: `GET /availability`, `POST /appointments`, `GET /appointments/:id`, `POST /appointments/:id/voucher`.
- Clienta: `GET /my-appointments`, `POST /my-appointments/:id/cancel`.
- Staff (ADMIN/MANICURIST): `GET /appointments`, `PATCH /appointments/:id/complete`, `GET /admin/clients`.
- Solo ADMIN: `/admin/appointments` (+ approve, reject, complete, cancel, log, logs), `PUT|PATCH /studio-config`, `/inventory`, `/admin/inventory`, `/finance` y `GET|POST /admin/staff`.
- `GET /studio-config` con `optionalAuth` (la ubicación exacta solo se revela a quien corresponde).

## Estado de cita
`PENDING_PAYMENT → CONFIRMED → COMPLETED`; `PENDING_PAYMENT → EXPIRED` (15 min sin comprobante); `PENDING_PAYMENT|CONFIRMED → CANCELLED`. Finales: COMPLETED, CANCELLED, EXPIRED. (En el DERCAS aparecen en español: `PENDIENTE_PAGO`, `CONFIRMADA`, …; en código se usan en inglés.)

## Terminado (Módulos 1 a 4)
1. **Catálogo y cotizador inteligente:** servicios, largo de uña (S/M/L/XL con modificadores), efectos/adicionales, retiro previo, cálculo automático de precio y duración (validado también en servidor vía `/quote`).
2. **Reservas:** turnos fijos de 3 h (08–11, 11–14, 14–17, 17–20; configurables, Lun–Sáb), estado `PENDING_PAYMENT` con depósito de $5.00, varias cuentas bancarias, regla de puntualidad de 10 min, **ubicación privada**: dirección y mapa solo se muestran cuando la cita está `CONFIRMED`.
3. **Panel staff por rol:** Administradora (Agenda, Clientas, gestión de precios/catálogo, textos, ubicación, bloqueos de días y de turnos individuales) y Manicurista (Agenda, Clientas, registro del trabajo realizado al completar). Privacidad de alergias.
4. **Citas de la clienta:** pestaña Citas (Próximas / Historial), detalle, cancelación que libera el turno, botón "Recordar por WhatsApp" en la agenda, recordatorios automáticos 1 h antes (servidor + notificaciones locales en `src/lib/appointmentNotifications.ts`).

## Pendiente
### Módulo 5
- ~~Reemplazar el store en memoria/JSON por Prisma + PostgreSQL~~ → hecho (P1–P4, P7). Falta solo crear el proyecto Supabase real y desplegar (guía en `docs/DEPLOYMENT.md`).
- Subida de fotos de comprobantes del depósito ($5.00) a **Supabase Storage** (bucket privado); guardar solo la ruta en la BD.
- Resumen básico de ingresos y citas para la Administradora (el DERCAS define `GET /reports/cash?from=&to=`).

**Plan aprobado (2026-12-02), un commit por paso:**
- P0: pruebas de contrato de M1–M4 (red de seguridad).
- P1: Prisma + schema Postgres + `.env`.
- P2: auth.
- P3: catálogo + `studioConfig` + seed.
- P4: citas, bitácora e inventario, con `EXCLUDE USING gist` para RN-04 y OCR fuera de la transacción.
- P5: comprobantes en Storage + cerrar el acceso sin sesión.
- P6: `/reports/cash` + pantalla de resumen.
- P7: borrar el store en memoria y actualizar docs.

**Decisiones:**
- a) `studio_config`: una sola fila con columnas simples y `jsonb` para `accounts`, `shifts`, `workingDays`, `blockedDates` y `blockedSlots`.
- b) Pruebas con Postgres local en Docker, nunca contra producción.
- c) Se empieza de cero con semillas; no se importa `store.json`.
- d) El resumen muestra dos montos por separado: depósitos de citas `CONFIRMED`/`COMPLETED` y suma de `priceTotal` de las `COMPLETED`.
- e) Las imágenes del catálogo siguen en base64 por ahora.
- f) En P5, ver o subir un comprobante exige sesión o token de reserva.

**Pruebas de contrato (P0):** `apps/api/tests/contract/*.test.ts`. Solo usan HTTP y las semillas, nunca `store`, para que sigan valiendo tras migrar. El reinicio de datos pasa por `tests/helpers.ts` (`resetData`), el único punto que cambia al pasar a Postgres. Una prueba que falle después de migrar significa que se rompió un contrato.

### Módulo 6
- Ajustes visuales finales, íconos personalizados modernos (`apps/mobile/assets`, `app.json`).
- APK con EAS Build (`npx eas-cli@latest build -p android --profile preview`; requiere `eas.json`, aún no existe).

## Pendiente de decidir o revisar (no cambiar sin confirmar)
- ~~`POST /appointments` acepta `clientId` sin sesión~~ → resuelto en P5 (401/403/422).
- `reminder.service.ts` registra en el log los teléfonos de destino (`to`) de WhatsApp. Es un dato personal (RN-15); revisar.
- ~~`GET /appointments/:id` y `POST /appointments/:id/voucher` sin control de dueña~~ → resuelto en P5 (staff, dueña o token de reserva; el resto 404).
- "Mis citas" y el acceso por sesión asocian citas antiguas sin `clientId` por correo o teléfono. El correo no se verifica al registrarse: quien registre el correo de una invitada vería sus citas. Viene de M4; revisar si se agrega verificación de correo.
- Comprobantes huérfanos: si falla el borrado de compensación, solo queda un log (`[vouchers] no se pudo borrar…`); no hay limpieza periódica.
- **Numeración de módulos:** en `AGENTS.md` el Módulo 5 es "Inventario por recetario y finanzas" y el 6 "Panel administrativo web"; aquí se usa la numeración del plan actual (5 = BD + comprobantes + resumen, 6 = visual + APK).
- `apps/mobile/` ya está en git (antes figuraba aquí como untracked).
- Ubicación por coordenadas (migración `salon_coordinates`): `studio_config.salon_lat/salon_lng` (nullable, van en pareja); `exact_address` y `arrival_reference` aceptan NULL. Nunca salen en `GET /studio-config` público; en las citas van dentro de `salonLocation` como `lat`/`lng` **solo si están configuradas** (así la forma de 3 campos del contrato M2 no cambia).
- **Fotos del diseño (fase 4.5, migración `design_photos`):**
  - Tabla `appointment_design_photos` (FK a la cita y al ítem, en cascada, con RLS) y `appointment_items.design_note` (CHECK ≤ 300).
  - Bucket privado `designs`, ruta `<idCita>/<idÍtem>/<uuid>.<ext>`. La migración lo crea solo si existe `storage.buckets` (Supabase); si no puede, avisa y no frena el despliegue. `npm run storage:setup` crea o corrige los dos buckets.
  - Rutas: `POST|DELETE /appointments/:id/items/:itemId/design-photos[/:photoId]` (multipart, campo `photo`, sin librerías: `express.raw` + `Response.formData()` de Node, en `src/middleware/photoUpload.ts`) y `PATCH …/design-note`.
  - Acceso: solo la dueña con sesión (CLIENT). Otra persona → 404 y el staff → 403. La cita debe estar PENDING_PAYMENT o CONFIRMED y sin empezar; si no, 409 `DESIGN_LOCKED` (código nuevo).
  - Límites: máximo 3 por ítem, bloqueando el ítem con `FOR UPDATE` (probado rompiendo el bloqueo). Tipo por firma de bytes y máximo 5 MB → 422.
  - Cada ítem de las respuestas trae `id`, `designNote` y `designPhotos[{id,url,createdAt}]` con URL firmada. Las citas anteriores al carrito tienen `id: null` y no admiten fotos.
  - En desarrollo sin `VOUCHER_LOCAL_DIR` las fotos quedan en memoria y se pierden al reiniciar la API.
  - Fase 4.6 (migración `design_preference`): `appointment_items.design_preference` (TEXT nullable, CHECK `AS_PHOTO`/`WITH_CHANGES`). `PATCH …/design-note` acepta `designNote` y/o `designPreference`: al menos uno, `.strict()`, y lo que no viene no cambia. Cada ítem trae `designPreference`.
- **Avisos y push (fase 4.7, migración `client_notifications`):**
  - Tablas `appointment_notifications` (kind CONFIRMED|REJECTED, `notified_at`, `seen_at`, `push_sent_at`) y `push_tokens` (token único, plataforma ios|android, `active`, `disabled_at`), ambas con RLS.
  - `approve`/`reject` llaman a `notifyAppointmentReview` (`src/services/clientNotification.service.ts`), que nunca lanza: guarda el aviso y envía el push con `fetch` a `https://exp.host/--/api/v2/push/send` (`src/notifications/expoPush.ts`, timeout de 5 s y `EXPO_ACCESS_TOKEN` opcional). `DeviceNotRegistered` desactiva el token y el log no lleva tokens ni datos personales. Las citas sin `clientId` no generan aviso.
  - En pruebas el push nunca sale a la red: `setPushFetch` con un fetch falso, y `resetData()` lo vuelve a null.
  - Un token que se registra con otra cuenta pasa a la cuenta actual.
- **Finanzas (2026-12-07; reemplaza la pestaña "Resumen"; migraciones `finance_entries` y `finance_entries_category_not_null`):**
  - Tabla `finance_entries` (con RLS):
    - `kind`: WALK_IN (clienta sin cita) o EXPENSE (egreso).
    - `category`: PURCHASE, INVESTMENT, FIXED u OTHER. Obligatoria en EXPENSE y NULL en WALK_IN.
    - `amount`: Decimal(10,2), mayor que 0.
    - `entry_date`: DATE, día del estudio.
    - `client_name`, `note` (máximo 300), `created_by`.
    - `service_id` (FK con SET NULL) y `service_name` copiado.
    - `deleted_at`: borrado lógico.
    - Las reglas también van como CHECK en la BD.
  - **Ojo en SQL:** `NULL IN (...)` da NULL, y un CHECK que da NULL deja pasar la fila. Por eso la segunda migración exige `category IS NOT NULL` en EXPENSE (lo detectó la prueba de CHECK).
  - **Rutas, solo ADMIN** (`finance.routes.ts`; sin sesión 401, otros roles 403):
    - `GET /finance?from=&to=`: usa el mismo `resolveRange` que `/reports/cash`; sin parámetros = mes en curso.
    - `POST /finance`.
    - `PATCH /finance/:id`: parcial; `null` borra los campos opcionales; `kind` no se cambia.
    - `DELETE /finance/:id`: lógico.
    - Un id raro, inexistente o borrado → 404.
  - **Resumen** (`finance.service.ts`, sumas con `Prisma.Decimal`):
    - Ingresos = Σ `price_total` de las COMPLETED (por `start_at` en Guayaquil) + Σ WALK_IN (por `entry_date`).
    - Egresos con subtotal por categoría, y balance.
    - `pendingDeposits` = Σ `deposit_amount` de las CONFIRMED. No suma a ingresos.
    - Listas `incomeItems` (citas y "sin cita"; estas traen `entry` para editarlas) y `expenseItems`.
  - Una clienta sin cita NO crea una cita ni ocupa un turno. Su monto se guarda tal cual (la app lo prellena con `/quote`).
  - El inventario sigue aparte y no se suma solo.
  - `/reports/cash` no cambió. `report.service.ts` ahora exporta `addDays` e `isRealDate`.
  - **App** (`src/features/finance`: `FinanceScreen`, `FinanceEntryModal` con RHF + Zod, `api.ts`):
    - La ruta `(manicurist)/(tabs)/reports.tsx` solo monta la pantalla.
    - La pestaña se llama "Finanzas" (ícono `wallet`, solo ADMIN).
    - Abajo, "Citas del mes" por estado sale de `/reports/cash` del mismo mes.
    - El modal se monta con una `key` por apertura, en vez de limpiar el formulario con `useEffect` (el lint lo prohíbe).
  - **Detalle de egresos (2026-12-08, migración `finance_expense_details`):**
    - Columnas `item_name` (qué se compró o en qué se invirtió, 1 a 120), `quantity` (entero de 1 a 100000) y `store_name` (máximo 120).
    - Son solo de EXPENSE: un CHECK exige que en WALK_IN queden NULL, y la API responde 422.
    - `itemName` es obligatorio al crear un egreso. En PATCH no acepta `null` (sí se puede cambiar); `quantity` y `storeName` aceptan `null`.
    - Los egresos guardados antes quedan con `item_name` NULL: se listan, suman y editan igual, y la app muestra su categoría en lugar de lo comprado.
    - App: "¿Qué compraste?" (o "¿En qué invertiste?" si es Inversión) es obligatorio; "Cantidad" y "Dónde lo compraste" son opcionales. La fila muestra lo comprado (× cantidad), debajo categoría · fecha · lugar · nota.
  - Pruebas: `tests/db/finance.db.test.ts` (14).
- Estado de las pruebas (2026-12-08, Equipo): 181/181 (~99 s). Con el detalle de egresos eran 174. Con Finanzas (2026-12-07) eran 170; antes, 160. El 2026-12-06 (fase 4.7) eran 152/152. Tras el arreglo de subida de fotos eran 147. En la fase 4.6 eran 145. En la fase 4.5 eran 144 y en la fase 4, 138. Tras P7 (2026-12-02): `npm test` daba 122/122 (~70 s). Tras P5 eran 114 y tras P4, 97. La prueba de concurrencia RN-04 de `m2-booking.contract.test.ts` ya es `it(...)`: 1 cita y 19 × 409 (antes de P4 se creaban 20 de 20).
- `npm run lint` (tras P7): limpio. En P7 se borró la variable `holder` sin usar de `voucherOcr.ts` (era el único error). Los 8 `any` de la configuración se movieron a `src/domain/studioConfig.ts` con `eslint-disable`; no se corrigieron.
- `npx expo lint` en mobile: 12 problemas tras ordenar Gestión (2026-12-08), todos anteriores. Eran 18 tras las fases 4, 4.5 y 4.6 (2026-12-06). El 2026-12-03 eran 42 (12 errores, 30 advertencias). Los 3 `import/namespace` de `appointmentNotifications.ts` desaparecieron al cargar `expo-notifications` bajo demanda.
- **Expo Go:** `expo-notifications` se carga solo fuera de Expo Go (`getNotifications()` en `src/lib/appointmentNotifications.ts`): importarlo en Expo Go rompía con "Cannot find native module ExpoApplication". En Expo Go no hay recordatorios locales; en APK sí. La app no registra tokens push (los recordatorios del servidor van por correo/WhatsApp). `react-dom` fijado en `19.3.0` (igual que `react`) para que `npx expo install` no choque.
- Las contraseñas de las usuarias sembradas están en el código (`seedUsers`): no usarlas en producción.
- **Correo en producción = Mailjet (decidido 2026-12-07).** Orden en `src/utils/mailer.ts`: **Brevo → Mailjet → Resend → SMTP** (el primero configurado).
  - Brevo no se pudo usar (pedía verificar teléfono). Resend sin dominio propio (`onboarding@resend.dev`) solo entrega al correo dueño de la cuenta: a cualquier clienta responde 403. No hay dominio propio.
  - **Mailjet** (plan Free, 200/día, sin teléfono): Send API v3.1 (`https://api.mailjet.com/v3.1/send`, Basic con `MAILJET_API_KEY:MAILJET_SECRET_KEY`). `MAIL_FROM` = correo verificado en Mailjet como remitente (un Gmail): envía a cualquier destinatario, pero desde @gmail.com puede caer en spam.
  - Con 200 Mailjet informa `Messages[0].Status`; si no es `success` se trata como fallo. Con una sola de las dos claves igual se elige Mailjet y el log dice cuál falta.
  - En Render: `MAILJET_API_KEY`, `MAILJET_SECRET_KEY`, `MAIL_FROM`, `MAIL_FROM_NAME=Nb_nails`. `RESEND_API_KEY` puede quedar (Mailjet va antes). Las claves nunca van al repo.
  - `mailProvider()` elige proveedor (recorta espacios de claves y remitente). El log dice `[mailer] Correo enviado con resend.` o `[mailer] Falló el envío con resend: <motivo>` (sin correos: se reemplazan por `[correo]`, RN-15; un timeout de 10 s se registra como "sin respuesta").
  - `forgot-password`: en producción sin proveedor responde **503 `MAIL_UNAVAILABLE`** (código nuevo) con mensaje en español, antes de buscar a la usuaria (misma respuesta exista o no el correo) y sin crear código. Si el proveedor rechaza un envío, la respuesta sigue siendo la genérica 200 (decir "falló" solo para cuentas existentes permitiría enumerarlas); el motivo queda en el log.
  - La app muestra tal cual los mensajes de códigos en `USER_FACING_CODES` (`src/api/client.ts`); el resto de 5xx sigue traduciéndose al aviso genérico.
  - Pruebas: `tests/db/password-reset-mail.db.test.ts` (fetch falso: Mailjet OK, orden de proveedores, Mailjet 401 / Status error, una sola clave, Resend OK, Resend 403, sin proveedor, vencimiento de 15 min).

## Convenciones
- Código, tipos y campos en inglés (`camelCase`); textos de UI en español.
- Dinero `Decimal(10,2)` en BD (hoy `number` en memoria). Fechas UTC/ISO 8601; mostrar en `America/Guayaquil` con Luxon.
- Validación Zod `.strict()` en todo body. Recurso ajeno → 404. Sin datos sensibles en logs.
- Commits: `feat: ...` en español, citando RN/RF cuando aplique. Commit solo cuando la usuaria lo apruebe.
- `.env` nunca se sube; mantener `.env.example` sin secretos.

# NailStudio API

Backend for NailStudio (Express + TypeScript). Endpoints under `/api/v1`.

## Setup

Requires Node.js ≥ 20.19 and Docker Desktop (local PostgreSQL).

```bash
cp .env.example .env
npm install          # also runs `prisma generate`
npm run db:up        # PostgreSQL 17 in Docker on 127.0.0.1:5433 (nailstudio_dev + nailstudio_test)
npm run db:migrate   # apply migrations to nailstudio_dev
npm run dev
```

## Scripts

- `npm run dev` — start dev server
- `npm run build` — generate Prisma Client + compile TypeScript
- `npm run test` — run Vitest + Supertest (contract tests in `tests/contract`)
- `npm run typecheck` — TypeScript check
- `npm run lint` — ESLint
- `npm run db:up` / `db:down` — start/stop the local Postgres container
- `npm run db:migrate` — `prisma migrate dev` (local only)
- `npm run db:deploy` — `prisma migrate deploy` (Supabase / test DB)
- `npm run db:generate` — regenerate Prisma Client (`src/generated/prisma`, git-ignored)
- `npm run db:studio` — Prisma Studio
- `npm run db:seed` — run the idempotent seeds manually
- `npm run storage:setup` — create/update the private `vouchers` bucket in Supabase Storage (idempotent)

## Database

- Official engine: **PostgreSQL on Supabase**, accessed only by this API through **Prisma 7** (`@prisma/adapter-pg`).
- Runtime uses `DATABASE_URL` (Supabase transaction pooler, port 6543). Migrations use `DIRECT_URL` (port 5432) via `prisma.config.ts`.
- Every table has Row Level Security enabled with no policies, so Supabase's public REST API cannot read them; the API connects as table owner.
- All data lives in PostgreSQL (the old in-memory/JSON store and `DATA_DIR` were removed in Module 5, P7). Seeds (`src/db/seed.ts`) run on startup and only create what is missing; in production the seed users need `SEED_ADMIN_PASSWORD` / `SEED_MANICURIST_PASSWORD`.
- Deposit vouchers go to **Supabase Storage** (private bucket `vouchers`, created with `npm run storage:setup`). The DB stores only the object path; responses carry 15-minute signed URLs. Locally, without `SUPABASE_URL`, vouchers are kept in memory (`VOUCHER_STORAGE=local`).
- Tests always use the local `nailstudio_test` database (forced in `vitest.config.ts`); never run them against Supabase.

## Deploying with Supabase (summary)

Full step-by-step guide (in Spanish): [`docs/DEPLOYMENT.md`](../../docs/DEPLOYMENT.md), sections 2 and 3.

1. Create a Supabase project. From **Connect → Connection string**, copy the **Transaction pooler** string (port 6543) as `DATABASE_URL` and the **Session pooler** string (port 5432) as `DIRECT_URL`.
2. Apply migrations once from your machine: `DIRECT_URL='<session pooler>' npm run db:deploy` (never `migrate dev` / `migrate reset` against Supabase).
3. Create the private bucket: `SUPABASE_URL='https://<ref>.supabase.co' SUPABASE_SERVICE_ROLE_KEY='<service_role>' npm run storage:setup`.
4. On Render/Railway (root `apps/api`):
   - Build: `npm ci --include=dev && npm run build && npm run db:deploy` (`--include=dev` because `prisma` and `typescript` are dev dependencies).
   - Start: `npm start`.
   - Env: `NODE_ENV=production`, `DATABASE_URL`, `DIRECT_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SEED_ADMIN_PASSWORD`, `SEED_MANICURIST_PASSWORD`, `JWT_SECRET`, `CORS_ORIGINS`, `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=none`, `TRUST_PROXY=true`.
   - Without `DATABASE_URL` or the Supabase variables the API refuses to start in production. No persistent disk is needed.

## Notes

- Refresh token delivered in httpOnly cookie scoped to `/api/v1/auth/refresh` (mobile receives it in the body).
- Public register always assigns role `CLIENT`.

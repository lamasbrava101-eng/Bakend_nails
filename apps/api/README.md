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

## Database

- Official engine: **PostgreSQL on Supabase**, accessed only by this API through **Prisma 7** (`@prisma/adapter-pg`).
- Runtime uses `DATABASE_URL` (Supabase transaction pooler, port 6543). Migrations use `DIRECT_URL` (port 5432) via `prisma.config.ts`.
- Every table has Row Level Security enabled with no policies, so Supabase's public REST API cannot read them; the API connects as table owner.
- Migration in progress (Module 5): repositories still use the in-memory store until steps P2–P4 move them to Prisma.

## Notes

- Refresh token delivered in httpOnly cookie scoped to `/api/v1/auth/refresh` (mobile receives it in the body).
- Public register always assigns role `CLIENT`.

# Restaurant Management System

Internal POS, kitchen display, inventory and reporting for one restaurant. Next.js + Supabase.
How it fits together: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Status
Phase 1 (foundation): login, roles and permissions, employee management, audit log, home dashboard.

## Run it locally
1. Install Node.js 22+.
2. `npm install`
3. Copy `.env.example` to `.env.local` and fill in the Supabase URL and keys.
4. Apply the database: run the files in `supabase/migrations/` in order (Supabase SQL editor or `npx supabase db push`).
5. Create the first owner: `npm run create-owner -- you@example.com "Your Name"`
6. `npm run dev`, open http://localhost:3000

## Checks
- `npm run test:db`: database security tests on a local PostgreSQL (`PSQL="sudo -u postgres psql" npm run test:db` on Linux)
- `npm run typecheck`, `npm run lint`, `npm run build`

## Rules
- Never commit `.env.local` or any key. The secret key is server-only.
- Database changes = a new file in `supabase/migrations/`, never edit an applied one.
- Financial and stock records are voided, never deleted.

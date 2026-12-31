# Contributing Guide

[Bahasa Indonesia](CONTRIBUTING.md)

Thank you for your interest in **Light.Bill**. Every kind of contribution is welcome: bug reports, better documentation, new features.

---

## 🛠️ Development setup

1. **Fork and clone**
   ```bash
   git clone https://github.com/USERNAME/LightBill.git
   cd LightBill
   ```

2. **Install dependencies**
   ```bash
   cd lightbill-app
   npm install
   ```

3. **Configure the environment**
   ```bash
   cp .env.example .env
   ```
   The defaults use SQLite (`dev.db`) and a simulated MikroTik (`MIKROTIK_SIMULATION="true"`), so you need no router or external database.

4. **Set up the database**
   ```bash
   npx prisma migrate deploy
   npx prisma db seed
   ```
   Requires Node.js 22 LTS (at least 20.19; Prisma 7 refuses older versions).

5. **Run the app**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

---

## 🚦 Workflow

1. Branch off `main` with a descriptive name: `feat/...`, `fix/...` or `docs/...`.
2. Make your change, following the existing architecture.
3. Run the same checks as CI before committing:
   ```bash
   npx tsc --noEmit
   npm test
   npm run build
   npx eslint . --max-warnings 0
   ```
   All of them must pass without errors or warnings. Tests use a temporary SQLite database and do not touch your `dev.db`.

   For changes to screens or flows, also run the end-to-end tests (they use the build from the step above and their own database in `e2e/.tmp`):
   ```bash
   npx playwright install chromium   # once
   npm run test:e2e
   ```
   Add new pages to the list in `e2e/pages.spec.ts`.
4. If you change `prisma/schema.prisma`, create the migrations and commit them:
   ```bash
   npx prisma migrate dev --name what-changed
   node scripts/sync-postgres-schema.mjs
   DATABASE_URL=postgresql://... SHADOW_DATABASE_URL=postgresql://... npx prisma migrate dev --name what-changed
   ```
   The first creates the SQLite migration, the second copies the schema to `prisma/postgresql/`, the third creates the PostgreSQL migration (needs a local PostgreSQL server). CI rejects a PR when they are out of sync.
5. Write a clear commit message ([Conventional Commits](https://www.conventionalcommits.org/) recommended).
6. Push to your fork and open a **Pull Request** against `main`.

---

## 🌍 Languages

The Indonesian text in the code is the translation key: `t('Bayar Sekarang')` shows that text, or its English entry in `src/lib/en.ts`.

- Every text on a page goes through `t()` (`test/i18n.test.ts`).
- Every error or result the server sends is written in Indonesian and needs an English entry (`test/server-messages.test.ts`). A message composed with values needs a line in `EN_PATTERNS`, with each value as `{name}`.
- Messages to customers (WhatsApp, email, Telegram) are written with `say(language, id, en)`.

---

## 📜 Style guide

- **UI and styling**
  - Layout, spacing and type: **Tailwind v4** utilities (default scale, `gap-2` = 8px).
  - Shared components: `card`, `btn`, `badge`, `form-input`, `data-table` from `src/app/globals.css`. A utility always wins over a component class.
  - Colours: theme tokens (`text-muted`, `bg-card`, `border-border`, `text-primary`, `text-success`), not fixed colours, so dark and light themes both work. Configured in `src/app/tw.css`.
  - Tailwind's preflight is not used; base styles come from `globals.css`.
- **Type safety:** TypeScript with explicit types; avoid `any`.
- **Secrets:** never hard-code credentials or tokens. Use environment variables.
- **Authorization:** every new API route uses a guard from `src/lib/auth.ts` (`requireStaff(req, Action.X)`, `requireAnyStaff`, `requireReseller`) and is listed in `src/lib/route-policy.ts`. `test/authz/coverage.test.ts` fails otherwise.
- **Cron:** use `verifyCronRequest` (`src/lib/cron-auth.ts`) and `withCronLock` (`src/lib/cron-lock.ts`) for every new cron job.
- **Errors:** return 500 errors through `serverError()` (`src/lib/http.ts`); never send `error.message` to the client.
- **Secrets in the database:** add new credential columns to `ENCRYPTED_FIELDS` (`src/lib/prisma.ts`).
- **Security events:** record sensitive changes with `auditSecurity()` (`src/lib/audit.ts`).

Report security problems privately to the maintainer, not in public Issues. The threat model is in `docs/THREAT_MODEL.md`.

Questions? Open a discussion in the GitHub *Issues* tab. Happy coding! 🚀

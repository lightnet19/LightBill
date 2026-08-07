# Light.Bill AI Agent API

Light.Bill exposes a full REST API (124+ routes under `/api/*`). AI agents (Hermes/ARKA, n8n, custom scripts) can call any admin endpoint using a dedicated **AI API Key** — no JWT login flow needed.

## Authentication

Set `AI_API_KEY` in your `.env`:

```env
AI_API_KEY="your-random-secret-key"
```

Then send the key in the `X-AI-Key` header on every request:

```bash
curl https://lightbill.my.id/api/customers \
  -H "X-AI-Key: your-random-secret-key"
```

- The key resolves to the **first active admin staff** of the first tenant — same privilege as an admin login.
- If `AI_API_KEY` is not set, the feature is **disabled** and normal JWT auth applies.
- Wrong/missing key → `401 Unauthorized`.

### Generate a key

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

## Quick Examples

| Purpose | Command |
|---|---|
| List customers | `curl -H "X-AI-Key: KEY" https://lightbill.my.id/api/customers` |
| Dashboard stats | `curl -H "X-AI-Key: KEY" https://lightbill.my.id/api/dashboard` |
| List invoices | `curl -H "X-AI-Key: KEY" https://lightbill.my.id/api/invoices` |
| List routers | `curl -H "X-AI-Key: KEY" https://lightbill.my.id/api/routers` |
| WhatsApp status | `curl -H "X-AI-Key: KEY" https://lightbill.my.id/api/whatsapp` |
| Packages | `curl -H "X-AI-Key: KEY" https://lightbill.my.id/api/packages` |
| Finance report | `curl -H "X-AI-Key: KEY" https://lightbill.my.id/api/finance/report/monthly` |
| OLT health | `curl -H "X-AI-Key: KEY" https://lightbill.my.id/api/olt/health` |

## API Routes Overview (124 routes)

### Auth
- `POST /api/auth/login` — JWT login (username/password)
- `POST /api/auth/logout`, `POST /api/auth/refresh`

### Core Billing
- `/api/customers` (GET/POST), `/api/customers/[id]/sessions`, `/api/customers/[id]/usage`
- `/api/invoices` (GET/POST/PATCH), `/api/dashboard`
- `/api/packages`, `/api/templates`, `/api/mitra`

### Network
- `/api/routers`, `/api/routers/[id]/*` (sync, traffic, pppoe-traffic, syslog, resource, ping-stats, top-consumers, active, ip-pools)
- `/api/olt/*` (health, discovery, ont, ztp, reboot, test)
- `/api/network/odc`, `/api/network/odp`, `/api/network/topology`
- `/api/radius/auth`, `/api/radius/acct`, `/api/radius/sessions`
- `/api/hotspot`, `/api/hotspot/[batchId]`
- `/api/isolir/lookup`

### Finance & HR
- `/api/finance`, `/api/finance/report/daily|monthly|yearly`, `/api/finance/verifikasi`
- `/api/expenses`, `/api/attendance`, `/api/hr/*` (payrolls, incentives, profiles, settings)

### Communication
- `/api/whatsapp` (status, start/stop local engine, blast, send_custom)
- `/api/chat`, `/api/chat/[conversationId]`, `/api/chat/unread`
- `/api/tickets`, `/api/tickets/[id]/action`, `/api/tickets/[id]/messages`
- `/api/telegram/webhook/[tenantId]`

### Client Portal (public)
- `/api/public/[tenantSlug]/checkout|invoices|register`, `/api/public/check-slug`, `/api/public/invoice/[id]`
- `/api/client/*` (auth, dashboard, chat, profile, payment, referral, traffic, usage, tickets)

### System
- `/api/backup/export|logs|restore`, `/api/changelog`, `/api/logs`, `/api/jobs`, `/api/tenant`, `/api/staff`
- `/api/analytics/churn|forecasting|settings`
- `/api/cron/*` (bandwidth, invoices, network-ping, olt-ztp, ont-health)

## Notes for AI Agents

- Responses are JSON, mostly `{ success, data }` or raw arrays.
- POST/PATCH endpoints accept JSON bodies (see `src/app/api/*/route.ts` for exact schemas).
- The `X-AI-Key` mechanism is implemented in `src/lib/auth.ts` → `getAuthUserByApiKey()`.
- For agent integration via MCP: any MCP server / tool wrapper can call these endpoints with the key stored in its config.

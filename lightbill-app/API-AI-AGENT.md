# Light.Bill AI Agent API

Light.Bill exposes a full REST API (125 routes under `/api/*`). AI agents (Hermes/ARKA, n8n, custom scripts) can call admin endpoints using a dedicated **AI API Key** — no JWT login flow needed — within the permissions granted to the key.

## Authentication

Set `AI_API_KEY` in your `.env`:

```env
AI_API_KEY="your-random-secret-key"
```

Then send the key in the `X-AI-Key` header on every request:

```bash
curl https://your-lightbill-domain.com/api/customers \
  -H "X-AI-Key: your-random-secret-key"
```

- The key acts as the **first active admin** of the ISP, limited to the permissions in `AI_API_PERMISSIONS` (see below).
- If `AI_API_KEY` is not set, the feature is **disabled** and normal JWT auth applies.
- Wrong/missing key → `401 Unauthorized`; a permission the key does not hold → `403 Forbidden`.

### Permissions (`AI_API_PERMISSIONS`)

By default the key is **read-only**: it holds every `VIEW_*` permission plus `MONITOR_NETWORK`, except `VIEW_CUSTOMER_SECRETS` and `VIEW_DEVICE_CREDENTIALS`. Grant more explicitly:

```env
# read-only (default)
AI_API_PERMISSIONS=""
# selected permissions (names from src/lib/permissions.ts)
AI_API_PERMISSIONS="VIEW_CUSTOMERS,VIEW_BILLING,MANAGE_BILLING,VERIFY_PAYMENTS"
# every admin permission
AI_API_PERMISSIONS="*"
```

Owner-only actions (payment-gateway credentials, backup restore) are never available to the key. The policy of every endpoint is listed in `src/lib/route-policy.ts`.

### Generate a key

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

## Quick Examples

| Purpose | Command |
|---|---|
| List customers | `curl -H "X-AI-Key: KEY" https://your-lightbill-domain.com/api/customers` |
| Dashboard stats | `curl -H "X-AI-Key: KEY" https://your-lightbill-domain.com/api/dashboard` |
| List invoices | `curl -H "X-AI-Key: KEY" https://your-lightbill-domain.com/api/invoices` |
| List routers | `curl -H "X-AI-Key: KEY" https://your-lightbill-domain.com/api/routers` |
| WhatsApp status | `curl -H "X-AI-Key: KEY" https://your-lightbill-domain.com/api/whatsapp` |
| Packages | `curl -H "X-AI-Key: KEY" https://your-lightbill-domain.com/api/packages` |
| Finance report | `curl -H "X-AI-Key: KEY" https://your-lightbill-domain.com/api/finance/report/monthly` |
| OLT health | `curl -H "X-AI-Key: KEY" https://your-lightbill-domain.com/api/olt/health` |

## API Routes Overview (123 routes)

### Auth
- `POST /api/auth/login` — login (username/password). Browsers get an HttpOnly session cookie; scripts that need a Bearer JWT send `{"issueToken": true}`
- `POST /api/auth/logout`, `POST /api/auth/refresh`

### Core Billing
- `/api/customers` (GET/POST), `/api/customers/[id]/sessions`, `/api/customers/[id]/usage`
- `/api/invoices` (GET/POST/PATCH), `/api/dashboard`
- `/api/packages`, `/api/templates`, `/api/mitra`

### Network
- `/api/routers`, `/api/routers/[id]/*` (sync, traffic, pppoe-traffic, syslog, resource, ping-stats, top-consumers, active, ip-pools)
- `/api/olt/*` (health, discovery, ont, ztp, reboot, test)
- `/api/network/odc`, `/api/network/odp`, `/api/network/topology`
- `/api/network/incidents` (gangguan jaringan; `notice_send` mengirim pesan WhatsApp ke pelanggan terdampak, jadi hanya untuk key dengan izin tulis jaringan)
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

## 🧩 MCP Integration (Recommended)

The fastest way for AI agents to manage LightBill is the official **LightBill MCP Server** — it wraps the full API into 134 ready-to-use tools (CRUD customers, staff, MikroTik routers, OLT/ONT, invoices, payment gateway, inventory, payroll, helpdesk, WhatsApp, and more).

| Source | Link |
|---|---|
| **PyPI** | https://pypi.org/project/lightbill-mcp-server/ |
| **GitHub** | https://github.com/lightnet19/lightbill-mcp-server |
| **MCP Registry** | `io.github.lightnet19/lightbill-mcp-server` |

### Install

```bash
pip install lightbill-mcp-server
```

### Configure (run.sh)

```bash
export LIGHTBILL_BASE_URL="https://your-lightbill-domain.com"
export LIGHTBILL_API_KEY="your-ai-api-key"   # same key as AI_API_KEY
```

### Register with Hermes Agent

```bash
hermes mcp add lightbill --command /path/to/lightbill-mcp-server/run.sh
# → 134/134 tools enabled
```

### Example tool calls

| Task | Tool |
|---|---|
| Dashboard stats | `lb_dashboard` |
| List / add / edit / delete customers | `lb_list_customers`, `lb_customer_create`, `lb_customer_update`, `lb_customer_delete` |
| Suspend / reactivate customer | `lb_customer_suspend`, `lb_customer_reactivate` |
| Manage staff | `lb_staff_create`, `lb_staff_update`, `lb_staff_delete` |
| MikroTik router CRUD + monitor | `lb_router_create`, `lb_router_traffic`, `lb_router_resource` |
| OLT / ONT management | `lb_olt_create`, `lb_olt_ont_reboot`, `lb_olt_ztp_create` |
| Confirm cash payment (auto-reactivate) | `lb_invoice_mark_paid` |
| Approve / reject transfer proof | `lb_payment_verification_approve`, `lb_payment_verification_reject` |
| Set payment gateway (Tripay/Duitku/Midtrans) | `lb_payment_gateway_set` |
| WhatsApp status / send | `lb_whatsapp_status`, `lb_whatsapp_send` |
| Inventory borrow / install | `lb_inventory_borrow`, `lb_inventory_install` |
| Radius session kick / FUP | `lb_radius_kick`, `lb_radius_enforce_fup` |
| Any endpoint fallback | `lb_api_get`, `lb_api_post` |

> ⚠️ Destructive actions (delete customer/staff/router/OLT) and service-affecting actions (reboot ONT, radius kick, backup restore) should be confirmed by a human before execution.

## 📌 Changelog

- **2026-08-07 (commit `bee1f76`)** — WhatsApp engine now calls `fetchLatestBaileysVersion()` and passes the result to `makeWASocket({ version })`, fixing the 405 Connection Failure (QR never appeared). See issue #1.
- **2026-08-07 (commit `beef818`)** — Added `AI_API_KEY` / `X-AI-Key` authentication + this document.
- **2026-08-07** — Official LightBill MCP Server published to PyPI, GitHub, and MCP Registry (134 tools).

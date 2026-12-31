<div align="center">

# 🌐 Light.Bill

[Bahasa Indonesia](README.md) · **English**

### Billing, CRM & Network Automation for ISPs

*Free. Open source. Self-hosted. Production ready.*

<br/>

[![License: MIT](https://img.shields.io/badge/License-MIT-F59E0B?style=for-the-badge)](LICENSE)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/lightnet19/LightBill&root-directory=lightbill-app)

</div>

---

## 📖 About

**Light.Bill** is an all-in-one management platform for internet providers, from neighbourhood and community networks to mid-sized commercial ISPs. Built on **Next.js (App Router)**, **Prisma** and **TypeScript**, it brings billing, MikroTik and GPON OLT management, customer notifications and financial reports into one application.

> **Free forever.** No subscription, no vendor lock-in, fully open source.

**Languages and countries:** Indonesian and English. Each ISP chooses its own country, currency, timezone and language. Online payment gateways accept Rupiah only.

---

## ✨ Features

### 💳 Billing and invoices
- Monthly bills generated automatically by cron
- Automatic proration for customers joining mid-month
- Inclusive or exclusive VAT and a flat or percentage admin fee per gateway
- Self-service payment page for customers, digital receipts and PDF printing
- Referrals with rewards

### ⚡ MikroTik and RADIUS
- PPPoE secrets and hotspot users synchronised to MikroTik
- Automatic isolation of overdue customers (profile change and session cut)
- Live traffic graph, multiple routers (RouterOS v6 and v7)
- Central RADIUS server for PPPoE and hotspot authentication
- Router syslog viewer in the dashboard

### 🔌 GPON OLT management
- Zero-touch provisioning of unconfigured ONUs
- **ZTE C320/C300, Huawei MA5608, VSOL**
- Health polling (Tx/Rx, voltage, temperature, LOS alerts) and ONT history
- Network outages on a router, ODC or ODP: monitoring only proposes, staff decide

### 📲 Notifications
- WhatsApp gateway (Baileys or cloud), Telegram bot and email
- Reminders before the due date, isolation and payment notices
- Blast messages to customer segments, editable templates
- **WhatsApp AI agent** (optional, off by default): customers ask about bills, their modem, tickets and outages in everyday language; uses the ISP's own OpenAI or Gemini API key
- Outage notices to affected customers after a preview

### 🤖 Payments and OCR
- **Midtrans, Xendit, Tripay, Duitku, SumoPod** (QRIS)
- Verified webhooks and idempotent settlement
- Public hotspot voucher shop: pay online, get the voucher at once
- Transfer receipt OCR, local by default (Tesseract.js) or OCR.space with the ISP's key

### 📊 Reports and operations
- Finance dashboard, monthly matrix, PDF and CSV export
- Help desk tickets, activity log and audit trail
- Six roles with permissions: Owner, Admin, NOC, Cashier, Technician, Reseller
- Payroll and technician incentives, GPS attendance, job orders
- Inventory and network assets (ODC, ODP, cable, devices)

---

## 🛠️ Tech stack

| Layer | Technology |
| :--- | :--- |
| Framework | Next.js 16 (App Router), TypeScript 5 |
| Database | Prisma 7 with SQLite or PostgreSQL, chosen from `DATABASE_URL` |
| Authentication | JWT (jose) and bcrypt, HttpOnly cookie, TOTP 2FA |
| Encryption | AES-256-GCM for gateway, bot, router, OLT and PPPoE credentials |
| Messaging | Baileys (multi-device), Telegram Bot API |
| Styling | Tailwind CSS v4 utilities, `globals.css` tokens and components; light and dark, down to 390px |
| Testing | Vitest, Playwright, GitHub Actions |
| Deployment | VPS with PM2, or Vercel |

---

## 🚀 Quick start

Requires **Node.js 22 LTS** (at least 20.19) and npm.

```bash
git clone https://github.com/lightnet19/LightBill.git
cd LightBill/lightbill-app
npm install
cp .env.example .env
npx prisma migrate deploy
npx prisma db seed
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The default `.env.example` uses local SQLite and a simulated MikroTik, so no router or external database is needed.

Demo accounts from the seed (local trials only):

| Role | Username | Password |
| :--- | :--- | :--- |
| Admin | `admin` | `admin123` |
| Cashier | `kasir` | `kasir123` |
| Technician | `teknisi` | `teknisi123` |

For production create the ISP and owner with `scripts/create-tenant.ts`; see the [Deployment Guide](docs/DEPLOYMENT.en.md). With `NODE_ENV=production` the seed uses random passwords.

---

## ⚙️ Environment variables

`lightbill-app/.env.example` lists every variable with an explanation. Required in production:

| Variable | Meaning |
| :--- | :--- |
| `DATABASE_URL` | `file:/path/to/db.sqlite` or a PostgreSQL URL |
| `NEXTAUTH_SECRET` | 32+ random characters; signs sessions |
| `ENCRYPTION_KEY` | 32+ random characters; encrypts credentials. **Keep it safe**, change it only by rotation |
| `CRON_SECRET` | 24+ random characters; sent as `Authorization: Bearer` |
| `NEXTAUTH_URL`, `NEXT_PUBLIC_APP_URL` | The app's public URL |
| `TRUSTED_PROXY_HOPS` / `TRUSTED_IP_HEADER` | So the client IP is read correctly behind Nginx or Cloudflare |

The production server stops at start-up when a required secret is empty, too short or the example value.

---

## 🌩️ Production deployment

📘 **Step by step: [docs/DEPLOYMENT.en.md](docs/DEPLOYMENT.en.md)**: VPS installation, first setup, upgrading, Vercel, backup, key rotation and troubleshooting.

| Feature | VPS / mini PC (recommended) | Vercel |
| :--- | :---: | :---: |
| Database | SQLite or PostgreSQL | PostgreSQL |
| Direct access to MikroTik/OLT on the LAN | ✅ | ❌ (public IP, VPN or bridge agent) |
| Local WhatsApp | ✅ | ❌ (cloud mode) |
| Transfer receipt upload | ✅ | ❌ (no persistent disk) |

---

## 💬 WhatsApp AI agent for customers

Customers write to the ISP's WhatsApp number and are answered like by an admin or technician, with no app to install. It is **off by default**.

- **Customers can:** check bills and get payment links, check their modem, open and follow tickets, ask about outages in their area.
- **Safe by design:** the server identifies the customer by the sender's number; no tool accepts an ID from the model; amounts come from the same code as checkout; PPPoE passwords and secrets are never sent to the model. It hands over to staff live chat when asked, when the customer is upset or when unsure.
- **Cost control:** limits per customer per hour and per ISP per day, with the ISP's own API key.
- Conversations are sent to the chosen AI provider; say so in your privacy policy. Setup: [Deployment Guide](docs/DEPLOYMENT.en.md), section 5.5.

---

## 🤖 AI Agent API and MCP

An API of 131 routes and an [MCP server](https://github.com/lightnet19/lightbill-mcp-server) (`pip install lightbill-mcp-server`) let AI agents manage the platform. Set `AI_API_KEY` and send it as `X-AI-Key`; the key is **read-only** unless you grant more with `AI_API_PERMISSIONS`. Details (Indonesian): [API-AI-AGENT.md](lightbill-app/API-AI-AGENT.md). Confirm destructive actions with a person.

---

## 🔒 Security

- Staff token only in an `HttpOnly` cookie, with CSRF checks; revocable sessions
- Credentials encrypted with AES-256-GCM, with key rotation
- Per-request CSP nonce, HSTS, nosniff
- TOTP 2FA for staff, optional OTP for the customer portal
- Permissions on every API route, checked by tests
- Payment webhooks verified and amounts checked
- Cron endpoints behind a bearer secret and a lock; rate limiting; internal errors never sent to clients

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) and [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md) (Indonesian). Report vulnerabilities privately to the maintainer.

---

## 🤝 Contributing

Fork, branch, make sure `npm test` and `npm run build` pass, and open a pull request against `main`. See [CONTRIBUTING.en.md](CONTRIBUTING.en.md).

## 📄 License

[MIT](LICENSE): free to use, change and distribute, commercially too, with the original licence notice.

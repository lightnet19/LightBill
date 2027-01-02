# Light.Bill 5.0 Deployment Guide

[Bahasa Indonesia](DEPLOYMENT.md)

This guide takes you from an empty server to Light.Bill serving customers, then covers upgrading from 4.x and routine maintenance. All commands are for Ubuntu 22.04/24.04 or Debian 12.

Menu and button names below are those of the English interface.

**Choose your path:**

| Situation | Sections |
| :--- | :--- |
| New installation on a VPS or mini PC (recommended) | 1 → 2 → 3 → 4 → 5 |
| Already on Light.Bill 4.x | 1, then 6 (upgrade), then 5 |
| Deploying to Vercel | 7 |
| Maintenance | 8 and 9 |

> A server inside the ISP's network (a VPS with a VPN to the routers, or a mini PC in the NOC) is recommended because Light.Bill has to reach MikroTik/OLT devices directly, store transfer receipts on disk and run the local WhatsApp mode. Vercel can do none of the three.

---

## 1. Requirements

| Need | Minimum | Notes |
| :--- | :--- | :--- |
| CPU / RAM | 2 vCPU / 2 GB | 4 GB with local WhatsApp and local OCR |
| Disk | 20 GB | SQLite database, receipts, WhatsApp session, backups |
| OS | Ubuntu 22.04+ / Debian 12 | |
| Node.js | **22 LTS** (at least 20.19) | Prisma 7 refuses older versions |
| Domain | 1 subdomain, e.g. `billing.your-isp.com` | HTTPS is required in production |
| Network | The server reaches the MikroTik API (8728/8729) and the OLTs | Over LAN, VPN or a bridge agent (5.6) |

For online payment (Rupiah only), also prepare a gateway account: Midtrans, Xendit, Tripay, Duitku or SumoPod.

---

## 2. Preparing the server

### 2.1 Base packages and Node.js

```bash
sudo apt update && sudo apt upgrade -y
```

```bash
sudo apt install -y git curl build-essential nginx ufw
```

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
```

```bash
sudo apt install -y nodejs
```

```bash
node -v
```

The output must be `v22.x`.

### 2.2 A dedicated user and data folders

The app runs as the user `lightbill`, not root. Data that must survive (database, receipts, WhatsApp session) lives outside the code folder so updates cannot harm it.

```bash
sudo adduser --system --group --home /opt/lightbill lightbill
```

```bash
sudo mkdir -p /var/lib/lightbill/receipts /var/backups/lightbill
```

```bash
sudo chown -R lightbill:lightbill /var/lib/lightbill /var/backups/lightbill
```

### 2.3 Firewall

```bash
sudo ufw allow OpenSSH
```

```bash
sudo ufw allow 'Nginx Full'
```

```bash
sudo ufw enable
```

The app's port (3000) stays closed on purpose; access goes through Nginx only.

---

## 3. Installing the app

### 3.1 Get the code

```bash
sudo -u lightbill git clone https://github.com/lightnet19/LightBill.git /opt/lightbill/app
```

```bash
cd /opt/lightbill/app/lightbill-app
```

```bash
sudo -u lightbill npm ci
```

All following commands run in `/opt/lightbill/app/lightbill-app` as `lightbill`. To make that easier:

```bash
sudo -u lightbill -s
```

### 3.2 Create the secrets

Run this three times and keep the results in a password manager. **A lost `ENCRYPTION_KEY` means no gateway credential, router password or PPPoE password can be read again.**

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 3.3 Fill in `.env`

```bash
cp .env.example .env
```

```bash
chmod 600 .env
```

Edit `.env` (e.g. `nano .env`) and change at least these lines:

```dotenv
DATABASE_URL="file:/var/lib/lightbill/lightbill.db"
NEXTAUTH_SECRET="<secret 1>"
ENCRYPTION_KEY="<secret 2>"
CRON_SECRET="<secret 3>"
NEXTAUTH_URL="https://billing.your-isp.com"
NEXT_PUBLIC_APP_URL="https://billing.your-isp.com"
NEXT_PUBLIC_DEMO_MODE="false"
MIKROTIK_SIMULATION="false"
APP_TIMEZONE="Asia/Jakarta"   # default; each ISP picks its own timezone in Settings
TRUSTED_PROXY_HOPS="1"
RECEIPT_STORAGE_DIR="/var/lib/lightbill/receipts"
WHATSAPP_SESSION_DIR="/var/lib/lightbill/whatsapp_session"   # keeps the WhatsApp login outside the app folder
```

Every variable is explained in `.env.example`. The server **refuses to start** when a required secret is empty, too short or still the example value. This is deliberate.

`TRUSTED_PROXY_HOPS="1"` is right for this setup (internet → Nginx → app). With Cloudflare in front of Nginx, use `TRUSTED_IP_HEADER="cf-connecting-ip"`. A wrong value makes login rate limiting inaccurate.

### 3.4 Database

```bash
npx prisma migrate deploy
```

**Using PostgreSQL?** Set `DATABASE_URL="postgresql://user:pass@host:5432/lightbill"`. Prisma then uses `prisma/postgresql/schema.prisma` and its migrations, so the commands in this guide stay the same. After switching `DATABASE_URL` between SQLite and PostgreSQL, run `npx prisma generate` before building. A running SQLite installation can be moved to PostgreSQL with all its data; see 8.5.

**Do not** run `npx prisma db seed` in production: it inserts demo data. Create the ISP and its owner account with:

```bash
npx tsx --env-file=.env scripts/create-tenant.ts --name "Your ISP" --slug your-isp --owner-username owner --owner-name "Owner Name" --phone 081234567890
```

Outside Indonesia add `--country`, e.g. `--country MY`. Currency and timezone follow from it and can be set with `--currency` and `--timezone`. Customer pages are then in English unless you pass `--language id`. The currency cannot be changed once the ISP has plans or transactions. Online payment gateways accept Rupiah only.

The script prints the owner's first password once. Note it and change it after the first login. The slug appears in public URLs, e.g. `https://billing.your-isp.com/bayar/your-isp`.

### 3.5 Build

```bash
npm run build
```

### 3.6 Run with PM2

Leave the `lightbill` shell (`exit`), then:

```bash
sudo npm install -g pm2
```

If the build stops for lack of memory (`JavaScript heap out of memory`), raise Node's limit for that build: `NODE_OPTIONS=--max-old-space-size=2560 npm run build`.


```bash
sudo -u lightbill pm2 start npm --name lightbill --cwd /opt/lightbill/app/lightbill-app -- start
```

```bash
sudo -u lightbill pm2 save
```

```bash
sudo env PATH=$PATH:/usr/bin pm2 startup systemd -u lightbill --hp /opt/lightbill
```

Check:

```bash
sudo -u lightbill pm2 logs lightbill --lines 30
```

With an unsafe configuration the log shows `Konfigurasi environment tidak aman, server tidak dijalankan` (unsafe environment, server not started) with the variables concerned, and the process stops. Fix `.env`, then `sudo -u lightbill pm2 restart lightbill`.

> **One gateway per ISP.** Each ISP on the same server connects its own WhatsApp number or gateway API on the WhatsApp page: login, blast queue, anti-ban limits, log and bot are separate, and the bot serves only that ISP's customers. Local logins are stored in `<session folder>/<ISP id>/`.
>
> **Scan the QR code once.** The local WhatsApp login is kept in the session folder and reused at every start. By default that folder is `whatsapp_session/` inside the app folder, so it is lost when the app is installed elsewhere or started from another working directory. Set `WHATSAPP_SESSION_DIR` as above (created automatically; it must be writable by `lightbill`) and include it in backups (8.1). If a session already exists in the app folder, move it first: `sudo -u lightbill mv /opt/lightbill/app/lightbill-app/whatsapp_session /var/lib/lightbill/whatsapp_session`.
>
> On the WhatsApp page, **Disconnect for now** keeps the login (Connect uses it again without scanning). **Log out & delete login** removes the device from WhatsApp and deletes the session, so you must scan again. You also need to scan again if the phone removes this device from Linked Devices, or WhatsApp revokes the link (for example when the phone has not opened WhatsApp for about two weeks).

### 3.7 Nginx and HTTPS

Create `/etc/nginx/sites-available/lightbill`:

```nginx
server {
    listen 80;
    server_name billing.your-isp.com;

    client_max_body_size 25m;   # receipts (5 MB) and backup restore (20 MB)

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 120s;
    }
}
```

`X-Forwarded-Host` is required: the CSRF check compares the request's origin with the public host.

```bash
sudo ln -s /etc/nginx/sites-available/lightbill /etc/nginx/sites-enabled/
```

```bash
sudo nginx -t
```

```bash
sudo systemctl reload nginx
```

```bash
sudo apt install -y certbot python3-certbot-nginx
```

```bash
sudo certbot --nginx -d billing.your-isp.com
```

### 3.8 Cron

Keep the cron secret in a file only root can read:

```bash
sudo mkdir -p /etc/lightbill
```

```bash
echo 'CRON_SECRET=<secret 3, the same as in .env>' | sudo tee /etc/lightbill/cron.env > /dev/null
```

```bash
sudo chmod 600 /etc/lightbill/cron.env
```

```bash
sudo crontab -e
```

Add (replace the domain):

```cron
# Bandwidth and network ping every 5 minutes
*/5 * * * * . /etc/lightbill/cron.env; curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://billing.your-isp.com/api/cron/bandwidth > /dev/null
*/5 * * * * . /etc/lightbill/cron.env; curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://billing.your-isp.com/api/cron/network-ping > /dev/null
# Monthly bills and automatic isolation, 00:00 WIB (17:00 UTC)
0 17 * * * . /etc/lightbill/cron.env; curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://billing.your-isp.com/api/cron/invoices > /dev/null
# ONT health every 10 minutes, OLT ZTP every hour
*/10 * * * * . /etc/lightbill/cron.env; curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://billing.your-isp.com/api/cron/ont-health > /dev/null
0 * * * * . /etc/lightbill/cron.env; curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://billing.your-isp.com/api/cron/olt-ztp > /dev/null
```

Outside WIB (UTC+7), move the `invoices` job to just after midnight in the ISP's timezone. When one server serves several timezones, run it every hour (`5 * * * *`); each ISP is still billed by its own date.

A cron job still running is not started twice (response 409); a bill cannot be issued twice for the same period.

---

## 4. Checking the deployment

From any computer:

```bash
curl -sI https://billing.your-isp.com/login | grep -iE "strict-transport|x-frame|content-security"
```

All three headers must appear.

```bash
curl -s -o /dev/null -w "%{http_code}\n" -X POST https://billing.your-isp.com/api/cron/invoices
```

Must print `401` (cron without the secret is refused).

Then in the browser:

- [ ] Log in as owner and change the password (Staff & attendance).
- [ ] Open DevTools → Application → Local Storage: there is no `lnb_token` (the session token is only in an HttpOnly cookie).
- [ ] Call one cron job with the secret and expect `200`:
  ```bash
  curl -s -X POST -H "Authorization: Bearer <CRON_SECRET>" https://billing.your-isp.com/api/cron/network-ping
  ```

---

## 5. First setup in the dashboard

### 5.1 ISP profile

**ISP settings** → enter the ISP's name, address and phone number; they appear on receipts and messages to customers. Choose country, currency, timezone and language here too.

### 5.2 Service plans

**Plan** → create the PPPoE plans and, if you sell vouchers, hotspot plans. The profile name must match the PPP/hotspot profile on MikroTik.

### 5.3 MikroTik routers

1. **Routers** → add the router (address, API port, username, password). The password is stored encrypted.
2. **Setup guide & suspension** → choose the router, copy all scripts and paste them into the MikroTik terminal. They already contain the router token for isolation sync and PPPoE session history.
3. Back in Routers, check the router is **online**. The status reflects the real router: when it cannot be reached it shows offline and isolation is reported as failed.

**RouterOS v6 through the PHP bridge.** Upload `lightbill-app/public/bridge.php` to PHP hosting that can reach the router's API (port 8728). The bridge requires a token:

1. Create one: `openssl rand -hex 24`.
2. Put it in `const BRIDGE_TOKEN = '...';` in `bridge.php`, or set `LIGHTBILL_BRIDGE_TOKEN` on the hosting. Without a token of at least 32 characters the bridge refuses every request (HTTP 503).
3. In Routers set **Bridge URL** to `https://your-host/bridge.php?token=TOKEN` and **port** to the router's API port (usually 8728).

A bridge without a token would let anyone try logins against any router the hosting can reach, including routers on private networks.

### 5.4 Payment gateway

**ISP settings**, payment gateway section (owner only). Choose one gateway, enter its credentials, then register the callback URL in the gateway's dashboard:

| Gateway | Callback URL | Also needed |
| :--- | :--- | :--- |
| Midtrans | `https://billing.your-isp.com/api/payment/webhook` | Server Key, Client Key |
| Xendit | `https://billing.your-isp.com/api/payment/webhook` | API Key **and Callback Verification Token** (without it callbacks are refused) |
| Tripay | `https://billing.your-isp.com/api/payment/tripay/webhook` | API Key, Private Key, merchant code |
| Duitku | sent automatically with each transaction | Merchant Code, API Key |
| SumoPod (QRIS only) | `https://billing.your-isp.com/api/payment/sumopod/webhook?tenant=isp-slug` (copy it from Settings) | API Key and webhook Signing Secret |

SumoPod: save the webhook URL in its dashboard (**Save & Test**) first, then copy the Signing Secret into Light.Bill; without it payments are not recorded. Sandbox and live keys and secrets differ. Whether the customer or the ISP bears the QRIS fee is set in the SumoPod dashboard. A notification that failed to arrive must be resent from there.

Test with a small bill in the gateway's sandbox before going live.

### 5.5 Notifications

- **Telegram:** enter the bot token and save. The webhook is registered automatically with a secret; messages without it are refused.
- **WhatsApp:** WhatsApp menu → choose Cloud (Fonnte) or Self-Hosted mode, then scan the QR code.
- **The menu bot is on from the start:** as soon as WhatsApp is connected, the number-menu bot answers customers. If you are not ready, turn **Auto-Reply Bot** off in the WhatsApp page settings before scanning the QR code.
- **Email:** enter SMTP or Resend in Settings.
- **WhatsApp AI agent (optional):** connect WhatsApp first. In the WhatsApp menu, card "WhatsApp AI agent": choose the provider (OpenAI or Google Gemini), enter the ISP's own API key (stored encrypted, never shown again; for another OpenAI-compatible service, fill in the API address too), the assistant's name and general ISP information (opening hours, office address, how to pay), then turn it on. The default limits are 20 AI messages per customer per hour and 1,000 per day. While it is off, the number-menu bot keeps answering. Test with your own number registered as a customer, and mention the AI provider in your privacy policy.
- **Outage notices:** nothing to set up. Network menu, Network outages: record the outage, press **Notify customers** and check the preview before sending. WhatsApp must be connected and no other blast running. After it is resolved, press **Announce recovery** (only if the first one was sent).

**Notifications on staff phones.** Each person opens the home page and presses *Turn on notifications*. This needs HTTPS; on iPhone the app must be added to the Home Screen. The server must be able to reach the browsers' push services (Google, Apple, Mozilla, Microsoft). Signing keys are made automatically.

**Staff notifications.** On the WhatsApp page, tab *Staff notifications*, choose the numbers or groups told when a chat is waiting or a ticket is opened. Telegram: add the ISP's bot to a group, send `/idchat`, copy the id. Put each technician's number in their staff record. Escalation runs with the `network-ping` cron, and WhatsApp notices are not sent while the gateway is disconnected, so give one important recipient Telegram.

### 5.6 OLT (optional)

Add the OLT in **OLT**. When the server cannot reach it directly, install the bridge agent in the OLT's network; follow `docs/olt_connectivity_guide.md` (Indonesian). The agent requires `AGENT_TOKEN` (32 characters or more) and `OLT_ALLOWED_HOSTS`, and by default listens on `127.0.0.1` only.

### 5.7 RADIUS (optional)

For central PPPoE authentication through FreeRADIUS (Ubuntu/Debian):

1. On the FreeRADIUS server run `sudo bash scripts/radius-setup.sh` from the repository. It asks for the API address (`https://billing.isp-anda.id/api/radius`) and the router subnet, then **prints two values once**: `RADIUS_API_SECRET` and the RADIUS secret for the routers.
2. On the Light.Bill server put that `RADIUS_API_SECRET` and `RADIUS_ALLOWED_IPS` (the FreeRADIUS server's IP) in `.env`, then `sudo -u lightbill pm2 restart lightbill`.
3. In **Router Manager** switch the router to the central RADIUS mode, and enter the RADIUS secret from the script and the **NAS IP Address** (the router's address as it sends it to FreeRADIUS).
4. In the MikroTik terminal (replace the address and secret):

```
/radius add service=ppp address=FREERADIUS-IP secret=SECRET-FROM-SCRIPT
/ppp aaa set use-radius=yes accounting=yes interim-update=5m
/interface pppoe-server server set [find] authentication=pap
```

**PAP is required.** Light.Bill checks passwords itself, so it needs the password as the router sends it. With CHAP or MS-CHAP (the MikroTik default) every login is refused. PAP does not encrypt the password between the modem and the router.

If `radius-setup.sh` of version 5.27.1 or older was run, run the current one again: the old one leaves FreeRADIUS unable to start. The secrets change, so repeat steps 2 to 4.

### 5.8 Receipt OCR (optional)

Without an API key the amount on a transfer receipt is read locally (slower, less accurate) and the image stays on your server. Add an OCR.space API key in Settings for better accuracy; receipt images are then sent to OCR.space.

### 5.9 OTP login for the customer portal (optional)

**ISP settings → Customer portal login with an OTP code.** When on, a customer entering a matching ID/PPPoE username and phone number receives a 6-digit code by WhatsApp (Telegram or email as fallback). The code lasts 5 minutes, allows 5 attempts and can be resent every 60 seconds (at most 5 per hour). Turn it on only after the WhatsApp gateway is connected (5.5).

### 5.10 Two-step verification (2FA) for staff

Each staff member can turn it on in **Account security**: scan the QR code with an authenticator app, enter the 6-digit code, then **save the 10 backup codes**, shown once.

Recommended: after the owner has turned it on, tick **Require two-step verification (2FA) for owner & admins** (only the owner can change it). Until they set it up, those accounts can open only Account security.

If a staff member loses both phone and codes, the owner can reset their 2FA with the 🔐 button in **Staff & attendance**. If the only owner is locked out, reset it in the database:

```bash
sqlite3 /var/lib/lightbill/lightbill.db "UPDATE Staff SET totpSecret=NULL, totpPendingSecret=NULL, totpEnabledAt=NULL, totpLastStep=NULL, totpRecoveryCodes=NULL, tokenVersion=tokenVersion+1 WHERE username='owner';"
```

Keep the server clock accurate (NTP on, `timedatectl status`): the codes depend on time.

### 5.11 Staff

**Staff & attendance** → create admin, cashier and technician accounts. A role can only grant roles below it; the last owner cannot be deactivated.

---

## 6. Upgrading from Light.Bill 4.x to 5.0

5.0 changes the database schema, how credentials are stored and several integrations. Upgrade outside busy hours.

### 6.1 Before

1. **Back up** the database, the old receipts folder (`public/uploads/receipts`), `whatsapp_session/` and `.env` (see 8.1).
2. Make sure you have Node.js 22 (2.1).
3. Create any missing secret (3.2). If you already have an `ENCRYPTION_KEY`, **keep the same value**.

### 6.2 Steps

```bash
cd /opt/lightbill/app/lightbill-app
```

```bash
sudo -u lightbill git pull
```

```bash
sudo -u lightbill npm ci
```

Complete `.env` as in 3.3 (new: `CRON_SECRET` of at least 24 characters, `TRUSTED_PROXY_HOPS`, `RECEIPT_STORAGE_DIR`, `APP_TIMEZONE`).

Switch to the app user:

```bash
sudo -u lightbill -s
```

A 4.x database was created with `prisma db push`, so it has no migration history. Its schema equals migration `0001_init`: mark that one as applied, then run the rest. **Do not run `prisma db push`** with the new code; it changes the database outside the migration history.

Check for duplicate PPPoE usernames first (see 8.2):

```bash
npx tsx --env-file=.env scripts/check-duplicates.ts
```

```bash
npx prisma migrate resolve --applied 0001_init
```

```bash
npx prisma migrate deploy
```

> **Already ran `db push`** (as an older version of this guide said), so `migrate deploy` fails because columns exist? Check the schema is identical with `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code`. If it reports `No difference detected`, mark every migration as applied: `for m in prisma/migrations/0*; do npx prisma migrate resolve --applied "$(basename "$m")"; done`. That skips the fixes to old data, so also run the `UPDATE` statements in the `migration.sql` of `0007`, `0013`, `0015` and `0020`.

Fill in the billing period keys. Run without `--apply` first and read the report of duplicate bills:

```bash
npx tsx --env-file=.env scripts/backfill-invoice-period-key.ts
```

```bash
npx tsx --env-file=.env scripts/backfill-invoice-period-key.ts --apply
```

Encrypt the old credentials (gateway, bot, SMTP, router, OLT, PPPoE passwords). Read the report first:

```bash
npx tsx --env-file=.env scripts/reencrypt.ts
```

```bash
npx tsx --env-file=.env scripts/reencrypt.ts --apply
```

Move old receipts out of the public folder:

```bash
npx tsx --env-file=.env scripts/migrate-receipts.ts --apply
```

When it succeeds, delete `public/uploads/receipts`.

```bash
npm run build
```

```bash
exit
```

```bash
sudo -u lightbill pm2 restart lightbill
```

### 6.3 After

| Component | What to do | If skipped |
| :--- | :--- | :--- |
| Crontab | Replace `?secret=` with the `Authorization: Bearer` header (3.8) | Cron is refused. Temporarily `ALLOW_CRON_QUERY_SECRET=true` |
| MikroTik routers | Paste the setup guide scripts again | Session history and isolation sync are refused |
| Xendit | Enter the Callback Verification Token | Xendit payments do not settle bills |
| Telegram | Open Settings and save once | Bot messages are refused |
| RADIUS | Section 5.7 | PPPoE authentication is refused in production. Temporarily `RADIUS_AUTH_ENFORCE=false` |
| OLT bridge agent | Set `AGENT_TOKEN` and `OLT_ALLOWED_HOSTS` | The agent does not start |
| AI/MCP integration | Set `AI_API_PERMISSIONS` if the agent must change data | The AI agent can only read |
| Scripts that log in by API | Send `"issueToken": true` when logging in | The response has no token |
| Staff and customers | Everyone logs in again; customers without a phone number cannot enter the portal | — |

The full list is in `lightbill-app/CHANGELOG.md`, section 5.0.0.

### 6.4 Going back

Restore the **database from backup 6.1** (4.x does not understand the new columns or encrypted credentials), check out the old version, `npm ci`, `npm run build` and restart.

---

## 7. Deploying to Vercel

Only when routers and OLTs are reachable from the internet (public IP or VPN) and you do not need local WhatsApp.

1. Prepare PostgreSQL (e.g. Neon, Supabase). No file needs changing: with a `DATABASE_URL` starting with `postgresql://`, Prisma uses the PostgreSQL schema and migrations. From your computer, with that `DATABASE_URL`, run `npx prisma migrate deploy`.
2. Import the repository into Vercel, root directory `lightbill-app`.
3. Set the environment variables as in 3.3, plus `RATE_LIMIT_STORE=db` and `TRUSTED_IP_HEADER=x-vercel-forwarded-for`.
4. Create the ISP and owner with `scripts/create-tenant.ts` from your computer.
5. Cron is configured in `vercel.json`. The free (Hobby) plan only accepts **once-a-day** schedules; a more frequent one makes the deployment fail. On the free plan, leave only `invoices` in `vercel.json` and call the other four jobs from an external cron service, using `POST` and the header `Authorization: Bearer <CRON_SECRET>`. The Pro plan can use `vercel.json` as it is.

Limits: Vercel's file system is not persistent, so receipt uploads and self-hosted WhatsApp do not work.

---

## 8. Maintenance

### 8.1 Daily backup

Create `/opt/lightbill/backup.sh`:

```bash
#!/bin/bash
set -euo pipefail
STAMP=$(date +%F)
DEST=/var/backups/lightbill
sqlite3 /var/lib/lightbill/lightbill.db ".backup '$DEST/db-$STAMP.sqlite'"
# The WhatsApp session folder exists only once local WhatsApp has been used.
FILES="/var/lib/lightbill/receipts /opt/lightbill/app/lightbill-app/.env"
[ -d /var/lib/lightbill/whatsapp_session ] && FILES="$FILES /var/lib/lightbill/whatsapp_session"
tar -czf "$DEST/files-$STAMP.tar.gz" $FILES
find "$DEST" -type f -mtime +14 -delete
```

```bash
sudo apt install -y sqlite3
```

```bash
sudo chmod 700 /opt/lightbill/backup.sh
```

Add to `sudo crontab -e`:

```cron
30 18 * * * /opt/lightbill/backup.sh
```

Copy `/var/backups/lightbill` somewhere else (another server or cloud storage). The backup contains `.env` and `ENCRYPTION_KEY`, so keep it protected. **ISP settings → Backup** in the dashboard complements this backup but does not replace it.

### 8.2 Updating

```bash
cd /opt/lightbill/app/lightbill-app && sudo -u lightbill git pull && sudo -u lightbill npm ci
```

```bash
sudo -u lightbill npx tsx --env-file=.env scripts/check-duplicates.ts
```

```bash
sudo -u lightbill npx prisma migrate deploy
```

```bash
sudo -u lightbill npm run build && sudo -u lightbill pm2 restart lightbill
```

Read `CHANGELOG.md` before updating; *Breaking Changes* lists extra steps.

`check-duplicates.ts` looks for a PPPoE username used by more than one customer of one ISP. Since migration `0004_unique_pppoe_and_commission` it must be unique, and that migration is refused while duplicates exist. If the script reports any, rename the extra customer (or delete outdated data) and run it again. If `migrate deploy` already failed for this reason, the database is unchanged; clean up, run `npx prisma migrate resolve --rolled-back 0004_unique_pppoe_and_commission`, then `migrate deploy` again.

### 8.3 Rotating the encryption key

When `ENCRYPTION_KEY` may have leaked:

1. In `.env`, move the old key to `ENCRYPTION_KEY_PREVIOUS` and put a new one in `ENCRYPTION_KEY`.
2. `sudo -u lightbill pm2 restart lightbill`
3. In the app folder, as `lightbill`: `npx tsx --env-file=.env scripts/reencrypt.ts --apply`
4. Check the report shows `gagal 0` (0 failed), remove `ENCRYPTION_KEY_PREVIOUS`, restart again.

Rotating `NEXTAUTH_SECRET` logs all staff out; nothing else is needed.

### 8.4 Watching security

**Activity log** records `security.*` events with IP address: successful and failed logins, staff changes, settings and gateway changes, backup export and restore, manual payment verification. Check it regularly, especially repeated `security.login.failure`.

### 8.5 Moving from SQLite to PostgreSQL

`scripts/migrate-sqlite-to-postgres.ts` copies every table into an empty PostgreSQL database in one transaction. Encrypted columns are copied as they are, so `ENCRYPTION_KEY` stays the same. The script refuses to run when the two databases are on different migration versions or the target holds data, and compares row counts before committing.

1. Back up (8.1) and make sure the app is up to date (8.2).
2. Create an empty PostgreSQL database and apply its migrations:
   ```bash
   cd /opt/lightbill/app/lightbill-app
   sudo -u lightbill env DATABASE_URL="postgresql://user:pass@host:5432/lightbill" npx prisma migrate deploy
   ```
3. Rehearse. Data is copied and verified, then rolled back; nothing is saved:
   ```bash
   sudo -u lightbill npx tsx scripts/migrate-sqlite-to-postgres.ts --from file:/var/lib/lightbill/lightbill.db --to "postgresql://user:pass@host:5432/lightbill"
   ```
4. Stop the app so SQLite does not change while copying:
   ```bash
   sudo -u lightbill pm2 stop lightbill
   ```
5. Copy for real: the command of step 3 with `--apply` added.
6. In `.env` set `DATABASE_URL` to the PostgreSQL URL, then:
   ```bash
   sudo -u lightbill npx prisma generate && sudo -u lightbill npm run build && sudo -u lightbill pm2 restart lightbill
   ```
7. Log in and check customers, bills and the payment gateway. Keep the old SQLite file. If something is wrong, point `DATABASE_URL` back to SQLite, `npx prisma generate`, build and restart.

The daily backup in 8.1 uses `sqlite3`; after moving, use `pg_dump` instead.

---

## 9. Troubleshooting

| Symptom | Usual cause | Fix |
| :--- | :--- | :--- |
| PM2 keeps restarting, log says `Konfigurasi environment tidak aman` | Secret empty, short or the example value | Fix `.env` (3.2–3.3) |
| `Prisma ... requires Node.js` during migrate | Node too old | Install Node 22 (2.1) |
| Login works but every save fails (401) | Nginx does not send `X-Forwarded-Host`, or the domain differs from the one opened | Complete 3.7 |
| Everyone gets "too many login attempts" | Client IP read as the proxy's IP | Adjust `TRUSTED_PROXY_HOPS` / `TRUSTED_IP_HEADER` |
| Payment succeeded at the gateway but the bill is unpaid | Wrong callback URL, or empty Xendit token | Check 5.4 and `pm2 logs lightbill` |
| Router or gateway credentials appear empty | `ENCRYPTION_KEY` changed | Restore the old key, or enter the credentials again |
| Cron answers 409 | The previous job is still running | Normal; the next one will run |
| Receipt upload fails | `RECEIPT_STORAGE_DIR` not writable, or `client_max_body_size` too small | `chown lightbill` the folder; check Nginx |
| Network map has no background | The browser cannot load tiles from `*.basemaps.cartocdn.com` | Allow that domain on the office network |
| Blank page, console says "Content Security Policy" | A third-party script you added is blocked | Set `CSP_REPORT_ONLY=true` for now, then add its domain in `src/lib/security-headers.ts` |
| Staff 2FA codes always rejected | Server or phone clock out of sync | Turn on NTP (`timedatectl set-ntp true`) and automatic time on the phone |
| Customer cannot log in, "the verification code cannot be sent" | Portal OTP is on but WhatsApp/Telegram/email is not connected | Connect WhatsApp, or turn OTP off in ISP settings |

For the threat model and security controls see `docs/THREAT_MODEL.md` (Indonesian).

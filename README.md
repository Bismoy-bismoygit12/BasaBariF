<div align="center">

<img src="docs/logo.png" alt="BashaBari logo" width="112" height="112" />

# Basha<span>Bari</span>

**Your home, managed better.**
Rent, invoices and payments for homeowners and tenants in Bangladesh.

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Expo](https://img.shields.io/badge/Expo%20%2B%20React%20Native-000020?logo=expo&logoColor=white)
![Express](https://img.shields.io/badge/Express-1C1917?logo=express&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-2D3748?logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Render](https://img.shields.io/badge/Deploy-Render%20%2B%20Neon-EA580C?logo=render&logoColor=white)

One codebase → **Android app · iOS app · web app**

</div>

<p align="center">
  <img src="docs/screenshots/homeowner-overview.png" alt="Homeowner overview" width="760" />
</p>

<p align="center">
  <img src="docs/screenshots/tenant-home-mobile.png" alt="Tenant home on a phone" width="240" />
  &nbsp;
  <img src="docs/screenshots/tenant-pay-mobile.png" alt="Paying rent on a phone" width="240" />
  &nbsp;
  <img src="docs/screenshots/homeowner-mobile.png" alt="Homeowner overview on a phone" width="240" />
</p>

---

## Contents

- [What it does](#what-it-does)
- [Design](#design)
- [Tech stack](#tech-stack)
- [Project layout](#project-layout)
- [Run it locally](#run-it-locally)
- [Deploy](#deploy)
- [The phone app](#the-phone-app)
- [Demo accounts](#demo-accounts)
- [Email gateway](#email-gateway)
- [Security](#security)
- [Still to connect](#still-to-connect)

---

## What it does

### For homeowners

- **Homes with a permanent HomeID.** Every flat keeps one ID (`BD-DHK-GUL-101`) across all its tenants, so history never gets mixed up. Bulk import from Excel.
- **Invite tenants** by phone OTP or by email link. The tenant sets their own password.
- **Monthly invoices** for rent and service charge, created automatically on the due day, with opening arrears carried in.
- **Record payments** in cash, bank or mobile money, and approve the payment proofs tenants upload. Every payment gets a receipt.
- **Promise-to-Pay plans.** Approve a tenant's request to pay in installments.
- **Maintenance requests, agreements and move-out**, plus **monthly reports** with collection charts.

### For tenants

- See what you owe, what you've paid and when the next rent is due.
- **Pay with bKash, Nagad, Rocket, card or bank**, or upload a proof of an offline payment.
- **bKash Auto-Pay** with a monthly limit you set, which you can switch off at any time.
- Ask for **more time** with an installment plan, raise **repair requests**, and download receipts.

### For administrators

- Users, a bilingual (English / বাংলা) **public CMS**, an **audit log** of every admin action, and the **email gateway** (Gmail, custom SMTP, Brevo SMTP or Brevo API).
- Admin sign-in is hidden from ordinary users: signing in with an admin email on the normal login page opens the admin panel.

### Built for Bangladesh

`BDT` money stored as integer paisa, `Asia/Dhaka` billing cycles, Bangladeshi phone numbers, and English and Bangla throughout.

---

## Design

A warm **sunset orange bento** look:

- deep orange gradient headers with a floating summary card
- rounded cards
- the Plus Jakarta Sans font
- colourful glossy icon tiles

Everything moves a little:

- **Icons:** they bounce when tapped; the bell rings, the wallet hops and the wrench spins.
- **Navigation:** the phone bottom bar has a sliding orange pill.
- **Invoices:** swipe one to mark it collected.
- **Feedback:** confetti on a successful payment, spring bottom sheets and skeleton loading.

All animation turns off when the device asks for reduced motion, or when **Reduce motion** is switched on in Settings.

<p align="center">
  <img src="docs/screenshots/home.png" alt="Public home page" width="49%" />
  <img src="docs/screenshots/login.png" alt="Sign in" width="49%" />
</p>

---

## Tech stack

| Layer | What |
| --- | --- |
| App (Android, iOS, web) | Expo Router, React Native, React Native Web, `lucide-react-native`, `react-native-svg` |
| API | Node.js 20, Express, Zod, Helmet |
| Database | PostgreSQL 14+ with Prisma |
| Background jobs | `apps/api/src/worker.ts`: reminders, Auto-Pay, notifications |
| Email | Nodemailer (Gmail / SMTP / Brevo SMTP) or the Brevo API |
| Tests | Vitest: unit, API and a live PostgreSQL acceptance suite |

---

## Project layout

```
apps/
  app/        Expo app. One codebase for Android, iOS and web
  api/        Express REST API (/api/v1) and the background worker
packages/
  shared/     Shared Zod schemas, BDT formatting, phone and Dhaka date helpers
prisma/       Schema, migrations, demo seed and benchmark seed
public/       Static images served at /assets
server.ts     One Node process: /api/v1 → API, /assets → images, everything else → built web app
docs/         Logo and screenshots used in this README
```

---

## Run it locally

You need **Node.js 20.19+** and **PostgreSQL 14+**.

**1. Create a database**

```sql
CREATE USER bashabari WITH PASSWORD 'choose-a-password' CREATEDB;
CREATE DATABASE bashabari OWNER bashabari;
```

A hosted database such as Railway, Neon or Supabase works too: put its connection string in `DATABASE_URL`.

**2. Configure, migrate and seed**

```bash
cp .env.example .env            # Windows: copy .env.example .env
npm install
npm run db:migrate
npm run db:seed                 # demo data, for local use only
```

`.env.example` explains every setting. Locally, keep `BASHABARI_DEV_MODE=true` so invite codes and reset links show on screen.

**3. Start the API, the worker and the app**

```bash
npm run dev          # API on http://localhost:4000
npm run worker       # background jobs (second terminal)
npm run app:web      # web app on http://localhost:8081
npm run app          # Expo menu: w = web, a = Android, i = iOS, or scan the QR code with Expo Go
```

**4. Checks**

```bash
npm test               # all tests (the PostgreSQL suite runs when DATABASE_URL is reachable)
npm run lint           # API TypeScript check
npm run app:typecheck  # app TypeScript check
```

---

## Deploy

The live setup is **Neon** (PostgreSQL) plus one **Render** web service that serves the API, the website and the background jobs together. Both have free plans. One domain for the API and the website keeps sign-in cookies simple.

### 1. Database on Neon

Create a project at [neon.tech](https://neon.tech) in the **Singapore** region, and copy its connection string (`postgresql://…`).

### 2. Web service on Render

In [Render](https://render.com) choose **New → Blueprint** and pick this repo. [`render.yaml`](render.yaml) sets everything up:

| Setting | Value |
| --- | --- |
| Build | `npm ci --include=dev && npm run app:build:web` |
| Start | `npx prisma migrate deploy && npm start` |
| Health check | `/api/v1/health` |

When Render asks, fill in:

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | the Neon connection string |
| `APP_URL` | the service URL, e.g. `https://bashabari.onrender.com` |
| `ADMIN_BOOTSTRAP_PASSCODE` | a one-time passcode for creating the first admin |

`render.yaml` also does the following:

- generates `SESSION_SECRET` and `WEBHOOK_SIGNING_SECRET`
- keeps payments and SMS in simulator mode
- sets `RUN_WORKER_IN_PROCESS=true`, so reminders, Auto-Pay and monthly invoices run inside the web service

### 3. First admin

Open `/admin-login` and sign in with the passcode, then delete `ADMIN_BOOTSTRAP_PASSCODE` from Render. Do **not** run `npm run db:seed` on a production database; it creates demo accounts.

### Notes

- **Redeploys:** every push to `main` redeploys automatically.
- **Sleep:** Render's free plan sleeps after 15 idle minutes, so the first visit after that takes about a minute.
- **Paid hosts:** on Railway or a paid Render plan, run `npm run worker` as a separate service instead of setting `RUN_WORKER_IN_PROCESS`.

> Never commit `.env`. Secrets live in the host's environment variables. Email provider secrets are entered in **Admin → Email** and stored encrypted in the database.

---

## The phone app

The Android and iOS apps are the same code as the website, built with **EAS Build** and published on Google Play and the App Store. Nothing to host: the app talks to the same API on Render.

```bash
cd apps/app
# point the app at your server
echo "EXPO_PUBLIC_API_BASE_URL=https://bashabari.onrender.com" > .env
npx eas build --platform android    # .aab for Google Play (or --profile preview for an .apk)
npx eas build --platform ios        # needs an Apple Developer account
```

**When does an update reach the app?**

- **Data and server logic** (API, database, emails, prices, CMS text) reach both the app and the website the moment the server redeploys.
- **Screens and design** reach the website on redeploy. Phones get them either from a new store build, or instantly through `npx eas update`, which ships JavaScript-only changes over the air.

---

## Demo accounts

`npm run db:seed` creates the following. Their passwords are in [`prisma/seed.ts`](prisma/seed.ts).

| Role | Sign in with |
| --- | --- |
| Homeowner | `tariq@bashabari.bd` |
| Tenant: part-paid invoice and an approved installment plan | `arafat@example.bd` |
| Tenant: paid, with bKash Auto-Pay on | `samira@example.bd` |
| Tenant: overdue | `rafiq@example.bd` |
| Pending invite | `/invite/demo-invite-dhn301` |

---

## Email gateway

Set it up at **Admin → Email**. Choose from:

- **Gmail**: address plus a Google app password
- **Custom SMTP**
- **Brevo SMTP**
- **Brevo API**

Each provider's secret is stored **AES-256-GCM encrypted**. The key comes from `SESSION_SECRET`, or from `EMAIL_SETTINGS_KEY` if that is set. Secrets are never sent back by the API.

**Send test email** checks the settings. While the gateway is on, new homeowners confirm their email with a 6-digit code.

---

## Security

- **Passwords** are hashed. Sessions use an HttpOnly cookie on the web and a token kept in the device's secure storage on phones.
- **Rate limits** apply to sign-in, OTP and reset endpoints.
- **Payment callbacks** must carry `X-Bashabari-Signature`, an HMAC-SHA256 made with `WEBHOOK_SIGNING_SECRET`. Without the secret, callbacks are refused.
- **The payment simulator** is off in production unless `ALLOW_PAYMENT_SIMULATOR=true`.
- **Invites** never change an existing account's password, and OTP guesses are capped.
- **Every admin action** is written to the audit log.

---

## Still to connect

- **Live payments:** verified bKash, Nagad and SSLCommerz merchant credentials (`BKASH_*`, `NAGAD_*`, `SSLCZ_*`). Until then, payments use the simulator.
- **Live SMS and WhatsApp:** provider credentials (`SMS_PROVIDER_*`, `WHATSAPP_*`).
- **Policy defaults** such as late fees (off by default) live in `apps/api/src/lib/policy.ts`.

<div align="center">

Made for homeowners and tenants in Bangladesh · BDT · Asia/Dhaka

</div>

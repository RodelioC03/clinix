# Clinix EMR

Clinix EMR is a solo-clinic electronic medical record app for fast doctor workflows: patient search, essential charting, one-page SOAP consults, prescriptions, labs/imaging, medical certificates, referrals, follow-ups, and a simple patient portal.

The app follows the supplied solo-clinic workflow and intentionally does not include timeline analytics, complex billing, insurance, inventory, telemedicine, or AI diagnosis in this version.

## Stack

- Next.js
- React
- TypeScript
- PostgreSQL
- Prisma
- bcrypt password hashing
- HTTP-only database-backed sessions

## Current Security Shape

The app includes a PostgreSQL/Prisma backend for:

- Patient self-registration with `PATIENT` role
- Admin-only doctor/admin account creation
- Doctor/admin-only patient and consult writes
- Patient-scoped records
- Secure password hashing
- HTTP-only session cookies
- Server-side role checks on protected API routes
- Audit log records for sensitive actions

This is still a development build. Before real patient use, complete a full security/compliance review, production secrets management, HTTPS hosting, backups, audit-log review tools, and privacy/legal requirements for your location.

## Requirements

- Node.js 22+
- PostgreSQL
- npm

For deployment, use a Node-compatible host with PostgreSQL support, such as Railway, Render, Fly.io, a VPS, or Vercel plus a managed PostgreSQL provider. This Prisma/PostgreSQL version is not meant for static GitHub Pages or Cloudflare Worker-only hosting.

## Cloud Deployment

The app is prepared for cloud deployment with:

- `npm run build` generating Prisma Client and building Next.js
- `npm start` listening on the host-provided `PORT`
- `npm run deploy:migrate` applying Prisma migrations
- `railway.json` for Railway
- `render.yaml` for Render Blueprint deployments
- `vercel.json` for Vercel builds

### Railway

1. Create a Railway project from the GitHub repo.
2. Add a Railway PostgreSQL service.
3. In the Clinix web service, set:

```text
DATABASE_URL=<Railway PostgreSQL connection string>
```

4. Railway will use:

```bash
npm ci && npm run build
npm run deploy:migrate
npm start
```

5. Do not run `npm run prisma:seed` in production unless you intentionally want demo accounts.

### Render

Render can use `render.yaml` to create both the web service and PostgreSQL database.

1. Create a new Render Blueprint from this repository.
2. Render will create:
   - `clinix` web service
   - `clinix-postgres` PostgreSQL database
3. The blueprint wires `DATABASE_URL` from the database into the web service.
4. Render runs migrations with:

```bash
npm run deploy:migrate
```

### Vercel

Vercel works best with a managed PostgreSQL provider such as Neon, Supabase, or Vercel Postgres.

1. Import the GitHub repo into Vercel.
2. Create/connect a PostgreSQL database.
3. Add `DATABASE_URL` in Vercel Project Settings.
4. Set the build command to:

```bash
npm run build
```

5. Run migrations from your machine or a one-off deployment job:

```bash
npm run deploy:migrate
```

## Setup

1. Install dependencies:

```bash
npm.cmd install
```

2. Create a PostgreSQL database, then copy the environment template:

```bash
copy .env.example .env
```

3. Edit `.env` and set your database URL:

```text
DATABASE_URL="postgresql://USER:PASSWORD@localhost:5432/clinix_emr?schema=public"
```

4. Generate Prisma Client:

```bash
npm.cmd run prisma:generate
```

5. Run the migration:

```bash
npm.cmd run prisma:migrate -- --name init
```

6. Create the first admin account:

```powershell
$env:ADMIN_EMAIL="admin@yourclinic.com"
$env:ADMIN_PASSWORD="ChangeThisPassword123!"
$env:ADMIN_NAME="Clinic Admin"
npm.cmd run account:create-admin
```

7. Seed demo users and sample clinic data only if you want local sample data:

```bash
npm.cmd run prisma:seed
```

## Run Locally

```bash
npm.cmd run dev
```

Open:

```text
http://127.0.0.1:3001/
```

## Account Creation

Patient accounts can self-register from the login screen. Doctor and admin accounts are created by an admin from the in-app Staff page.

The Staff page also supports the Receptionist role. Receptionists can register patients,
edit demographics, and manage bookings without receiving clinical chart data. Doctors
can open the full Patient Record, sign an encounter, and work with their own schedule.

## Patient Record and Scheduler

After upgrading an existing database, run `npm.cmd run deploy:migrate` before starting
the new app. The chart includes demographics, allergies, medications, problems,
encounters, manually recorded results, and appointment history. Signed encounters
are read-only. The scheduler has Day, Week, and List views; booking changes are
validated against provider, patient, and room conflicts. Reminder delivery is manual.

To smoke-test a local migration and verify access controls, start the app on port
3001, then run `npm.cmd run test:clinic` in a second terminal. The test creates and
removes synthetic records and refuses a non-loopback database configuration. It does
not run against a hosted clinic database.

For a new database, create the first admin with:

```powershell
$env:ADMIN_EMAIL="admin@yourclinic.com"
$env:ADMIN_PASSWORD="ChangeThisPassword123!"
$env:ADMIN_NAME="Clinic Admin"
npm.cmd run account:create-admin
```

Then sign in with that admin account, open `Staff`, and create doctor logins.

Staff accounts can be deactivated from `Staff`. Deactivation removes sign-in access and clears active sessions, but keeps the account record for audit history. The app prevents admins from deactivating their own account or the last active admin.

## Demo Accounts

Demo accounts only exist after running `npm.cmd run prisma:seed`.

Doctor:

```text
doctor@clinix.local
demo123
```

Patient:

```text
juan.patient@clinix.local
demo123
```

## Validate

```bash
npm.cmd run lint
npm.cmd run build
```

## Printing

On a signed encounter, choose **Documents** to open a standalone prescription,
diagnosis summary, medical certificate, referral letter, or lab/imaging request.
Each opens in its own tab for **Print / Save PDF**. The templates only use
recorded encounter fields; the certificate does not automatically include the
diagnosis. Prescriptions require a medication name, dose, directions and
quantity. Review each output before signing or releasing it to the patient.

The consultation page has a print-only paper view. When you print from the consult screen, the app hides navigation, buttons, side panels, and web UI controls so only the clinical paper is printed.

## Notes

This repository is intended as the working Clinix EMR codebase. The previous `MyClinic EMR` prototype is separate and should not be mixed with this project.

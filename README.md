# Maintenance Platform

Phases 1–7 of a multi-tenant maintenance workflow platform. The workspace uses pnpm, NestJS, Prisma/PostgreSQL, Redis, Expo and Vite.

## Run locally

1. Install Node.js 20 or newer and enable pnpm with `corepack enable`.
2. Copy `.env.example` to `.env`; set two distinct random JWT secrets of at least 32 characters.
3. Start dependencies with `docker compose up -d`.
4. Install and prepare the database:

   ```sh
   corepack pnpm install
   corepack pnpm db:generate
   corepack pnpm db:migrate
   corepack pnpm db:seed
   ```

5. Run API and web with `corepack pnpm dev`.

The API listens on `http://localhost:3000/api`; the web app runs on `http://localhost:5173`. If `SMTP_URL` is blank, development verification and invitation links are written to the API console.

The seed creates two organizations with two sites each. Demo accounts use `owner@example.test`, `admin@example.test`, `manager@example.test`, `supervisor@example.test`, `technician@example.test`, and `viewer@example.test`; all use `ChangeThisPassword123!`.

## Built phases

**Phase 1:** workspace skeleton, database schema and RLS migration, tenant-aware Prisma service, organization registration, email verification, login and organization selection, rotating refresh tokens, password reset, invitations, site CRUD, role/site guards, owner-count database protection and seed data.

**Phase 2:** asset categories and CRUD, QR identifiers, CSV and unitwise Excel import with sheet/row error reports, inherited organization/site workflow settings, a free-plan limit guard, and web management pages for sites, users, invitations, assets and workflow settings.

The owner or factory head can import a unitwise machine workbook from **Assets → Import Excel**. Tabs must be named `u-1`, `u-2`, etc. Each tab uses the supplied layout: machine name in column B, Code No in D, capacity/size in E, installation year in F, make in G, and operation details in I. The unit number must match one accessible factory by name (such as `Factory No 1`) or numeric site code (`001`). Repeated machine codes are reported and skipped; no existing asset is overwritten. The older `site_code,name,category_code,description` CSV format is still accepted.

**Phase 3:** server-validated ticket transitions, per-site ticket numbers, technician acceptance, diagnosis and ETA, resolution and supervisor close, comments, ticket timelines, image validation and S3-compatible storage.

**Phase 4:** Redis/BullMQ acceptance and ETA timers with restart recovery, authenticated site/org-scoped Socket.IO rooms, in-app notifications, Expo push registration/delivery/receipt cleanup, shared alert acknowledgement/claim, per-site push preferences and quiet hours, cross-site technician fallback, and critical email fallback through SMTP.

**Phase 5:** typed REST/socket dashboard clients and hooks, owner dashboard summaries and site breakdown, broken/maintenance machine views with ticket detail and timelines, live alerts with claim/acknowledge, filtered ticket history, and a read-only organization owner list.

**Phase 6:** Expo mobile authentication with secure rotating sessions and organization selection, role-based screens, site switching, supervisor and technician ticket workflows, shared dashboard and alerts, push registration/deep links, Android notification channels, owner biometric lock, foreground resync, and secure local caches for dashboard/site/asset data.

Set `SUPER_ADMIN_EMAILS` in `.env` to a comma-separated allowlist of platform support email addresses before using the System Admin tab. The super-admin bootstrap action is available only when an organization has exactly one active owner and no pending owner invitation. Set `FREE_PLAN_LIMITS_ENABLED=true` to enable Free plan defaults of 3 sites, 2 owners, 10 users, and 100 assets; the default is disabled. Owner approval votes require the current password, cannot be cast by the requester, and requests expire after 48 hours.

**Phase 7:** owner approval requests for organization deactivation, owner invitations/removal/demotion, plan changes, and billing-contact changes; web and mobile approval inboxes; billing view; optional Free plan limits; and super-admin organization usage/bootstrap tools.

Set `EXPO_PUBLIC_API_URL` to the API base URL before starting Expo. Run the app with `corepack pnpm --filter @maintenance/mobile start`; push, camera, notifications, and biometrics require an EAS development build on a physical device. Replace the placeholder EAS project ID in `apps/mobile/app.json` after initializing the project's EAS configuration.


## Tests

The shared WhatsApp invitation and phone sign-in flow is documented in [WHATSAPP_PLATFORM_SETUP.md](WHATSAPP_PLATFORM_SETUP.md). Its screen layouts and states are in [WHATSAPP_INVITE_AND_PHONE_LOGIN_DESIGN_BRIEF.md](WHATSAPP_INVITE_AND_PHONE_LOGIN_DESIGN_BRIEF.md), with a static visual review at [previews/whatsapp-invite-design-board.html](previews/whatsapp-invite-design-board.html). WhatsApp sender credentials and approved templates are required for real delivery; local source and screens alone do not send messages.

Run `corepack pnpm --filter @maintenance/api test` for unit tests covering site access, ticket transitions, timer recovery, acknowledgement races, socket room isolation, quiet hours, image validation, CSV import, and settings resolution. Set `TEST_DATABASE_URL` to a migrated, disposable PostgreSQL database to enable tenant/site security, owner concurrency, invitation/refresh token, and ticket-flow integration tests. Ticket photos require S3 configuration. Production email and push delivery require `SMTP_URL`/`MAIL_FROM` and Expo credentials/tokens respectively; Redis must be available for the API to start its workers.

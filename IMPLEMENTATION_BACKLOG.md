# Implementation Backlog

Updated: 2026-12-17

This file tracks work intentionally deferred, incomplete verification, and phases that have not started. Update it at the end of each phase: move completed items to **Done**, add newly discovered gaps, and keep the next phase marked **Not started** until requested.

## Deferred from completed phases

### Phase 1 — foundation

- [x] Set up PostgreSQL 16 and Redis 7 with Docker Compose. Both containers are healthy; local app connections use a non-superuser role so forced RLS is exercised.
- [x] Apply the Phase 1 migration and run the database integration suite against the separate `maintenance_test` database. RLS isolation, concurrent last-owner changes, invitation expiry, and refresh-token rotation pass.
- [ ] Configure `SMTP_URL` and `MAIL_FROM` in each deployed environment; local development uses the API console when SMTP is unset.
- [ ] Move organization rate-limit counters from process memory to Redis before running multiple API replicas.
- [x] Implement owner removal/demotion through the approval workflow in Phase 7. The database trigger and internal transactional guard protect the owner count; no direct public owner-change endpoint is exposed.

### Phase 2 — assets and settings

- [x] Apply the Phase 2 migration and pass the database-backed test for site-scoped asset listing.
- [ ] Add edit and delete controls to the Sites and Assets management screens. Their APIs support CRUD; the current screens focus on listing, creating, and importing.
- [ ] Show CSV import results in a dedicated downloadable report when an import contains row errors. Current UI displays the errors inline.

### Phase 3 — ticket flow

- [x] Apply the Phase 3 migration and pass the database-backed ticket tests (ticket numbering, acceptance race, duplicate open ticket, and cross-site access).
- [x] Configure local S3-compatible storage and the ticket-photo bucket. Production S3 credentials/storage remain a deployment task.

### Phase 4 — timers and notifications

- [x] Apply the Phase 4 migration and pass PostgreSQL-backed notification/RLS and concurrent-acknowledgement tests.
- [x] Run Redis with the API. The local Redis container is healthy and the API starts successfully.
- [ ] Add the Socket.IO Redis adapter before running multiple API replicas; rooms and emits currently live in one API process.
- [ ] Configure production SMTP and Expo credentials for critical email fallback and push delivery.

## Phase status and remaining work

### Phase 5 — owner dashboard (web)

- [x] Build typed REST/socket clients and dashboard hooks for summaries, machine details, alerts, and server-corrected countdowns.
- [x] Build the owner dashboard with site switcher, status cards, active-ticket drill-downs/timeline, ticket list filters, alerts, and owner list.
- [x] Add responsive light styling and server-offset countdown tests.
- [x] Add approval-backed actions to invite/step down owners and set billing contact. The owner list itself remains read-only in Phase 5.
- [x] Add server API support for billing-contact display and approved changes.
- [ ] Add dashboard component/hook tests beyond the countdown helper unit tests.
- [ ] Show full closed-ticket event/comment timeline; ticket history lists/filter tickets, while timeline drill-down is available for active machine tickets.
- [ ] Verify dashboard endpoints against PostgreSQL; the database is ready, but dashboard-specific endpoint smoke checks remain.

### Phase 6 — mobile app

- [x] Replace the Expo shell with secure auth, organization/site switching, and role-based navigation.
- [x] Add supervisor ticket creation and close flows, technician acceptance/diagnosis/resolution flows, and monitoring views for other roles.
- [x] Add SecureStore token handling, push registration/deep links, owner biometric lock, offline site/asset/dashboard caches, foreground resync, and shared role/countdown/routing tests.
- [ ] Run on physical iOS/Android devices to verify camera, push permissions/delivery, Face ID/biometrics, notification channels, and background/resume behavior.
- [ ] Configure Android push delivery before adding locked-screen ticket alerts; this needs an Expo project and Firebase credentials. The foreground technician popup and default alert sound are included in the 0.1.1 APK, but still need device verification.
- [ ] Complete physical Android verification of the 0.1.1 APK. The user reported the app works, but the foreground technician popup is silent; retest the bundled sound after the next APK build.
- [ ] Rebuild the Android APK after the remaining requested changes. Foreground technician alerts now loop the user-supplied buzzer with repeating vibration in source (version 0.1.2) until the ticket is accepted; the published 0.1.1 APK still uses Android's notification channel for sound.
- [x] Replace the generated technician buzzer with the user-supplied WhatsApp audio clip. Physical device sound and vibration testing remains pending.
- [ ] Replace the placeholder EAS project ID and provide device EAS credentials before building a distributable development client.
- [ ] Re-run the full mobile ticket flow against the local PostgreSQL, Redis, and S3-compatible storage stack; verify from a device using a LAN-reachable API URL.
- [ ] Add native component tests for ticket screens and accessibility checks; current tests cover shared role navigation, countdown correction, and notification routing.
- [x] Add owner-editable technician phone numbers in web Users and a supervisor call action in the mobile repair screen. Owners must enter a number for each technician before calling is available.
- [x] Add the mobile Pending Approvals inbox with password-confirmed voting.

### Phase 7 — approvals, billing, and admin

- [x] Implement approval requests/votes and execution for organization deactivation, owner changes, plan changes, and billing-contact changes. Enforce password reauthentication, no self-approval, owner thresholds, 48-hour expiry, and requester revocation.
- [x] Add web/mobile approval inboxes, billing-contact flow, free-plan limit enforcement behind `FREE_PLAN_LIMITS_ENABLED`, and super-admin organization/usage screens. Free-plan defaults are 3 sites, 2 owners, 10 users, and 100 assets.
- [x] Add approval concurrency, threshold, expiry, revocation, last-owner, and sole-owner bootstrap tests.
- [x] Add super-admin owner bootstrap for organizations with one active owner and no pending owner invitations; access is controlled by the `SUPER_ADMIN_EMAILS` allowlist.

### Phase 8 — hardening and release

**Status: Not started.**

- [ ] Add cross-tenant/site security coverage, rate-limit and audit reviews, data export/deletion, optional TOTP, structured observability, health checks, queue fairness, and load tests.
- [ ] Add Dockerfiles, CI, deployment documentation, backup/PITR guidance, app-store checklist, architecture diagram, and final risk/gap report.

## Current verification status

- [x] Add OWNER sign-in to the mobile app and build the owner dashboard, machine status drilldowns, alerts, tickets, ticket detail, sites, assets, users, owners, approvals, workflow settings, branding, billing, and More screens from the supplied mobile designs. Connect supported actions to the existing API.
- [ ] Verify every owner mobile screen on a physical Android device with a real owner account, including logo/photo rendering, factory filters, invitations, approvals, and ticket instructions. The new source passes mobile TypeScript checking, but it has not been rebuilt into an APK or tested on a phone yet.
- [ ] Replace the owner mobile web handoffs for CSV import, factory workflow overrides, and platform administration with native flows if those operations are needed on a phone. Billing plan changes remain web based by design.
- [x] Add shared mobile motion presets for owner tab fades and drilldowns, supervisor raise-ticket sheet and detail, technician diagnosis and repair stages, and auth entry. Add reduced-motion handling, Android Back handling, press feedback, first-six-row staggering, loading skeletons, and a hidden development transition lab.
- [ ] Verify the new motion on a mid-range physical Android phone in a development build: 50-row scrolling, notification/deep-link launch, Android back gesture, reduced-motion setting, and the technician alert-close-to-diagnosis sequence. The app has state-driven views inside one Expo route, so the transitions use animated screen containers; native stack parallax and drag-to-dismiss are not yet implemented.
- [ ] If custom native-style parallax, swipe-down sheet dismissal, and sliding filter indicators remain required after device review, convert the state-driven mobile views to real stack routes. The current mobile package has no ESLint or test script; TypeScript and `git diff --check` are the available local checks for this motion change.

- [x] Add owner-managed organization name and logo branding, available to web and mobile members; branding refreshes in active clients.
- [x] Add a mobile ticket-created confirmation, screen transitions, and a dedicated audible Android channel for new-ticket push alerts to technicians.
- [x] Keep accepted and repair tickets visible in the technician Active tickets screen; add foreground ticket alerts and visible notification registration status in More.
- [x] Rebuild the technician mobile flow around the supplied Incoming ticket, My tickets, Diagnosis and ETA, and Repair in progress designs. Wire acceptance, diagnosis, ETA revision, resolution, countdowns, and Done status to the API.
- [x] Move technician notification settings into the dark technician workspace and remove the legacy Incoming technician screen and route. Catch Expo Go's Android notification-channel error and show a readable alert status.
- [x] Replace the supervisor mobile screens with the supplied My tickets, Raise ticket, Repair status, and Verify and close designs. Keep camera, QR scanning, priority, ticket creation, countdown, ETA, note, close, and reopen actions connected.
- [x] Keep supervisor photos as resized JPEGs and attach them to ticket creation in multipart FormData.
- [x] Use Expo File as the native multipart photo part. Expo SDK 58 rejects both array-backed Blobs and React Native URI objects in its FormData converter; the web upload path is unchanged.
- [x] Add supervisor reopen action that restarts technician acceptance, marks the machine broken again, and sends new notifications. Apply the user-phone migration to the local app database.
- [x] Serve ticket photos through an authenticated API route so physical phones can display supervisor photos when local object storage uses `localhost`.
- [x] Apply the supplied dark owner web designs to Dashboard, Broken down, Under maintenance, Alerts, Tickets, Assets, and Users. Add live status cards and timers, factory filters, alert actions, ticket export, and machine detail instructions. Keep owner branding and the existing management forms available.
- [x] Restyle the mobile supervisor and technician sign-in screen with the supplied dark industrial SVG background, reduced-motion support, keyboard-safe form, and unchanged authentication flow. Expo SDK 58 compatible SVG, Reanimated, and Worklets packages are installed; mobile typecheck and Android JS export pass.
- [x] Separate broken and under-maintenance machine counts in owner dashboard API responses; allow owners to save supervisor phone numbers for the machine contact action.
- [x] Apply the organization-branding migration to the local app database using the migration account.

- Local PostgreSQL 16 and Redis 7 containers are healthy. S3-compatible storage is running locally and the ticket-photo bucket was created. The Phase 7 migration is applied to the app database and separate `maintenance_test` database; the demo seed is loaded into the app database.
- API and web production builds pass; mobile typecheck passes. The PostgreSQL integration suite previously passed all 45 tests against `maintenance_test` using the non-superuser app role; dashboard-core tests passed (5 tests).
- Fixed API `.env` discovery for workspace runs and removed the invalid asset `createdAt` selection. Added the missing `ioredis` runtime dependency; API startup, demo login/organization selection, and signup organization creation now pass local smoke checks. Signup test records were removed afterward.
- Dashboard-specific endpoint smoke checks and physical-device verification remain pending. Production S3, SMTP/push credentials, and multi-replica Redis adapters remain deployment tasks.
- Verify new-logo uploads and technician alert sound on physical devices; Android notification sound can be muted by OS or user notification settings.
- Verify technician alert sound and notification delivery on a physical device. Foreground alerts now use local notifications; background push still needs a device development build and working Expo credentials.
- Check the new technician screens on a physical phone for layout, photo rendering, and the complete acceptance-to-resolution flow.
- Check the new supervisor screens on a physical phone, including camera/QR/photo upload, ETA refresh, verification, reopening, and calling after an owner adds a technician phone number.
- Retry supervisor ticket creation with a photo on the physical Expo Go device; TypeScript passes, but the Android export attempt hit a local Node out-of-memory error and does not verify the upload request.
- Check the new owner web layout in a browser at desktop and mobile widths using an organization with live tickets. Verify authenticated ticket photos, alert acknowledgement, CSV export, and the call/instruction actions. Last-active timestamps are not currently recorded by the API, so the Users table shows a dash.
- Check the animated mobile sign-in screen on a physical Android phone and an iPhone, including keyboard overlap, reduced-motion setting, and successful supervisor and technician sign-ins.

- [x] Apply migration 20261216000000_ticket_targets to local PostgreSQL and verify targeted technician delivery and acceptance with database integration tests (14 passed).
- [ ] Apply the migration on hosted PostgreSQL and verify Excel import and owner downtime reporting with real factory data.
- [ ] Rebuild the Android APK and deploy API/web after the new ticket-routing and import changes are verified. The previously built APK does not include them.

## Factory head rollout

- [x] Use the existing `SITE_MANAGER` role as a factory head, require one assigned factory, permit dashboard/alerts/tickets, staff invitations, and asset management within that factory, and block owner/category/workflow administration.
- [x] Allow factory heads to sign in to the web and mobile dashboards with factory-scoped navigation. PostgreSQL integration tests and API, web, and mobile TypeScript checks pass locally.
- [ ] Configure the WhatsApp Cloud API sender and approved templates to activate phone invitations and OTP. Email invitations still require a working SMTP sender.
- [ ] Test owner invitation of a factory head and that head's staff invitation, asset import, alerts, and ticket access using separate factory accounts on the deployed release.

## Shared WhatsApp invitation and phone sign-in

- [x] Add a shared Meta Cloud API sender adapter, phone invitation and OTP endpoints, hashed single-use five-minute codes, factory-scoped WhatsApp invitations, mobile phone sign-in, responsive setup/download pages, and dashboard invite screens in the current dark theme. The local PostgreSQL migration and 14 foundation integration tests pass; API, web, and mobile TypeScript checks pass.
- [ ] Connect the company's WhatsApp Business Platform number, create and approve the utility invitation and authentication copy-code templates, and set private VPS variables listed in `WHATSAPP_PLATFORM_SETUP.md`. No number or token is needed in source code.
- [x] Build and publish signed Android v0.1.3 (version code 4) as `maintenance-latest.apk`; the `/download` page and versioned APK URL return 200.
- [x] Back up hosted PostgreSQL, apply the five release migrations, and deploy the API/web on 2026-12-17. Public pages return 200 and protected API endpoints return 401 without a session.
- [ ] Test real WhatsApp delivery, OTP sign-in, invitation resend, and role/factory isolation with two phones after provider setup.

## Technician ticket transfer

- [x] Add same-factory technician transfer with a required reason, a new acceptance deadline, recipient alert, and transfer timeline. The original `brokenSince` stays unchanged so owner counters and downtime reports continue from the first breakdown. API, web, and mobile TypeScript checks pass.
- [x] Freeze displayed downtime at `resolvedAt` when the technician marks the repair complete. Supervisor closure remains a separate verification timestamp, and reopening the same unresolved ticket retains its original breakdown start. The API report already averages `resolvedAt - brokenSince`; owner web and mobile ticket displays now use the same endpoints.
- [x] Run the PostgreSQL integration suite against the local test database after Docker started; all 16 foundation tests pass, including transfer and resolution-based downtime.
- [ ] Verify transfer, buzzer, missed-acceptance owner alert, and continuous downtime on two physical phones.
- [x] Deploy the API/web changes and rebuild the Android APK (v0.1.3).

## Unitwise machine workbook import

- [x] Accept the supplied four-tab `u-1` to `u-4` Excel layout, read all 64 machine rows, match each unit to exactly one accessible factory, retain Code No, capacity/size, installation year, make, and operation details, and report sheet/row errors. Local migration and importer tests pass.
- [x] Apply the asset metadata migration on hosted PostgreSQL and deploy the API/web changes. Android v0.1.3 is published; device installation remains to be confirmed.

## Release verification remaining

- [ ] Fix mobile TypeScript errors in existing Reanimated animation components. Android v0.1.3 bundled and built successfully, but @maintenance/mobile typecheck currently fails in those components.
- [ ] Replace the production placeholder SMTP host; email verification, email invitations, and critical email fallback are failing until a real sender is configured.
- [ ] Install v0.1.3 on a physical phone and verify sign-in, ticket transfer, QR scan, sound, and the owner report against the deployed API.

## Android background ticket alerts

- [x] Prepare direct FCM token registration, Firebase Admin delivery, a high-importance ticket notification channel with the supplied buzzer sound, and private credential mounts. See `FIREBASE_PUSH_SETUP.md`.
- [x] Add the Firebase Android app config and service-account files privately, mount the key on the VPS, authenticate the service account, and deploy the FCM-enabled API. The API starts and protected endpoints respond normally.
- [ ] Build and install a new signed APK when the remaining mobile changes are ready. The public download remains v0.1.3 at the user's request; the partial v0.1.4 build was stopped before publishing.
- [x] Configure the technician offer channel for lock-screen visibility, buzzer sound, and vibration; keep normal owner alerts on their own channel; route notification taps to the technician's Incoming ticket. No full-screen intent is requested.
- [ ] Test notifications, sound, vibration, and tap-to-open on physical Android phones with the app foregrounded, minimized, locked, and process closed after the next APK is built.
- [x] Add a native Android short foreground service for high-priority technician offer pushes. It loops the supplied buzzer and vibration until the ticket is accepted or its 60-second offer expires; an ordinary notification is the fallback if Android blocks the service. Android Kotlin compilation passed; physical-device behavior still needs verification.
- [ ] Build a signed APK and test the native service on two physical phones with the technician app open, minimized, and locked. Verify that another technician's acceptance stops the alert and that expiry stops it at the deadline.

- [x] Prepare organization-specific WhatsApp sender connection: owner-only web setup screen, Meta Embedded Signup callback, encrypted per-organization token storage, sender routing for invitations and OTP, template status, and test-message endpoint. Local migration applied; API/web builds and sender-routing tests pass (2026-12-19).
- [x] Build local Breakdown Buddy Android v0.1.5 (version code 6) as a universal APK; verify APK signature, package metadata, and hosted API URL. The APK is at `apps/mobile/android/app/build/outputs/apk/release/app-release.apk` and is not yet published to `/downloads/maintenance-latest.apk`.
- [ ] In Meta tomorrow: confirm the client's existing WhatsApp Business number is eligible for the chosen Platform onboarding route; configure the Meta app ID, app secret, Embedded Signup config, encryption key, and approved invitation/authentication/test templates on the server; then connect the number in Organization → WhatsApp and verify delivery on real phones.
- [ ] Deploy the WhatsApp API/web migration and publish the v0.1.5 APK to the hosted download URL after integration checks. The current local APK uses the hosted API and does not embed the sender number or Meta credentials.

## Supervisor shift handover (2026-12-22)

- [x] Add a designated supervisor to each ticket, a handover action limited to the current supervisor, and an audit event. The incoming supervisor is notified and sees the ticket in My tickets; only that supervisor can verify and close it. Ticket status, technician assignment, ETA, and downtime are preserved.
- [x] Apply the handover migration to local PostgreSQL and pass the database-backed handover flow test, API build, and mobile typecheck.
- [ ] Apply the handover migration and deploy the API to the VPS, then build and install a new Android APK before testing a real shift change on two supervisor phones.

## Owner-managed staff accounts and diagnosis choices (2026-12-19)

- [x] Replace supervisor, technician, and unit-head invitation controls in the owner web and mobile Users screens with direct email/password account creation. Owners choose a unit and role; unit heads can only create supervisors and technicians in their own unit. Passwords are hashed and the new account can sign in without an email or WhatsApp invitation.
- [x] Add owner-managed diagnosis likely causes under web Settings and load those choices in the technician Diagnosis and ETA screen. Local database migration, API/web builds, mobile TypeScript, and focused API tests pass.
- [ ] Deploy the API migration and updated web app to the VPS before using these features with the hosted mobile app. WhatsApp setup is no longer required for staff onboarding; its older code remains unused by this new flow.
- [ ] Bundle and publish a new Android APK after the owner reviews the changes and asks for bundling. The current APK does not include the updated mobile screens.
- [x] Diagnose Expo Go sign-in for a manually created technician: the local account exists and is verified, the local API is reachable at the current Wi-Fi address, and email input now trims stray spaces. Add owner/unit-head Reset password with confirmation and session revocation for password mismatches; API/web/mobile builds and five focused tests pass. Restart Expo to load the updated local API URL.

## Monthly downtime in By unit (2026-12-19)

- [x] Replace lifetime downtime in the owner web By unit table with this month and the two preceding calendar months, labeled by month name. Expanded machine rows use the same monthly periods. Active repairs accrue until now, resolved repairs stop at technician resolution, and a repair crossing the 1st is split between months. The month boundary uses Asia/Kolkata time. API/web builds and three focused month-boundary tests pass locally.
- [ ] Deploy the API and web updates after review; the hosted dashboard still uses its current release.
- [x] Restore a live downtime column in the owner Tickets table. It runs from the original breakdown time and freezes at technician resolution, alongside the per-machine total and average. The web build passes locally.
- [x] Restyle the existing owner Tickets table with blue open rows and green resolved/closed rows based on the supplied reference. All original columns remain, including status, technician, raised time, live downtime, per-machine total and average, supervisor and technician descriptions, and ETA extension reasons. Filters, pagination, and Excel export remain available. Web build passes locally.
- [x] Replace the dashboard status pie's scale-in effect with a clockwise ring draw: running green, broken red, then maintenance orange fill their actual proportions in sequence. The effect replays when counts change and respects reduced-motion preferences. Web build passes locally.
- [x] Change owner Tickets From/To controls to date-only selection with an inclusive To date. Add a custom minimum/maximum repair-duration filter in minutes or hours beside Only escalated. Completed repairs are matched from breakdown to technician resolution in both paginated tickets and the Excel report; active tickets are excluded when this filter is set.

## Breakdown Buddy v0.1.6 release (2026-12-19)

- [x] Build and publish Android v0.1.6 (version code 7) with the existing release signing key. The public `/downloads/maintenance-latest.apk` link points to the new version; package metadata, certificate match, SHA-256, and public HTTP 200 were checked.
- [x] Back up hosted PostgreSQL, apply the WhatsApp connection and likely-cause migrations, and deploy the current API and web dashboard. Public dashboard and download pages return 200; protected API endpoints reject unauthenticated requests. The release source is staged at `/opt/maintenance-platform-v016` on the VPS.
- [ ] Verify the new APK on a physical Android phone with owner, supervisor, and technician accounts, including ticket creation, repair-duration reports, QR scanning, and push alerts.
- [ ] Replace the production placeholder SMTP host (`mail.example.com`) if critical email fallback is needed; the background worker currently logs DNS errors for that destination.

## Owner organization signup recovery (2026-12-21)

- [x] Diagnose signup failure: the VPS mail configuration points to `mail.example.com`; the old flow created an owner and organization before mail delivery failed, then returned a generic 500 error.
- [x] Add an explicit `OWNER_SIGNUP_SKIP_EMAIL_VERIFICATION` setting for the owner's requested temporary direct signup. New owners can sign in immediately; a retry with the same organization name, email, and password recovers an unverified owner created by the failed flow. Registration and verification delivery now share a database transaction, so mail failures do not leave partial accounts. Focused database tests pass locally.
- [ ] When a working sender is configured, disable `OWNER_SIGNUP_SKIP_EMAIL_VERIFICATION` and verify the full email flow. While this temporary setting is enabled, new owner email addresses are not verified.
- [x] Deploy the signup recovery to the VPS with the temporary setting enabled. A disposable organization registered and logged in successfully through the public API, then was removed from the live database. Existing unverified owners can retry with the same organization name, email, and password to activate the account.

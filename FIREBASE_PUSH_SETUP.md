# Android ticket push setup

This app uses Firebase Cloud Messaging directly for Android. Technician offers use high-priority data messages. A native Android short foreground service shows a ticket notification and loops the bundled buzzer and vibration until acceptance or the 60-second deadline. If Android blocks service startup, it shows an ordinary ticket notification with a one-shot sound. Other ticket events still use normal notifications. The React Native popup remains the foreground ticket screen.

## Firebase console

1. Create a Firebase project on the no-cost Spark plan. Add an Android app with package name `com.maintenance.platform`.
2. Download that Android app's `google-services.json` to `apps/mobile/google-services.json`. The file is ignored by Git. Do not rename the package.
3. In Project settings → Service accounts, generate a new private key and save the JSON as `secrets/firebase-service-account.json`. Keep it out of Git and chat. The API uses this file to authenticate FCM sends.
4. In Project settings → Cloud Messaging, confirm the Firebase Cloud Messaging API is enabled.

## VPS configuration

Copy `secrets/firebase-service-account.json` to `/opt/maintenance-platform/secrets/firebase-service-account.json` on the VPS with owner-only permissions. Add this line to `/opt/maintenance-platform/.env.production`:

```text
GOOGLE_APPLICATION_CREDENTIALS=/run/maintenance-secrets/firebase-service-account.json
```

The production Compose file mounts `./secrets` read-only into the API container. Rebuild and restart only the maintenance API after the credential is in place. Keep the private file out of the Docker image and public web directory.

For the Android build, copy `apps/mobile/google-services.json` into the build source before running Expo prebuild. Install the new APK over the existing app. Sign in as a technician, allow notifications, and confirm Settings → Ticket alerts says registered. On Android 8+, the new `TicketAlertsV2` notification channel uses the bundled `ticket_alert_notification.wav` sound.

## Verification

Use two physical phones with a new APK and the matching API version. Raise a ticket from the supervisor phone with the technician app open, minimized, and locked. The buzzer and vibration should run until acceptance or the 60-second deadline. On a locked phone, the persistent notification should appear without opening a full-screen ticket. Unlock and tap it to open the Incoming ticket. Also test two technicians: when one accepts, the other's buzzer should stop. Repeat with the app process closed. If the phone's notification permission or lock-screen display is off, enable it in Android settings. Check the API logs for FCM errors and that invalid tokens become inactive.

Android may downgrade or delay a high-priority FCM message. In that case the foreground service may not start and the ordinary notification fallback is used. Expo Go cannot test this native service; use the installed APK.

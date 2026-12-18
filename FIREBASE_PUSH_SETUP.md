# Android ticket push setup

This app uses Firebase Cloud Messaging directly for Android. The API sends ticket events to registered FCM tokens. The foreground popup and repeating in-app buzzer remain separate. Android notification sounds are one-shot; a continuous buzzer while the app is backgrounded needs a later native foreground-service implementation.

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

Use two physical phones. Raise a ticket from the supervisor phone with the technician app open, minimized, and locked. On a locked phone, the system notification should sound and vibrate without opening a full-screen ticket. Unlock and tap the notification to open the Incoming ticket, then accept it. Repeat with the app process closed. If the phone's notification permission, lock-screen display, or channel sound is off, enable it in Android settings. Also check the API logs for FCM errors and that invalid tokens become inactive.

FCM delivers notifications but does not guarantee an uninterrupted sound loop or an automatic full-screen display over the lock screen. Those require separate Android native work and are subject to operating-system restrictions.

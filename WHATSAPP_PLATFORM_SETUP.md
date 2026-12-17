# Activate the shared WhatsApp sender

The app uses **one company WhatsApp Business Platform sender** for invitations from every owner and factory head. Factory heads sign in to Maintenance Platform and select staff; the backend sends from the company number. Do not place Meta tokens in the web or Android app.

## 1. Connect the company number

In [Meta for Developers](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview), create or select a Business app and add WhatsApp. Connect it to the company's business portfolio and a sender number under WhatsApp → API Setup. A WhatsApp Business phone-app account by itself does not give this backend Cloud API access. Record the **Phone Number ID** (a Meta identifier, not the visible phone number). Create a system-user access token with the WhatsApp messaging permissions in Meta Business Settings; keep it private on the VPS. Check Meta's current number registration and coexistence options before changing a number already used in the WhatsApp Business phone app.

## 2. Approve two templates

Create and obtain approval for:

1. A **UTILITY** invitation template, suggested name `maintenance_team_invite`, language `en_US`, with exactly five body variables in this order: organization, role, factory, Android download URL, setup URL. Example body: `You are invited to join {{1}} as {{2}} for {{3}}. Install the Maintenance app: {{4}}. Set up your account: {{5}}. This invitation expires in 7 days.`
2. An **AUTHENTICATION** template, suggested name `maintenance_login_code`, language `en_US`, with one code variable and a **Copy code** OTP button. Meta controls authentication wording. The backend sends the same six-digit code in the body and button parameter.

The configured names and language must match the approved templates exactly. Meta's [template API reference](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-hsm/) describes template categories and status.

## 3. Configure the VPS privately

Set these variables in the VPS production environment file used by `compose.prod.yml`:

```dotenv
WHATSAPP_ACCESS_TOKEN=<private system-user access token>
WHATSAPP_PHONE_NUMBER_ID=<Meta Phone Number ID>
WHATSAPP_GRAPH_VERSION=v27.0
WHATSAPP_TEMPLATE_LANGUAGE=en_US
WHATSAPP_INVITE_TEMPLATE=maintenance_team_invite
WHATSAPP_OTP_TEMPLATE=maintenance_login_code
PHONE_OTP_SECRET=<new random secret of at least 32 characters>
```

Do not send the token or OTP secret in chat, screenshots, Git, or WhatsApp. The sender's visible phone number does **not** need to appear in source code. Keep `WEB_ORIGIN=https://maintenance.avtlgrp.com` so messages contain real HTTPS links. SMTP is optional for staff WhatsApp invitations; owner registration and email password reset still require an email provider if those flows remain enabled.

## 4. Publish the Android app

After rebuilding and verifying the current APK, place it at `/var/www/maintenance-downloads/maintenance-latest.apk` on the VPS. The existing Nginx configuration maps that file to `https://maintenance.avtlgrp.com/downloads/maintenance-latest.apk`. The `/download` page checks this path and offers the APK only if an Android package is actually available. Keep the old APK out of `maintenance-latest.apk` when it lacks phone sign-in.

## 5. Verify with two real phones

From an owner account, invite a factory head to one factory. From that factory head account, invite a supervisor and a technician for the same factory. Confirm that each phone receives the invitation from the shared sender, the setup link shows the correct role/factory, the code arrives, setup is single-use, Android download works, and phone sign-in opens only the assigned factory. Also try a wrong code, expired link, resend, and a factory head attempting to invite an owner or another factory's user. Meta may accept an API request before the message is delivered; delivery should be confirmed on the receiving phone.

## Current status

The code and local migrations are prepared; provider credentials, approved templates, hosted migrations, production deployment, current APK build, and real-message verification are pending. Until configured, the API returns a delivery-unavailable error and does not claim to have sent an invite.

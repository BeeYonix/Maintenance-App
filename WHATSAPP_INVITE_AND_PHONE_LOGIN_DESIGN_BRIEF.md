# WhatsApp invitations and phone sign-in: screen design brief

## Goal

An owner or factory head invites a team member to the Maintenance Platform using the company's shared WhatsApp sender. The recipient verifies the invited phone number, joins the assigned factory, installs the Android app, and signs in with a WhatsApp code. Supervisors and technicians use the mobile app. Owners and factory heads can use their permitted dashboards on web and mobile.

**Design status:** This is the target experience for the new screens. WhatsApp sending, OTP login, and the current APK download link are not yet live. Do not show a successful delivery or installation state until the server confirms it.

## Roles and access

| Role | Can invite | Factory selection | Where they work |
| --- | --- | --- | --- |
| Owner | Factory heads, supervisors, technicians, and other permitted non-owner roles | Choose exactly one factory for each factory head; choose the permitted factories for other staff | Web and mobile dashboards |
| Factory head | Supervisors and technicians only | Fixed to the head's assigned factory; no other factory shown | Factory-scoped web and mobile dashboards |
| Supervisor | No invitation controls | Assigned factory | Mobile app |
| Technician | No invitation controls | Assigned factory | Mobile app |

Owner invitations and removal remain in the owner approval workflow. A factory head cannot invite, remove, or change an owner, create a factory, manage billing, or change organization-wide settings. The server must enforce these restrictions even if a screen is bypassed.

All invitations are sent **from one company WhatsApp number by the backend**. Factory heads never connect their personal WhatsApp accounts or see the sender API credentials.

## Screen 1: Invite user

**Location:** Owner/factory head dashboard → Users → Invite user. Use the current dark dashboard design language.

**Content:**

- Heading: `Invite a team member`.
- Recipient name, WhatsApp phone number with country code (example `+91 98765 43210`), role, and factory.
- Helper text: `We’ll send the setup and app download links on WhatsApp.`
- Owner: role choices include `Factory head`, `Supervisor`, and `Technician`. Choosing `Factory head` requires exactly one factory.
- Factory head: role choices are `Supervisor` and `Technician`; show their factory as a fixed, read-only value.
- Primary action: `Send WhatsApp invite`. Disable it while sending and for invalid numbers or missing required fields.
- Inline validation for number format, role, and factory. Preserve entered values after an error.

**States:** Empty form; invalid number; sending; sent; WhatsApp provider unavailable; number cannot receive WhatsApp; rate limited; invitation already pending. Failed sends must not appear as delivered.

## Screen 2: Invitation sent and pending invitations

**Location:** After a successful send, and in Users → Invitations.

Show recipient name and masked number, role, factory, `Sent on WhatsApp` status only after provider acceptance, sent time, and expiry time. Show `Pending`, `Accepted`, or `Expired` from the server. Actions: `Resend invite` for a pending or expired invitation, and `Copy setup link` only for authorized inviters if the backend safely provides a fresh link. Do not display the raw invite token in tables or logs. Explain that provider acceptance does not prove the recipient read the message.

## Screen 3: Accept invitation

**Location:** HTTPS invitation link opened from WhatsApp on the recipient's phone.

Show organization logo and name, role, factory, and masked invited number (last four digits). Explain: `Verify the WhatsApp number this invitation was sent to.` Primary action: `Send verification code`. Secondary action: `Download Android app`. The phone number is not editable; a mismatch requires a new invitation from the owner or factory head. Include expired, already used, invalid link, and delivery unavailable states. An expired link should tell the recipient whom to contact; it must not expose account details.

## Screen 4: Verify WhatsApp number

Show six-digit code input with accessible labels, `Verify code`, a five-minute expiry countdown, and `Resend code` after its cooldown. Support paste and Android autofill if available. Show distinct messages for incorrect code, expired code, too many attempts, send failure, and network failure. Never show the code in the web page or URL. Verification is for the invited phone only.

## Screen 5: Finish setup

Show the invited role and factory again, a name field, and `Complete setup`. No password field is needed for the phone flow. After server confirmation, show `Account ready`, `Open Maintenance app`, and `Download Android app` if needed. The app link should be a real HTTPS APK download page once the current build is published. If app deep linking fails, the user can open the app manually and sign in with the same phone number.

## Screen 6: Mobile phone sign-in

Use the existing mobile login design language. Show country code and phone number, `Send WhatsApp code`, then a six-digit verification step. Show a resend cooldown and clear loading/error states. After successful verification, open the assigned role's workspace. If the number belongs to several organizations, show the existing organization picker before opening one. Keep existing owner email sign-in during the transition until owner phone accounts are deliberately migrated.

## Download page

**Proposed URL:** `https://maintenance.avtlgrp.com/download`.

Show the app icon, app name, current version, release date, APK size, `Download for Android`, and short installation instructions. The file should be hosted at a stable HTTPS path with the Android APK content type. Do not point to an old APK after new server features require a newer app. Include a clear `Current APK unavailable` state until a verified build is published. Avoid claiming that the app is on Google Play.

## WhatsApp messages

**Invitation template (illustrative copy for approval):**

> You are invited to join {{organization}} as {{role}} for {{factory}}.\nInstall the Maintenance app: {{download_link}}\nSet up your account: {{invite_link}}\nThis invitation expires in 7 days. If you did not expect it, ignore this message.

**Authentication template:** Meta's approved authentication format with a six-digit one-time code and a copy-code button. The code expires after five minutes. The invitation message never contains a password or OTP. The OTP arrives only after the recipient requests it. Template wording, variables, and buttons must match the versions approved in Meta Business Manager.

## Flow

1. Owner invites a factory head for one factory; the factory head may then invite supervisors and technicians for that factory.
2. Backend validates permissions and the phone number, creates an expiring invitation, and asks the shared WhatsApp sender to deliver the approved invitation template.
3. Recipient opens the setup link and requests a WhatsApp verification code.
4. Recipient enters the code, adds a name, and completes setup. The invitation becomes single-use.
5. Recipient downloads or opens the Android app and signs in with a new WhatsApp code.
6. The app loads only the factories and actions allowed for that role.

## Design deliverables

Provide mobile-width designs for screens 3–6 and responsive web designs for screens 1–3 plus the download page. Include loading, success, invalid input, expired link/code, provider failure, and offline states. Label each image with its screen name. Use readable type, large touch targets, and the current dark navy, yellow, green, and status-color palette.

## Activation dependencies

The company WhatsApp number must be connected to Meta's WhatsApp Business Platform with an approved invitation template and authentication template. The backend needs the sender phone-number ID, a server-side access token, approved template names/language, and an OTP signing secret. These values belong in private server configuration, never in screenshots, source code, the app bundle, or chat. The current Android APK must be rebuilt and published before the download page can offer it.

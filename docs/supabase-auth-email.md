# Supabase email + password reset setup

This document covers the dashboard configuration required for the Synly
**Forgot password / Reset password** flow (email link or 6-digit OTP, including
Google-only accounts).

## Flow implemented

1. `/login` → **Forgot password?** → `/forgot-password`.
2. The page defaults to the **Email** channel and calls
   `supabase.auth.resetPasswordForEmail(email, { redirectTo: ${origin}/reset-password })`.
   A **Phone** channel keeps the existing WhatsApp/SMS OTP flow.
3. The email link opens `/reset-password?code=...` (PKCE). The page exchanges
   the code for a session, handles `PASSWORD_RECOVERY`, and shows the new-password
   form. If the link is expired/already used, it shows a bilingual error with a
   way back to request a new link.
4. `supabase.auth.updateUser({ password })` validates the policy (8+ characters,
   3 of 4 classes), then revokes all sessions and returns to `/login`.
5. If the email template contains a 6-digit code instead of a link, use
   **“I have a 6-digit code instead”** on `/forgot-password` (or the same option
   on `/reset-password`); the app calls
   `supabase.auth.verifyOtp({ email, token, type: "recovery" })`.
6. `/auth/callback` explicitly forwards `?type=recovery` (and `?recovery=true`)
   to `/reset-password` instead of the profile redirect, and exchanges OAuth
   `code` values before redirecting.

## 1. Authentication → URL Configuration

- **Site URL**: your production origin (e.g. `https://synly.example.com`), or
  `http://localhost:5173` for local dev.
- **Redirect URLs** — add at minimum:

```
http://localhost:5173/reset-password
http://localhost:5173/auth/callback
https://your-domain.com/reset-password
https://your-domain.com/auth/callback
```

Add wildcard entries for preview/deployment domains if your team uses them
(e.g. `https://**-yourteam.vercel.app/reset-password`), or a broad
`https://your-domain.com/**` entry if supported by your plan.

If `/reset-password` is not whitelisted, Supabase falls back to the Site URL and
the user lands on the wrong page with an opaque error — this is the most common
“reset link doesn’t work” cause.

## 2. Authentication → SMTP Settings (custom SMTP is required for production)

The built-in Supabase email service is heavily rate-limited (roughly 2–4 emails
per hour project-wide) and commonly lands in spam. Configure custom SMTP:

**Authentication → SMTP Settings**

| Field | Resend | Brevo | SendGrid | Gmail (app password) |
| --- | --- | --- | --- | --- |
| Host | `smtp.resend.com` | `smtp-relay.brevo.com` | `smtp.sendgrid.net` | `smtp.gmail.com` |
| Port | `465` (SSL) or `587` (STARTTLS) | `587` | `587` | `465` |
| User | `resend` | your Brevo login | `apikey` | your full Gmail address |
| Password | Resend API key | Brevo SMTP key | SendGrid API key | 16-char app password (2FA required) |
| Sender email | verified domain address | verified sender | verified sender | your Gmail address |

Then:

- Authenticate/verify your sending domain (SPF, DKIM, DMARC) where the provider
  requires it.
- Use a real, monitored sender address; do not use `noreply@` on an unverified
  domain.
- Keep the sender consistent with the email template’s from address.
- After saving, send a test password reset and check inbox **and spam**.

Supabase’s own rate limits may still apply per project/email; the app adds a
60-second local cooldown after a request and surfaces HTTP 429 with a clear
message instead of silently failing.

## 3. Authentication → Email Templates → Reset password

The template controls whether the email contains a link, a code, or both.

### Link-based (default, recommended)

Subject:

```
Reset your Synly password
```

Body (adjust branding):

```html
<h2>Reset your Synly password</h2>
<p>Follow the link below to choose a new password:</p>
<p><a href="{{ .ConfirmationURL }}">Reset my password</a></p>
<p>This link is single-use and expires after the configured link expiry time.</p>
```

`{{ .ConfirmationURL }}` already includes the token and the `redirect_to` from
the app (`/reset-password`), so the user lands on the reset page with a PKCE
code. Open the link in the same browser you requested the reset from — PKCE
stores the code verifier client-side.

### OTP-based (6-digit code)

If you prefer a code, use the token placeholder instead of the link:

```html
<h2>Your Synly verification code</h2>
<p>Enter this 6-digit code in the app:</p>
<p><strong>{{ .Token }}</strong></p>
<p>The code expires after the configured OTP expiry time.</p>
```

With an OTP-only template, the email contains no link. On `/forgot-password`
choose **“I have a 6-digit code instead”**, enter the email and code; the app
verifies it with type `recovery` and continues on `/reset-password`. The same
option is available if a user lands directly on `/reset-password` with an
expired link.

You can also include both a link and a code; users can choose either path.

## 4. Google-only accounts

- Enable **Google** under Authentication → Providers and configure the OAuth
  client/redirect URI in Google Cloud.
- Google-supplied emails are verified by Google, so `resetPasswordForEmail`
  works for accounts that never set a password.
- After `updateUser({ password })`, Supabase stores a password on the same auth
  user. That account can then sign in with **email + password** or continue with
  **Google** — no second account is created.
- If a Google account has no profile row (should not happen with the
  `handle_new_synly_user` trigger), the reset page still works for the password
  change; the profile is created on next login.

## 5. Rate limits and security notes

- Recovery links/tokens are single-use and expire (configure the link/OTP expiry
  in Authentication → Settings / Emails as appropriate). The app rejects
  reused or expired codes with a clear message.
- The request endpoint is intentionally generic: it shows the same
  “if an account exists” confirmation whether or not the email is registered,
  avoiding account enumeration.
- Never log tokens or full email links; keep the app on HTTPS in production.
- After a successful reset, all sessions are revoked (`signOut({ scope: "global" })`)
  so a stolen existing session cannot survive the password change.
- `redirectTo` must be an allowlisted URL; do not use open redirects.

## 6. Verification

Local, mocked E2E (no real email):

```bash
pnpm exec playwright test --config playwright-dyad.config.ts \
  e2e-tests/reset-password.spec.ts e2e-tests/forgot-password.spec.ts
```

Coverage: email request + confirmation, PKCE exchange, policy/mismatch
validation, success → `/login`, expired link, rate-limit (429), 6-digit code
fallback, and `/auth/callback` recovery forwarding.

Unit tests for the reset parameter/validation helpers:

```bash
pnpm test:unit
```

Full gates:

```bash
pnpm typecheck
pnpm lint
pnpm test:unit
pnpm build
```
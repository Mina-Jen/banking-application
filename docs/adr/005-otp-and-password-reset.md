# ADR 005 — Email one-time codes for every sign-in, and password reset

- **Status:** accepted
- **Date:** 2026-10-27
- **Applies to:** `backend/` (Spring Boot, Flyway V8), `frontend/` (React SPA)

## Context

The application had one authentication factor: a password. Anyone who learned
a password could sign in, and anyone who forgot it had no way back into their
own account. Both customers and the operator account are affected, and the
operator can read every account in the bank.

This ADR records the second factor (an emailed six-digit code), the password
reset flow that depends on the same machinery, and the decisions the brief left
open. Every decision below favours the more secure of the plausible options.

## Threat model

| Threat | Example | Mitigation |
| --- | --- | --- |
| Credential stuffing / a leaked password | A reused password from another breach is tried against many usernames | Correct password alone is no longer enough: the sign-in stops at a challenge and only the emailed code yields tokens |
| Password spraying against many usernames | One common password against every account | Existing per-username-and-IP login limiter, unchanged, plus the OTP attempt cap |
| Code brute force | Guessing six digits | At most 5 wrong codes per challenge (3 for admins), 10 verification calls per IP per minute; the challenge dies after the cap even if the right code arrives later |
| Code replay after a legitimate sign-in | A code read from an old email | A challenge is single-use (`consumed_at`) and expires in 5 minutes (10 for resets); a row-lock plus conditional update makes two parallel redemptions impossible |
| Code theft from the database | A database dump | Codes are stored as `HMAC-SHA256(OTP_HMAC_SECRET, row id + ':' + purpose + ':' + code)`; without the secret the dump cannot be verified; comparison is constant-time |
| Challenge-id guessing | A client tries other ids | The id is 128 bits from `SecureRandom`; only its SHA-256 is stored, and a challenge is valid only for the user and purpose that issued it |
| Account enumeration by email | Does `alice@…` have an account here? | Registration answers one generic 409 for a duplicate username **or** email; forgot-password always answers 202 with an identical empty body, whether or not the address exists; sign-in answers one generic 401 and runs a dummy BCrypt compare for unknown usernames; "email not set" is revealed only after the correct password |
| Abuse of the mail endpoint | Using the app to spam a victim's inbox | A forgotten-password request is capped per address (3/hour) and per IP (20/hour); resends are capped per challenge (3) with a 30-second cooldown; limits are counted and audited even when the response stays silent |
| Mail failure leaking account existence | A 503 only for addresses that exist | Once the password is correct, a mail failure is a 503 for that user only — the password already proved the account exists; forgot-password never surfaces mail state to the caller |
| Session persistence after a reset | A stolen device keeps using a stolen password | A successful reset revokes **every** refresh token for the user, sends a "password changed" email, and audits the event |
| Refresh-token replay | A stolen refresh token used after rotation | Refresh tokens are opaque, stored only as SHA-256, rotated on every use, grouped in a family; reusing a retired token revokes the whole family |
| Admin account compromise | A stolen operator password | Admins sign in with a code too, with a shorter TTL and a 3-attempt cap; every admin OTP/reset event is audited; each successful admin sign-in mails a notification |

Out of scope, and explicitly **not** implemented: SMS, TOTP authenticator apps,
trusted devices / "remember this browser", magic links, recovery codes,
passkeys, and email-change flows. See [Future work](#future-work).

## Decisions

### Codes and storage

- Six digits from `SecureRandom`, mailed. The email carries the code, its
  expiry, and one line saying to ignore it if the sign-in was not you. No
  links, so a mail scanner cannot consume a code.
- Plain codes exist only in memory between generation and the mail send. The
  database stores `HMAC-SHA256` of `row id + ':' + purpose + ':' + code`, which
  binds a hash to one row, so a hash copied to another row does not verify.
- `OTP_HMAC_SECRET` is required, at least 32 characters, and the application
  refuses to start without it. It is read from the environment only.

### Challenges

- The client receives a 128-bit random `challengeId` (base64url); the database
  keeps `SHA-256(challengeId)`. A leaked dump therefore contains no usable id.
- One challenge row per code. Creating a new challenge for the same user and
  purpose retires the older ones, so only the newest email works.
- Attempts are counted on the row and committed even when the request fails,
  because verification runs in its own transaction around a row lock
  (`SELECT … FOR UPDATE`) and a conditional `UPDATE`; two parallel correct
  verifications produce exactly one success.
- A resend mails a new code and invalidates the previous one. It does **not**
  reset the attempt counter, so resending cannot buy brute-force attempts.
- Sign-in purposes (`LOGIN`, `EMAIL_VERIFY`) hand out a token pair; both are
  audited as `LOGIN_SUCCESS`. `EMAIL_VERIFY` is issued at registration and by a
  sign-in attempt on an unverified account.

### Password reset

- The reset form carries the email, the code, and the new password; the backend
  matches the code to the account that owns that address.
- The password policy is checked **before** the code, so a rejected password
  consumes no attempt. Every wrong, expired, used, or unknown code answers the
  same `400 Invalid or expired code.`
- A successful reset updates the BCrypt hash and `password_changed_at`, revokes
  all refresh tokens, mails a notification, and audits the event. It does not
  sign the user in.
- Access tokens already issued stay valid until they expire — at most 15
  minutes — because the API is stateless. Shortening that would need a token
  denylist, which is not worth it for a 15-minute window; the alternative of
  refusing every token issued before `password_changed_at` would also log out
  the legitimate session that performed the reset.

### Admin

- `ADMIN_EMAIL` is required whenever `ADMIN_PASSWORD` is set; startup fails
  otherwise, because a bootstrapped admin could never receive a code. The
  address comes from the operator's environment, so it is trusted and marked
  verified without a code.
- Admins use a 5-minute code (same as customers) and a 3-attempt cap. A
  successful admin sign-in sends a "new sign-in" notice, and every admin OTP
  and reset event is audited.

### Responses and logging

- Enumeration-safe answers: identical bodies for unknown username, wrong
  password, and over-long username; one 409 for a taken username or email;
  identical 202 for known and unknown reset addresses.
- Audit rows record the event, the username, and a short sentence. Codes,
  hashes, challenge ids, and full email addresses are never logged — addresses
  are masked to `a***e@domain` wherever they appear in a message.
- All audit values are clipped to their column widths, so an over-long input
  cannot break the audit write.

### Mail delivery

- `OtpDelivery` is an interface: `SmtpOtpDelivery` by default, and
  `CapturingOtpDelivery` under the `test` and `e2e` profiles. Local development
  uses Mailpit; the compose stack runs it on <http://localhost:8025>.
- Under the `e2e` profile only, `GET /__e2e/mailbox/{email}/latest` returns the
  most recently mailed code. `E2eProfileGuard` refuses to start when both `e2e`
  and `prod` profiles are active, so the endpoint cannot exist in a deployment.
- Sends happen on a bounded executor, so a slow SMTP server adds no latency to
  a reset request the client is told nothing about.

### Limits (all environment-overridable)

| Setting | Default | Property / variable |
| --- | --- | --- |
| Code length | 6 | `app.auth.otp.length` |
| TTL: sign-in / email verify | 5 min | `APP_AUTH_OTP_TTL_LOGIN`, `APP_AUTH_OTP_TTL_VERIFY` |
| TTL: admin sign-in | 5 min | `APP_AUTH_OTP_TTL_ADMIN` |
| TTL: password reset | 10 min | `APP_AUTH_OTP_TTL_RESET` |
| Attempts per challenge | 5 (3 for admins) | `APP_AUTH_OTP_MAX_ATTEMPTS`, `APP_AUTH_OTP_MAX_ATTEMPTS_ADMIN` |
| Resend cooldown | 30 s | `APP_AUTH_OTP_RESEND_COOLDOWN` |
| Resends per challenge | 3 | `APP_AUTH_OTP_MAX_RESENDS` |
| Forgot password | 3/email/hour, 20/IP/hour | `APP_AUTH_OTP_FORGOT_PER_EMAIL_PER_HOUR`, `…_PER_IP_PER_HOUR` |
| Verifications | 10/IP/minute | `APP_AUTH_OTP_VERIFY_PER_IP_PER_MINUTE` |

Limiters are bounded Caffeine caches with `expireAfterWrite`, so memory cannot
grow without bound. They use the injected `Clock`, so tests move time instead
of sleeping. A refused request answers `429` with `Retry-After` in the existing
`{status, error, message}` shape.

## API

| Method | Path | Answer |
| --- | --- | --- |
| POST | `/api/auth/register` | `202 {challengeId, maskedEmail, expiresAt, resendAvailableAt}`; `409` for a duplicate username **or** email |
| POST | `/api/auth/login` | `200 {status: "OTP_REQUIRED", challengeId, maskedEmail, expiresAt, resendAvailableAt}` — never tokens; `401` is identical for every wrong pair |
| POST | `/api/auth/otp/verify` | `200` token pair |
| POST | `/api/auth/otp/resend` | `200 {expiresAt, resendAvailableAt}`; the previous code stops working |
| POST | `/api/auth/password/forgot` | always `202` with an empty body |
| POST | `/api/auth/password/reset` | `204`; `400` for every bad code, `422` for a rejected password |
| POST | `/api/auth/refresh` | rotated pair; reuse of a retired token revokes the family |
| POST | `/api/auth/logout` | `204`; the refresh token is revoked |

The OpenAPI document is regenerated into `frontend/openapi.json` and
`frontend/src/api/schema.d.ts`, so the client types cannot drift.

## Data model (Flyway `V8__email_otp_password_reset.sql`)

- `users` gains `email`, `email_verified_at`, `password_changed_at`, with a
  unique key on the lowercase, trimmed address.
- `auth_challenges` holds `challenge_hash`, `user_id`, `purpose`, `code_hash`,
  `attempts`, `max_attempts`, `resend_count`, `last_sent_at`, `expires_at`,
  `consumed_at`, `created_at`, `created_ip`.
- `refresh_tokens` holds `token_hash`, `family_id`, `issued_at`, `expires_at`,
  `revoked_at`, `replaced_by_id`.

A scheduled job (injected `Clock`) deletes challenges older than a day, expired
refresh tokens, and idempotency keys older than 24 hours.

## Future work

- SMS or authenticator-app second factors, and a choice between them.
- Trusted-device cookies so a personal laptop does not need a code every time.
- Rate-limit counters in Redis, so several backend instances share one budget.
- A token denylist (or very short access tokens) to cut the reset-to-logout
  window below 15 minutes.
- Notifying an email change as well as a password change, and a self-service
  flow to change the address.
- Recovery codes for an admin who loses access to the operator inbox.

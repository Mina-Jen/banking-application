# Banking project rules
- Java 17+, Maven, MySQL. Future backend: Spring Boot 3.x with Flyway migrations.
- Money is ALWAYS BigDecimal in code and a string in JSON. Never float or double.
- Every operation that changes balances must run in one database transaction,
  lock accounts with SELECT ... FOR UPDATE, and lock in account-number order
  (see BankingService.transfer).
- Do not remove or weaken existing validation rules or exceptions.
- Never put passwords or API keys in code; use environment variables.
- Every change must keep `mvn test` passing and include tests for new behavior.
- One-time codes are never stored or logged in plain text. Store
  HMAC-SHA256(OTP_HMAC_SECRET, row id + ":" + purpose + ":" + code) and compare
  with MessageDigest.isEqual; the secret comes from the environment and the app
  must refuse to start without it.
- Never log or return codes, code/refresh hashes, challenge ids, or full email
  addresses; mask addresses as `a***e@domain`.
- Account-existence answers must not leak: one generic 401 for every bad login,
  one 409 for a duplicate username or email, one 202 for any reset request, and
  "email not set" only after the password is proven correct.
- A failed code attempt is committed even when the request fails: verify inside
  one transaction with a row lock or conditional UPDATE, and never reset the
  attempt counter on resend.
- Keep changes small. Do not refactor files unrelated to the task.
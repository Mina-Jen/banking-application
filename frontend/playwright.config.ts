import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test'

/**
 * Browser-level tests against a REAL backend and a REAL database.
 *
 * By default the backend runs on its own port and its own schema
 * (`banking_e2e`), so a test run never touches the accounts in `banking_db` and
 * can start from a known-empty schema the first time. Each test registers fresh
 * users and opens fresh accounts, so runs stay independent even though the
 * database persists between runs.
 *
 * Both servers are started by Playwright and stopped when the run ends. The
 * Vite proxy points at this run's backend, not at whatever is running on 18080.
 *
 * Set E2E_BASE_URL to point the suite at a stack that is already running (the
 * compose-based CI job does this); no web servers are started then, and the
 * helpers read the mailbox at E2E_BACKEND_URL.
 */
// E2E_BACKEND_PORT exists so a run can step aside when something else already
// holds 18081; the helpers read the same variable.
const BACKEND_PORT = Number(process.env.E2E_BACKEND_PORT ?? 18081)
const FRONTEND_PORT = 5273

const EXTERNAL_BASE_URL = process.env.E2E_BASE_URL
const backendUrl = process.env.E2E_BACKEND_URL ?? `http://localhost:${BACKEND_PORT}`
const frontendUrl = EXTERNAL_BASE_URL ?? `http://localhost:${FRONTEND_PORT}`

const webServer: PlaywrightTestConfig['webServer'] = EXTERNAL_BASE_URL
  ? undefined
  : [
      {
        // Flyway creates the schema (V1..V8) on first start, because the database
        // itself is created empty by createDatabaseIfNotExist.
        command: './mvnw -q spring-boot:run',
        cwd: '../backend',
        url: `${backendUrl}/actuator/health`,
        timeout: 180_000,
        reuseExistingServer: !process.env.CI,
        env: {
          SERVER_PORT: String(BACKEND_PORT),
          // The e2e profile captures email in memory and exposes the mailbox the
          // helpers read codes from; it must never be combined with prod.
          SPRING_PROFILES_ACTIVE: 'e2e',
          BANKING_DB_URL: 'jdbc:mariadb://localhost:3306/banking_e2e?createDatabaseIfNotExist=true',
          JWT_SECRET: 'e2e-only-jwt-secret-that-is-long-enough-for-hs256-0123456789',
          OTP_HMAC_SECRET: 'e2e-only-otp-hmac-secret-at-least-32-characters',
          ADMIN_PASSWORD: 'e2e-admin-password',
          ADMIN_EMAIL: 'admin@sinag.test',
          // Codes are captured in memory, so there is no SMTP server to probe;
          // otherwise the health endpoint reports DOWN and Playwright waits
          // forever for a server that is actually up.
          MANAGEMENT_HEALTH_MAIL_ENABLED: 'false',
          // Every browser in the suite shares one IP through the Vite proxy, so
          // the production 10-per-minute verification cap would throttle the
          // suite itself rather than an attacker.
          APP_AUTH_OTP_VERIFY_PER_IP_PER_MINUTE: '200',
        },
      },
      {
        command: `npm run dev -- --port ${FRONTEND_PORT} --strictPort`,
        url: frontendUrl,
        timeout: 60_000,
        reuseExistingServer: !process.env.CI,
        env: {
          BACKEND_URL: backendUrl,
        },
      },
    ]

export default defineConfig({
  testDir: './e2e',
  // One worker: these tests each start sessions and one of them spends a whole
  // minute's request budget, so the shared database is easier to reason about
  // when runs do not overlap.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: 'list',
  timeout: 45_000,
  expect: { timeout: 10_000 },

  use: {
    baseURL: frontendUrl,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },

  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],

  webServer,
})

# QA status summary — Sinag (CIICC Banking)

**Read this first if you are new to QA.** It explains what the test pack is, what has actually been
tested so far, and what the numbers mean. Written 24 October 2026.

The controlled record is the workbook in this folder:
[`Sinag_Banking_QA_Pack_v1.1.xlsx`](Sinag_Banking_QA_Pack_v1.1.xlsx). This page only summarises it.

---

## 1. Words you will keep seeing

| Term | Plain meaning here |
| --- | --- |
| **Requirement** | Something the app must do. Written so it can be checked, e.g. "a withdrawal can never make a balance negative". |
| **Test case** | One concrete instruction to follow: what to click or call, and what you should see. |
| **Scenario** | A small group of test cases around one user journey. |
| **RTM** (traceability matrix) | A table proving every requirement has at least one test case. A "Gap" means something is untested. |
| **Severity (S1–S4)** | How bad the bug is for a user. S1 = money lost or data exposed. |
| **Priority (P1–P4)** | How fast we must fix it. Separate from severity. |
| **Evidence** | Proof you really ran it: screenshot, API response, command output. |
| **Gate** | A pass condition for release, e.g. "95% of executed cases passed". All seven must be green. |
| **Readiness** | The Dashboard's one-word verdict: NOT STARTED / NOT READY / CONDITIONAL / READY. |

---

## 2. Where QA actually stands

**The documentation is finished. The testing has not started.**

| Area | State |
| --- | --- |
| Requirements written | 76 across 16 modules |
| Scenarios | 26 |
| Test cases ready to run | 118 — **all still marked "Not Run"** |
| Security checks | 24, none performed yet |
| UX / accessibility checks | 20, none performed yet |
| Cases with an automated test behind them | 102 of 118 (3 partial, 13 manual-only) |
| Requirements traced to a test case | 76 of 76 — no gaps |
| Release readiness | **NOT STARTED** (nothing executed) |

So there are **no pass or fail results to report yet**. That is deliberate: a QA pack that shows
results nobody produced is worthless, and worse, it hides real risk. The Dashboard is built from
formulas, so the moment you set a status on the Test Cases sheet the numbers move on their own.

## 3. What we *do* already know

**Five open defects**, all found by a design review on 24 October, not by running this cycle:

| ID | In plain words | Severity / priority |
| --- | --- | --- |
| DEF-001 | The new heading animation plays on the sign-in and customer screens only; other pages get a different treatment. | S2 / P3 |
| DEF-002 | The two operator pages use a shadow and corner radius that are not the design system's tokens. | S2 / P4 |
| DEF-003 | On a 390 px phone the transaction reference is cut off, with no way to read the whole thing. The reference is the customer's only handle on a movement, so this is information loss. | S2 / **P2** |
| DEF-004 | In the review queue, keyboard users get the browser's default focus ring instead of ours — easy to lose your place. | S2 / P3 |
| DEF-005 | In Windows high-contrast mode the logo turns white-on-white and vanishes. | S2 / P3 |

None are fixed. All five are money-adjacent only in the sense that they are trust and usability
defects — **no money-handling defect is known, and none has been looked for yet.**

**The automated safety net exists and is real:** `mvn test` in `backend/`, `npm test` in `frontend/`,
and Playwright specs in `frontend/e2e/`. A green suite means the code still behaves as the tests
expect. It does **not** mean a manual QA cycle passed — that is why the workbook is the source of record.

**AI features:** there is no `ANTHROPIC_API_KEY` configured, so live category suggestions and the
assistant return 503. The pack tests that degradation path on purpose; a missing key is not a defect.

## 4. What "results" will look like once you run it

You fill in, per test case: **Status** (Pass / Fail / Blocked / In Progress / N/A), who ran it, when,
the actual result you saw, a defect ID if it failed, and where the evidence is. Everything on the
Dashboard — pass rate, coverage, open defects, the seven gates, readiness — recalculates itself.

Readiness moves like this: **NOT STARTED** → **NOT READY** (a gate failed) or **CONDITIONAL** (gates
pass but evidence is outstanding) → **READY** (all seven gates green).

## 5. Do this / skip this

**Do**
- Start with the Critical and High cases; they are the money and the login.
- Create `docs/qa/evidence/` and name files `TC-TRF-001_2026-10-26_transfer.png` so a reviewer can match evidence to a case.
- Write what you *actually saw*, even when it passes — "balance 5,000.00 → 4,990.00, reference visible" is a result; "ok" is not.
- Log a defect the first time something fails, then keep testing.

**Skip**
- Do not type over grey/blue cells on the Dashboard or RTM. They are formulas; overwriting them silently breaks the traceability claim.
- Do not mark Pass without evidence attached.
- Do not delete DEF-001…005 because they predate your run — they are open until someone fixes and re-tests them.
- Do not invent passwords in the workbook. Usernames are listed; the passwords live in the QA secret store.

---

## 6. Your first action

Open the workbook, go to **Test Cases**, find `TC-AUTH-001`, run it against the local stack, and set
its Status to `Pass` with your name and today's date. The Dashboard's Executed counter should move
from 0 to 1 — that is the whole mechanism, and once you see it move the rest is repetition.

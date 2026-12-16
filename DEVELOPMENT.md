# Expense and Budget Tracker

## Phases 1 through 5

An npm workspace with a React and Vite client and an Express API. The Arabic start page checks the live API through Vite's same-origin proxy. GET /api/v1/health reports process liveness. The API connects to MongoDB, creates its required indexes, then starts listening. GET /api/v1/ready checks the active connection with a bounded database ping and returns 200 (ready) or 503 (unavailable).

## After a restart (existing Docker setup)

Open Docker Desktop and wait for the engine to start. In VS Code, open the folder containing docker-compose.yml and choose Terminal → New Terminal. Run this in PowerShell:

```powershell
docker compose up -d
```

Compose starts MongoDB, the API and the web client together. Open http://localhost:5173/login after a few seconds. You can close the terminal and keep Docker Desktop running.

To check the services, run these commands. Look for a healthy mongo container and a response of `ready`.

```powershell
docker compose ps
(Invoke-RestMethod http://localhost:5173/api/v1/ready).status
```

Run `docker compose stop` when you want to stop the app and keep your data.

## Local development (PowerShell)

Install Node.js 22.19 or newer with npm and start a local MongoDB replica set on 127.0.0.1:27017. Registration, login, verification and password resets use transactions. Alternatively use a MongoDB URI for a dedicated development database. The Compose instructions below provide both services and MongoDB without a native MongoDB installation. From the project root:

```powershell
npm ci
npm run setup:auth
npm run dev
```

Open http://localhost:5173. The page should say الخادم متصل. In another terminal run `Invoke-RestMethod http://localhost:3000/api/v1/health` and check that status is ok. Stop both processes with Ctrl+C. To see the failure state, run only `npm run dev -w client` and refresh. Stop it before restarting both.

The backend validates PORT, CLIENT_URL (exact HTTP/S origin) and MONGODB_URI (include a database name) before listening. NODE_ENV defaults to development. To check fail-fast validation, temporarily remove PORT from backend/.env, run `npm run start -w backend` after building, check the error names PORT, then restore the value. Environment variables set in the shell override the file. If changing the API port, set API_PROXY_TARGET for Vite as well. Keep .env private.

## Quality checks and builds

```powershell
npm run lint
npm run format:check
npm run typecheck
npm test
npm run build
```

Use `npm run format` to apply formatting. Builds go to backend/dist and client/dist. Start the compiled API with `npm start -w backend`.

## Optional Docker development

Install Docker Desktop with Linux containers. The stack supplies its own development environment and a persistent, internal MongoDB single-node replica set.

```powershell
npm run setup:auth
docker compose config --quiet
docker compose up --build -d
docker compose ps
docker compose exec mongo mongosh --quiet --eval "db.hello().isWritablePrimary"
Invoke-RestMethod http://localhost:5173/api/v1/ready
docker compose exec mongo mongosh expense_tracker --quiet --eval 'db.getCollectionNames()'
docker compose exec mongo mongosh expense_tracker --quiet --eval 'db.sessions.getIndexes()'
docker compose down
```

Stop any native dev servers before starting Compose. Open localhost:5173 before stopping the stack. MongoDB should report true. Source directories are bind mounted. Rebuild after package or configuration changes. The database volume survives normal shutdown. For port-in-use errors, stop the other process or adjust the port and proxy together.

## Layout

Root holds workspace scripts, the shared strict TypeScript configuration, lint/format rules and Compose. backend/src/config owns environment parsing, src/app creates Express, src/index owns the listener and tests/ contains service tests. client/src/pages owns the Arabic service status, src/main mounts React and src/tests contains DOM tests. Domain modules are introduced with their corresponding features.

## Phase 2 conventions

- Money enters the server as an unsigned ASCII decimal string. Use `toMinorUnits` before persistence. SYP has zero decimal places in this app. USD, EUR, TRY, SAR and AED have two. Round half up once at the currency boundary. The maximum stored amount per input is 999,999,999,999,999 minor units. Signs, grouping separators, exponents, NaN and Infinity are invalid. Zero is valid for an unset salary. Transaction-specific positive-amount rules belong to transaction creation.
- Store minor units as JavaScript bigint / BSON signed 64-bit long. Use decimal strings at JSON boundaries. For example, USD "12.345" becomes 1235 minor units and displays as "12.35". SYP "12.5" becomes 13. Keep each amount paired with its currency. A user's onboarding salary is denominated in their preferred currency. Domain services must preserve that association when preferences change.
- The users collection enforces normalized unique emails. Sessions store a SHA-256 digest, ownership, client information, last use, expiration and revocation. Action tokens distinguish email verification and password reset, retain only the digest and track expiration and use. TTL deletion is asynchronous. Authentication must separately enforce expiry, revocation and single use.
- Each category belongs to one user, including defaults. Income and expense categories have independent name uniqueness per owner. The listing index supports active and archived lists in display order. Document saves use version checks for concurrent edits.
- At startup the database user needs permission to create collections and indexes in the named database. Changed or conflicting definitions fail startup. MongoDB stores system timestamps as UTC dates.

## Test database

Run `npm test` from the root. Vitest starts a fresh local mongod on a random loopback port using mongodb-memory-server-core and an isolated temporary database named tracker_test. The suite never connects using MONGODB_URI. The first run downloads the MongoDB 8.0.12 test binary into a local cache (about 750 MB on Windows). Future runs reuse it. With an existing compatible mongod executable, set MONGOMS_SYSTEM_BINARY to its full path to avoid downloading it. The suite stops its own process and removes the temporary database afterward.

## Verify Phase 2

1. Start the stack using the Compose commands above. Request /api/v1/ready via port 5173 and expect status ready.
2. Inspect the development database with the mongosh commands above. Expect users, sessions, actiontokens and categories. In the session indexes look for an expiresAt index with expireAfterSeconds equal to zero.
3. Run the quality checks above from the project root. The database tests verify BSON money storage, owner-scoped category lookup, duplicate keys, optimistic concurrency, hash projections and actual database indexes.

## Phase 3 account access

Open http://localhost:5173/register to create an account. The app requires a verified email before the first login. The registration and reset-request pages give the same acknowledgement for eligible and ineligible addresses.

### Run in Docker and verify manually

From the project root in PowerShell:

```powershell
npm run setup:auth
docker compose up --build -d
docker compose logs -f api
```

1. Register using a local test email and a password of 12 to 128 characters. The development API prints a verification link in the API terminal. Open it and press **تأكيد البريد**. Ctrl+C stops following the Docker logs.
2. Open /login, sign in, then follow **جلساتي** from the ledger to see **جلستك الحالية** on /sessions. In a private browser window sign in again. Refresh the first window, end the other session, then reload the private window. It should return to /login.
3. At /forgot-password request a reset link for the same account. Follow the new development email link and choose a new password. Reload /sessions in any old window. Sign in using the new password.
4. Use /resend-verification if the confirmation link expires. Verification links last 24 hours and reset links 30 minutes. Completing one invalidates sibling links for the same user and purpose. Browser links carry the token in a URL fragment. Opening the page alone does not spend it.
5. To stop the stack, run `docker compose down`.

### Native development

Start a local MongoDB replica set or use a dedicated Atlas development database. For a new local replica set with the MongoDB server and shell installed, run the following commands in two terminals. Choose an unused port and a new data directory for this development instance.

```powershell
# Terminal 1 (leave running)
$trackerDb = Join-Path $env:LOCALAPPDATA 'tracker-rs-dev'
New-Item -ItemType Directory -Force $trackerDb | Out-Null
& 'C:\Program Files\MongoDB\Server\8.2\bin\mongod.exe' --replSet rs0 --port 27018 --bind_ip 127.0.0.1 --dbpath $trackerDb
```

```powershell
# Terminal 2, from the project folder (initiate once)
mongosh --port 27018 --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"localhost:27018"}]})'
npm run setup:auth
$env:MONGODB_URI='mongodb://localhost:27018/expense_tracker?replicaSet=rs0'
npm run dev
```

With Docker stopped, open localhost:5173. Using the same local origin throughout allows the browser to send Secure cookies on localhost.

### Browser and API contract

All endpoints below begin with /api/v1/auth. The browser sends cookies with credentials included. Every POST and DELETE requires an exact CLIENT_URL Origin header and X-CSRF-Token containing the token returned by GET /csrf in the same cookie jar. Success responses and errors have Cache-Control: no-store. Keep the CSRF value in memory.

| Method and path                             | Input or response                                                       |
| ------------------------------------------- | ----------------------------------------------------------------------- |
| GET /csrf                                   | 200 with csrfToken and a signed HttpOnly CSRF cookie                    |
| POST /register                              | name, email, password. Generic 202 acknowledgement                      |
| POST /resend-verification, /forgot-password | email. Generic 202 acknowledgement                                      |
| POST /verify-email                          | token. 204                                                              |
| POST /reset-password                        | token, password. 204 and session revocation                             |
| POST /login                                 | email, password. 204 and both auth cookies                              |
| POST /refresh                               | Rotates the refresh cookie and issues a fresh access cookie. 204        |
| GET /me                                     | 200 with the signed-in user's public profile                            |
| GET /sessions                               | 200 with active sessions, client information and a current-session flag |
| DELETE /sessions/:id                        | Revokes one owned session. 204                                          |
| POST /logout, /logout-all                   | Revokes the current session or all owned sessions. 204                  |

Validation failures return 400, invalid authentication returns 401, CSRF failures return 403, unknown owned session IDs return 404, oversize bodies return 413 and rate limiting returns 429. Errors contain an Arabic message. The request ID is in the X-Request-ID response header.

Passwords use scrypt with a random 32-byte salt. Access JWTs expire after 15 minutes. A refresh session lasts seven days from login. Rotation holds that deadline fixed. Refresh tokens have a separate signing key and audience. MongoDB stores only the digest of the current refresh token. Presenting an authentic superseded refresh token revokes that session. Each protected request also checks the live session. The client coordinates renewal across tabs on browsers supporting Web Locks.

Cookies use HttpOnly, Secure, SameSite=Lax, Path=/ and the __Host- prefix in development and production. Local browser development uses localhost. Production needs HTTPS. Browser requests go through the client's same-origin API proxy in development. The auth request limit is 60 per IP per 15 minutes, the email/reset limit is 12, and the refresh limit is 120. Five consecutive wrong passwords lock the account for 15 minutes. IP counters are per API process. Configure a shared limiter and trusted proxy settings when deploying multiple instances.

### Environment and email

`npm run setup:auth` generates a random 32-byte AUTH_SECRET (64 hexadecimal characters) in backend/.env. Keep the same value across API restarts and replicas. In production provide it from a secret store. Production validates CLIENT_URL (HTTPS), SMTP_HOST, SMTP_PORT (default 587), SMTP_USER, SMTP_PASS and SMTP_FROM. Port 465 uses implicit TLS. Other ports require STARTTLS. Configure these values for the SMTP provider, with a verified sender address. The typed AuthMailer adapter sends text email through Nodemailer. Development prints links locally. The tests capture messages in memory.

### Phase 3 tests

```powershell
# On this PC, use the installed MongoDB executable to start isolated test processes.
$env:MONGOMS_SYSTEM_BINARY='C:\Program Files\MongoDB\Server\8.2\bin\mongod.exe'
npm test
npm run test:e2e
npm run typecheck
npm run lint
npm run format:check
npm run build
```

The API tests and Playwright each start a private MongoDB replica set. Playwright builds the React client, runs the real Express app and opens a headless browser. On Windows the default is Microsoft Edge. Elsewhere run `npx playwright install chromium` first. Override the browser channel with PW_CHANNEL as needed.

## Phase 4 — accounts and transactions

After login the Arabic workspace opens at /transactions. Use the navigation to open /income, /accounts, /transfers or /categories. The sessions link opens /sessions. New ledgers have Arabic category choices and no financial records.

### Run and verify in Docker

From PowerShell in the project root:

```powershell
npm run setup:auth
docker compose up --build -d
(Invoke-RestMethod http://localhost:5173/api/v1/ready).status
```

Open http://localhost:5173/login. For a newly registered account, verify the email using the development link in `docker compose logs -f api`. Use a fresh test login for the following manual example.

1. In **الحسابات**, create two USD accounts: cash with an opening balance of 100.00 and bank with 0.00.
2. In **التصنيفات**, create an expense category named كتب and choose its color. In **المعاملات**, add a 15.20 USD expense in كتب, using cash. Give it a note.
3. In **الدخل**, add 42.20 USD of freelance income to the bank account. In **التحويلات**, transfer 10.00 USD from bank to cash.
4. In **الحسابات** check cash = 94.80, bank = 32.20 and USD total = 127.00. In **المعاملات** all three transactions are visible. Filtering to expenses returns only the 15.20 expense.
5. In **الحسابات**, open **المعاملات** on the cash account. Expand **التصفية والترتيب**, choose **المبلغ** under **ترتيب حسب** and check the currency shows USD. Enter 12 in **أقل مبلغ**. Only the 15.20 expense should remain.
6. Return to **المعاملات** from the navigation, search for the expense note, open **عرض** and click **نسخ المعاملة**. Select the copy and change its category. Select the copy again and confirm **حذف المحدد**. Check that the original is still visible.
7. Try deleting كتب while the original expense still uses it. It becomes archived. You can still read the historical transaction. Edit the category to restore it.
8. In **التصنيفات** choose **دخل** and move **عمل حر** above **راتب**. Open **الدخل** and choose **إضافة دخل**. Verify that the initial source and category both show **راتب**. Change the source to **عمل حر** and check the category follows. Close without saving.
9. To stop the stack while preserving the database volume, run `docker compose down`.

For native development, use the replica-set instructions above and `npm run dev`. The backend requires transactions for edits involving multiple documents.

### Financial rules

All account balances are computed on the server from opening balances, signed income/expense amounts and both sides of transfers. Registration creates الحساب الرئيسي in the initial currency. Opening the ledger automatically links previously unassigned income and expenses to the default account for each currency. This keeps the original transaction IDs, dates and amounts. No opening credit or transfer is added. Only transactions through today in the browser timezone affect current balances. Archived accounts stay in historical balances. Account currency is immutable. Negative opening balances are supported, and the ledger permits an overdrawn account.

To change the default, open الحسابات and choose another active account in the same currency. This affects subsequent automatic assignments only. Use تحويل بين حسابين to move all or part of an existing balance. Choose a replacement before archiving or deleting a default. Other accounts have a confirmed حذف الحساب action. DELETE /api/v1/accounts/:id accepts its current version. An unused account is removed. An account with transactions is marked deleted internally to preserve the historical references. Deleted accounts disappear from the account list and its balance totals, and cannot receive new transactions or be edited. Existing income, expense and transfer records remain available, labelled حساب محذوف in the transaction list. Historical transaction edits can retain their original deleted account reference. Dashboard income, expenses and savings continue to include those historical records.

A transfer is one ledger document with two distinct accounts of the same currency. MongoDB discriminators identify Income, Expense and Transfer in the transactions collection. Money is stored as BSON long. Aggregation uses exact decimal arithmetic for sums and returns display strings. Entered dates use YYYY-MM-DD. Cross-currency transfers require exchange-rate support and are rejected. Income supports multiple sources; Phase 4 entries are recorded individually. Default categories are Arabic, private to each user, and initialized once. Custom categories can be renamed, reordered, archived or restored. Deleting an unused custom category removes it; deleting a used category archives it.

### Versioned finance API

All routes below start with /api/v1. Use the Phase 3 cookies, Origin and X-CSRF-Token header on every write. POST /finance/init provisions the category catalog idempotently when opening the workspace.

| Routes                             | Operation                                                                                             |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------- |
| GET, POST /accounts                | Read account balances and currency totals; create with name, type, currency, openingBalance and color |
| PUT /accounts/:id/default          | Select an active account for its currency with {version}. Returns 204.                                |
| PUT /accounts/:id                  | Update name, type, openingBalance, color and isArchived with version                                  |
| GET, POST /categories              | Read catalog; create with type, nameArabic, color and icon                                            |
| PUT, DELETE /categories/:id        | Edit nameArabic, color, icon and isArchived with version; delete/archive with version                 |
| POST /categories/reorder           | items containing id and version in desired order; preserves other categories' slots                   |
| GET, POST /transactions            | List or create an income, expense or transfer                                                         |
| GET, PUT, DELETE /transactions/:id | Detail; replace with {version,data}; remove with {version}                                            |
| /income, /expenses, /transfers     | Type-specific list, create, detail, edit and delete using the same conventions                        |
| POST /transactions/:id/duplicate   | Create a copy from the stored entry                                                                   |
| POST /transactions/bulk            | {action:"delete",items} or {action:"categorize",categoryId,items}; each item has id and version       |

Entry creation and duplication require a UUID Idempotency-Key header. After a network failure, retry with the same key and payload. A conflicting payload returns 409. Replaying a deleted entry's creation returns 410. Income and expense writes take an amount as decimal text, currency, date, categoryId, optional accountId and note. An omitted or null accountId selects the currency default, creating it if needed. Income also takes source (salary, freelance, business, gift, investment_return or other). Transfers take fromAccountId and toAccountId. On the unified route include type. Revisions protect edits, deletion and bulk writes. Writes touching related records use a MongoDB transaction and an owner-scoped write lock to keep reference checks consistent.

List query parameters: q (literal note or source search), type, categoryId, accountId, currency, from, to, min, max, sort (date or amount), direction (asc or desc), page and limit. Amount filters and amount sorting require a currency. The default page size is 20 and maximum is 100. The response contains items, page, limit, totalItems and totalPages. Sorting uses the document ID as a deterministic tie breaker. Select up to 100 records for an atomic bulk edit.

### Phase 4 automated checks

```powershell
$env:MONGOMS_SYSTEM_BINARY='C:\Program Files\MongoDB\Server\8.2\bin\mongod.exe'
npm test
npm run test:e2e
npm run lint
npm run format:check
npm run typecheck
npm run build
```

The Supertest finance suite provisions two separate users in an isolated temporary replica set and exercises the protected API. The browser suite uses the Arabic UI to create accounts and a category, record income, an expense and a transfer, search history and inspect the balances at desktop and mobile widths.

## Phase 5 dashboard, onboarding and budgets

Open http://localhost:5173/dashboard after signing in. Newly registered users complete or skip the four-step onboarding flow first. Existing users can choose إعداد الدفتر from the dashboard. Setup records received salary or other income once on today's date, allows customization of the default account and saves an optional percentage plan. Repeated submissions with the same Idempotency-Key and payload return the original success. Setup writes are atomic. Enter the account balance before the recorded income to avoid counting it twice.

### Startup commands

Open Docker Desktop, then open the VS Code integrated PowerShell terminal in the project folder.

```powershell
Set-Location -LiteralPath 'C:\Users\onjar\OneDrive\Desktop\expense and Budget Tracker'
docker compose up --build -d
docker compose ps
(Invoke-RestMethod http://localhost:5173/api/v1/ready).status
```

The readiness response should be ready. Open http://localhost:5173/dashboard. Later restarts require only docker compose up -d.

### Financial conventions

Dashboard balance includes recorded income minus expenses through the selected period end. Account opening balances appear on the accounts page. Transfers are excluded from dashboard income, spending and savings. Currency views are independent. Monthly income includes every source and multiple salary records.

The dashboard displays the recorded balances of all currencies together as separate clickable cards, calculated through the selected period end. For example, 2000 SYP salary plus a 500 SYP gift produces a 2500 SYP balance, while 200 USD stays in its own card. Select a card to view that currency's monthly summary and transaction list. Use إضافة معاملة to record income or an expense in the selected currency. Use عرض, then تعديل or حذف المعاملة in the dashboard list to manage individual records. Changing an income amount or adding an expense recalculates the cards and summary on the server. The list follows the dashboard's selected month and currency and uses server-side pagination.

Dates use the browser's IANA timezone sent to the API and validated on the server. Weeks start on Saturday. A past month shows its final day's expenses and its final week's expenses. Current-month comparisons use the matching elapsed days of the previous month, bounded by that month's length. Past months compare complete months. A percentage change or savings rate is unavailable when its denominator is zero.

Automatic budget shares must total exactly 100 percent. A saved percentage plan applies from its month onward until superseded. Amounts recalculate from actual monthly income. Fixed amounts apply to the selected month only. Allocation uses integer minor units and distributes leftover cents by largest fractional share with category ID as a stable tie breaker.

Carry-forward defaults to disabled. Enabling it on a month's plan carries positive unused base allocation into the next month in the same currency. Previously carried amounts expire after that month. Historical edits recalculate carry-forward. Remaining monthly budget subtracts all expenses, including categories without an allocation. Projected spending is an estimate using elapsed days. Budget alerts appear at the configured threshold, at 100 percent and over budget.

Demo data is created only by choosing تجربة بيانات تجريبية on an empty dashboard. The banner and transaction rows label it as demo. Its removal action deletes only this user's demo rows and duplicates of those rows. No recurring transaction or savings-goal controls are displayed in Phase 5. Those services follow in their scheduled phases.

### Manual verification

1. Register a fresh test user. Verify their email using the development link from docker compose logs -f api, then sign in.
2. Select USD, continue and enter salary 1000. Continue to the budget step. Change food from 25 to 24 percent and continue. Check that the server reports a 99-percent total while preserving the form.
3. Restore food to 25, continue, create an account with opening balance 0 and save. Check dashboard income and balance are both 1000.00 USD and the monthly budget totals 1000.00 USD.
4. Add a 200.00 USD food expense using that account. Check balance and savings are 800.00 USD, savings rate is 80 percent and the food budget warning appears at 80 percent.
5. Open إدارة الميزانية. Change to fixed amounts, enter 150 for food, leave other amount fields blank, enable carry-forward and save. Check the food row says تجاوزت الميزانية and shows -50.00 remaining. Reload and verify it persists.
6. Select February 2024 and verify the period is empty. Switch to EUR and verify USD amounts are excluded. Return to the current month and USD to see your original records.
7. Open the app at 360px width. Verify navigation wraps, cards fit the screen and budget forms remain usable. Open a dialog, use Tab to navigate inside it and Escape to close it.
8. With a second new user, skip setup and choose تجربة بيانات تجريبية. Verify the banner and labelled transactions. Choose حذف البيانات التجريبية and confirm the empty state returns.

### Automated verification

Run these commands from the project root. Tests start their own isolated temporary database and never use the application's MongoDB URI.

```powershell
$env:MONGOMS_SYSTEM_BINARY='C:\Program Files\MongoDB\Server\8.2\bin\mongod.exe'
npm test
npm run test:e2e
npm run typecheck
npm run lint
npm run format:check
npm run build
```

The binary override above uses the MongoDB executable installed on this PC. On another machine omit the override to let the test runner download its configured test binary.

### Phase 5 API

All routes require the existing authentication cookies. Writes require Origin and X-CSRF-Token headers.

| Method and route                 | Request and result                                                                                                                                                                                              |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET /api/v1/dashboard            | month YYYY-MM, currency and optional IANA timezone query. Returns income, expenses, balance, savings, comparison, category budget progress and insights                                                         |
| GET /api/v1/budgets              | Same period query. Returns the effective plan and calculated progress                                                                                                                                           |
| PUT /api/v1/budgets              | month, currency, timezone, mode percentage or fixed, revision from GET (null for a new plan), carryForward and items. Each item has categoryId, alertPercent, and percent or decimal-string amount. Returns 204 |
| POST /api/v1/onboarding/validate | Validates currency and income or a percentage items array. Returns 204 or a friendly validation error                                                                                                           |
| POST /api/v1/onboarding          | currency, optional timezone, income, account and percentage items. Requires UUID Idempotency-Key. Returns 204                                                                                                   |
| POST /api/v1/demo                | currency and optional timezone. Creates labelled demo transactions only in an empty ledger. Returns 204                                                                                                         |
| DELETE /api/v1/demo              | Removes the authenticated user's demo transactions and their duplicates. Returns 204                                                                                                                            |

Stale revisions and conflicting setup replays return 409. Invalid amounts, dates, timezone or percentage totals return 400. Foreign or missing categories return 404.

## Phase 6 reports

Start the existing stack with `docker compose up --build -d`, then sign in and open التقارير (`/reports`) or الرسوم البيانية (`/charts`) from the navigation. Both pages show the same reports and charts. Select a currency and a daily, weekly, monthly, yearly or custom date range. Dates are inclusive; custom ranges are limited to 3,660 days. The comparison covers the immediately preceding period with the same number of calendar days. Reports include income and expenses only, excluding transfers and opening balances, and never combine currencies. A missing comparison denominator or income produces an unavailable percentage.

Category and account breakdowns retain historical labels, including archived categories. Click a category to open filtered transactions. Weekly spending groups Saturday through Friday, clipping the first and last weeks to the selected range. Budget-versus-actual covers configured complete calendar months only: partial months are omitted, and the budget includes applicable carry-forward. Daily and cumulative series include every day, including days without spending.

To verify, create an income and expenses on both ends of a date range, including expenses in two categories and another currency. Open reports and check the totals and four charts: spending by category, daily spending, monthly income versus expenses, and budget versus actual spending. Follow a category link and check the prior-period comparison. Select a full month with a saved budget to compare its allocation and spending; select part of that month to confirm it is omitted from the budget chart. Check an empty period and a narrow mobile viewport.

The authenticated API is `GET /api/v1/reports?from=YYYY-MM-DD&to=YYYY-MM-DD&currency=USD`. Its amounts are decimal strings in the selected currency. Run `npm test`, `npm run test:e2e`, `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm run build` from the project root. On this PC, set `$env:MONGOMS_SYSTEM_BINARY='C:\Program Files\MongoDB\Server\8.2\bin\mongod.exe'` first for isolated database tests.

## Phase 7 recurring income and expenses

Open the recurring transactions page after signing in to create income or expense schedules. Set an amount, currency, account, category, frequency, start date, optional end date and IANA time zone. Daily, weekly, monthly and yearly rules are supported. The end date is inclusive. Monthly rules keep the original day where possible and otherwise use the last day of the month; yearly rules starting on February 29 use February 28 in non-leap years and return to February 29 in leap years. Generated ledger entries retain their scheduled date and are labelled recurring.

The API starts its scheduler after database startup and checks at least once per minute, so leaving the service running also provides the daily production run. When the service restarts it catches up missed occurrences of active schedules, in batches of up to 1,000 per rule per pass. Each occurrence and its next date are committed atomically with a unique schedule-and-date marker, including across multiple API instances. Deleting a generated entry does not recreate it. Existing transactions are never converted into schedules. Pausing stops postings; resuming skips dates during the pause and schedules the first occurrence on or after today in the rule's time zone. Edits apply from today onward and do not change posted entries. Cancelled rules cannot be resumed. If an account or category is no longer usable, that rule is marked blocked and other rules continue; edit the rule to select a usable reference. Editing a blocked rule skips its older unposted dates.

For a daily production deployment, run the API as a continuously supervised service (`npm start -w backend` after `npm run build`) connected to a MongoDB replica set. Its built-in scheduler runs automatically; no external cron is required. Ensure all replicas use the same MongoDB database and keep the service running or restart it to catch up. No scheduler runs merely by creating the Express app in tests.

Authenticated API routes use the existing CSRF protection. `GET /api/v1/recurring` lists rules; `GET /api/v1/recurring/upcoming?timezone=Asia%2FDamascus` returns unblocked active rules due today through the next 30 days. `POST /api/v1/recurring` requires a UUID `Idempotency-Key` and creates a rule with `type`, decimal-string `amount`, `currency`, `categoryId`, nullable `accountId`, `note`, `frequency`, `startDate`, nullable `endDate`, `timezone`, and income `source`. Retry the same request with the same key; a different payload with that key returns 409. `PUT /api/v1/recurring/:id` takes `{version,data}`. `POST /api/v1/recurring/:id/pause`, `/resume`, and `/cancel` each take `{version}`. `POST /api/v1/recurring/process` processes only the signed-in user's due schedules and returns posted and blocked counts. Rules expose `nextRunDate`, `status`, `blocked` and `version`.

To verify with an isolated test account, create a short recurring rule and check the upcoming list. Process due rules, verify the generated transaction and account balance, then process again and confirm no duplicate. Pause and resume a rule, edit its amount for future occurrences, and cancel it. Run `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm run build`; on this PC set `$env:MONGOMS_SYSTEM_BINARY='C:\Program Files\MongoDB\Server\8.2\bin\mongod.exe'` before running the isolated database tests.

## Phase 8 savings goals and debt register

Open الأهداف or الديون after signing in. For a savings goal, first create a savings-type account in الحسابات in the desired currency, then select it as the goal destination. Deposits move funds from a different active account of that currency into the savings account; withdrawals reverse the transfer and remain in contribution history. Savings transfers affect both account balances while leaving total money, dashboard income, expenses and reports unchanged. Direct edits or deletion of goal-linked transfers are blocked; use a withdrawal to reverse a contribution. A goal-linked savings account cannot be deleted, archived or changed to another account type.

Progress compares net contributions with the target. The daily amount divides the remaining amount by the calendar days from today through the target date, inclusive. The monthly amount divides by the calendar months from the current month through the target month, inclusive. Both round up to the smallest currency unit; after a deadline, the whole remaining amount is shown for one day or month. No deadline means no daily or monthly estimate. Dates and debt overdue status use the browser's time zone when supplied. Contributions and debt payments cannot be dated after today in that time zone.

The debt register tracks money owed or owing and its payment history separately from the ledger. Recording a payment does not change any account balance or automatically add income or expense; record any actual cash movement separately. Partial payments reduce the remaining amount. An overpayment requires explicit confirmation against the displayed debt version; its full amount remains in history and the remaining balance is zero. Once payments exist, the debt direction cannot change and its original amount cannot be reduced below payments in a way that creates or increases an overpayment.

Authenticated endpoints: `GET, POST /api/v1/goals`, `PUT /api/v1/goals/:id`, `POST /api/v1/goals/:id/status`, `GET, POST /api/v1/goals/:id/contributions`; and `GET, POST /api/v1/debts`, `PUT /api/v1/debts/:id`, `GET, POST /api/v1/debts/:id/payments`. Create and contribution/payment POST requests require a UUID `Idempotency-Key`; retry a request with the same key and payload. Goal/debt list and create/edit/status routes accept `timezone` as an IANA query parameter, defaulting to UTC. Contribution and payment bodies accept `timezone`, also defaulting to UTC. Edits and status changes require the current `version`. Confirmed overpayment includes the current debt `version`; a stale confirmation returns 409. Financial amounts are decimal strings and each goal/debt retains its currency.

Verify using a separate test user: create two USD accounts, one of type savings, and a USD goal. Deposit 30, withdraw 10, and confirm account balances changed by opposite amounts, the total stayed the same, and both transfers remain in history. Check a partial debt payment and reject an unconfirmed overpayment before confirming it. Run `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm run build`. On this PC set `$env:MONGOMS_SYSTEM_BINARY='C:\Program Files\MongoDB\Server\8.2\bin\mongod.exe'` before running the isolated database tests.

## Phase 9 receipts, CSV import and exports

Expense receipts are private, limited to one JPG, PNG, WebP or PDF per expense and 5 MB. The authenticated owner can upload, replace, open and delete a receipt. The server validates the filename extension and file signature, and receipt operations use transaction versions. In development, set `RECEIPTS_DIR` to a private writable directory outside the served web root. Docker Compose uses the private `receipt-data` volume; back it up alongside MongoDB because MongoDB stores only metadata and the receipt URL, not the file. Restrict filesystem access and protect backups.

For a single production API instance, use a private persistent disk and an existing writable absolute `RECEIPTS_DIR`. Set `NODE_ENV=production` explicitly before the first startup; it otherwise defaults to development, including different cleanup behavior. Verify the disk is mounted and paired with the intended database before startup. Production does not automatically reap orphan receipt files. For scaling across instances, replace the local adapter with private object storage and retain owner authorization, safe replacement and deletion, and coordinated backups. See [the production deployment checklist](DEPLOYMENT.md) for configuration, cleanup and recovery details.

The import dialog accepts UTF-8 CSV with a header row, up to 1,000 data rows, and allows mapping each field to a column. The sample uses `type,amount,currency,date,categoryId,accountId,source,note,fromAccountId,toAccountId`. Types are `income`, `expense`, or `transfer`; dates are `YYYY-MM-DD`, amounts are unsigned decimal strings, and IDs must belong to the signed-in user. Income requires a source (`salary`, `freelance`, `business`, `gift`, `investment_return`, or `other`); transfers require both account IDs. Preview flags invalid and duplicate rows before import. Valid rows are imported while duplicates and invalid rows are reported. The client keeps the same UUID idempotency key when retrying an identical submission; reuse with different content is rejected. Imports and uploads are rate-limited.

History exports include every transaction matching the current filters, as UTF-8 CSV with a BOM. Monthly PDF reports use one selected currency and embed an Arabic font. The personal-data JSON export is scoped to the signed-in user; it is a personal data export, not a database backup. Integer monetary fields in supporting records are decimal strings in minor units; exported transactions use decimal strings in their own currencies.

To verify with isolated test users, attach, replace, open and remove a receipt from an expense, then import a sample containing valid, duplicate and invalid rows and inspect preview and final counts. Filter the history and export CSV, download a monthly PDF and personal data JSON, and repeat at 360px width. Run the repository checks with the isolated MongoDB replica-set fixture described above; never point tests at the live database.

### Settings and in-app reminders

Settings are available at `/api/v1/settings`. Email is displayed read-only; changing a verified address requires a separate verification flow. The preferred currency changes display preference only and does not convert existing amounts. The default account must belong to the signed-in user and be active. The week start controls dashboard and report weeks. The budget carry-forward preference supplies the default for a new plan; saved plans retain their own setting.

In-app reminders are generated on `POST /api/v1/notifications/sync` and listed at `GET /api/v1/notifications`. A `PATCH /api/v1/notifications/:id` body of `{ "read": true }` or `{ "read": false }` changes read state. Budget alerts are deduplicated by category, currency, month, and threshold (80% and over 100% separately). Upcoming unpaid debts, active unblocked recurring expenses, and incomplete active savings goals are considered within seven days, using the saved timezone, the optional IANA `timezone` in the sync request, or UTC in that order. Reminder preferences control generation; no email or browser push is sent. All routes require the existing authenticated session, and state-changing requests require CSRF protection.

## Backup and recovery

A personal JSON export is not a database backup: it omits operational records and does not contain receipt files. Keep a matched database dump and receipt archive, plus the application version and configuration needed to run them. Protect both archives as sensitive financial data, encrypt them at rest and in transit, and store them separately from the running system. Preserve secrets such as `AUTH_SECRET` securely; do not put `.env` in the backup archive. Schedule backups, retain multiple dated copies, and regularly test recovery with non-production data.

### Docker Compose backup (PowerShell)

These commands apply to the default local Compose database and receipt volume. They briefly stop the API and web client, including its recurring scheduler, so MongoDB and receipt files cannot change between the two copies. Ensure no other writers access the database or receipt volume. Start MongoDB first and wait for it to become healthy. Choose a new, private directory outside the project for each backup. The `mongodump` archive includes collections and indexes for `expense_tracker`.

```powershell
$PSNativeCommandUseErrorActionPreference = $true
$trackerBackup = 'C:\tracker-backups\2026-12-15'
New-Item -ItemType Directory -Path $trackerBackup -ErrorAction Stop | Out-Null
$trackerBackup = (Resolve-Path -LiteralPath $trackerBackup).Path
docker compose stop web api
docker compose exec -T mongo mongodump --db expense_tracker --archive=/tmp/tracker-backup.archive
docker compose cp mongo:/tmp/tracker-backup.archive "$trackerBackup\database.archive"
docker compose exec -T mongo rm /tmp/tracker-backup.archive
docker compose run --rm --no-deps -v "${trackerBackup}:/backup" api tar -C /app/receipt-data -cf /backup/receipts.tar .
docker compose up -d api web
```

Check every command succeeds before proceeding. If a backup fails, restart the stopped services with `docker compose up -d api web`, discard the incomplete pair, and repeat from a new empty directory. MongoDB must remain running while dumping. If external writers cannot be stopped, this procedure cannot guarantee a consistent pair; use a coordinated snapshot and a receipt versioning strategy instead.

### Practice restore into a separate Compose project

The following restores into **new, empty volumes** belonging to the `tracker-restore` project. Never substitute the live Compose project name or add `--drop` against a live database. Run from the project directory with a test backup and Docker running. Use a project name that has never been used; inspect `docker volume ls` first. The target API is deliberately not started, so the live ports and scheduler are untouched.

```powershell
$PSNativeCommandUseErrorActionPreference = $true
$trackerBackup = (Resolve-Path -LiteralPath 'C:\tracker-backups\test-copy').Path
docker compose -p tracker-restore up -d --wait mongo
docker compose -p tracker-restore build api
docker compose -p tracker-restore ps
docker compose -p tracker-restore cp "$trackerBackup\database.archive" mongo:/tmp/tracker-backup.archive
docker compose -p tracker-restore exec -T mongo mongorestore --archive=/tmp/tracker-backup.archive --nsInclude='expense_tracker.*'
docker compose -p tracker-restore exec -T mongo rm /tmp/tracker-backup.archive
docker compose -p tracker-restore run --rm --no-deps -v "${trackerBackup}:/backup:ro" api tar -C /app/receipt-data -xf /backup/receipts.tar
docker compose -p tracker-restore exec -T mongo mongosh expense_tracker --quiet --eval 'db.getCollectionNames()'
docker compose -p tracker-restore run --rm --no-deps api sh -c 'find /app/receipt-data -type f | wc -l'
```

Compare collection counts, representative records, indexes and receipt files with the source test data; verify receipt contents and application behavior in an isolated environment before treating the backup as usable. The archive and target volumes contain private data. Remove the temporary project only after verifying its exact name and that its volumes contain no needed data; `docker compose -p tracker-restore down -v` deletes those target volumes. Production recovery requires a planned outage and a verified, matched pair; do not overwrite the only copy of a database or receipt store.

### Atlas

For Atlas, choose and verify a backup strategy available on the cluster tier, retention and recovery window. [Atlas backup and restore documentation](https://www.mongodb.com/docs/atlas/backup-restore-cluster/) describes snapshots, restore targets and tier limitations. Restore a snapshot to a separate test cluster and validate it before using it for disaster recovery. Alternatively, install [MongoDB Database Tools](https://www.mongodb.com/docs/database-tools/installation/) and use `mongodump` and `mongorestore` with the appropriate access controls and a distinct test destination. Do not expose credentials in shell history or command arguments. Stop all writers for a paired database and receipt backup, including every API scheduler instance. Atlas snapshots do not include the separate receipt storage: preserve a matching copy independently. A snapshot taken while receipt writes continue is not by itself a consistent paired backup.

### Investigating slow queries

On a non-production copy, run the relevant read query with `explain("executionStats")` in `mongosh`. Compare `totalDocsExamined`, `totalKeysExamined`, `nReturned`, execution time and the winning plan; a large examined-to-returned ratio or collection scan can indicate a missing or unsuitable index. Check existing indexes first with `db.<collection>.getIndexes()` and test a candidate against representative data. Avoid logging personal records, and assess write and storage costs before adding indexes. Production profiling can expose query data and add overhead, so follow the database operator's procedures.

### Development API reference

When NODE_ENV is development, open http://localhost:3000/api/v1/docs/ for the Swagger UI, or http://localhost:3000/api/v1/docs/openapi.json for its OpenAPI document. These routes return 404 in test and production. The document inventories the routes and uses the server validators for many request schemas; response schemas and some endpoint details are incomplete. Use the route descriptions above and server validators when integrating. Sign in with the same browser origin and obtain a CSRF token before trying writes; secure cookies require localhost or HTTPS. The reference does not contain application secrets.

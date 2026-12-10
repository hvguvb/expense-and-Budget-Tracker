# Expense and Budget Tracker

## Phases 1 through 4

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
5. Search for the expense note, open **عرض**, then edit, duplicate or delete it. Select multiple rows to change their category or delete them together. A bulk category change requires records of the same income/expense type.
6. Try deleting كتب while the original expense still uses it. It becomes archived. You can still read the historical transaction. Edit the category to restore it.
7. To stop the stack while preserving the database volume, run `docker compose down`.

For native development, use the replica-set instructions above and `npm run dev`. The backend requires transactions for edits involving multiple documents.

### Financial rules

All account balances are computed on the server from opening balances, signed income/expense amounts and both sides of transfers. An income or expense can have no account. The account summary includes a separate unassigned net amount and includes it in that currency's total. Archived accounts stay in historical balances. Account currency is immutable. Negative opening balances are supported, and the ledger permits an overdrawn account.

A transfer is one ledger document with two distinct accounts of the same currency. MongoDB discriminators identify Income, Expense and Transfer in the transactions collection. Money is stored as BSON long. Aggregation uses exact decimal arithmetic for sums and returns display strings. Entered dates use YYYY-MM-DD. Cross-currency transfers require exchange-rate support and are rejected. Income supports multiple sources; Phase 4 entries are recorded individually. Default categories are Arabic, private to each user, and initialized once. Custom categories can be renamed, reordered, archived or restored. Deleting an unused custom category removes it; deleting a used category archives it.

### Versioned finance API

All routes below start with /api/v1. Use the Phase 3 cookies, Origin and X-CSRF-Token header on every write. POST /finance/init provisions the category catalog idempotently when opening the workspace.

| Routes                             | Operation                                                                                             |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------- |
| GET, POST /accounts                | Read account balances and currency totals; create with name, type, currency, openingBalance and color |
| PUT /accounts/:id                  | Update name, type, openingBalance, color and isArchived with version                                  |
| GET, POST /categories              | Read catalog; create with type, nameArabic, color and icon                                            |
| PUT, DELETE /categories/:id        | Edit nameArabic, color, icon and isArchived with version; delete/archive with version                 |
| POST /categories/reorder           | items containing id and version in desired order; preserves other categories' slots                   |
| GET, POST /transactions            | List or create an income, expense or transfer                                                         |
| GET, PUT, DELETE /transactions/:id | Detail; replace with {version,data}; remove with {version}                                            |
| /income, /expenses, /transfers     | Type-specific list, create, detail, edit and delete using the same conventions                        |
| POST /transactions/:id/duplicate   | Create a copy from the stored entry                                                                   |
| POST /transactions/bulk            | {action:"delete",items} or {action:"categorize",categoryId,items}; each item has id and version       |

Entry creation and duplication require a UUID Idempotency-Key header. After a network failure, retry with the same key and payload. A conflicting payload returns 409. Replaying a deleted entry's creation returns 410. Income and expense writes take an amount as decimal text, currency, date, categoryId, optional accountId and note. Income also takes source (salary, freelance, business, gift, investment_return or other). Transfers take fromAccountId and toAccountId. On the unified route include type. Revisions protect edits, deletion and bulk writes. Writes touching related records use a MongoDB transaction and an owner-scoped write lock to keep reference checks consistent.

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

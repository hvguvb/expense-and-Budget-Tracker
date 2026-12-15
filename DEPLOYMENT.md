# Production deployment checklist

This deployment uses an Atlas replica set, one always-on Render API instance with a private persistent disk, and a Vercel client. It is a deployment plan, not evidence that these services have been provisioned. Provider plans and settings can change; verify them before creating paid resources.

## Prepare

- Select the GitHub commit and run `npm ci`, `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`, `npm run build`, and the browser tests against an isolated test database. Never point tests at production.
- Choose the final HTTPS Vercel origin, a verified SMTP sender and a backup and recovery policy. Do not commit credentials or paste them into logs or tickets.
- Provision an Atlas cluster supporting transactions. Create a database user limited to the application's database, including permission to create its collections and indexes. Include the database name in the connection URI. Permit the Render service's actual outbound addresses or a suitable private connection in the Atlas network access list; see [Atlas network access](https://www.mongodb.com/docs/atlas/security/ip-access-list/). Avoid unrestricted access where possible.

## Render API

Create a Node web service from the repository root, with Node 22.19 or newer. Use the following commands:

```text
Build: npm ci --include=dev && npm run build -w backend
Start: npm start -w backend
Health check: /api/v1/health
```

Set the following as service environment variables. Store secrets in the provider's secret settings, not in the repository. Render supplies `PORT`.

| Variable                                                        | Value                                                                                                 |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                                      | `production`                                                                                          |
| `CLIENT_URL`                                                    | Exact final HTTPS client origin, without a path or trailing slash                                     |
| `MONGODB_URI`                                                   | Private Atlas connection URI including the database name                                              |
| `AUTH_SECRET`                                                   | Stable random 32-byte value encoded as 64 hexadecimal characters; retain across restarts              |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | SMTP provider settings and verified sender. Port 465 uses implicit TLS; other ports require STARTTLS. |
| `RECEIPTS_DIR`                                                  | Absolute path inside the private persistent disk mount, writable by the service                       |

Attach a persistent disk before accepting receipt uploads and run exactly one instance. `RECEIPTS_DIR` must already exist and be readable and writable at startup. The application stores receipt files locally; metadata in Atlas does not contain the file. Only files under the mount persist, and a Render disk is accessible to one service instance. See [Render persistent disks](https://render.com/docs/disks). Confirm the selected plan supports an always-on service and persistent disk. If the disk is lost, restored separately, or omitted, receipt metadata and files can diverge. For horizontal scaling, first replace this adapter with private object storage, keep owner authorization on every operation, and design replacement, deletion, orphan cleanup, and coordinated backup/restore.

The API checks MongoDB connectivity and transaction support and creates indexes before listening. `/api/v1/health` reports process liveness; `/api/v1/ready` checks MongoDB and returns 503 when unavailable. Monitor readiness separately. The API's recurring scheduler runs on startup and every minute; due-account cleanup runs on startup and hourly. Keep the instance running for timely execution. On restart it processes due work; no separate daily cron is required. Alert on scheduler/cleanup errors and service downtime. Request logs omit query strings and bodies; avoid adding sensitive records or secrets to logs.

Production does not automatically reap orphan receipt files. Normal deletion workflows still remove their own files, but abandoned files can accumulate; monitor disk capacity. Reconcile files offline against the confirmed matching database and protected backups before removing anything. Before every start, verify that the dedicated disk is mounted and paired with the intended database: startup cleanup can process pending deletions. During recovery, stop the API, restore the matched database and receipt archive, and verify the mount, database and receipt keys before restarting. An empty or wrong mount can otherwise lead to lost files or cleared deletion work.

Production trusts one proxy hop, the Render edge. Requests rewritten through Vercel therefore share rate-limit buckets by Vercel edge address rather than reliably identifying individual users. Counters are also per process. Configure appropriate Vercel edge protections before public deployment and review the proxy and shared rate-limiter design before scaling. Do not blindly trust more forwarded hops: the Render hostname is directly accessible.

## Vercel client and routing

Import the repository, build from its root using `npm ci && npm run build -w client`, and publish `client/dist`. Configure an external rewrite from `/api/:path*` to `https://<actual-render-host>/api/:path*` before the SPA fallback to `/index.html`; use the real service hostname. Verify the provider's current routing syntax and order with [Vercel rewrites](https://vercel.com/docs/routing/rewrites). Do not let the SPA fallback serve API paths. Set the API's `CLIENT_URL` to the exact production Vercel origin and redeploy the API after changes.

The browser uses relative API URLs through this rewrite, so cookies remain on the client origin. Authentication uses Secure, HttpOnly, SameSite=Lax, `__Host-` cookies. Writes require the exact `CLIENT_URL` Origin and the CSRF token returned by the API. Preview domains and a direct cross-origin API URL will not automatically satisfy this configuration; use a separate isolated environment and matching `CLIENT_URL` for preview testing.

## Verify before accepting real data

1. Confirm `/api/v1/health` and `/api/v1/ready` through the public client origin return JSON and the latter is ready. Confirm a direct SPA route loads after refresh and that unknown API paths are not rewritten to HTML.
2. With a disposable account, register, receive the verification email, verify, log in, refresh, log out and reset the password. Check that cookies are Secure, HttpOnly and host-only, and a write lacking the CSRF token or correct Origin is rejected.
3. Create representative records, upload a receipt, redeploy or restart the API and confirm the receipt remains readable only to its owner. Check recurring processing and alerting using test data.
4. Schedule protected backups of both Atlas and the receipt disk, keeping a matched pair. Test restoration into an isolated environment and verify files and records together. See the README backup and recovery section. Record the deployed commit and retain a rollback plan.

Never call the deployment complete until the live service, email, persistence, authorization, monitoring and restore procedure have actually been verified.

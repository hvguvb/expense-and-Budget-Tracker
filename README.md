# Expense and Budget Tracker

An Arabic-language personal finance app for tracking income, expenses, budgets, and financial goals. Built with React, Express, TypeScript, and MongoDB.

## Features

- Track accounts, income, expenses, and transfers across multiple currencies.
- Plan budgets and explore reports and charts.
- Schedule recurring transactions and manage savings goals and debts.
- Attach receipts, import transactions from CSV, and export reports and data.
- Secure accounts with email verification, password reset, and session management.

## Get started

You need [Node.js 22.19 or newer](https://nodejs.org/) and [Docker Desktop](https://www.docker.com/products/docker-desktop/) running with Linux containers.

```bash
npm ci
npm run setup:auth
docker compose up --build -d
```

Open [http://localhost:5173](http://localhost:5173). To verify a new account during development, find the verification link in the API logs:

```bash
docker compose logs -f api
```

Stop the app with `docker compose down`. The database and receipt volumes persist between runs.

## Development

For local development without the application containers, start a MongoDB replica set, configure `backend/.env`, then run `npm run dev`. The app runs at [http://localhost:5173](http://localhost:5173). The development API reference is available at [http://localhost:3000/api/v1/docs/](http://localhost:3000/api/v1/docs/).

```bash
npm run lint
npm run format:check
npm run typecheck
npm test
npm run build
```

See the [development guide](DEVELOPMENT.md) for detailed setup, API behavior, testing, and backup instructions, and the [deployment guide](DEPLOYMENT.md) for production configuration.

# Transaction Management Service

Backend service for account transactions — built as part of the Credence Analytics technical assessment.

## What's included

- **Part A** — REST APIs (create, list, account summary)
- **Part B** — SQL queries + optimization notes ([docs/part-b-sql-challenge.md](docs/part-b-sql-challenge.md))
- **Part C** — Race condition debugging writeup ([docs/part-c-debugging.md](docs/part-c-debugging.md))
- **Part D** — AI-assisted development log ([docs/part-d-ai-assisted.md](docs/part-d-ai-assisted.md))
- **Part E** — Performance & design notes ([docs/part-e-performance-design.md](docs/part-e-performance-design.md))
- **Bonus** — BullMQ worker + Kafka event pipeline ([docs/architecture.md](docs/architecture.md))

## Prerequisites

- Node.js 20+
- Docker & Docker Compose

## Quick start

```bash
# 1. Start infrastructure
docker compose up -d postgres redis kafka zookeeper

# 2. Install deps and configure
npm install
cp .env.example .env

# 3. Set up database
npm run migrate
npm run seed

# 4. Run the API (in one terminal)
npm run dev

# 5. Optional — async pipeline (separate terminals)
npm run worker
npm run consumer
```

Or run everything via Docker:

```bash
docker compose up -d
docker compose exec api npm run migrate
docker compose exec api npm run seed
```

API available at `http://localhost:3000`

## API examples

**Create transaction**

```bash
curl -X POST http://localhost:3000/api/v1/transactions \
  -H "Content-Type: application/json" \
  -d '{"accountId": 101, "amount": 5000, "transactionType": "DEBIT"}'
```

Response:

```json
{ "transactionId": 121, "status": "SUCCESS", "updatedBalance": 5000 }
```

**List transactions**

```bash
curl "http://localhost:3000/api/v1/transactions?accountId=101&page=1&limit=10&sortBy=amount&sortOrder=desc"
```

**Account summary**

```bash
curl http://localhost:3000/api/v1/accounts/101/summary
```

Response:

```json
{
  "accountId": 101,
  "currentBalance": 10000,
  "totalCredit": 50000,
  "totalDebit": 40000,
  "transactionCount": 120
}
```

**Async transaction (bonus)**

```bash
curl -X POST "http://localhost:3000/api/v1/transactions?async=true" \
  -H "Content-Type: application/json" \
  -d '{"accountId": 101, "amount": 1000, "transactionType": "CREDIT"}'
```

## Postman / OpenAPI

Import [`docs/postman-collection.json`](docs/postman-collection.json) into Postman.

OpenAPI spec: [`docs/openapi.yaml`](docs/openapi.yaml)

## Project structure

```
src/           Application code
database/      Schema, migrations, seeds, SQL queries
docs/          Assessment deliverables + API docs
scripts/       Migrate, seed, race condition demo
```

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start API with hot reload |
| `npm run worker` | Start BullMQ transaction worker |
| `npm run consumer` | Start Kafka event consumer |
| `npm run migrate` | Apply database schema |
| `npm run seed` | Load sample data (account 101) |
| `npm run demo:race` | Demo race condition (Part C) |

## Known limitations

- No authentication (out of scope for assessment)
- Idempotency keys stored indefinitely — would add TTL cleanup in production
- Kafka consumer just logs events — placeholder for downstream services
- Single-region, no read replicas wired up (documented in Part E)

## Database schema

```
accounts(account_id, account_name, balance, status, created_at)
transactions(transaction_id, account_id, amount, transaction_type, status, created_at)
idempotency_keys(idempotency_key, response_body, status_code, created_at)
```

See [`database/schema.sql`](database/schema.sql) for full DDL.

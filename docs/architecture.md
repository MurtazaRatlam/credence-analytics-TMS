# Architecture — Bonus Pipeline

## Overview

The bonus requirement implements an event-driven transaction pipeline:

```
Client → API → Redis Queue → Worker → PostgreSQL
                              ↓
                           Kafka → Consumer(s)
```

## Components

| Service | Role | Port |
|---------|------|------|
| `api` | HTTP endpoints, enqueue async jobs | 3000 |
| `worker` | Process pending transactions, publish events | — |
| `consumer` | Audit/log completed transactions from Kafka | — |
| `postgres` | Primary data store | 5432 |
| `redis` | BullMQ job queue + summary cache | 6379 |
| `kafka` | Event bus for downstream services | 9092 |
| `zookeeper` | Kafka coordination | 2181 |

## Async Transaction Flow

```mermaid
sequenceDiagram
    participant Client
    participant API
    participant Redis as Redis/BullMQ
    participant Worker
    participant DB as PostgreSQL
    participant Kafka
    participant Consumer

    Client->>API: POST /transactions?async=true
    API->>DB: INSERT transaction (PENDING)
    API->>Redis: Enqueue job
    API-->>Client: 202 { transactionId, status: PENDING }

    Worker->>Redis: Pick up job
    Worker->>DB: BEGIN + SELECT FOR UPDATE
    Worker->>DB: Update balance, mark SUCCESS
    Worker->>DB: COMMIT
    Worker->>Kafka: Publish transaction.completed
    Worker->>Redis: Invalidate summary cache

    Consumer->>Kafka: Subscribe transaction.completed
    Consumer->>Consumer: Log / audit / notify
```

## Event Schema

Topic: `transaction.completed`

```json
{
  "eventType": "transaction.completed",
  "transactionId": 42,
  "accountId": 101,
  "amount": 5000,
  "transactionType": "DEBIT",
  "updatedBalance": 10000,
  "timestamp": "2026-06-16T10:00:00.000Z"
}
```

Downstream consumers (not implemented) could handle:
- Email/SMS notifications
- Fraud detection scoring
- Data warehouse ETL
- Account statement generation

## Running the Full Stack

```bash
docker compose up -d
npm install
cp .env.example .env
npm run migrate
npm run seed

# API, worker, and consumer start via docker compose
# Or run locally against docker infra:
npm run dev        # API
npm run worker     # Worker
npm run consumer   # Kafka consumer
```

## Sync vs Async Entry Points

| Mode | Trigger | Response |
|------|---------|----------|
| Sync | Default POST | 201, status=SUCCESS, updatedBalance |
| Async | `?async=true` or header `X-Process-Async: true` | 202, status=PENDING |

Both paths support `Idempotency-Key` header.

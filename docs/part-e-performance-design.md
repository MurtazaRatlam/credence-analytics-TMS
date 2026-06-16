# Part E — Performance & Design

## Database Indexing Strategy

Indexes are defined in [`database/schema.sql`](../database/schema.sql) and explained in [Part B](part-b-sql-challenge.md).

| Index | Purpose |
|-------|---------|
| `(account_id, created_at DESC)` | Transaction listing filtered by account, sorted by date |
| `(transaction_type, status)` | Reporting queries grouping by type/status |
| `(account_id, status)` | Summary aggregation + failure lookups per account |
| `(status, created_at) WHERE PENDING` | Worker polling for pending jobs |

At current scale (< 10k rows) these are forward-looking. I'd monitor `pg_stat_user_indexes` before adding more — unused indexes slow writes.

---

## Caching Approach

Account summary is cached in Redis with a 60-second TTL:

```
Key:    account:summary:{accountId}
TTL:    60 seconds
Invalidate on: new transaction (sync or async completion)
```

**Why cache summary and not balance?** Summary requires aggregation over all transactions — expensive on accounts with long history. Raw balance is a single row read, not worth caching.

**Fallback:** If Redis is down, the API skips cache and hits Postgres directly. Cache is an optimization, not a correctness requirement.

---

## Idempotency Handling

Clients send `Idempotency-Key: <uuid>` header on `POST /transactions`.

Flow:

1. Middleware checks `idempotency_keys` table for existing key
2. If found → return stored response immediately (same status code + body)
3. If not → process transaction, store response on success

The key has a unique constraint — concurrent duplicate requests race to insert, loser gets the winner's response on retry.

**Scope:** Only create transaction. Listing and summary are safe to repeat (GET semantics).

**Production addition:** TTL cleanup job for old keys (e.g. 24h retention). Not implemented here to keep scope small.

---

## Queue / Worker Architecture

```
POST /transactions?async=true
    → INSERT pending row
    → BullMQ job enqueued
    → 202 Accepted

Worker (BullMQ)
    → SELECT FOR UPDATE on account
    → Update balance + mark SUCCESS
    → Publish Kafka event
    → Retry 3x with exponential backoff on failure
```

| Setting | Value | Rationale |
|---------|-------|-----------|
| Queue backend | Redis | Already needed for caching, low ops overhead |
| Concurrency | 5 | Balance throughput vs DB connection usage |
| Max retries | 3 | Transient failures recover; permanent ones go FAILED |
| Backoff | Exponential 1s base | Avoid hammering DB during outage |

**TODO in code:** Dead-letter queue for jobs that exhaust retries. Marked in worker file.

---

## Sync vs Async — When to Use Which

| | Sync (default) | Async (`?async=true`) |
|--|----------------|----------------------|
| Response | 201 + final balance | 202 + PENDING |
| Latency | ~50ms (DB bound) | ~10ms (enqueue only) |
| Use case | User-facing transfers needing immediate confirmation | Bulk imports, batch payroll, high-throughput ingestion |
| Failure visibility | Immediate 409/404 | Poll transaction status or consume Kafka event |
| Idempotency | Supported | Supported |

For the assessment APIs, sync is the default because the spec expects `status=SUCCESS` in the create response.

---

## Horizontal Scaling

```mermaid
flowchart TB
    LB[Load Balancer]
    API1[API Instance 1]
    API2[API Instance 2]
    PG[(PostgreSQL Primary)]
    PG_R[(Read Replica)]
    Redis[(Redis)]
    W1[Worker 1]
    W2[Worker 2]
    Kafka[Kafka Cluster]
    C1[Consumer Group Member 1]
    C2[Consumer Group Member 2]

    LB --> API1
    LB --> API2
    API1 --> PG
    API2 --> PG
    API1 --> Redis
    API2 --> Redis
    W1 --> PG
    W2 --> PG
    W1 --> Redis
    W2 --> Redis
    W1 --> Kafka
    W2 --> Kafka
    Kafka --> C1
    Kafka --> C2
    API1 -.-> PG_R
    API2 -.-> PG_R
```

**API tier:** Stateless — scale behind load balancer. Session/auth not in scope.

**Worker tier:** Scale BullMQ workers horizontally. Redis coordinates job distribution. Set concurrency per worker based on DB connection pool limits (pool max / worker count).

**Database:** Primary for writes, read replica for listing/summary queries at scale. Connection pooling via PgBouncer if connections become a bottleneck.

**Kafka consumers:** Scale via consumer group — each partition processed by one member. Increase partitions when throughput exceeds single-consumer capacity.

**What I'd add for real production:** Rate limiting per account, circuit breaker on Kafka publish, health checks that verify DB + Redis connectivity, structured logging with correlation IDs across API → worker → consumer.

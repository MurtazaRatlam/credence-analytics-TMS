# Part B — SQL Challenge

## Assumptions

- All timestamps stored as `TIMESTAMPTZ` in UTC
- Summary totals include only `SUCCESS` transactions (pending/failed excluded from credit/debit sums)
- `transaction_count` includes all statuses unless noted otherwise
- Money stored as `DECIMAL(15,2)` — no floating point in aggregations
- Account 101 is the primary test account with 120 seeded transactions

---

## Query 1: Account Summary

**File:** [`database/queries/01_account_summary.sql`](../database/queries/01_account_summary.sql)

This is the same query backing `GET /api/v1/accounts/:accountId/summary`. Single pass over the join — no N+1.

```sql
SELECT
    a.account_id,
    a.balance AS current_balance,
    COALESCE(SUM(CASE WHEN t.transaction_type = 'CREDIT' AND t.status = 'SUCCESS' THEN t.amount END), 0) AS total_credit,
    COALESCE(SUM(CASE WHEN t.transaction_type = 'DEBIT' AND t.status = 'SUCCESS' THEN t.amount END), 0) AS total_debit,
    COUNT(t.transaction_id) AS transaction_count
FROM accounts a
LEFT JOIN transactions t ON t.account_id = a.account_id
WHERE a.account_id = 101
GROUP BY a.account_id, a.balance;
```

**Expected output for seeded data:**

| account_id | current_balance | total_credit | total_debit | transaction_count |
|------------|-----------------|--------------|-------------|-------------------|
| 101        | 10000.00        | 50000.00     | 40000.00    | 120               |

**EXPLAIN notes:** With `idx_transactions_account_status`, Postgres can narrow the join to account 101 quickly. The aggregation happens in memory after the index scan — fine at this scale. At millions of rows per account, I'd consider a materialized summary table updated on each transaction.

---

## Query 2: Top 10 Accounts by Volume (30 days)

**File:** [`database/queries/02_top_accounts_by_volume.sql`](../database/queries/02_top_accounts_by_volume.sql)

Filters by date range first, then aggregates. The `created_at` column benefits from a composite index if we frequently filter by account + date together.

**Optimization:** `(account_id, created_at DESC)` lets Postgres skip old rows during the 30-day window scan when scoped to one account. For cross-account ranking, a partial index on `(created_at) WHERE status = 'SUCCESS'` helps the time filter.

---

## Query 3: Daily Running Balance

**File:** [`database/queries/03_daily_running_balance.sql`](../database/queries/03_daily_running_balance.sql)

Uses a CTE to compute daily credit/debit totals, then a window function for cumulative balance. Window functions are efficient here because we already reduced to one row per day.

**Caveat:** Running balance from transactions alone may drift from `accounts.balance` if there were manual adjustments. In this schema, balance is authoritative — the running calc is for reporting.

---

## Query 4: Accounts with Failed Transactions (7 days)

**File:** [`database/queries/04_accounts_with_failures.sql`](../database/queries/04_accounts_with_failures.sql)

Straightforward join with status + date filter. `idx_transactions_account_status` covers the `(account_id, status)` lookup. For ops dashboards hitting this often, a partial index helps:

```sql
CREATE INDEX idx_transactions_failed_recent
    ON transactions(account_id, created_at DESC)
    WHERE status = 'FAILED';
```

---

## Query 5: Paginated Transaction List

Two approaches — tradeoffs below.

### 5a: Two-query pattern (used in API)

**File:** [`database/queries/05_paginated_two_query.sql`](../database/queries/05_paginated_two_query.sql)

| Pros | Cons |
|------|------|
| Count query can use index-only scan | Two round trips |
| Data query stays simple | Slight overhead at scale |
| Easier to cache total separately | |

### 5b: Window function (single query)

**File:** [`database/queries/05_paginated_window_function.sql`](../database/queries/05_paginated_window_function.sql)

| Pros | Cons |
|------|------|
| One round trip | Computes COUNT(*) on every row in result set |
| Handy for small pages | Window scan can be heavier on large offsets |

**My pick:** Two-query for this API. Offset pagination with window functions gets expensive at page 500+. If we needed cursor-based pagination later, I'd switch to `WHERE created_at < $cursor ORDER BY created_at DESC LIMIT 20`.

---

## Index Recommendations

**File:** [`database/queries/index_recommendations.sql`](../database/queries/index_recommendations.sql)

```sql
CREATE INDEX idx_transactions_account_created ON transactions(account_id, created_at DESC);
CREATE INDEX idx_transactions_type_status ON transactions(transaction_type, status);
CREATE INDEX idx_transactions_account_status ON transactions(account_id, status);
CREATE INDEX idx_transactions_status_created ON transactions(status, created_at) WHERE status = 'PENDING';
```

### Why column order matters

For `WHERE account_id = 101 ORDER BY created_at DESC LIMIT 20`:

- `(account_id, created_at DESC)` — Postgres seeks directly to account 101's rows, already sorted. Index-only scan possible if we include covering columns later.
- `(created_at DESC, account_id)` — would scan all recent transactions across every account, then filter. Wrong order for this access pattern.

The partial index on `PENDING` keeps the worker's job polling fast without indexing the full 99% of completed transactions.

---

## Running EXPLAIN locally

```bash
docker compose up -d postgres
npm run migrate && npm run seed
docker exec -it credence-analytics-postgres-1 psql -U postgres -d transactions_db -c "EXPLAIN ANALYZE SELECT ..."
```

On seeded data (~145 rows), all queries plan as sequential scans — indexes won't show benefit until row counts grow. The recommendations above are for production-scale data.

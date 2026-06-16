# Part D — AI Assisted Development

This doc tracks how AI tools were used during the build, what came back wrong, and what I changed manually.

---

## Prompts Used

### Prompt 1 — Project scaffold

> Set up an Express + TypeScript API with pg connection pool, dotenv config, and a basic error handler middleware. Keep it simple, no framework.

**What I wanted:** Boilerplate so I didn't spend 30 mins on config files.

**What came back:** Mostly fine. Express app structure, pool setup, typed env config.

### Prompt 2 — Transaction listing endpoint

> Write a GET endpoint for listing transactions with pagination (page, limit), filters for accountId, transactionType, status, date range, and sorting by created_at or amount.

**What I wanted:** The dynamic SQL builder for Part A requirement #2.

**What came back:** Route handler with all logic inline, string concatenation for ORDER BY (SQL injection risk), default limit of 1000.

### Prompt 3 — Async worker

> Create a BullMQ worker that picks up pending transactions, locks the account row, updates balance, marks success, and publishes a Kafka event.

**What I wanted:** Bonus architecture piece.

**What came back:** Worker code that imported from wrong paths, didn't handle the PENDING→SUCCESS state transition inside a transaction, and created a new Kafka producer on every message without disconnecting.

### Prompt 4 — OpenAPI spec

> Generate an OpenAPI 3 spec for three endpoints: create transaction, list transactions, account summary. Include example requests and error responses.

**What I wanted:** Documentation deliverable.

**What came back:** Verbose descriptions that read very "AI". I rewrote the summary texts to be shorter.

---

## AI Generated Code (abbreviated)

The listing query builder initially looked like this:

```typescript
// AI version — problems marked
router.get('/transactions', async (req, res) => {
  let query = 'SELECT * FROM transactions WHERE 1=1';
  if (req.query.accountId) query += ` AND account_id = ${req.query.accountId}`;  // injection!
  query += ` ORDER BY ${req.query.sortBy || 'created_at'} ${req.query.sortOrder || 'desc'}`;
  query += ` LIMIT ${req.query.limit || 1000}`;  // no max cap
  const result = await pool.query(query);
  res.json(result.rows);
});
```

The create transaction handler initially used `parseFloat` and no locking:

```typescript
const newBalance = parseFloat(account.balance) - amount;  // float math on money
await pool.query('UPDATE accounts SET balance = $1 ...', [newBalance]);
```

---

## Issues Found in AI Output

1. **No concurrency control** — the biggest one. Would fail Part C entirely.
2. **SQL injection in dynamic queries** — sort column passed directly into SQL.
3. **Money as float** — `parseFloat` on balance values.
4. **Missing HTTP status codes** — everything returned 200, even creates.
5. **No connection error handling** — pool `error` event wasn't listened to.
6. **Kafka producer leak** — connect/disconnect not in try/finally.
7. **Idempotency not considered** — duplicate POSTs would double-debit.
8. **Over-abstracted error classes** — AI generated a whole hierarchy; I kept a simple `createError()` helper.

---

## Final Production-Ready Implementation

| Component | File |
|-----------|------|
| Create transaction (sync) | [`src/repositories/transactionRepository.ts`](../src/repositories/transactionRepository.ts) |
| Service layer + queue enqueue | [`src/services/transactionService.ts`](../src/services/transactionService.ts) |
| HTTP controllers | [`src/controllers/transactionController.ts`](../src/controllers/transactionController.ts) |
| Idempotency middleware | [`src/middleware/validation.ts`](../src/middleware/validation.ts) |
| Async worker | [`src/workers/transactionWorker.ts`](../src/workers/transactionWorker.ts) |
| Kafka consumer | [`src/consumers/transactionConsumer.ts`](../src/consumers/transactionConsumer.ts) |
| Buggy reference (Part C) | [`src/_debug/buggyTransactionService.ts`](../src/_debug/buggyTransactionService.ts) |

The AI was useful for scaffolding and repetitive SQL/API shapes. Anything touching money, concurrency, or error handling needed manual review. I'd estimate ~40% of the initial code came from AI prompts, ~60% was written or rewritten by hand.

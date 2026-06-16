# Part C — Debugging Challenge

## The Bug

The reference implementation at [`src/_debug/buggyTransactionService.ts`](../src/_debug/buggyTransactionService.ts) has a classic **lost update** race condition.

```typescript
// Step 1: read balance (no lock)
const accountResult = await pool.query(
  `SELECT balance FROM accounts WHERE account_id = $1`, [accountId]
);
const balance = parseDecimal(accountResult.rows[0].balance);

// Step 2: compute new balance in application memory
let newBalance = balance - amount;

// Step 3: write back — but another txn may have changed balance between step 1 and 3
await pool.query(`UPDATE accounts SET balance = $1 WHERE account_id = $2`, [newBalance, accountId]);
```

### Timeline with two concurrent DEBITs

```
Time   Thread A                    Thread B
----   --------                    --------
T1     READ balance = 10000
T2                                 READ balance = 10000
T3     compute 10000 - 100 = 9900
T4                                 compute 10000 - 100 = 9900
T5     UPDATE balance = 9900
T6                                 UPDATE balance = 9900  ← overwrites A's write
```

Result: two debits recorded, balance only dropped by 100 once. Account is overdrawn relative to what the ledger shows.

---

## Race Condition Identified

**Type:** Lost update (read-modify-write without isolation)

**Trigger:** Two or more concurrent DEBIT/CREDIT requests on the same `account_id`

**Impact:** Incorrect balance, potential overdraft, audit mismatch between `accounts.balance` and sum of transactions

---

## Transaction Handling (Correct Approach)

The production code in [`src/repositories/transactionRepository.ts`](../src/repositories/transactionRepository.ts) wraps the entire operation in a DB transaction with row-level locking:

```typescript
await client.query('BEGIN');

const account = await lockAccount(client, accountId);  // SELECT ... FOR UPDATE
// ... compute new balance ...
await insertTransaction(client, ...);
await updateAccountBalance(client, accountId, newBalance);

await client.query('COMMIT');
```

`SELECT FOR UPDATE` blocks other transactions from reading that account row until COMMIT/ROLLBACK. Thread B waits at the SELECT until Thread A finishes — no lost update.

**Isolation level:** `READ COMMITTED` (Postgres default) is sufficient here because the row lock serializes access per account. `SERIALIZABLE` would work but adds unnecessary conflict detection overhead for this pattern.

---

## Rollback Strategy

| Scenario | Action |
|----------|--------|
| Insufficient funds on DEBIT | ROLLBACK, return 409 `INSUFFICIENT_FUNDS`. No transaction row persisted (sync path). |
| Account not found | ROLLBACK, return 404 |
| Account suspended/closed | ROLLBACK, return 409 `ACCOUNT_INACTIVE` |
| Unexpected DB error | ROLLBACK, return 500, log error |
| Async worker failure | ROLLBACK, mark transaction `FAILED`, BullMQ retries up to 3 times |

The sync path inserts the transaction row inside the same transaction as the balance update — either both commit or neither does. The async path inserts `PENDING` first, then the worker completes or marks `FAILED`.

---

## Improved Implementation

See [`src/repositories/transactionRepository.ts`](../src/repositories/transactionRepository.ts) — `processTransactionSync()`.

Key improvements over the buggy version:

1. **Pessimistic locking** — `FOR UPDATE` on account row
2. **Atomic unit of work** — BEGIN/COMMIT wraps read + insert + update
3. **Proper error types** — HTTP-mapped errors with codes, not generic `Error`
4. **DECIMAL handling** — no JS float math on money values
5. **Idempotency support** — duplicate requests with same key return cached response

---

## Demo

Run the race condition demo against local DB:

```bash
npm run migrate && npm run seed
npm run demo:race
```

This resets account 101 to balance 1000, fires 10 parallel debits of 100, and compares buggy vs fixed results. The buggy path typically shows a balance that doesn't match the expected deduction.

/**
 * Demo script for Part C — fires parallel debits to show lost-update race condition.
 * Run: npm run demo:race
 */
import { pool } from '../src/config/database';
import { createTransactionBuggy } from '../src/_debug/buggyTransactionService';
import { processTransactionSync } from '../src/repositories/transactionRepository';

const ACCOUNT_ID = 101;
const DEBIT_AMOUNT = 100;
const PARALLEL_REQUESTS = 10;

async function resetBalance(balance: number) {
  await pool.query(`UPDATE accounts SET balance = $1 WHERE account_id = $2`, [balance, ACCOUNT_ID]);
  await pool.query(`DELETE FROM transactions WHERE account_id = $1 AND created_at > NOW() - INTERVAL '1 minute'`, [ACCOUNT_ID]);
}

async function runBuggy() {
  const startBalance = 1000;
  await resetBalance(startBalance);

  console.log('\n--- Buggy implementation (no locking) ---');
  console.log(`Starting balance: ${startBalance}, firing ${PARALLEL_REQUESTS} debits of ${DEBIT_AMOUNT}`);

  const results = await Promise.allSettled(
    Array.from({ length: PARALLEL_REQUESTS }, () =>
      createTransactionBuggy({ accountId: ACCOUNT_ID, amount: DEBIT_AMOUNT, transactionType: 'DEBIT' })
    )
  );

  const succeeded = results.filter((r) => r.status === 'fulfilled').length;
  const final = await pool.query(`SELECT balance FROM accounts WHERE account_id = $1`, [ACCOUNT_ID]);
  const finalBalance = parseFloat(final.rows[0].balance);

  console.log(`Succeeded: ${succeeded}/${PARALLEL_REQUESTS}`);
  console.log(`Expected balance: ${startBalance - succeeded * DEBIT_AMOUNT}`);
  console.log(`Actual balance:   ${finalBalance}`);
  console.log(finalBalance !== startBalance - succeeded * DEBIT_AMOUNT ? '⚠ Race condition detected!' : 'OK');
}

async function runFixed() {
  const startBalance = 1000;
  await resetBalance(startBalance);

  console.log('\n--- Fixed implementation (SELECT FOR UPDATE) ---');
  console.log(`Starting balance: ${startBalance}, firing ${PARALLEL_REQUESTS} debits of ${DEBIT_AMOUNT}`);

  const results = await Promise.allSettled(
    Array.from({ length: PARALLEL_REQUESTS }, () =>
      processTransactionSync({ accountId: ACCOUNT_ID, amount: DEBIT_AMOUNT, transactionType: 'DEBIT' })
    )
  );

  const succeeded = results.filter((r) => r.status === 'fulfilled').length;
  const final = await pool.query(`SELECT balance FROM accounts WHERE account_id = $1`, [ACCOUNT_ID]);
  const finalBalance = parseFloat(final.rows[0].balance);

  console.log(`Succeeded: ${succeeded}/${PARALLEL_REQUESTS}`);
  console.log(`Expected balance: ${startBalance - succeeded * DEBIT_AMOUNT}`);
  console.log(`Actual balance:   ${finalBalance}`);
  console.log(finalBalance === startBalance - succeeded * DEBIT_AMOUNT ? '✓ Balance is correct' : '✗ Unexpected balance');
}

async function main() {
  await runBuggy();
  await runFixed();
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

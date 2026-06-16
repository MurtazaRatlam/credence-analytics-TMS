/**
 * REFERENCE ONLY — deliberately buggy implementation for Part C debugging challenge.
 * Do NOT use in production. See docs/part-c-debugging.md
 */
import { pool } from '../config/database';
import { CreateTransactionRequest } from '../types';

function parseDecimal(val: string | number): number {
  return typeof val === 'number' ? val : parseFloat(val);
}

// Bug: no row-level lock, no DB transaction wrapping the whole operation
export async function createTransactionBuggy(input: CreateTransactionRequest) {
  const { accountId, amount, transactionType } = input;

  const accountResult = await pool.query(
    `SELECT balance, status FROM accounts WHERE account_id = $1`,
    [accountId]
  );

  if (accountResult.rows.length === 0) {
    throw new Error('Account not found');
  }

  const balance = parseDecimal(accountResult.rows[0].balance);
  let newBalance = balance;

  if (transactionType === 'DEBIT') {
    newBalance = balance - amount;
    if (newBalance < 0) throw new Error('Insufficient funds');
  } else {
    newBalance = balance + amount;
  }

  // race window: another request can read the same balance before this UPDATE lands
  const txnResult = await pool.query(
    `INSERT INTO transactions (account_id, amount, transaction_type, status)
     VALUES ($1, $2, $3, 'SUCCESS') RETURNING transaction_id`,
    [accountId, amount, transactionType]
  );

  await pool.query(`UPDATE accounts SET balance = $1 WHERE account_id = $2`, [newBalance, accountId]);

  return {
    transactionId: txnResult.rows[0].transaction_id,
    status: 'SUCCESS' as const,
    updatedBalance: newBalance,
  };
}

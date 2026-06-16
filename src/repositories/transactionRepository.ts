import { PoolClient } from 'pg';
import { pool } from '../config/database';
import {
  AccountSummary,
  CreateTransactionRequest,
  CreateTransactionResponse,
  PaginatedTransactions,
  TransactionListFilters,
  TransactionRecord,
  TransactionStatus,
  createError,
} from '../types';

function parseDecimal(val: string | number): number {
  return typeof val === 'number' ? val : parseFloat(val);
}

export async function lockAccount(client: PoolClient, accountId: number) {
  const result = await client.query(
    `SELECT account_id, balance, status FROM accounts WHERE account_id = $1 FOR UPDATE`,
    [accountId]
  );

  if (result.rows.length === 0) {
    throw createError(`Account ${accountId} not found`, 404, 'ACCOUNT_NOT_FOUND');
  }

  const account = result.rows[0];
  if (account.status !== 'ACTIVE') {
    throw createError(`Account ${accountId} is ${account.status}`, 409, 'ACCOUNT_INACTIVE');
  }

  return {
    accountId: account.account_id as number,
    balance: parseDecimal(account.balance),
    status: account.status as string,
  };
}

export async function insertTransaction(
  client: PoolClient,
  accountId: number,
  amount: number,
  transactionType: string,
  status: TransactionStatus = 'PENDING'
): Promise<number> {
  const result = await client.query(
    `INSERT INTO transactions (account_id, amount, transaction_type, status)
     VALUES ($1, $2, $3, $4)
     RETURNING transaction_id`,
    [accountId, amount, transactionType, status]
  );
  return result.rows[0].transaction_id;
}

export async function updateTransactionStatus(
  client: PoolClient,
  transactionId: number,
  status: TransactionStatus
): Promise<void> {
  await client.query(
    `UPDATE transactions SET status = $1 WHERE transaction_id = $2`,
    [status, transactionId]
  );
}

export async function updateAccountBalance(
  client: PoolClient,
  accountId: number,
  newBalance: number
): Promise<void> {
  await client.query(`UPDATE accounts SET balance = $1 WHERE account_id = $2`, [newBalance, accountId]);
}

export async function saveIdempotencyResponse(
  key: string,
  responseBody: object,
  statusCode: number
): Promise<void> {
  await pool.query(
    `INSERT INTO idempotency_keys (idempotency_key, response_body, status_code)
     VALUES ($1, $2, $3)
     ON CONFLICT (idempotency_key) DO NOTHING`,
    [key, JSON.stringify(responseBody), statusCode]
  );
}

export async function listTransactions(filters: TransactionListFilters): Promise<PaginatedTransactions> {
  const conditions: string[] = [];
  const params: unknown[] = [];
  let paramIdx = 1;

  if (filters.accountId) {
    conditions.push(`t.account_id = $${paramIdx++}`);
    params.push(filters.accountId);
  }
  if (filters.transactionType) {
    conditions.push(`t.transaction_type = $${paramIdx++}`);
    params.push(filters.transactionType);
  }
  if (filters.status) {
    conditions.push(`t.status = $${paramIdx++}`);
    params.push(filters.status);
  }
  if (filters.fromDate) {
    conditions.push(`t.created_at >= $${paramIdx++}`);
    params.push(filters.fromDate);
  }
  if (filters.toDate) {
    conditions.push(`t.created_at <= $${paramIdx++}`);
    params.push(filters.toDate);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const sortColumn = filters.sortBy === 'amount' ? 't.amount' : 't.created_at';
  const sortOrder = filters.sortOrder === 'asc' ? 'ASC' : 'DESC';
  const offset = (filters.page - 1) * filters.limit;

  const countResult = await pool.query(
    `SELECT COUNT(*) AS total FROM transactions t ${whereClause}`,
    params
  );
  const totalRecords = parseInt(countResult.rows[0].total, 10);

  const dataResult = await pool.query(
    `SELECT t.transaction_id, t.account_id, t.amount, t.transaction_type, t.status, t.created_at
     FROM transactions t
     ${whereClause}
     ORDER BY ${sortColumn} ${sortOrder}
     LIMIT $${paramIdx++} OFFSET $${paramIdx}`,
    [...params, filters.limit, offset]
  );

  const data: TransactionRecord[] = dataResult.rows.map((row) => ({
    transactionId: row.transaction_id,
    accountId: row.account_id,
    amount: parseDecimal(row.amount),
    transactionType: row.transaction_type,
    status: row.status,
    createdAt: row.created_at.toISOString(),
  }));

  return {
    data,
    pagination: {
      page: filters.page,
      limit: filters.limit,
      totalRecords,
    },
  };
}

export async function getAccountSummary(accountId: number): Promise<AccountSummary> {
  const result = await pool.query(
    `SELECT
       a.account_id,
       a.balance AS current_balance,
       COALESCE(SUM(CASE WHEN t.transaction_type = 'CREDIT' AND t.status = 'SUCCESS' THEN t.amount END), 0) AS total_credit,
       COALESCE(SUM(CASE WHEN t.transaction_type = 'DEBIT' AND t.status = 'SUCCESS' THEN t.amount END), 0) AS total_debit,
       COUNT(t.transaction_id) AS transaction_count
     FROM accounts a
     LEFT JOIN transactions t ON t.account_id = a.account_id
     WHERE a.account_id = $1
     GROUP BY a.account_id, a.balance`,
    [accountId]
  );

  if (result.rows.length === 0) {
    throw createError(`Account ${accountId} not found`, 404, 'ACCOUNT_NOT_FOUND');
  }

  const row = result.rows[0];
  return {
    accountId: row.account_id,
    currentBalance: parseDecimal(row.current_balance),
    totalCredit: parseDecimal(row.total_credit),
    totalDebit: parseDecimal(row.total_debit),
    transactionCount: parseInt(row.transaction_count, 10),
  };
}

export async function processTransactionSync(
  input: CreateTransactionRequest
): Promise<CreateTransactionResponse> {
  const { accountId, amount, transactionType } = input;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const account = await lockAccount(client, accountId);
    let newBalance = account.balance;

    if (transactionType === 'DEBIT') {
      newBalance = account.balance - amount;
      if (newBalance < 0) {
        throw createError('Insufficient balance', 409, 'INSUFFICIENT_FUNDS');
      }
    } else {
      newBalance = account.balance + amount;
    }

    const transactionId = await insertTransaction(client, accountId, amount, transactionType, 'SUCCESS');
    await updateAccountBalance(client, accountId, newBalance);

    await client.query('COMMIT');

    return {
      transactionId,
      status: 'SUCCESS',
      updatedBalance: newBalance,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function createPendingTransaction(
  input: CreateTransactionRequest
): Promise<{ transactionId: number }> {
  const { accountId, amount, transactionType } = input;

  // quick sanity check before queuing
  const check = await pool.query(
    `SELECT status FROM accounts WHERE account_id = $1`,
    [accountId]
  );
  if (check.rows.length === 0) {
    throw createError(`Account ${accountId} not found`, 404, 'ACCOUNT_NOT_FOUND');
  }
  if (check.rows[0].status !== 'ACTIVE') {
    throw createError(`Account ${accountId} is not active`, 409, 'ACCOUNT_INACTIVE');
  }

  const result = await pool.query(
    `INSERT INTO transactions (account_id, amount, transaction_type, status)
     VALUES ($1, $2, $3, 'PENDING')
     RETURNING transaction_id`,
    [accountId, amount, transactionType]
  );

  return { transactionId: result.rows[0].transaction_id };
}

export async function getTransactionById(transactionId: number) {
  const result = await pool.query(
    `SELECT transaction_id, account_id, amount, transaction_type, status
     FROM transactions WHERE transaction_id = $1`,
    [transactionId]
  );
  return result.rows[0] ?? null;
}

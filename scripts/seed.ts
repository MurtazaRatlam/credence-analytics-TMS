import { pool } from '../src/config/database';

async function seed() {
  console.log('Seeding database...');

  // reset for repeatable dev runs
  await pool.query('TRUNCATE idempotency_keys, transactions, accounts RESTART IDENTITY CASCADE');

  await pool.query(`
    INSERT INTO accounts (account_id, account_name, balance, status)
    VALUES (101, 'Primary Savings', 10000.00, 'ACTIVE')
  `);

  // a couple extra accounts for SQL challenge queries
  await pool.query(`
    INSERT INTO accounts (account_id, account_name, balance, status)
    VALUES
      (102, 'Business Checking', 25000.00, 'ACTIVE'),
      (103, 'Payroll Account', 5000.00, 'ACTIVE')
  `);

  // 120 transactions for account 101:
  // 60 credits totalling 50000, 60 debits totalling 40000 → balance stays 10000
  const credits = 60;
  const debits = 60;
  const creditTotal = 50000;
  const debitTotal = 40000;

  for (let i = 0; i < credits; i++) {
    const amount = +(creditTotal / credits).toFixed(2);
    await pool.query(
      `INSERT INTO transactions (account_id, amount, transaction_type, status, created_at)
       VALUES (101, $1, 'CREDIT', 'SUCCESS', NOW() - ($2 || ' days')::interval)`,
      [amount, Math.floor(i / 2)]
    );
  }

  for (let i = 0; i < debits; i++) {
    const amount = +(debitTotal / debits).toFixed(2);
    await pool.query(
      `INSERT INTO transactions (account_id, amount, transaction_type, status, created_at)
       VALUES (101, $1, 'DEBIT', 'SUCCESS', NOW() - ($2 || ' days')::interval)`,
      [amount, Math.floor(i / 2)]
    );
  }

  // sprinkle some activity on other accounts + a failed txn for Part B query
  await pool.query(`
    INSERT INTO transactions (account_id, amount, transaction_type, status, created_at)
    SELECT 102, (random() * 1000 + 100)::numeric(15,2), 'CREDIT', 'SUCCESS', NOW() - (n || ' hours')::interval
    FROM generate_series(1, 25) AS n
  `);

  await pool.query(`
    INSERT INTO transactions (account_id, amount, transaction_type, status, created_at)
    VALUES (103, 500.00, 'DEBIT', 'FAILED', NOW() - INTERVAL '2 days')
  `);

  // reset sequences after explicit IDs
  await pool.query(`SELECT setval('accounts_account_id_seq', (SELECT MAX(account_id) FROM accounts))`);
  await pool.query(`SELECT setval('transactions_transaction_id_seq', (SELECT MAX(transaction_id) FROM transactions))`);

  console.log('Seed complete. Account 101: balance=10000, 120 transactions.');
  await pool.end();
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});

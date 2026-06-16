import { Worker, Job } from 'bullmq';
import { config } from '../config';
import { publishTransactionEvent } from '../config/kafka';
import { cacheDel } from '../config/redis';
import {
  lockAccount,
  updateTransactionStatus,
  updateAccountBalance,
} from '../repositories/transactionRepository';
import { pool } from '../config/database';
import { createError } from '../types';
import { QUEUE_NAME } from '../services/transactionService';

interface TransactionJobData {
  transactionId: number;
  accountId: number;
  amount: number;
  transactionType: 'DEBIT' | 'CREDIT';
}

async function processJob(job: Job<TransactionJobData>): Promise<void> {
  const { transactionId, accountId, amount, transactionType } = job.data;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const txnCheck = await client.query(
      `SELECT status FROM transactions WHERE transaction_id = $1`,
      [transactionId]
    );
    if (txnCheck.rows.length === 0 || txnCheck.rows[0].status !== 'PENDING') {
      await client.query('ROLLBACK');
      return;
    }

    const account = await lockAccount(client, accountId);
    let newBalance = account.balance;

    if (transactionType === 'DEBIT') {
      newBalance = account.balance - amount;
      if (newBalance < 0) {
        await updateTransactionStatus(client, transactionId, 'FAILED');
        await client.query('COMMIT');
        throw createError('Insufficient balance', 409, 'INSUFFICIENT_FUNDS');
      }
    } else {
      newBalance = account.balance + amount;
    }

    await updateAccountBalance(client, accountId, newBalance);
    await updateTransactionStatus(client, transactionId, 'SUCCESS');
    await client.query('COMMIT');

    await cacheDel(`account:summary:${accountId}`);

    await publishTransactionEvent({
      eventType: 'transaction.completed',
      transactionId,
      accountId,
      amount,
      transactionType,
      updatedBalance: newBalance,
      timestamp: new Date().toISOString(),
    });

    console.log(`Processed txn ${transactionId} → balance ${newBalance}`);
  } catch (err) {
    await client.query('ROLLBACK');

    // mark failed if we haven't already
    try {
      await pool.query(
        `UPDATE transactions SET status = 'FAILED' WHERE transaction_id = $1 AND status = 'PENDING'`,
        [transactionId]
      );
    } catch {
      // best effort
    }

    throw err;
  } finally {
    client.release();
  }
}

const worker = new Worker<TransactionJobData>(QUEUE_NAME, processJob, {
  connection: { host: config.redis.host, port: config.redis.port },
  concurrency: 5,
});

worker.on('completed', (job) => {
  console.log(`Job ${job.id} completed`);
});

worker.on('failed', (job, err) => {
  console.error(`Job ${job?.id} failed:`, err.message);
  // TODO: move to dead-letter queue after max retries
});

console.log('Transaction worker started, waiting for jobs...');

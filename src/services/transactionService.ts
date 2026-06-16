import { Queue } from 'bullmq';
import { config } from '../config';
import { cacheDel, cacheGet, cacheSet } from '../config/redis';
import {
  CreateTransactionRequest,
  CreateTransactionResponse,
  PaginatedTransactions,
  TransactionListFilters,
  AccountSummary,
} from '../types';
import {
  createPendingTransaction,
  getAccountSummary,
  listTransactions,
  processTransactionSync,
  saveIdempotencyResponse,
} from '../repositories/transactionRepository';

const QUEUE_NAME = 'transaction-processing';

let transactionQueue: Queue | null = null;

function getQueue(): Queue {
  if (!transactionQueue) {
    transactionQueue = new Queue(QUEUE_NAME, {
      connection: { host: config.redis.host, port: config.redis.port },
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
      },
    });
  }
  return transactionQueue;
}

export async function createTransaction(
  input: CreateTransactionRequest,
  options: { async?: boolean; idempotencyKey?: string } = {}
): Promise<{ body: CreateTransactionResponse; statusCode: number }> {
  if (options.async) {
    const pending = await createPendingTransaction(input);
    await getQueue().add('process-transaction', {
      transactionId: pending.transactionId,
      accountId: input.accountId,
      amount: input.amount,
      transactionType: input.transactionType,
    });

    const body: CreateTransactionResponse = {
      transactionId: pending.transactionId,
      status: 'PENDING',
    };

    if (options.idempotencyKey) {
      await saveIdempotencyResponse(options.idempotencyKey, body, 202);
    }

    await cacheDel(`account:summary:${input.accountId}`);

    return { body, statusCode: 202 };
  }

  const result = await processTransactionSync(input);

  if (options.idempotencyKey) {
    await saveIdempotencyResponse(options.idempotencyKey, result, 201);
  }

  await cacheDel(`account:summary:${input.accountId}`);

  return { body: result, statusCode: 201 };
}

export async function getTransactions(filters: TransactionListFilters): Promise<PaginatedTransactions> {
  return listTransactions(filters);
}

export async function fetchAccountSummary(accountId: number): Promise<AccountSummary> {
  const cacheKey = `account:summary:${accountId}`;
  const cached = await cacheGet(cacheKey);

  if (cached) {
    return JSON.parse(cached);
  }

  const summary = await getAccountSummary(accountId);
  await cacheSet(cacheKey, JSON.stringify(summary), 60);
  return summary;
}

export { QUEUE_NAME };

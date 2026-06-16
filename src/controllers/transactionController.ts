import { Request, Response } from 'express';
import {
  createTransaction,
  fetchAccountSummary,
  getTransactions,
} from '../services/transactionService';
import { TransactionListFilters, TransactionStatus, TransactionType } from '../types';

export async function createTransactionHandler(req: Request, res: Response): Promise<void> {
  const asyncMode =
    req.query.async === 'true' || req.headers['x-process-async'] === 'true';

  const { body, statusCode } = await createTransaction(req.body, {
    async: asyncMode,
    idempotencyKey: req.idempotencyKey,
  });

  res.status(statusCode).json(body);
}

export async function listTransactionsHandler(req: Request, res: Response): Promise<void> {
  const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 20));

  const filters: TransactionListFilters = {
    page,
    limit,
    sortBy: (req.query.sortBy as 'created_at' | 'amount') || 'created_at',
    sortOrder: (req.query.sortOrder as 'asc' | 'desc') || 'desc',
  };

  if (req.query.accountId) filters.accountId = parseInt(req.query.accountId as string, 10);
  if (req.query.transactionType) filters.transactionType = req.query.transactionType as TransactionType;
  if (req.query.status) filters.status = req.query.status as TransactionStatus;
  if (req.query.fromDate) filters.fromDate = req.query.fromDate as string;
  if (req.query.toDate) filters.toDate = req.query.toDate as string;

  const result = await getTransactions(filters);
  res.json(result);
}

export async function accountSummaryHandler(req: Request, res: Response): Promise<void> {
  const accountId = parseInt(String(req.params.accountId), 10);
  const summary = await fetchAccountSummary(accountId);
  res.json(summary);
}

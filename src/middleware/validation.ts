import { Request, Response, NextFunction } from 'express';
import { pool } from '../config/database';
import { createError } from '../types';

export async function idempotencyMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const key = req.headers['idempotency-key'] as string | undefined;
  if (!key || req.method !== 'POST') {
    return next();
  }

  const existing = await pool.query(
    `SELECT response_body, status_code FROM idempotency_keys WHERE idempotency_key = $1`,
    [key]
  );

  if (existing.rows.length > 0) {
    const row = existing.rows[0];
    res.status(row.status_code).json(row.response_body);
    return;
  }

  // stash key on request so service can store response after success
  req.idempotencyKey = key;
  next();
}

declare global {
  namespace Express {
    interface Request {
      idempotencyKey?: string;
    }
  }
}

export function validateCreateTransaction(req: Request, _res: Response, next: NextFunction): void {
  const { accountId, amount, transactionType } = req.body;

  if (!accountId || typeof accountId !== 'number') {
    return next(createError('accountId is required and must be a number', 400, 'INVALID_ACCOUNT_ID'));
  }
  if (!amount || typeof amount !== 'number' || amount <= 0) {
    return next(createError('amount must be a positive number', 400, 'INVALID_AMOUNT'));
  }
  if (!transactionType || !['DEBIT', 'CREDIT'].includes(transactionType)) {
    return next(createError('transactionType must be DEBIT or CREDIT', 400, 'INVALID_TYPE'));
  }

  next();
}

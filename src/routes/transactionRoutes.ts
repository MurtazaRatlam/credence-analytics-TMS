import { Router } from 'express';
import {
  createTransactionHandler,
  listTransactionsHandler,
  accountSummaryHandler,
} from '../controllers/transactionController';
import { asyncHandler } from '../middleware/errorHandler';
import { idempotencyMiddleware, validateCreateTransaction } from '../middleware/validation';

const router = Router();

router.post(
  '/transactions',
  idempotencyMiddleware,
  validateCreateTransaction,
  asyncHandler(createTransactionHandler)
);

router.get('/transactions', asyncHandler(listTransactionsHandler));

router.get('/accounts/:accountId/summary', asyncHandler(accountSummaryHandler));

export default router;

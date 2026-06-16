export type TransactionType = 'DEBIT' | 'CREDIT';
export type TransactionStatus = 'PENDING' | 'SUCCESS' | 'FAILED';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'CLOSED';

export interface CreateTransactionRequest {
  accountId: number;
  amount: number;
  transactionType: TransactionType;
}

export interface CreateTransactionResponse {
  transactionId: number;
  status: TransactionStatus;
  updatedBalance?: number;
}

export interface TransactionRecord {
  transactionId: number;
  accountId: number;
  amount: number;
  transactionType: TransactionType;
  status: TransactionStatus;
  createdAt: string;
}

export interface PaginatedTransactions {
  data: TransactionRecord[];
  pagination: {
    page: number;
    limit: number;
    totalRecords: number;
  };
}

export interface AccountSummary {
  accountId: number;
  currentBalance: number;
  totalCredit: number;
  totalDebit: number;
  transactionCount: number;
}

export interface TransactionListFilters {
  accountId?: number;
  transactionType?: TransactionType;
  status?: TransactionStatus;
  fromDate?: string;
  toDate?: string;
  page: number;
  limit: number;
  sortBy: 'created_at' | 'amount';
  sortOrder: 'asc' | 'desc';
}

export interface AppError extends Error {
  statusCode: number;
  code: string;
}

export function createError(message: string, statusCode: number, code: string): AppError {
  const err = new Error(message) as AppError;
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

-- Recommended indexes for the transaction listing and summary queries

CREATE INDEX IF NOT EXISTS idx_transactions_account_created
    ON transactions(account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_transactions_type_status
    ON transactions(transaction_type, status);

CREATE INDEX IF NOT EXISTS idx_transactions_account_status
    ON transactions(account_id, status);

CREATE INDEX IF NOT EXISTS idx_transactions_status_created
    ON transactions(status, created_at)
    WHERE status = 'PENDING';

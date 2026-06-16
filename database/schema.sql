-- Transaction Management Service schema

CREATE TYPE account_status AS ENUM ('ACTIVE', 'SUSPENDED', 'CLOSED');
CREATE TYPE transaction_type AS ENUM ('DEBIT', 'CREDIT');
CREATE TYPE transaction_status AS ENUM ('PENDING', 'SUCCESS', 'FAILED');

CREATE TABLE accounts (
    account_id      SERIAL PRIMARY KEY,
    account_name    VARCHAR(255) NOT NULL,
    balance         DECIMAL(15, 2) NOT NULL DEFAULT 0 CHECK (balance >= 0),
    status          account_status NOT NULL DEFAULT 'ACTIVE',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE transactions (
    transaction_id    SERIAL PRIMARY KEY,
    account_id        INTEGER NOT NULL REFERENCES accounts(account_id),
    amount            DECIMAL(15, 2) NOT NULL CHECK (amount > 0),
    transaction_type  transaction_type NOT NULL,
    status            transaction_status NOT NULL DEFAULT 'PENDING',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE idempotency_keys (
    idempotency_key   VARCHAR(255) PRIMARY KEY,
    response_body     JSONB NOT NULL,
    status_code       INTEGER NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- indexes for listing/filter queries
CREATE INDEX idx_transactions_account_created ON transactions(account_id, created_at DESC);
CREATE INDEX idx_transactions_type_status ON transactions(transaction_type, status);
CREATE INDEX idx_transactions_account_status ON transactions(account_id, status);
CREATE INDEX idx_transactions_status_created ON transactions(status, created_at)
    WHERE status = 'PENDING';

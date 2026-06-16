-- Query 1: Account summary aggregation
-- Used by GET /api/v1/accounts/:accountId/summary

SELECT
    a.account_id,
    a.balance AS current_balance,
    COALESCE(SUM(CASE WHEN t.transaction_type = 'CREDIT' AND t.status = 'SUCCESS' THEN t.amount END), 0) AS total_credit,
    COALESCE(SUM(CASE WHEN t.transaction_type = 'DEBIT' AND t.status = 'SUCCESS' THEN t.amount END), 0) AS total_debit,
    COUNT(t.transaction_id) AS transaction_count
FROM accounts a
LEFT JOIN transactions t ON t.account_id = a.account_id
WHERE a.account_id = 101
GROUP BY a.account_id, a.balance;

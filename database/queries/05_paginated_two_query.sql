-- Query 5a: Paginated list — two-query pattern (count + data)
-- This is what the API uses. Simpler to maintain, two round trips.

-- Count
SELECT COUNT(*) AS total FROM transactions t WHERE t.account_id = 101;

-- Data
SELECT transaction_id, account_id, amount, transaction_type, status, created_at
FROM transactions t
WHERE t.account_id = 101
ORDER BY t.created_at DESC
LIMIT 20 OFFSET 0;

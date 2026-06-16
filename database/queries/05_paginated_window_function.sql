-- Query 5b: Paginated list — window function (single query)
-- Returns total count on every row via COUNT(*) OVER()

SELECT
    transaction_id,
    account_id,
    amount,
    transaction_type,
    status,
    created_at,
    COUNT(*) OVER() AS total_records
FROM transactions
WHERE account_id = 101
ORDER BY created_at DESC
LIMIT 20 OFFSET 0;

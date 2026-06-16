-- Query 4: Accounts with failed transactions in the last 7 days

SELECT DISTINCT
    a.account_id,
    a.account_name,
    COUNT(t.transaction_id) AS failed_count,
    MAX(t.created_at) AS last_failure_at
FROM accounts a
JOIN transactions t ON t.account_id = a.account_id
WHERE t.status = 'FAILED'
  AND t.created_at >= NOW() - INTERVAL '7 days'
GROUP BY a.account_id, a.account_name
ORDER BY failed_count DESC;

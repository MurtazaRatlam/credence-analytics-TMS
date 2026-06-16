-- Query 2: Top 10 accounts by transaction volume (last 30 days)

SELECT
    a.account_id,
    a.account_name,
    COUNT(t.transaction_id) AS txn_count,
    SUM(t.amount) AS total_volume
FROM accounts a
JOIN transactions t ON t.account_id = a.account_id
WHERE t.status = 'SUCCESS'
  AND t.created_at >= NOW() - INTERVAL '30 days'
GROUP BY a.account_id, a.account_name
ORDER BY total_volume DESC
LIMIT 10;

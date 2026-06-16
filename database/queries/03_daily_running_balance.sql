-- Query 3: Daily debit/credit totals with running balance per account

WITH daily_totals AS (
    SELECT
        account_id,
        DATE(created_at AT TIME ZONE 'UTC') AS txn_date,
        SUM(CASE WHEN transaction_type = 'CREDIT' AND status = 'SUCCESS' THEN amount ELSE 0 END) AS daily_credit,
        SUM(CASE WHEN transaction_type = 'DEBIT' AND status = 'SUCCESS' THEN amount ELSE 0 END) AS daily_debit
    FROM transactions
    WHERE account_id = 101
    GROUP BY account_id, DATE(created_at AT TIME ZONE 'UTC')
)
SELECT
    account_id,
    txn_date,
    daily_credit,
    daily_debit,
    SUM(daily_credit - daily_debit) OVER (
        PARTITION BY account_id
        ORDER BY txn_date
        ROWS UNBOUNDED PRECEDING
    ) AS running_balance
FROM daily_totals
ORDER BY txn_date;

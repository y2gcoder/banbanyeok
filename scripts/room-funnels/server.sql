-- psql -Xq --csv -v start=2027-01-18 -v weeks=6 -f scripts/room-funnels/server.sql
BEGIN READ ONLY;
SET LOCAL row_security = off;

WITH weeks AS (
    SELECT (:'start'::date + 7 * week)::date AS week_start
    FROM generate_series(0, :'weeks'::integer - 1) AS week
)
SELECT
    week_start,
    coalesce(sum(total) FILTER (WHERE stage = 'CREATE_ROOM'), 0) AS rooms_created,
    coalesce(sum(total) FILTER (WHERE stage = 'JOIN_ROOM'), 0) AS participants_joined
FROM weeks
LEFT JOIN daily_stage_counts
    ON kst_date >= week_start AND kst_date < week_start + 7
    AND stage IN ('CREATE_ROOM', 'JOIN_ROOM')
GROUP BY week_start
ORDER BY week_start;

COMMIT;

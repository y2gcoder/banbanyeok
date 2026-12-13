-- 관측 시작일과 종료일(KST, 종료일 제외).
WITH
    funnel_events AS (
        SELECT
            distinct_id AS browser_id,
            properties.$session_id AS session_id,
            if(event IN ('first_visit', 'room_created'), 'create', 'join') AS funnel,
            if(event IN ('link_opened', 'participant_joined'), properties.room_hash, '') AS room_key,
            event IN ('first_visit', 'link_opened') AS entered,
            timestamp
        FROM events
        WHERE timestamp >= toDateTime64('2027-01-18 00:00:00', 6, 'Asia/Seoul')
          AND timestamp < toDateTime64('2027-03-01 00:00:00', 6, 'Asia/Seoul')
          AND properties.$host = 'banbanyeok.app'
          -- #294에서 확인한 운영·테스트 distinct_id가 있으면 여기에 제외 조건을 추가한다.
          AND notEmpty(distinct_id)
          AND notEmpty(coalesce(properties.$session_id, ''))
          AND (
              event IN ('first_visit', 'room_created')
              OR (
                  (event = 'participant_joined' OR (event = 'link_opened' AND properties.link_type = 'room'))
                  AND notEmpty(coalesce(properties.room_hash, ''))
              )
          )
    ),
    visits AS (
        SELECT
            funnel, browser_id, room_key, session_id,
            minIf(timestamp, entered) AS entered_at,
            countIf(NOT entered) > 0 AND maxIf(timestamp, NOT entered) >= entered_at AS converted
        FROM funnel_events
        GROUP BY funnel, browser_id, room_key, session_id
        HAVING countIf(entered) > 0
    ),
    first_entries AS (
        SELECT
            funnel, browser_id, room_key,
            min(entered_at) AS first_entry_at,
            argMin(converted, tuple(entered_at, session_id)) AS first_visit_converted
        FROM visits
        GROUP BY funnel, browser_id, room_key
    )
SELECT
    toMonday(toTimeZone(first_entry_at, 'Asia/Seoul')) AS week_start,
    countIf(funnel = 'create') AS first_visits,
    countIf(funnel = 'create' AND first_visit_converted) AS first_visit_creates,
    countIf(funnel = 'join') AS invite_opens,
    countIf(funnel = 'join' AND first_visit_converted) AS invite_joins
FROM first_entries
GROUP BY week_start
ORDER BY week_start

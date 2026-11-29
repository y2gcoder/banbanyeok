package app.banbanyeok.server.app.http

import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.time.Clock
import java.time.Duration
import java.time.Instant
import kotlin.time.toKotlinDuration

/**
 * 같은 키의 변경 요청은 인스턴스 안에서 직렬화하고, 저장된 응답은 호출자가 현재 상태를 확인한 뒤 재사용한다.
 * 다른 인스턴스에서는 새 요청으로 처리된다.
 * 응답에 토큰이 들어 있으므로 디스크나 DB에 두지 않고 [ttl]이 지나면 버린다. 같은 키로 다시 오는 요청이 없어도 [evictExpiredEntries]가
 * 만료 시각에 지운다. Cloud Run 요청 기반 CPU에서는 요청이 없는 동안 이 루프도 멈춰 다음 요청 때 지우며, 처리방침 2·4·9항이 그렇게 적는다.
 */
class IdempotencyCache(
    private val clock: Clock,
    private val ttl: Duration = Duration.ofMinutes(10),
    private val maxEntries: Int = 1000,
) {
    private class Entry(
        val body: String,
        val expiresAt: Instant,
    )

    private class InFlight {
        val mutex = Mutex()
        var requests = 0
    }

    private val entries = LinkedHashMap<String, Entry>()
    private val inFlight = mutableMapOf<String, InFlight>()

    /** [replay]가 null을 돌려주면 캐시를 버리고 새로 실행한다. 오류가 나면 같은 키로 새 변경을 실행하지 않는다. */
    suspend fun resolve(
        key: String,
        replay: suspend (String) -> String?,
        create: suspend () -> String,
    ): String {
        val flight = acquire(key)
        try {
            return flight.mutex.withLock {
                val cached = find(key)
                if (cached != null) {
                    replay(cached)?.let { return@withLock it }
                    remove(key)
                }
                create().also { store(key, it) }
            }
        } finally {
            release(key, flight)
        }
    }

    /** 서버가 떠 있는 동안 돌린다. 다음 만료 시각까지 잠들었다가 지우며, 취소하면(서버 종료) 바로 끝난다. */
    suspend fun evictExpiredEntries(): Nothing {
        while (true) delay(evictExpired().toKotlinDuration())
    }

    /**
     * 만료된 항목을 지우고 남은 항목 중 가장 이른 만료까지의 시간을 돌려준다. 비어 있으면 [ttl]: 그 사이 들어오는 항목은 그보다 늦게 만료된다.
     */
    @Synchronized
    internal fun evictExpired(): Duration {
        val now = clock.instant()
        removeExpired(now)
        val next = entries.values.minOfOrNull { it.expiresAt } ?: return ttl
        return Duration.between(now, next).coerceAtMost(ttl)
    }

    internal val size: Int
        @Synchronized get() = entries.size

    @Synchronized
    private fun acquire(key: String): InFlight = inFlight.getOrPut(key, ::InFlight).also { it.requests++ }

    @Synchronized
    private fun release(
        key: String,
        flight: InFlight,
    ) {
        if (--flight.requests == 0) inFlight.remove(key)
    }

    @Synchronized
    private fun find(key: String): String? {
        val entry = entries[key] ?: return null
        if (!clock.instant().isBefore(entry.expiresAt)) {
            entries.remove(key)
            return null
        }
        return entry.body
    }

    @Synchronized
    private fun remove(key: String) {
        entries.remove(key)
    }

    @Synchronized
    private fun store(
        key: String,
        body: String,
    ) {
        val now = clock.instant()
        removeExpired(now)
        while (entries.size >= maxEntries) entries.remove(entries.keys.first())
        entries[key] = Entry(body, now.plus(ttl))
    }

    private fun removeExpired(now: Instant) {
        entries.values.removeIf { !now.isBefore(it.expiresAt) }
    }
}

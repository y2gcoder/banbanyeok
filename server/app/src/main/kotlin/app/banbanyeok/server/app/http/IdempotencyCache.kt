package app.banbanyeok.server.app.http

import io.ktor.server.application.Application
import io.ktor.server.application.createApplicationPlugin
import io.ktor.server.application.install
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.time.Duration
import kotlin.time.Duration.Companion.nanoseconds

/**
 * 같은 키의 변경 요청은 인스턴스 안에서 직렬화하고, 저장된 응답은 호출자가 현재 상태를 확인한 뒤 재사용한다.
 * 다른 인스턴스에서는 새 요청으로 처리된다.
 * 응답에 토큰이 들어 있으므로 디스크나 DB에 두지 않고 [ttl]이 지나면 버린다. 처리방침 2·4·9항이 '10분 뒤에는 다시 쓰지 않고, 늦어도 그
 * 서버가 다음 요청을 받을 때 지운다'고 약속하므로, 만료는 벽시계가 아닌 단조 시간([nanoTime])으로 판단하고 [installIdempotencyEviction]이
 * 모든 요청의 처리 전에 지운다.
 */
class IdempotencyCache(
    private val nanoTime: () -> Long = System::nanoTime,
    private val ttl: Duration = Duration.ofMinutes(10),
    private val maxEntries: Int = 1000,
) {
    private class Entry(
        val body: String,
        val expiresAt: Long,
    )

    private class InFlight {
        val mutex = Mutex()
        var requests = 0
    }

    /** 넣은 순서 = 만료 순서(단조 시간 + 같은 [ttl]). 그래서 만료 항목은 늘 앞쪽에 모인다. */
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

    /** 요청이 들어오지 않는 동안을 위해 다음 만료 시각까지 잠들었다가 지운다. 취소하면(서버 종료) 바로 끝난다. */
    suspend fun evictExpiredEntries(): Nothing {
        while (true) delay(evictExpired().toNanos().nanoseconds)
    }

    /** 만료된 항목을 지우고 다음 만료까지의 시간을 돌려준다. 비어 있으면 [ttl]: 그 사이 들어오는 항목은 그보다 늦게 만료된다. */
    @Synchronized
    internal fun evictExpired(): Duration {
        val now = nanoTime()
        removeExpired(now)
        val next = entries.values.firstOrNull() ?: return ttl
        return Duration.ofNanos(next.expiresAt - now)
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
        if (expired(entry, nanoTime())) {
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
        val now = nanoTime()
        removeExpired(now)
        entries.remove(key)
        while (entries.size >= maxEntries) entries.remove(entries.keys.first())
        entries[key] = Entry(body, now + ttl.toNanos())
    }

    private fun removeExpired(now: Long) {
        val oldest = entries.values.iterator()
        while (oldest.hasNext() && expired(oldest.next(), now)) oldest.remove()
    }

    private fun expired(
        entry: Entry,
        now: Long,
    ) = now - entry.expiresAt >= 0
}

/**
 * 모든 요청(건강 확인 포함)의 처리 전에 만료 항목을 동기로 지우고, 요청이 없는 동안을 위해 정리 루프를 띄운다. 루프는 Application 범위라
 * 서버가 내려갈 때 취소된다. Cloud Run 요청 기반 CPU에서는 요청이 없으면 루프도 멈추므로, 다음 요청 때 지우는 쪽이 처리방침의 상한이다.
 */
fun Application.installIdempotencyEviction(cache: IdempotencyCache) {
    install(createApplicationPlugin("IdempotencyEviction") { onCall { cache.evictExpired() } })
    launch { cache.evictExpiredEntries() }
}

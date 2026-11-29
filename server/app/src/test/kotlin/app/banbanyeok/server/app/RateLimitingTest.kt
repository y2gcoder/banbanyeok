package app.banbanyeok.server.app

import app.banbanyeok.server.app.config.LimitSpec
import app.banbanyeok.server.app.http.IdempotencyCache
import app.banbanyeok.server.app.http.TokenBucketLimiter
import app.banbanyeok.server.room.MutableClock
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.nulls.shouldBeNull
import io.kotest.matchers.nulls.shouldNotBeNull
import io.kotest.matchers.shouldBe
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestCoroutineScheduler
import kotlinx.coroutines.test.runTest
import java.time.Duration
import kotlin.time.toKotlinDuration

class RateLimitingTest :
    DescribeSpec({
        describe("token bucket") {
            it("allows a burst, refuses the next request with a retry time, and refills over time") {
                val clock = MutableClock()
                val limiter = TokenBucketLimiter(LimitSpec(capacity = 3, refillPerSecond = 0.5), clock)
                repeat(3) { limiter.tryAcquire("a").shouldBeNull() }
                limiter.tryAcquire("a") shouldBe 2L
                clock.advance(Duration.ofSeconds(2))
                limiter.tryAcquire("a").shouldBeNull()
                limiter.tryAcquire("a").shouldNotBeNull()
            }

            it("keeps a separate bucket per client") {
                val limiter = TokenBucketLimiter(LimitSpec(1, 0.001), MutableClock())
                limiter.tryAcquire("a").shouldBeNull()
                limiter.tryAcquire("a").shouldNotBeNull()
                limiter.tryAcquire("b").shouldBeNull()
            }

            it("never holds more than the burst size however long it idles") {
                val clock = MutableClock()
                val limiter = TokenBucketLimiter(LimitSpec(2, 1.0), clock)
                clock.advance(Duration.ofDays(1))
                limiter.tryAcquire("a").shouldBeNull()
                limiter.tryAcquire("a").shouldBeNull()
                limiter.tryAcquire("a").shouldNotBeNull()
            }
        }

        describe("idempotency cache") {
            it("returns the stored response until it expires and keeps the cache bounded") {
                val time = ManualNanoTime()
                val cache = IdempotencyCache(time, Duration.ofMinutes(10), maxEntries = 2)
                cache.resolve("k1", { it }) { "one" } shouldBe "one"
                cache.resolve("k1", { it }) { error("expected a cache hit") } shouldBe "one"
                time.advance(Duration.ofMinutes(11))
                cache.resolve("k1", { it }) { "after expiry" } shouldBe "after expiry"
                cache.resolve("k2", { it }) { "two" }
                cache.resolve("k3", { it }) { "three" }
                cache.resolve("k3", { it }) { error("expected a cache hit") } shouldBe "three"
                cache.resolve("k1", { it }) { "after eviction" } shouldBe "after eviction"
            }

            it("expires by elapsed monotonic time even when the counter wraps past Long.MAX_VALUE") {
                val time = ManualNanoTime(Long.MAX_VALUE - Duration.ofMinutes(5).toNanos())
                val cache = IdempotencyCache(time, Duration.ofMinutes(10))
                cache.resolve("k", { it }) { "original" }
                time.advance(Duration.ofMinutes(10).minusNanos(1))
                cache.resolve("k", { it }) { error("expected a cache hit before expiry") } shouldBe "original"
                time.advance(Duration.ofNanos(1))
                cache.evictExpired()
                cache.size shouldBe 0
                cache.resolve("k", { it }) { "fresh" } shouldBe "fresh"
            }

            it("drops each stored response at its expiry even when no request with that key comes back") {
                runTest {
                    val cache = IdempotencyCache({ testScheduler.currentTimeNanos() }, Duration.ofMinutes(10))
                    backgroundScope.launch { cache.evictExpiredEntries() }

                    fun advance(duration: Duration) {
                        testScheduler.advanceTimeBy(duration.toKotlinDuration())
                        testScheduler.runCurrent()
                    }

                    advance(Duration.ofMinutes(3))
                    cache.resolve("k1", { it }) { "one" }
                    advance(Duration.ofMinutes(2))
                    cache.resolve("k2", { it }) { "two" }
                    advance(Duration.ofMinutes(8).minusMillis(1))
                    cache.size shouldBe 2
                    cache.resolve("k1", { it }) { error("expected a cache hit before expiry") } shouldBe "one"

                    advance(Duration.ofMillis(1))
                    cache.size shouldBe 1
                    advance(Duration.ofMinutes(2))
                    cache.size shouldBe 0
                }
            }

            it("runs the create callback only once for overlapping requests with the same key") {
                val cache = IdempotencyCache(ManualNanoTime())
                coroutineScope {
                    val creating = CompletableDeferred<Unit>()
                    val finish = CompletableDeferred<Unit>()
                    val first =
                        async {
                            cache.resolve("key", { it }) {
                                creating.complete(Unit)
                                finish.await()
                                "first"
                            }
                        }
                    creating.await()
                    val second =
                        async(start = CoroutineStart.UNDISPATCHED) {
                            cache.resolve("key", { it }) { "duplicate" }
                        }
                    finish.complete(Unit)
                    first.await() shouldBe "first"
                    second.await() shouldBe "first"
                }
            }
        }
    })

@OptIn(ExperimentalCoroutinesApi::class)
private fun TestCoroutineScheduler.currentTimeNanos(): Long = Duration.ofMillis(currentTime).toNanos()

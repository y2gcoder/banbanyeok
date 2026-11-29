@file:OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)

package app.banbanyeok.server.app

import app.banbanyeok.server.app.application.BackgroundLastTrains
import app.banbanyeok.server.app.application.BackgroundRoutes
import app.banbanyeok.server.app.application.BackgroundSlots
import app.banbanyeok.server.app.application.DailyCounter
import app.banbanyeok.server.app.application.RoomResultService
import app.banbanyeok.server.app.application.StatelessRecommendation
import app.banbanyeok.server.app.application.StationDirectory
import app.banbanyeok.server.app.config.AppConfig
import app.banbanyeok.server.app.http.ApiServices
import app.banbanyeok.server.artifact.ArtifactLoader
import app.banbanyeok.server.artifact.LocalFileArtifactStore
import app.banbanyeok.server.artifact.PublishedArtifacts
import app.banbanyeok.server.recommendation.RecommendationService
import app.banbanyeok.server.recommendation.time.HolidayCalendar
import app.banbanyeok.server.recommendation.time.TimeSlotResolver
import app.banbanyeok.server.room.AnonUserService
import app.banbanyeok.server.room.CreateRoomCommand
import app.banbanyeok.server.room.ParticipantInput
import app.banbanyeok.server.room.RoomService
import io.ktor.client.HttpClient
import io.ktor.client.request.HttpRequestBuilder
import io.ktor.client.request.request
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.contentType
import io.ktor.server.testing.ApplicationTestBuilder
import io.ktor.server.testing.testApplication
import io.mockk.Runs
import io.mockk.every
import io.mockk.just
import io.mockk.mockk
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import java.nio.file.Path
import java.time.Clock
import java.time.Duration

/** data/artifacts/dev의 실제 산출물. 읽기 전용이라 모든 테스트가 한 번만 읽어 공유한다. */
object DevArtifacts {
    val dir: Path = Path.of(requireNotNull(System.getProperty("artifacts.dev.dir")))
    val store = LocalFileArtifactStore(dir, UnconfinedTestDispatcher())
    private val loaded by lazy { runBlocking { ArtifactLoader(store).load() } }

    /**
     * 구분 행렬 검사를 마친 디렉터리. 서버([CompositionRoot])는 추천 계산이 [BackgroundSlots.await]로 검사를 기다리지만, 테스트가 만드는
     * RecommendationService는 기다리지 않으므로 여기서 먼저 끝내 둔다(모든 구분 행렬이 보인다).
     */
    val directory: StationDirectory by lazy {
        runBlocking { loaded.slots.join() }
        StationDirectory(loaded.dataSet, BackgroundSlots(loaded.slots), testTimes)
    }

    /** manifest의 막차 수집일(`lastTrainAsOf`). */
    val lastTrainAsOf: String by lazy { requireNotNull(loaded.dataSet.manifest.lastTrainAsOf) }

    /** 검사를 마친 dev 막차 표(lt.bin). */
    val lastTrains: BackgroundLastTrains by lazy {
        runBlocking { loaded.lastTrains.join() }
        BackgroundLastTrains(
            loaded.lastTrains,
            java.time.LocalDate.parse(lastTrainAsOf),
            CompositionRoot.lastTrainPartialDays(loaded.dataSet.manifest.lastTrainPartialDays),
        )
    }

    /** 검사를 마친 dev 노선 그래프(rg.bin, #120). */
    val routes: BackgroundRoutes by lazy {
        runBlocking { loaded.routeGraph.join() }
        BackgroundRoutes(loaded.routeGraph)
    }
    val published: PublishedArtifacts by lazy { PublishedArtifacts(store, loaded) }
    val origins: List<String> get() = directory.originCodes
}

/** 계산 기준 규칙(번들 공휴일 목록). 서버는 CompositionRoot가 한 번 만들고, 테스트는 이것을 공유한다. */
val testTimes = TimeSlotResolver(HolidayCalendar.bundled())

/** 라우트가 쓰는 서비스 묶음. 무상태 유스케이스는 [recommendation]을 감싸서 만든다. */
fun apiServices(
    anon: AnonUserService,
    rooms: RoomService,
    results: RoomResultService,
    recommendation: RecommendationService,
    directory: StationDirectory,
    published: PublishedArtifacts = DevArtifacts.published,
    counter: DailyCounter = DailyCounter {},
) = ApiServices(
    anon,
    rooms,
    results,
    StatelessRecommendation(recommendation, directory),
    directory,
    published,
    testTimes,
    counter,
)

/** HTTP 계층 테스트용: 서비스는 MockK로 대체하고 라우트·오류 형식·인증 헤더·플러그인만 실제로 돌린다. */
class MockedServices {
    val anon = mockk<AnonUserService>()
    val rooms = mockk<RoomService>()
    val results = mockk<RoomResultService>()
    val recommendation = mockk<RecommendationService>()

    fun api() = apiServices(anon, rooms, results, recommendation, DevArtifacts.directory)
}

fun testConfig(env: Map<String, String> = emptyMap()): AppConfig = AppConfig.load(env)

fun withMockedApi(
    config: AppConfig = testConfig(),
    clock: Clock = Clock.systemUTC(),
    block: suspend ApplicationTestBuilder.(MockedServices) -> Unit,
) {
    val services = MockedServices()
    testApplication {
        application { apiModule(config, services.api(), clock) }
        block(services)
    }
}

suspend fun HttpClient.json(
    method: HttpMethod,
    path: String,
    body: String? = null,
    token: String? = null,
    configure: HttpRequestBuilder.() -> Unit = {},
): HttpResponse =
    request(path) {
        this.method = method
        token?.let { header(HttpHeaders.Authorization, "Bearer $it") }
        if (body != null) {
            contentType(ContentType.Application.Json)
            setBody(body)
        }
        configure()
    }

private fun HttpRequestBuilder.header(
    name: String,
    value: String,
) = headers.append(name, value)

/** 직접 움직이는 단조 시간(나노초). [IdempotencyCache]처럼 벽시계 대신 경과 시간으로 판단하는 코드에 넣는다. */
class ManualNanoTime(
    start: Long = 0,
) : () -> Long {
    @Volatile
    private var now = start

    fun advance(duration: Duration) {
        now += duration.toNanos()
    }

    override fun invoke(): Long = now
}

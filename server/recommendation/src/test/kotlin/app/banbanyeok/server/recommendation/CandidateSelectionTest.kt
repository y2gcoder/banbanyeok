package app.banbanyeok.server.recommendation

import app.banbanyeok.core.RankInput
import app.banbanyeok.core.rank
import app.banbanyeok.schema.TimeSlot
import app.banbanyeok.server.recommendation.mapmiddle.MapMiddleRule
import io.kotest.assertions.withClue
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.random.Random

private class MatrixProvider(
    private val matrix: TravelMatrix,
) : TravelTimeProvider {
    override val dataVersion = "test"

    var calls = 0
        private set

    override fun isOrigin(code: String) = true

    override fun measure(
        origins: List<String>,
        slot: TimeSlot,
    ): TravelMatrix {
        calls++
        return matrix
    }
}

private fun fairRequest(
    size: Int,
    selection: List<String>,
) = RecommendRequest(
    List(size) {
        RecommendParticipant("p$it", null, "1${it}0")
    },
    RecommendMode.FAIR,
    candidateCodes = selection,
)

private fun matrix(
    codes: List<String>,
    times: List<List<Int?>>,
) = TravelMatrix(codes, times, times.map { row -> row.map { cell -> cell?.let { it % 3 } } })

private fun JsonObject.seconds(key: String): List<Int?> =
    getValue(key).takeUnless { it == JsonNull }?.jsonArray?.map { it.jsonPrimitive.int } ?: listOf(null, null)

class CandidateSelectionTest :
    DescribeSpec({
        it("ranks each subset in the same order as the full fair ranking restricted to its stations") {
            val random = Random(286)
            repeat(1500) { sample ->
                val people = random.nextInt(2, 5)
                val codes = List(random.nextInt(5, 13)) { it.toString().padStart(3, '0') }
                val selection = codes.shuffled(random).take(random.nextInt(2, 6))
                // 작은 값은 완전 동률을, 큰 값은 표시 분 경계에 걸리는 값과 다양한 순위를 만든다.
                val limit = if (sample % 2 == 0) 4 else 3600
                val times =
                    List(people) {
                        codes.map { if (random.nextInt(7) == 0) null else random.nextInt(limit) }
                    }
                val full = matrix(codes, times)
                val request = fairRequest(people, selection)
                val selectionResult =
                    RecommendationService(
                        MatrixProvider(full),
                        codeNames,
                    ).evaluate(request)
                val ranked =
                    rank(RankInput(request.participants.map { it.id }, codes, times, full.transfers, "fair", 0))
                val expected = ranked.recommendations.map { it.stationCode }.filter { it in selection }
                withClue("생성 표본 $sample") {
                    selectionResult.recommendation.candidates.map { it.stationCode } shouldBe expected
                    selectionResult.recommendation.candidates.map { it.rank } shouldBe (1..expected.size).toList()
                    selectionResult.recommendation.baselineStationCode shouldBe expected.firstOrNull()
                }
            }
        }

        it("keeps partial candidates in selection order and reads one matrix for both rankings") {
            val codes = listOf("100", "101", "102", "103")
            val provider =
                MatrixProvider(matrix(codes, listOf(listOf(901, 600, null, null), listOf(800, 500, 450, null))))
            val service = RecommendationService(provider, codeNames)
            val result = service.evaluate(fairRequest(2, listOf("103", "102", "100")))
            result.recommendation.candidates.map { it.stationCode } shouldBe listOf("100")
            result.partialCandidates?.map { it.stationCode to it.times.map { time -> time?.seconds } } shouldBe
                listOf("103" to listOf(null, null), "102" to listOf(null, 450))
            result.outsideCandidate?.stationCode shouldBe "101"
            result.outsideCandidate?.times?.map { it.seconds } shouldBe listOf(600, 500)
            provider.calls shouldBe 1
        }

        it("omits the outside comparison when the overall winner is already in the selection") {
            val provider = MatrixProvider(matrix(listOf("100", "101"), listOf(listOf(300, 900), listOf(300, 900))))
            val result = RecommendationService(provider, codeNames).evaluate(fairRequest(2, listOf("100")))
            result.outsideCandidate shouldBe null
        }

        it("uses the shared displayed-minute boundaries and shows a winner when selected candidates are unreachable") {
            val file = Path.of(System.getProperty("contracts.dir"), "golden/display-minutes.json")
            val golden =
                Json
                    .parseToJsonElement(file.readText())
                    .jsonObject
                    .getValue("outsideCandidate")
                    .jsonObject
            golden.getValue("minExtraMinutes").jsonPrimitive.int shouldBe MapMiddleRule.MIN_EXTRA_MINUTES
            for (element in golden.getValue("vectors").jsonArray) {
                val vector = element.jsonObject
                val times =
                    vector
                        .seconds(
                            "selectedSeconds",
                        ).zip(vector.seconds("outsideSeconds")) { a, b -> listOf(a, b) }
                val provider = MatrixProvider(matrix(listOf("100", "101"), times))
                val result = RecommendationService(provider, codeNames).evaluate(fairRequest(2, listOf("100")))
                withClue(vector.getValue("id").jsonPrimitive.content) {
                    (result.outsideCandidate != null) shouldBe vector.getValue("shown").jsonPrimitive.boolean
                }
            }
        }
    })

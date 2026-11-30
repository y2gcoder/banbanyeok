package app.banbanyeok.server.app

import app.banbanyeok.schema.StationRegion
import app.banbanyeok.server.room.FakeStationCatalog
import app.banbanyeok.server.room.RoomFixture
import app.banbanyeok.server.room.StationCatalog
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import io.ktor.client.HttpClient
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import io.ktor.server.testing.ApplicationTestBuilder
import io.ktor.server.testing.testApplication
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

private const val CANDIDATE_PATH = "/v1/candidate-rooms"
private val catalog =
    object : StationCatalog by FakeStationCatalog(
        replacedBy = mapOf("111" to "130"),
        meetingStations = setOf("03v", "130", "225"),
    ) {
        override fun regionOf(code: String) = if (code == "225") StationRegion.BUSAN else StationRegion.CAPITAL

        override fun meetingRegionOf(code: String) = regionOf(code)
    }

private fun withCandidateRoomApi(block: suspend ApplicationTestBuilder.() -> Unit) {
    val fixture = RoomFixture(stations = catalog)
    val mocks = MockedServices()
    val services =
        apiServices(
            fixture.anonService,
            fixture.service,
            mocks.results,
            mocks.recommendation,
            DevArtifacts.directory,
        )
    testApplication {
        application { apiModule(testConfig(), services) }
        block()
    }
}

private suspend fun HttpClient.createCandidateRoom(
    candidates: String,
    origin: String = "03v",
) = json(HttpMethod.Post, CANDIDATE_PATH, """{"host":{"originCode":"$origin"},"candidates":$candidates}""") {
    headers.append("Idempotency-Key", "candidate-request")
}

private fun String.field(key: String) =
    Json
        .parseToJsonElement(this)
        .jsonObject
        .getValue(key)
        .jsonPrimitive.content

class CandidateRoomHttpTest :
    DescribeSpec({
        it("creates a fair room in selection order, resolves aliases and scopes idempotency to its path") {
            withCandidateRoomApi {
                val normal =
                    client.json(HttpMethod.Post, "/v1/rooms", """{"mode":"fair","host":{"originCode":"03v"}}""") {
                        headers.append("Idempotency-Key", "candidate-request")
                    }
                val create = client.createCandidateRoom("""["111","03v"]""")
                create.status shouldBe HttpStatusCode.Created
                OpenApiContract.assertValid(HttpMethod.Post, CANDIDATE_PATH, create)
                val body = create.bodyAsText()
                client.createCandidateRoom("""["111","03v"]""").bodyAsText() shouldBe body
                val roomId = body.field("roomId")
                (roomId == normal.bodyAsText().field("roomId")) shouldBe false
                val path = "/v1/rooms/$roomId"
                val response = client.json(HttpMethod.Get, path)
                response.status shouldBe HttpStatusCode.OK
                OpenApiContract.assertValid(HttpMethod.Get, path, response)
                val room = Json.parseToJsonElement(response.bodyAsText()).jsonObject
                room.getValue("mode").jsonPrimitive.content shouldBe "fair"
                room
                    .getValue(
                        "candidates",
                    ).jsonArray
                    .map {
                        it.jsonObject
                            .getValue("stationCode")
                            .jsonPrimitive.content
                    } shouldBe
                    listOf("130", "03v")
            }
        }

        it("rejects out-of-range lists, alias duplicates, ineligible stations and mismatched regions") {
            withCandidateRoomApi {
                val cases =
                    listOf(
                        Triple("""["03v"]""", "03v", "INVALID_CANDIDATES"),
                        Triple("""["000","001","002","003","004","005"]""", "03v", "INVALID_CANDIDATES"),
                        Triple("""["111","130"]""", "03v", "INVALID_CANDIDATES"),
                        Triple("""["03v","31a"]""", "03v", "INVALID_STATION"),
                        Triple("""["03v","225"]""", "03v", "REGION_MISMATCH"),
                        Triple("""["03v","130"]""", "225", "REGION_MISMATCH"),
                    )
                for ((candidates, origin, error) in cases) {
                    val response = client.createCandidateRoom(candidates, origin)
                    response.status shouldBe HttpStatusCode.BadRequest
                    OpenApiContract.assertValid(HttpMethod.Post, CANDIDATE_PATH, response)
                    response.bodyAsText().field("code") shouldBe error
                }
            }
        }

        it("guards the mode and draw start, while accepting ordinary room patches") {
            withCandidateRoomApi {
                val body = client.createCandidateRoom("""["03v","130"]""").bodyAsText()
                val path = "/v1/rooms/${body.field("roomId")}"
                val token = body.field("hostToken")
                val reject =
                    listOf(
                        client.json(HttpMethod.Patch, path, """{"mode":"fast"}""", token),
                        client.json(HttpMethod.Patch, path, """{"favorTarget":"host"}""", token),
                        client.json(HttpMethod.Post, "$path/favor-draw/start", """{"seenVersion":0}""", token),
                    )
                for (response in reject) {
                    response.status shouldBe HttpStatusCode.Conflict
                    response.bodyAsText().field("code") shouldBe "NOT_AVAILABLE_FOR_CANDIDATE_ROOM"
                }
                client
                    .json(HttpMethod.Patch, path, """{"mode":"fair","locked":true,"meetingBand":"evening"}""", token)
                    .status shouldBe HttpStatusCode.OK
            }
        }
    })

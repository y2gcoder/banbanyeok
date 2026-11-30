package app.banbanyeok.server.room

import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import java.sql.SQLException

private fun insertRoom(
    id: String,
    candidates: String,
    mode: String = "fair",
    favorDraw: Boolean = false,
    favorPid: String = "NULL",
) {
    TestDatabase.dataSource.connection.use { connection ->
        connection
            .prepareStatement(
                """
                INSERT INTO rooms (id, host_hash, host_pid, mode, data_version, created_at, last_activity_at, expires_at,
                                   candidate_station_codes, favor_draw, favor_pid)
                VALUES (?, '\x00'::bytea, 'host01', ?, 'test', now(), now(), now() + interval '7 days',
                        $candidates, ?, $favorPid)
                """.trimIndent(),
            ).use {
                it.setString(1, id)
                it.setString(2, mode)
                it.setBoolean(3, favorDraw)
                it.executeUpdate()
            }
    }
}

class CandidateRoomColumnsTest :
    DescribeSpec({
        it("checks array dimensions, element format, size and distinctness") {
            val invalid =
                listOf(
                    "ARRAY[]::text[]",
                    "ARRAY['03v']",
                    "ARRAY['000','001','002','003','004','005']",
                    "ARRAY[['03v','130']]",
                    "'[0:1]={03v,130}'::text[]",
                    "ARRAY['03v','03v']",
                    "ARRAY['03v',NULL]",
                    "ARRAY['03v','UPP']",
                )
            for (array in invalid) {
                shouldThrow<SQLException> { insertRoom(freshId(), array) }.sqlState shouldBe "23514"
            }
        }

        it("keeps candidate rooms fair without a draw or favor target") {
            val codes = "ARRAY['03v','130']"
            shouldThrow<SQLException> { insertRoom(freshId(), codes, mode = "fast") }.sqlState shouldBe "23514"
            shouldThrow<SQLException> { insertRoom(freshId(), codes, "favor", favorDraw = true) }.sqlState shouldBe
                "23514"
            shouldThrow<SQLException> { insertRoom(freshId(), codes, favorPid = "'host01'") }.sqlState shouldBe "23514"
        }

        it("prevents writes that change a candidate room's selection or region") {
            val id = freshId()
            insertRoom(id, "ARRAY['03v','130']")
            TestDatabase.dataSource.connection.use { connection ->
                val changes =
                    listOf(
                        "candidate_station_codes = NULL",
                        "candidate_station_codes = ARRAY['130','03v']",
                        "region = 'busan'",
                    )
                for (change in changes) {
                    shouldThrow<SQLException> {
                        connection.prepareStatement("UPDATE rooms SET $change WHERE id = ?").use {
                            it.setString(1, id)
                            it.executeUpdate()
                        }
                    }.sqlState shouldBe "23514"
                }
            }
        }
    })

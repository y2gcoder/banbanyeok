package app.banbanyeok.links

import app.banbanyeok.schema.StationCode
import app.banbanyeok.schema.TimeSlot
import io.kotest.matchers.shouldBe
import io.kotest.matchers.string.shouldMatch
import io.kotest.matchers.types.shouldBeInstanceOf
import io.kotest.property.Arb
import io.kotest.property.arbitrary.Codepoint
import io.kotest.property.arbitrary.arbitrary
import io.kotest.property.arbitrary.az
import io.kotest.property.arbitrary.choice
import io.kotest.property.arbitrary.codepoints
import io.kotest.property.arbitrary.egyptianHieroglyphs
import io.kotest.property.arbitrary.element
import io.kotest.property.arbitrary.filter
import io.kotest.property.arbitrary.int
import io.kotest.property.arbitrary.list
import io.kotest.property.arbitrary.map
import io.kotest.property.arbitrary.orNull
import io.kotest.property.arbitrary.string
import io.kotest.property.checkAll
import kotlinx.coroutines.test.runTest
import kotlin.test.Test

/**
 * 유효한 [ShareLink]라면 무엇이든 정규형 쿼리로 쓰고 다시 읽을 수 있다. 벡터([LinkVectorsTest])가 정한 경우 밖의 조합(역 코드 전체, 배려 위치,
 * 모든 구분, 한글·이모지·빈 별칭)을 생성해 왕복을 본다.
 */
class ShareLinkCodecPropertiesTest {
    @Test
    fun encodedQueryDecodesAndReencodesToItself() =
        runTest {
            checkAll(ITERATIONS, shareLinks) { link ->
                val query = ShareLinkCodec.encodeQuery(link)
                val decoded = ShareLinkCodec.decodeQuery(query).shouldBeInstanceOf<LinkDecoding.Success>()
                ShareLinkCodec.encodeQuery(decoded.link) shouldBe query
                decoded.link shouldBe link.normalized()
            }
        }

    @Test
    fun encodedQueryKeepsCanonicalKeyOrder() =
        runTest {
            checkAll(ITERATIONS, shareLinks) { link ->
                ShareLinkCodec.encodeQuery(link) shouldMatch CANONICAL_QUERY
            }
        }

    /** 공유 앱·메신저가 값을 퍼센트 인코딩해 넘겨도(예: `.`→`%2E`) 같은 링크로 읽는다. */
    @Test
    fun percentEncodedValuesDecodeToTheSameLink() =
        runTest {
            checkAll(ITERATIONS, shareLinks) { link ->
                val query = ShareLinkCodec.encodeQuery(link)
                val escaped =
                    query.split('&').joinToString("&") { pair ->
                        val key = pair.substringBefore('=')
                        "$key=${escapeAll(pair.substringAfter('='))}"
                    }
                val decoded = ShareLinkCodec.decodeQuery(escaped).shouldBeInstanceOf<LinkDecoding.Success>()
                ShareLinkCodec.encodeQuery(decoded.link) shouldBe query
            }
        }

    private companion object {
        const val ITERATIONS = 2_000

        /** `v`→`o`→`m`→`t`→`n` 순서, 쓰는 글자는 `A-Za-z0-9-_.=&`뿐이다(contracts/data-format.md §7). */
        val CANONICAL_QUERY =
            Regex(
                "v=2&o=[0-9a-z]{3}(\\.[0-9a-z]{3}){1,3}&m=(f|q|p[0-3])&t=[a-z]+-[a-z]+(&n=[A-Za-z0-9_-]*(\\.[A-Za-z0-9_-]*){1,3})?",
            )

        val stationCodes: Arb<StationCode> = Arb.int(0 until StationCode.CAPACITY).map(StationCode::ofValue)

        val hangul: Arb<Codepoint> = Arb.int(0xAC00..0xD7A3).map(::Codepoint)

        /** 유니코드 스칼라 값 전체(짝 없는 서로게이트는 [ShareLink]가 받지 않는다). */
        val scalarValues: Arb<Codepoint> = Arb.codepoints().filter { it.value !in 0xD800..0xDFFF }

        val nicknames: Arb<String?> =
            Arb
                .string(
                    0..NicknameRules.MAX_CODE_POINTS,
                    Arb.choice(hangul, Codepoint.az(), Codepoint.egyptianHieroglyphs(), scalarValues),
                ).orNull(nullProbability = 0.2)

        val shareLinks: Arb<ShareLink> =
            arbitrary {
                val origins = Arb.list(stationCodes, ShareLink.MIN_ORIGINS..ShareLink.MAX_ORIGINS).bind()
                val mode =
                    Arb
                        .choice(
                            Arb.element(LinkMode.Fair, LinkMode.Fast),
                            Arb.int(origins.indices).map { index -> LinkMode.Favor(index) },
                        ).bind()
                val names = Arb.list(nicknames, origins.size..origins.size).orNull(nullProbability = 0.3).bind()
                ShareLink(origins, mode, names, Arb.element(TimeSlot.ALL).bind())
            }

        /** 디코더는 빈 별칭을 null로, 별칭이 하나도 없으면 목록을 null로 읽는다. */
        fun ShareLink.normalized(): ShareLink {
            val names = nicknames?.map { name -> name?.ifEmpty { null } }
            return copy(nicknames = names?.takeIf { list -> list.any { it != null } })
        }

        fun escapeAll(value: String): String =
            value.encodeToByteArray().joinToString("") { byte ->
                "%" + (byte.toInt() and 0xFF).toString(16).uppercase().padStart(2, '0')
            }
    }
}

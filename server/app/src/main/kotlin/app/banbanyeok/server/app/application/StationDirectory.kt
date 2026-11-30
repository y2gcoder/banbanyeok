package app.banbanyeok.server.app.application

import app.banbanyeok.schema.DataSet
import app.banbanyeok.schema.REGIONAL_REGISTRY_SCHEMA_VERSION
import app.banbanyeok.schema.StationRegion
import app.banbanyeok.server.recommendation.OdTravelTimeProvider
import app.banbanyeok.server.recommendation.SlotMatrices
import app.banbanyeok.server.recommendation.SlotReadiness
import app.banbanyeok.server.recommendation.StationNames
import app.banbanyeok.server.recommendation.TravelTimeProvider
import app.banbanyeok.server.recommendation.mapmiddle.GeoPoint
import app.banbanyeok.server.recommendation.mapmiddle.StationLocations
import app.banbanyeok.server.recommendation.time.TimeSlotResolver
import app.banbanyeok.server.room.Meeting
import app.banbanyeok.server.room.StationCatalog

/**
 * 현재 산출물(DataSet) 하나를 기능 모듈들이 각자 필요한 포트로 보여 준다. 기능 모듈끼리 서로 알지 못하므로
 * 이 연결은 app(조립 지점)에서 한다.
 */
class StationDirectory(
    dataSet: DataSet,
    /**
     * 기본 구분을 뺀 구분 행렬. 서버는 [BackgroundSlots](기다림은 추천 계산이 그 [BackgroundSlots.await]로 한다), 테스트는 이미 읽은
     * 데이터 세트의 행렬.
     */
    slots: SlotMatrices = SlotMatrices { dataSet.odSlots[it] },
    /** 약속 날짜·시각 → 구분. 방 결과 계산과 같은 규칙이어야 참가자 검사([departs])가 결과와 같은 구분을 본다. */
    private val times: TimeSlotResolver,
    /** 방 쓰기가 결과 계산처럼 구분 행렬을 기다린다. 서버는 [slots]와 같은 [BackgroundSlots]. */
    private val slotsReady: SlotReadiness = SlotReadiness {},
) : StationCatalog,
    CanonicalStations,
    StationNames,
    StationLocations {
    private val names: Map<String, String> = dataSet.registry.stations.associate { it.code to it.name }

    /**
     * 권역 레지스트리(2판)만 역마다 권역을 적는다. 1판 산출물의 레지스트리에는 부산 역도 권역 없이 있으므로 null로 두고, OD 출발역만
     * 수도권으로 본다(1~4세대 OD는 수도권만 담는다). 그 밖의 코드는 권역을 모른다.
     */
    private val regions: Map<String, StationRegion>? =
        dataSet.registry.stations
            .takeIf { dataSet.registry.schemaVersion == REGIONAL_REGISTRY_SCHEMA_VERSION }
            ?.associate { it.code to requireNotNull(it.region) }
    private val points: Map<String, GeoPoint> =
        dataSet.registry.stations.associate { it.code to GeoPoint(it.lat, it.lng) }
    private val replacements: Map<String, String> =
        dataSet.registry.stations
            .mapNotNull { station -> station.replacedBy?.let { station.code to it } }
            .toMap()
    private val travelTimes: TravelTimeProvider =
        OdTravelTimeProvider(dataSet.od, dataSet.manifest.dataVersion, slots, regions, dataSet.manifest.regionCoverage)
    val travel: TravelTimeProvider get() = travelTimes

    override val dataVersion: String = dataSet.manifest.dataVersion

    /** 출발역으로 쓸 수 있는 코드(od.bin의 출발역 축). */
    val originCodes: List<String> = List(dataSet.od.originCount) { dataSet.od.originCode(it).toString() }

    override fun isOrigin(code: String): Boolean = travelTimes.isOrigin(code)

    override fun regionOf(code: String): StationRegion? = travelTimes.regionOf(code)

    override fun departs(
        code: String,
        meeting: Meeting,
    ): Boolean = travelTimes.departs(code, slotOf(meeting))

    override suspend fun awaitSchedule(
        code: String,
        meeting: Meeting,
    ) {
        val slot = slotOf(meeting)
        if (travelTimes.needsSlotMatrix(canonical(code), slot)) slotsReady.await(slot)
    }

    private fun slotOf(meeting: Meeting) = times.resolve(meeting.date, meeting.time, meeting.band).slot

    private val meetingCodes: Set<String> =
        List(dataSet.od.candidateCount) {
            dataSet.od.candidateCode(it).toString()
        }.toSet()

    override fun isMeetingStation(code: String): Boolean = code in meetingCodes

    override fun meetingRegionOf(code: String): StationRegion? =
        if (regions == null) StationRegion.CAPITAL.takeIf { isMeetingStation(code) } else regions[code]

    override fun nameOf(code: String): String? = names[code]

    override fun locate(code: String): GeoPoint? = points[code]

    /**
     * 폐기된 코드를 replacedBy 사슬의 끝(active 코드)으로 바꾼다. 사슬의 순환·끊김은 파이프라인 게이트가 막지만, 여기서도
     * 레지스트리 크기만큼만 따라가 끝나지 않는 일은 없게 한다.
     */
    override fun canonical(code: String): String =
        generateSequence(code) { replacements[it] }.take(replacements.size + 1).last()

    /** 출발역 표시 이름. 레지스트리에 없으면 null. */
    fun displayName(code: String?): String? = code?.let(names::get)
}

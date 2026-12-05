/**
 * 방 미리보기 그림(`/r/<id>/og`, `SharedCard`)의 표본. 그리기 검사(`og-render.test.tsx`)와 그림 버전 해시(`og-image-version.test.ts`)가
 * 같이 쓴다: 여기 값을 바꾸면 해시가 달라지므로 `ROOM_OG_IMAGE_VERSION`을 함께 올린다. 입력은 서버 미리보기(`RoomPreview`) 그대로다.
 * `lastTrains`는 막차 줄 스위치(`ROOM_PREVIEW_LAST_TRAIN`, 지금 켜져 있다)를 켰을 때 사람마다 그려지는 줄이다. `middle`은 그림 맨 아래의
 * "지도 한가운데였다면" 비교 문장(#68 2단계)이고, 없으면 null이다.
 */
import type { RoomPreview } from "@/lib/api/types";

type Result = Extract<RoomPreview, { stage: "result" }>;

const ROOM: Result["room"] = {
  roomId: "qt7yvmsht3",
  shareVersion: 9,
  participantCount: 3,
  canJoin: true,
  meetingDate: "2026-11-21",
  meetingTime: "19:30",
  meetingBand: "evening",
  timeBasis: {
    timeSlot: "saturday-evening",
    requestedTimeSlot: "saturday-evening",
    dayType: "saturday",
    band: "evening",
    label: "토요일 저녁",
    holidayName: null,
  },
};

/** 03:00 전 약속은 전날(금요일) 운행일의 밤이다. */
const DAWN_BASIS: Result["room"]["timeBasis"] = {
  timeSlot: "weekday-night",
  requestedTimeSlot: "weekday-night",
  dayType: "weekday",
  band: "night",
  label: "평일 밤",
  holidayName: null,
};

const STATION: Result["station"] = {
  stationCode: "s1q",
  stationName: "동대문역사문화공원",
  // 막차(#62): 출발역을 숨긴 "참가자 2"에게는 서버가 키를 주지 않는다.
  times: [
    {
      label: "민수",
      seconds: 1349,
      lastTrain: { kind: "direct", minute: 1443, boundFor: { stationCode: "dzc", stationName: "광교" } },
    },
    { label: "참가자 2", seconds: 1287 },
    {
      label: "지연이와 함께 오는 아주 긴 이름",
      seconds: 1164,
      lastTrain: { kind: "margin", minute: 1389, transfer: true },
    },
  ],
};

/** 신도림: 강남 방면 직행 막차가 금요일 운행일 24:27(= 토요일 00:27), 토요일 운행일에는 23:27이다. */
function sindorim(directMinute: number): Result["station"] {
  return {
    stationCode: "eza",
    stationName: "신도림",
    times: [
      {
        label: "강남",
        seconds: 1500,
        lastTrain: { kind: "direct", minute: directMinute, boundFor: { stationCode: "kf1", stationName: "삼성" } },
      },
      { label: "지연", seconds: 1320, lastTrain: { kind: "margin", minute: directMinute - 21, transfer: true } },
    ],
  };
}

export const ROOM_CASES: {
  id: string;
  preview: RoomPreview;
  lastTrains: (string | null)[];
  middle?: string | null;
}[] = [
  {
    id: "room-result-favor",
    preview: {
      stage: "result",
      room: ROOM,
      dataVersion: "1",
      basis: { mode: "favor", favorLabel: "민수" },
      station: STATION,
    },
    lastTrains: ["막차 다음 날 00:03", null, "늦어도 23:00"],
  },
  {
    id: "room-decided",
    preview: {
      stage: "decided",
      room: ROOM,
      dataVersion: "1",
      basis: { mode: "fair", favorLabel: null },
      station: { ...STATION, times: [...STATION.times.slice(0, 2), { label: "🎂", seconds: null }] },
      decidedBy: "참가자 2",
      decidedAt: "2026-11-17T10:00:00Z",
    },
    lastTrains: ["막차 다음 날 00:03", null, null],
  },
  {
    // 4명: 가장 긴 줄 "늦어도 다음 날 00:00"과 확인 필요(줄 없음)가 섞인다.
    id: "room-four-next-day",
    preview: {
      stage: "result",
      room: { ...ROOM, participantCount: 4, canJoin: false },
      dataVersion: "1",
      basis: { mode: "fair", favorLabel: null },
      station: {
        stationCode: "1k0",
        stationName: "금정",
        times: [
          { label: "강남", seconds: 2340, lastTrain: { kind: "margin", minute: 1449, transfer: true } },
          { label: "참가자 2", seconds: 3060 },
          { label: "고색", seconds: 1500, lastTrain: { kind: "check" } },
          { label: "홍대입구", seconds: 3120, lastTrain: { kind: "margin", minute: 1423, transfer: true } },
        ],
      },
    },
    lastTrains: ["늦어도 다음 날 00:00", null, null, "늦어도 23:40"],
  },
  {
    // 토요일 02:59 약속(금요일 운행일): 토요일 00:27 막차와 00:00 여유 시각은 약속보다 먼저라 귀가 시각으로 그리지 않는다.
    id: "room-dawn-before",
    preview: {
      stage: "result",
      room: { ...ROOM, meetingDate: "2026-11-28", meetingTime: "02:59", meetingBand: "night", timeBasis: DAWN_BASIS },
      dataVersion: "1",
      basis: { mode: "fair", favorLabel: null },
      station: sindorim(1467),
    },
    lastTrains: [null, null],
  },
  {
    // 같은 날 03:00 약속(토요일 운행일): 그날 밤 23:27 막차는 약속 뒤다.
    id: "room-dawn-after",
    preview: {
      stage: "result",
      room: { ...ROOM, meetingDate: "2026-11-28", meetingTime: "03:00", meetingBand: "night" },
      dataVersion: "1",
      basis: { mode: "fair", favorLabel: null },
      station: sindorim(1407),
    },
    lastTrains: ["막차 23:27", "늦어도 23:00"],
  },
  {
    // 지도 한가운데(#68 2단계): 홍대입구·잠실 방(공평, 아무도 숨기지 않음). 1위 신당(21분·22분), 지도 한가운데 한강진(23분·36분).
    id: "room-result-middle",
    preview: {
      stage: "result",
      room: { ...ROOM, participantCount: 2 },
      dataVersion: "1",
      basis: { mode: "fair", favorLabel: null },
      station: {
        stationCode: "7gf",
        stationName: "신당",
        times: [
          {
            label: "민수",
            seconds: 1271,
            lastTrain: { kind: "direct", minute: 1447, boundFor: { stationCode: "ryf", stationName: "홍대입구" } },
          },
          { label: "잠실", seconds: 1301, lastTrain: { kind: "check" } },
        ],
      },
      mapMiddle: {
        stationCode: "j7v",
        stationName: "한강진",
        times: [
          { label: "민수", seconds: 1412 },
          { label: "잠실", seconds: 2159 },
        ],
      },
    },
    lastTrains: ["막차 다음 날 00:07", null],
    middle: "지도 한가운데인 한강진역이면 잠실은 14분 더 걸려요",
  },
  {
    // 가장 긴 비교 문장: 4명, 들어올 수 없는 방, 평일 낮이 아닌 기준, 긴 역 이름, 이름이 6자를 넘어 "가장 오래 걸리는 사람은".
    id: "room-four-middle-long",
    preview: {
      stage: "result",
      room: { ...ROOM, participantCount: 4, canJoin: false },
      dataVersion: "1",
      basis: { mode: "fair", favorLabel: null },
      station: {
        stationCode: "1k0",
        stationName: "금정",
        times: [
          { label: "강남", seconds: 2340, lastTrain: { kind: "margin", minute: 1449, transfer: true } },
          { label: "지연이와 함께 오는 아주 긴 이름", seconds: 2400 },
          { label: "고색", seconds: 1500, lastTrain: { kind: "check" } },
          { label: "홍대입구", seconds: 2520, lastTrain: { kind: "margin", minute: 1423, transfer: true } },
        ],
      },
      mapMiddle: {
        stationCode: "s1q",
        stationName: "동대문역사문화공원",
        times: [
          { label: "강남", seconds: 1500 },
          { label: "지연이와 함께 오는 아주 긴 이름", seconds: 3600 },
          { label: "고색", seconds: 3300 },
          { label: "홍대입구", seconds: 1400 },
        ],
      },
    },
    lastTrains: ["늦어도 다음 날 00:00", null, null, "늦어도 23:40"],
    middle: "지도 한가운데인 동대문역사문화공원역이면 가장 오래 걸리는 사람은 20분 더 걸려요",
  },
];

/** 뽑기 방에서 뽑은 뒤의 결과 단계(#172): 결과를 숨긴 그림(`teaser`). 이름만 있고 역·시간·당첨자 강조가 없다. */
export const ROOM_DRAW_TEASER: RoomPreview = {
  stage: "result",
  room: ROOM,
  dataVersion: "1",
  basis: { mode: "favor", favorLabel: "민수", drawRound: 1 },
  station: STATION,
};

/**
 * 방장이 대신 넣은 칸이 있는 방(#227)의 미리보기. 서버가 주는 모양 그대로다: 이름은 순번, 시간은 null이고 막차·지도 한가운데 비교가 없다.
 * 뽑기 전(공평하게), 뽑은 뒤, 정한 역 세 단계다. 그림은 노선만 그리고 이름·시간이 없다.
 */
const HOST_ENTERED_ROOM: Result["room"] = { ...ROOM, canJoin: false, enteredByHost: true };
const HOST_ENTERED_STATION: Result["station"] = {
  stationCode: "s1q",
  stationName: "동대문역사문화공원",
  times: [
    { label: "참가자 1", seconds: null },
    { label: "참가자 2", seconds: null },
    { label: "참가자 3", seconds: null },
  ],
};

export const ROOM_HOST_ENTERED: { id: string; preview: RoomPreview }[] = [
  {
    id: "host-entered-before-draw",
    preview: {
      stage: "result",
      room: HOST_ENTERED_ROOM,
      dataVersion: "1",
      basis: { mode: "fair", favorLabel: null },
      station: HOST_ENTERED_STATION,
    },
  },
  {
    id: "host-entered-drawn",
    preview: {
      stage: "result",
      room: HOST_ENTERED_ROOM,
      dataVersion: "1",
      basis: { mode: "favor", favorLabel: "참가자 2", drawRound: 1 },
      station: HOST_ENTERED_STATION,
    },
  },
  {
    id: "host-entered-decided",
    preview: {
      stage: "decided",
      room: HOST_ENTERED_ROOM,
      dataVersion: "1",
      basis: { mode: "favor", favorLabel: "참가자 2", drawRound: 1 },
      station: HOST_ENTERED_STATION,
      decidedBy: "참가자 1",
      decidedAt: "2026-11-20T10:00:00Z",
    },
  },
];

/** 후보 비교 방(#286)의 후보. 방장이 고른 순서. */
const PICKED = [
  { stationCode: "k3a", stationName: "강남" },
  { stationCode: "ryf", stationName: "홍대입구" },
  { stationCode: "bvq", stationName: "성수" },
  { stationCode: "7my", stationName: "종로3가" },
  { stationCode: "s1q", stationName: "동대문역사문화공원" },
];

/** 후보 비교 방: 모으는 중의 초대 그림(후보 이름만)과 결과 그림("후보 5곳 중 공평하게 고름"). */
export const ROOM_CANDIDATE_INVITE: RoomPreview = {
  stage: "collecting",
  room: { ...ROOM, participantCount: 1, candidates: PICKED },
};

export const ROOM_CANDIDATE_RESULT: RoomPreview = {
  stage: "result",
  room: { ...ROOM, candidates: PICKED },
  dataVersion: "1",
  basis: { mode: "fair", favorLabel: null },
  station: STATION,
};

const NO_MEETING = { meetingDate: null, meetingTime: null, meetingBand: null } as const;
const collecting = (room: Partial<Result["room"]>): RoomPreview => ({
  stage: "collecting",
  room: { ...ROOM, ...room },
});

/**
 * 모으는 중의 초대 그림(#292): 약속 없음·시간대만·시각까지, 넣은 인원 0·1·3, 들어올 수 없는 방(잠김·정원), 후보 비교 방의 긴 후보 이름과
 * 약속·인원. `invite-*`는 PR 캡처의 파일 이름이다.
 */
export const ROOM_INVITE_CASES: { id: string; preview: RoomPreview }[] = [
  { id: "invite-empty", preview: collecting({ ...NO_MEETING, participantCount: 0 }) },
  { id: "invite-one-no-date", preview: collecting({ ...NO_MEETING, participantCount: 1 }) },
  { id: "invite-band-no-date", preview: collecting({ ...NO_MEETING, meetingBand: "evening", participantCount: 1 }) },
  {
    id: "invite-one-band",
    preview: collecting({ meetingDate: "2026-12-13", meetingTime: null, meetingBand: "evening", participantCount: 1 }),
  },
  {
    id: "invite-three-long-date",
    preview: collecting({ meetingDate: "2026-12-31", meetingTime: "23:30", meetingBand: null, participantCount: 3 }),
  },
  { id: "invite-locked", preview: collecting({ participantCount: 2, canJoin: false }) },
  { id: "invite-full", preview: collecting({ ...NO_MEETING, participantCount: 4, canJoin: false }) },
  { id: "invite-locked-empty", preview: collecting({ ...NO_MEETING, participantCount: 0, canJoin: false }) },
  { id: "invite-candidate-no-date", preview: collecting({ ...NO_MEETING, participantCount: 0, candidates: PICKED }) },
  {
    id: "invite-candidate-three-long-date",
    preview: collecting({
      meetingDate: "2026-12-31",
      meetingTime: "23:30",
      meetingBand: null,
      participantCount: 3,
      candidates: PICKED,
    }),
  },
  { id: "invite-candidate-locked", preview: collecting({ participantCount: 2, canJoin: false, candidates: PICKED }) },
  {
    id: "invite-candidate-locked-empty",
    preview: collecting({ ...NO_MEETING, participantCount: 0, canJoin: false, candidates: PICKED }),
  },
];

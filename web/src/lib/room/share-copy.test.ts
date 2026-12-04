import { describe, expect, it } from "vitest";
import type { RoomPreview, TimeBasis } from "@/lib/api/types";
import { ROOM_OG_IMAGE_VERSION, ROOM_SHARE_POLICY_VERSION, SITE_OG_IMAGE_PATH } from "@/lib/copy/og-text";
import { kakaoFeedSettings } from "@/lib/share/kakao";
import { meetingWhenText } from "@/lib/when/dates";
import {
  INVITE_COPY,
  ROOM_PREVIEW_LAST_TRAIN,
  roomKakaoMessage,
  roomPreviewImagePath,
  roomShareCopy,
} from "./share-copy";

const WEEKDAY_DAY: TimeBasis = {
  timeSlot: "weekday-day",
  requestedTimeSlot: "weekday-day",
  dayType: "weekday",
  band: "day",
  label: "평일 낮",
  holidayName: null,
};
const SATURDAY_EVENING: TimeBasis = {
  ...WEEKDAY_DAY,
  timeSlot: "saturday-evening",
  requestedTimeSlot: "saturday-evening",
  dayType: "saturday",
  band: "evening",
  label: "토요일 저녁",
};

type Room = Extract<RoomPreview, { stage: "result" }>["room"];

const room = (over: Partial<Room> = {}): Room => ({
  roomId: "qt7yvmsht3",
  shareVersion: 5,
  participantCount: 3,
  canJoin: true,
  meetingDate: null,
  meetingTime: null,
  meetingBand: null,
  timeBasis: WEEKDAY_DAY,
  ...over,
});

/** 민수(강남) 22분 29초, 역 이름이 없는 사람(서버가 "참가자 2"로 준다) 21분 27초, 홍대입구(이름 없음) 19분 24초. */
const TIMES = [
  { label: "민수", seconds: 1349 },
  { label: "참가자 2", seconds: 1287 },
  { label: "홍대입구", seconds: 1164 },
];

const result = (over: Partial<Extract<RoomPreview, { stage: "result" }>> = {}): RoomPreview => ({
  stage: "result",
  room: room(),
  dataVersion: "20261115.8",
  basis: { mode: "fair", favorLabel: null },
  station: { stationCode: "s1q", stationName: "동대문역사문화공원", times: TIMES },
  ...over,
});

const decided = (over: Partial<Extract<RoomPreview, { stage: "decided" }>> = {}): RoomPreview => ({
  stage: "decided",
  room: room({ meetingDate: "2026-11-21", meetingBand: "evening", timeBasis: SATURDAY_EVENING }),
  dataVersion: "20261115.8",
  basis: { mode: "fair", favorLabel: null },
  station: { stationCode: "k3a", stationName: "강남", times: TIMES },
  decidedBy: "민수",
  decidedAt: "2026-11-17T10:00:00Z",
  ...over,
});

describe("방 공유 문구", () => {
  it("미리보기를 못 받았을 때의 초대 문구는 방 내용이 없다", () => {
    expect(INVITE_COPY.preview.title).toBe("같이 만날 역 정해요");
    // 출발역 숨기기는 새로 쓸 수 없으므로(ADR-0007) 초대 문구에 넣지 않는다.
    expect(INVITE_COPY.message.text).toBe("각자 출발역을 넣으면 모두에게 공평한 만날 역을 계산해 줘요.");
    expect(INVITE_COPY.preview.description).not.toMatch(/숨/);
    expect(INVITE_COPY.message.button).toBe("카톡으로 보내기");
    expect(INVITE_COPY.card).toBeNull();
  });

  it("결과가 있고 더 들어올 수 있으면 지금 1위와 각자 시간, 아직 안 넣은 사람에게 한 마디", () => {
    const copy = roomShareCopy(result());
    expect(copy.stage).toBe("result");
    expect(copy.preview.title).toBe("지금은 동대문역사문화공원이 제일 공평해요");
    expect(copy.preview.description).toBe("아직이면 출발역 넣어 주세요 · 민수 22분 · 참가자 2 21분 · 홍대입구 19분");
    expect(copy.message).toEqual({
      title: copy.preview.title,
      text: copy.preview.description,
      button: "카톡으로 결과 보내기",
    });
  });

  it("방의 기본 기준에 따라 제목의 이유가 바뀌고, 조사는 역 이름 받침을 따른다", () => {
    const station = { stationCode: "ryf", stationName: "홍대입구", times: TIMES };
    expect(roomShareCopy(result({ station, basis: { mode: "fast", favorLabel: null } })).preview.title).toBe(
      "지금은 홍대입구가 제일 빨라요",
    );
    expect(roomShareCopy(result({ basis: { mode: "favor", favorLabel: "민수" } })).preview.title).toBe(
      "지금은 민수 쪽으로 동대문역사문화공원이 좋아요",
    );
  });

  it("뽑기 방에서 뽑은 뒤 메신저 미리보기(og 제목·설명·그림)와 공유 문구에는 당첨자와 1위 역·시간을 넣지 않는다(미리보기 응답은 그대로, #172)", () => {
    const basis = { mode: "favor" as const, favorLabel: "민수", drawRound: 1 };
    const open = roomShareCopy(result({ basis }));
    expect(open.preview.title).toBe("사다리 결과가 나왔어요! 누구 쪽일까요?");
    expect(open.preview.description).toBe(
      "아직이면 출발역 넣어 주세요 · 민수 · 참가자 2 · 홍대입구 · 사다리 결과는 방에서 확인해요",
    );
    expect(open.message.title).toBe(open.preview.title);
    const full = roomShareCopy(result({ basis, room: room({ canJoin: false }) }));
    expect(full.preview.description).toBe("민수 · 참가자 2 · 홍대입구 · 사다리 결과는 방에서 확인해요");
    for (const copy of [open, full]) {
      const all = JSON.stringify(copy);
      expect(all).not.toContain("동대문역사문화공원");
      expect(all).not.toContain("민수 쪽으로");
      expect(all).not.toMatch(/\d+분/);
      expect(copy.card?.stationCode).toBeUndefined();
      expect(copy.card?.teaser).toBe(true);
      expect(copy.card?.people.map((p) => [p.name, p.minutes, p.favored])).toEqual([
        ["민수", null, false],
        ["참가자 2", null, false],
        ["홍대입구", null, false],
      ]);
    }
    // 뽑기 전(서버가 공평하게로 주고 회차가 없다)과 정한 역 단계는 지금 그대로다.
    expect(roomShareCopy(result()).preview.title).toBe("지금은 동대문역사문화공원이 제일 공평해요");
    expect(roomShareCopy(decided({ basis })).preview.title).toBe("강남에서 만나요");
  });

  it("더 들어올 수 없으면(정원·잠김) 초대 없이 '에서 볼까?'와 각자 시간·기준", () => {
    const copy = roomShareCopy(result({ room: room({ canJoin: false, timeBasis: SATURDAY_EVENING }) }));
    expect(copy.preview.title).toBe("동대문역사문화공원에서 볼까?");
    expect(copy.preview.description).toBe(
      "민수 22분 · 참가자 2 21분 · 홍대입구 19분 · 공평하게 고름 · 토요일 저녁 기준",
    );
    expect(copy.preview.description).not.toContain("출발역 넣어");
  });

  it("정한 역은 '에서 만나요', 정한 사람과 약속, 각자 시간이고 초대 문구가 없다", () => {
    const copy = roomShareCopy(decided());
    expect(copy.stage).toBe("decided");
    expect(copy.preview.title).toBe("강남에서 만나요");
    expect(copy.preview.description).toBe(
      "민수가 정했어요 · 11월 21일 (토) 저녁 · 민수 22분 · 참가자 2 21분 · 홍대입구 19분",
    );
    expect(copy.message.button).toBe("카톡으로 정한 역 알리기");
    expect(copy.card).toMatchObject({
      stationName: "강남",
      suffix: "에서 만나요",
      footer: { main: "민수가 정했어요", sub: "11월 21일 (토) 저녁" },
    });
  });

  it("정한 사람은 서버가 준 '참가자 N'으로, 약속이 없으면 그 칸을 뺀다", () => {
    const copy = roomShareCopy(decided({ decidedBy: "참가자 2", room: room() }));
    expect(copy.preview.description).toBe("참가자 2가 정했어요 · 민수 22분 · 참가자 2 21분 · 홍대입구 19분");
    expect(copy.card?.footer).toEqual({ main: "참가자 2가 정했어요", sub: "가장 오래 걸려도 22분" });
  });

  it("정한 역이 상위 3곳 밖이라 누군가 갈 수 없으면 글에서는 빼고 그림에는 남긴다", () => {
    const times = [
      { label: "민수", seconds: 600 },
      { label: "참가자 2", seconds: null },
    ];
    const copy = roomShareCopy(decided({ station: { stationCode: "zzz", stationName: "소요산", times } }));
    expect(copy.preview.description).toBe("민수가 정했어요 · 11월 21일 (토) 저녁 · 민수 10분");
    expect(copy.card?.people).toEqual([
      { name: "민수", minutes: 10, favored: false },
      { name: "참가자 2", minutes: null, favored: false },
    ]);
  });

  it("시간은 화면과 같은 반올림 규칙(30초 올림)", () => {
    const times = [
      { label: "가", seconds: 29 },
      { label: "나", seconds: 30 },
    ];
    expect(roomShareCopy(result({ station: { stationCode: "s1q", stationName: "신촌", times } })).card?.people).toEqual(
      [
        { name: "가", minutes: 0, favored: false },
        { name: "나", minutes: 1, favored: false },
      ],
    );
  });

  it("긴 이름은 글에는 그대로, 그림에는 글꼴에 있는 글자만 잘라서 넣는다", () => {
    const long = "지연이와 함께 오는 아주 긴 이름";
    const emoji = "🎂🎂";
    const times = [
      { label: long, seconds: 600 },
      { label: emoji, seconds: 700 },
    ];
    const copy = roomShareCopy(result({ station: { stationCode: "s1q", stationName: "신촌", times } }));
    expect(copy.preview.description).toContain(`${long} 10분`);
    expect(copy.card?.people.map((p) => p.name)).toEqual(["지연이와 함께…이름", "참가자 2"]);
  });

  it("배려 기준이면 그 사람의 노선만 진하게 그린다(정한 역은 기준과 무관하게 모두 같게)", () => {
    const favor = roomShareCopy(result({ basis: { mode: "favor", favorLabel: "홍대입구" } }));
    expect(favor.card?.people.map((p) => p.favored)).toEqual([false, false, true]);
    expect(favor.card?.modeLine).toBe("홍대입구 쪽으로 고름");
    const done = roomShareCopy(decided({ basis: { mode: "favor", favorLabel: "홍대입구" } }));
    expect(done.card?.people.map((p) => p.favored)).toEqual([false, false, false]);
  });

  it("글꼴에 남는 글자가 없는 이름(이모지만)이 배려 대상·정한 사람이면 그림의 기준 줄도 줄과 같은 '참가자 N'이다", () => {
    const times = [
      { label: "민수", seconds: 600 },
      { label: "🎂", seconds: 700 },
      { label: "🍕", seconds: 800 },
    ];
    const station = { stationCode: "s1q", stationName: "신촌", times };
    const favor = roomShareCopy(result({ station, basis: { mode: "favor", favorLabel: "🎂" } }));
    expect(favor.card?.people.map((p) => p.name)).toEqual(["민수", "참가자 2", "참가자 3"]);
    expect(favor.card?.modeLine).toBe("참가자 2 쪽으로 고름");
    const done = roomShareCopy(decided({ station, decidedBy: "🍕", room: room() }));
    expect(done.card?.modeLine).toBe("참가자 3이 정했어요");
    expect(done.card?.footer?.main).toBe("참가자 3이 정했어요");
    const second = roomShareCopy(decided({ station, decidedBy: "🎂", room: room() }));
    expect(second.card?.footer?.main).toBe("참가자 2가 정했어요");
    const twins = [times[1], times[1]].flatMap((t) => (t ? [t] : []));
    const same = roomShareCopy(result({ station: { ...station, times: twins } }));
    expect(same.card?.people.map((p) => p.name)).toEqual(["참가자 1", "참가자 2"]);
  });

  it("막차(#62) 스위치는 6항에 막차를 적은 판(#84)부터 켜져 있고, 끄면 서버가 막차를 주어도 막차를 모르던 때와 같다", () => {
    // 처리방침 6항이 방 링크 미리보기 목록에 '공개한 참여자의 귀갓길 막차 시각'을 적은 판부터 켠다(policy.test.ts의 지킴이).
    expect(ROOM_PREVIEW_LAST_TRAIN).toBe(true);
    const off = { lastTrain: false };
    const withLastTrain = (label: string, seconds: number, minute: number) => ({
      label,
      seconds,
      lastTrain: { kind: "direct" as const, minute, boundFor: { stationCode: "dzc", stationName: "광교" } },
    });
    const times = [withLastTrain("민수", 1349, 1443), TIMES[1], withLastTrain("홍대입구", 1164, 1389)].flatMap((t) =>
      t ? [t] : [],
    );
    const basis = { dayType: "weekday" as const, asOf: "2026-11-16" };
    const station = { stationCode: "s1q", stationName: "동대문역사문화공원", times };
    const plain = { ...station, times: TIMES };
    const pairs: [RoomPreview, RoomPreview][] = [
      [result({ station, lastTrainBasis: basis }), result({ station: plain })],
      [decided({ station, lastTrainBasis: basis }), decided({ station: plain })],
      [
        result({ station, lastTrainBasis: basis, room: room({ meetingDate: "2026-11-28", meetingTime: "02:59" }) }),
        result({ station: plain, room: room({ meetingDate: "2026-11-28", meetingTime: "02:59" }) }),
      ],
    ];
    for (const [withTrains, without] of pairs) {
      // 기본은 켠 것과 같다.
      expect(roomShareCopy(withTrains)).toEqual(roomShareCopy(withTrains, { lastTrain: true }));
      // 끄면 막차가 실린 미리보기와 막차를 모르는 서버의 미리보기가 같은 문구·같은 그림 값이 된다.
      expect(roomShareCopy(withTrains, off)).toEqual(roomShareCopy(without, off));
      expect(roomShareCopy(withTrains, off).card?.people.every((p) => !("lastTrain" in p))).toBe(true);
      expect(JSON.stringify(roomShareCopy(withTrains, off))).not.toMatch(/막차|늦어도|다음 날|광교/);
      // 켜도 글(미리보기 설명·공유 문구)에는 막차가 없다.
      const { preview, message } = roomShareCopy(withTrains);
      expect(JSON.stringify([preview, message])).not.toMatch(/막차|늦어도|다음 날|광교/);
      // 카카오톡 메시지(글과 그림 주소)는 막차와 상관없이 같다.
      expect(roomKakaoMessage("qt7yvmsht3", withTrains)).toEqual(roomKakaoMessage("qt7yvmsht3", without));
    }
  });

  it("막차(#62) 스위치를 켰을 때: 그림에만 작은 줄로 넣고, 글(미리보기 설명·공유 문구)에는 넣지 않는다", () => {
    const on = { lastTrain: true };
    const station = {
      stationCode: "k3a",
      stationName: "강남",
      // "참가자 2"의 막차 시각은 확인할 수 없다. 홍대입구는 갈아타는 여유 시각(23:09 → 23:00)이다.
      times: [
        {
          label: "민수",
          seconds: 1349,
          lastTrain: {
            kind: "direct" as const,
            minute: 1443,
            boundFor: { stationCode: "dzc", stationName: "광교" },
          },
        },
        { label: "참가자 2", seconds: 1287 },
        { label: "홍대입구", seconds: 1164, lastTrain: { kind: "margin" as const, minute: 1389, transfer: true } },
      ],
    };
    const basis = { dayType: "weekday" as const, asOf: "2026-11-16" };
    for (const preview of [result({ station, lastTrainBasis: basis }), decided({ station, lastTrainBasis: basis })]) {
      const copy = roomShareCopy(preview, on);
      // 자정을 넘긴 시각은 그림에서도 "다음 날"을 붙인다(그림만 보면 "00:03"이 그날 새벽으로 읽힌다).
      expect(copy.card?.people.map((p) => p.lastTrain ?? null)).toEqual(["막차 다음 날 00:03", null, "늦어도 23:00"]);
      const words = JSON.stringify([copy.preview, copy.message]);
      expect(words).not.toContain("막차");
      expect(words).not.toContain("늦어도");
      expect(words).not.toContain("광교");
    }
    // 새벽 약속(#83 검토): 토요일 02:59 약속은 금요일 운행일이라 24:03(토요일 00:03) 막차와 23:00 여유 시각이 약속보다 먼저다.
    // 귀가 시각으로 그리지 않는다. 03:00 약속은 토요일 운행일이라 같은 분이 그날 밤(일요일 00:03)이다.
    const dawn = (meetingTime: string) =>
      roomShareCopy(
        result({ station, lastTrainBasis: basis, room: room({ meetingDate: "2026-11-28", meetingTime }) }),
        on,
      ).card?.people.map((p) => p.lastTrain ?? null);
    expect(dawn("02:59")).toEqual([null, null, null]);
    expect(dawn("03:00")).toEqual(["막차 다음 날 00:03", null, "늦어도 23:00"]);
    // 자정 뒤 약속보다 늦게 떠나는 열차는 약속일과 같은 날이다: "다음 날"을 붙이지 않는다.
    expect(dawn("00:00")).toEqual(["막차 00:03", null, null]);
    // 약속과 같은 분에 떠나는 열차도 그리지 않는다(약속을 시작하는 순간 떠나 귀갓길에 탈 수 없다). 1분 뒤부터 그린다.
    expect(dawn("00:03")).toEqual([null, null, null]);
    expect(dawn("00:02")).toEqual(["막차 00:03", null, null]);
    // 확인 필요는 줄이 없다. 막차를 모르는 서버의 미리보기(키 없음)는 그림 값이 예전과 같다.
    const unknown = result({
      station: { ...station, times: station.times.map((t) => ({ ...t, lastTrain: { kind: "check" as const } })) },
    });
    expect(roomShareCopy(unknown, on).card?.people.every((p) => !("lastTrain" in p))).toBe(true);
    expect(roomShareCopy(result(), on).card?.people.every((p) => !("lastTrain" in p))).toBe(true);
    // 켜도 막차를 모르는 미리보기의 그림 값은 끈 것과 같다.
    expect(roomShareCopy(result(), on)).toEqual(roomShareCopy(result()));
  });

  describe("지도 한가운데 비교(#68 2단계)", () => {
    /** 홍대입구·잠실 방: 1위 신당(21분·22분), 지도 한가운데 한강진(23분·36분). */
    const station = {
      stationCode: "7gf",
      stationName: "신당",
      times: [
        { label: "민수", seconds: 1271 },
        { label: "잠실", seconds: 1301 },
      ],
    };
    const minsu = { label: "민수", seconds: 1412 };
    const mapMiddle = { stationCode: "j7v", stationName: "한강진", times: [minsu, { label: "잠실", seconds: 2159 }] };
    const sentence = "지도 한가운데인 한강진역이면 잠실은 14분 더 걸려요";

    it("서버가 준 1위 단계에서는 설명·공유 문구 끝과 그림 맨 아래에 같은 문장을 붙인다", () => {
      const open = roomShareCopy(result({ station, mapMiddle, room: room({ participantCount: 2 }) }));
      expect(open.preview.description).toBe(`아직이면 출발역 넣어 주세요 · 민수 21분 · 잠실 22분 · ${sentence}`);
      expect(open.message.text).toBe(open.preview.description);
      expect(open.card?.middleLine).toBe(sentence);
      const full = roomShareCopy(result({ station, mapMiddle, room: room({ canJoin: false }) }));
      expect(full.preview.description).toBe(`민수 21분 · 잠실 22분 · 공평하게 고름 · ${sentence}`);
      expect(roomKakaoMessage("qt7yvmsht3", result({ station, mapMiddle })).description).toContain(sentence);
    });

    it("키가 없으면(조건 미달·옛 서버) 비교만 빠지고 나머지는 그대로다", () => {
      const withMiddle = roomShareCopy(result({ station, mapMiddle }));
      const without = roomShareCopy(result({ station }));
      expect(without.preview.description).toBe(withMiddle.preview.description.replace(` · ${sentence}`, ""));
      expect(without.card?.middleLine).toBeUndefined();
      const { middleLine: _middleLine, ...rest } = withMiddle.card ?? { people: [] };
      expect(without.card).toEqual(rest);
    });

    it("공평 기준이 아니거나, 1위와 같은 역이거나, 화면 분으로 5분 미만이거나, 사람 수가 맞지 않으면 값이 와도 쓰지 않는다", () => {
      const cases: RoomPreview[] = [
        result({ station, mapMiddle, basis: { mode: "fast", favorLabel: null } }),
        result({ station, mapMiddle, basis: { mode: "favor", favorLabel: "민수" } }),
        result({ station, mapMiddle: { ...mapMiddle, stationCode: station.stationCode } }),
        // 가장 오래: 신당 22분, 한강진 26분(4분 더): 보이지 않는다.
        result({ station, mapMiddle: { ...mapMiddle, times: [minsu, { label: "잠실", seconds: 1560 }] } }),
        result({ station, mapMiddle: { ...mapMiddle, times: mapMiddle.times.slice(0, 1) } }),
      ];
      for (const preview of cases) {
        const copy = roomShareCopy(preview);
        expect(copy.preview.description).not.toContain("지도 한가운데");
        expect(copy.card?.middleLine).toBeUndefined();
      }
      // 5분이면 보인다(화면 분 기준: 22분 → 27분).
      const five = result({ station, mapMiddle: { ...mapMiddle, times: [minsu, { label: "잠실", seconds: 1620 }] } });
      expect(roomShareCopy(five).card?.middleLine).toBe("지도 한가운데인 한강진역이면 잠실은 5분 더 걸려요");
    });

    it("정한 역 단계에는 비교가 없다", () => {
      const copy = roomShareCopy(decided({ station }));
      expect(copy.preview.description).not.toContain("지도 한가운데");
      expect(copy.card?.middleLine).toBeUndefined();
    });
  });

  it("출발역 이름은 서버가 주지 않으므로 어떤 문구에도 나올 수 없다(서버가 준 순번을 쓴다)", () => {
    for (const preview of [result(), decided(), result({ room: room({ canJoin: false }) })]) {
      const text = JSON.stringify(roomShareCopy(preview));
      expect(text).toContain("참가자 2");
      expect(text).not.toContain("신촌");
    }
  });
});

describe("방장이 대신 넣은 칸이 있는 방(#227)", () => {
  const entered = (over: Partial<Room> = {}) => room({ enteredByHost: true, canJoin: false, ...over });
  // 서버는 이 방에 순번 이름만 주지만, 이름이 실려 와도(옛 서버·잘못된 응답) 글과 그림에 나오지 않아야 한다.
  const stages = {
    before: result({ room: entered() }),
    drawn: result({ room: entered(), basis: { mode: "favor", favorLabel: "민수", drawRound: 1 } }),
    decided: decided({
      room: entered({ meetingDate: "2026-11-21", meetingBand: "evening", timeBasis: SATURDAY_EVENING }),
    }),
  };

  it("뽑기 전·뽑은 뒤·정한 역 모두 이름·출발역·시간 없이 방에서 확인하라고 안내한다", () => {
    for (const [stage, preview] of Object.entries(stages)) {
      const copy = roomShareCopy(preview);
      const text = JSON.stringify([copy.preview, copy.message, copy.card]);
      for (const label of ["민수", "참가자 2", "홍대입구"]) expect(text, `${stage}: ${label}`).not.toContain(label);
      expect(text, stage).not.toMatch(/\d+분/);
      expect(copy.preview.description, stage).toContain("방에서 확인해요");
      expect(copy.card?.unlabeled, stage).toBe(true);
      expect(copy.card?.people, stage).toHaveLength(3);
      expect(
        copy.card?.people.every((p) => p.name === "" && p.minutes === null && !p.lastTrain),
        stage,
      ).toBe(true);
    }
    expect(roomShareCopy(stages.before).preview).toEqual({
      title: "만날 역 후보가 나왔어요",
      description: "만날 역과 각자 시간은 방에서 확인해요",
    });
    expect(roomShareCopy(stages.drawn).preview).toEqual({
      title: "사다리 결과가 나왔어요! 누구 쪽일까요?",
      description: "사다리 결과는 방에서 확인해요",
    });
    expect(roomShareCopy(stages.decided).preview).toEqual({
      title: "강남에서 만나요",
      description: "11월 21일 (토) 저녁 · 각자 시간은 방에서 확인해요",
    });
  });

  it("뽑기 전·뽑은 뒤에는 역도 감추고, 정한 역만 역 이름을 보인다", () => {
    expect(JSON.stringify(roomShareCopy(stages.before))).not.toContain("동대문역사문화공원");
    expect(JSON.stringify(roomShareCopy(stages.drawn))).not.toContain("동대문역사문화공원");
    expect(roomShareCopy(stages.decided).card?.stationCode).toBe("k3a");
  });

  it("방장이 잠금을 풀어 더 들어올 수 있으면 출발역을 넣어 달라는 말을 앞에 붙인다", () => {
    expect(roomShareCopy(result({ room: entered({ canJoin: true }) })).preview.description).toBe(
      "아직이면 출발역 넣어 주세요 · 만날 역과 각자 시간은 방에서 확인해요",
    );
  });

  it("각자 입력한 방(표시 없음)은 지금처럼 이름과 시간을 싣는다", () => {
    expect(roomShareCopy(result()).preview.description).toContain("민수 22분");
    expect(roomShareCopy(decided()).preview.description).toContain("민수가 정했어요");
  });
});

describe("카카오톡 공유 메시지", () => {
  const ORIGIN = "https://banbanyeok.app";
  const sent = (preview: RoomPreview | undefined) => kakaoFeedSettings(roomKakaoMessage("qt7yvmsht3", preview), ORIGIN);
  const ROOM_LINK = `https://banbanyeok.app/r/qt7yvmsht3?sv=5&pv=${ROOM_SHARE_POLICY_VERSION}`;
  const roomLink = { webUrl: ROOM_LINK, mobileWebUrl: ROOM_LINK };

  it("결과가 있고 더 들어올 수 있으면 공유 시트와 같은 문구, 그 번호의 방 그림, '내 출발역 넣기' 버튼 하나", () => {
    expect(sent(result())).toEqual({
      objectType: "feed",
      content: {
        title: "지금은 동대문역사문화공원이 제일 공평해요",
        description: "아직이면 출발역 넣어 주세요 · 민수 22분 · 참가자 2 21분 · 홍대입구 19분",
        imageUrl: `https://banbanyeok.app/r/qt7yvmsht3/og?sv=5&dv=20261115.8&pv=${ROOM_SHARE_POLICY_VERSION}&iv=${ROOM_OG_IMAGE_VERSION}`,
        imageWidth: 1200,
        imageHeight: 630,
        link: roomLink,
      },
      buttons: [{ title: "내 출발역 넣기", link: roomLink }],
    });
  });

  it("더 들어올 수 없으면 '결과 보기', 정했으면 '방 보기'이고 링크는 늘 그 미리보기의 번호다", () => {
    const full = sent(result({ room: room({ canJoin: false, shareVersion: 9 }) }));
    expect(full.content.title).toBe("동대문역사문화공원에서 볼까?");
    expect(full.buttons).toEqual([{ title: "결과 보기", link: full.content.link }]);
    expect(full.content.link.webUrl).toBe(`https://banbanyeok.app/r/qt7yvmsht3?sv=9&pv=${ROOM_SHARE_POLICY_VERSION}`);
    expect(full.content.imageUrl).toBe(
      `https://banbanyeok.app/r/qt7yvmsht3/og?sv=9&dv=20261115.8&pv=${ROOM_SHARE_POLICY_VERSION}&iv=${ROOM_OG_IMAGE_VERSION}`,
    );

    const done = sent(decided());
    expect(done.content.title).toBe("강남에서 만나요");
    expect(done.content.description).toBe(
      "민수가 정했어요 · 11월 21일 (토) 저녁 · 민수 22분 · 참가자 2 21분 · 홍대입구 19분",
    );
    expect(done.buttons).toEqual([{ title: "방 보기", link: roomLink }]);
  });

  it("모으는 중이면 그 방의 초대 문구와 초대 그림, 미리보기가 없으면 기본 초대 문구·그림과 번호 없는 링크", () => {
    const collecting = sent({ stage: "collecting", room: room({ participantCount: 1 }) });
    expect(collecting.content).toMatchObject({
      title: "같이 만날 역 정해요",
      description: "1명이 출발역을 넣었어요. 내 출발역도 넣으면 공평한 만날 역을 계산해 줘요.",
      imageUrl: `https://banbanyeok.app/r/qt7yvmsht3/og?sv=5&dv=invite&pv=${ROOM_SHARE_POLICY_VERSION}&iv=${ROOM_OG_IMAGE_VERSION}`,
      link: roomLink,
    });
    expect(collecting.buttons).toEqual([{ title: "내 출발역 넣기", link: roomLink }]);

    const unknown = sent(undefined);
    const bare = "https://banbanyeok.app/r/qt7yvmsht3";
    expect(unknown.content).toMatchObject({ title: INVITE_COPY.message.title, description: INVITE_COPY.message.text });
    expect(unknown.content.link).toEqual({ webUrl: bare, mobileWebUrl: bare });
    expect(unknown.content.imageUrl).toBe(`https://banbanyeok.app${SITE_OG_IMAGE_PATH}`);
    expect(unknown.buttons).toEqual([{ title: "내 출발역 넣기", link: { webUrl: bare, mobileWebUrl: bare } }]);
  });

  it("모으는 중인데 들어올 수 없으면(잠김·정원) 출발역을 넣으라고 하지 않고 '방 보기'", () => {
    const locked = sent({ stage: "collecting", room: room({ participantCount: 2, canJoin: false }) });
    expect(locked.buttons).toEqual([{ title: "방 보기", link: roomLink }]);
    expect(locked.content.description).toBe("2명이 출발역을 넣었어요. 지금은 새로 들어올 수 없어요.");
    expect(JSON.stringify(locked)).not.toContain("넣어 주세요");
  });

  it("모든 링크와 그림은 이 사이트의 출처이고 버튼은 카카오 한도(2개) 안이다", () => {
    const collecting: RoomPreview = { stage: "collecting", room: room({ participantCount: 2 }) };
    for (const preview of [undefined, collecting, result(), result({ room: room({ canJoin: false }) }), decided()]) {
      const settings = sent(preview);
      const urls = [settings.content.imageUrl, settings.content.link.webUrl, settings.content.link.mobileWebUrl];
      for (const button of settings.buttons) urls.push(button.link.webUrl, button.link.mobileWebUrl);
      for (const url of urls) expect(new URL(url).origin).toBe(ORIGIN);
      expect(settings.buttons.length).toBeGreaterThan(0);
      expect(settings.buttons.length).toBeLessThanOrEqual(2);
    }
  });

  it("이름은 글이라 이모지도 그대로 가고, 순번은 그대로이며 출발역 이름은 어디에도 없다", () => {
    const times = [
      { label: "🎂", seconds: 600 },
      { label: "참가자 2", seconds: 700 },
    ];
    const station = { stationCode: "s1q", stationName: "동대문역사문화공원", times };
    for (const preview of [result({ station }), decided({ station, decidedBy: "🎂" })]) {
      const text = JSON.stringify(sent(preview));
      expect(text).toContain("🎂 10분");
      expect(text).toContain("참가자 2 12분");
      expect(text).not.toContain("신촌");
    }
  });
});

describe("후보 비교 방의 미리보기와 공유 문구(#286)", () => {
  const candidates = [
    { stationCode: "k3a", stationName: "강남" },
    { stationCode: "ryf", stationName: "홍대입구" },
    { stationCode: "bvq", stationName: "성수" },
  ];
  const collecting: RoomPreview = { stage: "collecting", room: room({ participantCount: 1, candidates }) };

  it("모으는 중에도 후보 이름을 초대 문구와 그림에 싣는다", () => {
    const copy = roomShareCopy(collecting);
    expect(copy.preview.title).toBe("강남·홍대입구·성수 중 어디가 공평할까요?");
    expect(copy.preview.description).toContain("후보 3곳 중 공평한 역");
    expect(copy.message.text).toContain("후보 3곳");
    expect(copy.message).toMatchObject({ title: copy.preview.title, button: "카톡으로 보내기" });
    expect(copy.card).toBeNull();
    expect(copy.invite).toEqual({ candidates: ["강남", "홍대입구", "성수"], when: null, entered: 1, canJoin: true });
    expect(roomPreviewImagePath("qt7yvmsht3", collecting)).toBe(
      `/r/qt7yvmsht3/og?sv=5&dv=invite&pv=${ROOM_SHARE_POLICY_VERSION}&iv=${ROOM_OG_IMAGE_VERSION}`,
    );
    expect(roomKakaoMessage("qt7yvmsht3", collecting).imagePath).toBe(roomPreviewImagePath("qt7yvmsht3", collecting));
  });

  it("후보가 없는 방의 모으는 중도 초대 그림 주소(dv=invite)이고 메타데이터와 카카오 메시지가 같은 주소를 쓴다", () => {
    const plain: RoomPreview = { stage: "collecting", room: room({ participantCount: 1 }) };
    expect(roomShareCopy(plain).invite).toEqual({ candidates: null, when: null, entered: 1, canJoin: true });
    expect(roomPreviewImagePath("qt7yvmsht3", plain)).toBe(
      `/r/qt7yvmsht3/og?sv=5&dv=invite&pv=${ROOM_SHARE_POLICY_VERSION}&iv=${ROOM_OG_IMAGE_VERSION}`,
    );
    expect(roomKakaoMessage("qt7yvmsht3", plain).imagePath).toBe(roomPreviewImagePath("qt7yvmsht3", plain));
  });

  it("결과 단계는 1위 문구에 '후보 3곳 중'을 붙이고, 지도 한가운데·후보 밖 비교는 싣지 않는다", () => {
    const result: RoomPreview = {
      stage: "result",
      room: room({ candidates }),
      dataVersion: "1",
      basis: { mode: "fair", favorLabel: null },
      station: {
        stationCode: "ryf",
        stationName: "홍대입구",
        times: [
          { label: "민수", seconds: 1200 },
          { label: "지영", seconds: 1260 },
        ],
      },
    };
    const copy = roomShareCopy(result);
    expect(copy.preview.title).toBe("지금은 후보 3곳 중 홍대입구가 제일 공평해요");
    expect(copy.card?.modeLine).toBe("후보 3곳 중 공평하게 고름");
    expect(copy.card?.middleLine).toBeUndefined();
    const closed = roomShareCopy({ ...result, room: room({ candidates, canJoin: false }) });
    expect(closed.preview.description).toContain("후보 3곳 중 공평하게 고름");
    expect(closed.preview.title).toBe("후보 3곳 중 홍대입구에서 볼까?");
  });
});

describe("모으는 중의 초대(#292): 미리보기 응답에 있는 약속·인원·들어올 수 있는지만 쓴다", () => {
  const candidates = [
    { stationCode: "k3a", stationName: "강남" },
    { stationCode: "ryf", stationName: "홍대입구" },
    { stationCode: "bvq", stationName: "성수" },
  ];
  const DATE_BAND = { meetingDate: "2026-12-13", meetingBand: "evening" as const };
  type Case = { name: string; room: Partial<Room>; title: string; description: string; text: string; button: string };
  /** 경우별 문구 표(PR 본문의 표와 같다). 제목은 og:title과 카카오 메시지 제목이 같다. */
  const CASES: Case[] = [
    {
      name: "약속 없음, 0명",
      room: { participantCount: 0 },
      title: "같이 만날 역 정해요",
      description: "각자 출발역을 넣으면 모두에게 공평한 만날 역을 지하철 시간으로 계산해요.",
      text: "각자 출발역을 넣으면 모두에게 공평한 만날 역을 계산해 줘요.",
      button: "내 출발역 넣기",
    },
    {
      name: "약속 없음, 1명",
      room: { participantCount: 1 },
      title: "같이 만날 역 정해요",
      description: "1명이 출발역을 넣었어요. 내 출발역도 넣으면 공평한 만날 역을 지하철 시간으로 계산해요.",
      text: "1명이 출발역을 넣었어요. 내 출발역도 넣으면 공평한 만날 역을 계산해 줘요.",
      button: "내 출발역 넣기",
    },
    {
      name: "날짜·시간대, 0명",
      room: { ...DATE_BAND, participantCount: 0 },
      title: "12월 13일 (일) 저녁, 어디서 만날까요?",
      description: "각자 출발역을 넣으면 모두에게 공평한 만날 역을 지하철 시간으로 계산해요.",
      text: "각자 출발역을 넣으면 모두에게 공평한 만날 역을 계산해 줘요.",
      button: "내 출발역 넣기",
    },
    {
      name: "날짜·시각, 3명",
      room: { meetingDate: "2026-12-31", meetingTime: "23:30", participantCount: 3 },
      title: "12월 31일 (목) 23:30, 어디서 만날까요?",
      description: "3명이 출발역을 넣었어요. 내 출발역도 넣으면 공평한 만날 역을 지하철 시간으로 계산해요.",
      text: "3명이 출발역을 넣었어요. 내 출발역도 넣으면 공평한 만날 역을 계산해 줘요.",
      button: "내 출발역 넣기",
    },
    {
      name: "날짜·시간대, 2명, 잠김",
      room: { ...DATE_BAND, participantCount: 2, canJoin: false },
      title: "12월 13일 (일) 저녁, 어디서 만날까요?",
      description: "2명이 출발역을 넣었어요. 지금은 새로 들어올 수 없어요.",
      text: "2명이 출발역을 넣었어요. 지금은 새로 들어올 수 없어요.",
      button: "방 보기",
    },
    {
      name: "날짜 없이 시간대만, 1명",
      room: { meetingBand: "evening", participantCount: 1 },
      title: "같이 만날 역 정해요",
      description: "1명이 출발역을 넣었어요. 내 출발역도 넣으면 공평한 만날 역을 지하철 시간으로 계산해요.",
      text: "1명이 출발역을 넣었어요. 내 출발역도 넣으면 공평한 만날 역을 계산해 줘요.",
      button: "내 출발역 넣기",
    },
    {
      name: "날짜 없이 시각만, 후보 비교, 1명",
      room: { meetingTime: "19:00", participantCount: 1, candidates },
      title: "강남·홍대입구·성수 중 어디가 공평할까요?",
      description: "1명이 출발역을 넣었어요. 내 출발역도 넣으면 후보 3곳 중 공평한 역을 지하철 시간으로 찾아요.",
      text: "1명이 출발역을 넣었어요. 내 출발역도 넣으면 후보 3곳 중 공평한 역을 찾아 줘요.",
      button: "내 출발역 넣기",
    },
    {
      name: "약속 없음, 0명, 잠김",
      room: { participantCount: 0, canJoin: false },
      title: "같이 만날 역 정해요",
      description: "지금은 새로 들어올 수 없어요.",
      text: "지금은 새로 들어올 수 없어요.",
      button: "방 보기",
    },
    {
      name: "후보 비교, 약속 없음, 0명",
      room: { participantCount: 0, candidates },
      title: "강남·홍대입구·성수 중 어디가 공평할까요?",
      description: "각자 출발역을 넣으면 후보 3곳 중 모두에게 공평한 역을 지하철 시간으로 찾아요.",
      text: "각자 출발역을 넣으면 후보 3곳 중 모두에게 공평한 역을 찾아 줘요.",
      button: "내 출발역 넣기",
    },
    {
      name: "후보 비교, 날짜·시간대, 3명",
      room: { ...DATE_BAND, participantCount: 3, candidates },
      title: "강남·홍대입구·성수 중 어디가 공평할까요?",
      description:
        "12월 13일 (일) 저녁 약속 · 3명이 출발역을 넣었어요. 내 출발역도 넣으면 후보 3곳 중 공평한 역을 지하철 시간으로 찾아요.",
      text: "12월 13일 (일) 저녁 약속 · 3명이 출발역을 넣었어요. 내 출발역도 넣으면 후보 3곳 중 공평한 역을 찾아 줘요.",
      button: "내 출발역 넣기",
    },
    {
      name: "후보 비교, 2명, 잠김",
      room: { participantCount: 2, canJoin: false, candidates },
      title: "강남·홍대입구·성수 중 어디가 공평할까요?",
      description: "2명이 출발역을 넣었어요. 지금은 새로 들어올 수 없어요.",
      text: "2명이 출발역을 넣었어요. 지금은 새로 들어올 수 없어요.",
      button: "방 보기",
    },
  ];

  it.each(CASES)("$name", ({ room: over, title, description, text, button }) => {
    const preview: RoomPreview = { stage: "collecting", room: room(over) };
    const copy = roomShareCopy(preview);
    expect(copy.preview).toEqual({ title, description });
    expect(copy.message).toEqual({ title, text, button: "카톡으로 보내기" });
    const kakao = roomKakaoMessage("qt7yvmsht3", preview);
    expect(kakao).toMatchObject({ title, description: text, imagePath: roomPreviewImagePath("qt7yvmsht3", preview) });
    expect(kakao.buttons.map((b) => b.title)).toEqual([button]);
  });

  it("아무도 안 넣었고 약속이 없으면 지금까지의 초대 문구와 같다", () => {
    const copy = roomShareCopy({ stage: "collecting", room: room({ participantCount: 0 }) });
    expect(copy.preview).toEqual(INVITE_COPY.preview);
    expect(copy.message).toEqual(INVITE_COPY.message);
  });

  it("약속 표기는 방 화면의 약속 요약(meetingWhenText)과 같다", () => {
    const copy = roomShareCopy({ stage: "collecting", room: room({ ...DATE_BAND, participantCount: 1 }) });
    expect(copy.invite?.when).toBe(meetingWhenText("2026-12-13", null, "evening"));
  });

  it("사람의 이름·출발역·시간은 모으는 중의 미리보기 응답에 없으므로 어디에도 나올 수 없다", () => {
    for (const { room: over } of CASES) {
      const preview: RoomPreview = { stage: "collecting", room: room(over) };
      const text = JSON.stringify([roomShareCopy(preview), roomKakaoMessage("qt7yvmsht3", preview)]);
      expect(text).not.toMatch(/민수|참가자|\d+분/);
    }
  });
});

describe("방장이 대신 넣은 칸이 남은 방이 다시 모으는 중이 되면(#292)", () => {
  // 방장이 자기 칸을 지워 한 명만 남으면 enteredByHost=true와 collecting을 함께 받는다(대신 넣은 칸은 잠긴 채 남는다).
  const preview: RoomPreview = {
    stage: "collecting",
    room: room({
      participantCount: 1,
      canJoin: false,
      enteredByHost: true,
      meetingDate: "2026-12-13",
      meetingBand: "evening",
    }),
  };

  it("다른 모으는 중 방과 같은 초대 문구(약속·인원·닫힘)와 '방 보기' 버튼이고, 이름·출발역·시간은 없다", () => {
    const copy = roomShareCopy(preview);
    expect(copy.preview).toEqual({
      title: "12월 13일 (일) 저녁, 어디서 만날까요?",
      description: "1명이 출발역을 넣었어요. 지금은 새로 들어올 수 없어요.",
    });
    expect(copy.message.text).toBe("1명이 출발역을 넣었어요. 지금은 새로 들어올 수 없어요.");
    const kakao = roomKakaoMessage("qt7yvmsht3", preview);
    expect(kakao.buttons.map((b) => b.title)).toEqual(["방 보기"]);
    expect(kakao.imagePath).toContain("dv=invite");
    expect(JSON.stringify([copy, kakao])).not.toMatch(/민수|참가자|강남|\d+분/);
  });

  it("결과·정한 역 단계로 돌아가면 지금처럼 방장 입력 방의 문구다(이름·각자 시간 없음)", () => {
    const back = roomShareCopy(result({ room: room({ enteredByHost: true, canJoin: false }) }));
    expect(back.stage).toBe("result");
    expect(JSON.stringify(back)).not.toMatch(/민수|\d+분/);
  });
});

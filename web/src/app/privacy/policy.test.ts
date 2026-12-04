import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import type { RoomPreview } from "@/lib/api/types";
import { sharePath } from "@/lib/result/share-url";
import { DRAW_ROOM_ATTEMPT_KEY } from "@/lib/room/draw-room-attempt";
import { roomPath } from "@/lib/room/id";
import { INVITE_COPY, ROOM_PREVIEW_LAST_TRAIN, roomKakaoMessage, roomShareCopy } from "@/lib/room/share-copy";
import { policyMarkdown } from "./markdown";
import {
  addDays,
  CHANGE_NOTICE,
  CHANGE_NOTICE_DAYS,
  CONTACT_EMAIL,
  EARLIER_NOTICES,
  EARLIER_REVISIONS,
  earlierNoticesOn,
  HISTORY,
  historyUrl,
  POLICY,
  type Policy,
  PROCESSOR_CONTACT_EMAILS,
  REVISION_DATE,
  revisionHistory,
  UPCOMING_POLICY,
  WITHDRAWN_EFFECTIVE_DATE,
} from "./policy";
import { changeNoticeProblems, koreanDate, upcomingProblems } from "./schedule";
import { FIXTURE_UPCOMING } from "./upcoming.fixture";

const root = resolve(import.meta.dirname, "../../../..");
const legal = resolve(root, "docs/legal");
const mdPath = resolve(legal, "privacy-policy.md");
const historyDir = resolve(legal, "history");
const markdown = policyMarkdown(POLICY, UPCOMING_POLICY, CHANGE_NOTICE);
const textOf = (policy: Policy, id: string) =>
  (policy.sections.find((s) => s.id === id)?.blocks ?? [])
    .flatMap((b) => (b.kind === "p" ? [b.text] : b.kind === "list" ? b.items : b.rows.flat()))
    .join("\n");
const lineOf = (policy: Policy, id: string, start: string) =>
  textOf(policy, id)
    .split("\n")
    .find((l) => l.startsWith(start)) ?? "";
/** 6항 방 링크 미리보기 항목을 문장으로 나눈 것. 문장마다 한 가지를 적는다. */
const previewSentences = (policy: Policy) =>
  lineOf(policy, "third-party", "방 링크의 미리보기(")
    .split(/(?<=\.)\s+/)
    .filter(Boolean);
/** 그 낱말이 든 문장이 꼭 하나다. */
function one(sentences: readonly string[], word: string): string {
  const found = sentences.filter((s) => s.includes(word));
  expect(found, word).toHaveLength(1);
  return found[0] ?? "";
}

/** 고정한 보존본의 SHA-256. 보존본은 그 판의 기록이라 고치지 않는다. */
const FROZEN_HISTORY: Record<string, string> = {
  [HISTORY.withdrawn.file]: "682d82f24a02f0d11cf0a438a2bbb8307681fac773f6d62ec91919d6a297561e",
};

describe("개인정보 처리방침", () => {
  it("docs/legal/privacy-policy.md가 페이지와 같은 원본에서 나온다", () => {
    if (process.env.UPDATE_PRIVACY_MD) writeFileSync(mdPath, markdown);
    expect(readFileSync(mdPath, "utf8"), "policy.ts를 고쳤다면 UPDATE_PRIVACY_MD=1 pnpm test src/app/privacy").toBe(
      markdown,
    );
  });

  it("보존본(docs/legal/history/)은 그 판의 기록이라 바뀌지 않는다", () => {
    for (const [file, hash] of Object.entries(FROZEN_HISTORY)) {
      const sha = createHash("sha256")
        .update(readFileSync(resolve(historyDir, file)))
        .digest("hex");
      expect(sha, `${file}은 그 판의 기록이라 고치지 않는다`).toBe(hash);
    }
    expect(readdirSync(historyDir).sort()).toEqual(
      Object.values(HISTORY)
        .map((h) => h.file)
        .sort(),
    );
  });

  it("11월 28일 예정 판 보존본은 그 판의 전문이고, 제목 바로 아래 보이는 글로 공지했으나 시행하지 않은 판이라고 밝힌다", () => {
    const text = readFileSync(resolve(historyDir, HISTORY.withdrawn.file), "utf8");
    expect(text.startsWith(`# ${POLICY.title}\n`)).toBe(true);
    // 주석(<!-- -->)은 렌더된 화면에 보이지 않으므로, 표시는 제목 바로 아래 인용문이다.
    const banner = text.split("\n")[2] ?? "";
    expect(banner.startsWith("> **공지했으나 시행하지 않은 판입니다.**")).toBe(true);
    expect(banner).toContain("2026년 11월 28일 시행 예정");
    expect(banner).toContain("시행하지 않았");
    // 대신한 판은 날짜 없이 적는다(이 판의 시행일이 바뀌어도 보존본을 고치지 않게).
    expect(text).not.toMatch(/2026-11-2[2-7] 시행판|11월 2[2-7]일 시행판/);
    expect(text).toContain("이 개인정보 처리방침은 2026년 11월 28일부터 적용됩니다.");
    expect(text).toContain("- 설명 보완·표현 정리: ");
    expect(text).toContain(HISTORY.withdrawn.source);
    expect(text).not.toContain("UPDATE_PRIVACY_MD");
  });

  it("법이 요구하는 항목을 모두 다룬다", () => {
    const titles = POLICY.sections.map((s) => s.title).join("\n");
    for (const topic of [
      "목적",
      "항목",
      "14세",
      "보유",
      "파기",
      "제3자 제공",
      "위탁",
      "국외 이전",
      "권리",
      "안전성",
      "쿠키",
      "자동화된 결정",
      "보호책임자",
      "구제",
      "변경",
      "시행일",
    ]) {
      expect(titles).toContain(topic);
    }
  });

  it("이메일은 운영자 전용 연락 주소와 수탁자의 공식 문의 주소만 쓴다(개인 메일을 넣지 않는다)", () => {
    expect(markdown).toContain(CONTACT_EMAIL);
    let rest = markdown.replaceAll(CONTACT_EMAIL, "");
    for (const email of PROCESSOR_CONTACT_EMAILS) {
      expect(markdown, `허용 목록의 ${email}을 방침이 쓰지 않으면 목록에서 지운다`).toContain(email);
      rest = rest.replaceAll(email, "");
    }
    expect(rest).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
  });

  it("수탁자 문의 주소 허용 목록에는 회사 주소만 둔다(무료 메일·운영자 도메인 금지)", () => {
    const personalDomains =
      /@(gmail|googlemail|naver|daum|hanmail|kakao|nate|outlook|hotmail|icloud|me|yahoo|proton|protonmail)\./i;
    for (const email of PROCESSOR_CONTACT_EMAILS) {
      expect(email).not.toMatch(personalDomains);
      expect(email.endsWith("@banbanyeok.app")).toBe(false);
    }
  });

  it("7항: 백업은 서울의 Google Cloud 작업이 만들고, 개인정보를 받지 않는 GitHub는 수탁자·국외 이전 대상에 없다", () => {
    const text = textOf(POLICY, "outsourcing");
    expect(text).not.toContain("GitHub");
    expect(text).toContain(
      "주 1회 데이터베이스 백업 작업(Cloud Run. 정해진 시각에 작업을 시작하는 Cloud Scheduler 포함)",
    );
    expect(text).toContain(
      "백업은 주 1회 서울의 백업 작업이 데이터베이스에서 암호화된 네트워크(TLS)로 받아 서울 저장소에 보관",
    );
    expect(markdown.split("\n").filter((l) => l.includes("GitHub") && !l.startsWith("- 변경 이력:"))).toEqual([]);
  });

  it("2·4·9항: 중복 요청 방지 정보는 10분 뒤 다시 쓰지 않고, 늦어도 다음 요청이나 서버가 내려갈 때 지운다고 적는다", () => {
    const lines = [
      lineOf(POLICY, "items", "토큰(방장·참여자 토큰"),
      lineOf(POLICY, "retention", "중복 요청 방지 정보("),
      lineOf(POLICY, "security", "암호화:"),
    ];
    for (const line of lines) {
      expect(line).toContain("10분");
      expect(line).toMatch(/늦어도 그 (정보를 가진 )?서버가 다음 요청을 받거나 내려갈 때 지/);
    }
    expect(markdown).not.toContain("10분 동안 들고 있다가 버립니다");
    expect(markdown).not.toContain("메모리에만 10분 동안 원문이 머무릅니다");
  });

  it("시행 중이라 {자리표시}가 하나도 남지 않고, 시행일이 적혀 있다", () => {
    expect(markdown.match(/\{[^{}\n]+\}/g) ?? []).toEqual([]);
    expect(markdown).toContain(`이 개인정보 처리방침은 ${koreanDate(REVISION_DATE, { year: true })}부터 적용됩니다.`);
  });

  it("초안·검토 안내 상자를 싣지 않는다", () => {
    expect(markdown).not.toContain("초안");
    expect(markdown).not.toContain("변호사");
    expect(markdown.startsWith("# ")).toBe(true);
    expect(markdown.split("\n")[2]).not.toMatch(/^>/);
  });

  it("방 링크 미리보기 안내는 정한 역 미리보기가 싣는 약속 시각까지 적는다", () => {
    const shown = roomShareCopy({
      stage: "decided",
      room: {
        roomId: "qt7yvmsht3",
        shareVersion: 4,
        participantCount: 2,
        canJoin: false,
        meetingDate: "2026-11-21",
        meetingTime: "19:30",
        meetingBand: null,
        timeBasis: {
          timeSlot: "saturday-evening",
          requestedTimeSlot: "saturday-evening",
          label: "토요일 저녁",
          dayType: "saturday",
          band: "evening",
          holidayName: null,
        },
      },
      dataVersion: "20261115.8",
      basis: { mode: "fair", favorLabel: null },
      station: { stationCode: "k3a", stationName: "강남", times: [{ label: "민수", seconds: 600 }] },
      decidedBy: "민수",
      decidedAt: "2026-11-17T10:00:00Z",
    }).preview.description;
    expect(shown).toContain("19:30");
    const line = markdown.split("\n").find((l) => l.includes("방 링크의 미리보기("));
    expect(line).toContain("약속 날짜·시각");
  });

  it("방 미리보기 그림의 막차 줄은 6항의 미리보기 안내에 막차를 적은 뒤에만 켠다", () => {
    // 6항은 방 링크 미리보기에 보이는 것을 적는다. 적지 않은 것(귀갓길 막차 시각)을 그림에 먼저 싣지 않는다. 문장마다 본다.
    const sentences = previewSentences(POLICY);
    expect(
      !ROOM_PREVIEW_LAST_TRAIN || sentences.some((s) => s.includes("미리보기 그림") && s.includes("막차")),
      "ROOM_PREVIEW_LAST_TRAIN을 켜려면 6항의 방 링크 미리보기 안내에 그림의 귀갓길 막차 시각 문장을 먼저 적으세요.",
    ).toBe(true);
    expect(ROOM_PREVIEW_LAST_TRAIN).toBe(true);
  });

  it("6항 방 링크 미리보기: 범위(누구에게나 보이는 정보와 그것으로 계산한 값)를 먼저 적고 항목은 문장마다 하나", () => {
    const sentences = previewSentences(POLICY);
    expect(sentences[0]).toContain("메신저가 그 링크의 미리보기를 처음 가져갈 때의 방 상태");
    expect(sentences[0]).toContain(
      "방 링크를 가진 사람 누구에게나 방 화면에서 보이는 정보와 그 정보로 계산한 값의 일부",
    );
    // 숨기기를 모두 그만둔 판(#182)부터 숨긴 사람의 미리보기 규칙은 없다.
    expect(sentences.join(" ")).not.toContain("숨긴 사람");
    const shown = one(sentences, "지금 미리보기에 보이는 것");
    expect(shown).toContain("1위 역이나 방에서 정한 역, 참여자별 이름과 소요시간");
    expect(shown).toContain("누구를 배려하는 방이면 그 사람의 이름");
    expect(shown).toContain("정한 사람과 약속 날짜·시각·시간대");
    const collecting = one(sentences, "모으는 중이면");
    expect(collecting).toContain(
      "약속 날짜를 정한 방은 그 날짜(시각을 정했으면 시각을, 시각 없이 시간대를 골랐으면 시간대를 함께 싣고, 둘 다 없으면 날짜만), 출발역을 넣은 사람이 있으면 그 인원, 지금 새로 참여할 수 없으면 그렇다는 안내가 보입니다",
    );
    expect(collecting).toContain("사람의 이름·출발역·소요시간은 넣지 않음");
    expect(one(sentences, "번호가 없는 방 링크")).toBe(
      "번호가 없는 방 링크이거나 서버에서 방 정보를 받지 못하면 미리보기는 방의 내용이 없는 기본 초대 문구와 사이트 기본 그림입니다.",
    );
    expect(one(sentences, "요약")).toContain("가장 오래 걸리는 시간과 시간 차이");
    // 그림의 막차 줄은 확인할 수 있고 약속 이후에 탈 수 있을 때만 그린다(약속보다 먼저 떠나거나 '확인 필요'면 줄이 없다).
    expect(one(sentences, "작은 줄")).toBe(
      "출발역을 공개한 참여자의 귀갓길 막차 중 확인할 수 있고 약속 이후에 탈 수 있는 막차는 그 시각 또는 여유 시각을 미리보기 그림에 작은 줄로 표시할 수 있습니다.",
    );
    const middle = one(sentences, "견준 문장");
    expect(middle).toContain("모두가 갈 수 있는 만남 후보 중 출발역들의 가운데에 가장 가까운 역");
    expect(middle).toContain("미리보기 그림과 글, 카카오톡 공유 메시지, 기기 공유 창으로 보내는 본문");
    expect(one(sentences, "링크를 보낸 뒤")).toContain("메신저가 처음 가져갈 때의 바뀐 상태로 만듭니다");
    expect(one(sentences, "이름을 입력한 사람은")).toBe(
      "이름을 입력한 사람은 그 이름이, 이름이 없는 사람은 출발역 이름이 보입니다.",
    );
    expect(one(sentences, "그림 글꼴")).toContain("긴 이름은 줄이며, 남는 글자가 없으면 '참가자 N'");
    // '보내는 때'(실제와 다른 옛 안내)와 '지도상 가운데'(실제 선택 범위보다 넓음)는 어디에도 남지 않는다.
    expect(textOf(POLICY, "third-party")).not.toContain("보내는 때");
    expect(textOf(POLICY, "third-party")).not.toContain("지도상 가운데");
    expect(markdown.split("## 최근 중요한 변경")[0]).not.toContain("보내는 때");
  });

  it("6항 미리보기 응답: 계약(openapi)의 모으는 중·결과·정한 역 응답의 키가 중첩까지 빠짐없이 6항과 비교표에 있다", () => {
    type Schema = {
      $ref?: string;
      properties?: Record<string, Schema>;
      items?: Schema;
      oneOf?: Schema[];
      anyOf?: Schema[];
      allOf?: Schema[];
    };
    const doc = parse(readFileSync(resolve(root, "contracts/openapi.yaml"), "utf8")) as {
      components: { schemas: Record<string, Schema> };
    };
    const deref = (schema: Schema | undefined): Schema | undefined =>
      schema?.$ref ? deref(doc.components.schemas[schema.$ref.split("/").pop() ?? ""]) : schema;
    /** 스키마의 키를 "station.times[].lastTrain.kind"처럼 점으로 이은 경로로 모은다($ref·oneOf·배열 안까지). */
    const paths = (schema: Schema | undefined, prefix: string, out: Set<string>) => {
      const s = deref(schema);
      if (!s) return out;
      for (const alt of [...(s.oneOf ?? []), ...(s.anyOf ?? []), ...(s.allOf ?? [])]) paths(alt, prefix, out);
      if (s.items) paths(s.items, `${prefix}[]`, out);
      for (const [key, value] of Object.entries(s.properties ?? {})) {
        const path = prefix ? `${prefix}.${key}` : key;
        out.add(path);
        paths(value, path, out);
      }
      return out;
    };
    const all = new Set<string>();
    for (const stage of ["RoomPreviewCollecting", "RoomPreviewResult", "RoomPreviewDecided"]) {
      paths({ $ref: `#/components/schemas/${stage}` }, "", all);
    }
    // 값이 있는 끝 키만 센다(room, station처럼 다른 키를 담는 키는 그 안의 키로 센다).
    const leaves = [...all].filter(
      (path) => ![...all].some((other) => other.startsWith(`${path}.`) || other.startsWith(`${path}[]`)),
    );
    // 미리보기 응답의 끝 키마다 6항이 그것을 적는 말. 계약에 키가 늘면 이 표와 6항을 함께 고친다(표에 없으면 실패).
    const described: Record<string, string> = {
      stage: "방 단계(모으는 중·결과·정한 역)",
      "room.roomId": "방 ID와 공유 번호",
      "room.shareVersion": "방 ID와 공유 번호",
      "room.participantCount": "참여 인원",
      "room.canJoin": "지금 새로 참여할 수 있는지",
      "room.meetingDate": "약속 날짜·시각·시간대",
      "room.meetingTime": "약속 날짜·시각·시간대",
      "room.meetingBand": "약속 날짜·시각·시간대",
      "room.timeBasis.timeSlot": "요청한 구분과 실제로 쓴 구분",
      "room.timeBasis.requestedTimeSlot": "요청한 구분과 실제로 쓴 구분",
      "room.timeBasis.label": "그것으로 정한 계산 기준",
      "room.timeBasis.dayType": "계산 기준(요일 종류",
      "room.timeBasis.band": "요일 종류·시간대",
      "room.timeBasis.holidayName": "공휴일 이름",
      dataVersion: "계산에 쓴 데이터 버전",
      "basis.mode": "추천 기준과 배려 대상의 이름",
      "basis.favorLabel": "추천 기준과 배려 대상의 이름",
      "station.stationCode": "1위 역이나 정한 역의 역 코드와 이름",
      "station.stationName": "1위 역이나 정한 역의 역 코드와 이름",
      "station.times[].label": "참여자별 이름과 소요시간",
      "station.times[].seconds": "참여자별 이름과 소요시간",
      "station.times[].lastTrain.kind": "막차의 종류(직행 확정·여유 시각·확인 필요)",
      "station.times[].lastTrain.minute": "만날 역에서 타는 시각(분)",
      "station.times[].lastTrain.transfer": "갈아타는 길인지",
      "station.times[].lastTrain.boundFor.stationCode": "그 열차의 행선지 역 코드와 이름",
      "station.times[].lastTrain.boundFor.stationName": "그 열차의 행선지 역 코드와 이름",
      "lastTrainBasis.dayType": "막차 자료의 기준(요일 종류",
      "lastTrainBasis.asOf": "시간표 기준일",
      "lastTrainBasis.unavailable": "시각을 낼 수 없는 이유",
      "lastTrainBasis.partial": "일부 노선만 안내하는지",
      decidedBy: "정한 사람과 정한 시각",
      decidedAt: "정한 사람과 정한 시각",
      // 이 판에 더한 키.
      "mapMiddle.stationCode": "지도 한가운데 역의 역 코드·이름",
      "mapMiddle.stationName": "지도 한가운데 역의 역 코드·이름",
      "mapMiddle.times[].label": "그 역까지 참여자별 소요시간",
      "mapMiddle.times[].seconds": "그 역까지 참여자별 소요시간",
      lastTrainPending: "막차 표 준비 중 표시",
      // 11월 25일 시행판(#172)에 더한 키.
      "basis.drawRound": "배려 대상을 뽑기로 정했으면 몇 번째 뽑기인지",
      // 이 판(#227)에 더한 키.
      "room.enteredByHost": "방장이 대신 넣은 칸이 있는 방인지",
      // 후보 비교(#286) 판에 더한 키.
      "room.candidates[].stationCode": "방장이 고른 후보 역의 역 코드와 이름",
      "room.candidates[].stationName": "방장이 고른 후보 역의 역 코드와 이름",
    };
    expect(leaves.sort()).toEqual(Object.keys(described).sort());
    const sentences = previewSentences(POLICY);
    const api = one(sentences, "서버 응답");
    expect(api).toContain("방 ID만 있으면 누구나 받을 수 있으며");
    const preview = sentences.join(" ");
    for (const [key, phrase] of Object.entries(described)) expect(preview, key).toContain(phrase);
    expect(one(sentences, "막차 표 준비 중 표시")).toContain("서버의 상태이고 참여자의 정보가 아닙니다");
    // 11월 25일 시행판 전부터 응답에 있던 키는 그 판 비교표의 '바뀌기 전'에도 적는다(그 판에 더한 키는 '바뀐 후'). 이 판(#227)에 더한
    // 키는 그 판 비교표의 '바뀐 후'에 있다. 앞선 판의 행은 안내 기간이 끝나면 이 판의 안내에서 빠지므로, 그 판의 행 원본에서 본다.
    const candidateKeys = ["room.candidates[].stationCode", "room.candidates[].stationName"];
    const rowsOf = (label: string) => EARLIER_REVISIONS.find((e) => e.label === label)?.rows ?? [];
    const api6 = rowsOf("2026년 12월 1일 시행판").find((r) => r.item === "[12월 1일 시행판] 방 미리보기 응답 (6항)");
    for (const key of candidateKeys) {
      expect(api6?.after, key).toContain(described[key]);
      expect(api6?.before, key).not.toContain(described[key]);
    }
    const thisRevision = ["room.enteredByHost", ...candidateKeys];
    const nov27 = rowsOf("2026년 11월 27일 시행판").find((r) =>
      r.item.includes("방 링크 미리보기: 방장이 대신 넣은 칸이 있는 방"),
    );
    expect(nov27?.after).toContain(described["room.enteredByHost"]);
    const row = rowsOf("2026년 11월 25일 시행판").find((r) => r.item.startsWith("[11월 25일 시행판] 방 미리보기 응답"));
    for (const [key, phrase] of Object.entries(described).filter(([key]) => !thisRevision.includes(key))) {
      const added = key === "basis.drawRound";
      expect(added ? row?.after : row?.before, key).toContain(phrase);
      if (added) expect(row?.before, key).not.toContain(phrase);
    }
    // 11월 21일 시행판에 더한 키(지도 한가운데·막차 표 준비 중)는 그 판의 행에서 '바뀐 후'에만 있다.
    const nov21 = rowsOf("2026년 11월 21일 시행판").find((r) =>
      r.item.startsWith("[11월 21일 시행판] 방 미리보기 응답"),
    );
    for (const [key, phrase] of Object.entries(described)) {
      if (key === "basis.drawRound" || thisRevision.includes(key)) continue;
      const added = key.startsWith("mapMiddle.") || key === "lastTrainPending";
      expect(added ? nov21?.after : nov21?.before, key).toContain(phrase);
      if (added) expect(nov21?.before, key).not.toContain(phrase);
    }
  });

  it("6항 공유: 후보 비교 방의 모으는 중에는 제목·그림에만 후보 역 이름을 싣고 설명·본문에는 개수만 싣는다(처리방침 문구와 같다)", () => {
    const candidates = [
      { stationCode: "k3a", stationName: "강남" },
      { stationCode: "ryf", stationName: "홍대입구" },
    ];
    const copy = roomShareCopy({
      stage: "collecting",
      room: {
        roomId: "qt7yvmsht3",
        shareVersion: 1,
        participantCount: 1,
        canJoin: true,
        meetingDate: null,
        meetingTime: null,
        meetingBand: null,
        timeBasis: {
          timeSlot: "weekday-day",
          requestedTimeSlot: "weekday-day",
          label: "평일 낮",
          dayType: "weekday",
          band: "day",
          holidayName: null,
        },
        candidates,
      },
    });
    for (const { stationName } of candidates) {
      expect(copy.preview.title).toContain(stationName);
      expect(copy.message.title).toContain(stationName);
      expect(copy.invite?.candidates).toContain(stationName);
      expect(copy.preview.description).not.toContain(stationName);
      expect(copy.message.text).not.toContain(stationName);
    }
    expect(copy.message.text).toContain("후보 2곳");
    const text = textOf(POLICY, "third-party");
    expect(text).toContain("(후보 비교 방은 제목에 후보 역 이름, 본문에는 후보 이름 대신 후보 개수가 담길 수 있음).");
    expect(one(previewSentences(POLICY), "후보 비교 방은 모으는 중에도")).toContain(
      "방장이 고른 후보 역 이름을 초대 제목과 그림에 넣고(설명에는 후보 이름 대신 후보 개수가 담길 수 있음)",
    );
  });

  it("6항 미리보기: 배려 방은 배려 대상을, 정한 방은 정한 사람과 약속 시각을 그림과 글에 싣고, 모으는 중은 초대 문구다", () => {
    const room = {
      roomId: "qt7yvmsht3",
      shareVersion: 4,
      participantCount: 2,
      canJoin: true,
      meetingDate: "2026-11-27",
      meetingTime: "19:30",
      meetingBand: null,
      timeBasis: {
        timeSlot: "weekday-evening",
        requestedTimeSlot: "weekday-evening",
        label: "평일 저녁",
        dayType: "weekday",
        band: "evening",
        holidayName: null,
      },
    } satisfies RoomPreview["room"];
    const station = {
      stationCode: "s1c",
      stationName: "시청",
      times: [
        { label: "민수", seconds: 1200 },
        { label: "수진", seconds: 900 },
      ],
    };
    const sentences = previewSentences(POLICY);
    // 배려 방: 배려 대상의 이름이 제목·그림의 기준 줄에 나간다(그 사람이 출발역을 숨겼어도 이름표는 나간다).
    const favor = roomShareCopy({
      stage: "result",
      room,
      dataVersion: "20261120.5",
      basis: { mode: "favor", favorLabel: "수진" },
      station,
    });
    expect(favor.preview.title).toContain("수진 쪽으로");
    expect(favor.message.title).toBe(favor.preview.title);
    expect(favor.card?.modeLine).toContain("수진 쪽으로 고름");
    expect(one(sentences, "지금 미리보기에 보이는 것")).toContain("그림의 '○○ 쪽으로 고름'과 제목의 '○○ 쪽으로'");
    // 정한 방: 그림과 글에는 정한 사람과 약속 시각이 나가고, 정한 시각(decidedAt)은 응답에만 있다.
    const decided = roomShareCopy({
      stage: "decided",
      room: { ...room, canJoin: false },
      dataVersion: "20261120.5",
      basis: { mode: "fair", favorLabel: null },
      station,
      decidedBy: "민수",
      decidedAt: "2026-11-21T03:40:19Z",
    });
    expect(decided.preview.description).toContain("민수");
    expect(decided.preview.description).toContain("19:30");
    expect(decided.message.text).toBe(decided.preview.description);
    expect(JSON.stringify(decided)).not.toContain("03:40");
    expect(JSON.stringify(decided)).not.toContain("12:40");
    expect(one(sentences, "서버 응답")).toContain("정한 사람과 정한 시각");
    // 모으는 중(#292): 초대 문구와 초대 그림에 약속과 넣은 인원, 들어올 수 있는지만 싣는다. 공유 창 본문도 초대 문구다.
    const collecting = roomShareCopy({ stage: "collecting", room });
    expect(collecting.preview.title).toBe("11월 27일 (금) 19:30, 어디서 만날까요?");
    expect(collecting.preview.description).toContain("2명이 출발역을 넣었어요");
    expect(collecting.message.text).toContain("2명이 출발역을 넣었어요");
    expect(collecting.invite).toEqual({ candidates: null, when: "11월 27일 (금) 19:30", entered: 2, canJoin: true });
    expect(collecting.card).toBeNull();
    expect(JSON.stringify(collecting)).not.toContain(room.roomId);
    expect(JSON.stringify(collecting)).not.toMatch(/민수|수진/);
    const closed = roomShareCopy({ stage: "collecting", room: { ...room, canJoin: false } });
    expect(closed.preview.description).toContain("지금은 새로 들어올 수 없어요");
    expect(lineOf(POLICY, "third-party", "카카오톡 공유를 쓸 수 없을 때")).toContain(
      "아직 모으는 중이면 초대 문구이며 아래 모으는 중의 미리보기와 같은 약속, 인원, 참여할 수 없다는 안내가 제목과 본문에 담길 수 있습니다",
    );
    expect(lineOf(POLICY, "third-party", "카카오톡 공유 버튼")).toContain(
      "방 링크의 메시지에는 아래 미리보기와 같은 제목과 그림, 같은 내용을 담은 본문이 들어가며(아직 모으는 중이면 초대 문구와 초대 그림이고, 새로 참여할 수 없는 방은 버튼이 '방 보기')",
    );
    expect(roomKakaoMessage(room.roomId, { stage: "collecting", room: { ...room, canJoin: false } }).buttons).toEqual([
      expect.objectContaining({ title: "방 보기" }),
    ]);
    // 6항의 조건(COLLECTING_SHOWN)이 코드와 같다: 날짜 없이 시간대·시각만 정하면 약속을 싣지 않고, 날짜만 정하면 날짜만, 날짜와
    // 시간대면 둘 다, 날짜에 시각까지 정하면 시간대 이름은 싣지 않으며, 아무도 넣지 않았으면 숫자를 싣지 않는다.
    // 번호가 없는 링크·미리보기를 받지 못한 때는 기본 초대다.
    const copyOf = (over: Partial<RoomPreview["room"]>) => {
      const { preview, message } = roomShareCopy({ stage: "collecting", room: { ...room, ...over } });
      return JSON.stringify([preview, message]);
    };
    expect(copyOf({ meetingDate: null, meetingTime: null, meetingBand: "evening" })).not.toMatch(/저녁|약속/);
    expect(copyOf({ meetingDate: null, meetingTime: "19:30", meetingBand: null })).not.toContain("19:30");
    const titleOf = (over: Partial<RoomPreview["room"]>) =>
      roomShareCopy({ stage: "collecting", room: { ...room, ...over } }).preview.title;
    expect(titleOf({ meetingDate: "2026-12-06", meetingTime: null, meetingBand: null })).toBe(
      "12월 6일 (일), 어디서 만날까요?",
    );
    expect(titleOf({ meetingDate: "2026-12-06", meetingTime: null, meetingBand: "evening" })).toBe(
      "12월 6일 (일) 저녁, 어디서 만날까요?",
    );
    expect(copyOf({ meetingTime: "19:30", meetingBand: "evening" })).toContain("19:30");
    expect(copyOf({ meetingTime: "19:30", meetingBand: "evening" })).not.toContain("저녁");
    expect(copyOf({ meetingDate: null, meetingTime: null, participantCount: 0 })).not.toMatch(/\d/);
    expect(INVITE_COPY.preview.description).not.toMatch(/\d/);
  });

  it("6항: 기기 공유 창(시스템 공유 시트)으로 넘기는 제목·본문·링크와, 그 본문이 미리보기 글과 같다는 것을 적는다", () => {
    const share = lineOf(POLICY, "third-party", "카카오톡 공유를 쓸 수 없을 때");
    expect(share).toContain(
      "기기의 공유 창(시스템 공유 시트)을 열어 제목과 본문, 링크 주소만 넘기고(그림은 넘기지 않으며, 받는 앱이 링크 주소로 아래 미리보기를 가져갈 수 있음)",
    );
    expect(share).toContain("방 링크의 본문은 결과와 정한 역 단계에서는 아래 미리보기 글과 같고");
    expect(share).toContain("지도 한가운데 비교 문장이 붙을 수 있습니다");
    // 공유 창이 없으면 복사 대화상자에 제목·본문·주소가 보이고(외부 전송 없음), 복사는 주소 하나다(share-actions.tsx).
    expect(share).toContain("공유 창을 열 수 없으면 같은 제목과 본문, 링크 주소를 화면의 대화상자에 보여 주며");
    expect(share).toContain("'링크 복사'는 링크 주소 하나만 복사합니다");
    expect(share).not.toContain("링크 주소만 보여 주고");
    // 메신저가 읽는 링크 주소: 출발역·이름이 담기는 것은 혼자 입력한 링크뿐이다(방 링크는 /r/<방 ID>?sv=).
    const messenger = lineOf(POLICY, "third-party", "카카오톡 같은 메신저로");
    expect(messenger).toContain("링크 주소(혼자 입력한 결과의 링크는 출발역·이름 포함)");
    // 코드: 방의 공유 시트 본문은 미리보기 글(og:description)과 같다.
    const preview: RoomPreview = {
      stage: "result",
      dataVersion: "20261115.8",
      basis: { mode: "fair", favorLabel: null },
      station: {
        stationCode: "s2b",
        stationName: "신당",
        times: [
          { label: "방장", seconds: 1320 },
          { label: "잠실", seconds: 1260 },
        ],
      },
      mapMiddle: {
        stationCode: "j7v",
        stationName: "한강진",
        times: [
          { label: "방장", seconds: 1412 },
          { label: "잠실", seconds: 2159 },
        ],
      },
      room: {
        roomId: "qt7yvmsht3",
        shareVersion: 4,
        participantCount: 2,
        canJoin: true,
        meetingDate: null,
        meetingTime: null,
        meetingBand: null,
        timeBasis: {
          timeSlot: "weekday-day",
          requestedTimeSlot: "weekday-day",
          label: "평일 낮",
          dayType: "weekday",
          band: "day",
          holidayName: null,
        },
      },
    };
    const copy = roomShareCopy(preview);
    expect(copy.message.text).toBe(copy.preview.description);
    expect(copy.message.text).toContain("지도 한가운데인 한강진역이면");
  });

  it("6항 이미 제공하던 기능: 방 화면의 막차, 막차 확인 버튼, 혼자 입력한 링크", () => {
    const room = lineOf(POLICY, "third-party", "방 링크를 가진 사람은");
    expect(room).toContain("참여자의 이름, 출발역, 소요시간과 환승 횟수, 귀갓길 막차 시각을 볼 수 있습니다");
    expect(room).not.toContain("숨긴");
    const map = lineOf(POLICY, "third-party", "길찾기 버튼이나");
    expect(map).toContain("'지도 앱에서 막차 확인하기'");
    expect(map).toContain("이 길찾기 정보는 버튼을 누를 때 보냅니다");
    expect(map).not.toContain("아무것도 전달하지 않습니다");
    expect(map).not.toContain("숨긴");
    const solo = lineOf(POLICY, "third-party", "혼자 입력한 결과의 링크 주소에는");
    expect(solo).toContain("입력한 출발역과 이름이 그대로 담깁니다");
    expect(solo).toContain("시간대를 골랐으며 계산할 수 있을 때는 사람별 귀갓길 막차 시각도 보입니다");
    expect(solo).toContain("만남 후보 중 출발역들의 가운데에 가장 가까운 역");
    expect(solo).not.toContain("숨긴 사람");
  });

  it('공개 문서에 "AI"라는 표현을 쓰지 않는다', () => {
    expect(markdown).not.toMatch(/\bAI\b|인공지능/);
  });

  it("카카오톡 공유: 모든 공유 버튼 이름으로, 공유 칸이 보일 때 카카오로 가는 것과 누를 때만 메시지 내용이 간다는 것을 적는다", () => {
    const line = markdown.split("\n").find((l) => l.includes("카카오 JavaScript SDK")) ?? "";
    const base: Omit<Extract<RoomPreview, { stage: "result" }>, "stage"> = {
      dataVersion: "20261115.8",
      basis: { mode: "fair", favorLabel: null },
      station: { stationCode: "k3a", stationName: "강남", times: [{ label: "민수", seconds: 600 }] },
      room: {
        roomId: "qt7yvmsht3",
        shareVersion: 4,
        participantCount: 2,
        canJoin: true,
        meetingDate: null,
        meetingTime: null,
        meetingBand: null,
        timeBasis: {
          timeSlot: "weekday-day",
          requestedTimeSlot: "weekday-day",
          label: "평일 낮",
          dayType: "weekday",
          band: "day",
          holidayName: null,
        },
      },
    };
    const buttons = [
      INVITE_COPY.message.button,
      roomShareCopy({ stage: "result", ...base }).message.button,
      roomShareCopy({ stage: "decided", ...base, decidedBy: "민수", decidedAt: "2026-11-17T10:00:00Z" }).message.button,
    ];
    for (const button of buttons) expect(line, button).toContain(`'${button}'`);
    expect(line).toContain("카카오 주식회사");
    expect(line).toContain("접속 IP 주소");
    expect(line).toContain("공유 칸이 화면에 보이면");
    expect(line).toContain("이용자나 방의 내용이 없는 고정된 확인 메시지");
    expect(line).toContain("이 버튼을 누를 때에만 카카오로 보냅니다");
    expect(line).toContain("공유 칸이 화면에 보이기 전에는 카카오 공유 프로그램을 받지 않으며");
  });

  it("'예정된 변경' 절은 예정된 다음 판이 있을 때만 md에 있다", () => {
    expect(markdown.includes("## 예정된 변경")).toBe(UPCOMING_POLICY !== null);
    expect(policyMarkdown(POLICY)).not.toContain("예정된 변경");
  });

  it("예정 판이 있으면 지금 판 뒤에 '예정된 변경' 절만 붙고 오늘 날짜와 무관하다", () => {
    const base = policyMarkdown(POLICY);
    const withUpcoming = policyMarkdown(POLICY, FIXTURE_UPCOMING);
    expect(withUpcoming.startsWith(base)).toBe(true);
    const added = withUpcoming.slice(base.length);
    expect(added).toContain("## 예정된 변경");
    expect(added).toContain("시행일: 2026년 12월 20일");
    expect(added).toContain("공지 시작일: 2026년 12월 1일");
    expect(added).toContain(FIXTURE_UPCOMING.summary);
    expect(added).toContain("| 방 정보 보관 기간 (4항) | 마지막 변경 후 7일 | 마지막 변경 후 14일 |");
    expect(withUpcoming).not.toContain(FIXTURE_UPCOMING.policy.title);
  });

  it("15항: 바로 시행하고, 중요한 변경만 시행일부터 정한 기간 화면에 알리며, 이용 통계 변경은 다시 동의를 받는다", () => {
    const rules = textOf(POLICY, "changes")
      .split("\n")
      .filter((l) => /^(처리방침을 바꾸면|수집하는 정보|동의를 받아)/.test(l));
    expect(rules).toHaveLength(3);
    expect(rules[0]).toBe(
      "처리방침을 바꾸면 바로 시행하고, 아래 변경 이력에 날짜와 요지를 적고 이전 판의 링크를 남깁니다.",
    );
    expect(rules[1]).toContain("수집하는 정보, 다른 사람에게 보이는 범위, 외부로 보내는 정보가 바뀌는 중요한 변경은");
    expect(rules[1]).toContain(`시행일부터 ${CHANGE_NOTICE_DAYS}일 동안 서비스 첫 화면과 이 처리방침 맨 위에`);
    // CONSENT_VERSION을 올리면 낡은 기록이 무효가 되어 다시 동의할 때까지 통계를 켜지 않는다(lib/analytics/consent.ts).
    expect(rules[2]).toContain("동의를 다시 받습니다. 다시 동의하기 전에는 PostHog 이용 통계를 모으지 않습니다.");
    const text = textOf(POLICY, "changes");
    expect(text).not.toContain("시행 7일 전부터 서비스 화면에 알리고");
    expect(text).not.toContain("설명 보완·표현 정리: ");
  });

  it.each([
    {
      date: "2026-12-01",
      label: "2026년 12월 1일 개정판",
      previousEnd: "은 같은 날 이 판을 시행하기 전까지 적용했습니다.",
      previousPeriod: "2026년 12월 1일 하루, 2026년 12월 1일 개정판 시행 전까지 적용했습니다.",
    },
    {
      date: "2026-12-05",
      label: "2026년 12월 5일 시행판",
      previousEnd: "은 이 판을 시행한 날 배포 전까지 적용했습니다.",
      previousPeriod: "2026년 12월 1일부터 2026년 12월 5일 이 판 시행 전까지 적용했습니다.",
    },
  ])("$date 시행판과 직전 판의 적용 기간을 구별한다", ({ date, ...expected }) => {
    expect(revisionHistory(date)).toEqual(expected);
  });

  it("15항 변경 이력: 7일 전 알림 없이 바로 시행했다는 것과 그 이유, 11월 28일 예정 판을 시행하지 않는다는 것을 정직하게 적는다", () => {
    const text = textOf(POLICY, "changes");
    expect(lineOf(POLICY, "changes", "변경 이력: 2026년 11월 26일 시행판은")).toContain("자체 합계를 도입");
    const { label, previousPeriod } = revisionHistory(REVISION_DATE);
    // 이 판(#292 모으는 중의 초대): 고친 항과 화면 안내를 하는 이유, 그대로인 것을 적는다.
    const current = lineOf(POLICY, "changes", `변경 이력: ${label}은`);
    expect(current).toContain(
      "출발역을 모으는 중인 방의 링크 미리보기(메신저에 보이는 그림과 글)와 카카오톡 공유 메시지(제목, 본문, 그림, 버튼), 기기 공유 창으로 넘기는 제목과 본문에 약속 날짜를 정한 방은 그 날짜(시각을 정했으면 시각을, 시각 없이 시간대를 골랐으면 시간대를 함께 싣고, 둘 다 없으면 날짜만), 출발역을 넣은 사람이 있으면 그 인원, 지금 새로 참여할 수 없으면 그렇다는 안내를 넣는다고 적었습니다",
    );
    expect(current).toContain("기기 공유 창은 전처럼 그림을 넘기지 않습니다");
    expect(current).toContain("번호가 없는 링크이거나 방 정보를 받지 못하면 전처럼 기본 초대입니다");
    expect(current).toContain("사람의 이름·출발역·소요시간은 모으는 중의 미리보기에 넣지 않고");
    expect(current).toContain("중요한 변경이라 화면에 알립니다");
    expect(current).toContain("이용 통계는 그대로입니다");
    expect(current).toContain(`2026년 12월 1일 시행판${revisionHistory(REVISION_DATE).previousEnd}`);
    // 직전 판(#286 후보 비교)의 이력은 그 판 이름으로 남는다.
    const dec01 = lineOf(POLICY, "changes", "변경 이력: 2026년 12월 1일 시행판은");
    expect(dec01).toContain("'후보 비교' 방을 더했습니다");
    expect(dec01).toContain("2항: 방 정보에 방장이 고른 만날 역 후보(2~5곳, 후보 비교 방만)를 더했습니다");
    expect(dec01).toContain(
      "출발역을 모으는 중부터 링크 미리보기의 제목과 그림, 카카오톡 공유 메시지의 제목과 그림, 기기 공유 창으로 보내는 제목에 후보 역 이름이 보이고(설명과 본문에는 후보 개수만)",
    );
    expect(dec01).toContain("11항: 이 기기의 다시 만들기 설정(bby.recreate.<방 ID>)");
    expect(dec01).toContain("2026년 11월 30일 시행판은 이 판을 시행한 날 배포 전까지 적용했습니다.");
    const nov30 = lineOf(POLICY, "changes", "변경 이력: 2026년 11월 30일 시행판은");
    expect(nov30).toContain("홈에서 만든 방 목록을 보여 주고");
    expect(nov30).toContain("방 결과의 '이 모임 다시 만들기'를 더했습니다");
    expect(nov30).toContain("이름·출발역·배려 대상은 남기지 않고");
    expect(nov30).toContain("출발역과 이름을 주소나 기기 저장소에 싣지 않습니다");
    expect(nov30).toContain("화면에 따로 알리지 않습니다");
    expect(nov30).toContain("2026년 11월 29일 시행판은 이 판을 시행한 날 배포 전까지 적용했습니다.");
    const backup = lineOf(POLICY, "changes", "변경 이력: 2026년 11월 29일 시행판은");
    expect(backup).toContain(
      "7항의 데이터베이스 백업 설명과 2·4·9항의 중복 요청 방지 정보 설명을 실제 처리에 맞게 고쳤습니다.",
    );
    expect(backup).toContain("위탁과 국외 이전 표에서 GitHub, Inc.를 빼고");
    expect(backup).toContain("늦어도 그 정보를 가진 서버가 다음 요청을 받거나 내려갈 때 지운다고 사실대로 적었습니다");
    expect(backup).toContain("2026년 11월 28일 개정판은 이 판을 시행한 날 배포 전까지 적용했습니다.");
    const cleanup = lineOf(POLICY, "changes", "변경 이력: 2026년 11월 28일 개정판은");
    expect(cleanup).toContain("출발역 숨기기 종료 뒤 현재 처리와 맞지 않는 설명을 정리했습니다.");
    expect(cleanup).toContain("2026년 11월 28일 시행판은 같은 날 이 판을 시행하기 전까지 적용했습니다.");
    const retire = lineOf(POLICY, "changes", "변경 이력: 2026년 11월 27일 개정판은");
    expect(retire).toContain("출발역 숨기기를 모두 그만두었습니다");
    expect(retire).toContain(
      "그 전에 출발역을 숨긴 채 들어온 사람이 지금도 남아 있는 방은 이 판부터 내용(방 화면, 결과, 링크 미리보기)을 아무에게도 보여 주지 않고",
    );
    expect(retire).toContain("그 방에 참여한 기기에서는 내 항목 지우기만, 방을 만든 기기에서는 방 전체 지우기만");
    expect(retire).toContain("8항: 그런 방의 권리 행사 방법");
    expect(retire).toContain("다른 사람에게 보이는 범위가 바뀌므로 화면에 알립니다");
    expect(retire).toContain("2026년 11월 27일 시행판은 같은 날 이 판을 시행하기 전까지 적용했습니다");
    expect(text).toContain(
      "11월 27일 시행판](https://github.com/y2gcoder/banbanyeok/blob/a619ff9/docs/legal/privacy-policy.md): 2026년 11월 27일 하루, 2026년 11월 27일 개정판 시행 전까지 적용했습니다.",
    );
    expect(text).toContain(
      "11월 28일 시행판](https://github.com/y2gcoder/banbanyeok/blob/be6f9cba34d938ff954c2720cf33407395a35b43/docs/legal/privacy-policy.md): 2026년 11월 28일 하루, 2026년 11월 28일 개정판 시행 전까지 적용했습니다.",
    );
    expect(text).toContain(
      "11월 28일 개정판](https://github.com/y2gcoder/banbanyeok/blob/eb6fe34048783641295f5af23afe2ebc7a18c287/docs/legal/privacy-policy.md): 2026년 11월 28일부터 2026년 11월 29일 이 판 시행 전까지 적용했습니다.",
    );
    expect(text).toContain(
      "11월 29일 시행판](https://github.com/y2gcoder/banbanyeok/blob/9d5b3e88ceacfe0deabf1b4f90a9d348cee0aafd/docs/legal/privacy-policy.md): 2026년 11월 29일부터 2026년 11월 30일 시행판 시행 전까지 적용했습니다.",
    );
    expect(text).toContain(
      `12월 1일 시행판](https://github.com/y2gcoder/banbanyeok/blob/7283beec05afb78bcebbb055ecfd04eb330f7c62/docs/legal/privacy-policy.md): ${previousPeriod}`,
    );
    expect(retire).toContain(
      "수집하는 정보, 처리 목적, 보유 기간, 처리 위탁과 국외 이전, 이용 통계는 바뀌지 않았습니다",
    );
    // 11월 27일 시행판(#227): 혼자 입력한 결과로 사다리 방을 만들면 저장하고, 대신 넣은 사람도 방 링크로 보인다.
    const ladder = lineOf(POLICY, "changes", "변경 이력: 2026년 11월 27일 시행판은");
    expect(ladder).toContain("혼자 입력한 결과에서 '누구 쪽으로' 대상을 사다리로 뽑는 방을 만드는 기능을 더했습니다");
    expect(ladder).toContain("입력한 사람 모두의 이름(넣은 경우)과 출발역, 약속 요일·시간대");
    expect(ladder).toContain("그 칸에 '방장이 입력'이 표시되며, 이렇게 만든 방은 잠긴 채 시작한다");
    expect(ladder).toContain("수집하는 정보와 다른 사람에게 보이는 범위가 바뀌는 중요한 변경이라 화면에 알립니다");
    expect(ladder).toContain("2026년 11월 26일 시행판은 이 판을 시행한 날 배포 전까지 적용했습니다");
    // 서버에 저장하지 않는다는 설명은 혼자 입력한 결과와 /s 링크에만 해당하고, /r 방의 정보는 메시지를 지워도 남는다(지우는 방법이 다르다).
    const friends = lineOf(POLICY, "items", "혼자 입력할 때는 함께 만날 친구의");
    expect(friends).toContain(
      "혼자 입력한 결과와 그 공유 링크(/s?로 시작하는 주소)만 쓸 때는 이 정보를 서버에 저장하지 않습니다",
    );
    expect(friends).toContain("'사다리로 뽑기'로 방을 만들면 이 정보가 방(/r/로 시작하는 주소)에 저장되고");
    expect(friends).not.toMatch(/넣어 주세요\. 이 정보는 서버에 저장하지 않습니다/);
    const rights = textOf(POLICY, "rights");
    expect(rights).not.toContain("링크로 공유한 정보");
    expect(rights).toContain("혼자 입력한 결과의 공유 링크(/s?로 시작하는 주소)로 보낸 정보");
    // 사다리 방 만들기 시도를 기기에 두는 키(#227)는 11항에 그 이름 그대로 있고, 복구 키는 해시만 서버에 둔다고 2항에 적는다.
    expect(textOf(POLICY, "cookies")).toContain(`${DRAW_ROOM_ATTEMPT_KEY} (로컬 저장소`);
    expect(textOf(POLICY, "items")).toContain("방장이 채운 방의 복구 키는 원문을 서버에 저장하지 않고");
    // '이 모임 다시 만들기'(#272)가 기기에 두는 설정 키는 실제 키(recreate-settings.test.ts)와 같은 이름이고, 사람에 묶인 값은 없다고 적는다.
    const settingsRow = textOf(POLICY, "cookies");
    expect(settingsRow).toContain("bby.recreate.<방 ID> (로컬 저장소, 이 기기에서 방을 만든 경우만. 방마다 하나)");
    expect(settingsRow).toContain("이름·출발역·배려 대상은 저장하지 않으며");
    expect(settingsRow).toContain("부터 1년이 지난 뒤 이 사이트를 다음에 열 때 지움");
    // 처리방침이 부르는 주소 모양이 실제 링크와 같아야 한다(공유 링크는 /s?…, 방 링크는 /r/…).
    const shared = sharePath({
      origins: ["k3a", "ryf"],
      mode: "fair",
      favorIndex: null,
      nicknames: null,
      timeSlot: "weekday-day",
    });
    expect(shared.startsWith("/s?")).toBe(true);
    expect(roomPath("qt7yvmsht3").startsWith("/r/")).toBe(true);
    expect(rights).toContain("방 링크(/r/로 시작하는 주소)로 공유한 방의 정보");
    expect(rights).toContain("메시지를 지워도 방에 저장된 정보는 남습니다");
    expect(ladder).toContain(
      "공유 링크(/s)로 보낸 정보와 방 링크(/r)로 공유한 방의 정보를 지우는 방법도 나누어 적었습니다",
    );
    const stop = lineOf(POLICY, "changes", "변경 이력: 2026년 11월 25일 개정판은");
    expect(stop).toContain("출발역 숨기기를 더는 새로 제공하지 않도록 바꿨습니다");
    expect(stop).toContain(
      "방을 만들거나 참여할 때 출발역을 숨길 수 없고, 출발역을 공개한 사람이 나중에 숨길 수도 없으며",
    );
    expect(stop).toContain("그 방이 지워질 때까지(만든 뒤 최대 30일) 숨김과 그 규칙");
    expect(stop).toContain("본인이 숨김을 풀 수 있지만 풀면 다시 숨길 수 없다");
    expect(stop).toContain("다른 사람에게 보이는 범위가 바뀌는 중요한 변경이라 화면에 알립니다");
    expect(stop).toContain(`2026년 11월 25일 시행판은 같은 날 이 판을 시행하기 전까지 적용했습니다`);
    expect(stop).toContain("수집하는 정보, 처리 목적, 보유 기간, 처리 위탁과 국외 이전, 이용 통계는 바뀌지 않았습니다");
    const stopItem = lineOf(POLICY, "third-party", "출발역 숨기기는");
    expect(stopItem).toBe("출발역 숨기기는 제공하지 않습니다.");
    expect(textOf(POLICY, "rights")).not.toContain("출발역을 숨긴 사람이 지금도 남아 있는 방");
    expect(textOf(POLICY, "outsourcing")).not.toContain("출발역을 숨긴 사람이 남은 방");
    expect(textOf(POLICY, "rights")).toContain("방에 넣은 내 출발역·이름 보기, 고치기, 지우기");
    expect(textOf(POLICY, "rights")).not.toContain("숨김 풀기");
    expect(textOf(POLICY, "purpose")).not.toContain("숨김 유지와 풀기");
    expect(textOf(POLICY, "rights")).not.toContain("고치기, 숨기기, 지우기");
    expect(textOf(POLICY, "purpose")).not.toContain("출발역 숨기기,");
    // 11월 25일 시행판(#172): '누구 쪽으로' 뽑기.
    const draw = lineOf(POLICY, "changes", "변경 이력: 2026년 11월 25일 시행판은");
    expect(draw).toContain("'누구 쪽으로'(배려) 대상을 뽑기로 정하는 기능을 더했습니다");
    expect(draw).toContain("2항: 방 정보에 배려 대상을 뽑기로 정했는지와 뽑은 결과");
    expect(draw).toContain("출발역을 숨긴 사람은 뽑기에서 빠지고");
    // 숫자 회차는 미리보기 응답에만 있고, 뽑은 뒤의 그림·글·공유 문구는 결과를 숨긴다. 이 기기에는 본 뽑기(세대와 회차)를 둔다.
    expect(draw).toContain(
      "뽑은 뒤 메신저에 보이는 미리보기 그림·글과 공유 문구에는 당첨된 사람, 1위 역, 소요시간을 넣지 않으며",
    );
    // 미리보기 응답(방 ID로 받는 값)은 결과를 그대로 준다: 메신저 그림·글에서만 숨긴다는 것을 사실대로 적는다.
    expect(draw).toContain(
      "미리보기 응답에는 몇 번째 뽑기인지가 더 담기고(당첨된 사람과 1위 역, 소요시간도 그대로 담김)",
    );
    expect(draw).toContain("뽑은 뒤 나간 사람은 이름과 식별자 없이 자리만 남으며");
    expect(draw).toContain("11항: 이 기기의 방 기록에 그림을 이미 본 뽑기(세대와 회차)를 더했습니다");
    expect(textOf(POLICY, "cookies")).toContain("뽑기 그림을 이미 본 뽑기(세대와 회차");
    const drawItem = lineOf(POLICY, "third-party", "방을 만들 때 '누구 쪽으로'를 뽑기로 정한 방에서는");
    expect(drawItem).not.toContain("출발역을 숨긴 사람은 뽑기 대상에서 빠집니다");
    expect(drawItem).toContain("이름과 식별자 없이 자리만 '나간 사람'으로 남음");
    expect(one(previewSentences(POLICY), "사다리 결과가 나왔어요")).toContain(
      "메신저에 보이는 미리보기 그림·글과 공유 문구에",
    );
    expect(one(previewSentences(POLICY), "보여 주는 곳을 방으로 미루는")).toContain(
      "방 링크를 가진 사람은 방 화면과 아래 미리보기 응답에서 당첨된 사람과 1위 역, 소요시간을 볼 수 있습니다",
    );
    expect(draw).toContain("수집하는 정보와 다른 사람에게 보이는 범위가 바뀌는 중요한 변경이라 화면에 알립니다");
    expect(draw).toContain("2026년 11월 24일 개정판은 이 판을 시행한 날 배포 전까지 적용했습니다");
    expect(draw).toContain("처리 목적, 보유 기간, 처리 위탁과 국외 이전, 이용 통계는 바뀌지 않았습니다");
    // 11월 24일 개정판(#162): 같은 날 두 번째로 고친 판이라 11월 17일의 예처럼 '개정판'이다.
    const mine = lineOf(POLICY, "changes", "변경 이력: 2026년 11월 24일 개정판은");
    expect(mine).toContain("숨긴 사람 쪽으로 맞춘 결과는 그 사람 본인의 화면에만 보이고");
    expect(mine).toContain(
      "다른 사람에게는 '공평하게'로 보이며 미리보기·공유 문구에도 그 사람의 이름을 배려 대상으로 넣지 않습니다",
    );
    expect(mine).toContain("처리방침은 미리보기에 '배려하는 사람의 이름'이 보인다고만 적었습니다");
    expect(mine).toContain("다른 사람에게 보이는 범위가 바뀌는 중요한 변경이라 화면에 알립니다");
    expect(mine).toContain("2026년 11월 24일 시행판은 같은 날 이 판을 시행하기 전까지 적용했습니다");
    expect(mine).toContain("수집하는 정보, 처리 목적, 보유 기간, 처리 위탁과 국외 이전, 이용 통계는 바뀌지 않았습니다");
    // 숨긴 사람에게만 쓰던 규칙(5분 단위 시간, 본인만 보는 결과)은 숨기기를 모두 그만둔 판(#182)부터 6항에 없다.
    expect(textOf(POLICY, "third-party")).not.toContain("출발역을 숨기면");
    const nov24 = lineOf(POLICY, "changes", "변경 이력: 2026년 11월 24일 시행판은");
    // 11월 24일 시행판(#142): 숨긴 사람의 시간을 5분 단위로 뭉뚱그리고, 그래도 출발역을 짐작할 수 있다는 사실을 적는다.
    const mineNov24 = nov24;
    expect(mineNov24).toContain(
      "0분으로 보여 출발역이 드러날 수 있었는데, 처리방침은 '출발 지역을 대략 짐작할 수 있다'고만 적었습니다",
    );
    expect(mineNov24).toContain("5분 단위로 올린 값(0분도 5분)으로만 보이고 환승 횟수는 보이지 않으며");
    expect(mineNov24).toContain("공개된 노선 자료와 맞춰 보면 알아낼 수도 있다");
    expect(mineNov24).toContain("다른 사람에게 보이는 범위가 바뀌는 중요한 변경이라 화면에 알립니다");
    const nov21 = lineOf(POLICY, "changes", "변경 이력: 2026년 11월 21일 시행판은");
    expect(nov21).toContain(
      "직전 판(2026년 11월 17일 세 번째 개정판)의 15항이 약속한 '시행 7일 전 알림' 없이 바로 시행했습니다",
    );
    expect(nov21).toContain("운영자 개인이 수익 없이 운영하는 서비스");
    expect(nov21).toContain("회원가입도, 새로 받는 개인정보 항목도, 정보를 새로 보내는 곳도 없어서");
    expect(nov21).toContain("다른 사람에게 보이는 범위가 넓어지는 중요한 변경이라 화면에 알립니다");
    const withdrawn = lineOf(POLICY, "changes", "변경 이력: 2026년 11월 21일부터");
    expect(withdrawn).toContain(`${koreanDate(WITHDRAWN_EFFECTIVE_DATE, { year: true })} 시행 예정 판`);
    expect(withdrawn).toContain("시행하지 않고 2026년 11월 21일 시행판으로 대신합니다");
    expect(text).toContain("같은 날 세 번 고쳤습니다");
  });

  it("15항 이전 판: 판 이름이 모두 그 판의 전문으로 잇는 링크이고, 한 줄에 하나다(11월 28일 예정 판은 시행하지 않았다고 표기)", () => {
    const text = textOf(POLICY, "changes");
    const links = [...text.matchAll(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g)].map(([, label = "", url = ""]) => ({
      label,
      url,
    }));
    for (const commit of [
      "57a068a",
      "267cda0",
      "bd083b5",
      "ecd3a47",
      "44631a9",
      "5b0e704",
      "26dc73e",
      "a7bc5d8",
      "f15d4a3",
      "ed2b8f2",
      "a619ff9",
      "d1c28de7b040e1d1705a89849fe8b7743dd7cfe4",
      "9d5b3e88ceacfe0deabf1b4f90a9d348cee0aafd",
      "48e9175504ec0d0920de5b6efdbee863954ee2e8",
      "7283beec05afb78bcebbb055ecfd04eb330f7c62",
    ]) {
      expect(links.map((l) => l.url)).toContain(
        `https://github.com/y2gcoder/banbanyeok/blob/${commit}/docs/legal/privacy-policy.md`,
      );
    }
    expect(links).toContainEqual({
      label: "2026년 11월 28일 시행 예정 판(시행하지 않음)",
      url: historyUrl(HISTORY.withdrawn.file),
    });
    for (const { url } of links.filter((l) => l.url.includes("/blob/main/"))) {
      expect(existsSync(resolve(legal, url.split("/docs/legal/")[1] ?? "")), url).toBe(true);
    }
    const versions = text.split("\n").filter((l) => l.startsWith("["));
    expect(versions).toHaveLength(18);
    expect(text).toContain(
      "11월 30일 시행판](https://github.com/y2gcoder/banbanyeok/blob/48e9175504ec0d0920de5b6efdbee863954ee2e8/docs/legal/privacy-policy.md): 2026년 11월 30일부터 2026년 12월 1일 시행판 시행 전까지 적용했습니다.",
    );
    expect(versions.map((l) => [...l.matchAll(/\]\(https:/g)].length)).toEqual(versions.map(() => 1));
    expect(text).toContain(
      "세 번째 개정판](https://github.com/y2gcoder/banbanyeok/blob/ecd3a47/docs/legal/privacy-policy.md): 2026년 11월 17일부터 2026년 11월 21일 시행판 시행 전까지 적용했습니다.",
    );
    expect(text).toContain(
      "11월 21일 시행판](https://github.com/y2gcoder/banbanyeok/blob/44631a9/docs/legal/privacy-policy.md): 2026년 11월 21일부터 2026년 11월 24일 시행판 시행 전까지 적용했습니다.",
    );
    expect(text).toContain(
      "11월 24일 시행판](https://github.com/y2gcoder/banbanyeok/blob/5b0e704/docs/legal/privacy-policy.md): 2026년 11월 24일 하루, 2026년 11월 24일 개정판 시행 전까지 적용했습니다.",
    );
    expect(text).toContain(
      "11월 24일 개정판](https://github.com/y2gcoder/banbanyeok/blob/26dc73e/docs/legal/privacy-policy.md): 2026년 11월 24일부터 2026년 11월 25일 시행판 시행 전까지 적용했습니다.",
    );
    expect(text).toContain(
      "11월 25일 시행판](https://github.com/y2gcoder/banbanyeok/blob/a7bc5d8/docs/legal/privacy-policy.md): 2026년 11월 25일 하루, 2026년 11월 25일 개정판 시행 전까지 적용했습니다.",
    );
    expect(text).toContain(
      "11월 25일 개정판](https://github.com/y2gcoder/banbanyeok/blob/f15d4a3/docs/legal/privacy-policy.md): 2026년 11월 25일부터 2026년 11월 26일 시행판 시행 전까지 적용했습니다.",
    );
    expect(text).toContain(
      "11월 26일 시행판](https://github.com/y2gcoder/banbanyeok/blob/ed2b8f2/docs/legal/privacy-policy.md): 2026년 11월 26일부터 2026년 11월 27일 시행판 시행 전까지 적용했습니다.",
    );
    expect(text).toContain("2026년 11월 21일부터 알렸으나 시행하지 않았습니다.");
  });

  it("날짜: 이 판의 시행일은 REVISION_DATE 하나다", () => {
    expect(REVISION_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(`${REVISION_DATE}T00:00:00Z`).toISOString().slice(0, 10)).toBe(REVISION_DATE);
    // 11-28 예정 판은 11-21 시행판으로 대신해 시행하지 않았으므로(UPCOMING_POLICY = null) 그날이 지나도 이력은 그대로 맞다. 상한을 두지 않아
    // 병합일이 11-28 뒤여도 REVISION_DATE만 고치면 된다. 하한은 직전 판(11-25 시행판)의 날이다.
    expect(REVISION_DATE >= "2026-11-28").toBe(true);
    expect(textOf(POLICY, "changes").split("\n")[0]).toBe(
      `이 개인정보 처리방침은 ${koreanDate(REVISION_DATE, { year: true })}부터 적용됩니다.`,
    );
    expect(addDays("2026-11-22", 6)).toBe("2026-11-28");
    expect(addDays("2026-12-30", 7)).toBe("2027-01-06");
  });

  it.each([
    [
      "2026-11-27",
      [
        "11월 27일 개정판",
        "11월 27일 시행판",
        "11월 26일 시행판",
        "11월 25일 개정판",
        "11월 25일 시행판",
        "11월 24일 개정판",
        "11월 24일 시행판",
        "11월 21일 시행판",
      ],
    ],
    [
      "2026-11-28",
      [
        "11월 28일 시행판",
        "11월 27일 개정판",
        "11월 27일 시행판",
        "11월 26일 시행판",
        "11월 25일 개정판",
        "11월 25일 시행판",
        "11월 24일 개정판",
        "11월 24일 시행판",
      ],
    ],
    [
      "2026-11-30",
      [
        "11월 28일 시행판",
        "11월 27일 개정판",
        "11월 27일 시행판",
        "11월 26일 시행판",
        "11월 25일 개정판",
        "11월 25일 시행판",
        "11월 24일 개정판",
        "11월 24일 시행판",
      ],
    ],
    [
      "2026-12-01",
      [
        "12월 1일 시행판",
        "11월 28일 시행판",
        "11월 27일 개정판",
        "11월 27일 시행판",
        "11월 26일 시행판",
        "11월 25일 개정판",
        "11월 25일 시행판",
      ],
    ],
    ["2026-12-02", ["12월 1일 시행판", "11월 28일 시행판", "11월 27일 개정판", "11월 27일 시행판", "11월 26일 시행판"]],
    ["2026-12-03", ["12월 1일 시행판", "11월 28일 시행판", "11월 27일 개정판", "11월 27일 시행판"]],
    ["2026-12-04", ["12월 1일 시행판", "11월 28일 시행판"]],
    ["2026-12-05", ["12월 1일 시행판"]],
    ["2026-12-07", ["12월 1일 시행판"]],
    ["2026-12-08", []],
  ])("%s에 시행하면 그날 7일 안내 기간이 남은 앞선 판만 함께 싣는다", (date, labels) => {
    expect(earlierNoticesOn(date).map((e) => e.label.replace("2026년 ", ""))).toEqual(labels);
  });

  it("모으는 중의 초대(#292) 중요 변경 안내는 시행일부터 7일이고, 안내 기간이 남은 앞선 판의 행을 뒤에 싣는다", () => {
    expect(CHANGE_NOTICE).not.toBeNull();
    expect(changeNoticeProblems(CHANGE_NOTICE, CHANGE_NOTICE_DAYS)).toEqual([]);
    expect(CHANGE_NOTICE?.since).toBe(REVISION_DATE);
    expect(CHANGE_NOTICE?.until).toBe(addDays(REVISION_DATE, CHANGE_NOTICE_DAYS - 1));
    expect(CHANGE_NOTICE?.previous).toEqual({
      label: "2026년 12월 1일 시행판",
      url: "https://github.com/y2gcoder/banbanyeok/blob/7283beec05afb78bcebbb055ecfd04eb330f7c62/docs/legal/privacy-policy.md",
    });
    const rows = CHANGE_NOTICE?.rows ?? [];
    const mine = rows.filter((r) => !r.item.startsWith("["));
    // 경로마다 넘기는 것이 다르다: 링크 미리보기(그림·글), 카카오톡 메시지(제목·본문·그림·버튼), 기기 공유 창(제목·본문·주소, 그림 없음).
    expect(mine.map((r) => r.item)).toEqual([
      "모으는 중의 링크 미리보기 (6항)",
      "모으는 중의 카카오톡 공유 메시지 (6항)",
      "모으는 중의 기기 공유 창 (6항)",
    ]);
    const [preview, kakao, sheet] = mine;
    expect(preview?.before).toBe(
      "방의 내용이 없는 기본 초대 문구와 사이트 기본 그림(후보 비교 방은 제목과 그림에 후보 역 이름, 설명에 후보 개수)",
    );
    expect(preview?.after).toContain(
      "약속 날짜를 정한 방은 그 날짜(시각을 정했으면 시각을, 시각 없이 시간대를 골랐으면 시간대를 함께 싣고, 둘 다 없으면 날짜만), 출발역을 넣은 사람이 있으면 그 인원, 지금 새로 참여할 수 없으면 그렇다는 안내를 넣음",
    );
    expect(preview?.after).toContain("사람의 이름·출발역·소요시간은 없음");
    expect(preview?.after).toContain("번호가 없는 링크이거나 방 정보를 받지 못하면 전과 같은 기본 초대");
    expect(kakao?.before).toContain("사이트 기본 그림, 버튼 '내 출발역 넣기'");
    expect(kakao?.after).toContain("새로 참여할 수 없는 방은 버튼이 '방 보기'");
    expect(sheet?.before).toContain("그림은 넘기지 않음");
    expect(sheet?.after).toContain("그림은 전처럼 넘기지 않고");
    expect(sheet?.after).not.toContain("초대 그림");
    expect(CHANGE_NOTICE?.summary).toContain(
      "출발역을 모으는 중인 방의 링크 미리보기와 카카오톡 공유 메시지, 기기 공유 창으로 넘기는 글에 약속 날짜(정한 방만), 출발역을 넣은 인원, 새로 참여할 수 없다는 안내가 담길 수 있습니다",
    );
    expect(CHANGE_NOTICE?.summary).not.toMatch(/\d+일까지/);
    // 앞선 판 중 이 판 시행일에 7일 안내 기간이 남은 판만, 새 판부터 머리말을 붙여 뒤에 싣는다(15항의 7일 약속을 끊지 않는다).
    const earlier = [
      { prefix: "[12월 1일 시행판] ", label: "2026년 12월 1일 시행판", since: "2026-12-01", count: 3 },
      { prefix: "[11월 28일 시행판] ", label: "2026년 11월 28일 시행판", since: "2026-11-28", count: 2 },
      { prefix: "[11월 27일 개정판] ", label: "2026년 11월 27일 개정판", since: "2026-11-27", count: 2 },
      { prefix: "[11월 27일 시행판] ", label: "2026년 11월 27일 시행판", since: "2026-11-27", count: 5 },
      { prefix: "[11월 26일 시행판] ", label: "2026년 11월 26일 시행판", since: "2026-11-26", count: 1 },
      { prefix: "[11월 25일 개정판] ", label: "2026년 11월 25일 개정판", since: "2026-11-25", count: 2 },
      { prefix: "[11월 25일 시행판] ", label: "2026년 11월 25일 시행판", since: "2026-11-25", count: 5 },
      { prefix: "[11월 24일 개정판] ", label: "2026년 11월 24일 개정판", since: "2026-11-24", count: 2 },
      { prefix: "[11월 24일 시행판] ", label: "2026년 11월 24일 시행판", since: "2026-11-24", count: 1 },
      { prefix: "[11월 21일 시행판] ", label: "2026년 11월 21일 시행판", since: "2026-11-21", count: 8 },
    ].filter((e) => addDays(e.since, CHANGE_NOTICE_DAYS - 1) >= REVISION_DATE);
    expect(EARLIER_NOTICES.map((e) => e.label)).toEqual(earlier.map((e) => e.label));
    expect(EARLIER_NOTICES).toEqual(earlierNoticesOn(REVISION_DATE));
    if (earlier.some((e) => e.since === "2026-12-01")) {
      expect(rows.find((r) => r.item === "[12월 1일 시행판] 방 정보: 방장이 고른 만날 역 후보 (2항)")?.after).toContain(
        "방장이 고른 만날 역 후보(2~5곳)",
      );
    }
    if (earlier.some((e) => e.since === "2026-11-28")) {
      expect(rows.find((r) => r.item === "[11월 28일 시행판] 홈에서 대신 입력한 정보 저장 (2항)")?.after).toContain(
        "'방장이 입력'을 골라 '방 만들기'",
      );
    }
    let at = mine.length;
    for (const e of earlier) {
      const group = rows.slice(at, at + e.count);
      expect(group.length, e.label).toBe(e.count);
      expect(
        group.every((r) => r.item.startsWith(e.prefix)),
        e.label,
      ).toBe(true);
      at += e.count;
    }
    expect(at).toBe(rows.length);
    if (earlier.length > 0) {
      expect(CHANGE_NOTICE?.summary).toContain(
        `표 뒷부분에는 앞선 판(${earlier.map((e) => e.label).join(", ")})에서 바뀐 내용도 함께 적었습니다.`,
      );
    }
    // 각 판의 행 내용은 그 판의 안내 그대로다(머리말만 붙는다).
    const row = (prefix: string, item: string) => rows.find((r) => r.item.startsWith(`${prefix}${item}`));
    if (earlier.some((e) => e.since === "2026-11-27")) {
      expect(row("[11월 27일 시행판] ", "혼자 입력한 결과의 저장")?.after).toContain("'사다리로 뽑기'를 골라 확인하면");
      expect(row("[11월 27일 시행판] ", "방 화면")?.after).toContain("'방장이 입력'이 표시됨");
    }
    if (earlier.some((e) => e.since === "2026-11-25")) {
      expect(row("[11월 25일 시행판] ", "방 정보: '누구 쪽으로' 뽑기")?.after).toContain(
        "뽑기 대상인 참여자, 뽑을 때 방에 있던 참여자, 당첨된 참여자, 몇 번째 뽑기인지(뽑기 전으로 돌아간 횟수와 그 뒤의 회차), 뽑은 시각",
      );
      expect(row("[11월 25일 시행판] ", "방 화면의 '누구 쪽으로' 뽑기 결과")?.after).toContain(
        "뽑기에서 빠진 사람과 그 이유(출발역을 숨김·뽑은 뒤에 들어옴)",
      );
      expect(row("[11월 25일 시행판] ", "메신저 미리보기 그림·글과 공유 문구")?.after).toContain(
        "뽑은 뒤에는 당첨된 사람·1위 역·소요시간 없이 참여자 이름과 '사다리 결과가 나왔어요'만",
      );
      expect(row("[11월 25일 시행판] ", "이 기기에 저장하는 방 기록")?.after).toContain(
        "뽑기 그림을 이미 본 뽑기(세대와 회차",
      );
    }
    if (earlier.some((e) => e.since === "2026-11-24")) {
      const revised = row("[11월 24일 개정판] ", "출발역을 숨긴 사람 쪽으로 맞춘 '누구 쪽으로' 결과");
      expect(revised?.before).toContain(
        "링크 미리보기(응답·그림·글), 공유 문구에 그 결과와 그 사람의 이름(배려 대상)이 나감",
      );
      expect(revised?.after).toContain("'공평하게'로 보이고 그 사람의 이름을 배려 대상으로 넣지 않음");
      // 11-24 시행판(#142)의 행. 미리보기 응답(PreviewTime)에는 환승이 없으므로 소요시간과 환승의 노출 범위를 나눠 적는다.
      const nov24 = row("[11월 24일 시행판] ", "출발역을 숨긴 사람의 소요시간과 환승 횟수 (6항)");
      expect(nov24?.before).toContain(
        "환승 횟수가 다른 사람의 방 화면에 보임(미리보기와 공유 문구에는 환승 횟수가 원래 없음)",
      );
      expect(nov24?.after).toContain("5분 단위로 올린 소요시간(0분도 5분)만 보이고 환승 횟수는 보이지 않음");
    }
    if (earlier.some((e) => e.since === "2026-11-21")) {
      expect(row("[11월 21일 시행판] ", "방 미리보기 응답")?.after).toContain("막차 표 준비 중 표시");
      expect(row("[11월 21일 시행판] ", "2026년 11월 28일 시행 예정 판")?.after).toBe(
        "시행하지 않고 11월 21일 시행판으로 대신함",
      );
      expect(row("[11월 21일 시행판] ", "처리방침을 바꿀 때")?.after).toContain("바로 시행");
    }
  });

  it("md 끝의 '최근 중요한 변경' 절은 안내가 있을 때만 붙고 오늘 날짜와 무관하다", () => {
    expect(markdown.includes("## 최근 중요한 변경")).toBe(CHANGE_NOTICE !== null);
    expect(policyMarkdown(POLICY)).not.toContain("최근 중요한 변경");
    if (CHANGE_NOTICE) {
      const added = markdown.slice(markdown.indexOf("## 최근 중요한 변경"));
      expect(added).toContain(`- 시행일: ${koreanDate(CHANGE_NOTICE.since, { year: true })}`);
      expect(added).toContain(CHANGE_NOTICE.summary);
    }
  });

  it("예정 판 장치는 쓰지 않는다(15항이 미리 알리기를 요구하지 않음)", () => {
    expect(UPCOMING_POLICY).toBeNull();
    expect(upcomingProblems(UPCOMING_POLICY)).toEqual([]);
  });

  it("목차 앵커가 겹치지 않는다", () => {
    const ids = POLICY.sections.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

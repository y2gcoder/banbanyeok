"use client";

import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useIdempotencyKey } from "@/components/common/use-idempotency-key";
import { useTrackLinkOpened } from "@/components/common/use-track-link-opened";
import { Button } from "@/components/ui/button";
import { roomHashProperty, track } from "@/lib/analytics";
import { getRoom } from "@/lib/api/rooms";
import type { Room } from "@/lib/api/types";
import { loadRememberedMe, saveRememberedMe } from "@/lib/form/remember";
import { MAX_PEOPLE } from "@/lib/link/codec";
import { roomCandidates } from "@/lib/room/candidates";
import { type RoomDraw, roomDraw } from "@/lib/room/draw";
import { isRoomGone, roomErrorMessage } from "@/lib/room/errors";
import { type HostProbe, settleRoomNotFound } from "@/lib/room/gone";
import { normalizeRoomId } from "@/lib/room/id";
import type { ParticipantFormValue } from "@/lib/room/input";
import { roomQueryOptions } from "@/lib/room/queries";
import { hasRoomSettings } from "@/lib/room/recreate-settings";
import { roomStationScope } from "@/lib/room/region";
import {
  canStoreRoomTokens,
  loadRoomRecord,
  type RoomRecord,
  withoutParticipant,
  writeRoomRecord,
} from "@/lib/room/tokens";
import { hasStaleParticipantToken, joinState, roomPeople } from "@/lib/room/view";
import { stationByCode } from "@/lib/stations";
import { OPEN_SCOPE } from "@/lib/stations/scope";
import { parenSafe } from "@/lib/text/paren-safe";
import { cn } from "@/lib/utils";
import { isMeetingDayReached, meetingWhenText, todayInSeoul } from "@/lib/when/dates";
import { CandidateChips } from "./candidate-chips";
import { FavorDrawCard } from "./draw/favor-draw-card";
import { useReducedMotion } from "./draw/use-reduced-motion";
import { HostControls } from "./host-controls";
import { JoinForm } from "./join-form";
import { JumpButton } from "./jump-button";
import { OutcomeCard } from "./outcome-card";
import { PEOPLE_TITLE_ID, PeopleList } from "./people-list";
import { RecreateLink } from "./recreate-link";
import { ROOM_MAIN, ROOM_SIDE } from "./room-layout";
import { type RoomDecisionMode, RoomResult } from "./room-result";
import { CannotJoin, RoomGone, RoomIntro, RoomLoadError, RoomLoading, RoomShell } from "./room-states";
import { RoomShareSection } from "./share-section";
import { useFavorDraw } from "./use-favor-draw";
import { useRoomActions } from "./use-room-actions";
import { useRoomDecision } from "./use-room-decision";

/** 결과 위 "나도 출발역 넣기"가 옮겨 갈 참여 폼 자리. */
const JOIN_FORM_ID = "join-form";

const emptyValue = (): ParticipantFormValue => ({ nickname: "", station: null });

/** 기억해 둔 "나"로 참여 폼의 처음 값을 만든다. */
function rememberedValue(): ParticipantFormValue {
  const me = loadRememberedMe();
  const station = me ? stationByCode(me.code) : undefined;
  return me && station?.supported ? { nickname: me.nickname, station } : emptyValue();
}

/**
 * 방 설정 요약의 기준: "공평하게" / "빨리 만나기" / "{짧은 이름} 쪽으로"(배려 대상을 아직 모르면 "누구 쪽으로").
 * 뽑기로 정하는 방은 "(뽑기)"를 붙이고, 아직 안 뽑았으면 그렇다고 적는다(#172).
 */
function modeText(room: Room): string {
  if (room.candidates) return `후보 ${room.candidates.length}곳 중 공평하게`;
  if (room.mode === "fair") return "공평하게";
  if (room.mode === "fast") return "빨리 만나기";
  const target = room.participants.find((p) => p.participantId === room.favorTarget);
  if (room.favorDraw && !target) return "누구 쪽으로(뽑기 전)";
  // shortLabel을 모르는 옛 서버(웹이 먼저 배포된 사이)는 label로 쓴다.
  const name = target ? ((target.shortLabel as string | undefined) ?? target.label) : "누구";
  return room.favorDraw ? `${name} 쪽으로(뽑기)` : `${name} 쪽으로`;
}

/**
 * 방 화면: 링크로 들어온 사람의 첫 화면이자 만든 사람이 돌아오는 화면. 열리자마자 서버를 깨우고(콜드스타트),
 * 이 기기에 저장된 토큰(방별 localStorage)으로 "내 항목"을 찾는다. 토큰은 헤더로만 보내고 화면·주소·통계에 두지 않는다.
 */
export function RoomScreen({ roomId: rawRoomId }: { roomId: string }) {
  const roomId = normalizeRoomId(rawRoomId);
  const keys = useIdempotencyKey();
  // undefined = 아직 기기 저장소를 읽지 않음(서버 렌더링·수화 직후), null = 기록 없음
  const [record, setRecord] = useState<RoomRecord | null | undefined>(undefined);
  const [joinValue, setJoinValue] = useState<ParticipantFormValue>(emptyValue);
  const [storable, setStorable] = useState(true);
  // 결과 쿼리가 방 없음(404)을 먼저 받았을 때(방 쿼리는 이전 data를 유지한다). 방이 지워지면 되살릴 수 없다.
  const [resultGone, setResultGone] = useState(false);
  // 404를 확정한 결과(settleRoomNotFound): 방이 없다(gone), 확인하지 못했다(unknown), 아직 확인하지 않았다(null).
  const [notFoundVerdict, setNotFoundVerdict] = useState<"gone" | "unknown" | null>(null);
  const settling = useRef(false);

  // 화면의 기록(상태)과 기기 저장소를 같이 바꾼다. 저장소가 막혀 있어도 상태에는 남아 이번 방문 동안은 방금 받은 토큰을 쓴다
  // (참여는 성공했는데 실패처럼 보여 다시 제출하면 중복 참가자가 생기는 일을 막는다).
  const commit = useCallback(
    (next: RoomRecord | null) => {
      setRecord(next);
      writeRoomRecord(roomId, next);
    },
    [roomId],
  );

  useEffect(() => {
    // 방 조회는 이 효과 다음 렌더에서 바로 나간다(그 요청이 서버를 깨운다). 따로 미리 깨우지 않는다.
    setRecord(loadRoomRecord(roomId));
    setResultGone(false);
    setNotFoundVerdict(null);
    setJoinValue(rememberedValue());
    setStorable(canStoreRoomTokens());
  }, [roomId]);

  const token = record?.participantToken ?? null;
  const participantId = record?.participantId ?? null;
  // 참여자 토큰이 없는 방장 기기는 방장 토큰으로 방을 읽는다.
  const viewerToken = token ?? record?.hostToken ?? null;
  // 방이 없다는 답이 오면 되살릴 수 없으므로 더는 다시 불러오지 않는다. 방 쿼리 자신의 404는 queries.ts가 폴링·포커스 재요청을
  // 멈추고, 결과 쿼리가 먼저 받은 404는 여기서 방 쿼리를 끈다.
  const query = useQuery({
    ...roomQueryOptions(roomId, viewerToken, participantId),
    enabled: record !== undefined && !resultGone,
  });
  const room = query.data;
  // TanStack은 다시 불러오기가 실패해도 이전 data를 유지한다. 방이 없다는 답은 이전 화면을 남기지 않고 곧바로 안내로 바꾼다.
  const notFound = resultGone || (query.isError && isRoomGone(query.error));
  const gone = notFoundVerdict === "gone";

  const invite =
    record !== undefined &&
    !viewerToken &&
    !notFound &&
    query.isSuccess &&
    !query.isPlaceholderData &&
    room?.roomId === roomId
      ? room
      : undefined;
  useTrackLinkOpened(invite);

  // 방 응답으로 기기 기록을 맞춘다: 내보내졌으면 참여자 토큰 정리. 저장해 둔 시각만 보고 지우지 않는다(서버는 활동마다 만료를 미룬다).
  useEffect(() => {
    if (record === undefined || notFound) return;
    if (!room || query.isPlaceholderData || !record) return;
    if (hasStaleParticipantToken(room, record)) {
      commit(withoutParticipant(record));
      keys.renew(); // 같은 입력으로 다시 참여할 때 지난 응답(죽은 토큰)을 재생받지 않게
    }
  }, [record, room, notFound, query.isPlaceholderData, commit, keys]);

  const actions = useRoomActions({ roomId, room, record, commit, keys });

  // 404는 그 요청에 실은 토큰에 대한 답이다. 지워진 참여자 토큰은 방이 있어도 404를 받을 수 있어서, 방장 토큰으로
  // 다시 확인하고 그사이 다른 탭이 바꾼 기록은 지우지 않는다(lib/room/gone.ts). 방이 없다고 확정될 때만 기록을 지운다.
  useEffect(() => {
    if (!notFound || record === undefined || notFoundVerdict !== null || settling.current) return;
    settling.current = true;
    const probeHost: HostProbe = async (hostToken) => {
      try {
        await getRoom(roomId, hostToken);
        return "exists";
      } catch (error) {
        return isRoomGone(error) ? "gone" : "unknown";
      }
    };
    void settleRoomNotFound(roomId, record, probeHost).then((verdict) => {
      settling.current = false;
      if (verdict.kind !== "kept") {
        setNotFoundVerdict(verdict.kind);
        return;
      }
      setResultGone(false);
      setRecord(verdict.record);
      actions.refresh();
    });
  });

  const decisionControl = useRoomDecision({ roomId, participantToken: token, participantId, refresh: actions.refresh });
  const drawControl = useFavorDraw({ roomId, hostToken: record?.hostToken });
  const reducedMotion = useReducedMotion();
  // 이 기기에서 그림을 본 뽑기(세대·회차). 기록이 있으면 기록(drawSeen)에도 둔다(처리방침 11항).
  const [seenDraws, setSeenDraws] = useState<ReadonlySet<string>>(() => new Set());
  // 뽑기 결과 문장(aria-live). 재생하는 카드가 접힌 카드로 바뀌어도 남도록 여기 둔다. 이 화면에서 결과가 나온 그때 한 번 채운다.
  const [drawAnnouncement, setDrawAnnouncement] = useState("");
  // 재생이 끝나 카드 안의 초점이 사라질 때 추천 제목으로 옮긴다. 추천을 볼 인원이 없으면 참여자 목록으로 옮긴다.
  const [focusResults, setFocusResults] = useState(false);
  useEffect(() => {
    if (!focusResults) return;
    (document.getElementById("result-title") ?? document.getElementById(PEOPLE_TITLE_ID))?.focus();
    setFocusResults(false);
  }, [focusResults]);
  const markDrawSeen = useCallback(
    (seen: RoomDraw) => {
      setSeenDraws((keys) => new Set(keys).add(seen.key));
      if (record && record.drawSeen !== seen.key) commit({ ...record, drawSeen: seen.key });
      const name = seen.winner === null ? null : seen.candidates[seen.winner]?.name;
      if (!name) return;
      // 다시 뽑아 같은 사람이 또 나와도 읽히게 회차를 드러내고, 영역을 한 번 비운 뒤 채운다(같은 글자를 다시 넣으면 읽지 않는다).
      const text =
        seen.round >= 2 ? `다시 뽑은 결과, 오늘은 ${name} 쪽으로 맞춰요.` : `뽑기 결과, 오늘은 ${name} 쪽으로 맞춰요.`;
      setDrawAnnouncement("");
      window.setTimeout(() => setDrawAnnouncement(text), 100);
    },
    [record, commit],
  );
  const shownDraw = room ? roomDraw(room) : null;
  const drawUnseen =
    shownDraw !== null &&
    shownDraw.winner !== null &&
    !seenDraws.has(shownDraw.key) &&
    record?.drawSeen !== shownDraw.key;
  // 동작 줄이기면 재생 없이 바로 접힌 결과다(이 기기에서는 본 것으로 둔다).
  useEffect(() => {
    if (!drawUnseen || !reducedMotion || !shownDraw) return;
    markDrawSeen(shownDraw);
    if (drawControl.drewKey === shownDraw.key) setFocusResults(true);
  }, [drawUnseen, reducedMotion, shownDraw, markDrawSeen, drawControl.drewKey]);

  const people = useMemo(() => (room ? roomPeople(room) : []), [room]);
  const hostName = people.find((p) => p.isHost)?.name ?? "방장";
  // 방장이 모두의 칸을 넣은 방(#227)인지는 지금 명단으로 정한다. 잠금을 풀어 직접 들어온 사람이 있으면 일반 잠긴 방 안내를 보인다.
  const allEnteredByHost = people.some((p) => p.enteredByHost) && people.every((p) => p.isHost || p.enteredByHost);
  const stationScope = useMemo(() => (room ? roomStationScope(room) : null), [room]);

  // 정원이 찬 방에 들어오려던 사람(참여하지 않았고 방장도 아님): 인원 상한 수요로 한 번만 센다. 방장이 예상 인원을 4로 고르는 것은 세지 않는다.
  const cannotJoinFull = room !== undefined && !record?.hostToken && joinState(room) === "full";
  // 어느 방에서 보냈는지 기억한다: 같은 방에서는 1회, 다른 방으로 옮겨 가면(roomId가 바뀌면) 다시 센다.
  const fullReportedFor = useRef<string | null>(null);
  const roomHash = room?.roomHash;
  useEffect(() => {
    if (!cannotJoinFull || fullReportedFor.current === roomId) return;
    fullReportedFor.current = roomId;
    track("people_limit_hit", { surface: "room_full", ...roomHashProperty({ roomId, roomHash }) });
  }, [cannotJoinFull, roomId, roomHash]);

  if (record === undefined || (query.isPending && !room)) return <RoomLoading />;
  if (gone) return <RoomGone recreateRoomId={hasRoomSettings(roomId) ? roomId : null} />;
  if (notFoundVerdict === "unknown") {
    return (
      <RoomLoadError
        message={roomErrorMessage(query.error)}
        onRetry={() => {
          setNotFoundVerdict(null);
          actions.refresh();
        }}
      />
    );
  }
  if (notFound) return <RoomLoading />;
  if (query.isError && !room) {
    return <RoomLoadError message={roomErrorMessage(query.error)} onRetry={() => void query.refetch()} />;
  }
  if (!room) return <RoomLoading />;

  const state = joinState(room);
  const chosen = roomCandidates(room);
  const joined = state === "joined";
  const isHost = Boolean(record?.hostToken);
  const selfIndex = people.findIndex((p) => p.isSelf);
  const myValue = (): ParticipantFormValue => {
    const self = room.participants.find((p) => p.isSelf === true);
    const station = self?.originCode ? stationByCode(self.originCode) : undefined;
    return {
      // 이름은 사람이 넣은 원문(nickname)만 채운다. label("참가자 N" 등)을 이름 칸에 넣지 않는다.
      nickname: self?.nickname ?? "",
      station: station ?? null,
    };
  };
  const today = todayInSeoul();
  const meetingDay = isMeetingDayReached(room.meetingDate, today) || !room.meetingDate;
  const enough = room.participants.length >= 2;
  // 방장이 정한 예상 인원이 찼으면 잠금 버튼으로는 열 수 없다(서버가 정원 도달을 locked로 돌려준다).
  const fullByCount =
    room.locked && Boolean(record?.expectedCount) && room.participants.length >= (record?.expectedCount ?? 5);
  const decision: RoomDecisionMode =
    room.shareVersion === undefined
      ? { kind: "local" }
      : joined && token
        ? { kind: "member", control: decisionControl }
        : { kind: "viewer" };
  // 공유 칸은 하나다. 혼자일 때는 링크 보내기가 가장 먼저 할 일이라 맨 위, 둘 이상이면 결과 아래(참여자 목록 다음).
  const share = joined ? <RoomShareSection roomId={roomId} room={room} /> : null;
  const canJoinHere = !joined && state === "can-join";

  // 참여자 목록·내 항목 고치기·참여 폼·못 들어오는 안내. 결과가 있으면 폰에서 1위가 첫 화면에 들어오도록 결과 아래에 둔다(#168).
  const roomPeopleBlock = (
    <>
      <PeopleList
        people={people}
        maxPeople={MAX_PEOPLE}
        canKick={isHost}
        editing={actions.editing}
        busy={actions.busy}
        onEditSelf={actions.startEdit}
        onRemoveSelf={actions.leave}
        onKick={actions.kick}
      />
      {actions.actionError && !isHost ? (
        <p role="alert" className="-mt-2 text-sm font-semibold text-destructive">
          {actions.actionError}
        </p>
      ) : null}

      {joined && actions.editing ? (
        <JoinForm
          key="edit"
          mode="edit"
          initial={myValue()}
          personIndex={Math.max(0, selfIndex)}
          pending={actions.editPending}
          timeBasis={room.timeBasis}
          scope={stationScope ?? OPEN_SCOPE}
          error={actions.editError}
          onSubmit={(input, value) => {
            if (value.station) saveRememberedMe({ code: value.station.code, nickname: value.nickname.trim() });
            actions.edit(input);
          }}
          onCancel={actions.cancelEdit}
        />
      ) : null}

      {canJoinHere ? (
        <>
          <div id={JOIN_FORM_ID} className="scroll-mt-4">
            <JoinForm
              key="join"
              mode="join"
              initial={joinValue}
              personIndex={room.participants.length}
              pending={actions.joinPending}
              timeBasis={room.timeBasis}
              scope={stationScope ?? OPEN_SCOPE}
              error={actions.joinError}
              onSubmit={(input, value) => {
                if (value.station) saveRememberedMe({ code: value.station.code, nickname: value.nickname.trim() });
                actions.join(input);
              }}
            />
          </div>
          {storable ? null : (
            <p role="status" className="-mt-2 text-[13px] text-destructive">
              이 브라우저는 저장 공간을 막아 두어서, 참여한 뒤 이 기기에서 내 항목을 고칠 수 없어요.
            </p>
          )}
        </>
      ) : null}
      {!joined && (state === "full" || state === "locked") ? (
        <CannotJoin reason={state} enteredBy={allEnteredByHost ? hostName : null} />
      ) : null}
    </>
  );

  const draw = shownDraw;
  const compactDrawIntro = draw !== null && enough;
  const when = meetingWhenText(room.meetingDate ?? null, room.meetingTime ?? null, room.meetingBand ?? null);
  const meeting = when ? `약속 ${when}` : null;
  const roomSummary = meeting ? `${modeText(room)} · ${meeting}` : modeText(room);
  const joinJump =
    enough && canJoinHere ? (
      <JumpButton targetId={JOIN_FORM_ID} focus="input" primary className="wide:hidden">
        나도 출발역 넣기
      </JumpButton>
    ) : null;
  const expectedCount = record?.expectedCount ?? null;
  const playDraw = drawUnseen && !reducedMotion;
  const drawSection = draw ? (
    <>
      <p aria-live="polite" className="sr-only">
        {drawAnnouncement}
      </p>
      <FavorDrawCard
        key={`${draw.key}:${playDraw ? "play" : "summary"}`}
        variant={playDraw ? "play" : "summary"}
        roomId={roomId}
        draw={draw}
        viewer={isHost ? "host" : draw.selfLate ? "late" : "member"}
        full={expectedCount === null ? null : room.participants.length >= expectedCount}
        joinedCount={room.participants.length}
        expectedCount={expectedCount}
        focusOnMount={
          playDraw && drawControl.drewKey === draw.key
            ? "skip"
            : draw.round === 0 && drawControl.started
              ? "heading"
              : null
        }
        pending={drawControl.pending}
        error={drawControl.error}
        onDraw={drawControl.draw}
        onPlayed={(focusInside) => {
          if (focusInside) setFocusResults(true);
          markDrawSeen(draw);
        }}
      />
    </>
  ) : null;

  const result = (
    <RoomResult
      roomId={roomId}
      room={room}
      participantToken={viewerToken}
      participantId={participantId}
      isHost={isHost}
      decision={decision}
      onRoomGone={() => setResultGone(true)}
      onResultSeen={() => {
        if (record && !record.resultSeenAt) commit({ ...record, resultSeenAt: new Date().toISOString() });
      }}
      settledDraw={playDraw ? null : draw}
      renderAfter={(view) =>
        // 후보 비교 방에서는 '실제로 어디서 만났나'를 묻지 않는다(#286 결정 14).
        joined && token && meetingDay && !chosen ? (
          <OutcomeCard
            roomId={roomId}
            participantToken={token}
            topStationCode={view.candidates[0]?.stationCode ?? ""}
            roomHash={room.roomHash}
            resultSeenAt={record?.resultSeenAt}
            answered={Boolean(record?.outcomeAnswered)}
            collapsed={!room.meetingDate}
            onAnswered={() => record && commit({ ...record, outcomeAnswered: true })}
          />
        ) : null
      }
    />
  );
  const waitingForPeople = (
    <section role="status" className="rounded-2xl border border-rule bg-surface p-5 text-[15px] text-ink-soft">
      두 명 이상 들어오면 결과를 볼 수 있어요.
    </section>
  );

  // 배치(#168). 폰(한 칸)은 문서 순서대로 보인다:
  // - 결과 전(1명): 소개 → 링크 보내기 → 참여자·참여 폼 → "두 명 이상…" → 방장 설정
  // - 결과 있음:    소개 → (참여 전) 나도 출발역 넣기 → 결과 → 참여자·참여 폼 → 링크 다시 보내기 → 방장 설정
  // 참여자·참여 폼 묶음은 두 경우 모두 RoomShell 자식 중 같은 자리(소개 묶음·결과 자리 다음)에 둔다. 두 번째 사람이 들어와 결과가 생겨도 이 묶음은
  // 다시 그려지지 않고(넣던 이름·역 검색어·포커스가 그대로) 결과와 안내 칸이 그 앞뒤 자리에 들고 난다. 빈 자리는 null로 둔다.
  // 사다리 방은 소개 묶음 끝에 사다리를 둔다. 두 칸(wide)에서도 추천과 참여자는 소개 묶음 다음 행에서 시작한다.
  // 일반 방은 MAIN이 오른쪽 칸 전체를 쓰고, SIDE 셋이 왼쪽 칸에 차례로 쌓인다.
  return (
    <RoomShell split="room">
      <div className={cn(ROOM_SIDE, compactDrawIntro && "max-wide:gap-2")}>
        <RoomIntro
          title={isHost ? "내가 만든 방" : "함께 정하는 만날 역"}
          brief={enough}
          aside={
            enough ? (
              <JumpButton targetId={PEOPLE_TITLE_ID} focus="self" className="-my-2 -mr-2 wide:hidden">
                들어온 사람 {people.length}/{MAX_PEOPLE}명
              </JumpButton>
            ) : null
          }
        />
        <p className={cn("-mt-3 text-[14px] font-semibold text-ink-soft", compactDrawIntro && "hidden wide:block")}>
          {roomSummary}
        </p>
        {chosen ? <CandidateChips candidates={chosen} /> : null}
        {/* 폰에서는 바로 아래 사다리 카드가 뽑기 상태를 보여 준다. 약속과 참여 버튼은 폭이 충분하면 같은 줄에 둔다. */}
        {compactDrawIntro && (meeting || joinJump) ? (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 wide:hidden">
            {meeting ? <p className="text-sm font-semibold text-ink-soft">{meeting}</p> : null}
            {joinJump}
          </div>
        ) : null}
        {enough ? (compactDrawIntro ? null : joinJump) : share}
        {drawSection}
        {!draw && !chosen && isHost && enough && room.shareVersion !== undefined ? (
          <div>
            <Button
              type="button"
              variant="outline"
              className="min-h-12"
              disabled={drawControl.pending}
              onClick={() => {
                if (room.shareVersion !== undefined) drawControl.start(room.shareVersion);
              }}
            >
              {drawControl.pending ? "사다리 준비 중…" : "사다리로 정하기"}
            </Button>
            {drawControl.error ? (
              <p role="alert" className="mt-2 text-sm text-destructive">
                {drawControl.error}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {enough || draw ? (
        <div className={cn(ROOM_MAIN, draw && "wide:row-start-3 wide:row-span-2")}>
          {enough ? result : waitingForPeople}
          {enough && isHost ? (
            <section
              aria-labelledby="recreate-title"
              className="flex flex-col gap-3 rounded-2xl border border-rule bg-surface p-5"
            >
              <h2 id="recreate-title" className="text-[18px] font-extrabold text-ink">
                다음에도 이 사람들과 만나요?
              </h2>
              <p className="text-[14px] text-ink-soft">
                {chosen
                  ? "새 방 입력을 내 칸과 이 방의 후보로 채워요. 친구는 새 링크에서 각자 넣어요."
                  : people.some((p) => p.enteredByHost)
                    ? "새 방 입력을 이 방의 이름·출발역과 추천 기준으로 채워요. 약속 날짜는 새로 골라요."
                    : "새 방 입력을 내 칸과 이 방의 추천 기준으로 채워요. 친구는 새 링크에서 각자 넣어요."}
              </p>
              <RecreateLink roomId={roomId} room={room} />
            </section>
          ) : null}
        </div>
      ) : null}

      <div className={ROOM_SIDE}>
        {roomPeopleBlock}
        {enough ? share : null}
      </div>

      {enough || draw ? null : <div className={ROOM_MAIN}>{waitingForPeople}</div>}

      <div className={ROOM_SIDE}>
        {isHost ? (
          <HostControls
            locked={room.locked}
            lockedByCount={fullByCount}
            busy={actions.busy}
            error={actions.actionError}
            onToggleLock={actions.lock}
            onDeleteRoom={actions.remove}
          />
        ) : null}

        <p className="text-center text-xs text-muted-foreground">
          {parenSafe(
            "약속일을 정했다면 약속 다음 날, 아니면 마지막 변경 후 7일 뒤에 방이 사라져요(만든 뒤 최대 30일).",
          )}
        </p>
      </div>
    </RoomShell>
  );
}

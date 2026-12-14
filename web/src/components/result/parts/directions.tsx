"use client";

import { CheckIcon, ChevronDownIcon, MapIcon, RouteIcon } from "lucide-react";
import { useRef, useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { track } from "@/lib/analytics";
import type { Mode } from "@/lib/api/types";
import type { CandidateView, PersonTimeView } from "@/lib/result/view-model";
import { cn } from "@/lib/utils";

const linkButton = cn(
  buttonVariants({ variant: "outline" }),
  "h-11 min-w-fit grow-2 rounded-lg text-[15px] font-semibold",
);
/** 카카오맵 길찾기(#120 대신): 정확한 노선·환승은 길찾기가 보여 주므로 지도보다 넓고 테두리를 굵게 둔다. */
const routeButton = cn(
  buttonVariants({ variant: "outline" }),
  "h-11 min-w-fit grow-3 rounded-lg border-2 border-ink text-[15px] font-bold",
);
const chooseButton = cn(buttonVariants(), "h-12 w-full rounded-xl text-[16px] font-bold");

/**
 * 방에서의 "이 역으로 정했어요". 참여한 사람(member)은 서버에 정하고 모두에게 보인다. 참여하지 않고 보기만 하는 사람(viewer)에게는
 * 정하기 버튼이 없다. 없으면(혼자 입력한 결과, 번호를 모르는 옛 서버의 방) 이 화면에서만 표시하고 통계만 보낸다.
 */
export type RoomChoice =
  | { kind: "viewer" }
  | {
      kind: "member";
      decidedCode: string | null;
      pending: boolean;
      /** 보이는 결과가 지금 방의 번호로 계산됐을 때만 있다. 새 결과를 받는 동안은 null(옛 번호로 보내면 서버가 거절한다). */
      decide: ((stationCode: string, onApplied: () => void) => void) | null;
    };

/** "이 역으로 정했어요" 이벤트에 필요한 화면 맥락(모드·인원·누가 보는 화면인지). 출발역·이름은 담지 않는다. */
export type ChoiceContext = {
  mode: Mode;
  participantCount: number;
  variant: "creator" | "received";
  room?: RoomChoice;
};

type Route = PersonTimeView & { directionsUrl: string };

function RouteLinks({ routes, candidate, onOpen }: { routes: Route[]; candidate: CandidateView; onOpen: () => void }) {
  return (
    <ul>
      {routes.map((p) => (
        <li key={p.index}>
          <a
            href={p.directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onOpen}
            className="flex min-h-11 flex-col justify-center rounded-md px-2 py-2 hover:bg-accent"
          >
            <span className="text-[15px] font-semibold text-ink">{p.name}</span>
            <span className="text-[13px] text-muted-foreground">
              {p.originName} → {candidate.stationName}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** 방 참여자의 정하기 버튼. 이미 이 역이면 눌린 상태로 두고, 다른 역이 정해져 있으면 바꾸기다. 풀기는 정한 역 안내에 있다. */
function RoomDecideButton({
  room,
  stationCode,
  onApplied,
}: {
  room: Extract<RoomChoice, { kind: "member" }>;
  stationCode: string;
  onApplied: () => void;
}) {
  const decided = room.decidedCode === stationCode;
  const { decide } = room;
  return (
    <>
      <button
        type="button"
        onClick={() => decide?.(stationCode, onApplied)}
        disabled={decided || room.pending || !decide}
        aria-pressed={decided}
        className={cn(chooseButton, decided && "bg-ink/80 disabled:opacity-100")}
      >
        <CheckIcon aria-hidden="true" />
        {decided ? "정한 역" : room.decidedCode ? "이 역으로 바꾸기" : "이 역으로 정했어요"}
      </button>
      {decided ? null : (
        <p className="text-center text-[13px] text-muted-foreground">
          {decide ? "정하면 방 사람 모두에게 표시" : "새 결과 불러오는 중"}
        </p>
      )}
    </>
  );
}

/**
 * 지도에서 보기 + 사람별 카카오맵 길찾기 + "이 역으로 정했어요". 웹 링크가 기본(앱 스킴은 공식 문서가 없어 쓰지 않는다).
 *
 * "이 역으로 정했어요"는 실제로 만날 역을 정했는지의 대리 지표다. 혼자 입력한 결과에서는 누르면 길찾기로 이어진다:
 * 받은 링크에서 "나"를 골랐다면 내 길찾기를 바로 열고, 아니면 사람별 길찾기를 고르는 목록을 연다.
 * 길찾기 링크가 없는 카드는 눌렀다는 표시만 한다. 한 카드에서 여러 번 눌러도 한 번만 센다.
 * 방에서는 서버에 정하고(`choice.room`), 서버가 받았을 때 센다. 길찾기는 아래 링크 버튼으로 연다.
 */
export function Directions({
  candidate,
  choice,
  meIndex = null,
}: {
  candidate: CandidateView;
  choice: ChoiceContext;
  meIndex?: number | null;
}) {
  const [chosen, setChosen] = useState(false);
  const [open, setOpen] = useState(false);
  const counted = useRef(false);
  const opened = () => track("map_app_opened", { app: "kakao", rank: candidate.rank });
  const routes = candidate.people.filter((p): p is Route => p.directionsUrl !== null);
  const mine = meIndex === null ? undefined : routes.find((p) => p.index === meIndex);

  const chosenEvent = () =>
    track("station_chosen", {
      rank: candidate.rank,
      meeting_station_code: candidate.stationCode,
      mode: choice.mode,
      participant_count: choice.participantCount,
      link_variant: choice.variant,
    });
  const choose = () => {
    setChosen(true);
    if (counted.current) return;
    counted.current = true;
    chosenEvent();
  };

  return (
    <div className="flex flex-col gap-2">
      {choice.room ? (
        choice.room.kind === "member" ? (
          <RoomDecideButton room={choice.room} stationCode={candidate.stationCode} onApplied={chosenEvent} />
        ) : null
      ) : mine ? (
        <a
          href={mine.directionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => {
            choose();
            opened();
          }}
          className={chooseButton}
        >
          <CheckIcon aria-hidden="true" />이 역으로 정했어요
        </a>
      ) : routes.length > 0 ? (
        <Popover
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (next) choose();
          }}
        >
          <PopoverTrigger
            // 후보마다 버튼이 있으므로 역 코드로 구분해야 수화 뒤 누른 카드의 버튼에 재생된다.
            data-early-result-click={`decide-${candidate.stationCode}`}
            className={chooseButton}
          >
            <CheckIcon aria-hidden="true" />이 역으로 정했어요
          </PopoverTrigger>
          <PopoverContent align="center" className="w-72 p-1.5">
            <p className="px-2 pt-1 pb-1.5 text-sm font-semibold text-ink">정했어요! 각자 길찾기로</p>
            <RouteLinks routes={routes} candidate={candidate} onOpen={opened} />
          </PopoverContent>
        </Popover>
      ) : (
        <button
          type="button"
          onClick={choose}
          aria-pressed={chosen}
          className={cn(chooseButton, chosen && "bg-ink/80")}
        >
          <CheckIcon aria-hidden="true" />
          {chosen ? "정했어요!" : "이 역으로 정했어요"}
        </button>
      )}
      {!choice.room && routes.length > 0 ? (
        <p className="text-center text-[13px] text-muted-foreground">
          {mine ? "누르면 카카오맵 길찾기로 연결" : "누르면 사람별 카카오맵 길찾기 선택"}
        </p>
      ) : null}
      {/* 좁은 칸(두 칸 배치·확대)에서는 두 버튼이 줄을 바꾼다. */}
      <div className="flex flex-wrap gap-2">
        {mine ? (
          <a
            href={mine.directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={opened}
            className={routeButton}
          >
            <RouteIcon aria-hidden="true" />내 길찾기
          </a>
        ) : routes.length > 0 ? (
          <Popover>
            <PopoverTrigger className={routeButton} data-early-result-click={`routes-${candidate.stationCode}`}>
              <RouteIcon aria-hidden="true" />
              카카오맵 길찾기
              <ChevronDownIcon aria-hidden="true" />
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 p-1.5">
              <p className="px-2 pt-1 pb-1.5 text-xs text-muted-foreground">카카오맵 대중교통 길찾기</p>
              <RouteLinks routes={routes} candidate={candidate} onOpen={opened} />
            </PopoverContent>
          </Popover>
        ) : null}
        {candidate.placeUrl ? (
          <a
            href={candidate.placeUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={opened}
            className={linkButton}
          >
            <MapIcon aria-hidden="true" />
            지도에서 보기
          </a>
        ) : null}
      </div>
    </div>
  );
}

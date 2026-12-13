import argparse
import csv
from datetime import date, timedelta
from pathlib import Path

POSTHOG_COLUMNS = ("first_visits", "first_visit_creates", "invite_opens", "invite_joins")
SERVER_COLUMNS = ("rooms_created", "participants_joined")


def read_counts(path: Path, columns: tuple[str, ...]) -> dict[date, tuple[int, ...]]:
    counts: dict[date, tuple[int, ...]] = {}
    with path.open(encoding="utf-8-sig", newline="") as source:
        reader = csv.DictReader(source)
        if not {"week_start", *columns}.issubset(reader.fieldnames or []):
            raise ValueError(f"{path}: 예상한 CSV 열 이름을 찾을 수 없습니다.")
        for row in reader:
            week = date.fromisoformat(row["week_start"])
            values = tuple(int(row[column]) for column in columns)
            if week in counts or any(value < 0 for value in values):
                raise ValueError(f"{path}: {week} 행이 중복되거나 건수가 음수입니다.")
            counts[week] = values
    return counts


def rate(converted: int, entered: int) -> str:
    if converted > entered:
        raise ValueError("전환 건수가 분모보다 큽니다.")
    return f"{converted}/{entered} ({converted / entered:.1%})" if entered else "0/0 (집계 대상 없음)"


def render(start: date, weeks: int, posthog_path: Path, server_path: Path) -> str:
    if start.weekday() != 0 or weeks < 1:
        raise ValueError("시작일은 월요일이어야 하고 주 수는 1 이상이어야 합니다.")
    dates = [start + timedelta(weeks=index) for index in range(weeks)]
    posthog = read_counts(posthog_path, POSTHOG_COLUMNS)
    server = read_counts(server_path, SERVER_COLUMNS)
    if not posthog.keys() <= set(dates) or server.keys() != set(dates):
        raise ValueError("두 CSV의 주차가 요청한 보고 기간과 일치하지 않습니다.")

    rows = [posthog.get(week, (0, 0, 0, 0)) + server[week] for week in dates]
    lines = [
        "| 주 시작일 (KST) | 첫 방문 → 방 생성 | 초대 링크 → 방 참여 | 서버 방 생성 | 서버 방 참여 |",
        "| --- | ---: | ---: | ---: | ---: |",
    ]
    totals = tuple(sum(column) for column in zip(*rows, strict=True))
    for label, row in [*zip(dates, rows, strict=True), ("전체", totals)]:
        first, created, opened, joined, server_created, server_joined = row
        lines.append(
            f"| {label} | {rate(created, first)} | {rate(joined, opened)} | {server_created} | {server_joined} |"
        )
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description="PostHog 전환율과 서버 합계의 주간 보고서를 출력합니다.")
    parser.add_argument("--start", type=date.fromisoformat, required=True, help="첫 주 월요일 (KST)")
    parser.add_argument("--weeks", type=int, default=6, help="보고 기간의 주 수")
    parser.add_argument("posthog_csv", type=Path)
    parser.add_argument("server_csv", type=Path)
    args = parser.parse_args()
    try:
        print(render(args.start, args.weeks, args.posthog_csv, args.server_csv))
    except (OSError, TypeError, ValueError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()

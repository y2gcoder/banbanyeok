import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { TimeSlot } from "@/lib/when/time-slot";
import { REGIONS_ENABLED, type RegionId, stationByCode } from "./index";
import raw from "./index.gen.json";
import { blockedReason } from "./scope";

/**
 * 후보 비교 방(#286)에서 구분별로 고를 수 없는 만날 역은 웹 색인의 `regionCoverage`에서 구한다. 그 규칙이 같은 세대의 od 행렬과 맞는지 본다:
 * 그 구분의 지원 출발역 누구도 갈 수 없는 만날 역이 정확히 '시간표 준비 중'으로 막히는 역이어야 한다. 데이터를 새로 받으면 이 검사도 따라간다.
 */
const artifacts = resolve(import.meta.dirname, "../../../../data/artifacts/dev");
type Coverage = { available: boolean; missingServices: string[]; unsupportedOrigins: string[] };
const manifest = JSON.parse(readFileSync(resolve(artifacts, "regional/manifest.v5.json"), "utf8")) as {
  dataVersion: string;
  files: { od: { path: string }; odSlots: Record<string, { path: string }> };
  regionCoverage: Record<string, Record<string, Coverage>>;
};

const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
const decode = (v: number) => `${ALPHABET[v >> 10]}${ALPHABET[(v >> 5) & 31]}${ALPHABET[v & 31]}`;

function readOd(path: string) {
  const bytes = readFileSync(resolve(artifacts, path));
  const header = bytes.readUInt16LE(6);
  const n = bytes.readUInt32LE(16);
  const m = bytes.readUInt32LE(20);
  const origins = Array.from({ length: n }, (_, i) => decode(bytes.readUInt16LE(header + 2 * i)));
  const candidates = Array.from({ length: m }, (_, j) => decode(bytes.readUInt16LE(header + 2 * n + 2 * j)));
  const times = header + 2 * n + 2 * m;
  const reachable = (i: number, j: number) => bytes.readUInt16LE(times + 2 * (i * m + j)) !== 0xffff;
  return { origins, candidates, reachable };
}

const meeting = (raw as { meeting: string[] }).meeting;
const slots = {
  "weekday-day": manifest.files.od.path,
  ...Object.fromEntries(Object.entries(manifest.files.odSlots).map(([k, v]) => [k, v.path])),
};

describe.runIf(REGIONS_ENABLED && raw.dataVersion === manifest.dataVersion)("구분별로 고를 수 없는 만날 역", () => {
  it.each(Object.entries(slots))(
    "%s: regionCoverage로 막는 역 = od에서 지원 출발역 누구도 갈 수 없는 역",
    (slot, path) => {
      const od = readOd(path);
      for (const region of Object.keys(manifest.regionCoverage) as RegionId[]) {
        const unsupported = new Set(manifest.regionCoverage[region]?.[slot]?.unsupportedOrigins ?? []);
        const origins = od.origins.flatMap((code, i) =>
          stationByCode(code)?.region === region && !unsupported.has(code) ? [i] : [],
        );
        const unreachable = od.candidates
          .flatMap((code, j) => (stationByCode(code)?.region === region && meeting.includes(code) ? [{ code, j }] : []))
          .filter(({ j }) => origins.every((i) => !od.reachable(i, j)))
          .map(({ code }) => code)
          .sort();
        const blocked = meeting
          .filter((code) => {
            const station = stationByCode(code);
            return (
              station?.region === region &&
              blockedReason(station, { region, slot: slot as TimeSlot, meeting: true }) !== null
            );
          })
          .sort();
        expect(blocked, `${region} ${slot}`).toEqual(unreachable);
      }
    },
  );

  it("막는 이유는 시간표 준비 중이라고 말한다", () => {
    for (const code of meeting) {
      const station = stationByCode(code);
      if (!station) continue;
      const reason = blockedReason(station, { region: station.region, slot: "saturday-day", meeting: true });
      if (reason) expect(reason).toMatch(/^토요일 .+ 시간표 준비 중이라 비교할 수 없어요$/);
    }
  });
});

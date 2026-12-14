import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { PassThrough } from "node:stream";
import { test } from "node:test";

await test("reports Worker timings by request path and account analytics", async (t) => {
  const base = "https://measure.example";
  const worker = "test-worker";
  const pair = "/meet/aaa-bbb";
  const og = "/s/og?v=1&o=aaa.bbb&m=f";
  const fixtureEvent = (url: string, status: number, cpu: number, wall: number) => ({
    dataset: "cloudflare-workers",
    timestamp: 1797206400000,
    source: { message: `GET ${url}` },
    $metadata: { type: "cf-worker-event" },
    $workers: {
      scriptName: worker,
      eventType: "fetch",
      outcome: status === 503 ? "exceededCpu" : "ok",
      cpuTimeMs: cpu,
      wallTimeMs: wall,
      event: { request: { url, method: "GET" }, response: { status } },
    },
  });
  const invocation = fixtureEvent(`${base}/`, 200, 0, 4);
  const fixture = [
    invocation,
    fixtureEvent(`${base}/`, 200, 3, 8),
    {
      ...invocation,
      $metadata: { type: "cf-worker-log" },
      source: { message: "콘솔 로그" },
      $workers: { scriptName: worker, eventType: "fetch", event: invocation.$workers.event },
    },
    fixtureEvent(base + og, 503, 11, 27),
    fixtureEvent(`${base}/s/og?v=2&o=aaa.bbb&m=f`, 200, 99, 99),
    fixtureEvent("https://other.example/", 200, 99, 99),
  ]
    .map((event) => JSON.stringify(event))
    .join("\n");

  const stdout = new PassThrough();
  const child = Object.assign(new childProcess.ChildProcess(), {
    stdout,
    stderr: new PassThrough(),
    kill: () => {
      stdout.once("end", () => child.emit("close", 130, null));
      stdout.end(`${JSON.stringify(fixtureEvent(`${base}/api/healthz`, 200, 2, 6))}\n`);
      child.stderr.end();
      return true;
    },
  });
  t.mock.method(childProcess, "spawn", (cmd: string, args: readonly string[]) => {
    assert.equal(cmd, "pnpm");
    assert.deepEqual(args, ["exec", "cf", "observability", "tail", "--worker", worker]);
    const split = fixture.indexOf("exceededCpu") + 3;
    queueMicrotask(() => {
      stdout.write(fixture.slice(0, split));
      stdout.write(`${fixture.slice(split)}\n{invalid json}\n`);
    });
    return child;
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });

  const env = {
    BASE_URL: base,
    WORKER_NAME: worker,
    REPEATS: "2",
    CLOUDFLARE_API_TOKEN: "offline",
    CLOUDFLARE_ACCOUNT_ID: "test-account",
  };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }

  const setTimeoutReal = setTimeout;
  t.mock.method(globalThis, "setTimeout", (callback: () => void) => setTimeoutReal(callback, 0));
  const fetch = t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    if (url === "https://api.cloudflare.com/client/v4/graphql") {
      const body = JSON.parse(String(init?.body));
      assert.match(body.query, /workersInvocationsAdaptive/);
      assert.equal(body.variables.script, worker);
      assert.equal(body.variables.account, "test-account");
      return Response.json({
        data: {
          viewer: {
            accounts: [
              {
                workersInvocationsAdaptive: [
                  {
                    dimensions: { status: "exceededCpu" },
                    sum: { requests: 1, errors: 1 },
                    quantiles: { cpuTimeP50: 10, cpuTimeP90: 11, cpuTimeP99: 12, wallTimeP50: 20, wallTimeP99: 30 },
                  },
                ],
              },
            ],
          },
        },
      });
    }
    assert.equal(new URL(url).origin, base);
    if (url === `${base}/sitemap.xml`) return new Response(`<loc>${base}${pair}</loc>`);
    return new Response("", { status: url === base + og ? 503 : 200 });
  });
  let report = "";
  t.mock.method(process.stdout, "write", (chunk: string) => {
    report += chunk;
    return true;
  });

  await import("./measure-cpu.ts");

  assert.match(report, /\| `\/` \| 2 \| 200×2 \| 2 \| 0\.0 \| 0\.0 \| 3\.0 \| 3\.0 \| 4\.0 \| 8\.0 \| 8\.0 \|/);
  assert.match(
    report,
    /\| `\/s\/og\?v=1&o=aaa\.bbb&m=f` \| 2 \| 503×2 \| 1 \| 11\.0 \| 11\.0 \| 11\.0 \| 11\.0 \| 27\.0 \|/,
  );
  assert.match(report, /\| `\/api\/healthz` \| 2 \| 200×2 \| 1 \| 2\.0/);
  assert.match(report, /tail 이벤트 6건\(요청 18건\), 파싱 실패 1건, outcome이 ok가 아닌 이벤트 1건/);
  assert.match(report, /status=503 outcome=exceededCpu cpu=11 wall=27/);
  assert.match(report, /\| exceededCpu \| 1 \| 10\.0 \| 11\.0 \| 12\.0 \| 20\.0 \| 30\.0 \|/);
  assert.equal(fetch.mock.callCount(), 20);
});

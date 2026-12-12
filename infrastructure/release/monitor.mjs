// The caller cannot supply hosts, credentials or URLs.
import { setTimeout as delay } from "node:timers/promises";
import { get } from "node:http";
import { connect } from "node:net";
import { Readable } from "node:stream";
import { performance } from "node:perf_hooks";

const targets = [
  { name: "live", port: 5080, path: "/api/health/live", ms: 2000, bytes: 2048 },
  {
    name: "ready",
    port: 5080,
    path: "/api/health/ready",
    ms: 6000,
    bytes: 2048,
  },
  { name: "web", port: 3000, path: "/ru", ms: 4000, bytes: 512 * 1024 },
];

function loopback({ port, path, name }, signal) {
  const host = "127.0.0.1";
  return new Promise((resolve, reject) => {
    const request = get(
      {
        host,
        port,
        path,
        signal,
        maxHeaderSize: 16 * 1024,
        // Direct IPv4 socket, no global agent, proxy, DNS or redirect handling.
        createConnection: () => connect({ host, port, family: 4, signal }),
        headers: {
          Accept: name === "web" ? "text/html" : "application/json",
          "Accept-Encoding": "identity",
          "Cache-Control": "no-cache",
          Connection: "close",
        },
      },
      resolve,
    );
    request.on("error", reject);
    request.on("upgrade", (_response, socket) => {
      socket.destroy();
      reject(new Error("upgrade"));
    });
  });
}

async function validate(target, response) {
  if (response.statusCode !== 200) return "http";
  const headers = response.headers;
  const web = target.name === "web";
  const mime = headers["content-type"]?.split(";", 1)[0].trim().toLowerCase();
  if (mime !== (web ? "text/html" : "application/json")) return "media";
  if ((headers["content-encoding"] ?? "identity").toLowerCase() !== "identity")
    return "encoding";
  if (
    !web &&
    !/(?:^|,)\s*no-store\s*(?:,|$)/i.test(headers["cache-control"] ?? "")
  )
    return "cache";
  const declared = headers["content-length"];
  if (declared != null) {
    if (!/^\d+$/.test(declared)) return "invalid";
    if (Number(declared) > target.bytes) return "size";
  }
  let size = 0;
  const parts = [];
  for await (const chunk of response) {
    size += chunk.length;
    if (size > target.bytes) return "size";
    parts.push(chunk);
  }
  if (!response.complete || (declared != null && Number(declared) !== size))
    return "incomplete";
  let body;
  try {
    body = new TextDecoder("utf-8", { fatal: true }).decode(
      Buffer.concat(parts),
    );
  } catch {
    return "invalid";
  }
  // Accept only the current one-field contract, including JSON whitespace.
  if (!web)
    return /^[ \r\n\t]*\{[ \r\n\t]*"status"[ \r\n\t]*:[ \r\n\t]*"healthy"[ \r\n\t]*\}[ \r\n\t]*$/.test(
      body,
    )
      ? "ok"
      : "invalid";
  return /<html\b[^>]*\blang=["']ru["']/i.test(body) &&
    /<title\b[^>]*>[^<]{0,512}Enix Fit[^<]{0,512}<\/title>/i.test(body) &&
    /<h1(?:\s[^>]*)?>/i.test(body) &&
    /<\/html>\s*$/i.test(body)
    ? "ok"
    : "invalid";
}

async function probe(target, transport) {
  const start = performance.now();
  const controller = new AbortController();
  const { signal } = controller;
  let response;
  let status = 0;
  let outcome;
  const timer = setTimeout(() => controller.abort(), target.ms);
  // One deadline for connect, headers and the entire response, even if an
  // upstream sends a few bytes periodically without finishing the body.
  const deadline = new Promise((resolve) => {
    signal.addEventListener("abort", () => resolve("timeout"), { once: true });
  });
  async function check() {
    response = await transport(target, signal);
    if (signal.aborted) {
      response.destroy();
      return "timeout";
    }
    if (
      Number.isInteger(response.statusCode) &&
      response.statusCode >= 100 &&
      response.statusCode <= 599
    )
      status = response.statusCode;
    return validate(target, response);
  }
  try {
    outcome = await Promise.race([check(), deadline]);
  } catch {
    outcome = signal.aborted ? "timeout" : "transport";
  } finally {
    clearTimeout(timer);
    response?.destroy();
  }
  return {
    name: target.name,
    status,
    outcome,
    ms: Math.round(performance.now() - start),
  };
}

async function summary(transport) {
  const checks = await Promise.all(
    targets.map((target) => probe(target, transport)),
  );
  const failed = checks.filter((check) => check.outcome !== "ok").length;
  return {
    mode: "local",
    checks,
    passed: checks.length - failed,
    failed,
    exitCode: failed ? 1 : 0,
  };
}

// These responses are streams in the calling process. This path opens no sockets.
function transitions() {
  const state = new Map(
    targets.map(({ name }) => [name, { fail: 0, pass: 0, alert: false }]),
  );
  return ({ checks }) => {
    const live = checks.find((check) => check.name === "live").outcome === "ok";
    const events = [];
    for (const { name, outcome } of checks) {
      const current = state.get(name);
      if (name === "ready" && !live) {
        // Process failure makes the result for storage inconclusive.
        current.fail = current.pass = 0;
        continue;
      }
      current.pass = outcome === "ok" ? current.pass + 1 : 0;
      current.fail = outcome === "ok" ? 0 : current.fail + 1;
      if (!current.alert && current.fail === 2) {
        current.alert = true;
        events.push({ name, event: "alert" });
      } else if (current.alert && current.pass === 3) {
        current.alert = false;
        events.push({ name, event: "recovered" });
      }
    }
    return events;
  };
}

async function watch(limit) {
  const update = transitions();
  let failures = 0;
  for (let n = 1; n <= limit; n++) {
    const start = performance.now();
    const report = await summary(loopback);
    if (report.failed) failures++;
    const events = update(report);
    process.stdout.write(
      JSON.stringify({ at: new Date().toISOString(), ...report, events }) +
        "\n",
    );
    if (n < limit)
      await delay(Math.max(0, 30000 - (performance.now() - start)));
  }
  return {
    mode: "series",
    samples: limit,
    failures,
    exitCode: failures ? 1 : 0,
  };
}

async function selfTest() {
  const [live, ready, web] = targets;
  const healthy = '{"status":"healthy"}';
  const page =
    '<html lang="ru"><head><title>Главная · Enix Fit</title></head><body><h1>Проверка</h1></body></html>';
  const discarded = "discarded-test-value";
  function reply(body, status = 200, headers = {}, complete = true) {
    return (target) =>
      Object.assign(
        Readable.from(
          (Array.isArray(body) ? body : [body]).map((part) =>
            Buffer.from(part),
          ),
        ),
        {
          statusCode: status,
          complete,
          headers: {
            "content-type":
              target.name === "web"
                ? "text/html; charset=utf-8"
                : "application/json",
            "cache-control": "no-store",
            ...headers,
          },
        },
      );
  }
  const cases = [
    [live, reply(healthy), "ok"],
    [ready, reply([' { "status": ', '"healthy" }\n']), "ok"],
    [web, reply(page), "ok"],
    [ready, reply('{"status":"unhealthy"}', 503), "http"],
    [ready, reply(discarded, 429), "http"],
    [web, reply(page, 302, { location: discarded }), "http"],
    [live, reply('{"status":"unhealthy"}'), "invalid"],
    [live, reply("{"), "invalid"],
    [ready, reply('{"status":"healthy","other":1}'), "invalid"],
    [live, reply('{"status":"bad","status":"healthy"}'), "invalid"],
    [live, reply(Buffer.from([0xff])), "invalid"],
    [live, reply(healthy, 200, { "content-type": "text/plain" }), "media"],
    [live, reply(healthy, 200, { "cache-control": "public" }), "cache"],
    [live, reply(healthy, 200, { "content-encoding": "gzip" }), "encoding"],
    [live, reply(healthy, 200, { "content-length": "5000" }), "size"],
    [ready, reply(["x".repeat(1024), "y".repeat(1025)]), "size"],
    [live, reply(healthy, 200, {}, false), "incomplete"],
    [web, reply(page.replace("Enix Fit", discarded)), "invalid"],
    [web, reply(page.replace("ru", "en")), "invalid"],
    [
      live,
      () => {
        throw new Error(discarded);
      },
      "transport",
    ],
    [{ ...ready, ms: 15 }, () => new Promise(() => {}), "timeout"],
    [
      { ...live, ms: 15 },
      () =>
        Object.assign(new Readable({ read() {} }), {
          statusCode: 200,
          headers: {
            "content-type": "application/json",
            "cache-control": "no-store",
          },
        }),
      "timeout",
    ],
  ];
  let failed = 0;
  for (const [target, transport, expected] of cases) {
    const result = await probe(target, transport);
    if (
      result.outcome !== expected ||
      JSON.stringify(result).includes(discarded)
    )
      failed++;
  }
  const good = (target) =>
    reply(target.name === "web" ? page : healthy)(target);
  const allGood = await summary(good);
  if (allGood.exitCode !== 0 || allGood.passed !== 3) failed++;
  const unavailable = await summary((target) =>
    target === ready ? reply(discarded, 503)(target) : good(target),
  );
  if (
    unavailable.exitCode !== 1 ||
    unavailable.failed !== 1 ||
    unavailable.checks[1].status !== 503 ||
    JSON.stringify(unavailable).includes(discarded)
  )
    failed++;
  const update = transitions();
  const offline = await summary((target) => reply(discarded, 503)(target));
  const sequence = [
    [unavailable, ""],
    [allGood, ""],
    [unavailable, ""],
    [unavailable, "ready:alert"],
    [unavailable, ""],
    [allGood, ""],
    [allGood, ""],
    [offline, ""],
    [offline, "live:alert,web:alert"],
    [offline, ""],
    [allGood, ""],
    [allGood, ""],
    [allGood, "live:recovered,ready:recovered,web:recovered"],
    [offline, ""],
    [offline, "live:alert,web:alert"],
    [unavailable, ""],
    [unavailable, "ready:alert"],
  ];
  for (const [report, expected] of sequence)
    if (
      update(report)
        .map(({ name, event }) => name + ":" + event)
        .join(",") !== expected
    )
      failed++;
  return {
    mode: "self-test",
    passed: cases.length + 2 + sequence.length - failed,
    failed,
    exitCode: failed ? 1 : 0,
  };
}

async function main(args) {
  if (args.length === 1 && args[0] === "--self-test") return selfTest();
  if (args.length === 1 && args[0] === "--local") return summary(loopback);
  if (args.length === 1 && args[0] === "--check-three") return watch(3);
  if (args.length === 1 && args[0] === "--watch-local") return watch(Infinity);
  return { mode: "invalid-arguments", exitCode: 2 };
}

const report = await main(process.argv.slice(2)).catch(() => ({
  mode: "internal-error",
  exitCode: 2,
}));
process.stdout.write(JSON.stringify(report) + "\n");
process.exitCode = report.exitCode;

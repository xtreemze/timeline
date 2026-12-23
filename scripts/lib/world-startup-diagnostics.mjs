/** Test-browser-only helpers for #1470. Observes native GL calls; never changes their outcomes. */
export function validatedStartupUrl(value) {
  const url = new URL(value);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  const publicFixture =
    url.origin === "https://xtreemze.github.io" && url.pathname === "/timeline/lum/";
  const localFixture =
    local && ["http:", "https:"].includes(url.protocol) && url.pathname === "/lum/";
  if (!(publicFixture || localFixture) || url.username || url.password || url.search || url.hash) {
    throw new Error(
      "Startup diagnostics accept only the public or loopback synthetic fixture URL.",
    );
  }
  return url;
}

/**
 * This function is serialized into an isolated Playwright context by addInitScript.
 * Do not install it in application code. It calls the native method exactly once,
 * preserves the original receiver, parameters, return value and exceptions, and
 * never requests a GL capability that the application did not request itself.
 * Instrumentation adds overhead; its timings must not become performance gates.
 */
export function installPipelineQueryProbe(root = globalThis) {
  const proto = root.WebGL2RenderingContext?.prototype;
  const report = { events: [], dropped: 0, unavailable: !proto };
  root.__lumStartupGpuProbe = report;
  if (!proto) return;
  const names = new Map([
    [35714, "LINK_STATUS"],
    [35715, "VALIDATE_STATUS"],
    [35718, "ACTIVE_UNIFORMS"],
    [35721, "ACTIVE_ATTRIBUTES"],
    [35971, "TRANSFORM_FEEDBACK_VARYINGS"],
    [37297, "COMPLETION_STATUS_KHR"],
  ]);
  const programs = new WeakMap();
  const contexts = new WeakMap();
  let nextProgram = 1;
  let nextContext = 1;
  function programState(program) {
    if (!program || typeof program !== "object") return null;
    let state = programs.get(program);
    if (!state) {
      state = { id: nextProgram++, epoch: 0, completion: "unknown" };
      programs.set(program, state);
    }
    return state;
  }
  function contextId(context) {
    if (!contexts.has(context)) contexts.set(context, nextContext++);
    return contexts.get(context);
  }
  function append(event) {
    if (report.events.length < 4000) report.events.push(event);
    else report.dropped++;
  }
  function wrap(method) {
    let owner = proto;
    let descriptor;
    while (owner) {
      descriptor = Object.getOwnPropertyDescriptor(owner, method);
      if (descriptor) break;
      owner = Object.getPrototypeOf(owner);
    }
    if (typeof descriptor?.value !== "function" || !descriptor.configurable) return;
    const native = descriptor.value;
    Object.defineProperty(owner, method, {
      ...descriptor,
      value: function (...args) {
        const relevant =
          this instanceof root.WebGL2RenderingContext &&
          (method === "getExtension"
            ? String(args[0]).toUpperCase() === "KHR_PARALLEL_SHADER_COMPILE"
            : method !== "getProgramParameter" || names.has(args[1]));
        if (!relevant) return Reflect.apply(native, this, args);
        const start = root.performance.now();
        const state = method === "getExtension" ? null : programState(args[0]);
        const before = state?.completion ?? "unknown";
        let result;
        let threw = true;
        try {
          result = Reflect.apply(native, this, args);
          threw = false;
          return result;
        } finally {
          try {
            if (state && !threw && method === "linkProgram") {
              state.epoch++;
              state.completion = "unknown";
            } else if (state && !threw && method === "getProgramParameter" && args[1] === 37297) {
              if (result === true) state.completion = "complete";
              else if (result === false) state.completion = "pending";
            }
            append({
              method,
              contextId: contextId(this),
              programId: state?.id ?? null,
              epoch: state?.epoch ?? null,
              pname: method === "getProgramParameter" ? names.get(args[1]) : null,
              completionBefore: method === "linkProgram" ? "unknown" : before,
              result:
                method === "getExtension"
                  ? Boolean(result)
                  : typeof result === "boolean" || typeof result === "number"
                    ? result
                    : null,
              threw,
              startMs: start,
              durationMs: root.performance.now() - start,
            });
          } catch {
            // Diagnostics must not replace an original GL return value or exception.
          }
        }
      },
    });
  }
  for (const method of [
    "getExtension",
    "linkProgram",
    "getProgramParameter",
    "validateProgram",
    "getActiveUniform",
    "getActiveAttrib",
    "getTransformFeedbackVarying",
  ])
    wrap(method);
}

/** Separates proven pending from unknown; the latter does not prove a block or a premature query. */
export function summarizePipelineQueries(events) {
  const sum = (rows) => ({
    count: rows.length,
    durationMs: rows.reduce((duration, row) => duration + row.durationMs, 0),
    maxMs: Math.max(0, ...rows.map((row) => row.durationMs)),
  });
  const reflection = events.filter(
    (row) =>
      !row.threw &&
      ((row.method === "getProgramParameter" && row.pname !== "COMPLETION_STATUS_KHR") ||
        [
          "validateProgram",
          "getActiveUniform",
          "getActiveAttrib",
          "getTransformFeedbackVarying",
        ].includes(row.method)),
  );
  const byMethod = {};
  const buckets = new Map();
  for (const row of events) {
    const key = row.pname ?? row.method;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(row);
  }
  for (const [key, rows] of buckets) byMethod[key] = sum(rows);
  return {
    programsLinked: events.filter((row) => row.method === "linkProgram" && !row.threw).length,
    extensionQueries: events
      .filter((row) => row.method === "getExtension")
      .map((row) => row.result),
    byMethod,
    knownPendingReflection: sum(reflection.filter((row) => row.completionBefore === "pending")),
    unknownCompletionReflection: sum(
      reflection.filter((row) => row.completionBefore === "unknown"),
    ),
    completedReflection: sum(reflection.filter((row) => row.completionBefore === "complete")),
  };
}

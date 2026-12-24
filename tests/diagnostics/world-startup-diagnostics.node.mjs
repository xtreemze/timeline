import assert from "node:assert/strict";
import test from "node:test";
import {
  installPipelineQueryProbe,
  summarizePipelineQueries,
  validatedStartupUrl,
} from "../../scripts/lib/world-startup-diagnostics.mjs";

test("startup diagnostics cannot navigate to a private or non-local workspace", () => {
  assert.equal(
    validatedStartupUrl("https://xtreemze.github.io/timeline/lum/").pathname,
    "/timeline/lum/",
  );
  assert.equal(validatedStartupUrl("http://127.0.0.1:4173/lum/").hostname, "127.0.0.1");
  for (const url of [
    "https://xtreemze.github.io/timeline/../workspace/",
    "https://xtreemze.github.io/timeline/lum/?project=private",
    "https://example.com/lum/",
    "http://192.168.0.1/lum/",
    "http://localhost:4173/hosted/",
    "https://xtreemze.github.io/timeline/lum/#/private",
  ])
    assert.throws(() => validatedStartupUrl(url), /synthetic/i);
});

test("collector preserves GL results and records program epochs and pre-completion query order", () => {
  let now = 0;
  let completed = false;
  const program = {};
  const sentinel = {};
  const originalCalls = [];
  class WebGL {
    getExtension(name) {
      originalCalls.push(name);
      return sentinel;
    }
    linkProgram(value) {
      assert.equal(value, program);
      originalCalls.push("link");
    }
    getProgramParameter(value, pname) {
      assert.equal(value, program);
      originalCalls.push(pname);
      now += 10;
      return pname === 37297 ? completed : pname === 35971 ? 3 : true;
    }
    validateProgram(value) {
      assert.equal(value, program);
      originalCalls.push("validate");
    }
  }
  const realm = { WebGL2RenderingContext: WebGL, performance: { now: () => now } };
  installPipelineQueryProbe(realm);
  const gl = new WebGL();
  assert.equal(gl.getExtension("KHR_parallel_shader_compile"), sentinel);
  assert.equal(gl.linkProgram(program), undefined);
  assert.equal(gl.getProgramParameter(program, 37297), false);
  assert.equal(gl.getProgramParameter(program, 35971), 3);
  completed = true;
  assert.equal(gl.getProgramParameter(program, 37297), true);
  assert.equal(gl.getProgramParameter(program, 35714), true);
  assert.equal(gl.validateProgram(program), undefined);
  gl.linkProgram(program);
  assert.equal(gl.getProgramParameter(program, 35714), true);
  assert.deepEqual(originalCalls, [
    "KHR_parallel_shader_compile",
    "link",
    37297,
    35971,
    37297,
    35714,
    "validate",
    "link",
    35714,
  ]);
  const report = realm.__lumStartupGpuProbe;
  const observations = report.events.filter((row) => row.method === "getProgramParameter");
  assert.deepEqual(
    observations.map((row) => [row.epoch, row.pname, row.completionBefore]),
    [
      [1, "COMPLETION_STATUS_KHR", "unknown"],
      [1, "TRANSFORM_FEEDBACK_VARYINGS", "pending"],
      [1, "COMPLETION_STATUS_KHR", "pending"],
      [1, "LINK_STATUS", "complete"],
      [2, "LINK_STATUS", "unknown"],
    ],
  );
  const summary = summarizePipelineQueries(report.events);
  assert.equal(summary.knownPendingReflection.count, 1);
  assert.equal(summary.unknownCompletionReflection.count, 1);
  assert.equal(summary.knownPendingReflection.durationMs, 10);
});

test("collector does not swallow native GL exceptions or fabricate completion evidence", () => {
  const failure = new Error("GL error");
  class WebGL {
    getProgramParameter() {
      throw failure;
    }
  }
  const realm = { WebGL2RenderingContext: WebGL, performance: { now: () => 0 } };
  installPipelineQueryProbe(realm);
  assert.throws(
    () => new WebGL().getProgramParameter({}, 35714),
    (e) => e === failure,
  );
  assert.equal(realm.__lumStartupGpuProbe.events[0].threw, true);
  assert.equal(realm.__lumStartupGpuProbe.events[0].completionBefore, "unknown");
});

import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { auditTimelinePrecision } from "../src/domain/precision-audit.ts";

const item = (id, start, extra = {}) => ({
  id,
  title: id,
  evidenceIds: ["e1"],
  time: {
    type: "instant",
    start: { value: "2012-05-04", precision: "day", certainty: "exact", ...start },
    end: null,
  },
  ...extra,
});

test("a day-precise, exact, sourced point raises no flag", () => {
  const audit = auditTimelinePrecision({ items: [item("a", {})] });
  assert.deepEqual(audit.flags, []);
  assert.equal(audit.checked, 1);
});

test("dates coarser than a day are flagged", () => {
  const audit = auditTimelinePrecision({
    items: [
      item("m", { value: "2011-08", precision: "month" }),
      item("y", { value: "2012", precision: "year" }),
    ],
  });
  assert.deepEqual(
    audit.flags.map((flag) => [flag.itemId, flag.reasons]),
    [
      ["m", ["coarse-date"]],
      ["y", ["coarse-date"]],
    ],
  );
});

test("ranges, approximate certainty and missing sources are flagged separately", () => {
  const range = item(
    "r",
    {},
    {
      time: {
        type: "range",
        start: { value: "2010-01-01", precision: "day", certainty: "exact" },
        end: { value: "2010-02-01", precision: "day", certainty: "exact" },
      },
    },
  );
  const approx = item("p", { certainty: "approximate" });
  const unsourced = item("u", {}, { evidenceIds: [] });
  const audit = auditTimelinePrecision({ items: [range, approx, unsourced] });
  assert.deepEqual(
    audit.flags.map((flag) => [flag.itemId, flag.reasons]),
    [
      ["r", ["range"]],
      ["p", ["approximate"]],
      ["u", ["unsourced"]],
    ],
  );
});

test("one item can carry several reasons and the summary counts each reason", () => {
  const audit = auditTimelinePrecision({
    items: [
      item(
        "x",
        { value: "2013-10", precision: "month", certainty: "uncertain" },
        { evidenceIds: [] },
      ),
    ],
  });
  assert.deepEqual(audit.flags[0].reasons, ["coarse-date", "approximate", "unsourced"]);
  assert.deepEqual(audit.summary, { "coarse-date": 1, range: 0, approximate: 1, unsourced: 1 });
});

test("minutes and seconds count as precise", () => {
  const audit = auditTimelinePrecision({
    items: [item("t", { value: "2025-06-30T11:28+02:00", precision: "minute" })],
  });
  assert.deepEqual(audit.flags, []);
});

test("every reason has a plain-language label for the reader", async () => {
  const { PRECISION_REASON_LABELS, describePrecisionReasons } = await import(
    "../src/domain/precision-audit.ts"
  );
  assert.deepEqual(Object.keys(PRECISION_REASON_LABELS).sort(), [
    "approximate",
    "coarse-date",
    "range",
    "unsourced",
  ]);
  assert.equal(describePrecisionReasons([]), "");
  assert.equal(
    describePrecisionReasons(["coarse-date", "unsourced"]),
    "Date coarser than a day; No source attached",
  );
});

test("the focused occurrence shows a precision flag with a single outline icon", async () => {
  const { readFile } = await import("node:fs/promises");
  const view = await readFile(new URL("../site/timeline-view.ts", import.meta.url), "utf8");
  const app = await readFile(new URL("../site/app.ts", import.meta.url), "utf8");
  assert.match(
    app,
    /precisionReasons:\s*\[\s*\.\.\.\(auditTimelinePrecision\(\{ items: \[item\] \}\)\.flags\[0\]\?\.reasons \?\? \[\]\),?\s*\]/,
  );
  assert.match(view, /describePrecisionReasons\(item\.precisionReasons \?\? \[\]\)/);
  assert.match(view, /timeline-focus-precision-flag/);
  assert.match(view, /createIcon\("search"/);
});

import assert from "node:assert/strict";
import test from "node:test";
import { auditTimelinePrecision } from "../src/domain/precision-audit.ts";

const item = (id, start, extra = {}) => ({
  id,
  title: id,
  evidenceIds: ["e1"],
  time: { type: "instant", start: { value: "2010-05-04", precision: "day", certainty: "exact", ...start }, end: null },
  ...extra,
});

test("a day-precise, exact, sourced point raises no flag", () => {
  const audit = auditTimelinePrecision({ items: [item("a", {})] });
  assert.deepEqual(audit.flags, []);
  assert.equal(audit.checked, 1);
});

test("dates coarser than a day are flagged", () => {
  const audit = auditTimelinePrecision({
    items: [item("m", { value: "2011-08", precision: "month" }), item("y", { value: "2012", precision: "year" })],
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
  const range = item("r", {}, { time: { type: "range", start: { value: "2010-01-01", precision: "day", certainty: "exact" }, end: { value: "2010-02-01", precision: "day", certainty: "exact" } } });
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
    items: [item("x", { value: "2013-10", precision: "month", certainty: "uncertain" }, { evidenceIds: [] })],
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

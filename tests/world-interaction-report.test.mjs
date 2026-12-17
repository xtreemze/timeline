import assert from "node:assert/strict";
import { test } from "vitest";
import {
  verifyWorldInteractionReport,
  WORLD_INTERACTION_DESKTOP_TESTS,
  WORLD_INTERACTION_MOBILE_TESTS,
  WORLD_INTERACTION_PROJECTS,
} from "../scripts/check-world-interaction-report.mjs";

const mobile = new Set(["Mobile Chrome", "Mobile Chrome Landscape"]);
const complementary = [
  ...WORLD_INTERACTION_DESKTOP_TESTS.map((title) => ({ title, mobileOnly: false })),
  ...WORLD_INTERACTION_MOBILE_TESTS.map((title) => ({ title, mobileOnly: true })),
];

function report() {
  return {
    suites: [
      {
        title: "world-interaction-coverage.spec.ts",
        specs: [...complementary, { title: "universal picking" }].map(({ title, mobileOnly }) => ({
          title,
          tests: WORLD_INTERACTION_PROJECTS.map((projectName) => ({
            projectName,
            results: [
              {
                status:
                  mobileOnly === undefined || mobile.has(projectName) === mobileOnly
                    ? "passed"
                    : "skipped",
              },
            ],
          })),
        })),
      },
    ],
  };
}

test("all complementary input paths must pass in every applicable project", () => {
  const current = report();
  assert.deepEqual(verifyWorldInteractionReport(current), []);
  const desktop = current.suites[0].specs[0];
  desktop.tests.find((entry) => entry.projectName === "Desktop Chrome").results[0].status =
    "skipped";
  assert.match(
    verifyWorldInteractionReport(current).join("\n"),
    /unexpected skipped.*Desktop Chrome/,
  );
});

test("a universal test cannot silently skip any browser profile", () => {
  const current = report();
  current.suites[0].specs
    .at(-1)
    .tests.find((entry) => entry.projectName === "Mobile Chrome Landscape").results[0].status =
    "skipped";
  assert.match(
    verifyWorldInteractionReport(current).join("\n"),
    /unexpected skipped.*Mobile Chrome Landscape/,
  );
});

test("a retried pass, missing profile or missing required test fails certification", () => {
  const current = report();
  current.suites[0].specs[0].tests[0].results.unshift({ status: "failed" });
  current.suites[0].specs[1].tests.pop();
  current.suites[0].specs.splice(2, 1);
  const issues = verifyWorldInteractionReport(current).join("\n");
  assert.match(issues, /expected one attempt/);
  assert.match(issues, /missing profile/);
  assert.match(issues, /missing required test/);
});

test("a valid complementary skip cannot hide a failed test on any profile", () => {
  const current = report();
  current.suites[0].specs[0].tests.find(
    (entry) => entry.projectName === "Mobile Chrome",
  ).results[0].status = "failed";
  assert.match(
    verifyWorldInteractionReport(current).join("\n"),
    /unexpected failed.*Mobile Chrome/,
  );
});

test("a report-level error cannot be hidden by passing test entries", () => {
  const current = report();
  current.errors = [{ message: "Browser process exited after tests" }];
  assert.match(
    verifyWorldInteractionReport(current).join("\n"),
    /Browser process exited after tests/,
  );
});

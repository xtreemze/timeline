import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Only the complementary input tests below may skip the opposite device
// profile. A missing WebGL renderer, unexpected skip, retry or failure must
// still fail certification for every applicable profile.
export const WORLD_INTERACTION_DESKTOP_TESTS = Object.freeze([
  "globe drag is weighted during direct manipulation and carries release inertia",
  "a fast wheel zoom-out across the local/globe threshold keeps the World usable",
  "local map drag carries the same release inertia as the globe",
  "globe release inertia does not accelerate beyond the held drag velocity",
  "globe release does not fling after the pointer has already come to rest",
  "mouse-wheel zoom changes the camera on the desktop controller path",
  "wheel zoom crosses the globe/local handoff and continues without slider or button input",
  "local precision wheel zoom passes the legacy ceiling and preserves its pointer anchor",
  "rapid mousewheel zoom-in and zoom-out does not cause visual glitching",
]);
export const WORLD_INTERACTION_MOBILE_TESTS = Object.freeze([
  "two-finger pinch changes the camera on mobile Chromium",
  "local precision pinch continues beyond the legacy zoom-20 ceiling",
  "pinch across the globe/local threshold leaves touch panning responsive",
  "a quick one-finger touch drag from an entity pans the globe, not the node",
  "long-press then drag moves an elevated node on mobile touch without panning",
  "trusted one-finger globe pan retains bearing and settles after release",
]);
const MOBILE_PROJECTS = ["Mobile Chrome", "Mobile Chrome Landscape"];
const DESKTOP_PROJECTS = ["Desktop Chrome", "Tablet Touch", "Reduced Motion"];
export const WORLD_INTERACTION_PROJECTS = Object.freeze([...DESKTOP_PROJECTS, ...MOBILE_PROJECTS]);

const desktopTests = new Set(WORLD_INTERACTION_DESKTOP_TESTS);
const mobileTests = new Set(WORLD_INTERACTION_MOBILE_TESTS);

function complementarySkip(title, project) {
  return (
    (desktopTests.has(title) && MOBILE_PROJECTS.includes(project)) ||
    (mobileTests.has(title) && DESKTOP_PROJECTS.includes(project))
  );
}

export function verifyWorldInteractionReport(report) {
  const issues = (report.errors ?? []).map(
    (error) => `report error: ${error.message ?? String(error)}`,
  );
  const tests = new Map();
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      const profiles = tests.get(spec.title) ?? new Map();
      tests.set(spec.title, profiles);
      for (const entry of spec.tests ?? []) {
        const project = entry.projectName;
        if (!WORLD_INTERACTION_PROJECTS.includes(project)) {
          issues.push(`${spec.title} > unexpected profile ${project}`);
          continue;
        }
        if (profiles.has(project)) {
          issues.push(`${spec.title} > duplicate profile ${project}`);
        }
        const attempts = entry.results ?? [];
        profiles.set(project, attempts);
      }
    }
    for (const child of suite.suites ?? []) walk(child);
  };
  for (const suite of report.suites ?? []) walk(suite);
  if (!tests.size) issues.push("WorldSurface interaction certification executed no tests.");
  for (const required of [...desktopTests, ...mobileTests]) {
    if (!tests.has(required)) issues.push(`missing required test: ${required}`);
  }
  for (const [title, profiles] of tests) {
    for (const project of WORLD_INTERACTION_PROJECTS) {
      const attempts = profiles.get(project);
      if (!attempts) {
        issues.push(`${title} > missing profile ${project}`);
        continue;
      }
      if (attempts.length !== 1) {
        issues.push(`${title} > ${project}: expected one attempt; received ${attempts.length}`);
        continue;
      }
      const [result] = attempts;
      if (
        result.status !== "passed" &&
        !(result.status === "skipped" && complementarySkip(title, project))
      ) {
        issues.push(`unexpected ${result.status}: ${title} > ${project}`);
        for (const error of result.errors ?? []) issues.push(error.message ?? String(error));
      }
    }
  }
  return issues;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const issues = verifyWorldInteractionReport(report);
  if (issues.length) {
    console.error("WorldSurface interaction certification failures:");
    for (const issue of issues) console.error(`- ${issue}`);
    process.exitCode = 1;
  } else {
    console.log("WorldSurface interaction certification: all applicable profiles passed.");
  }
}

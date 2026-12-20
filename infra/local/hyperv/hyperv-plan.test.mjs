import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PlanError, redactPlan, validatePlan } from "./hyperv-plan.mjs";

const example = JSON.parse(readFileSync(new URL("./plan.example.json", import.meta.url), "utf8"));
const valid = { ...example, isoSha256: "abcdef01".repeat(8) };

test("dry run validates explicit plan and redacts private names, paths, checksum", () => {
  const result = validatePlan(valid);
  assert.equal(result.vmName, valid.vmName);
  const report = JSON.stringify(redactPlan(valid));
  assert.equal(report.includes(valid.vmName), false);
  assert.equal(report.includes(valid.switchName), false);
  assert.equal(report.includes(valid.isoSha256), false);
  assert.equal(report.includes("HyperV"), false);
  assert.equal(report.includes("signed-linux-example.iso"), false);
  assert.ok(report.includes("host checks have not run"));
});

test("example cannot pass as supplied because the ISO checksum is a sentinel", () => {
  assert.throws(() => validatePlan(example), PlanError);
});

test("reject unknown fields, wrong format and implicit network choices", () => {
  for (const patch of [
    { secret: "not-an-accepted-field" },
    { formatVersion: 2 },
    { vmName: "vm; Start-VM" },
    { vmName: "vm\n" },
    { switchName: "vm\n" },
    { isoSha256: valid.isoSha256 + "\n" },
    { vmName: "CON" },
    { switchName: "*" },
    { switchName: "" },
    { switchType: "Private" },
    { switchType: "Auto" },
  ])
    assert.throws(() => validatePlan({ ...valid, ...patch }), PlanError);
});

test("reject paths that alias, escape, are remote, are ambiguous or target installation disk", () => {
  for (const patch of [
    { vmRoot: "\\\\host\\share" },
    { vmRoot: "D:" },
    { vmRoot: "D:\\" },
    { vmRoot: "D:\\Virtual Machines\\..\\Windows" },
    { vmRoot: "D:\\CON\\VM" },
    { vmRoot: "D:\\VMs\\bad. " },
    { vmRoot: "D:\\VMs:stream" },
    { vmRoot: "relative\\VMs" },
    { isoPath: "D:\\HyperV\\LUM\\lum-test-example\\installer.iso" },
    { isoPath: "D:\\Installers\\installer.vhdx" },
    { vmRoot: "D:\\" + "x".repeat(230) },
  ])
    assert.throws(() => validatePlan({ ...valid, ...patch }), PlanError);
});

test("reject capacity and memory-order errors; no automatic overcommit", () => {
  for (const patch of [
    { vcpus: 0 },
    { vcpus: 4.5 },
    { vcpus: "4" },
    { memoryMinGiB: 10, memoryStartGiB: 8 },
    { memoryStartGiB: 20, memoryMaxGiB: 16 },
    { diskGiB: 10 },
    { hostReserveMemoryGiB: 0 },
    { hostReserveDiskGiB: 1 },
  ])
    assert.throws(() => validatePlan({ ...valid, ...patch }), PlanError);
});

test("PowerShell source keeps planned mutations after the explicit approval gate (static)", () => {
  const script = readFileSync(new URL("./sel-hyperv.ps1", import.meta.url), "utf8");
  const guard = script.indexOf("$PSCmdlet.ShouldProcess(");
  assert.ok(guard > 0);
  assert.ok(script.indexOf("Provision requires explicit -Execute") < guard);
  const mutation =
    /^\s*(?:\$[A-Za-z]+\s*=\s*)?(New-Item|New-VHD|New-VM|Set-VMProcessor|Set-VMMemory|Set-VM|Add-VMDvdDrive|Set-VMDvdDrive|Set-VMFirmware)\b/gm;
  const matches = [...script.matchAll(mutation)];
  assert.equal(matches.length, 9);
  assert.ok(matches.every((m) => m.index > guard));
  assert.doesNotMatch(
    script,
    /^\s*(?:\$[A-Za-z]+\s*=\s*)?(Start-VM|Remove-VM|New-VMSwitch|Set-VMSwitch|New-NetFirewallRule|Invoke-Command)\b/m,
  );
});

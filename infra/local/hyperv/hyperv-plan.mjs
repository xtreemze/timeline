/** Pure, portable validation of an owner-authored local Hyper-V plan; never probes a host. */
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const keys = [
  "formatVersion",
  "vmName",
  "switchName",
  "switchType",
  "vmRoot",
  "isoPath",
  "isoSha256",
  "vcpus",
  "memoryMinGiB",
  "memoryStartGiB",
  "memoryMaxGiB",
  "diskGiB",
  "hostReserveMemoryGiB",
  "hostReserveDiskGiB",
];

export class PlanError extends Error {
  constructor(field, reason) {
    super(`Invalid Hyper-V plan: ${field}: ${reason}`);
  }
}

function requireField(condition, field, reason) {
  if (!condition) throw new PlanError(field, reason);
}

function integer(input, field, min, max) {
  requireField(
    Number.isSafeInteger(input[field]) && input[field] >= min && input[field] <= max,
    field,
    `must be an integer in [${min}, ${max}]`,
  );
}

function windowsPath(value, field) {
  requireField(
    typeof value === "string" &&
      !/[\r\n]/.test(value) &&
      /^[A-Za-z]:\\[A-Za-z0-9 _().-]+(?:\\[A-Za-z0-9 _().-]+)*$/.test(value) &&
      value.length <= 240,
    field,
    "must be an absolute local-drive Windows path, not UNC, drive root or relative",
  );
  for (const segment of value.slice(3).split("\\")) {
    requireField(
      !segment.endsWith(".") &&
        !segment.endsWith(" ") &&
        !/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(segment),
      field,
      "contains a reserved or ambiguous path segment",
    );
  }
  return value;
}

export function validatePlan(input) {
  requireField(
    input && typeof input === "object" && !Array.isArray(input),
    "document",
    "object required",
  );
  requireField(
    Object.keys(input).length === keys.length && keys.every((key) => Object.hasOwn(input, key)),
    "document",
    "missing or extra properties; no credentials or arbitrary commands permitted",
  );
  requireField(input.formatVersion === 1, "formatVersion", "only version 1 is supported");
  requireField(
    typeof input.vmName === "string" &&
      !/[\r\n]/.test(input.vmName) &&
      /^[A-Za-z0-9][A-Za-z0-9_-]{0,62}$/.test(input.vmName) &&
      !/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(input.vmName),
    "vmName",
    "must be an explicit, wildcard-free safe VM name",
  );
  requireField(
    typeof input.switchName === "string" &&
      !/[\r\n]/.test(input.switchName) &&
      /^[A-Za-z0-9][A-Za-z0-9 _().-]{0,79}$/.test(input.switchName) &&
      !input.switchName.endsWith(" "),
    "switchName",
    "must name one pre-existing switch exactly",
  );
  requireField(
    ["External", "Internal"].includes(input.switchType),
    "switchType",
    "must be External or Internal (existing approved routed switch)",
  );
  windowsPath(input.vmRoot, "vmRoot");
  windowsPath(input.isoPath, "isoPath");
  requireField(/\.iso$/i.test(input.isoPath), "isoPath", "must select a Linux installation ISO");
  requireField(
    typeof input.isoSha256 === "string" &&
      input.isoSha256.length === 64 &&
      /^[a-fA-F0-9]{64}$/.test(input.isoSha256) &&
      !/^0{64}$/.test(input.isoSha256),
    "isoSha256",
    "must be an actual independently verified 64-digit SHA-256",
  );
  integer(input, "vcpus", 2, 32);
  integer(input, "memoryMinGiB", 4, 128);
  integer(input, "memoryStartGiB", 4, 128);
  integer(input, "memoryMaxGiB", 4, 128);
  integer(input, "diskGiB", 64, 2048);
  integer(input, "hostReserveMemoryGiB", 4, 256);
  integer(input, "hostReserveDiskGiB", 8, 1024);
  requireField(
    input.memoryMinGiB <= input.memoryStartGiB && input.memoryStartGiB <= input.memoryMaxGiB,
    "memory",
    "require minimum <= startup <= maximum",
  );
  const vmDir = input.vmRoot + "\\" + input.vmName;
  const diskPath = vmDir + "\\" + input.vmName + ".vhdx";
  requireField(diskPath.length <= 240, "vmRoot", "new VM/VHDX path would be too long");
  const iso = input.isoPath.toLowerCase();
  requireField(
    iso !== vmDir.toLowerCase() && !iso.startsWith(vmDir.toLowerCase() + "\\"),
    "isoPath",
    "installer must not be stored in the not-yet-created VM directory",
  );
  return Object.freeze({ ...input, isoSha256: input.isoSha256.toLowerCase() });
}

export function redactPlan(input) {
  const plan = validatePlan(input);
  return {
    result: "plan-only; host checks have not run",
    generation: 2,
    switchType: plan.switchType,
    vcpus: plan.vcpus,
    dynamicMemoryGiB: [plan.memoryMinGiB, plan.memoryStartGiB, plan.memoryMaxGiB],
    maxVirtualDiskGiB: plan.diskGiB,
    hostReserveGiB: { memory: plan.hostReserveMemoryGiB, disk: plan.hostReserveDiskGiB },
    operations: [
      "create a new VM directory and dynamic VHDX",
      "register a new stopped VM",
      "configure CPU, memory, UEFI signed-Linux Secure Boot and selected ISO",
    ],
    excluded: [
      "start a VM",
      "modify switches, DHCP, firewall or existing VMs",
      "access credentials",
      "install a guest or deploy Lūm",
      "import case data",
      "contact a remote host",
    ],
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3)
      throw new PlanError("CLI", "usage: node hyperv-plan.mjs OWNER_PLAN.json");
    const plan = JSON.parse(await readFile(process.argv[2], "utf8"));
    console.log(JSON.stringify(redactPlan(plan), null, 2));
  } catch (error) {
    console.error(
      error instanceof PlanError ? error.message : "Could not read or parse local Hyper-V plan.",
    );
    process.exitCode = 1;
  }
}

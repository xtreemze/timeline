import {
  LUM_BUNDLE_MANIFEST_FILE_EXTENSION,
  unbundleProject,
} from "../src/application/project-bundle.ts";
import { assembleProjectModules } from "../src/application/project-module.ts";

const MODULE_FORMAT = '"lum-project-module"';

/**
 * Turns a file selection into the one file the importer understands: several
 * module files (or a lone module) are assembled into a whole project, anything
 * else passes through unchanged.
 */
export async function combineSelectedProjectFiles(files: readonly File[]): Promise<File> {
  const [first] = files;
  if (!first) throw new Error("No file selected.");
  const manifestFile = files.find((file) => file.name.endsWith(LUM_BUNDLE_MANIFEST_FILE_EXTENSION));
  if (manifestFile) return openBundle(manifestFile, files);
  const prefixes = await Promise.all(files.map((file) => file.slice(0, 2400).text()));
  const modules = files.filter((_, index) =>
    prefixes[index]?.slice(0, 600).includes(MODULE_FORMAT),
  );
  if (modules.length === 0) {
    if (files.length > 1) throw new Error("Select one project file, or a set of module files.");
    return first;
  }
  if (modules.length !== files.length) {
    throw new Error("Select either one project file or module files, not both.");
  }
  const texts = await Promise.all(modules.map((file) => file.text()));
  const assembled = assembleProjectModules(texts, { savedAt: new Date().toISOString() });
  return new File([assembled.serialized], `${assembled.snapshot.projectKey}.lum.json`, {
    type: "application/json",
  });
}

/** A bundle arrives as a flat selection, so parts are matched to the manifest by file name. */
async function openBundle(manifestFile: File, files: readonly File[]): Promise<File> {
  const manifest = JSON.parse(await manifestFile.text()) as {
    title?: string;
    parts?: { path: string }[];
  };
  const byName = new Map(files.map((file) => [file.name, file] as const));
  const bytes = new Map<string, Uint8Array>([
    [manifestFile.name, new Uint8Array(await manifestFile.arrayBuffer())],
  ]);
  for (const part of manifest.parts ?? []) {
    const file = byName.get(part.path.split("/").pop() ?? "");
    if (file) bytes.set(part.path, new Uint8Array(await file.arrayBuffer()));
  }
  const serialized = await unbundleProject(bytes, manifestFile.name);
  const name = manifestFile.name.slice(0, -LUM_BUNDLE_MANIFEST_FILE_EXTENSION.length);
  return new File([serialized], `${name}.lum.json`, { type: "application/json" });
}

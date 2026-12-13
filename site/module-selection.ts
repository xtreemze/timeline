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
  const texts = await Promise.all(files.map((file) => file.text()));
  const modules = texts.filter((text) => text.slice(0, 600).includes(MODULE_FORMAT));
  if (modules.length === 0) {
    if (files.length > 1) throw new Error("Select one project file, or a set of module files.");
    return first;
  }
  if (modules.length !== files.length) {
    throw new Error("Select either one project file or module files, not both.");
  }
  const assembled = assembleProjectModules(modules, { savedAt: new Date().toISOString() });
  return new File([assembled.serialized], `${assembled.snapshot.projectKey}.lum.json`, {
    type: "application/json",
  });
}

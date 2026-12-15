/**
 * Deterministic fragmenting of stored source text. The host splits the text it holds
 * itself; a model draft may only point at these fragments, never supply them.
 */
export interface SourceFragment {
  readonly id: string;
  readonly sourceId: string;
  readonly locator: string;
  readonly text: string;
}

export function splitIntoFragments(sourceId: string, body: string): SourceFragment[] {
  return body
    .split(/\r?\n[ \t]*\r?\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0)
    .map((text, index) => ({
      id: `${sourceId}#p${index + 1}`,
      sourceId,
      locator: `source:${sourceId}#p${index + 1}`,
      text,
    }));
}

interface SearchEntity {
  readonly id: string;
  readonly name: string;
  readonly type?: string;
  readonly alternateNames?: readonly string[];
}

interface SearchRelationship {
  readonly id: string;
  readonly subjectId: string;
  readonly objectId: string;
  readonly predicate: string;
  readonly role?: string;
}

export interface ViewerGraphHit {
  readonly kind: "entity" | "relationship";
  readonly id: string;
  readonly label: string;
  readonly caption?: string;
}

interface SearchEntry extends ViewerGraphHit {
  readonly primary: string;
  readonly phrases: readonly string[];
  readonly words: readonly string[];
}

const RESULT_LIMIT = 8;

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** One insertion, deletion, substitution or adjacent transposition. */
function withinOneTypo(needle: string, word: string): boolean {
  if (Math.abs(needle.length - word.length) > 1) return false;
  let index = 0;
  while (index < needle.length && needle[index] === word[index]) index += 1;
  if (needle.length === word.length) {
    return (
      needle.slice(index + 1) === word.slice(index + 1) ||
      (needle[index] === word[index + 1] &&
        needle[index + 1] === word[index] &&
        needle.slice(index + 2) === word.slice(index + 2))
    );
  }
  return needle.length > word.length
    ? needle.slice(index + 1) === word.slice(index)
    : needle.slice(index) === word.slice(index + 1);
}

function wordScore(query: string, word: string): number {
  if (word === query) return 0;
  if (word.startsWith(query)) return 1;
  if (query.length >= 3 && word.includes(query)) return 2;
  if (query.length >= 4 && withinOneTypo(query, word)) return 3;
  return Number.POSITIVE_INFINITY;
}

function score(entry: SearchEntry, phrase: string, tokens: readonly string[]): number {
  if (entry.primary === phrase) return 0;
  if (entry.phrases.includes(phrase)) return 1;
  if (entry.phrases.some((candidate) => candidate.startsWith(phrase))) return 2;
  let total = 3;
  for (const token of tokens) {
    let best = Number.POSITIVE_INFINITY;
    for (const word of entry.words) {
      best = Math.min(best, wordScore(token, word));
      if (best === 0) break;
    }
    if (!Number.isFinite(best)) return best;
    total += best;
  }
  return total;
}

/** Index only the loaded graph, never evidence, other projects, or hosted services. */
export function createViewerGraphSearch(project: {
  readonly entities: readonly SearchEntity[];
  readonly relationships: readonly SearchRelationship[];
}): (query: string) => readonly ViewerGraphHit[] {
  const entities = new Map(project.entities.map((entity) => [entity.id, entity]));
  const entries: SearchEntry[] = [];
  function index(hit: ViewerGraphHit, aliases: readonly string[] = []): void {
    const primary = fold(hit.label);
    const phrases = [primary, ...aliases.map(fold)].filter(Boolean);
    entries.push({ ...hit, primary, phrases, words: [...new Set(phrases.join(" ").split(" "))] });
  }
  for (const entity of project.entities) {
    index(
      { kind: "entity", id: entity.id, label: entity.name, caption: entity.type },
      entity.alternateNames,
    );
  }
  for (const edge of project.relationships) {
    const subject = entities.get(edge.subjectId);
    const object = entities.get(edge.objectId);
    if (!subject || !object) continue;
    index(
      {
        kind: "relationship",
        id: edge.id,
        label: `${subject.name} ${edge.predicate} ${object.name}`,
        caption: edge.role,
      },
      [...(subject.alternateNames ?? []), ...(object.alternateNames ?? []), edge.role ?? ""],
    );
  }

  return (query) => {
    const phrase = fold(query.slice(0, 100));
    if (phrase.length < 2) return [];
    const tokens = [...new Set(phrase.split(" "))];
    const top: Array<{ entry: SearchEntry; score: number }> = [];
    for (const entry of entries) {
      const match = score(entry, phrase, tokens);
      if (!Number.isFinite(match)) continue;
      const position = top.findIndex(
        (candidate) =>
          match < candidate.score ||
          (match === candidate.score &&
            (entry.label.localeCompare(candidate.entry.label) ||
              entry.kind.localeCompare(candidate.entry.kind) ||
              entry.id.localeCompare(candidate.entry.id)) < 0),
      );
      if (position >= 0) top.splice(position, 0, { entry, score: match });
      else if (top.length < RESULT_LIMIT) top.push({ entry, score: match });
      if (top.length > RESULT_LIMIT) top.pop();
    }
    return top.map(({ entry: { kind, id, label, caption } }) => ({ kind, id, label, caption }));
  };
}

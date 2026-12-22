import { assertRankedCapacity, DEFAULT_RANKED_RECORDS } from "./ranked-artifacts.mjs";
import {
  corpusSize,
  createRankedRetrieval,
  createSurrealLexicalIndex,
} from "./ranked-retrieval.mjs";
import {
  createOllamaEmbedder,
  createSemanticService,
  createSurrealSemanticSource,
  createSurrealSemanticStore,
} from "./semantic.mjs";
import { HttpError } from "./service.mjs";

export function configureRankedComponents(env, rpc, repository) {
  if (env.LUM_RANKED_PROJECTS === undefined) return undefined;
  const enabledProjects = env.LUM_RANKED_PROJECTS.split(",");
  const maxRecords = Number(env.LUM_RANKED_MAX_RECORDS ?? DEFAULT_RANKED_RECORDS);
  if (
    enabledProjects.some((key) => !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(key)) ||
    new Set(enabledProjects).size !== enabledProjects.length ||
    ![undefined, "0", "1"].includes(env.LUM_VECTOR_MEMORY) ||
    ![undefined, "0", "1"].includes(env.LUM_SEMANTIC_ENABLED) ||
    !Number.isInteger(maxRecords) ||
    maxRecords < 1 ||
    maxRecords > 10000
  ) {
    throw new Error("Invalid ranked retrieval configuration");
  }
  const model =
    env.LUM_SEMANTIC_ENABLED === "1"
      ? createOllamaEmbedder({
          endpoint: env.LUM_OLLAMA_ENDPOINT,
          model: env.LUM_OLLAMA_MODEL,
          modelDigest: env.LUM_OLLAMA_MODEL_DIGEST,
          dimensions: Number(env.LUM_OLLAMA_DIMENSIONS),
        })
      : undefined;
  return rankedComponents({
    memory: env.LUM_VECTOR_MEMORY === "1",
    rpc,
    repository,
    enabledProjects,
    maxRecords,
    model,
  });
}

function rankedComponents({
  memory = false,
  rpc,
  repository,
  enabledProjects,
  model,
  maxRecords,
  source = createSurrealSemanticSource(rpc, repository),
}) {
  const lexical = createSurrealLexicalIndex({ rpc, source, maxRecords });
  const semantic =
    model &&
    createSemanticService({
      source,
      store: createSurrealSemanticStore(rpc, { memory }),
      enabledProjects,
      model,
      maxRecords,
    });
  return { rpc, source, lexical, semantic, enabledProjects, maxRecords, model };
}

export function createRankedPublisher({
  rpc,
  repository,
  enabledProjects,
  model,
  maxRecords = DEFAULT_RANKED_RECORDS,
}) {
  const enabled = new Set(enabledProjects);
  let building = false;
  return async (snapshot, previousRevision, projection) => {
    const { projectKey, revision, digest } = snapshot;
    if (!enabled.has(projectKey)) return [];
    if (building) throw new HttpError(409, "ranked_index_busy");
    const count = corpusSize(projection.counts);
    assertRankedCapacity(count, maxRecords, model?.dimensions);
    const candidate = { projectKey, revision, digest, counts: projection.counts };
    const source = {
      async loadHead(key) {
        const head = await repository.loadHead(key);
        if ((head?.revision ?? 0) !== previousRevision)
          throw new HttpError(409, "revision_conflict");
        return candidate;
      },
      readRows(_scope, offset, limit) {
        return projection.rows.slice(offset, offset + limit).map(({ data }) => data);
      },
    };
    const { lexical, semantic } = rankedComponents({
      rpc,
      repository,
      enabledProjects,
      model,
      maxRecords,
      source,
    });
    const request = { projectKey, expectedRevision: revision, digest };
    building = true;
    try {
      const flags = { previousRevision };
      const vector = semantic && (await semantic.build(request, flags));
      const fulltext = await lexical.build(request, flags);
      return [fulltext.artifact, ...(vector ? [vector.artifact] : [])];
    } finally {
      building = false;
    }
  };
}

export function configureRankedRetrieval(env, rpc, repository) {
  const components = configureRankedComponents(env, rpc, repository);
  return components && createRankedRetrieval(components);
}

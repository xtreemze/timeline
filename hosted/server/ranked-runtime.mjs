import { createRankedRetrieval, createSurrealLexicalIndex } from "./ranked-retrieval.mjs";
import {
  createOllamaEmbedder,
  createSemanticService,
  createSurrealSemanticSource,
  createSurrealSemanticStore,
} from "./semantic.mjs";

export function configureRankedComponents(env, rpc, repository) {
  if (env.LUM_RANKED_PROJECTS === undefined) return undefined;
  const enabledProjects = env.LUM_RANKED_PROJECTS.split(",");
  if (
    enabledProjects.some((key) => !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(key)) ||
    new Set(enabledProjects).size !== enabledProjects.length ||
    ![undefined, "0", "1"].includes(env.LUM_SEMANTIC_ENABLED)
  ) {
    throw new Error("Invalid ranked retrieval configuration");
  }
  const source = createSurrealSemanticSource(rpc, repository);
  const lexical = createSurrealLexicalIndex({ rpc, source });
  const semantic =
    env.LUM_SEMANTIC_ENABLED === "1"
      ? createSemanticService({
          source,
          store: createSurrealSemanticStore(rpc),
          enabledProjects,
          model: createOllamaEmbedder({
            endpoint: env.LUM_OLLAMA_ENDPOINT,
            model: env.LUM_OLLAMA_MODEL,
            modelDigest: env.LUM_OLLAMA_MODEL_DIGEST,
            dimensions: Number(env.LUM_OLLAMA_DIMENSIONS),
          }),
        })
      : undefined;
  return { rpc, source, lexical, semantic, enabledProjects };
}

export function configureRankedRetrieval(env, rpc, repository) {
  const components = configureRankedComponents(env, rpc, repository);
  return components && createRankedRetrieval(components);
}

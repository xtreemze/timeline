import { documentDigest, HttpError } from "./service.mjs";

export const DEFAULT_RANKED_RECORDS = 4000;

export function assertRankedCapacity(count, maxRecords, dimensions = 1) {
  if (count > maxRecords || count * dimensions > 16_000_000)
    throw new HttpError(413, "ranked_corpus_too_large");
}

export const RANKED_HEAD_GUARD = `
LET $head = SELECT project_key,revision,digest FROM ONLY type::record("lum_project_head", $headKey);
IF !$candidate {
  IF $head.project_key != $key OR $head.revision != $revision OR $head.digest != $digest {
    THROW "LUM_REVISION_CONFLICT";
  };
} ELSE IF ($head.revision ?? 0) != $previousRevision {
  THROW "LUM_REVISION_CONFLICT";
};
`;

export function artifactParams(kind, artifact, scope) {
  return {
    artifact,
    artifactData: {
      artifact_id: artifact,
      kind,
      scope_id: scope.scopeId,
      project_key: JSON.stringify(scope.projectKey),
      revision: scope.revision,
      digest: scope.digest,
    },
  };
}

export const TRACK_ARTIFACT = `
UPSERT type::record("lum_ranked_artifact", $artifact) MERGE object::extend($artifactData, { started_at: time::now() }) RETURN NONE;
`;

export const FINISH_ARTIFACT = `
LET $tracked = UPDATE type::record("lum_ranked_artifact", $artifact)
  SET published_at = time::now() RETURN VALUE id;
IF array::len($tracked) != 1 { THROW "LUM_RANKED_ARTIFACT_MISSING"; };
`;

const LEXICAL_POLICY = "lum-bm25-v1";
const DIGEST = /^[a-f0-9]{64}$/;
export function lexicalScope(projectKey, revision, digest) {
  const scopeId = documentDigest([LEXICAL_POLICY, projectKey, revision, digest]);
  return { scopeId, table: "lum_lexical_" + scopeId };
}

export async function registerExistingArtifacts(rpc, project) {
  const projectKey = JSON.stringify(project);
  const [info] = await rpc.query("INFO FOR DB;");
  let registered = 0;
  async function register(kind, artifact, scope) {
    const [inserted] = await rpc.query(
      `
      INSERT IGNORE INTO lum_ranked_artifact
        (id, artifact_id, kind, project_key, revision, digest, scope_id, started_at, published_at)
        VALUES (type::record("lum_ranked_artifact", $artifact), $artifact, $data.kind,
                $data.project_key, $data.revision, $data.digest, $data.scope_id, time::now(), time::now())
        RETURN VALUE id;
    `,
      { artifact, data: artifactParams(kind, artifact, scope).artifactData },
    );
    registered += inserted.length;
  }
  if (info.tables.lum_lexical_manifest) {
    let after = 0;
    for (;;) {
      const [revisions] = await rpc.query(
        `
        SELECT revision,digest FROM lum_project_revision
        WHERE project_key = $projectKey AND revision > $after ORDER BY revision LIMIT 100;
      `,
        { projectKey, after },
      );
      if (!revisions.length) break;
      for (const { revision, digest } of revisions) {
        if (!Number.isSafeInteger(revision) || !DIGEST.test(digest))
          throw new Error("ranked_artifact_integrity");
        const { scopeId, table } = lexicalScope(project, revision, digest);
        if (!Object.hasOwn(info.tables, table)) continue;
        const [manifest] = await rpc.query(
          'SELECT record_count FROM type::record("lum_lexical_manifest", $scopeId);',
          { scopeId },
        );
        if (manifest.length)
          await register("lexical", table, { scopeId, projectKey: project, revision, digest });
      }
      after = revisions.at(-1).revision;
    }
  }
  if (info.tables.lum_semantic_manifest) {
    let after = "";
    for (;;) {
      const [manifests] = await rpc.query(
        `
        SELECT scope_id,generation_id,revision,document_digest FROM lum_semantic_manifest
        WHERE project_key = $projectKey AND scope_id > $after ORDER BY scope_id LIMIT 100;
      `,
        { projectKey, after },
      );
      if (!manifests.length) break;
      for (const {
        scope_id: scopeId,
        generation_id,
        revision,
        document_digest: digest,
      } of manifests) {
        if (
          !/^s_[a-f0-9]{64}$/.test(scopeId) ||
          (generation_id != null && !/^g_[a-f0-9]{64}$/.test(generation_id)) ||
          !Number.isSafeInteger(revision) ||
          !DIGEST.test(digest)
        )
          throw new Error("ranked_artifact_integrity");
        await register("semantic", generation_id ?? scopeId, {
          scopeId,
          projectKey: project,
          revision,
          digest,
        });
      }
      after = manifests.at(-1).scope_id;
    }
  }
  return registered;
}

const RETENTION_WINDOW = "24h";
const ARTIFACT_LIMIT = 100;

export async function collectRankedArtifacts(rpc, project, { apply = false } = {}) {
  const projectKey = JSON.stringify(project);
  const [, inventory] = await rpc.query(
    `
    LET $head = SELECT revision,digest FROM ONLY type::record("lum_project_head", $headKey);
    SELECT artifact_id,kind FROM lum_ranked_artifact
    WHERE project_key = $projectKey AND started_at <= time::now() - ${RETENTION_WINDOW}
    AND (published_at ?? started_at) <= time::now() - ${RETENTION_WINDOW}
    AND (superseded_at ?? started_at) <= time::now() - ${RETENTION_WINDOW}
    AND (revision != $head.revision OR digest != $head.digest OR (kind = "semantic" AND
         artifact_id != (SELECT VALUE generation_id ?? scope_id FROM ONLY
           type::record("lum_semantic_manifest", $parent.scope_id))))
    ORDER BY started_at,artifact_id LIMIT ${ARTIFACT_LIMIT};
  `,
    { projectKey, headKey: documentDigest(project) },
  );
  let eligible = 0;
  for (const { artifact_id: artifact, kind } of inventory) {
    const lexical = kind === "lexical" && /^lum_lexical_[a-f0-9]{64}$/.test(artifact);
    const semantic = kind === "semantic" && /^[gs]_[a-f0-9]{64}$/.test(artifact);
    if (!lexical && !semantic) throw new Error("ranked_artifact_integrity");
    const manifestTable = lexical ? "lum_lexical_manifest" : "lum_semantic_manifest";
    const remove = lexical
      ? `REMOVE TABLE IF EXISTS ${artifact}; DELETE $manifestId RETURN NONE;`
      : `DELETE lum_semantic_embedding WHERE scope_id = $artifact RETURN NONE;
         IF ($manifest.generation_id ?? $manifest.scope_id) = $artifact { DELETE $manifestId RETURN NONE; };`;
    const result = await rpc.query(
      `
BEGIN TRANSACTION ISOLATION LEVEL SNAPSHOT;
LET $cutoff = time::now() - ${RETENTION_WINDOW};
LET $item = SELECT * FROM ONLY type::record("lum_ranked_artifact", $artifact);
LET $head = SELECT revision,digest,saved_at FROM ONLY type::record("lum_project_head", $headKey);
LET $manifestId = type::record("${manifestTable}", $item.scope_id ?? "");
LET $manifest = SELECT * FROM ONLY $manifestId;
LET $headed = $head.revision = $item.revision AND $head.digest = $item.digest;
LET $successor = IF $item.revision < $head.revision AND $item.superseded_at = NONE {
  (SELECT VALUE saved_at FROM lum_project_revision
    WHERE project_key = $projectKey AND revision = $item.revision + 1 LIMIT 1)[0]
} ELSE { NONE };
LET $protected = ($headed AND ${lexical ? "true" : "($manifest.generation_id ?? $manifest.scope_id) = $artifact"})
  OR ($item.revision < $head.revision AND ($item.superseded_at ?? $successor ?? $head.saved_at) > $cutoff)
  OR ($item.superseded_at > $cutoff);
LET $eligible = $item.project_key = $projectKey AND $item.kind = $kind
  AND $item.started_at <= $cutoff AND ($item.published_at ?? $item.started_at) <= $cutoff
  AND !$protected;
IF $eligible AND $apply {
  ${remove}
  DELETE $item.id RETURN NONE;
};
RETURN $eligible;
COMMIT TRANSACTION;
`,
      { projectKey, artifact, kind, apply, headKey: documentDigest(project) },
    );
    if (result.at(-2) === true) eligible += 1;
  }
  const [stale] = await rpc.query(
    `
    SELECT VALUE id FROM lum_publication_batch
    WHERE project_key = $projectKey AND created_at <= time::now() - ${RETENTION_WINDOW}
    LIMIT 512;
  `,
    { projectKey },
  );
  if (!apply || !stale.length)
    return { eligible, removed: apply ? eligible : 0, abandonedBatches: stale.length };
  const [removed] = await rpc.query(
    `
    DELETE $stale
    WHERE project_key = $projectKey AND created_at <= time::now() - ${RETENTION_WINDOW}
    RETURN VALUE id;
  `,
    { projectKey, stale },
  );
  return { eligible, removed: eligible, abandonedBatches: removed.length };
}

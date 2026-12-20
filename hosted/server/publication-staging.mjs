import { createHash, randomUUID } from "node:crypto";

export const LOAD_PUBLICATION_PAYLOAD = `
LET $batches = SELECT VALUE text FROM lum_publication_batch
  WHERE attempt = $attempt ORDER BY ordinal;
IF array::len($batches) != $batchCount { THROW "LUM_PUBLICATION_INCOMPLETE"; };
LET $serialized = array::join($batches, "");
IF crypto::sha256($serialized) != $payloadDigest { THROW "LUM_PUBLICATION_INCOMPLETE"; };
LET $payload = encoding::json::decode($serialized);
`;

// Count UTF-16 code units conservatively and keep split surrogate pairs together.
function* publicationChunks(text) {
  const size = 128 * 1024;
  for (let start = 0; start < text.length; ) {
    let end = Math.min(start + size, text.length);
    const last = text.charCodeAt(end - 1);
    if (end < text.length && last >= 0xd800 && last <= 0xdbff) end += 1;
    yield text.slice(start, end);
    start = end;
  }
}

export async function withStagedPayload(rpc, projectKey, serialized, commit) {
  const attempt = randomUUID();
  let batchCount = 0;
  try {
    for (const text of publicationChunks(serialized)) {
      await rpc.query(
        `CREATE type::record("lum_publication_batch", [$attempt, $ordinal])
          CONTENT { attempt: $attempt, ordinal: $ordinal, text: $text,
                    project_key: $projectKey, created_at: time::now() }
          RETURN NONE;`,
        { attempt, ordinal: batchCount++, text, projectKey: JSON.stringify(projectKey) },
      );
    }
    await commit({
      attempt,
      batchCount,
      payloadDigest: createHash("sha256").update(serialized).digest("hex"),
    });
  } catch (error) {
    await rpc
      .query("DELETE lum_publication_batch WHERE attempt = $attempt RETURN NONE;", { attempt })
      .catch(() => undefined);
    throw error;
  }
}

// Server-only adapter for the official SurrealDB SDK. Keep app authorization,
// query templates, canonical serialization and CAS in the existing repository.
import {
  BoundQuery,
  DateTime,
  QueryError,
  RecordId,
  ServerError,
  Surreal,
  ThrownError,
} from "surrealdb";
import { HttpError } from "./service.mjs";
import {
  DatabaseError,
  MAX_RPC_REQUEST_BYTES,
  MAX_RPC_RESPONSE_BYTES,
  SAFE_NAME,
} from "./surreal.mjs";

const PATHS = new Set(["/health", "/version", "/rpc"]);
export function boundedSdkFetch(origin, fetchImpl, timeoutMs, limits = {}) {
  const request = limits.request ?? MAX_RPC_REQUEST_BYTES;
  const response = limits.response ?? MAX_RPC_RESPONSE_BYTES;
  return async (input, init = {}) => {
    const target = new URL(input);
    if (target.origin !== origin || !PATHS.has(target.pathname) || target.search || target.hash) {
      throw new DatabaseError();
    }
    const body = init.body;
    if (body != null) {
      const length = typeof body === "string" ? Buffer.byteLength(body) : body.byteLength;
      if (!Number.isSafeInteger(length)) throw new DatabaseError();
      if (length > request) throw new HttpError(413, "database_request_too_large");
    }
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    const reply = await fetchImpl(target, { ...init, redirect: "error", signal });
    if (reply.status === 413) {
      await reply.body?.cancel();
      throw new HttpError(413, "database_request_too_large");
    }
    if (!reply.body) return reply;
    let size = 0;
    const limited = reply.body.pipeThrough(
      new TransformStream({
        transform(chunk, controller) {
          size += chunk.byteLength;
          if (size > response) controller.error(new DatabaseError("database_response_too_large"));
          else controller.enqueue(chunk);
        },
      }),
      { signal },
    );
    return new Response(limited, {
      status: reply.status,
      statusText: reply.statusText,
      headers: reply.headers,
    });
  };
}

function wireValue(value) {
  if (value instanceof DateTime) return value.toJSON();
  if (Array.isArray(value)) return value.map(wireValue);
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, wireValue(entry)]));
  }
  return value;
}

export function createSurrealSdk({
  url,
  namespace,
  database,
  username,
  password,
  fetchImpl = fetch,
  timeoutMs = 120000,
}) {
  const endpoint = new URL(url);
  if (
    !["http:", "https:"].includes(endpoint.protocol) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.pathname !== "/" ||
    endpoint.search ||
    endpoint.hash ||
    !SAFE_NAME.test(namespace ?? "") ||
    !SAFE_NAME.test(database ?? "") ||
    !SAFE_NAME.test(username ?? "") ||
    username.toLowerCase() === "root" ||
    typeof password !== "string" ||
    !password
  ) {
    throw new Error("Invalid SDK database connection settings");
  }
  const client = new Surreal({
    streaming: false,
    fetchImpl: boundedSdkFetch(endpoint.origin, fetchImpl, timeoutMs),
  });
  let connecting;
  async function ready() {
    if (!connecting) {
      connecting = client
        .connect(endpoint.origin, {
          namespace,
          database,
          authentication: { namespace, database, username, password },
          reconnect: false,
          retry: false,
        })
        .catch((error) => {
          connecting = undefined;
          throw error;
        });
    }
    await connecting;
  }
  return {
    async query(sql, params = {}) {
      // Preserve the existing request-size gate before SDK CBOR encoding.
      if (
        Buffer.byteLength(JSON.stringify({ id: 1, method: "query", params: [sql, params] })) >
        MAX_RPC_REQUEST_BYTES
      ) {
        throw new HttpError(413, "database_request_too_large");
      }
      try {
        await ready();
        const results = await client.query(new BoundQuery(sql, params)).requestTimeout(timeoutMs);
        return results.map(wireValue);
      } catch (error) {
        if (error instanceof HttpError || error instanceof DatabaseError) throw error;
        if (error instanceof ServerError) {
          const conflict =
            (error instanceof ThrownError &&
              /^(?:An error occurred: )?LUM_REVISION_CONFLICT$/.test(error.message)) ||
            (error instanceof QueryError &&
              /^(?:Cannot COMMIT: )?Transaction (?:conflict|write conflict)\b/i.test(
                error.message,
              ));
          throw new DatabaseError(conflict ? "conflict" : "database_query_failed");
        }
        throw new DatabaseError();
      }
    },
    indexId: (key) => new RecordId("lum_index_record", key),
    datetime: (value) => new DateTime(value),
    close: () => client.close(),
  };
}

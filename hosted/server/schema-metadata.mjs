function canonicalDefinition(sql) {
  if (typeof sql !== "string") return "";
  const definition = sql
    .trim()
    .replace(/ IF NOT EXISTS|;$/g, "")
    .replace(/\s*([,|])\s*/g, "$1")
    .replace(/\bSCHEMAFULL (TYPE .+?) (?=PERMISSIONS)/, "$1 SCHEMAFULL ")
    .replace(/\bTYPE option<(.+)>/, "TYPE none|$1")
    .replace(/\bBM25$/, "BM25(1.2,0.75)");
  return definition.startsWith("DEFINE FIELD ") && !/\bPERMISSIONS\b/.test(definition)
    ? definition + " PERMISSIONS FULL"
    : definition;
}

export async function assertSchema(rpc, ddl, code, info) {
  const definitions = [
    ...ddl.matchAll(/^DEFINE (ANALYZER|TABLE|FIELD|INDEX) IF NOT EXISTS (\S+) .*;$/gm),
  ];
  const [database] = info ? [info] : await rpc.query("INFO FOR DB;");
  const details = {};
  for (const [sql, kind, name] of definitions) {
    let actual;
    if (kind === "TABLE" || kind === "ANALYZER") {
      actual = database?.[kind === "TABLE" ? "tables" : "analyzers"]?.[name];
    } else {
      const table = /^DEFINE (?:FIELD|INDEX) IF NOT EXISTS \S+ ON (\w+) /.exec(sql)?.[1];
      if (!table) throw new Error(code);
      details[table] ??= (await rpc.query(`INFO FOR TABLE ${table};`))[0];
      actual = details[table]?.[kind === "FIELD" ? "fields" : "indexes"]?.[name];
    }
    if (canonicalDefinition(sql) !== canonicalDefinition(actual)) throw new Error(code);
  }
  if (!definitions.length) throw new Error(code);
}

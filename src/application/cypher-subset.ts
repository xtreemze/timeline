/**
 * Read-only openCypher subset over an in-memory labelled property graph.
 *
 * Scope (deliberately small, so an agent can predict it):
 *   MATCH / OPTIONAL MATCH patterns with labels, inline property maps, directed and
 *   undirected relationships, relationship type alternation (`:A|B`), and
 *   variable length (`*`, `*1..3`).
 *   WHERE with AND/OR/XOR/NOT, comparisons, IN, CONTAINS, STARTS WITH, ENDS WITH, =~,
 *   IS [NOT] NULL, list and map property access.
 *   RETURN [DISTINCT] with aliases, aggregation (count, collect, min, max, sum, avg),
 *   ORDER BY, SKIP, LIMIT. WITH is supported as a projection between MATCH clauses.
 *
 * Writes (CREATE, MERGE, SET, DELETE, REMOVE, DROP, CALL, LOAD CSV) are rejected.
 * Cypher text is data: parameters (`$name`) are the only way to inject values.
 */

export interface GraphNode {
  readonly id: string;
  readonly labels: readonly string[];
  readonly props: Readonly<Record<string, unknown>>;
}

export interface GraphEdge {
  readonly id: string;
  readonly type: string;
  readonly from: string;
  readonly to: string;
  readonly props: Readonly<Record<string, unknown>>;
}

export interface PropertyGraph {
  readonly nodes: ReadonlyMap<string, GraphNode>;
  readonly edges: readonly GraphEdge[];
}

export class CypherError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CypherError";
  }
}

// ---------------------------------------------------------------- tokenizer

type Token =
  | { kind: "word"; value: string }
  | { kind: "string"; value: string }
  | { kind: "number"; value: number }
  | { kind: "param"; value: string }
  | { kind: "punct"; value: string };

const PUNCT = ["<>", "<=", ">=", "=~", "->", "<-", "..", "!=", "(", ")", "[", "]", "{", "}", ",", ":", ".", "=", "<", ">", "-", "*", "|", "+", "/", "%", ";"];

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    const char = source[index] as string;
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    if (char === "/" && source[index + 1] === "/") {
      while (index < source.length && source[index] !== "\n") index += 1;
      continue;
    }
    if (char === "'" || char === '"') {
      let value = "";
      index += 1;
      while (index < source.length && source[index] !== char) {
        if (source[index] === "\\" && index + 1 < source.length) {
          const next = source[index + 1] as string;
          value += next === "n" ? "\n" : next === "t" ? "\t" : next;
          index += 2;
        } else {
          value += source[index];
          index += 1;
        }
      }
      if (source[index] !== char) throw new CypherError("Unterminated string literal.");
      index += 1;
      tokens.push({ kind: "string", value });
      continue;
    }
    if (char === "`") {
      const end = source.indexOf("`", index + 1);
      if (end < 0) throw new CypherError("Unterminated backtick identifier.");
      tokens.push({ kind: "word", value: source.slice(index + 1, end) });
      index = end + 1;
      continue;
    }
    if (/[0-9]/.test(char)) {
      const match = /^\d+(\.\d+)?/.exec(source.slice(index)) as RegExpExecArray;
      const text = match[0];
      tokens.push({ kind: "number", value: Number(text) });
      index += text.length;
      continue;
    }
    if (char === "$") {
      const match = /^\$([A-Za-z_][A-Za-z0-9_]*)/.exec(source.slice(index));
      if (!match) throw new CypherError("Invalid parameter name.");
      tokens.push({ kind: "param", value: match[1] as string });
      index += match[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(char)) {
      const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(index)) as RegExpExecArray;
      tokens.push({ kind: "word", value: match[0] });
      index += match[0].length;
      continue;
    }
    const punct = PUNCT.find((entry) => source.startsWith(entry, index));
    if (!punct) throw new CypherError(`Unexpected character "${char}".`);
    tokens.push({ kind: "punct", value: punct });
    index += punct.length;
  }
  return tokens;
}

// -------------------------------------------------------------------- AST

type Expr =
  | { t: "lit"; v: unknown }
  | { t: "param"; name: string }
  | { t: "var"; name: string }
  | { t: "prop"; of: Expr; key: string }
  | { t: "index"; of: Expr; at: Expr }
  | { t: "list"; items: Expr[] }
  | { t: "map"; entries: [string, Expr][] }
  | { t: "unary"; op: string; arg: Expr }
  | { t: "binary"; op: string; left: Expr; right: Expr }
  | { t: "isnull"; arg: Expr; negate: boolean }
  | { t: "call"; name: string; args: Expr[]; distinct: boolean; star: boolean };

interface NodePattern {
  variable: string | null;
  labels: string[];
  props: [string, Expr][];
}

interface RelPattern {
  variable: string | null;
  types: string[];
  props: [string, Expr][];
  direction: "out" | "in" | "either";
  min: number;
  max: number;
  variable_length: boolean;
}

interface PatternPath {
  nodes: NodePattern[];
  rels: RelPattern[];
}

interface ReturnItem {
  expr: Expr;
  alias: string;
}

interface Projection {
  distinct: boolean;
  star: boolean;
  items: ReturnItem[];
  order: { expr: Expr; desc: boolean }[];
  skip: Expr | null;
  limit: Expr | null;
  where: Expr | null;
}

type Clause =
  | { kind: "match"; optional: boolean; patterns: PatternPath[]; where: Expr | null }
  | { kind: "with"; projection: Projection }
  | { kind: "return"; projection: Projection };

const FORBIDDEN = new Set([
  "CREATE",
  "MERGE",
  "SET",
  "DELETE",
  "DETACH",
  "REMOVE",
  "DROP",
  "CALL",
  "LOAD",
  "FOREACH",
  "UNWIND_WRITE",
]);

const AGGREGATES = new Set(["count", "collect", "min", "max", "sum", "avg"]);

class Parser {
  private position = 0;
  private readonly tokens: Token[];
  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(offset = 0): Token | undefined {
    return this.tokens[this.position + offset];
  }

  private isWord(word: string, offset = 0): boolean {
    const token = this.peek(offset);
    return token?.kind === "word" && token.value.toUpperCase() === word;
  }

  private isPunct(value: string, offset = 0): boolean {
    const token = this.peek(offset);
    return token?.kind === "punct" && token.value === value;
  }

  private eatWord(word: string): boolean {
    if (!this.isWord(word)) return false;
    this.position += 1;
    return true;
  }

  private eatPunct(value: string): boolean {
    if (!this.isPunct(value)) return false;
    this.position += 1;
    return true;
  }

  private expectPunct(value: string): void {
    if (!this.eatPunct(value)) throw new CypherError(`Expected "${value}".`);
  }

  private expectWord(word: string): void {
    if (!this.eatWord(word)) throw new CypherError(`Expected ${word}.`);
  }

  private name(): string {
    const token = this.peek();
    if (token?.kind !== "word") throw new CypherError("Expected a name.");
    this.position += 1;
    return token.value;
  }

  parse(): Clause[] {
    const clauses: Clause[] = [];
    while (this.peek()) {
      const token = this.peek() as Token;
      if (token.kind === "punct" && token.value === ";") break;
      if (token.kind !== "word") throw new CypherError("Expected a clause keyword.");
      const word = token.value.toUpperCase();
      if (FORBIDDEN.has(word)) {
        throw new CypherError(`${word} is not allowed: this query language is read-only.`);
      }
      if (word === "OPTIONAL" || word === "MATCH") {
        const optional = this.eatWord("OPTIONAL");
        this.expectWord("MATCH");
        const patterns = [this.pattern()];
        while (this.eatPunct(",")) patterns.push(this.pattern());
        const where = this.eatWord("WHERE") ? this.expression() : null;
        clauses.push({ kind: "match", optional, patterns, where });
      } else if (word === "WITH" || word === "RETURN") {
        this.position += 1;
        const projection = this.projection(word === "WITH");
        clauses.push({ kind: word === "WITH" ? "with" : "return", projection });
        if (word === "RETURN") break;
      } else {
        throw new CypherError(`Unsupported clause ${word}. Supported: MATCH, OPTIONAL MATCH, WITH, RETURN.`);
      }
    }
    if (this.position < this.tokens.length) {
      const rest = this.peek();
      if (!(rest?.kind === "punct" && rest.value === ";")) throw new CypherError("Unexpected text after RETURN.");
    }
    const last = clauses.at(-1);
    if (!last || last.kind !== "return") throw new CypherError("A query must end with RETURN.");
    return clauses;
  }

  private projection(allowWhere: boolean): Projection {
    const distinct = this.eatWord("DISTINCT");
    const items: ReturnItem[] = [];
    let star = false;
    do {
      if (this.eatPunct("*")) {
        star = true;
        continue;
      }
      const start = this.position;
      const expr = this.expression();
      let alias: string;
      if (this.eatWord("AS")) alias = this.name();
      else alias = this.describe(start);
      items.push({ expr, alias });
    } while (this.eatPunct(","));
    const order: { expr: Expr; desc: boolean }[] = [];
    let skip: Expr | null = null;
    let limit: Expr | null = null;
    if (this.isWord("ORDER")) {
      this.position += 1;
      this.expectWord("BY");
      do {
        const expr = this.expression();
        const desc = this.eatWord("DESC") || this.eatWord("DESCENDING");
        if (!desc) {
          this.eatWord("ASC") || this.eatWord("ASCENDING");
        }
        order.push({ expr, desc });
      } while (this.eatPunct(","));
    }
    if (this.eatWord("SKIP")) skip = this.expression();
    if (this.eatWord("LIMIT")) limit = this.expression();
    const where = allowWhere && this.eatWord("WHERE") ? this.expression() : null;
    return { distinct, star, items, order, skip, limit, where };
  }

  private describe(start: number): string {
    return this.tokens
      .slice(start, this.position)
      .map((token) => (token.kind === "string" ? JSON.stringify(token.value) : String(token.value)))
      .join("")
      .replace(/,/g, ", ");
  }

  private pattern(): PatternPath {
    const nodes: NodePattern[] = [this.nodePattern()];
    const rels: RelPattern[] = [];
    while (this.isPunct("-") || this.isPunct("<-")) {
      rels.push(this.relPattern());
      nodes.push(this.nodePattern());
    }
    return { nodes, rels };
  }

  private props(): [string, Expr][] {
    const entries: [string, Expr][] = [];
    if (!this.eatPunct("{")) return entries;
    if (!this.eatPunct("}")) {
      do {
        const key = this.name();
        this.expectPunct(":");
        entries.push([key, this.expression()]);
      } while (this.eatPunct(","));
      this.expectPunct("}");
    }
    return entries;
  }

  private nodePattern(): NodePattern {
    this.expectPunct("(");
    let variable: string | null = null;
    if (this.peek()?.kind === "word") variable = this.name();
    const labels: string[] = [];
    while (this.eatPunct(":")) labels.push(this.name());
    const props = this.props();
    this.expectPunct(")");
    return { variable, labels, props };
  }

  private relPattern(): RelPattern {
    let leftArrow = false;
    if (this.eatPunct("<-")) leftArrow = true;
    else this.expectPunct("-");
    const rel: RelPattern = {
      variable: null,
      types: [],
      props: [],
      direction: "either",
      min: 1,
      max: 1,
      variable_length: false,
    };
    if (this.eatPunct("[")) {
      if (this.peek()?.kind === "word") rel.variable = this.name();
      if (this.eatPunct(":")) {
        rel.types.push(this.name());
        while (this.eatPunct("|")) {
          this.eatPunct(":");
          rel.types.push(this.name());
        }
      }
      if (this.eatPunct("*")) {
        rel.variable_length = true;
        rel.min = 1;
        rel.max = 8;
        const first = this.peek();
        if (first?.kind === "number") {
          this.position += 1;
          rel.min = first.value;
          rel.max = first.value;
          if (this.eatPunct("..")) {
            const second = this.peek();
            if (second?.kind === "number") {
              this.position += 1;
              rel.max = second.value;
            } else rel.max = 8;
          }
        } else if (this.eatPunct("..")) {
          const second = this.peek();
          if (second?.kind === "number") {
            this.position += 1;
            rel.max = second.value;
          }
        }
        if (rel.max > 8) throw new CypherError("Variable-length paths are capped at 8 hops.");
      }
      rel.props = this.props();
      this.expectPunct("]");
    }
    if (this.eatPunct("->")) {
      if (leftArrow) throw new CypherError("A relationship cannot point both ways.");
      rel.direction = "out";
    } else {
      this.expectPunct("-");
      rel.direction = leftArrow ? "in" : "either";
    }
    return rel;
  }

  // expression grammar: OR < XOR < AND < NOT < comparison < additive < multiplicative < unary < postfix
  expression(): Expr {
    return this.orExpr();
  }

  private orExpr(): Expr {
    let left = this.xorExpr();
    while (this.eatWord("OR")) left = { t: "binary", op: "OR", left, right: this.xorExpr() };
    return left;
  }

  private xorExpr(): Expr {
    let left = this.andExpr();
    while (this.eatWord("XOR")) left = { t: "binary", op: "XOR", left, right: this.andExpr() };
    return left;
  }

  private andExpr(): Expr {
    let left = this.notExpr();
    while (this.eatWord("AND")) left = { t: "binary", op: "AND", left, right: this.notExpr() };
    return left;
  }

  private notExpr(): Expr {
    if (this.eatWord("NOT")) return { t: "unary", op: "NOT", arg: this.notExpr() };
    return this.comparison();
  }

  private comparison(): Expr {
    let left = this.additive();
    for (;;) {
      const token = this.peek();
      if (token?.kind === "punct" && ["=", "<>", "!=", "<", "<=", ">", ">=", "=~"].includes(token.value)) {
        this.position += 1;
        left = { t: "binary", op: token.value === "!=" ? "<>" : token.value, left, right: this.additive() };
      } else if (this.isWord("IN")) {
        this.position += 1;
        left = { t: "binary", op: "IN", left, right: this.additive() };
      } else if (this.isWord("CONTAINS")) {
        this.position += 1;
        left = { t: "binary", op: "CONTAINS", left, right: this.additive() };
      } else if (this.isWord("STARTS") && this.isWord("WITH", 1)) {
        this.position += 2;
        left = { t: "binary", op: "STARTS", left, right: this.additive() };
      } else if (this.isWord("ENDS") && this.isWord("WITH", 1)) {
        this.position += 2;
        left = { t: "binary", op: "ENDS", left, right: this.additive() };
      } else if (this.isWord("IS")) {
        this.position += 1;
        const negate = this.eatWord("NOT");
        this.expectWord("NULL");
        left = { t: "isnull", arg: left, negate };
      } else return left;
    }
  }

  private additive(): Expr {
    let left = this.multiplicative();
    while (this.isPunct("+") || (this.isPunct("-") && !this.isPunct(">", 1))) {
      const op = (this.peek() as Token & { value: string }).value;
      this.position += 1;
      left = { t: "binary", op, left, right: this.multiplicative() };
    }
    return left;
  }

  private multiplicative(): Expr {
    let left = this.unary();
    while (this.isPunct("*") || this.isPunct("/") || this.isPunct("%")) {
      const op = (this.peek() as Token & { value: string }).value;
      this.position += 1;
      left = { t: "binary", op, left, right: this.unary() };
    }
    return left;
  }

  private unary(): Expr {
    if (this.eatPunct("-")) return { t: "unary", op: "-", arg: this.unary() };
    return this.postfix();
  }

  private postfix(): Expr {
    let expr = this.primary();
    for (;;) {
      if (this.eatPunct(".")) expr = { t: "prop", of: expr, key: this.name() };
      else if (this.eatPunct("[")) {
        const at = this.expression();
        this.expectPunct("]");
        expr = { t: "index", of: expr, at };
      } else return expr;
    }
  }

  private primary(): Expr {
    const token = this.peek();
    if (!token) throw new CypherError("Unexpected end of query.");
    if (token.kind === "number") {
      this.position += 1;
      return { t: "lit", v: token.value };
    }
    if (token.kind === "string") {
      this.position += 1;
      return { t: "lit", v: token.value };
    }
    if (token.kind === "param") {
      this.position += 1;
      return { t: "param", name: token.value };
    }
    if (this.eatPunct("(")) {
      const inner = this.expression();
      this.expectPunct(")");
      return inner;
    }
    if (this.eatPunct("[")) {
      const items: Expr[] = [];
      if (!this.eatPunct("]")) {
        do items.push(this.expression());
        while (this.eatPunct(","));
        this.expectPunct("]");
      }
      return { t: "list", items };
    }
    if (this.eatPunct("{")) {
      const entries: [string, Expr][] = [];
      if (!this.eatPunct("}")) {
        do {
          const key = this.name();
          this.expectPunct(":");
          entries.push([key, this.expression()]);
        } while (this.eatPunct(","));
        this.expectPunct("}");
      }
      return { t: "map", entries };
    }
    if (token.kind === "word") {
      const upper = token.value.toUpperCase();
      if (upper === "TRUE" || upper === "FALSE") {
        this.position += 1;
        return { t: "lit", v: upper === "TRUE" };
      }
      if (upper === "NULL") {
        this.position += 1;
        return { t: "lit", v: null };
      }
      this.position += 1;
      if (this.isPunct("(")) {
        this.position += 1;
        const name = token.value.toLowerCase();
        const distinct = this.eatWord("DISTINCT");
        let star = false;
        const args: Expr[] = [];
        if (this.eatPunct("*")) star = true;
        else if (!this.isPunct(")")) {
          do args.push(this.expression());
          while (this.eatPunct(","));
        }
        this.expectPunct(")");
        return { t: "call", name, args, distinct, star };
      }
      return { t: "var", name: token.value };
    }
    throw new CypherError(`Unexpected "${(token as { value: unknown }).value}".`);
  }
}

// -------------------------------------------------------------- evaluation

type Row = Map<string, unknown>;

interface PathValue {
  readonly kind: "path";
  readonly nodes: GraphNode[];
  readonly edges: GraphEdge[];
}

function isNode(value: unknown): value is GraphNode {
  return typeof value === "object" && value !== null && "labels" in value && "props" in value && "id" in value;
}

function isEdge(value: unknown): value is GraphEdge {
  return typeof value === "object" && value !== null && "type" in value && "from" in value && "to" in value;
}

function valueEquals(left: unknown, right: unknown): boolean {
  if (left === null || right === null || left === undefined || right === undefined) return false;
  if (isNode(left) && isNode(right)) return left.id === right.id;
  if (isEdge(left) && isEdge(right)) return left.id === right.id;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((entry, index) => valueEquals(entry, right[index]));
  }
  return left === right;
}

function compare(left: unknown, right: unknown): number | null {
  if (left === null || right === null || left === undefined || right === undefined) return null;
  if (typeof left === "number" && typeof right === "number") return left - right;
  if (typeof left === "string" && typeof right === "string") return left < right ? -1 : left > right ? 1 : 0;
  if (typeof left === "boolean" && typeof right === "boolean") return Number(left) - Number(right);
  return null;
}

function property(target: unknown, key: string): unknown {
  if (target === null || target === undefined) return null;
  if (isNode(target)) {
    if (key === "id") return target.props["id"] ?? target.id;
    return target.props[key] ?? null;
  }
  if (isEdge(target)) {
    if (key === "id") return target.props["id"] ?? target.id;
    return target.props[key] ?? null;
  }
  if (typeof target === "object" && !Array.isArray(target)) {
    return (target as Record<string, unknown>)[key] ?? null;
  }
  return null;
}

function truthy(value: unknown): boolean {
  return value === true;
}

interface Context {
  readonly params: Readonly<Record<string, unknown>>;
}

function evaluate(expr: Expr, row: Row, ctx: Context): unknown {
  switch (expr.t) {
    case "lit":
      return expr.v;
    case "param": {
      if (!(expr.name in ctx.params)) throw new CypherError(`Missing parameter $${expr.name}.`);
      return ctx.params[expr.name];
    }
    case "var": {
      if (!row.has(expr.name)) throw new CypherError(`Unknown variable "${expr.name}".`);
      return row.get(expr.name);
    }
    case "prop":
      return property(evaluate(expr.of, row, ctx), expr.key);
    case "index": {
      const base = evaluate(expr.of, row, ctx);
      const at = evaluate(expr.at, row, ctx);
      if (Array.isArray(base) && typeof at === "number") return base.at(at) ?? null;
      if (base && typeof base === "object" && typeof at === "string") return property(base, at);
      return null;
    }
    case "list":
      return expr.items.map((item) => evaluate(item, row, ctx));
    case "map":
      return Object.fromEntries(expr.entries.map(([key, value]) => [key, evaluate(value, row, ctx)]));
    case "unary": {
      const value = evaluate(expr.arg, row, ctx);
      if (expr.op === "NOT") return value === null ? null : !truthy(value);
      return typeof value === "number" ? -value : null;
    }
    case "isnull": {
      const value = evaluate(expr.arg, row, ctx);
      const isNull = value === null || value === undefined;
      return expr.negate ? !isNull : isNull;
    }
    case "binary":
      return evaluateBinary(expr, row, ctx);
    case "call":
      return evaluateCall(expr, row, ctx);
  }
}

function evaluateBinary(expr: Extract<Expr, { t: "binary" }>, row: Row, ctx: Context): unknown {
  const left = evaluate(expr.left, row, ctx);
  if (expr.op === "AND") {
    if (left === false) return false;
    const right = evaluate(expr.right, row, ctx);
    if (right === false) return false;
    return left === null || right === null ? null : true;
  }
  if (expr.op === "OR") {
    if (left === true) return true;
    const right = evaluate(expr.right, row, ctx);
    if (right === true) return true;
    return left === null || right === null ? null : false;
  }
  const right = evaluate(expr.right, row, ctx);
  switch (expr.op) {
    case "XOR":
      return left === null || right === null ? null : truthy(left) !== truthy(right);
    case "=":
      return left === null || right === null ? null : valueEquals(left, right);
    case "<>":
      return left === null || right === null ? null : !valueEquals(left, right);
    case "<":
    case "<=":
    case ">":
    case ">=": {
      const order = compare(left, right);
      if (order === null) return null;
      return expr.op === "<" ? order < 0 : expr.op === "<=" ? order <= 0 : expr.op === ">" ? order > 0 : order >= 0;
    }
    case "IN":
      if (!Array.isArray(right)) return null;
      return left === null ? null : right.some((entry) => valueEquals(left, entry));
    case "CONTAINS":
      return typeof left === "string" && typeof right === "string" ? left.includes(right) : null;
    case "STARTS":
      return typeof left === "string" && typeof right === "string" ? left.startsWith(right) : null;
    case "ENDS":
      return typeof left === "string" && typeof right === "string" ? left.endsWith(right) : null;
    case "=~": {
      if (typeof left !== "string" || typeof right !== "string") return null;
      if (right.length > 200) throw new CypherError("Regular expressions are capped at 200 characters.");
      try {
        return new RegExp(`^(?:${right})$`, "u").test(left);
      } catch {
        throw new CypherError("Invalid regular expression.");
      }
    }
    case "+":
      if (typeof left === "string" || typeof right === "string") return `${left ?? ""}${right ?? ""}`;
      if (Array.isArray(left)) return [...left, ...(Array.isArray(right) ? right : [right])];
      return typeof left === "number" && typeof right === "number" ? left + right : null;
    case "-":
      return typeof left === "number" && typeof right === "number" ? left - right : null;
    case "*":
      return typeof left === "number" && typeof right === "number" ? left * right : null;
    case "/":
      return typeof left === "number" && typeof right === "number" && right !== 0 ? left / right : null;
    case "%":
      return typeof left === "number" && typeof right === "number" && right !== 0 ? left % right : null;
    default:
      throw new CypherError(`Unsupported operator ${expr.op}.`);
  }
}

function evaluateCall(expr: Extract<Expr, { t: "call" }>, row: Row, ctx: Context): unknown {
  if (AGGREGATES.has(expr.name)) {
    throw new CypherError(`${expr.name}() can only be used in RETURN or WITH.`);
  }
  const args = expr.args.map((arg) => evaluate(arg, row, ctx));
  const first = args[0];
  switch (expr.name) {
    case "id":
      return isNode(first) || isEdge(first) ? (first.props["id"] ?? first.id) : null;
    case "type":
      return isEdge(first) ? first.type : null;
    case "labels":
      return isNode(first) ? [...first.labels] : null;
    case "keys":
      return isNode(first) || isEdge(first)
        ? Object.keys(first.props)
        : first && typeof first === "object"
          ? Object.keys(first)
          : null;
    case "properties":
      return isNode(first) || isEdge(first) ? { ...first.props } : null;
    case "startnode":
      return isEdge(first) ? first.from : null;
    case "endnode":
      return isEdge(first) ? first.to : null;
    case "tolower":
      return typeof first === "string" ? first.toLowerCase() : null;
    case "toupper":
      return typeof first === "string" ? first.toUpperCase() : null;
    case "trim":
      return typeof first === "string" ? first.trim() : null;
    case "tostring":
      return first === null || first === undefined ? null : typeof first === "object" ? JSON.stringify(first) : String(first);
    case "tointeger":
      return typeof first === "number" ? Math.trunc(first) : typeof first === "string" && /^-?\d+$/.test(first) ? Number(first) : null;
    case "size":
      return typeof first === "string" || Array.isArray(first) ? first.length : null;
    case "length":
      return isPath(first) ? first.edges.length : null;
    case "nodes":
      return isPath(first) ? first.nodes : null;
    case "relationships":
      return isPath(first) ? first.edges : null;
    case "head":
      return Array.isArray(first) ? (first[0] ?? null) : null;
    case "last":
      return Array.isArray(first) ? (first.at(-1) ?? null) : null;
    case "coalesce":
      return args.find((value) => value !== null && value !== undefined) ?? null;
    case "exists":
      return first !== null && first !== undefined;
    case "substring":
      return typeof first === "string" && typeof args[1] === "number"
        ? typeof args[2] === "number"
          ? first.substr(args[1], args[2])
          : first.slice(args[1])
        : null;
    case "split":
      return typeof first === "string" && typeof args[1] === "string" ? first.split(args[1]) : null;
    case "range": {
      if (typeof first !== "number" || typeof args[1] !== "number") return null;
      const out: number[] = [];
      for (let value = first; value <= args[1] && out.length < 10_000; value += 1) out.push(value);
      return out;
    }
    default:
      throw new CypherError(`Unknown function ${expr.name}().`);
  }
}

function isPath(value: unknown): value is PathValue {
  return typeof value === "object" && value !== null && (value as { kind?: unknown }).kind === "path";
}

// -------------------------------------------------------------- matching

interface Adjacency {
  readonly out: Map<string, GraphEdge[]>;
  readonly into: Map<string, GraphEdge[]>;
}

function adjacency(graph: PropertyGraph): Adjacency {
  const out = new Map<string, GraphEdge[]>();
  const into = new Map<string, GraphEdge[]>();
  for (const edge of graph.edges) {
    (out.get(edge.from) ?? out.set(edge.from, []).get(edge.from))?.push(edge);
    (into.get(edge.to) ?? into.set(edge.to, []).get(edge.to))?.push(edge);
  }
  return { out, into };
}

function nodeMatches(node: GraphNode, pattern: NodePattern, row: Row, ctx: Context): boolean {
  if (!pattern.labels.every((label) => node.labels.includes(label))) return false;
  return pattern.props.every(([key, expr]) => valueEquals(property(node, key), evaluate(expr, row, ctx)));
}

function edgeMatches(edge: GraphEdge, pattern: RelPattern, row: Row, ctx: Context): boolean {
  if (pattern.types.length > 0 && !pattern.types.includes(edge.type)) return false;
  return pattern.props.every(([key, expr]) => valueEquals(property(edge, key), evaluate(expr, row, ctx)));
}

const MAX_ROWS = 50_000;

function matchPattern(
  graph: PropertyGraph,
  adj: Adjacency,
  pattern: PatternPath,
  rows: Row[],
  ctx: Context,
): Row[] {
  let current = rows;
  const first = pattern.nodes[0] as NodePattern;
  // seed the first node
  const seeded: Row[] = [];
  for (const row of current) {
    const bound = first.variable ? row.get(first.variable) : undefined;
    const candidates = isNode(bound) ? [bound] : [...graph.nodes.values()];
    for (const node of candidates) {
      if (!nodeMatches(node, first, row, ctx)) continue;
      const next = new Map(row);
      if (first.variable) next.set(first.variable, node);
      seeded.push(next);
      if (seeded.length > MAX_ROWS) throw new CypherError("Intermediate result is too large; add filters.");
    }
  }
  current = seeded;
  for (let step = 0; step < pattern.rels.length; step += 1) {
    const rel = pattern.rels[step] as RelPattern;
    const target = pattern.nodes[step + 1] as NodePattern;
    const previous = pattern.nodes[step] as NodePattern;
    const next: Row[] = [];
    for (const row of current) {
      const startNode = (previous.variable ? row.get(previous.variable) : undefined) as GraphNode | undefined;
      const startId = startNode?.id ?? (row.get(`\u0000anon${step}`) as GraphNode | undefined)?.id;
      if (!startId) continue;
      const walk = (
        nodeId: string,
        depth: number,
        pathNodes: GraphNode[],
        pathEdges: GraphEdge[],
      ): void => {
        if (depth >= rel.min) {
          const endNode = graph.nodes.get(nodeId) as GraphNode;
          if (nodeMatches(endNode, target, row, ctx)) {
            const bound = target.variable ? row.get(target.variable) : undefined;
            if (!isNode(bound) || bound.id === endNode.id) {
              const result = new Map(row);
              if (target.variable) result.set(target.variable, endNode);
              if (rel.variable) {
                result.set(rel.variable, rel.variable_length ? [...pathEdges] : pathEdges[0]);
              }
              result.set(`\u0000anon${step + 1}`, endNode);
              result.set(`\u0000path${step}`, { kind: "path", nodes: [...pathNodes], edges: [...pathEdges] });
              next.push(result);
              if (next.length > MAX_ROWS) throw new CypherError("Intermediate result is too large; add filters.");
            }
          }
        }
        if (depth >= rel.max) return;
        const options: [GraphEdge, string][] = [];
        if (rel.direction !== "in") for (const edge of adj.out.get(nodeId) ?? []) options.push([edge, edge.to]);
        if (rel.direction !== "out") for (const edge of adj.into.get(nodeId) ?? []) options.push([edge, edge.from]);
        for (const [edge, other] of options) {
          if (pathEdges.some((used) => used.id === edge.id)) continue;
          if (!edgeMatches(edge, rel, row, ctx)) continue;
          const node = graph.nodes.get(other);
          if (!node) continue;
          walk(other, depth + 1, [...pathNodes, node], [...pathEdges, edge]);
        }
      };
      walk(startId, 0, [startNode as GraphNode], []);
    }
    current = next;
  }
  // anonymous start tracking for unnamed nodes
  for (const row of current) {
    for (const key of [...row.keys()]) if (key.startsWith("\u0000")) row.delete(key);
  }
  return current;
}

function runMatch(
  graph: PropertyGraph,
  adj: Adjacency,
  clause: Extract<Clause, { kind: "match" }>,
  rows: Row[],
  ctx: Context,
): Row[] {
  const output: Row[] = [];
  for (const row of rows) {
    let matched: Row[] = [row];
    for (const pattern of clause.patterns) {
      matched = matchPatternAnonymous(graph, adj, pattern, matched, ctx);
    }
    if (clause.where) matched = matched.filter((candidate) => truthy(evaluate(clause.where as Expr, candidate, ctx)));
    if (matched.length === 0 && clause.optional) {
      const padded = new Map(row);
      for (const pattern of clause.patterns) {
        for (const node of pattern.nodes) if (node.variable && !padded.has(node.variable)) padded.set(node.variable, null);
        for (const rel of pattern.rels) if (rel.variable && !padded.has(rel.variable)) padded.set(rel.variable, null);
      }
      output.push(padded);
    } else output.push(...matched);
    if (output.length > MAX_ROWS) throw new CypherError("Intermediate result is too large; add filters.");
  }
  return output;
}

/** Give unnamed pattern nodes synthetic variables so chains can continue from them. */
function matchPatternAnonymous(
  graph: PropertyGraph,
  adj: Adjacency,
  pattern: PatternPath,
  rows: Row[],
  ctx: Context,
): Row[] {
  const named: PatternPath = {
    nodes: pattern.nodes.map((node, index) => ({
      ...node,
      variable: node.variable ?? `\u0001n${index}`,
    })),
    rels: pattern.rels,
  };
  const result = matchPattern(graph, adj, named, rows, ctx);
  for (const row of result) for (const key of [...row.keys()]) if (key.startsWith("\u0001")) row.delete(key);
  return result;
}

// ------------------------------------------------------------ projection

function hasAggregate(expr: Expr): boolean {
  switch (expr.t) {
    case "call":
      return AGGREGATES.has(expr.name) || expr.args.some(hasAggregate);
    case "prop":
      return hasAggregate(expr.of);
    case "index":
      return hasAggregate(expr.of) || hasAggregate(expr.at);
    case "list":
      return expr.items.some(hasAggregate);
    case "map":
      return expr.entries.some(([, value]) => hasAggregate(value));
    case "unary":
      return hasAggregate(expr.arg);
    case "binary":
      return hasAggregate(expr.left) || hasAggregate(expr.right);
    case "isnull":
      return hasAggregate(expr.arg);
    default:
      return false;
  }
}

function aggregate(expr: Extract<Expr, { t: "call" }>, rows: Row[], ctx: Context): unknown {
  let values: unknown[] = expr.star
    ? rows.map(() => 1)
    : rows.map((row) => evaluate(expr.args[0] as Expr, row, ctx)).filter((value) => value !== null && value !== undefined);
  if (expr.distinct) {
    const seen = new Set<string>();
    values = values.filter((value) => {
      const key = canonical(value);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  switch (expr.name) {
    case "count":
      return values.length;
    case "collect":
      return values.map(plain);
    case "sum":
      return values.reduce<number>((total, value) => total + (typeof value === "number" ? value : 0), 0);
    case "avg":
      return values.length === 0
        ? null
        : values.reduce<number>((total, value) => total + (typeof value === "number" ? value : 0), 0) / values.length;
    case "min":
    case "max": {
      if (values.length === 0) return null;
      return values.reduce((best, value) => {
        const order = compare(value, best);
        if (order === null) return best;
        return expr.name === "min" ? (order < 0 ? value : best) : order > 0 ? value : best;
      });
    }
    default:
      return null;
  }
}

function evaluateWithAggregates(expr: Expr, group: Row[], ctx: Context): unknown {
  if (expr.t === "call" && AGGREGATES.has(expr.name)) return aggregate(expr, group, ctx);
  if (!hasAggregate(expr)) return evaluate(expr, group[0] ?? new Map(), ctx);
  // aggregate nested in an expression: evaluate sub-aggregates first
  const rewrite = (node: Expr): Expr => {
    if (node.t === "call" && AGGREGATES.has(node.name)) return { t: "lit", v: aggregate(node, group, ctx) };
    if (node.t === "binary") return { ...node, left: rewrite(node.left), right: rewrite(node.right) };
    if (node.t === "unary") return { ...node, arg: rewrite(node.arg) };
    if (node.t === "call") return { ...node, args: node.args.map(rewrite) };
    if (node.t === "list") return { ...node, items: node.items.map(rewrite) };
    return node;
  };
  return evaluate(rewrite(expr), group[0] ?? new Map(), ctx);
}

function canonical(value: unknown): string {
  return JSON.stringify(plain(value));
}

/** Convert graph values to plain JSON for output. */
function plain(value: unknown): unknown {
  if (value === undefined) return null;
  if (isNode(value)) return { ...value.props, _kind: "node", id: value.props["id"] ?? value.id, labels: value.labels };
  if (isEdge(value)) return { ...value.props, _kind: "relationship", id: value.props["id"] ?? value.id, type: value.type, from: value.from, to: value.to };
  if (isPath(value)) return { _kind: "path", nodes: value.nodes.map((node) => node.props["id"] ?? node.id), relationships: value.edges.map((edge) => edge.props["id"] ?? edge.id) };
  if (Array.isArray(value)) return value.map(plain);
  return value;
}

function project(
  rows: Row[],
  projection: Projection,
  ctx: Context,
  carry: boolean,
): Row[] {
  const items = projection.items;
  const aggregated = items.some((item) => hasAggregate(item.expr));
  let out: Row[];
  const sources: Row[][] = [];
  if (aggregated) {
    const keyed = items.filter((item) => !hasAggregate(item.expr));
    const groups = new Map<string, Row[]>();
    for (const row of rows) {
      const key = canonical(keyed.map((item) => evaluate(item.expr, row, ctx)));
      (groups.get(key) ?? groups.set(key, []).get(key))?.push(row);
    }
    if (groups.size === 0 && keyed.length === 0) groups.set("", []);
    out = [];
    for (const group of groups.values()) {
      const row: Row = new Map();
      for (const item of items) row.set(item.alias, evaluateWithAggregates(item.expr, group, ctx));
      out.push(row);
      sources.push(group);
    }
  } else {
    out = rows.map((row) => {
      const next: Row = projection.star && carry ? new Map(row) : new Map();
      for (const item of items) next.set(item.alias, evaluate(item.expr, row, ctx));
      return next;
    });
    sources.push(...rows.map((row) => [row]));
  }
  if (projection.where) out = out.filter((row) => truthy(evaluate(projection.where as Expr, row, ctx)));
  if (projection.distinct) {
    const seen = new Set<string>();
    out = out.filter((row) => {
      const key = canonical([...row.values()]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  if (projection.order.length > 0) {
    const decorated = out.map((row, index) => ({ row, source: sources[index]?.[0] }));
    decorated.sort((a, b) => {
      for (const { expr, desc } of projection.order) {
        const scope = (entry: { row: Row; source: Row | undefined }): Row => {
          const merged = new Map(entry.source ?? []);
          for (const [key, value] of entry.row) merged.set(key, value);
          return merged;
        };
        const left = evaluate(expr, scope(a), ctx);
        const right = evaluate(expr, scope(b), ctx);
        const nullLeft = left === null || left === undefined;
        const nullRight = right === null || right === undefined;
        let order: number;
        if (nullLeft || nullRight) order = nullLeft === nullRight ? 0 : nullLeft ? 1 : -1;
        else order = compare(left, right) ?? 0;
        if (order !== 0) return desc && !(nullLeft || nullRight) ? -order : order;
      }
      return 0;
    });
    out = decorated.map((entry) => entry.row);
  }
  const skip = projection.skip ? evaluate(projection.skip, new Map(), ctx) : 0;
  const limit = projection.limit ? evaluate(projection.limit, new Map(), ctx) : null;
  if (typeof skip !== "number" || skip < 0) throw new CypherError("SKIP must be a non-negative number.");
  if (limit !== null && (typeof limit !== "number" || limit < 0)) throw new CypherError("LIMIT must be a non-negative number.");
  return out.slice(skip, limit === null ? undefined : skip + (limit as number));
}

// ------------------------------------------------------------------ API

export interface CypherResult {
  readonly columns: readonly string[];
  readonly rows: readonly Readonly<Record<string, unknown>>[];
  readonly truncated: boolean;
}

export interface CypherOptions {
  readonly params?: Readonly<Record<string, unknown>>;
  /** Hard cap on returned rows. Default 200, maximum 5000. */
  readonly maxRows?: number;
}

export function parseCypher(query: string): readonly unknown[] {
  return new Parser(tokenize(query)).parse();
}

export function runCypher(graph: PropertyGraph, query: string, options: CypherOptions = {}): CypherResult {
  if (typeof query !== "string" || !query.trim()) throw new CypherError("Query is empty.");
  if (query.length > 4000) throw new CypherError("Query is longer than 4000 characters.");
  const clauses = new Parser(tokenize(query)).parse() as Clause[];
  const ctx: Context = { params: options.params ?? {} };
  const adj = adjacency(graph);
  let rows: Row[] = [new Map()];
  let result: Row[] = [];
  let columns: string[] = [];
  for (const clause of clauses) {
    if (clause.kind === "match") rows = runMatch(graph, adj, clause, rows, ctx);
    else if (clause.kind === "with") rows = project(rows, clause.projection, ctx, true);
    else {
      result = project(rows, clause.projection, ctx, false);
      columns = clause.projection.star
        ? [...new Set(rows.flatMap((row) => [...row.keys()]))]
        : clause.projection.items.map((item) => item.alias);
    }
  }
  const cap = Math.min(Math.max(Math.trunc(options.maxRows ?? 200), 1), 5000);
  const truncated = result.length > cap;
  return {
    columns,
    rows: result.slice(0, cap).map((row) => Object.fromEntries(columns.map((column) => [column, plain(row.get(column))]))),
    truncated,
  };
}

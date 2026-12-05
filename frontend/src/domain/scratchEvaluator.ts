export type ScratchEvalResult =
  | { status: "empty" }
  | { status: "ok"; value: number; formatted: string }
  | { status: "incomplete"; message: string }
  | { status: "invalid"; message: string };

type Token =
  | { type: "number"; value: number }
  | { type: "op"; value: "+" | "-" | "*" | "/" | "%" }
  | { type: "lparen" }
  | { type: "rparen" };

function tokenize(input: string): { ok: true; tokens: Token[] } | { ok: false; error: string } {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if ((ch >= "0" && ch <= "9") || ch === ".") {
      let end = i;
      let dotCount = 0;
      while (end < input.length && ((input[end] >= "0" && input[end] <= "9") || input[end] === ".")) {
        if (input[end] === ".") dotCount += 1;
        end += 1;
      }
      const raw = input.slice(i, end);
      if (dotCount > 1 || raw === ".") {
        return { ok: false, error: "Invalid number format" };
      }
      const num = Number(raw);
      if (!Number.isFinite(num)) {
        return { ok: false, error: "Number out of range" };
      }
      tokens.push({ type: "number", value: num });
      i = end;
      continue;
    }

    if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "%") {
      tokens.push({ type: "op", value: ch });
      i += 1;
      continue;
    }

    if (ch === "(") {
      tokens.push({ type: "lparen" });
      i += 1;
      continue;
    }

    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i += 1;
      continue;
    }

    return { ok: false, error: "Arithmetic only (+, -, *, /, %, parentheses)" };
  }

  return { ok: true, tokens };
}

class Parser {
  private pos = 0;

  constructor(private readonly tokens: Token[]) {}

  parse(): number {
    const value = this.parseExpression();
    if (this.pos < this.tokens.length) {
      throw new ParseError("invalid", "Unexpected token");
    }
    return value;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token | undefined {
    const tok = this.tokens[this.pos];
    this.pos += 1;
    return tok;
  }

  private parseExpression(): number {
    let left = this.parseTerm();
    while (true) {
      const tok = this.peek();
      if (tok?.type === "op" && (tok.value === "+" || tok.value === "-")) {
        this.consume();
        const right = this.parseTerm();
        left = tok.value === "+" ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  }

  private parseTerm(): number {
    let left = this.parseUnary();
    while (true) {
      const tok = this.peek();
      if (tok?.type === "op" && (tok.value === "*" || tok.value === "/" || tok.value === "%")) {
        this.consume();
        const right = this.parseUnary();
        if (tok.value === "*") left = left * right;
        else if (tok.value === "/") {
          if (right === 0) throw new ParseError("invalid", "Cannot divide by zero");
          left = left / right;
        } else {
          if (right === 0) throw new ParseError("invalid", "Cannot divide by zero");
          left = left % right;
        }
      } else {
        break;
      }
    }
    return left;
  }

  private parseUnary(): number {
    const tok = this.peek();
    if (tok?.type === "op" && (tok.value === "+" || tok.value === "-")) {
      this.consume();
      const operand = this.parseUnary();
      return tok.value === "-" ? -operand : operand;
    }
    return this.parsePrimary();
  }

  private parsePrimary(): number {
    const tok = this.peek();
    if (!tok) {
      throw new ParseError("incomplete", "Incomplete expression");
    }
    if (tok.type === "number") {
      this.consume();
      return tok.value;
    }
    if (tok.type === "lparen") {
      this.consume();
      const inner = this.parseExpression();
      const closing = this.peek();
      if (!closing) {
        throw new ParseError("incomplete", "Unclosed parenthesis");
      }
      if (closing.type !== "rparen") {
        throw new ParseError("invalid", "Expected closing parenthesis");
      }
      this.consume();
      return inner;
    }
    throw new ParseError("invalid", "Unexpected operator");
  }
}

class ParseError extends Error {
  constructor(
    public readonly kind: "incomplete" | "invalid",
    message: string,
  ) {
    super(message);
  }
}

function formatResult(value: number): string {
  if (Object.is(value, -0)) return "0";
  const rounded = Math.round(value * 1e10) / 1e10;
  return Number.isInteger(rounded) ? rounded.toString() : rounded.toString();
}

export function evaluateScratch(raw: string): ScratchEvalResult {
  if (!raw.trim()) {
    return { status: "empty" };
  }

  const lexed = tokenize(raw);
  if (!lexed.ok) {
    return { status: "invalid", message: lexed.error };
  }

  try {
    const parser = new Parser(lexed.tokens);
    const value = parser.parse();
    if (!Number.isFinite(value)) {
      return { status: "invalid", message: "Result is not finite" };
    }
    return { status: "ok", value, formatted: formatResult(value) };
  } catch (error) {
    if (error instanceof ParseError) {
      return error.kind === "incomplete"
        ? { status: "incomplete", message: error.message }
        : { status: "invalid", message: error.message };
    }
    return { status: "invalid", message: "Invalid expression" };
  }
}

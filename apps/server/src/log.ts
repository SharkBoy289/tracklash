const inProduction = () => process.env.NODE_ENV === "production";
type Fields = Record<string, string | number | boolean | null | undefined>;

/**
 * What a log may say about an error. Never its message: that can quote a song search, a name or a token.
 * The stack is kept without its first lines, which repeat the message.
 */
export function describe(e: unknown): Fields {
  if (!(e instanceof Error)) return { error: typeof e };
  const { status, reason, code } = e as { status?: unknown; reason?: unknown; code?: unknown };
  const word = (v: unknown) => (typeof v === "number" || (typeof v === "string" && /^[\w.-]{1,40}$/.test(v)) ? v : undefined);
  return {
    error: word(e.name), status: word(status), reason: word(reason), code: word(code),
    cause: e.cause instanceof Error ? word((e.cause as NodeJS.ErrnoException).code ?? e.cause.name) : undefined,
    at: e.stack?.split("\n").filter((line) => /^\s+at .*:\d+:\d+\)?$/.test(line)).slice(0, 4).map((line) => line.trim()).join(" | "),
  };
}

const write = (level: "info" | "error", event: string, fields: Fields) =>
  process.stdout.write(`${JSON.stringify({ time: new Date().toISOString(), level, event, ...fields })}\n`);

/** Only for production, where nobody watches the terminal. */
export function note(event: string, fields: Fields = {}): void {
  if (inProduction()) write("info", event, fields);
}

/** Something went wrong: the whole story at home, a safe line of JSON in production. */
export function complain(event: string, e?: unknown): void {
  if (inProduction()) write("error", event, e === undefined ? {} : describe(e));
  else if (e === undefined) console.error(event);
  else console.error(`${event}:`, e);
}

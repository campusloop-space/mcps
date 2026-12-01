import { z } from "zod";

export type Shape = Record<string, z.ZodTypeAny>;
export type Creds = Record<string, unknown>;

/** One credential the user pastes on the dashboard. */
export interface CredField {
  key: string;
  label: string;
  type?: "text" | "password" | "url";
  required?: boolean;
  placeholder?: string;
  help?: string;
  /** Default used when the field is left empty. */
  default?: string;
}

/** What a tool sees at call time. */
export interface ToolContext<C extends Creds = Creds> {
  creds: C;
  /** Persist changed credentials (refreshed tokens, cached sessions). */
  save(next: C): Promise<void>;
  fetch: typeof fetch;
}

export interface ToolDef<C extends Creds = Creds> {
  name: string;
  description: string;
  input: Shape;
  /** Read-only tools are marked with the MCP readOnlyHint annotation. */
  readOnly?: boolean;
  destructive?: boolean;
  run(args: any, ctx: ToolContext<C>): Promise<unknown>;
}

export interface Provider<C extends Creds = Creds> {
  id: string;
  name: string;
  /** One line for the dashboard. */
  blurb: string;
  /** How to get the credentials, shown above the form. HTML allowed (trusted, static). */
  setup: string;
  /** Plain-text caveats (rate limits, plan limits). */
  notes?: string[];
  fields: CredField[];
  /** Validates credentials and returns a short account label (e.g. @handle). May return updated creds. */
  test(ctx: ToolContext<C>): Promise<{ label: string; creds?: C }>;
  tools: ToolDef<C>[];
}

/** Helper so provider modules get typed args without repeating generics. */
export function defineTool<S extends Shape, C extends Creds = Creds>(def: {
  name: string;
  description: string;
  input: S;
  readOnly?: boolean;
  destructive?: boolean;
  run(args: z.infer<z.ZodObject<S>>, ctx: ToolContext<C>): Promise<unknown>;
}): ToolDef<C> {
  return def as ToolDef<C>;
}

/** Same as defineTool with the credential type fixed: `const tool = toolFor<MyCreds>()`. */
export function toolFor<C extends Creds>() {
  return <S extends Shape>(def: {
    name: string;
    description: string;
    input: S;
    readOnly?: boolean;
    destructive?: boolean;
    run(args: z.infer<z.ZodObject<S>>, ctx: ToolContext<C>): Promise<unknown>;
  }): ToolDef<C> => def as unknown as ToolDef<C>;
}

/** Thrown for HTTP errors from provider APIs, with the body trimmed for the agent. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

export async function readJson(res: Response, what: string): Promise<any> {
  const text = await res.text();
  let body: any = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // keep text
  }
  if (!res.ok) {
    const detail = typeof body === "string" ? body.slice(0, 500) : JSON.stringify(body).slice(0, 800);
    throw new ApiError(res.status, `${what} failed (HTTP ${res.status}): ${detail}`);
  }
  return body;
}

export function str(v: unknown): string {
  return typeof v === "string" ? v : v == null ? "" : String(v);
}

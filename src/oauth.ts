import { OAuthAuthorizationServer, OAuthResourceServer, type OAuthResourceContext } from "@cloudflare/workers-oauth-provider";
import { userForApiKey } from "./db";
import type { AuthProps, Env } from "./env";
import { handleMcp } from "./mcp";
import { PROVIDERS } from "./providers";

export const SCOPES = ["mcp", "offline_access"];

/** Every MCP endpoint is its own OAuth protected resource: /mcp plus /<provider>/mcp. */
export function resourcePaths(): { path: string; scope: string | null }[] {
  return [{ path: "/mcp", scope: null }, ...PROVIDERS.map((p) => ({ path: `/${p.id}/mcp`, scope: p.id }))];
}

interface OAuthStack {
  as: OAuthAuthorizationServer<Env>;
  resources: { path: string; server: OAuthResourceServer<Env, AuthProps> }[];
}

const stacks = new Map<string, OAuthStack>();

/** Built lazily per origin so `wrangler dev` (http://localhost) and production both work. */
export function oauthStack(env: Env): OAuthStack {
  const issuer = env.PUBLIC_URL.replace(/\/+$/, "");
  let stack = stacks.get(issuer);
  if (stack) return stack;

  const paths = resourcePaths();
  const as = new OAuthAuthorizationServer<Env>({
    issuer,
    resources: paths.map((r) => issuer + r.path),
    defaultResource: `${issuer}/mcp`,
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/oauth/token",
    clientRegistrationEndpoint: "/oauth/register",
    scopesSupported: SCOPES,
    clientIdMetadataDocumentEnabled: true,
    allowPrivateUseRedirectUris: true,
  });

  const resources = paths.map(({ path, scope }) => ({
    path,
    server: new OAuthResourceServer<Env, AuthProps>({
      resourceMetadata: {
        resource: issuer + path,
        authorization_servers: [issuer],
        resource_name: scope ? `CampusLoop MCPs: ${scope}` : "CampusLoop MCPs",
      },
      validateToken: (env2) => async (resource, token) => {
        if (token.startsWith("mcps_")) {
          const user = await userForApiKey(env2, token);
          if (!user) return null;
          return { props: { userId: user.id, email: user.email, via: "api_key" }, audience: resource, scope: ["mcp"], userId: user.id };
        }
        const v = await as.validateToken<AuthProps>(resource, token, env2);
        if (!v) return null;
        return { ...v, props: { ...v.props, via: "oauth" } } as never;
      },
      handler: {
        fetch: (request: Request, env2: Env, ctx: OAuthResourceContext<AuthProps>) => handleMcp(request, env2, ctx, ctx.props, scope),
      },
    }),
  }));

  stack = { as, resources };
  stacks.set(issuer, stack);
  return stack;
}

/** Which resource server (if any) owns a path, including its RFC 9728 metadata path. */
export function resourceFor(stack: OAuthStack, pathname: string): OAuthResourceServer<Env, AuthProps> | null {
  const wk = "/.well-known/oauth-protected-resource";
  const target = pathname.startsWith(wk) ? pathname.slice(wk.length) : pathname;
  const clean = target.replace(/\/+$/, "");
  for (const r of stack.resources) if (clean === r.path) return r.server;
  return null;
}

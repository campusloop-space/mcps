import { bluesky } from "./bluesky";
import { discord, mastodon, telegram } from "./extras";
import { instagram } from "./instagram";
import { linkedin } from "./linkedin";
import { redditProvider } from "./reddit";
import { threadsProvider } from "./threads";
import type { Provider } from "./types";
import { x } from "./x";

export const PROVIDERS: Provider<any>[] = [bluesky, redditProvider, threadsProvider, x, linkedin, instagram, mastodon, telegram, discord];

export const PROVIDER_BY_ID = new Map(PROVIDERS.map((p) => [p.id, p]));

export function getProvider(id: string): Provider<any> | undefined {
  return PROVIDER_BY_ID.get(id);
}

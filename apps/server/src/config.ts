export interface Config {
  fake: boolean;
  port: number;
  /** Set when the game is on the internet: the one address everybody uses. */
  publicUrl: string | null;
  /** The Spotify app every host logs in through. Only on the internet; at home the host pastes it on the TV page. */
  clientId: string | null;
  behindFly: boolean;
  /** Everybody may open a room and play against bots. Never touches Spotify. */
  demo: boolean;
}

const HOME = /^(127\.0\.0\.1|localhost|\[::1\])$/;

function publicOrigin(text: string): string {
  const url = URL.canParse(text) ? new URL(text) : null;
  // Plain http is only for trying it out on this computer: the host's cookie must never travel unencrypted.
  const safe = url && (url.protocol === "https:" || (url.protocol === "http:" && HOME.test(url.hostname)));
  if (!safe || url.pathname !== "/" || url.search || url.username) throw new Error("PUBLIC_URL must be the whole address and nothing after it, like https://game.example.com");
  return url.origin;
}

/** Reads the settings, and refuses to start with real Spotify on the internet until everything that protects it is there. */
export function readConfig(env: NodeJS.ProcessEnv): Config {
  const demo = env.DEMO === "1";
  const fake = demo || env.SPOTIFY === "fake";
  const address = env.PUBLIC_URL || (env.FLY_APP_NAME ? `https://${env.FLY_APP_NAME}.fly.dev` : "");
  const publicUrl = address ? publicOrigin(address) : null;
  const clientId = env.SPOTIFY_CLIENT_ID || null;
  if (clientId && !/^[0-9a-f]{32}$/i.test(clientId)) throw new Error("SPOTIFY_CLIENT_ID must be the 32 letters and numbers from your Spotify app's page.");
  if (!fake && (address || env.NODE_ENV === "production")) {
    const missing = [["PUBLIC_URL", address], ["SPOTIFY_CLIENT_ID", clientId], ["SPOTIFY_TOKEN_KEY", env.SPOTIFY_TOKEN_KEY]].filter(([, v]) => !v).map(([name]) => name);
    if (missing.length) throw new Error(`Real Spotify on a server needs ${missing.join(", ")}. See docs/going-online.md, or use SPOTIFY=fake.`);
  }
  return {
    fake,
    port: Number(env.PORT ?? 3100),
    publicUrl,
    clientId,
    behindFly: Boolean(env.FLY_APP_NAME),
    demo,
  };
}

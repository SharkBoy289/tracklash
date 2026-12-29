import { parsePasswordHash, type PasswordHash } from "./password.ts";

export interface Config {
  fake: boolean;
  port: number;
  /** Set when the game is on the internet: the one address everybody uses. */
  publicUrl: string | null;
  passwordHash: PasswordHash | null;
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
  if (!fake && env.NODE_ENV === "production") {
    const missing = [["PUBLIC_URL", address], ["HOST_PASSWORD_HASH", env.HOST_PASSWORD_HASH], ["SPOTIFY_TOKEN_KEY", env.SPOTIFY_TOKEN_KEY]].filter(([, v]) => !v).map(([name]) => name);
    if (missing.length) throw new Error(`Real Spotify on a server needs ${missing.join(", ")}. See docs/going-online.md, or use SPOTIFY=fake.`);
  }
  return {
    fake,
    port: Number(env.PORT ?? 3100),
    publicUrl: address ? publicOrigin(address) : null,
    passwordHash: env.HOST_PASSWORD_HASH ? parsePasswordHash(env.HOST_PASSWORD_HASH) : null,
    behindFly: Boolean(env.FLY_APP_NAME),
    demo,
  };
}

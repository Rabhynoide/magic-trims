import { describe, expect, it, vi } from "vitest";
import { RelaisGithub } from "../src/relais-github.js";
import { configFromEnv } from "../src/config.js";
import { journalMuet } from "../src/journal.js";

const base = { jeton: "ghp_x", depot: "Rabhynoide/magic-trims", workflow: "discord-forum.yml", ref: "main", intervalleMs: 1000, log: journalMuet };

describe("relais GitHub", () => {
  it("appelle l'API de lancement du workflow avec le jeton", async () => {
    const f = vi.fn(async () => new Response(null, { status: 204 }));
    expect(await new RelaisGithub({ ...base, fetch: f as unknown as typeof fetch }).declencher()).toBe(true);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.github.com/repos/Rabhynoide/magic-trims/actions/workflows/discord-forum.yml/dispatches");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer ghp_x");
    expect(init.body).toBe('{"ref":"main"}');
  });
  it("ne lève pas sur refus ou erreur réseau", async () => {
    const refus = vi.fn(async () => new Response("no", { status: 403 }));
    expect(await new RelaisGithub({ ...base, fetch: refus as unknown as typeof fetch }).declencher()).toBe(false);
    const casse = vi.fn(async () => { throw new Error("réseau"); });
    expect(await new RelaisGithub({ ...base, fetch: casse as unknown as typeof fetch }).declencher()).toBe(false);
  });
  it("config : absent sans jeton, lu avec jeton", () => {
    const env = { DISCORD_CLIENT_ID: "1", DISCORD_CLIENT_SECRET: "s" };
    expect(configFromEnv(env).relaisGithub).toBeUndefined();
    expect(configFromEnv({ ...env, MAGIC_TRIMS_RELAIS_GITHUB_JETON: "t" }).relaisGithub).toEqual({ jeton: "t", depot: "Rabhynoide/magic-trims", intervalleMin: 15 });
  });
});

import { describe, expect, it, vi } from "vitest";
import { compareVersions, MiseAJour, registreGhcr, watchtower, type Declencheur } from "../src/mise-a-jour.js";
import { journalMuet } from "../src/journal.js";
import type { TableInfo } from "../src/tables.js";

const table = (etat: Partial<TableInfo>): TableInfo =>
  ({ id: "t", groupId: "g", creatorId: "c", creatorName: "C", createdAt: 0, connected: 0, started: false, finished: false, players: [], mode: "freeForAll", maxPlayers: 4, ...etat }) as TableInfo;

function montage(tables: TableInfo[], options: { derniere?: string | null; auto?: boolean; echec?: Error } = {}) {
  const lancer = vi.fn<Declencheur["lancer"]>(() => (options.echec ? Promise.reject(options.echec) : new Promise<void>(() => {})));
  const maj = new MiseAJour({
    version: "0.1.10",
    tables: () => tables,
    log: journalMuet,
    source: { derniere: async () => options.derniere ?? "0.1.12" },
    declencheur: { lancer },
    auto: options.auto ?? true,
    examenMs: 10,
  });
  return { maj, lancer };
}

describe("versions", () => {
  it("compare les numéros sans tri alphabétique", () => {
    expect(compareVersions("0.1.10", "0.1.9")).toBeGreaterThan(0);
    expect(compareVersions("0.1.9", "0.1.10")).toBeLessThan(0);
    expect(compareVersions("0.1.9", "0.1.9")).toBe(0);
    expect(compareVersions("dev", "0.1.1")).toBeLessThan(0);
  });
});

describe("mise à jour après les parties", () => {
  it("bloque les nouvelles tables, attend la fin de la partie en cours, puis lance Watchtower", async () => {
    const tables = [table({ started: true, connected: 2 }), table({ id: "u" })];
    const { maj, lancer } = montage(tables);
    expect(maj.creationBloquee).toBeNull();
    await maj.verifier();
    expect(maj.etat()).toMatchObject({ versionDisponible: "0.1.12", nouvelle: true, partiesEnCours: 1 });
    expect(maj.etat().attente?.origine).toBe("auto");
    expect(maj.creationBloquee).toContain("après les parties en cours");
    expect(maj.entreeBloquee).toBe(false);
    expect(lancer).not.toHaveBeenCalled();
    // La partie se termine : le salon vide (« u ») ne retient rien.
    tables[0] = table({ started: true, finished: true, connected: 2 });
    await vi.waitFor(() => expect(lancer).toHaveBeenCalledTimes(1));
    expect(maj.entreeBloquee).toBe(true);
    expect(maj.etat().lancee).toMatchObject({ force: false });
    maj.arreter();
  });

  it("un salon où des joueurs attendent retient aussi la mise à jour", async () => {
    const { maj, lancer } = montage([table({ connected: 1 })]);
    await maj.verifier();
    await new Promise((r) => setTimeout(r, 40));
    expect(lancer).not.toHaveBeenCalled();
    maj.arreter();
  });

  it("ne fait rien seul sans nouvelle version ni en mode manuel", async () => {
    const a = montage([], { derniere: "0.1.10" });
    await a.maj.verifier();
    expect(a.maj.etat()).toMatchObject({ nouvelle: false, attente: null });
    const b = montage([], { auto: false });
    await b.maj.verifier();
    expect(b.maj.etat()).toMatchObject({ nouvelle: true, attente: null });
    expect(b.lancer).not.toHaveBeenCalled();
    // À la main : lancée tout de suite puisqu'aucune partie n'est en cours.
    b.maj.attendreFinParties("admin");
    expect(b.lancer).toHaveBeenCalledTimes(1);
  });

  it("annuler rouvre les tables ; maintenant passe outre les parties", async () => {
    const { maj, lancer } = montage([table({ started: true })], { auto: false });
    maj.attendreFinParties("admin");
    expect(maj.creationBloquee).not.toBeNull();
    maj.annuler();
    expect(maj.creationBloquee).toBeNull();
    maj.maintenant();
    expect(lancer).toHaveBeenCalledTimes(1);
    expect(maj.etat().lancee).toMatchObject({ force: true });
    maj.arreter();
  });

  it("un échec de Watchtower rouvre les tables et reste affiché", async () => {
    const { maj } = montage([], { echec: new Error("Watchtower : réponse 500") });
    await maj.verifier();
    await vi.waitFor(() => expect(maj.etat().derniereErreur).toBe("Watchtower : réponse 500"));
    expect(maj.creationBloquee).toBeNull();
    expect(maj.entreeBloquee).toBe(false);
  });

  it("sans Watchtower, signale seulement la nouvelle version", async () => {
    const maj = new MiseAJour({ version: "0.1.10", tables: () => [], log: journalMuet, source: { derniere: async () => "0.1.11" } });
    await maj.verifier();
    expect(maj.etat()).toMatchObject({ nouvelle: true, attente: null, declencheur: false });
    expect(() => maj.attendreFinParties("admin")).toThrow("Watchtower");
  });

  it("une version « dev » n'est jamais dite en retard", async () => {
    const maj = new MiseAJour({ version: "dev", tables: () => [], log: journalMuet, source: { derniere: async () => "0.1.11" }, declencheur: { lancer: vi.fn() } });
    await maj.verifier();
    expect(maj.etat()).toMatchObject({ nouvelle: false, attente: null });
  });
});

describe("registre GHCR", () => {
  it("prend un jeton avec la clé GitHub, suit les pages et garde la plus haute version 0.1.<n>", async () => {
    const appels: { url: string; auth: string | undefined }[] = [];
    const faux = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      appels.push({ url: u, auth: (init?.headers as Record<string, string>)?.Authorization });
      if (u.includes("/token?")) return Response.json({ token: "jeton-registre" });
      if (u.includes("last=")) return Response.json({ tags: ["0.1.9", "0.1.100", "sha-abc"] });
      return new Response(JSON.stringify({ tags: ["latest", "0.1.12", "0.1.2"] }), { headers: { Link: '</v2/rabhynoide/magic-trims-serveur/tags/list?n=1000&last=0.1.2>; rel="next"' } });
    }) as typeof fetch;
    const source = registreGhcr({ image: "ghcr.io/rabhynoide/magic-trims-serveur", jeton: "ghp_x", fetch: faux });
    expect(await source.derniere()).toBe("0.1.100");
    expect(appels[0]!.url).toBe("https://ghcr.io/token?service=ghcr.io&scope=repository%3Arabhynoide%2Fmagic-trims-serveur%3Apull");
    expect(appels[0]!.auth).toBe(`Basic ${Buffer.from("magic-trims:ghp_x").toString("base64")}`);
    expect(appels[1]!.auth).toBe("Bearer jeton-registre");
    expect(appels[2]!.url).toContain("last=0.1.2");
  });

  it("dit clairement qu'un jeton manque", async () => {
    const faux = (async () => new Response(null, { status: 401 })) as unknown as typeof fetch;
    await expect(registreGhcr({ image: "ghcr.io/a/b", fetch: faux }).derniere()).rejects.toThrow("read:packages");
  });
});

describe("Watchtower", () => {
  it("appelle /v1/update avec le jeton et le nom de l'image sans étiquette", async () => {
    let vu: { url: string; auth: string; methode: string | undefined } | null = null;
    const faux = (async (url: string | URL | Request, init?: RequestInit) => {
      vu = { url: String(url), auth: (init?.headers as Record<string, string>).Authorization!, methode: init?.method };
      // Comme nickfedor/watchtower : POST seulement (GET → 405), 202 en mode asynchrone.
      return init?.method === "POST" ? new Response(null, { status: 202 }) : new Response(null, { status: 405 });
    }) as typeof fetch;
    await watchtower({ url: "http://watchtower:8080/", jeton: "j", image: "ghcr.io/a/b:latest", fetch: faux }).lancer();
    expect(vu).toEqual({ url: "http://watchtower:8080/v1/update?image=ghcr.io%2Fa%2Fb&async=true", auth: "Bearer j", methode: "POST" });
    const refus = (async () => new Response(null, { status: 401 })) as unknown as typeof fetch;
    await expect(watchtower({ url: "http://w:8080", jeton: "j", image: "ghcr.io/a/b", fetch: refus }).lancer()).rejects.toThrow("jeton");
  });
});

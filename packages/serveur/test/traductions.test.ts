import { afterEach, describe, expect, it } from "vitest";
import { CentralStore, nodeSql } from "@magic-trims/central";
import type { CardData, LocalizedCard } from "@magic-trims/core";
import { journalMuet } from "../src/journal.js";
import { TraductionsDeFond, scryfallDeFond, type SourceCartes } from "../src/traductions.js";

const stores: { close(): void }[] = [];
afterEach(() => stores.splice(0).forEach((s) => s.close()));

function nouveauStore() {
  const sql = nodeSql(":memory:");
  stores.push(sql);
  return new CentralStore(sql);
}

const carte = (id: string) => ({ id, oracleId: `o-${id}`, set: "c21", collectorNumber: id.replace(/\D/g, "") || "1" }) as CardData;
const fr = (name: string): LocalizedCard => ({ lang: "fr", name });

/** Faux Scryfall : « sans-fr-… » n'existe pas en français, « panne » échoue. */
function fauxScryfall() {
  const appels = { resoudre: [] as string[][], localiser: [] as string[][] };
  let panne = false;
  const source: SourceCartes = {
    async resoudre(lignes) {
      if (panne) throw new Error("Scryfall injoignable");
      appels.resoudre.push(lignes);
      return lignes.map((l) => carte(l.replace(/^\d+ /, "")));
    },
    async localiser(cartes, langue) {
      if (panne) throw new Error("Scryfall injoignable");
      appels.localiser.push(cartes.map((c) => c.id));
      return new Map(cartes.map((c) => [c.id, c.id.startsWith("sans-fr") ? null : fr(`${langue}-${c.id}`)]));
    },
  };
  return { source, appels, tomber: (p: boolean) => (panne = p) };
}

describe("tâche de fond des traductions", () => {
  it("résout les préconstruits puis traduit tout le catalogue, lot par lot, et s'arrête au repos", async () => {
    const store = nouveauStore();
    const { source, appels } = fauxScryfall();
    const tache = new TraductionsDeFond({
      store,
      source,
      log: journalMuet,
      langues: ["fr"],
      lot: 2,
      precons: { signature: "v1", decks: [{ id: "p1", lines: ["1 a", "1 b", "1 sans-fr-c"] }, { id: "p2", lines: ["1 b", "1 d"] }] },
    });
    const etapes: string[] = [];
    for (let i = 0; i < 20; i++) {
      const e = await tache.etape();
      etapes.push(e);
      if (e === "repos") break;
    }
    expect(etapes.at(-1)).toBe("repos");
    // 2 préconstruits + 2 lots de traductions (4 cartes uniques : a, b, sans-fr-c, d).
    expect(etapes.filter((e) => e === "travail")).toHaveLength(4);
    expect(appels.localiser.map((l) => l.length)).toEqual([2, 2]);
    expect(store.translations.stats("fr")).toEqual({ catalog: 4, translated: 3, none: 1, pending: 0 });
    const page = store.translations.list("fr", 0);
    expect(page.cards.a).toEqual(fr("fr-a"));
    expect(page.cards["sans-fr-c"]).toBeNull();
    // Rien à refaire tant que la liste ne change pas ; on ne redemande rien à Scryfall.
    const avant = appels.localiser.length;
    expect(await tache.etape()).toBe("repos");
    expect(appels.localiser).toHaveLength(avant);
  });

  it("décrit son avancement (préconstruits, langues, pannes) pour l'administration", async () => {
    const store = nouveauStore();
    const f = fauxScryfall();
    const tache = new TraductionsDeFond({ store, source: f.source, log: journalMuet, langues: ["fr"], precons: { signature: "v1", decks: [{ id: "p1", lines: ["1 a"] }, { id: "p2", lines: ["1 sans-fr-b"] }] } });
    expect(tache.etat()).toMatchObject({ precons: { faits: 0, total: 2 }, langues: [{ langue: "fr", catalog: 0 }] });
    await tache.etape();
    await tache.etape();
    expect(tache.etat()).toMatchObject({ precons: { faits: 2, total: 2 }, langues: [{ langue: "fr", catalog: 2, pending: 2 }] });
    while ((await tache.etape()) === "travail");
    expect(tache.etat().langues[0]).toMatchObject({ translated: 1, none: 1, pending: 0 });
    // Les cartes sans version sont listées avec leur nom (rempli par la résolution des préconstruits).
    expect(store.translations.listMissing("fr").cards).toMatchObject([{ id: "sans-fr-b", status: "none" }]);
  });

  it("reprend où elle s'était arrêtée après un redémarrage (base conservée)", async () => {
    const store = nouveauStore();
    const f = fauxScryfall();
    const options = { store, source: f.source, log: journalMuet, langues: ["fr"], precons: { signature: "v1", decks: [{ id: "p1", lines: ["1 a"] }, { id: "p2", lines: ["1 b"] }] } };
    await new TraductionsDeFond(options).etape(); // préconstruit 1
    const apres = new TraductionsDeFond(options); // « redémarrage »
    await apres.etape(); // préconstruit 2, pas de nouveau passage sur le 1
    expect(f.appels.resoudre.map((l) => l[0])).toEqual(["1 a", "1 b"]);
    // Une nouvelle liste de préconstruits (autre signature) est relue.
    const nouvelle = new TraductionsDeFond({ ...options, precons: { signature: "v2", decks: [{ id: "p1", lines: ["1 e"] }] } });
    await nouvelle.etape();
    expect(f.appels.resoudre.at(-1)).toEqual(["1 e"]);
  });

  it("complète le nom anglais des cartes du catalogue qui n'en avaient pas (ajoutées avant la colonne name)", async () => {
    const store = nouveauStore();
    const f = fauxScryfall();
    const source: SourceCartes = { ...f.source, resoudre: async (l) => (await f.source.resoudre(l)).map((c) => ({ ...c, name: "Nom " + c.id }) as CardData) };
    // Carte déjà au catalogue sans nom, préconstruits déjà « vus » avec l'ancienne signature.
    store.translations.addToCatalog([{ id: "ancien-id", oracleId: "o-a", set: "c21", collectorNumber: "1" }], "precon"); // autre id, même édition et numéro
    store.setMeta("traductions_precons", "v1|1");
    const tache = new TraductionsDeFond({ store, source, log: journalMuet, langues: ["fr"], precons: { signature: "v1", decks: [{ id: "p1", lines: ["1 a"] }] } });
    expect(store.translations.listMissing("fr").cards.find((c) => c.id === "ancien-id")?.name).toBeNull();
    await tache.etape();
    expect(store.translations.listMissing("fr").cards.find((c) => c.id === "ancien-id")?.name).toBe("Nom a");
  });

  it("prend les cartes des decks de joueurs et les langues demandées par les applis", async () => {
    const store = nouveauStore();
    const f = fauxScryfall();
    const tache = new TraductionsDeFond({ store, source: f.source, log: journalMuet, langues: ["fr"] });
    const groupe = store.createGroup("G", { guildId: "G1" });
    expect(groupe.id).toBeTruthy();
    store.translations.addToCatalog([carte("x1")], "deck");
    store.noteCardLang("de");
    store.noteCardLang("en");
    expect(tache.langues()).toEqual(["fr", "de"]);
    while ((await tache.etape()) === "travail");
    expect(store.translations.list("de", 0).cards.x1).toEqual(fr("de-x1"));
    expect(store.translations.list("fr", 0).cards.x1).toEqual(fr("fr-x1"));
  });

  it("revérifie les cartes sans traduction après le délai, et ne perd rien quand Scryfall est en panne", async () => {
    const store = nouveauStore();
    const f = fauxScryfall();
    let t = 1_000_000;
    const tache = new TraductionsDeFond({ store, source: f.source, log: journalMuet, langues: ["fr"], reverifierApresMs: 1000, maintenant: () => t });
    store.translations.addToCatalog([carte("sans-fr-1"), carte("b")], "deck");
    f.tomber(true);
    await expect(tache.etape()).rejects.toThrow(/injoignable/);
    expect(store.translations.stats("fr").pending).toBe(2);
    f.tomber(false);
    while ((await tache.etape()) === "travail");
    expect(store.translations.stats("fr")).toMatchObject({ translated: 1, none: 1, pending: 0 });
    expect(f.appels.localiser).toHaveLength(1);
    t += 2000;
    expect(await tache.etape()).toBe("travail");
    expect(f.appels.localiser.at(-1)).toEqual(["sans-fr-1"]);
  });

  it("ne reste pas bloquée sur un lot que Scryfall refuse : cherche carte par carte et ignore la carte refusée", async () => {
    const store = nouveauStore();
    const f = fauxScryfall();
    const refus = Object.assign(new Error("Scryfall (400) : requête invalide"), { status: 400 });
    const source: SourceCartes = {
      ...f.source,
      async localiser(cartes, langue) {
        if (cartes.some((c) => c.id === "mauvaise")) throw refus;
        return f.source.localiser(cartes, langue);
      },
    };
    store.translations.addToCatalog([carte("a"), carte("mauvaise"), carte("b")], "deck");
    const tache = new TraductionsDeFond({ store, source, log: journalMuet, langues: ["fr"], lot: 3 });
    while ((await tache.etape()) === "travail");
    expect(store.translations.stats("fr")).toEqual({ catalog: 3, translated: 2, none: 1, pending: 0 });
    expect(store.translations.list("fr", 0).cards.mauvaise).toBeNull();
  });

  it("réessaie plus tard (sans rien noter) quand Scryfall limite ou tombe en panne", async () => {
    const store = nouveauStore();
    const f = fauxScryfall();
    const source: SourceCartes = { ...f.source, localiser: async () => { throw Object.assign(new Error("Scryfall (429)"), { status: 429 }); } };
    store.translations.addToCatalog([carte("a")], "deck");
    await expect(new TraductionsDeFond({ store, source, log: journalMuet, langues: ["fr"] }).etape()).rejects.toThrow(/429/);
    expect(store.translations.stats("fr").pending).toBe(1);
  });

  it("boucle en tâche de fond et s'arrête proprement", async () => {
    const store = nouveauStore();
    const f = fauxScryfall();
    store.translations.addToCatalog([carte("a")], "deck");
    const tache = new TraductionsDeFond({ store, source: f.source, log: journalMuet, langues: ["fr"], reposMs: 60_000 });
    tache.demarrer();
    for (let i = 0; i < 50 && store.translations.stats("fr").pending > 0; i++) await new Promise((r) => setTimeout(r, 10));
    expect(store.translations.stats("fr").pending).toBe(0);
    await tache.arreter();
  });
});

describe("client Scryfall de la tâche de fond", () => {
  it("espace ses requêtes (pas plus de 2 par seconde) et s'annonce avec un User-Agent", async () => {
    const requetes: { url: string; at: number; headers: Record<string, string> }[] = [];
    const reponse = (data: unknown[]) => new Response(JSON.stringify({ data, has_more: false }), { status: 200 });
    const source = scryfallDeFond("1.2.3", (async (url: string, init?: RequestInit) => {
      requetes.push({ url: String(url), at: Date.now(), headers: init?.headers as Record<string, string> });
      return reponse([]);
    }) as typeof fetch);
    const res = await source.localiser([carte("a"), carte("b")], "fr");
    expect(res.get("a")).toBeNull();
    expect(requetes.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < requetes.length; i++) expect(requetes[i]!.at - requetes[i - 1]!.at).toBeGreaterThanOrEqual(550);
    expect(requetes[0]!.headers["User-Agent"]).toBe("MagicTrimsServeur/1.2.3");
    expect(requetes[0]!.headers.Accept).toBe("application/json");
  });
});

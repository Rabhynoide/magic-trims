import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardData, GameView, LocalizedCard } from "@magic-trims/core";

/** Stockage simulé : la langue et la connexion au serveur central sont réglables par test. */
const stockage = vi.hoisted(() => ({
  lang: "fr",
  central: null as { url: string; token: string } | null,
  setCardLang: vi.fn(),
}));
vi.mock("../src/renderer/src/storage", () => ({
  storage: {
    getCardLang: () => stockage.lang,
    setCardLang: (l: string) => stockage.setCardLang(l),
    getCentral: () => stockage.central,
  },
}));

const carte = (id: string): CardData => ({ id, oracleId: `o-${id}`, set: "xyz", collectorNumber: "1", name: id }) as unknown as CardData;
const fr = (name: string): LocalizedCard => ({ lang: "fr", name });
const vue = (...ids: string[]): GameView => ({ cardData: Object.fromEntries(ids.map((i) => [i, carte(i)])) }) as unknown as GameView;

/** Faux pont Electron (`window.magic`) : Scryfall est simulé par `localizeCards`. */
function poserPont(localizeCards: (cards: { id: string }[], lang: string) => Promise<Record<string, LocalizedCard | null>>) {
  const magic = {
    localizeCards: vi.fn(localizeCards),
    storeLocalizedCards: vi.fn(async () => undefined),
    central: {
      syncTranslations: vi.fn(async () => ({ ok: true })),
      uploadTranslations: vi.fn(async () => undefined),
    },
  };
  (globalThis as { window?: unknown }).window = { magic };
  return magic;
}

async function neuf() {
  vi.resetModules();
  return (await import("../src/renderer/src/localization")).localizer;
}

describe("localizer : traduction des cartes", () => {
  // Le premier import compile tout le moteur (plusieurs secondes) : fait ici, il ne compte pas dans le délai du premier test.
  beforeAll(async () => {
    await import("../src/renderer/src/localization");
  }, 60_000);
  beforeEach(() => {
    vi.useFakeTimers();
    stockage.lang = "fr";
    stockage.central = null;
    stockage.setCardLang.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    delete (globalThis as { window?: unknown }).window;
  });

  it("en anglais ou sans pont Electron : la vue est rendue telle quelle, sans requête", async () => {
    const magic = poserPont(async () => ({}));
    const v = vue("a");
    stockage.lang = "en";
    expect((await neuf()).apply(v)).toBe(v);
    stockage.lang = "fr";
    delete (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {};
    expect((await neuf()).apply(v)).toBe(v);
    await vi.advanceTimersByTimeAsync(100);
    expect(magic.localizeCards).not.toHaveBeenCalled();
  });

  it("apply met les cartes inconnues en file, les redemande une seule fois, puis applique la traduction", async () => {
    const magic = poserPont(async (cards) => Object.fromEntries(cards.map((c) => [c.id, fr(`FR-${c.id}`)])));
    const l = await neuf();
    const v = vue("a", "b");
    const notifie = vi.fn();
    l.subscribe(notifie);
    expect(l.apply(v).cardData.a!.localized).toBeUndefined();
    l.apply(v); // deuxième lecture : pas de nouvelle demande
    await vi.advanceTimersByTimeAsync(100);
    expect(magic.localizeCards).toHaveBeenCalledTimes(1);
    expect(magic.localizeCards.mock.calls[0]![0].map((c) => c.id)).toEqual(["a", "b"]);
    expect(magic.localizeCards.mock.calls[0]![1]).toBe("fr");
    expect(notifie).toHaveBeenCalled();
    expect(l.apply(v).cardData.a!.localized?.name).toBe("FR-a");
  });

  it("apply rend le même objet tant que ni la vue ni les traductions ne changent", async () => {
    poserPont(async () => ({}));
    const l = await neuf();
    const v = vue("a");
    const r = l.apply(v);
    expect(l.apply(v)).toBe(r);
  });

  it("une carte sans traduction (null) reste en anglais et n'est pas redemandée", async () => {
    const magic = poserPont(async (cards) => Object.fromEntries(cards.map((c) => [c.id, null])));
    const l = await neuf();
    const v = vue("a");
    l.apply(v);
    await vi.advanceTimersByTimeAsync(100);
    expect(l.apply(v).cardData.a!.localized).toBeUndefined();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(magic.localizeCards).toHaveBeenCalledTimes(1);
  });

  it("absente de la réponse (Scryfall injoignable) : redemandée plus tard, avec une attente qui grandit", async () => {
    const magic = poserPont(async () => ({}));
    const l = await neuf();
    const v = vue("a");
    l.apply(v);
    await vi.advanceTimersByTimeAsync(100);
    expect(magic.localizeCards).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(14_000);
    l.apply(v);
    expect(magic.localizeCards).toHaveBeenCalledTimes(1); // pas avant 15 s
    await vi.advanceTimersByTimeAsync(2_000);
    l.apply(v); // le délai écoulé : la carte est de nouveau demandée
    await vi.advanceTimersByTimeAsync(100);
    expect(magic.localizeCards).toHaveBeenCalledTimes(2);
  });

  it("une erreur du pont n'échappe pas : avertissement, puis nouvelle tentative", async () => {
    const avert = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let appels = 0;
    const magic = poserPont(async (cards) => {
      if (++appels === 1) throw new Error("réseau");
      return Object.fromEntries(cards.map((c) => [c.id, fr("ok")]));
    });
    const l = await neuf();
    const v = vue("a");
    l.apply(v);
    await vi.advanceTimersByTimeAsync(100);
    expect(avert).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(16_000);
    l.apply(v);
    await vi.advanceTimersByTimeAsync(100);
    expect(magic.localizeCards).toHaveBeenCalledTimes(2);
    expect(l.apply(v).cardData.a!.localized?.name).toBe("ok");
    avert.mockRestore();
  });

  it("les cartes sont demandées par morceaux de 30", async () => {
    const magic = poserPont(async (cards) => Object.fromEntries(cards.map((c) => [c.id, fr(c.id)])));
    const l = await neuf();
    l.apply(vue(...Array.from({ length: 65 }, (_, i) => `c${i}`)));
    await vi.advanceTimersByTimeAsync(100);
    expect(magic.localizeCards.mock.calls.map((c) => c[0].length)).toEqual([30, 30, 5]);
  });

  it("les traductions trouvées sont partagées (autres joueurs) et envoyées au serveur central", async () => {
    stockage.central = { url: "http://srv", token: "t" };
    const magic = poserPont(async (cards) => Object.fromEntries(cards.map((c) => [c.id, fr(c.id)])));
    const l = await neuf();
    const partage = vi.fn();
    l.setSharer(partage);
    l.apply(vue("a"));
    await vi.advanceTimersByTimeAsync(100);
    expect(partage).toHaveBeenCalledWith("fr", { a: fr("a") });
    expect(magic.central.uploadTranslations).toHaveBeenCalledTimes(1);
    expect(magic.central.uploadTranslations.mock.calls[0]![2]).toEqual({ a: fr("a") });
  });

  it("receive : garde la traduction d'un autre joueur, sans écraser une vraie par « pas de traduction »", async () => {
    const magic = poserPont(async () => ({}));
    const l = await neuf();
    const v = vue("a");
    l.receive("fr", { a: fr("reçu") });
    expect(magic.storeLocalizedCards).toHaveBeenCalledWith("fr", { a: fr("reçu") });
    expect(l.apply(v).cardData.a!.localized?.name).toBe("reçu");
    l.receive("fr", { a: null });
    expect(l.apply(v).cardData.a!.localized?.name).toBe("reçu");
    await vi.advanceTimersByTimeAsync(100);
    expect(magic.localizeCards).not.toHaveBeenCalled(); // déjà connue : jamais demandée à Scryfall
  });

  it("receive dans une autre langue : stockée sur le PC mais pas utilisée", async () => {
    const magic = poserPont(async () => ({}));
    const l = await neuf();
    const v0 = l.version;
    l.receive("de", { a: { lang: "de", name: "Karte" } });
    expect(magic.storeLocalizedCards).toHaveBeenCalledWith("de", expect.anything());
    expect(l.version).toBe(v0);
  });

  it("setLang vide les traductions, prévient les abonnés et mémorise la langue (rien si inchangée)", async () => {
    poserPont(async (cards) => Object.fromEntries(cards.map((c) => [c.id, fr(c.id)])));
    const l = await neuf();
    l.receive("fr", { a: fr("a") });
    const notifie = vi.fn();
    const desabonner = l.subscribe(notifie);
    l.setLang("fr");
    expect(notifie).not.toHaveBeenCalled();
    l.setLang("de");
    expect(stockage.setCardLang).toHaveBeenCalledWith("de");
    expect(notifie).toHaveBeenCalledTimes(1);
    expect(l.card(carte("a")).localized).toBeUndefined();
    desabonner();
    l.setLang("en");
    expect(notifie).toHaveBeenCalledTimes(1);
  });

  it("card : traduit une carte hors partie une fois la traduction connue", async () => {
    poserPont(async (cards) => Object.fromEntries(cards.map((c) => [c.id, fr(`FR-${c.id}`)])));
    const l = await neuf();
    expect(l.card(carte("z")).localized).toBeUndefined();
    await vi.advanceTimersByTimeAsync(100);
    expect(l.card(carte("z")).localized?.name).toBe("FR-z");
  });

  it("cacheDecks : compte traduites, anglaises et manquantes, et signale l'avancement", async () => {
    poserPont(async () => ({ a: fr("A"), b: null }));
    const l = await neuf();
    const deck = { commanders: [carte("a")], cards: [{ card: carte("b") }, { card: carte("c") }, { card: carte("a") }] } as never;
    const progres = vi.fn();
    const r = await l.cacheDecks([deck], progres);
    expect(r).toEqual({ total: 3, translated: 1, english: 1, missing: 1 });
    expect(progres).toHaveBeenLastCalledWith(3, 3);
    expect(l.card(carte("a")).localized?.name).toBe("A");
  });

  it("cacheDecks en anglais : ne fait rien", async () => {
    const magic = poserPont(async () => ({}));
    stockage.lang = "en";
    const l = await neuf();
    const r = await l.cacheDecks([{ commanders: [], cards: [{ card: carte("a") }] } as never], vi.fn());
    expect(r).toEqual({ total: 1, translated: 0, english: 0, missing: 0 });
    expect(magic.localizeCards).not.toHaveBeenCalled();
  });

  it("syncFromServer : sans serveur ou en anglais, rien ; sinon une seule synchronisation à la fois, et saute si récente", async () => {
    const magic = poserPont(async () => ({}));
    const l = await neuf();
    await l.syncFromServer();
    expect(magic.central.syncTranslations).not.toHaveBeenCalled();
    stockage.central = { url: "http://srv", token: "t" };
    await Promise.all([l.syncFromServer(), l.syncFromServer()]);
    expect(magic.central.syncTranslations).toHaveBeenCalledTimes(1);
    expect(magic.central.syncTranslations).toHaveBeenCalledWith({ url: "http://srv", token: "t" }, "fr");
    await l.syncFromServer({ minAgeMs: 60_000 });
    expect(magic.central.syncTranslations).toHaveBeenCalledTimes(1);
    await l.syncFromServer();
    expect(magic.central.syncTranslations).toHaveBeenCalledTimes(2);
  });

  it("syncFromServer : une traduction corrigée sur le serveur remplace celle déjà en mémoire", async () => {
    const magic = poserPont(async (cards) => Object.fromEntries(cards.map((c) => [c.id, fr(c.id)])));
    stockage.central = { url: "http://srv", token: "t" };
    const l = await neuf();
    const carte = { id: "a" } as unknown as Parameters<typeof l.card>[0];
    l.card(carte);
    await vi.advanceTimersByTimeAsync(100);
    const avant = l.version;
    magic.central.syncTranslations.mockResolvedValueOnce({ ok: true, value: { received: 1, pending: 0, updated: { a: { lang: "fr", name: "Corrigée" }, b: null } } } as never);
    await l.syncFromServer();
    expect(l.card(carte).localized?.name).toBe("Corrigée");
    expect(l.version).toBeGreaterThan(avant);
  });

  it("syncFromServer : un échec du serveur n'échoue pas (avertissement seulement)", async () => {
    const avert = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const magic = poserPont(async () => ({}));
    magic.central.syncTranslations.mockRejectedValueOnce(new Error("hors ligne"));
    stockage.central = { url: "http://srv", token: "t" };
    const l = await neuf();
    await expect(l.syncFromServer()).resolves.toBeUndefined();
    expect(avert).toHaveBeenCalled();
    avert.mockRestore();
  });

  it("shareDeck : partage tout de suite les traductions connues et met les autres en file", async () => {
    const magic = poserPont(async (cards) => Object.fromEntries(cards.map((c) => [c.id, fr(c.id)])));
    const l = await neuf();
    const partage = vi.fn();
    l.setSharer(partage);
    l.receive("fr", { a: fr("a") });
    l.shareDeck({ commanders: [carte("a")], cards: [{ card: carte("b") }] } as never);
    expect(partage).toHaveBeenCalledWith("fr", { a: fr("a") });
    await vi.advanceTimersByTimeAsync(100);
    expect(magic.localizeCards.mock.calls[0]![0].map((c) => c.id)).toEqual(["b"]);
  });

  it("traduireNoms : les noms anglais d'un message sur un deck passent dans la langue du joueur", async () => {
    poserPont(async () => ({}));
    const l = await neuf();
    const { traduireNoms } = await import("../src/renderer/src/localization");
    const deck = { commanders: [carte("Fire (Lord)")], cards: [{ card: carte("Fire") }, { card: carte("Sol Ring") }, { card: carte("Opt") }] } as never;
    l.receive("fr", { "Fire (Lord)": fr("Seigneur du feu"), Fire: fr("Feu"), Opt: fr("Choix") });
    expect(traduireNoms(deck, "Fire (Lord), Fire, Sol Ring")).toBe("Seigneur du feu, Feu, Sol Ring");
    expect(traduireNoms(deck, "Fire est présent en 2 exemplaires.")).toBe("Feu est présent en 2 exemplaires.");
    // Pas au milieu d'un mot.
    expect(traduireNoms(deck, "Options, Opt")).toBe("Options, Choix");
  });
});

import { describe, expect, it } from "vitest";
import { applyLocalization, ScryfallClient, toCardData, type ScryfallCard } from "../src/deck/scryfall.js";
import type { CardData } from "../src/types.js";

const solRingEn: ScryfallCard = {
  id: "sol-en",
  oracle_id: "o-sol",
  name: "Sol Ring",
  type_line: "Artifact",
  set: "c21",
  collector_number: "263",
};

const frenchPrints: ScryfallCard[] = [
  {
    id: "sol-fr-c21",
    oracle_id: "o-sol",
    lang: "fr",
    name: "Sol Ring",
    printed_name: "Anneau solaire",
    printed_type_line: "Artefact",
    printed_text: "{T} : Ajoutez {C}{C}.",
    set: "c21",
    collector_number: "263",
    image_uris: { small: "fr-s", normal: "fr-n", large: "fr-l" },
  },
  {
    id: "delver-fr",
    oracle_id: "o-delver",
    lang: "fr",
    name: "Delver of Secrets // Insectile Aberration",
    set: "isd",
    collector_number: "51",
    card_faces: [
      { name: "Delver of Secrets", printed_name: "Fouineur des secrets", image_uris: { small: "a", normal: "b", large: "c" } },
      { name: "Insectile Aberration", printed_name: "Aberration insectile", image_uris: { small: "d", normal: "e", large: "f" } },
    ],
  },
];

function fakeScryfall() {
  const queries: string[] = [];
  const fetch = async (url: string) => {
    const q = decodeURIComponent(/q=([^&]*)/.exec(url)![1]!);
    queries.push(q);
    const exact = url.includes("unique=prints");
    const data = frenchPrints.filter((card) => {
      if (!q.includes(`oracleid:${card.oracle_id}`)) return false;
      return !exact || q.includes(`oracleid:${card.oracle_id} set:${card.set} cn:${card.collector_number})`);
    });
    return data.length
      ? new Response(JSON.stringify({ data }))
      : new Response(JSON.stringify({ details: "aucune carte" }), { status: 404 });
  };
  return { client: new ScryfallClient({ fetch, delayMs: 0 }), queries };
}

describe("cartes traduites", () => {
  it("n'envoie jamais de requête cassée pour un numéro de collection sans caractère simple (« ★ »)", async () => {
    const { client, queries } = fakeScryfall();
    const result = await client.localize(
      [
        { id: "etoile", oracleId: "o-sol", set: "c21", collectorNumber: "★" },
        { id: "sans-oracle", oracleId: "", set: "c21", collectorNumber: "1" },
        { id: "mixte", oracleId: "o-sol", set: "c21", collectorNumber: "12★" },
      ],
      "fr",
    );
    for (const q of queries) {
      expect(q).not.toMatch(/cn:[\s)]/);
      expect(q).not.toMatch(/oracleid:[\s)]/);
      expect(q.split("(").length).toBe(q.split(")").length);
    }
    // Pas de recherche de la même impression : on prend la traduction d'une autre impression.
    expect(result.get("etoile")).toMatchObject({ name: "Anneau solaire" });
    expect(result.get("mixte")).toMatchObject({ name: "Anneau solaire" });
    expect(result.get("sans-oracle")).toBeNull();
  });

  it("prend la même impression dans la langue voulue, sinon une autre, sinon rien", async () => {
    const { client, queries } = fakeScryfall();
    const cards = [
      toCardData(solRingEn),
      { id: "delver-en", oracleId: "o-delver", set: "mid", collectorNumber: "999" },
      { id: "nope", oracleId: "o-inconnue", set: "xyz", collectorNumber: "1" },
    ];
    const result = await client.localize(cards, "fr");

    expect(result.get("sol-en")).toMatchObject({
      lang: "fr",
      name: "Anneau solaire",
      typeLine: "Artefact",
      oracleText: "{T} : Ajoutez {C}{C}.",
      image: { normal: "fr-n" },
    });
    // Pas d'impression française dans cette édition : on prend une autre.
    expect(result.get("delver-en")).toMatchObject({
      name: "Fouineur des secrets // Aberration insectile",
      faces: [{ name: "Fouineur des secrets" }, { name: "Aberration insectile", image: { normal: "e" } }],
    });
    // Jamais imprimée en français : on garde l'anglais.
    expect(result.get("nope")).toBeNull();

    expect(queries).toHaveLength(2);
    expect(queries[0]).toContain("lang:fr");
  });

  it("écarte une impression traduite sans texte imprimé (#32)", async () => {
    const artist = (id: string, set: string, cn: string, printedText?: string): ScryfallCard => ({
      id,
      oracle_id: "o-artist",
      lang: "fr",
      name: "Blood Artist",
      printed_name: "Artiste de sang",
      type_line: "Creature — Vampire",
      oracle_text: "Whenever Blood Artist or another creature dies, target player loses 1 life and you gain 1 life.",
      ...(printedText ? { printed_text: printedText } : {}),
      set,
      collector_number: cn,
    });
    const horn = (id: string, set: string, cn: string): ScryfallCard => ({
      id,
      oracle_id: "o-horn",
      lang: "fr",
      name: "Horn of Greed",
      printed_name: "Corne de la cupidité",
      type_line: "Artifact",
      oracle_text: "Whenever a player plays a land, that player draws a card.",
      set,
      collector_number: cn,
    });
    const forest: ScryfallCard = {
      id: "forest-fr",
      oracle_id: "o-forest",
      lang: "fr",
      name: "Forest",
      printed_name: "Forêt",
      type_line: "Basic Land — Forest",
      oracle_text: "({T}: Add {G}.)",
      set: "m10",
      collector_number: "246",
    };
    // L'impression exacte (avr) et celle que Scryfall retient par carte
    // (c13) n'ont pas de texte ; seule une autre (2x2) est complète.
    const prints = [
      artist("artist-avr", "avr", "86"),
      artist("artist-c13", "c13", "1"),
      artist("artist-2x2", "2x2", "70", "Chaque fois que l'Artiste de sang ou une autre créature meurt…"),
      horn("horn-ath", "ath", "72"),
      horn("horn-str", "str", "301"),
      forest,
    ];
    const queries: string[] = [];
    const fetch = async (url: string) => {
      const q = decodeURIComponent(/q=([^&]*)/.exec(url)![1]!);
      queries.push(q);
      let data: ScryfallCard[];
      if (q.includes(" set:")) {
        data = prints.filter((c) => q.includes(`oracleid:${c.oracle_id} set:${c.set} cn:${c.collector_number})`));
      } else {
        const matching = prints.filter((c) => q.includes(`oracleid:${c.oracle_id}`));
        // unique=cards : une seule impression par carte, la dernière ici.
        data = url.includes("unique=cards")
          ? matching.filter((c) => c === matching.filter((m) => m.oracle_id === c.oracle_id).at(-1))
          : matching;
      }
      return data.length
        ? new Response(JSON.stringify({ data }))
        : new Response(JSON.stringify({ details: "aucune carte" }), { status: 404 });
    };
    const client = new ScryfallClient({ fetch, delayMs: 0 });
    const result = await client.localize(
      [
        { id: "artist-en", oracleId: "o-artist", set: "avr", collectorNumber: "86" },
        { id: "horn-en", oracleId: "o-horn", set: "ath", collectorNumber: "72" },
        { id: "forest-en", oracleId: "o-forest", set: "m10", collectorNumber: "246" },
      ],
      "fr",
    );

    // Une autre impression française complète.
    expect(result.get("artist-en")).toMatchObject({
      name: "Artiste de sang",
      oracleText: "Chaque fois que l'Artiste de sang ou une autre créature meurt…",
    });
    // Aucune impression française complète : on garde l'anglais.
    expect(result.get("horn-en")).toBeNull();
    // Un terrain de base sans texte de rappel imprimé reste traduit.
    expect(result.get("forest-en")).toMatchObject({ name: "Forêt" });
    expect(queries).toHaveLength(3);
  });

  it("ajoute la traduction sans toucher aux champs anglais", () => {
    const card = toCardData(solRingEn);
    const localized = applyLocalization(card, { lang: "fr", name: "Anneau solaire", typeLine: "Artefact" });
    expect(localized.name).toBe("Sol Ring");
    expect(localized.typeLine).toBe("Artifact");
    expect(localized.localized?.name).toBe("Anneau solaire");
    expect(applyLocalization(card, null)).toBe(card);
  });

  it("refuse une langue mal formée", async () => {
    const { client } = fakeScryfall();
    await expect(client.localize([], "fr) or (x")).rejects.toThrow();
  });
});

describe("limitation de débit Scryfall", () => {
  const ok = () => new Response(JSON.stringify({ data: [] }));

  it("attend Retry-After après un 429 puis réessaie", async () => {
    const sleeps: number[] = [];
    let n = 0;
    const fetch = async () =>
      ++n === 1 ? new Response("{}", { status: 429, headers: { "Retry-After": "7" } }) : ok();
    const client = new ScryfallClient({ fetch, delayMs: 0, sleep: async (ms) => void sleeps.push(ms) });
    await client.search("t:plane");
    expect(n).toBe(2);
    expect(sleeps).toContain(7000);
  });

  it("attend 60 s sans Retry-After et abandonne après les tentatives permises", async () => {
    const sleeps: number[] = [];
    let n = 0;
    const fetch = async () => (n++, new Response(JSON.stringify({ details: "lent" }), { status: 429 }));
    const client = new ScryfallClient({ fetch, delayMs: 0, maxRetries: 1, sleep: async (ms) => void sleeps.push(ms) });
    await expect(client.search("x")).rejects.toMatchObject({ status: 429 });
    expect(n).toBe(2);
    expect(sleeps).toEqual([60000]);
  });

  it("annonce la pause à celui qui attend une recherche, pas pour une traduction de fond", async () => {
    const pauses: number[] = [];
    let n = 0;
    const fetch = async () => (++n === 1 ? new Response("{}", { status: 429, headers: { "Retry-After": "7" } }) : ok());
    let reprendre = () => {};
    const client = new ScryfallClient({ fetch, delayMs: 0, sleep: () => new Promise((r) => (reprendre = r)), onPause: (ms) => pauses.push(ms) });
    const fond = client.localize([{ id: "a", oracleId: "a", name: "A" } as CardData], "fr");
    await new Promise((r) => setTimeout(r, 5));
    expect(pauses).toEqual([]);
    const recherche = client.search("x");
    expect(pauses).toHaveLength(1);
    expect(pauses[0]).toBeGreaterThan(6000);
    reprendre();
    await Promise.all([fond, recherche]);
  });

  it("ne lance jamais deux requêtes en même temps", async () => {
    let active = 0;
    let peak = 0;
    const fetch = async () => {
      peak = Math.max(peak, ++active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return ok();
    };
    const client = new ScryfallClient({ fetch, delayMs: 0 });
    await Promise.all([client.search("a"), client.search("b"), client.search("c")]);
    expect(peak).toBe(1);
  });
});

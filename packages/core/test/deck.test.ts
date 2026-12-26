import { describe, expect, it } from "vitest";
import { parseDeckList } from "../src/deck/parse.js";
import { resolveDeck, resolveEntries } from "../src/deck/resolve.js";
import { ScryfallClient, foldName, matchesIdentifier, toCardData, type ScryfallCard } from "../src/deck/scryfall.js";
import { deckColorIdentity, deckLegalityByMode, validateCommanderDeck } from "../src/deck/validate.js";
import type { CardData } from "../src/types.js";
import { fakeCard, fakeDeck } from "./helpers.js";

describe("lecture d'une liste Moxfield", () => {
  it("lit le format Moxfield avec édition, numéro et foil", () => {
    const deck = parseDeckList(`1 Sol Ring (C21) 263
1x Arcane Signet (CMM) 371 *F*
10 Forest
1 Delver of Secrets / Insectile Aberration (ISD) 51`);
    expect(deck.errors).toEqual([]);
    expect(deck.mainboard).toEqual([
      { quantity: 1, name: "Sol Ring", set: "c21", collectorNumber: "263", line: 1 },
      { quantity: 1, name: "Arcane Signet", set: "cmm", collectorNumber: "371", line: 2 },
      { quantity: 10, name: "Forest", line: 3 },
      { quantity: 1, name: "Delver of Secrets // Insectile Aberration", set: "isd", collectorNumber: "51", line: 4 },
    ]);
  });

  it("lit les sections « Commander » et « Deck » (format Arena)", () => {
    const deck = parseDeckList(`Commander
1 Atraxa, Praetors' Voice

Deck
1 Sol Ring
1 Command Tower

Sideboard
1 Swords to Plowshares`);
    expect(deck.commanders.map((e) => e.name)).toEqual(["Atraxa, Praetors' Voice"]);
    expect(deck.mainboard.map((e) => e.name)).toEqual(["Sol Ring", "Command Tower"]);
    expect(deck.other.map((e) => e.name)).toEqual(["Swords to Plowshares"]);
  });

  it("reconnaît le commandant isolé à la fin (format MTGO)", () => {
    const deck = parseDeckList("1 Sol Ring\n1 Command Tower\n\n1 Kenrith, the Returned King\n");
    expect(deck.commanders.map((e) => e.name)).toEqual(["Kenrith, the Returned King"]);
    expect(deck.mainboard).toHaveLength(2);
  });

  it("reconnaît « COMMANDER: » et signale les lignes illisibles", () => {
    const deck = parseDeckList("COMMANDER:\n1 Krenko, Mob Boss\nMAINBOARD:\n1 Sol Ring\nn'importe quoi\n");
    expect(deck.commanders).toHaveLength(1);
    expect(deck.mainboard).toHaveLength(1);
    expect(deck.errors).toEqual([{ line: 5, text: "n'importe quoi" }]);
  });
});

describe("lecture d'une liste deckstats.net", () => {
  it("lit les éditions entre crochets, le commandant marqué et les sections //", () => {
    const deck = parseDeckList(`//Main
1 [C21#263] Sol Ring
1 [CMM] Arcane Signet
10 Forest
1 [M13#141] Krenko, Mob Boss # !Commander

//Sideboard
1 [2XM] Swords to Plowshares
SB: 1 Path to Exile`);
    expect(deck.errors).toEqual([]);
    expect(deck.commanders).toEqual([{ quantity: 1, name: "Krenko, Mob Boss", set: "m13", collectorNumber: "141", line: 5 }]);
    expect(deck.mainboard.map((e) => [e.name, e.set, e.collectorNumber])).toEqual([
      ["Sol Ring", "c21", "263"],
      ["Arcane Signet", "cmm", undefined],
      ["Forest", undefined, undefined],
    ]);
    expect(deck.other.map((e) => e.name).sort()).toEqual(["Path to Exile", "Swords to Plowshares"]);
  });
});

function scryfallCard(name: string, extra: Partial<ScryfallCard> = {}): ScryfallCard {
  return {
    id: `sf-${name}`,
    oracle_id: `or-${name}`,
    name,
    set: "tst",
    collector_number: "1",
    type_line: "Artifact",
    image_uris: { small: "s", normal: "n", large: "l" },
    ...extra,
  };
}

/** Faux Scryfall : connaît quelques cartes, répond comme /cards/collection. */
function fakeScryfall(known: ScryfallCard[]) {
  const calls: string[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    calls.push(url);
    if (url.endsWith("/cards/collection")) {
      const { identifiers } = JSON.parse(String(init?.body)) as { identifiers: { name?: string; set?: string; collector_number?: string }[] };
      const data: ScryfallCard[] = [];
      const notFound: unknown[] = [];
      for (const id of identifiers) {
        const card = known.find((c) =>
          id.collector_number
            ? c.set === id.set && c.collector_number === id.collector_number
            : c.name.toLowerCase() === id.name!.toLowerCase(),
        );
        if (card) data.push(card);
        else notFound.push(id);
      }
      return new Response(JSON.stringify({ data, not_found: notFound }));
    }
    const fuzzy = /named\?fuzzy=(.*)$/.exec(url);
    if (fuzzy) {
      const wanted = decodeURIComponent(fuzzy[1]!).toLowerCase().replace(/\s/g, "");
      const card = known.find((c) => c.name.toLowerCase().replace(/\s/g, "").startsWith(wanted.slice(0, 5)));
      return card ? new Response(JSON.stringify(card)) : new Response("{}", { status: 404 });
    }
    return new Response("{}", { status: 404 });
  };
  return { client: new ScryfallClient({ fetch, delayMs: 0 }), calls };
}

describe("résolution Scryfall", () => {
  it("convertit une carte double face", () => {
    const card = toCardData({
      id: "x",
      name: "Delver of Secrets // Insectile Aberration",
      set: "isd",
      collector_number: "51",
      card_faces: [
        { name: "Delver of Secrets", type_line: "Creature — Human Wizard", image_uris: { small: "a", normal: "b", large: "c" } },
        { name: "Insectile Aberration", type_line: "Creature — Human Insect", image_uris: { small: "d", normal: "e", large: "f" } },
      ],
    });
    expect(card.image?.normal).toBe("b");
    expect(card.faces?.map((f) => f.image?.normal)).toEqual(["b", "e"]);
    expect(card.typeLine).toBe("Creature — Human Wizard");
  });

  it("une carte à double face sans couleurs au niveau de la carte prend celles de sa face avant", () => {
    const card = toCardData({
      id: "y",
      name: "Jorn, God of Winter // Kaldring, the Rimestaff",
      set: "khm",
      collector_number: "168",
      card_faces: [
        { name: "Jorn, God of Winter", type_line: "Legendary Snow Creature — God", colors: ["G"] },
        { name: "Kaldring, the Rimestaff", type_line: "Legendary Snow Artifact", colors: [] },
      ],
    });
    expect(card.colors).toEqual(["G"]);
    expect(card.faces?.map((f) => f.colors)).toEqual([["G"], []]);
  });

  it("rend une carte par ligne en requêtes groupées, sans redemander les numéros inconnus un par un", async () => {
    const { client, calls } = fakeScryfall([scryfallCard("Sol Ring", { set: "c21", collector_number: "263" }), scryfallCard("Beast Whisperer"), scryfallCard("Bloodline Keeper")]);
    const entries = parseDeckList("1 Sol Ring (C21) 263\n1 Beast Whisperer (plst) GRN-123\n1 Bloodline Keeper (sld) 1157a\n1 Carte Absente (sld) 9z").mainboard;
    const cards = await resolveEntries(entries, client);
    expect(entries.map((e) => cards.get(e)?.name)).toEqual(["Sol Ring", "Beast Whisperer", "Bloodline Keeper", undefined]);
    // Par numéro, puis par nom, puis une recherche approximative pour la seule carte absente.
    expect(calls).toHaveLength(3);
  });

  it("résout un deck, se rabat sur le nom puis la recherche approximative", async () => {
    const { client } = fakeScryfall([
      scryfallCard("Krenko, Mob Boss", { type_line: "Legendary Creature — Goblin" }),
      scryfallCard("Sol Ring", { set: "c21", collector_number: "263" }),
      scryfallCard("Mountain"),
      scryfallCard("Goblin Matron"),
    ]);
    const parsed = parseDeckList(`Commander
1 Krenko, Mob Boss

Deck
1 Sol Ring (C21) 263
1 Mountain (XXX) 999
30 Mountain
1 Goblin Matrone
1 Carte Inexistante`);
    const { deck, unresolved } = await resolveDeck(parsed, client);
    expect(deck.commanders.map((c) => c.name)).toEqual(["Krenko, Mob Boss"]);
    expect(deck.cards.map((c) => [c.card.name, c.quantity])).toEqual([
      ["Sol Ring", 1],
      ["Mountain", 31],
      ["Goblin Matron", 1],
    ]);
    expect(unresolved.map((e) => e.name)).toEqual(["Carte Inexistante"]);
  });

  it("regroupe les requêtes par 75 et utilise le cache", async () => {
    const known = Array.from({ length: 160 }, (_, i) => scryfallCard(`Card ${i}`));
    const { client, calls } = fakeScryfall(known);
    const ids = known.map((c) => ({ name: c.name }));
    const first = await client.getCollection(ids);
    expect(first.found.size).toBe(160);
    expect(calls).toHaveLength(3);
    await client.getCollection(ids);
    expect(calls).toHaveLength(3);
  });
});

describe("validation Commander", () => {
  it("accepte un deck correct", () => {
    expect(validateCommanderDeck(fakeDeck("A"))).toEqual([]);
  });

  it("signale les problèmes courants", () => {
    const deck = fakeDeck("A");
    deck.commanders[0]!.colorIdentity = ["R"];
    deck.cards[0] = { card: fakeCard("Counterspell", { colorIdentity: ["U"] }), quantity: 1 };
    deck.cards[1] = { card: fakeCard("Lightning Bolt", { colorIdentity: ["R"] }), quantity: 2 };
    deck.cards[2] = { card: fakeCard("Mountain", { typeLine: "Basic Land — Mountain" }), quantity: 10 };
    deck.cards[3] = {
      card: fakeCard("Relentless Rats", { oracleText: "A deck can have any number of cards named Relentless Rats." }),
      quantity: 5,
    };
    deck.cards[4] = { card: fakeCard("Mana Crypt", { commanderLegality: "banned" }), quantity: 1 };
    const messages = validateCommanderDeck(deck).map((i) => i.message);
    expect(messages).toEqual([
      "Le deck compte 114 cartes au lieu de 100.",
      "Lightning Bolt est présent en 2 exemplaires (singleton).",
      "Counterspell sort de l'identité couleur du commandant (U).",
      "Mana Crypt est bannie en Commander.",
    ]);
  });

  it("applique la liste de bannies du Duel Commander en duel", () => {
    const deck = fakeDeck("A");
    deck.cards[0] = { card: fakeCard("Sol Ring", { duelLegality: "banned" }), quantity: 1 };
    expect(validateCommanderDeck(deck)).toEqual([]);
    expect(validateCommanderDeck(deck, "duel")).toEqual([{ level: "warning", message: "Sol Ring est bannie en Duel Commander." }]);
  });

  it("accepte un Vaisseau ou un Véhicule légendaire avec force/endurance comme commandant", () => {
    const deck = fakeDeck("A");
    deck.commanders[0] = fakeCard("Inspirit", { typeLine: "Legendary Artifact — Spacecraft", power: "5", toughness: "5" });
    expect(validateCommanderDeck(deck)).toEqual([]);
    deck.commanders[0] = fakeCard("Station", { typeLine: "Legendary Artifact — Spacecraft" });
    expect(validateCommanderDeck(deck).map((i) => i.message)).toEqual(["Station n'est pas une créature légendaire."]);
  });

  it("accepte un Docteur et son compagnon comme paire de commandants", () => {
    const deck = fakeDeck("A");
    deck.cards.pop();
    deck.commanders = [
      fakeCard("The Fourth Doctor", { typeLine: "Legendary Creature — Time Lord Doctor" }),
      fakeCard("Sarah Jane Smith", { typeLine: "Legendary Creature — Human Detective", keywords: ["Doctor's companion"] }),
    ];
    expect(validateCommanderDeck(deck)).toEqual([]);
  });

  describe("paires de commandants", () => {
    type Spec = readonly [string, Partial<CardData>];
    const legend = ([name, extra]: Spec) => fakeCard(name, { typeLine: "Legendary Creature — Test", ...extra });
    const pair = (a: Spec, b: Spec) => {
      const deck = fakeDeck("A");
      deck.cards.pop();
      deck.commanders = [legend(a), legend(b)];
      return validateCommanderDeck(deck).map((i) => i.message);
    };
    const partner = "Partner (You can have two commanders if both have partner.)";

    it("accepte deux cartes avec « Partner » (Yoshimaru et Sakashima)", () => {
      expect(pair(["Yoshimaru, Ever Faithful", { oracleText: partner }], ["Sakashima of a Thousand Faces", { oracleText: partner }])).toEqual([]);
    });

    it("refuse un commandant avec « Partner » et un autre sans", () => {
      expect(pair(["Yoshimaru, Ever Faithful", { oracleText: partner }], ["Jodah, the Unifier", {}])).toEqual([
        "Jodah, the Unifier n'a pas « Partenaire » : les deux commandants doivent l'avoir.",
      ]);
    });

    it("« Partner with » n'accepte que le partenaire désigné", () => {
      const pir = ["Pir, Imaginative Rascal", { oracleText: "Partner with Toothy, Imaginary Friend (When this creature enters, target player may put Toothy into their hand from their library, then shuffle.)" }] as const;
      const toothy = ["Toothy, Imaginary Friend", { oracleText: "Partner with Pir, Imaginative Rascal (When this creature enters, target player may put Pir into their hand from their library, then shuffle.)" }] as const;
      expect(pair(pir, toothy)).toEqual([]);
      expect(pair(pir, ["Yoshimaru, Ever Faithful", { oracleText: partner }])).toEqual([
        "Pir, Imaginative Rascal ne peut faire équipe qu'avec Toothy, Imaginary Friend (« Partenaire avec »).",
      ]);
    });

    it("« Partner—Survivors » exige le même genre", () => {
      const survivor = "Partner—Survivors (You can have two commanders if both have this ability.)";
      expect(pair(["A", { oracleText: survivor }], ["B", { oracleText: survivor }])).toEqual([]);
      expect(pair(["A", { oracleText: survivor }], ["B", { oracleText: "Partner—Father & son" }])).toEqual([
        "A et B n'ont pas la même capacité « Partenaire — … ».",
      ]);
    });

    it("« Friends forever » ne se combine pas avec « Partner »", () => {
      const ff = "Friends forever (You can have two commanders if both have friends forever.)";
      expect(pair(["A", { oracleText: ff }], ["B", { oracleText: ff }])).toEqual([]);
      expect(pair(["A", { oracleText: ff }], ["B", { oracleText: partner }])).toEqual([
        "« Partenaire » et « Amis pour toujours » ne se combinent pas entre eux.",
      ]);
    });

    it("« Choose a Background » va avec un Historique", () => {
      const choose = "Choose a Background (You can have a Background as a second commander.)";
      const bg = { typeLine: "Legendary Enchantment — Background", oracleText: "Commander creatures you own have menace." };
      expect(pair(["Wilson", { oracleText: choose }], ["Raised by Giants", bg])).toEqual([]);
      expect(pair(["Wilson", { oracleText: choose }], ["Jodah", {}])).toEqual([
        "Jodah n'est pas un Historique (« Choisissez un historique »).",
      ]);
    });

    it("signale un Historique seul comme commandant", () => {
      const deck = fakeDeck("A");
      deck.commanders[0] = fakeCard("Raised by Giants", { typeLine: "Legendary Enchantment — Background" });
      expect(validateCommanderDeck(deck).map((i) => i.message)).toEqual([
        "Raised by Giants est un Historique : il accompagne un commandant avec « Choisissez un historique ».",
      ]);
    });

    it("accepte un planeswalker qui « can be your commander » (Dihada)", () => {
      const deck = fakeDeck("A");
      deck.commanders[0] = fakeCard("Dihada, Binder of Wills", {
        typeLine: "Legendary Planeswalker — Dihada",
        oracleText: "Dihada, Binder of Wills can be your commander.",
      });
      expect(validateCommanderDeck(deck)).toEqual([]);
    });
  });

  it("exige un commandant", () => {
    const issues = validateCommanderDeck({ commanders: [], cards: [] });
    expect(issues[0]).toEqual({ level: "error", message: "Aucun commandant n'est désigné." });
  });

  it("donne la légalité pour chaque mode de jeu", () => {
    const deck = fakeDeck("A");
    deck.cards[0] = { card: fakeCard("Sol Ring", { duelLegality: "banned" }), quantity: 1 };
    const byMode = deckLegalityByMode(deck, ["freeForAll", "duel", "teams"]);
    expect(byMode.freeForAll).toEqual([]);
    expect(byMode.teams).toEqual([]);
    expect(byMode.duel).toHaveLength(1);
  });

  it("range l'identité couleur dans l'ordre WUBRG", () => {
    const deck = fakeDeck("A");
    deck.commanders = [
      fakeCard("Zedruu", { colorIdentity: ["R", "W", "U"] }),
    ];
    expect(deckColorIdentity(deck)).toEqual(["W", "U", "R"]);
    expect(deckColorIdentity(fakeDeck("B"))).toEqual([]);
  });
});

describe("tolérance des noms de cartes à l'import", () => {
  it("ignore accents, casse, apostrophes typographiques et espaces", () => {
    expect(foldName("Khârn the Betrayer")).toBe("kharn the betrayer");
    expect(foldName("  Dovin’s  Veto ")).toBe("dovin's veto");
    expect(foldName("Lim-Dûl's Vault")).toBe("lim-dul's vault");
  });

  it("associe un nom sans accent, ou une seule face d'une carte double, à la bonne carte", () => {
    const kharn = scryfallCard("Khârn the Betrayer");
    const pathway = scryfallCard("Hengegate Pathway // Mistgate Pathway", {
      card_faces: [
        { name: "Hengegate Pathway", type_line: "Land" },
        { name: "Mistgate Pathway", type_line: "Land" },
      ],
    });
    expect(matchesIdentifier(kharn, { name: "Kharn the Betrayer" })).toBe(true);
    expect(matchesIdentifier(kharn, { name: "KHÂRN THE BETRAYER" })).toBe(true);
    expect(matchesIdentifier(pathway, { name: "Hengegate Pathway" })).toBe(true);
    expect(matchesIdentifier(pathway, { name: "mistgate pathway" })).toBe(true);
    // Pas de fausse correspondance : un nom proche n'est pas le même nom.
    expect(matchesIdentifier(kharn, { name: "Kharn the Betrayers" })).toBe(false);
    expect(matchesIdentifier(pathway, { name: "Hengegate" })).toBe(false);
  });

  it("résout « Kharn the Betrayer » et une face seule de carte double via la collection", async () => {
    const kharn = scryfallCard("Khârn the Betrayer");
    const pathway = scryfallCard("Hengegate Pathway // Mistgate Pathway", {
      card_faces: [
        { name: "Hengegate Pathway", type_line: "Land" },
        { name: "Mistgate Pathway", type_line: "Land" },
      ],
    });
    const sol = scryfallCard("Sol Ring");
    // Comme le vrai Scryfall : la collection accepte les noms sans accent et les faces seules.
    const fetch = async (url: string, init?: RequestInit) => {
      if (!url.endsWith("/cards/collection")) return new Response("{}", { status: 404 });
      const { identifiers } = JSON.parse(String(init?.body)) as { identifiers: { name: string }[] };
      const data = identifiers.flatMap((id) => {
        const card = [kharn, pathway, sol].find((c) => matchesIdentifier(c, id));
        return card ? [card] : [];
      });
      return new Response(JSON.stringify({ data, not_found: [] }));
    };
    const client = new ScryfallClient({ fetch, delayMs: 0 });
    const parsed = parseDeckList("1 Sol Ring\n1 Kharn the Betrayer\n1 Hengegate Pathway");
    const { deck, unresolved } = await resolveDeck(parsed, client);
    expect(unresolved).toEqual([]);
    expect(deck.cards.map((c) => c.card.name).sort()).toEqual([
      "Hengegate Pathway // Mistgate Pathway",
      "Sol Ring",
      "Khârn the Betrayer",
    ].sort());
  });
});

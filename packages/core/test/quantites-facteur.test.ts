import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport, parsePermanentAbilities, parseSpellEffects } from "../src/index.js";
import { parsePermanentFilter } from "../src/effects-filters.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// Quantités mises en facteur (effects-quantities.ts) : « … for each … » et « …, where X is … » relus sans la quantité.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

type OracleCard = { typeLine: string; oracleText: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string };

/** Texte Oracle exact (Scryfall, 2026-12-01). */
const CARDS: Record<string, OracleCard> = {
  "Immaculate Magistrate": { typeLine: "Creature — Elf Shaman", manaCost: "{3}{G}", power: "2", toughness: "2", oracleText: "{T}: Put a +1/+1 counter on target creature for each Elf you control." },
  "Cephalid Vandal": {
    typeLine: "Creature — Octopus Rogue",
    manaCost: "{1}{U}",
    power: "1",
    toughness: "1",
    oracleText: "At the beginning of your upkeep, put a shred counter on this creature. Then mill a card for each shred counter on this creature.",
  },
  "Descent into Avernus": {
    typeLine: "Enchantment",
    manaCost: "{2}{R}",
    oracleText:
      "At the beginning of your upkeep, put two descent counters on this enchantment. Then each player creates X Treasure tokens and this enchantment deals X damage to each player, where X is the number of descent counters on this enchantment.",
  },
  "Go-Shintai of Boundless Vigor": {
    typeLine: "Legendary Enchantment Creature — Shrine",
    manaCost: "{1}{G}",
    power: "1",
    toughness: "1",
    oracleText: "Trample\nAt the beginning of your end step, you may pay {1}. When you do, put a +1/+1 counter on target Shrine for each Shrine you control.",
  },
  "Huatli, Radiant Champion": {
    typeLine: "Legendary Planeswalker — Huatli",
    manaCost: "{2}{G}{W}",
    loyalty: "3",
    oracleText:
      "+1: Put a loyalty counter on Huatli for each creature you control.\n−1: Target creature gets +X/+X until end of turn, where X is the number of creatures you control.\n−8: You get an emblem with \"Whenever a creature you control enters, you may draw a card.\"",
  },
  Trenchpost: { typeLine: "Land — Locus", oracleText: "{T}: Add {C}.\n{3}, {T}: Target player mills a card for each Locus you control." },
  "Krenko, Mob Boss": { typeLine: "Legendary Creature — Goblin Warrior", manaCost: "{2}{R}{R}", power: "3", toughness: "3", oracleText: "{T}: Create X 1/1 red Goblin creature tokens, where X is the number of Goblins you control." },
  "Gerrard's Wisdom": { typeLine: "Sorcery", manaCost: "{2}{W}{W}", oracleText: "You gain 2 life for each card in your hand." },
  "Chain Reaction": { typeLine: "Sorcery", manaCost: "{2}{R}{R}", oracleText: "Chain Reaction deals X damage to each creature, where X is the number of creatures on the battlefield." },
  "Gates Ablaze": { typeLine: "Sorcery", manaCost: "{2}{R}", oracleText: "Gates Ablaze deals X damage to each creature, where X is the number of Gates you control." },
  "Surrakar Spellblade": {
    typeLine: "Creature — Surrakar",
    manaCost: "{1}{U}{U}",
    power: "2",
    toughness: "1",
    oracleText: "Whenever you cast an instant or sorcery spell, you may put a charge counter on this creature.\nWhenever this creature deals combat damage to a player, you may draw X cards, where X is the number of charge counters on it.",
  },
};

const real = (name: string): CardData => {
  const c = CARDS[name]!;
  return fakeCard(name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost, power: c.power, toughness: c.toughness, ...(c.loyalty ? { loyalty: c.loyalty } : {}) } as Partial<CardData>);
};

describe("Quantités en facteur : lecture", () => {
  for (const name of Object.keys(CARDS)) {
    it(`${name} est gérée`, () => {
      expect(cardSupport(real(name))).toMatchObject({ level: "full", unknown: [] });
    });
  }

  it("« for each » : le nombre de la phrase multiplie le décompte", () => {
    expect(parseSpellEffects("Mill a card for each shred counter on this creature.", "Cephalid Vandal").effects).toEqual([{ type: "mill", who: "you", count: { q: { counters: "shred" } } }]);
    const magistrate = parsePermanentAbilities(CARDS["Immaculate Magistrate"]!.oracleText, "Immaculate Magistrate", "Creature — Elf Shaman").activated[0]!.effects.effects;
    expect(magistrate).toEqual([{ type: "counterTarget", target: 0, kind: "+1/+1", count: 1, x: { perPermanent: { types: ["creature"], notTypes: [], controller: "you", subtype: "Elf" } } }]);
    // « 2 damage for each » : deux fois le décompte.
    expect(parseSpellEffects("Each opponent loses 2 life for each artifact you control.", "Exemple").effects).toEqual([
      { type: "life", who: "opponents", amount: { perPermanent: { types: ["artifact"], notTypes: [], controller: "you" }, times: 2, negative: true } },
    ]);
  });

  it("« where X is » : tous les X reçoivent la quantité", () => {
    const e = parseSpellEffects("Each player creates X Treasure tokens and this enchantment deals X damage to each player, where X is the number of descent counters on this enchantment.", "Descent into Avernus").effects;
    expect(JSON.stringify(e)).not.toMatch(/"X"/);
    expect(e.map((x) => x.type)).toEqual(["namedToken", "damageGroup"]);
  });

  it("phrase refusée par un motif plus général, relue entière : « 2 life for each card in your hand »", () => {
    expect(parseSpellEffects("You gain 2 life for each card in your hand.", "Gerrard's Wisdom").effects).toEqual([{ type: "life", who: "you", amount: { q: { count: { kind: "hand" } }, times: 2 } }]);
    expect(parseSpellEffects("Gates Ablaze deals X damage to each creature, where X is the number of Gates you control.", "Gates Ablaze").effects).toMatchObject([
      { type: "damageGroup", amount: { perPermanent: { types: ["land"], subtype: "Gate", controller: "you" } } },
    ]);
  });

  it("refus : décompte inconnu, X sans place", () => {
    expect(parseSpellEffects("Draw a card for each frobnicated widget.", "Exemple").unknown).toHaveLength(1);
    // Une phrase sans X à remplacer reste non lue.
    expect(parseSpellEffects("Draw a card, where X is the number of creatures you control.", "Exemple").unknown).toHaveLength(1);
  });

  it("les sous-types qui ne sont pas des types de créature (205.3) gardent leur type", () => {
    expect(parsePermanentFilter("Shrine you control")).toMatchObject({ types: ["enchantment"], subtype: "Shrine" });
    expect(parsePermanentFilter("Locus you control")).toMatchObject({ types: ["land"], subtype: "Locus" });
    expect(parsePermanentFilter("Equipment you control")).toMatchObject({ types: ["artifact"], subtype: "Equipment" });
    expect(parsePermanentFilter("Elf you control")).toMatchObject({ types: ["creature"], subtype: "Elf" });
  });
});

describe("Quantités en facteur : en jeu", () => {
  it("un sort « +1/+1 counter for each Elf you control » met autant de marqueurs que d'Elfes", () => {
    let g = structuredClone(newTestGame(2, 7));
    const put = (name: string, extra: Partial<CardData>) => {
      const id = g.players.p1!.zones.hand[0]!;
      const cardId = g.cards[id]!.cardId;
      g.cardData[cardId] = { ...fakeCard(name, extra), id: cardId };
      g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
      return id;
    };
    const elf = put("Elfe", { typeLine: "Creature — Elf", power: "1", toughness: "1" });
    put("Elfe 2", { typeLine: "Creature — Elf Druid", power: "1", toughness: "1" });
    put("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" });
    const spell = g.players.p1!.zones.hand[0]!;
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g.cardData[g.cards[spell]!.cardId] = { ...fakeCard("Sort", { typeLine: "Sorcery", oracleText: "Put a +1/+1 counter on target creature for each Elf you control." }), manaCost: "{0}", id: g.cards[spell]!.cardId };
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: elf }] } as GameAction);
    for (let i = 0; i < 20 && g.cards[spell]!.zone === "stack"; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.cards[elf]!.counters["+1/+1"]).toBe(2);
  });
});

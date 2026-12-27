import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

type OracleCard = { typeLine: string; oracleText: string; manaCost?: string; power?: string; toughness?: string };

/** Texte Oracle exact (Scryfall, 2026-12-01). */
const CARDS: Record<string, OracleCard> = {
  "Death Wind": { typeLine: "Instant", manaCost: "{X}{B}", oracleText: "Target creature gets -X/-X until end of turn." },
  "Pedal to the Metal": { typeLine: "Instant", manaCost: "{X}{R}", oracleText: "Target creature gets +X/+0 and gains first strike until end of turn." },
  "Hunger of the Nim": { typeLine: "Sorcery", manaCost: "{1}{B}", oracleText: "Target creature gets +1/+0 until end of turn for each artifact you control." },
  "Emergent Growth": { typeLine: "Sorcery", manaCost: "{3}{G}", oracleText: "Target creature gets +5/+5 until end of turn and must be blocked this turn if able." },
  "Merfolk Cave-Diver": { typeLine: "Creature — Merfolk Scout", oracleText: "Whenever a creature you control explores, this creature gets +1/+0 until end of turn and can't be blocked this turn.", power: "2", toughness: "4" },
  "Twigwalker": { typeLine: "Creature — Insect", oracleText: "{1}{G}, Sacrifice this creature: Two target creatures each get +2/+2 until end of turn.", power: "2", toughness: "2" },
  "Desperate Stand": {
    typeLine: "Sorcery",
    manaCost: "{R}{W}",
    oracleText: "Strive — This spell costs {R}{W} more to cast for each target beyond the first.\nAny number of target creatures each get +2/+0 and gain first strike and vigilance until end of turn.",
  },
  "Wail of War": { typeLine: "Instant", manaCost: "{2}{B}", oracleText: "Choose one —\n• Creatures target opponent controls get -1/-1 until end of turn.\n• Return up to two target creature cards from your graveyard to your hand." },
  "Mutilate": { typeLine: "Sorcery", manaCost: "{2}{B}{B}", oracleText: "All creatures get -1/-1 until end of turn for each Swamp you control." },
  "Gaea's Might": { typeLine: "Instant", manaCost: "{G}", oracleText: "Domain — Target creature gets +1/+1 until end of turn for each basic land type among lands you control." },
  "Planar Despair": { typeLine: "Sorcery", manaCost: "{3}{B}{B}", oracleText: "Domain — All creatures get -1/-1 until end of turn for each basic land type among lands you control." },
  "Elvish Berserker": { typeLine: "Creature — Elf Berserker", oracleText: "Whenever this creature becomes blocked, it gets +1/+1 until end of turn for each creature blocking it.", power: "1", toughness: "1" },
  "Rabid Elephant": { typeLine: "Creature — Elephant", oracleText: "Whenever this creature becomes blocked, it gets +2/+2 until end of turn for each creature blocking it.", power: "3", toughness: "4" },
  "Eagle of the Great Shelf": { typeLine: "Creature — Bird Soldier", oracleText: "Flying\nWhenever this creature attacks, it gets +1/+1 until end of turn for each other creature you control.", power: "2", toughness: "5" },
  "Hunding Gjornersen": { typeLine: "Legendary Creature — Human Warrior", oracleText: "Rampage 1 (Whenever this creature becomes blocked, it gets +1/+1 until end of turn for each creature blocking it beyond the first.)", power: "5", toughness: "4" },
  "Tip the Scales": { typeLine: "Sorcery", manaCost: "{2}{B}", oracleText: "Sacrifice a creature. When you do, all creatures get -X/-X until end of turn, where X is the sacrificed creature's toughness." },
};

const real = (name: string): CardData => {
  const c = CARDS[name]!;
  return fakeCard(name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost, power: c.power, toughness: c.toughness });
};

const effectsOf = (text: string) => parseSpellEffects(text, "Carte test");

describe("Bonus temporaires : lecture", () => {
  for (const name of Object.keys(CARDS)) {
    it(`${name} est gérée`, () => {
      expect(cardSupport(real(name))).toMatchObject({ level: "full", unknown: [] });
    });
  }

  it("X payé : « gets -X/-X », « +X/+0 and gains first strike »", () => {
    expect(effectsOf("Target creature gets -X/-X until end of turn.").effects).toEqual([{ type: "pumpTarget", target: 0, power: 0, toughness: 0, keywords: [], x: { amount: "-X", power: true, toughness: true } }]);
    expect(effectsOf("Target creature gets +X/+0 and gains first strike until end of turn.").effects).toEqual([
      { type: "pumpTarget", target: 0, power: 0, toughness: 0, keywords: ["first strike"], x: { amount: "X", power: true, toughness: false } },
    ]);
  });

  it("« for each » : le bonus est multiplié (« +2/+0 for each », « -1/-1 for each »)", () => {
    expect(effectsOf("Target creature gets +2/+0 until end of turn for each artifact you control.").effects).toMatchObject([{ type: "pumpTarget", x: { amount: { perPermanent: { types: ["artifact"] }, times: 2 }, power: true, toughness: false } }]);
    expect(effectsOf("All creatures get -1/-1 until end of turn for each Swamp you control.").effects).toMatchObject([{ type: "grantAll", power: "-X", toughness: "-X", xFrom: { perPermanent: { subtype: "Swamp" }, times: 1 } }]);
    // Deux multiplicateurs différents : non lu.
    expect(effectsOf("Target creature gets +2/+1 until end of turn for each artifact you control.").unknown).toHaveLength(1);
  });

  it("plusieurs cibles, toutes différentes, et « any number of target creatures each »", () => {
    const two = effectsOf("Two target creatures each get +2/+2 until end of turn.");
    expect(two.targets).toHaveLength(2);
    expect(two.targets.every((t) => t.distinct)).toBe(true);
    expect(two.effects.map((e) => e.type)).toEqual(["pumpTarget", "pumpTarget"]);
    const any = effectsOf("Any number of target creatures each get +2/+0 and gain first strike and vigilance until end of turn.");
    expect(any.targets).toMatchObject([{ anyNumber: true }]);
    expect(any.effects).toEqual([{ type: "pumpTarget", target: 0, power: 2, toughness: 0, keywords: ["first strike", "vigilance"], each: true }]);
  });

  it("les créatures d'un joueur ciblé, et la durée en tête", () => {
    const r = effectsOf("Creatures target player controls get -1/-1 until end of turn.");
    expect(r.targets).toMatchObject([{ player: true }]);
    expect(r.effects).toMatchObject([{ type: "grantAll", power: -1, toughness: -1, ofTarget: 0 }]);
    expect(effectsOf("Until end of turn, target creature gets +1/+1 and gains trample.").effects).toEqual([{ type: "pumpTarget", target: 0, power: 1, toughness: 1, keywords: ["trample"] }]);
  });

  it("quantités partagées : bloqueurs de la source, domaine et décomptes des statiques", () => {
    expect(effectsOf("~ gets +2/+2 until end of turn for each creature blocking it.").effects).toEqual([
      { type: "pumpSelf", power: 0, toughness: 0, x: { amount: { q: { blockingSelf: true }, times: 2 }, power: true, toughness: true } },
    ]);
    expect(effectsOf("Target creature gets +1/+1 until end of turn for each basic land type among lands you control.").effects).toMatchObject([{ type: "pumpTarget", x: { amount: { q: { count: { kind: "domain" } } } } }]);
    // « blocking it » désigne la source : pas lu pour une cible.
    expect(effectsOf("Target creature gets +2/+0 until end of turn for each creature blocking it.").unknown).toHaveLength(1);
    // Rampage garde sa lecture dédiée (702.23a).
    expect(effectsOf("~ gets +1/+1 until end of turn for each creature blocking it beyond the first.").effects).toEqual([{ type: "rampage", n: 1 }]);
  });

  it("« -X/+X » et « +X/-X » : l'endurance reçoit l'opposé de la quantité (Chatterfang)", () => {
    expect(effectsOf("Target creature gets +X/-X until end of turn.").effects).toMatchObject([{ type: "pumpTarget", x: { amount: "X", power: true, toughness: true, toughnessOpposite: true } }]);
    expect(effectsOf("Target creature gets -X/+X until end of turn.").effects).toMatchObject([{ type: "pumpTarget", x: { amount: "-X", toughnessOpposite: true } }]);
  });

  it("une phrase non lue n'ajoute aucune cible", () => {
    const r = effectsOf("Target creature gets +X/+Y until end of turn.");
    expect(r.unknown).toHaveLength(1);
    expect(r.targets).toEqual([]);
  });
});

describe("Bonus temporaires : en jeu", () => {
  function setup() {
    let g = structuredClone(newTestGame(2, 7));
    const put = (pid: string, name: string, extra: Partial<CardData>) => {
      const id = g.players[pid]!.zones.hand[0]!;
      const cardId = g.cards[id]!.cardId;
      g.cardData[cardId] = { ...fakeCard(name, extra), id: cardId };
      g = act(g, pid, { type: "moveCard", cardId: id, to: "battlefield", force: true });
      delete g.cards[id]!.summoningSick;
      return id;
    };
    const mine = put("p1", "Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" });
    const theirs = put("p2", "Géant", { typeLine: "Creature — Giant", power: "4", toughness: "4" });
    const spell = g.players.p1!.zones.hand[0]!;
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    return { g, mine, theirs, spell };
  }
  function cast(g: GameState, spell: string, card: CardData, action: Partial<Extract<GameAction, { type: "castSpell" }>>): GameState {
    g = structuredClone(g);
    g.cardData[g.cards[spell]!.cardId] = { ...card, manaCost: "{0}", id: g.cards[spell]!.cardId };
    // Le X et le coût supplémentaire de Strive se paient.
    g.players.p1!.manaPool = { W: 5, U: 0, B: 0, R: 5, G: 0, C: 5 } as never;
    g = act(g, "p1", { type: "castSpell", cardId: spell, ...action } as GameAction);
    for (let i = 0; i < 20 && g.cards[spell]!.zone === "stack"; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    return g;
  }

  it("Death Wind : X = 3 donne -3/-3 à la cible", () => {
    const { g: g0, theirs, spell } = setup();
    const g = cast(g0, spell, real("Death Wind"), { x: 3, targets: [{ kind: "card", id: theirs }] });
    expect(creatureStats(g, g.cards[theirs]!)).toMatchObject({ power: 1, toughness: 1 });
  });

  it("Pedal to the Metal : +X/+0 et l'initiative", () => {
    const { g: g0, mine, spell } = setup();
    const g = cast(g0, spell, real("Pedal to the Metal"), { x: 2, targets: [{ kind: "card", id: mine }] });
    expect(creatureStats(g, g.cards[mine]!)).toMatchObject({ power: 4, toughness: 2 });
    expect(hasKeyword(g, g.cards[mine]!, "First strike")).toBe(true);
  });

  it("Wail of War : seules les créatures de l'adversaire ciblé prennent -1/-1", () => {
    const { g: g0, mine, theirs, spell } = setup();
    const g = cast(g0, spell, real("Wail of War"), { modes: [0], targets: [{ kind: "player", id: "p2" }] });
    expect(creatureStats(g, g.cards[theirs]!)).toMatchObject({ power: 3, toughness: 3 });
    expect(creatureStats(g, g.cards[mine]!)).toMatchObject({ power: 2, toughness: 2 });
  });

  it("Gaea's Might : +1/+1 par type de terrain de base (domaine)", () => {
    let { g, mine, spell } = setup();
    g = structuredClone(g);
    for (const [i, sub] of ["Forest", "Island", "Forest"].entries()) {
      const id = g.players.p1!.zones.hand[i + 1]!;
      const cardId = g.cards[id]!.cardId;
      g.cardData[cardId] = { ...fakeCard(`${sub} ${i}`, { typeLine: `Basic Land — ${sub}` }), id: cardId };
      g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
    }
    g = cast(g, spell, real("Gaea's Might"), { targets: [{ kind: "card", id: mine }] });
    expect(creatureStats(g, g.cards[mine]!)).toMatchObject({ power: 4, toughness: 4 });
  });

  it("Desperate Stand : chaque cible reçoit le bonus", () => {
    const { g: g0, mine, theirs, spell } = setup();
    const g = cast(g0, spell, real("Desperate Stand"), { targets: [{ kind: "card", id: mine }, { kind: "card", id: theirs }] });
    expect(creatureStats(g, g.cards[mine]!)).toMatchObject({ power: 4, toughness: 2 });
    expect(creatureStats(g, g.cards[theirs]!)).toMatchObject({ power: 6, toughness: 4 });
    expect(hasKeyword(g, g.cards[theirs]!, "Vigilance")).toBe(true);
  });
});

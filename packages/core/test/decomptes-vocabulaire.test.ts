import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/index.js";
import { applyAction } from "../src/reducer.js";
import { parseCount } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// Vocabulaire des décomptes partagés (`parseCount` / `countValue` de statics.ts), servi aux statiques, aux coûts et aux effets.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

type OracleCard = { typeLine: string; oracleText: string; manaCost?: string; power?: string; toughness?: string };

/** Texte Oracle exact (Scryfall, 2026-12-01). */
const CARDS: Record<string, OracleCard> = {
  "Master of Waves": {
    typeLine: "Creature — Merfolk Wizard",
    manaCost: "{3}{U}",
    power: "2",
    toughness: "1",
    oracleText:
      "Protection from red\nElemental creatures you control get +1/+1.\nWhen this creature enters, create a number of 1/0 blue Elemental creature tokens equal to your devotion to blue. (Each {U} in the mana costs of permanents you control counts toward your devotion to blue.)",
  },
  "Deadly Alliance": {
    typeLine: "Instant",
    manaCost: "{4}{B}",
    oracleText: "This spell costs {1} less to cast for each creature in your party. (Your party consists of up to one each of Cleric, Rogue, Warrior, and Wizard.)\nDestroy target creature or planeswalker.",
  },
  "Golem-Skin Gauntlets": { typeLine: "Artifact — Equipment", manaCost: "{1}", oracleText: "Equipped creature gets +1/+0 for each Equipment attached to it.\nEquip {2} ({2}: Attach to target creature you control. Equip only as a sorcery.)" },
  "Kor Spiritdancer": { typeLine: "Creature — Kor Wizard", manaCost: "{1}{W}", power: "0", toughness: "2", oracleText: "This creature gets +2/+2 for each Aura attached to it.\nWhenever you cast an Aura spell, you may draw a card." },
  "Blossoming Bogbeast": {
    typeLine: "Creature — Beast",
    manaCost: "{4}{G}",
    power: "3",
    toughness: "3",
    oracleText: "Whenever this creature attacks, you gain 2 life. Then creatures you control gain trample and get +X/+X until end of turn, where X is the amount of life you gained this turn.",
  },
  "Kemba, Kha Regent": { typeLine: "Legendary Creature — Cat Cleric", manaCost: "{1}{W}{W}", power: "2", toughness: "4", oracleText: "At the beginning of your upkeep, create a 2/2 white Cat creature token for each Equipment attached to Kemba." },
  "Licia, Sanguine Tribune": {
    typeLine: "Legendary Creature — Vampire Soldier",
    manaCost: "{5}{R}{W}{B}",
    power: "4",
    toughness: "4",
    oracleText: "This spell costs {1} less to cast for each 1 life you gained this turn.\nFirst strike, lifelink\nPay 5 life: Put three +1/+1 counters on Licia. Activate only during your turn and only once each turn.",
  },
  "Inspired Fire": { typeLine: "Instant", manaCost: "{3}{R}", oracleText: "This spell costs {1} less to cast for each card you've drawn this turn.\nInspired Fire deals 4 damage to target creature." },
  "Floating-Dream Zubera": { typeLine: "Creature — Zubera Spirit", manaCost: "{1}{U}", power: "1", toughness: "2", oracleText: "When this creature dies, draw a card for each Zubera that died this turn." },
  "Body Count": {
    typeLine: "Instant",
    manaCost: "{2}{B}",
    oracleText: "Spectacle {B} (You may cast this spell for its spectacle cost rather than its mana cost if an opponent lost life this turn.)\nDraw a card for each creature that died under your control this turn.",
  },
  "Stag Beetle": { typeLine: "Creature — Insect", manaCost: "{3}{G}{G}", power: "0", toughness: "0", oracleText: "This creature enters with X +1/+1 counters on it, where X is the number of other creatures on the battlefield." },
  "Squad Captain": {
    typeLine: "Creature — Human Soldier",
    manaCost: "{4}{W}",
    power: "2",
    toughness: "2",
    oracleText: "Vigilance (Attacking doesn't cause this creature to tap.)\nThis creature enters with a +1/+1 counter on it for each other creature you control.",
  },
  "Bone Devourer": {
    typeLine: "Creature — Dragon",
    manaCost: "{3}{B}",
    power: "2",
    toughness: "2",
    oracleText:
      "Flash\nFlying\nThis creature enters with a number of +1/+1 counters on it equal to the number of creatures that died this turn.\nWhen this creature dies, you draw X cards and you lose X life, where X is the number of +1/+1 counters on it.",
  },
  "Time Bomb": {
    typeLine: "Artifact",
    manaCost: "{4}",
    oracleText: "At the beginning of your upkeep, put a time counter on this artifact.\n{1}, {T}, Sacrifice this artifact: This artifact deals damage equal to the number of time counters on it to each creature and each player.",
  },
  "Treefolk Seedlings": { typeLine: "Creature — Treefolk", manaCost: "{2}{G}", power: "2", toughness: "*", oracleText: "Treefolk Seedlings's toughness is equal to the number of Forests you control." },
  "Sharpshooter Elf": {
    typeLine: "Creature — Elf Ranger",
    manaCost: "{2}{G}",
    power: "*",
    toughness: "2",
    oracleText: "Reach\nSharpshooter Elf's power is equal to the number of creatures you control.\nWhen this creature enters, it deals damage equal to its power to target creature with flying an opponent controls.",
  },
  "Awakened Amalgam": { typeLine: "Artifact Creature — Golem", manaCost: "{4}", power: "*", toughness: "*", oracleText: "Awakened Amalgam's power and toughness are each equal to the number of differently named lands you control." },
};

const real = (name: string): CardData => {
  const c = CARDS[name]!;
  return fakeCard(name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost, power: c.power, toughness: c.toughness });
};

describe("Décomptes partagés : lecture", () => {
  for (const name of Object.keys(CARDS)) {
    it(`${name} est gérée`, () => {
      expect(cardSupport(real(name))).toMatchObject({ level: "full", unknown: [] });
    });
  }

  it("vocabulaire", () => {
    expect(parseCount("creature in your party")).toEqual({ kind: "party" });
    expect(parseCount("experience counter you have")).toEqual({ kind: "playerCounters", counter: "experience", whose: "you" });
    expect(parseCount("poison counter your opponents have")).toEqual({ kind: "playerCounters", counter: "poison", whose: "opponents" });
    expect(parseCount("your devotion to black and red")).toEqual({ kind: "devotion", colors: ["B", "R"] });
    expect(parseCount("Aura and Equipment attached to it")).toEqual({ kind: "attached", subtypes: ["Aura", "Equipment"] });
    expect(parseCount("opponent who lost life this turn")).toEqual({ kind: "opponentsHurt", how: "lostLife" });
    expect(parseCount("creature that died under your control this turn")).toEqual({ kind: "diedThisTurn", whose: "you" });
    expect(parseCount("Zubera that died this turn")).toEqual({ kind: "diedThisTurn", subtype: "Zubera" });
  });
});

describe("Décomptes partagés : en jeu", () => {
  function setup() {
    let g = structuredClone(newTestGame(2, 7));
    const put = (name: string, extra: Partial<CardData>) => {
      const id = g.players.p1!.zones.hand[0]!;
      const cardId = g.cards[id]!.cardId;
      g.cardData[cardId] = { ...fakeCard(name, extra), id: cardId };
      g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
      return id;
    };
    return { get g() { return g; }, set g(v) { g = v; }, put };
  }

  it("Kor Spiritdancer : +2/+2 par Aura attachée à elle", () => {
    const s = setup();
    const dancer = s.put("Kor Spiritdancer", { ...real("Kor Spiritdancer") });
    const aura = s.put("Aura", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature" });
    s.g.cards[aura]!.attachedTo = dancer;
    expect(creatureStats(s.g, s.g.cards[dancer]!)).toMatchObject({ power: 2, toughness: 4 });
  });

  it("Golem-Skin Gauntlets : compte les Équipements attachés à la créature équipée", () => {
    const s = setup();
    const bear = s.put("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" });
    const gauntlets = s.put("Golem-Skin Gauntlets", { ...real("Golem-Skin Gauntlets") });
    const sword = s.put("Épée", { typeLine: "Artifact — Equipment", oracleText: "Equip {1}" });
    s.g.cards[gauntlets]!.attachedTo = bear;
    s.g.cards[sword]!.attachedTo = bear;
    expect(creatureStats(s.g, s.g.cards[bear]!)).toMatchObject({ power: 4, toughness: 2 });
  });

  it("Body Count : une carte par créature morte sous votre contrôle ce tour", () => {
    const s = setup();
    const a = s.put("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" });
    const b = s.put("Zubera", { typeLine: "Creature — Zubera Spirit", power: "1", toughness: "2" });
    s.g = act(s.g, "p1", { type: "moveCard", cardId: a, to: "graveyard", force: true });
    s.g = act(s.g, "p1", { type: "moveCard", cardId: b, to: "graveyard", force: true });
    expect(s.g.deathsThisTurn?.list.map((d) => d.subtypes)).toEqual([["Bear"], ["Zubera", "Spirit"]]);
    const spell = s.g.players.p1!.zones.hand[0]!;
    s.g = act(s.g, "p1", { type: "nextStep", to: "main1" });
    s.g.cardData[s.g.cards[spell]!.cardId] = { ...real("Body Count"), manaCost: "{0}", id: s.g.cards[spell]!.cardId };
    const hand = s.g.players.p1!.zones.hand.length;
    s.g = act(s.g, "p1", { type: "castSpell", cardId: spell } as GameAction);
    for (let i = 0; i < 20 && s.g.cards[spell]!.zone === "stack"; i++) s.g = act(s.g, s.g.priority!.playerId, { type: "passPriority" });
    expect(s.g.players.p1!.zones.hand.length).toBe(hand - 1 + 2);
  });

  it("Stag Beetle et Squad Captain : marqueurs selon les autres créatures, lus à l'arrivée (614.1c)", () => {
    const s = setup();
    s.put("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" });
    s.put("Ours 2", { typeLine: "Creature — Bear", power: "2", toughness: "2" });
    const beetle = s.put("Stag Beetle", { ...real("Stag Beetle") });
    expect(s.g.cards[beetle]!.counters["+1/+1"]).toBe(2);
    const captain = s.put("Squad Captain", { ...real("Squad Captain") });
    expect(s.g.cards[captain]!.counters["+1/+1"]).toBe(3);
  });

  it("Sharpshooter Elf : force = nombre de créatures, endurance imprimée (604.3)", () => {
    const s = setup();
    s.put("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" });
    const elf = s.put("Sharpshooter Elf", { ...real("Sharpshooter Elf") });
    expect(creatureStats(s.g, s.g.cards[elf]!)).toMatchObject({ power: 2, toughness: 2 });
  });

  it("Time Bomb : les marqueurs de la bombe sacrifiée comptent (dernière information connue, 608.2h)", () => {
    const s = setup();
    const bear = s.put("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "5" });
    const bomb = s.put("Time Bomb", { ...real("Time Bomb") });
    s.g.cards[bomb]!.counters = { time: 3 };
    s.g = act(s.g, "p1", { type: "nextStep", to: "main1" });
    s.g.players.p1!.manaPool = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 1 } as never;
    const life = s.g.players.p2!.life;
    s.g = act(s.g, "p1", { type: "activateAbility", cardId: bomb, index: 0 });
    for (let i = 0; i < 20 && s.g.stack.length > 0; i++) s.g = act(s.g, s.g.priority!.playerId, { type: "passPriority" });
    expect(s.g.players.p2!.life).toBe(life - 3);
    expect(s.g.cards[bear]!.damage).toBe(3);
  });
});

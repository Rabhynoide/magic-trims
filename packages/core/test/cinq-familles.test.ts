// Cinq familles d'effets (issues #56, #50, #60, #52, #65) : textes Oracle exacts, lecture et comportement.
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { copySpellOnStack } from "../src/reducer.js";
import { applyAction } from "./preparation.js";
import { parseTriggerCondition, parsePermanentAbilities } from "../src/triggers.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Texte Oracle exact de chaque carte (Scryfall, 2026-12-01). */
const ORACLE: Record<string, { typeLine: string; oracleText: string; manaCost: string; power?: string; toughness?: string }> = {
  "Rogue Kavu": { typeLine: "Creature — Kavu", oracleText: "Whenever this creature attacks alone, it gets +2/+0 until end of turn.", manaCost: "{1}{R}", power: "1", toughness: "1" },
  "Boros Elite": { typeLine: "Creature — Human Soldier", oracleText: "Battalion — Whenever this creature and at least two other creatures attack, this creature gets +2/+2 until end of turn.", manaCost: "{W}", power: "1", toughness: "1" },
  "High-Rise Sawjack": { typeLine: "Creature — Elf Citizen", oracleText: "Reach (This creature can block creatures with flying.)\nWhenever this creature blocks a creature with flying, this creature gets +2/+0 until end of turn.", manaCost: "{2}{G}", power: "2", toughness: "3" },
  "Fresh-Faced Recruit": { typeLine: "Creature — Human Soldier", oracleText: "During your turn, this creature has first strike.", manaCost: "{1}{R/W}", power: "2", toughness: "1" },
  "Vile Deacon": { typeLine: "Creature — Human Cleric", oracleText: "Whenever this creature attacks, it gets +X/+X until end of turn, where X is the number of Clerics on the battlefield.", manaCost: "{2}{B}{B}", power: "2", toughness: "2" },
  "Soul's Attendant": { typeLine: "Creature — Human Cleric", oracleText: "Whenever another creature enters, you may gain 1 life.", manaCost: "{W}", power: "1", toughness: "1" },
  "Grotag Bug-Catcher": { typeLine: "Creature — Goblin Warrior", oracleText: "Trample\nWhenever this creature attacks, it gets +1/+0 until end of turn for each creature in your party. (Your party consists of up to one each of Cleric, Rogue, Warrior, and Wizard.)", manaCost: "{1}{R}", power: "1", toughness: "2" },
  "Disposal Mummy": { typeLine: "Creature — Zombie Jackal", oracleText: "When this creature enters, exile target card from an opponent's graveyard.", manaCost: "{2}{W}", power: "2", toughness: "3" },
  "Chrome Companion": { typeLine: "Artifact Creature — Dog", oracleText: "Whenever this creature becomes tapped, you gain 1 life.\n{2}, {T}: Put target card from a graveyard on the bottom of its owner's library.", manaCost: "{2}", power: "2", toughness: "1" },
  "Ashiok's Forerunner": {
    typeLine: "Creature — Human Wizard",
    oracleText:
      "Flash\nWhen this creature enters, you may search your library and/or graveyard for a card named Ashiok, Sculptor of Fears, reveal it, and put it into your hand. If you search your library this way, shuffle.",
    manaCost: "{3}{U}{B}",
    power: "3",
    toughness: "3",
  },
  "Dragonstorm Forecaster": { typeLine: "Creature — Human Scout", oracleText: "{2}, {T}: Search your library for a card named Dragonstorm Globe or Boulderborn Dragon, reveal it, put it into your hand, then shuffle.", manaCost: "{U}", power: "0", toughness: "3" },
  "Leonin Lightscribe": { typeLine: "Creature — Cat Cleric", oracleText: "Magecraft — Whenever you cast or copy an instant or sorcery spell, creatures you control get +1/+1 until end of turn.", manaCost: "{1}{W}", power: "2", toughness: "2" },
  "Cutthroat Maneuver": { typeLine: "Instant", oracleText: "Up to two target creatures each get +1/+1 and gain lifelink until end of turn.", manaCost: "{3}{B}" },
  "Gixian Skullflayer": { typeLine: "Creature — Phyrexian Human Assassin", oracleText: "At the beginning of your upkeep, if there are three or more creature cards in your graveyard, put a +1/+1 counter on this creature.", manaCost: "{2}{B}", power: "2", toughness: "3" },
  "Demolisher Spawn": {
    typeLine: "Enchantment Creature — Horror",
    oracleText: "Trample, haste\nDelirium — Whenever this creature attacks, if there are four or more card types among cards in your graveyard, other attacking creatures get +4/+4 until end of turn.",
    manaCost: "{5}{G}{G}",
    power: "7",
    toughness: "7",
  },
  "Wingspan Mentor": { typeLine: "Creature — Human Wizard", oracleText: "When this creature enters, put a flying counter on target non-Human creature you control.\n{2}{U}, {T}: Put a +1/+1 counter on each creature you control with flying.", manaCost: "{2}{U}", power: "1", toughness: "3" },
  "Drownyard Temple": { typeLine: "Land", oracleText: "{T}: Add {C}.\n{3}: Return this card from your graveyard to the battlefield tapped.", manaCost: "" },
  Dissipate: { typeLine: "Instant", oracleText: "Counter target spell. If that spell is countered this way, exile it instead of putting it into its owner's graveyard.", manaCost: "{1}{U}{U}" },
  "Puncturing Blow": { typeLine: "Sorcery", oracleText: "Puncturing Blow deals 5 damage to target creature. If that creature would die this turn, exile it instead.", manaCost: "{2}{R}{R}" },
};

function real(name: string): CardData {
  const c = ORACLE[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost, ...(c.power ? { power: c.power, toughness: c.toughness } : {}) });
}

/** Met une carte de la main du joueur sur le champ de bataille (sans mal d'invocation). */
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  g.cards[id]!.tapped = false;
  return [g, id];
}

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const power = (g: GameState, id: string) => creatureStats(g, g.cards[id]!).power;
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}" });

function attack(g: GameState, attackers: string[]): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: attackers.map((cardId) => ({ cardId, defender: "p2" })) } as GameAction);
  return resolveAll(g);
}

describe("Cinq familles : les cartes sont lues en entier", () => {
  it.each(Object.keys(ORACLE))("%s", (name) => {
    expect(cardSupport(real(name)).level).toBe("full");
  });
});

describe("Bonus temporaires (#56)", () => {
  it("« attacks alone » : +2/+0 seulement si la créature attaque seule", () => {
    let g = toMain(newTestGame(2));
    let kavu: string;
    [g, kavu] = put(g, "p1", real("Rogue Kavu"));
    const alone = attack(g, [kavu]);
    expect(power(alone, kavu)).toBe(3);
    let other: string;
    [g, other] = put(g, "p1", bear(), 1);
    const two = attack(g, [kavu, other]);
    expect(power(two, kavu)).toBe(1);
  });

  it("Bataillon : +2/+2 avec au moins deux autres attaquantes", () => {
    let g = toMain(newTestGame(2));
    let elite: string, a: string, b: string;
    [g, elite] = put(g, "p1", real("Boros Elite"));
    [g, a] = put(g, "p1", bear("A"), 1);
    [g, b] = put(g, "p1", bear("B"), 2);
    const three = attack(g, [elite, a, b]);
    expect(power(three, elite)).toBe(3);
    const two = attack(g, [elite, a]);
    expect(power(two, elite)).toBe(1);
  });

  it("« blocks a creature with flying » se lit (condition de combat avec mot-clé)", () => {
    const cond = parseTriggerCondition("~ blocks a creature with flying");
    expect(cond).toMatchObject({ on: "combat", attacks: false, blocks: true, blocksKeyword: "flying" });
    expect(parsePermanentAbilities(real("High-Rise Sawjack").oracleText, "High-Rise Sawjack", "Creature — Elf Citizen").triggers).toHaveLength(1);
  });

  it("« During your turn » : l'initiative seulement pendant son tour", () => {
    let g = toMain(newTestGame(2));
    let recruit: string;
    [g, recruit] = put(g, "p1", real("Fresh-Faced Recruit"));
    expect(hasKeyword(g, g.cards[recruit]!, "First strike")).toBe(true);
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p2");
    expect(hasKeyword(g, g.cards[recruit]!, "First strike")).toBe(false);
  });

  it("Magecraft : un sort lancé comme une copie déclenchent chacun la capacité", () => {
    expect(parseTriggerCondition("you cast or copy an instant or sorcery spell")).toMatchObject({ on: "cast", whose: "you", orCopy: true });
    let g = toMain(newTestGame(2));
    let scribe: string, spell: string;
    [g, scribe] = put(g, "p1", real("Leonin Lightscribe"));
    [g, spell] = inHand(g, "p1", fakeCard("Pensée", { typeLine: "Instant", oracleText: "", manaCost: "{U}" }), 1);
    g = mana(g, "p1", "U");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = structuredClone(g);
    copySpellOnStack(g, g.cards[spell]!, "p1");
    g = resolveAll(g);
    // Lancer (+1/+1) puis copier (+1/+1) : deux déclenchements.
    expect(power(g, scribe)).toBe(4);
  });

  it("« Up to two target creatures each get +1/+1 and gain lifelink » : une cible facultative par créature", () => {
    const parsed = parseSpellEffects(real("Cutthroat Maneuver").oracleText, "Cutthroat Maneuver");
    expect(parsed.unknown).toEqual([]);
    expect(parsed.targets).toHaveLength(2);
    expect(parsed.targets.every((t) => t.upTo)).toBe(true);
    expect(parsed.effects.filter((e) => e.type === "pumpTarget")).toHaveLength(2);
  });
});

describe("Quantités « pour chaque » (#50)", () => {
  it("Vile Deacon : +X/+X, X = les Clercs sur le champ de bataille", () => {
    let g = toMain(newTestGame(2));
    let deacon: string;
    [g, deacon] = put(g, "p1", real("Vile Deacon"));
    [g] = put(g, "p2", real("Soul's Attendant"));
    const after = attack(g, [deacon]);
    // Deux Clercs (le Diacre et l'Assistant de l'adversaire) : 2 + 2.
    expect(power(after, deacon)).toBe(4);
  });

  it("Grotag Bug-Catcher : +1/+0 par créature du groupe (une créature ne remplit qu'un rôle)", () => {
    let g = toMain(newTestGame(2));
    let grotag: string;
    [g, grotag] = put(g, "p1", real("Grotag Bug-Catcher"));
    [g] = put(g, "p1", fakeCard("Prêtre-voleur", { typeLine: "Creature — Human Cleric Rogue", power: "1", toughness: "1" }), 1);
    [g] = put(g, "p1", fakeCard("Autre prêtre", { typeLine: "Creature — Human Cleric", power: "1", toughness: "1" }), 2);
    const after = attack(g, [grotag]);
    // Guerrier (Grotag) + Clerc ou Voleur : les deux Clercs ne comptent qu'une fois, le Prêtre-voleur prend le rôle de Voleur → 3.
    expect(power(after, grotag)).toBe(1 + 3);
  });
});

describe("Capacités conférées / conditions d'état (#60)", () => {
  it("« you may gain 1 life » : facultatif, se lit comme un gain de PV", () => {
    const t = parsePermanentAbilities(real("Soul's Attendant").oracleText, "Soul's Attendant", "Creature — Human Cleric").triggers[0]!;
    expect(t.optional).toBe(true);
    expect(t.effects.effects[0]).toMatchObject({ type: "life", who: "you", amount: 1 });
  });

  it("Délire : la condition est portée par la capacité (603.4)", () => {
    const t = parsePermanentAbilities(real("Demolisher Spawn").oracleText, "Demolisher Spawn", "Enchantment Creature — Horror").triggers[0]!;
    expect(t.ifState?.condition).toMatchObject({ kind: "count", min: 4 });
    const s = parsePermanentAbilities(real("Gixian Skullflayer").oracleText, "Gixian Skullflayer", "Creature — Phyrexian Human Assassin").triggers[0]!;
    expect(s.ifState?.condition).toMatchObject({ kind: "count", min: 3 });
  });

  it("Gixian Skullflayer : le marqueur n'arrive que s'il y a trois créatures au cimetière", () => {
    let g = toMain(newTestGame(2));
    let sk: string;
    [g, sk] = put(g, "p1", real("Gixian Skullflayer"));
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = resolveAll(g);
    expect(g.cards[sk]!.counters["+1/+1"] ?? 0).toBe(0);
    for (let i = 0; i < 3; i++) {
      const id = g.players.p1!.zones.hand[0]!;
      g.cardData[g.cards[id]!.cardId] = { ...bear(`Mort ${i}`), id: g.cards[id]!.cardId };
      g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    }
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = resolveAll(g);
    expect(g.cards[sk]!.counters["+1/+1"] ?? 0).toBe(1);
  });

  it("Wingspan Mentor : marqueur sur chaque créature avec le vol (le filtre « you control with flying »)", () => {
    const p = parseSpellEffects("Put a +1/+1 counter on each creature you control with flying.", "~");
    expect(p.unknown).toEqual([]);
    expect(p.effects[0]).toMatchObject({ type: "counterAll", filter: { withKeyword: "flying", controller: "you" } });
  });
});

describe("Retour depuis le cimetière (#52)", () => {
  it("Disposal Mummy : exile la carte d'un cimetière adverse, pas celle du sien", () => {
    const p = parseSpellEffects("Exile target card from an opponent's graveyard.", "~");
    expect(p.unknown).toEqual([]);
    expect(p.targets[0]!.graveyard).toMatchObject({ whose: "opponent" });
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string;
    const give = (pid: string, name: string): string => {
      const id = g.players[pid]!.zones.hand[0]!;
      g.cardData[g.cards[id]!.cardId] = { ...bear(name), id: g.cards[id]!.cardId };
      g = act(g, pid, { type: "moveCard", cardId: id, to: "graveyard", force: true });
      return id;
    };
    mine = give("p1", "Mon ours");
    theirs = give("p2", "Ours adverse");
    let mummy: string;
    [g, mummy] = inHand(g, "p1", real("Disposal Mummy"));
    g = mana(g, "p1", "CCW");
    g = act(g, "p1", { type: "castSpell", cardId: mummy });
    g = resolveAll(g);
    // Une seule cible légale (le cimetière de l'adversaire) : choisie d'office ; la carte du cimetière du lanceur n'est pas visée.
    expect(g.cards[mine]!.zone).toBe("graveyard");
    expect(g.cards[theirs]!.zone).toBe("exile");
  });

  it("Chrome Companion : la carte d'un cimetière va sous la bibliothèque de son propriétaire", () => {
    const p = parseSpellEffects("Put target card from a graveyard on the bottom of its owner's library.", "~");
    expect(p.unknown).toEqual([]);
    expect(p.effects[0]).toMatchObject({ type: "fromGraveyard", to: "libraryBottom" });
  });

  it("Drownyard Temple : revient tapped depuis le cimetière", () => {
    const a = parsePermanentAbilities(real("Drownyard Temple").oracleText, "Drownyard Temple", "Land").activated;
    const back = a.find((x) => x.effects.effects.some((e) => e.type === "returnSelfToBattlefield"));
    expect(back?.effects.effects[0]).toMatchObject({ type: "returnSelfToBattlefield", tapped: true });
  });

  it("Ashiok's Forerunner et Dragonstorm Forecaster : la recherche d'une carte nommée", () => {
    const a = parseSpellEffects("Search your library and/or graveyard for a card named Ashiok, Sculptor of Fears, reveal it, and put it into your hand. If you search your library this way, shuffle.", "~");
    expect(a.unknown).toEqual([]);
    expect(a.effects[0]).toMatchObject({ type: "search", names: ["Ashiok, Sculptor of Fears"], alsoGraveyard: true, to: "hand" });
    const d = parseSpellEffects("Search your library for a card named Dragonstorm Globe or Boulderborn Dragon, reveal it, put it into your hand, then shuffle.", "~");
    expect(d.unknown).toEqual([]);
    expect(d.effects[0]).toMatchObject({ type: "search", names: ["Dragonstorm Globe", "Boulderborn Dragon"] });
  });
});

describe("Remplacement et prévention (#65)", () => {
  it("Puncturing Blow : la créature qui aurait dû mourir est exilée", () => {
    let g = toMain(newTestGame(2));
    let victim: string, blow: string;
    [g, victim] = put(g, "p2", bear());
    [g, blow] = inHand(g, "p1", real("Puncturing Blow"));
    g = mana(g, "p1", "CCRR");
    g = act(g, "p1", { type: "castSpell", cardId: blow, targets: [{ kind: "card", id: victim }] });
    g = resolveAll(g);
    expect(g.cards[victim]!.zone).toBe("exile");
  });

  it("Puncturing Blow : une créature qui survit n'est pas exilée", () => {
    let g = toMain(newTestGame(2));
    let victim: string, blow: string;
    [g, victim] = put(g, "p2", fakeCard("Géant", { typeLine: "Creature — Giant", power: "6", toughness: "6" }));
    [g, blow] = inHand(g, "p1", real("Puncturing Blow"));
    g = mana(g, "p1", "CCRR");
    g = act(g, "p1", { type: "castSpell", cardId: blow, targets: [{ kind: "card", id: victim }] });
    g = resolveAll(g);
    expect(g.cards[victim]!.zone).toBe("battlefield");
    expect(g.cards[victim]!.damage).toBe(5);
  });

  it("Puncturing Blow dans la file 616.1 : le remplacement de soi-même de la créature passe d'abord (616.1a)", () => {
    let g = toMain(newTestGame(2));
    let victim: string, blow: string;
    [g, victim] = put(g, "p2", fakeCard("Ours têtu", { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "If this creature would die, shuffle it into its owner's library instead." }));
    [g, blow] = inHand(g, "p1", real("Puncturing Blow"));
    g = mana(g, "p1", "CCRR");
    g = act(g, "p1", { type: "castSpell", cardId: blow, targets: [{ kind: "card", id: victim }] });
    g = resolveAll(g);
    // Mélangée dans la bibliothèque (nouvel objet, 400.7), pas exilée.
    const named = (zone: "library" | "exile") => g.players.p2!.zones[zone].filter((id) => g.cardData[g.cards[id]!.cardId]?.name === "Ours têtu").length;
    expect(named("library")).toBe(1);
    expect(named("exile")).toBe(0);
  });

  it("« If a creature dealt damage this way would die this turn » après des blessures à plusieurs cibles ; « that creature » après un effet non ciblé", () => {
    const multi = "Twin Bolt deals 3 damage to each of up to two target creatures. If a creature dealt damage this way would die this turn, exile it instead.";
    expect(parseSpellEffects(multi, "Twin Bolt").effects.filter((e) => e.type === "exileIfDies")).toHaveLength(2);
    const rebuke = "Narset's Rebuke deals 5 damage to target creature. Add {U}{R}{W}. If that creature would die this turn, exile it instead.";
    expect(parseSpellEffects(rebuke, "Narset's Rebuke")).toMatchObject({ unknown: [] });
    let g = toMain(newTestGame(2));
    let a: string, b: string, bolt: string;
    [g, a] = put(g, "p2", bear());
    [g, b] = put(g, "p2", bear(), 0);
    [g, bolt] = inHand(g, "p1", fakeCard("Twin Bolt", { typeLine: "Instant", oracleText: multi, manaCost: "{R}" }));
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "card", id: a }, { kind: "card", id: b }] });
    g = resolveAll(g);
    expect(g.cards[a]!.zone).toBe("exile");
    expect(g.cards[b]!.zone).toBe("exile");
  });

  it("Dissipate : le sort contré est exilé au lieu d'aller au cimetière", () => {
    const parsed = parseSpellEffects(real("Dissipate").oracleText, "Dissipate");
    expect(parsed.unknown).toEqual([]);
    expect(parsed.effects[0]).toMatchObject({ type: "counter", instead: "exile" });
    let g = toMain(newTestGame(2));
    let spell: string, counter: string;
    [g, spell] = inHand(g, "p1", fakeCard("Éclair", { typeLine: "Instant", oracleText: "", manaCost: "{R}" }));
    [g, counter] = inHand(g, "p2", real("Dissipate"), 0);
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = act(g, "p1", { type: "passPriority" });
    g = mana(g, "p2", "CUU");
    g = act(g, "p2", { type: "castSpell", cardId: counter, targets: [{ kind: "card", id: spell }] });
    g = resolveAll(g);
    expect(g.cards[spell]!.zone).toBe("exile");
  });
});

import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Une carte avec son texte Oracle exact (fichier des préconstruits). */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, ...extra });
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const bear = (name = "Ours", extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", ...extra });

/** p1 attaque p2 avec ces créatures ; p2 peut ensuite lancer un éphémère avant les blessures. */
function attack(g: GameState, attackers: string[]): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: attackers.map((cardId) => ({ cardId, defender: "p2" })) });
  return g;
}
const toDamage = (g: GameState) => act(g, "p1", { type: "nextStep", to: "combatDamage" });

describe("Prévention des blessures (615) : sorts jusqu'à la fin du tour", () => {
  it("les cartes lues sont entièrement gérées", () => {
    for (const name of ["Darkness", "Obscuring Haze", "Spore Frog", "Fog Bank", "Guard Gomazoa", "Seraph of the Sword", "Arachnogenesis"]) {
      expect(cardSupport(real(name)), name).toMatchObject({ level: "full", unknown: [] });
    }
  });

  it("Darkness : aucune blessure de combat ce tour, mais la prévention cesse au tour suivant", () => {
    let g = newTestGame(2);
    let a: string, darkness: string;
    [g, a] = put(g, "p1", bear());
    [g, darkness] = inHand(g, "p2", real("Darkness", { manaCost: "{B}", manaValue: 1, colors: ["B"] }));
    g = attack(g, [a]);
    g = mana(g, "p2", "B");
    g = act(g, "p2", { type: "castSpell", cardId: darkness });
    g = resolveAll(g);
    g = toDamage(g);
    expect(g.players.p2!.life).toBe(40);
    expect(g.damagePreventions).toHaveLength(1);
    g = endTurn(g, "p1");
    expect(g.damagePreventions).toBeUndefined();
  });

  it("Galadhrim Ambush : seules les blessures des créatures qui ne sont pas des Elfes sont prévenues", () => {
    let g = newTestGame(2);
    let ogre: string, elf: string, ambush: string;
    [g, ogre] = put(g, "p1", bear("Ours", { power: "3", toughness: "3" }));
    [g, elf] = put(g, "p1", fakeCard("Elfe", { typeLine: "Creature — Elf", power: "1", toughness: "1" }), 1);
    [g, ambush] = inHand(g, "p2", real("Galadhrim Ambush", { manaCost: "{3}{G}", manaValue: 4, colors: ["G"] }));
    g = attack(g, [ogre, elf]);
    g = mana(g, "p2", "CCCG");
    g = act(g, "p2", { type: "castSpell", cardId: ambush });
    g = resolveAll(g);
    g = toDamage(g);
    expect(g.players.p2!.life).toBe(39);
  });

  it("Obscuring Haze : les blessures des créatures des adversaires du lanceur sont prévenues", () => {
    let g = newTestGame(2);
    let a: string, haze: string;
    [g, a] = put(g, "p1", bear());
    [g, haze] = inHand(g, "p2", real("Obscuring Haze", { manaCost: "{G}", manaValue: 1, colors: ["G"] }));
    g = attack(g, [a]);
    g = mana(g, "p2", "G");
    g = act(g, "p2", { type: "castSpell", cardId: haze });
    g = resolveAll(g);
    g = toDamage(g);
    expect(g.players.p2!.life).toBe(40);
  });

  it("Take the Bait : seules les blessures faites à son lanceur sont prévenues, pas celles faites à un autre joueur", () => {
    let g = newTestGame(3);
    let a: string, b: string, bait: string;
    [g, a] = put(g, "p1", bear("Vers Bruno"));
    [g, b] = put(g, "p1", bear("Vers Chloé"), 1);
    [g, bait] = inHand(g, "p2", real("Take the Bait", { manaCost: "{1}{W}", manaValue: 2, colors: ["W"] }));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }, { cardId: b, defender: "p3" }] });
    g = mana(g, "p2", "CW");
    g = act(g, "p2", { type: "castSpell", cardId: bait });
    g = resolveAll(g);
    g = toDamage(g);
    expect(g.players.p2!.life).toBe(40);
    expect(g.players.p3!.life).toBe(38);
  });

  it("Spore Frog : se sacrifie pour prévenir toutes les blessures de combat du tour", () => {
    let g = newTestGame(2);
    let a: string, frog: string;
    [g, a] = put(g, "p1", bear());
    [g, frog] = put(g, "p2", real("Spore Frog", { power: "1", toughness: "1" }), 1);
    g = attack(g, [a]);
    g = act(g, "p2", { type: "activateAbility", cardId: frog, index: 0 });
    g = resolveAll(g);
    expect(g.cards[frog]!.zone).toBe("graveyard");
    g = toDamage(g);
    expect(g.players.p2!.life).toBe(40);
  });

  it("sans prévention, les mêmes blessures sont bien infligées", () => {
    let g = newTestGame(2);
    let a: string;
    [g, a] = put(g, "p1", bear());
    g = attack(g, [a]);
    g = toDamage(g);
    expect(g.players.p2!.life).toBe(38);
  });
});

describe("Prévention des blessures (615) : statiques d'un permanent", () => {
  it("Guard Gomazoa : les blessures de combat qu'il reçoit sont prévenues", () => {
    let g = newTestGame(2);
    let a: string, gomazoa: string;
    [g, a] = put(g, "p1", bear("Ours", { power: "5", toughness: "5" }));
    [g, gomazoa] = put(g, "p2", real("Guard Gomazoa", { power: "0", toughness: "3" }), 1);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: gomazoa, attackerId: a }] });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    expect(g.cards[gomazoa]!.zone).toBe("battlefield");
    expect(g.cards[gomazoa]!.damage ?? 0).toBe(0);
  });

  it("Fog Bank : prévient aussi les blessures qu'il inflige", () => {
    let g = newTestGame(2);
    let a: string, bank: string;
    [g, a] = put(g, "p1", bear("Ours", { power: "5", toughness: "5" }));
    [g, bank] = put(g, "p2", real("Fog Bank", { power: "0", toughness: "2" }), 1);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: bank, attackerId: a }] });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    expect(g.cards[bank]!.zone).toBe("battlefield");
    expect(g.cards[a]!.damage ?? 0).toBe(0);
  });
});

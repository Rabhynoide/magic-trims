import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { legalActions } from "../src/ia/coups.js";
import { cardSupport, kickerEffects, parseSpellEffects } from "../src/effects.js";
import { kickerInfo } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// 702.33g / 601.2c : les cibles d'une partie qui n'a d'effet que si le sort est kické ne se choisissent que s'il l'est ;
// celles de la phrase remplacée par « If this spell was kicked, … instead » seulement s'il ne l'est pas.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("action acceptée");
  return r.error;
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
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
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });

const tearAsunder = fakeCard("Tear Asunder", {
  typeLine: "Instant",
  manaCost: "{1}{G}",
  manaValue: 2,
  oracleText: "Kicker {1}{B} (You may pay an additional {1}{B} as you cast this spell.)\nExile target artifact or enchantment. If this spell was kicked, exile target nonland permanent instead.",
});
const jilt = fakeCard("Jilt", {
  typeLine: "Instant",
  manaCost: "{1}{U}",
  manaValue: 2,
  oracleText: "Kicker {1}{R} (You may pay an additional {1}{R} as you cast this spell.)\nReturn target creature to its owner's hand. If this spell was kicked, it deals 2 damage to another target creature.",
});
const bear = fakeCard("Grizzly Bears", { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, power: "2", toughness: "2" });
const relic = fakeCard("Relic", { typeLine: "Artifact", manaCost: "{1}", manaValue: 1 });

const saprolingMigration = fakeCard("Saproling Migration", {
  typeLine: "Sorcery",
  manaCost: "{1}{G}",
  colors: ["G"],
  oracleText: "Kicker {4} (You may pay an additional {4} as you cast this spell.)\nCreate two 1/1 green Saproling creature tokens. If this spell was kicked, create four of those tokens instead.",
});

describe("Kicker : cibles qui dépendent du kicker (702.33g)", () => {
  it("Tear Asunder sans kicker : seule la cible « artefact ou enchantement » est demandée", () => {
    let g = toMain(newTestGame(2));
    let spell: string, art: string, creature: string;
    [g, art] = put(g, "p2", relic);
    [g, creature] = put(g, "p2", bear, 1);
    [g, spell] = inHand(g, "p1", tearAsunder);
    g = mana(g, "p1", "GG");
    // La créature n'est pas une cible légale sans kicker, et une seconde cible est de trop.
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: creature }] })).toBeTruthy();
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: art }, { kind: "card", id: creature }] })).toBeTruthy();
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: art }] });
    g = resolveAll(g);
    expect(g.cards[art]!.zone).toBe("exile");
    expect(g.cards[creature]!.zone).toBe("battlefield");
  });

  it("Tear Asunder kické : une seule cible, « permanent non-terrain », exilée", () => {
    let g = toMain(newTestGame(2));
    let spell: string, art: string, creature: string;
    [g, art] = put(g, "p2", relic);
    [g, creature] = put(g, "p2", bear, 1);
    [g, spell] = inHand(g, "p1", tearAsunder);
    g = mana(g, "p1", "GGBB");
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, kicked: true, targets: [{ kind: "card", id: art }, { kind: "card", id: creature }] })).toBeTruthy();
    g = act(g, "p1", { type: "castSpell", cardId: spell, kicked: true, targets: [{ kind: "card", id: creature }] });
    g = resolveAll(g);
    expect(g.cards[creature]!.zone).toBe("exile");
    expect(g.cards[art]!.zone).toBe("battlefield");
  });

  it("Saproling Migration : deux jetons sans kicker, quatre (et pas zéro) avec (brique « instead », #846)", () => {
    for (const kicked of [false, true]) {
      let g = toMain(newTestGame(2));
      let spell: string;
      [g, spell] = inHand(g, "p1", saprolingMigration);
      g = mana(g, "p1", "GGGGGG");
      const before = g.players.p1!.zones.battlefield.length;
      g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, kicked, targets: [] }));
      expect(g.players.p1!.zones.battlefield.length - before).toBe(kicked ? 4 : 2);
    }
  });

  it("Jilt sans kicker : une seule cible ; kické : la seconde cible subit 2 blessures", () => {
    let g = toMain(newTestGame(2));
    let spell: string, a: string, b: string;
    [g, a] = put(g, "p2", bear);
    [g, b] = put(g, "p2", bear, 1);
    [g, spell] = inHand(g, "p1", jilt);
    let h = mana(g, "p1", "UU");
    expect(refuse(h, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: a }, { kind: "card", id: b }] })).toBeTruthy();
    h = resolveAll(act(h, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: a }] }));
    expect(h.cards[a]!.zone).toBe("hand");
    expect(h.cards[b]!.zone).toBe("battlefield");

    h = mana(g, "p1", "UURR");
    h = resolveAll(act(h, "p1", { type: "castSpell", cardId: spell, kicked: true, targets: [{ kind: "card", id: a }, { kind: "card", id: b }] }));
    expect(h.cards[a]!.zone).toBe("hand");
    expect(h.cards[b]!.zone).toBe("graveyard");
  });

  it("le bot lance Tear Asunder avec ou sans kicker en donnant le bon nombre de cibles", () => {
    let g = toMain(newTestGame(2));
    let spell: string, creature: string;
    [g, creature] = put(g, "p2", bear);
    [g, spell] = inHand(g, "p1", tearAsunder);
    g = mana(g, "p1", "GGBB");
    // Sans artefact ni enchantement adverse, seul le lancer kické a une cible légale.
    const casts = legalActions(g, "p1").actions.filter((a) => a.type === "castSpell" && a.cardId === spell);
    expect(casts).toEqual([expect.objectContaining({ kicked: true, targets: [{ kind: "card", id: creature }] })]);
  });
});

const skydiver = fakeCard("Thieving Skydiver", {
  typeLine: "Creature — Merfolk Rogue",
  manaCost: "{1}{U}",
  manaValue: 2,
  power: "2",
  toughness: "1",
  oracleText:
    "Kicker {X}. X can't be 0. (You may pay an additional {X} as you cast this spell.)\nFlying\nWhen this creature enters, if it was kicked, gain control of target artifact with mana value X or less. If that artifact is an Equipment, attach it to this creature.",
});
const sword = fakeCard("Bonesplitter", { typeLine: "Artifact — Equipment", manaCost: "{1}", manaValue: 1, oracleText: "Equipped creature gets +2/+0.\nEquip {1}" });
const sacrament = fakeCard("Sadistic Sacrament", {
  typeLine: "Sorcery",
  manaCost: "{B}{B}{B}",
  manaValue: 3,
  oracleText:
    "Kicker {7} (You may pay an additional {7} as you cast this spell.)\nSearch target player's library for up to three cards, exile them, then that player shuffles. If this spell was kicked, instead search that player's library for up to fifteen cards, exile them, then that player shuffles.",
});

describe("Kicker {X}. X can't be 0 (Thieving Skydiver) et kicker « instead » (Sadistic Sacrament)", () => {
  it("les deux cartes sont entièrement gérées", () => {
    expect(cardSupport(skydiver)).toMatchObject({ level: "full", unknown: [] });
    expect(cardSupport(sacrament)).toMatchObject({ level: "full", unknown: [] });
    expect(kickerInfo(skydiver)).toEqual({ mana: "{X}", minX: 1 });
  });

  it("Thieving Skydiver : kicker à X = 0 refusé ; à X = 1, il prend l'Équipement et s'en équipe", () => {
    let g = toMain(newTestGame(2));
    let diver: string, eq: string;
    [g, eq] = put(g, "p2", sword);
    [g, diver] = inHand(g, "p1", skydiver);
    g = mana(g, "p1", "UUU");
    expect(refuse(g, "p1", { type: "castSpell", cardId: diver, kicked: true, x: 0 })).toMatch(/X/);
    g = act(g, "p1", { type: "castSpell", cardId: diver, kicked: true, x: 1 });
    g = resolveAll(g);
    for (const id of [...g.stack]) if (g.cards[id]!.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: id, targets: [{ kind: "card", id: eq }] });
    g = resolveAll(g);
    expect(g.cards[eq]!.controllerId).toBe("p1");
    expect(g.cards[eq]!.attachedTo).toBe(diver);
  });

  it("Sadistic Sacrament : la fouille de trois cartes sans kicker, de quinze avec", () => {
    const parsed = parseSpellEffects(sacrament.oracleText, sacrament.name);
    const unkicked = kickerEffects(parsed, { kicked: false });
    const kicked = kickerEffects(parsed, { kicked: true, kickCount: 1 });
    expect(unkicked.targets).toHaveLength(1);
    expect(kicked.targets).toHaveLength(1);
    expect(unkicked.effects.map((e) => (e.type === "search" ? e.count : e.type))).toEqual([3, "shuffle"]);
    expect(kicked.effects.map((e) => (e.type === "search" ? e.count : e.type))).toEqual([15, "shuffle"]);
  });
});

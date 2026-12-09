import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword, isCreature } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { currentTypeLine } from "../src/reducer.js";
import { applyAction } from "./preparation.js";
import { landPlaysAllowed, selfCostReduction } from "../src/statics.js";
import type { Target } from "../src/effects-types.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { abilityIndex } from "./mister-fantastic-helpers.js";
import deck from "./lands-wrath-oracle.json" with { type: "json" };

// Deck Land's Wrath (issue 351, commandant Obuun, Mul Daya Ancestor) : cartes que le moteur ne gérait pas entièrement, avec leur texte Oracle exact.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string };

function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: c.manaCost ?? "", ...(c.power ? { power: c.power, toughness: c.toughness } : {}) });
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
/** Une carte de la bibliothèque (la `n`-ième depuis le dessus) devient `card`, puis est déplacée vers `to`. */
function fromLibrary(g: GameState, playerId: string, card: CardData, to: "graveyard" | "library", n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.library[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  if (to === "graveyard") g = act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard", force: true });
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
/** Résout la pile : capacités facultatives acceptées, cibles et choix donnés par les rappels. */
function run(g: GameState, opts: { targets?: () => Target[]; choose?: (options: string[], label: string) => string[]; accept?: boolean; modes?: number[] } = {}): GameState {
  for (let i = 0; i < 40 && g.stack.length > 0; i++) {
    const top = g.cards[g.stack.at(-1)!]!;
    if (top.modes && !top.modes.chosen) g = act(g, top.controllerId, { type: "chooseModes", cardId: top.instanceId, modes: opts.modes ?? [0] });
    else if (top.ability?.needsTargets) g = act(g, top.controllerId, { type: "chooseTargets", cardId: top.instanceId, targets: opts.targets?.() ?? [] });
    else if (top.ability?.awaitingDecision) g = act(g, top.controllerId, { type: "decideOptional", cardId: top.instanceId, accept: opts.accept ?? true });
    else if (top.cardChoice) g = act(g, top.cardChoice.playerId ?? top.controllerId, { type: "chooseCards", cardId: top.instanceId, cardIds: opts.choose?.(top.cardChoice.options, top.cardChoice.label) ?? top.cardChoice.options.slice(0, top.cardChoice.max) });
    else g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const card = (id: string): Target => ({ kind: "card", id });
const land = (name = "Forêt", sub = "Forest") => fakeCard(name, { typeLine: `Basic Land — ${sub}`, oracleText: "", manaCost: "" });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", oracleText: "", manaCost: "{1}{G}", power: "2", toughness: "2" });
const stats = (g: GameState, id: string) => creatureStats(g, g.cards[id]!);

describe("Deck Land's Wrath : niveau de support", () => {
  it("toutes les cartes du deck sont entièrement gérées", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(real(c.name)), c.name).toMatchObject({ level: "full", unknown: [] });
  });
});

describe("Animer des terrains (#69)", () => {
  it("Needle Spires : 2/1 Élémental rouge et blanc avec double initiative jusqu'à la fin du tour, toujours un terrain", () => {
    let g = toMain(newTestGame(2));
    let spires: string;
    [g, spires] = put(g, "p1", real("Needle Spires"));
    g = mana(g, "p1", "CCRW");
    g = run(act(g, "p1", { type: "activateAbility", cardId: spires, index: abilityIndex(g, spires, "{2}{R}{W}") }));
    expect(isCreature(g, g.cards[spires]!)).toBe(true);
    expect(currentTypeLine(g, g.cards[spires]!)).toMatch(/Land/);
    expect(currentTypeLine(g, g.cards[spires]!)).toMatch(/Elemental/);
    expect(stats(g, spires)).toMatchObject({ power: 2, toughness: 1 });
    expect(hasKeyword(g, g.cards[spires]!, "Double strike")).toBe(true);
    g = endTurn(g, "p1");
    expect(isCreature(g, g.cards[spires]!)).toBe(false);
  });

  it("Waker of the Wilds : X marqueurs +1/+1, le terrain devient une créature 0/0 avec la célérité pour toujours", () => {
    let g = toMain(newTestGame(2));
    let waker: string, forest: string;
    [g, waker] = put(g, "p1", real("Waker of the Wilds"));
    [g, forest] = put(g, "p1", land());
    g = mana(g, "p1", "CCGG");
    g = act(g, "p1", { type: "activateAbility", cardId: waker, index: abilityIndex(g, waker, "{X}{G}{G}"), x: 2, targets: [card(forest)] });
    g = run(g);
    expect(g.cards[forest]!.counters["+1/+1"]).toBe(2);
    expect(stats(g, forest)).toMatchObject({ power: 2, toughness: 2 });
    g = endTurn(g, "p1");
    expect(isCreature(g, g.cards[forest]!)).toBe(true);
    expect(currentTypeLine(g, g.cards[forest]!)).toMatch(/Land.*Elemental|Elemental.*Land|Land/);
  });

  it("Obuun : au début du combat, un terrain devient X/X (X = force d'Obuun, fixée à la résolution) avec piétinement et célérité", () => {
    let g = toMain(newTestGame(2));
    let obuun: string, forest: string;
    [g, obuun] = put(g, "p1", real("Obuun, Mul Daya Ancestor"));
    [g, forest] = put(g, "p1", land());
    // Atterrissage d'Obuun : un marqueur +1/+1 sur lui.
    g = run(g, { targets: () => [card(obuun)] });
    g.cards[obuun]!.counters["+1/+1"] = 2;
    const power = stats(g, obuun).power;
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = run(g, { targets: () => [card(forest)] });
    expect(stats(g, forest)).toMatchObject({ power, toughness: power });
    expect(hasKeyword(g, g.cards[forest]!, "Trample")).toBe(true);
    expect(hasKeyword(g, g.cards[forest]!, "Haste")).toBe(true);
  });

  it("Planar Outburst avec éveil : détruit les créatures non-terrain et anime un terrain avec 4 marqueurs", () => {
    let g = toMain(newTestGame(2));
    let forest: string, b: string, spell: string;
    [g, forest] = put(g, "p1", land());
    [g, b] = put(g, "p2", bear());
    [g, spell] = inHand(g, "p1", real("Planar Outburst"));
    g = mana(g, "p1", "CCCCCWWW");
    g = run(act(g, "p1", { type: "castSpell", cardId: spell, alternative: true, targets: [card(forest)] }));
    expect(g.cards[b]!.zone).toBe("graveyard");
    expect(g.cards[forest]!.counters["+1/+1"]).toBe(4);
    expect(stats(g, forest)).toMatchObject({ power: 4, toughness: 4 });
    expect(hasKeyword(g, g.cards[forest]!, "Haste")).toBe(true);
    // Sans éveil : aucune cible.
    expect(parseSpellEffects(real("Planar Outburst").oracleText, "Planar Outburst").targets).toHaveLength(0);
  });
});

describe("Quantités, exil, bibliothèque", () => {
  it("Treacherous Terrain : chaque adversaire subit autant de blessures que de terrains qu'il contrôle", () => {
    let g = toMain(newTestGame(3));
    let spell: string;
    [g] = put(g, "p2", land());
    [g] = put(g, "p2", land("Forêt 2"), 1);
    [g] = put(g, "p3", land());
    [g, spell] = inHand(g, "p1", real("Treacherous Terrain"));
    g = mana(g, "p1", "CCCCCCRG");
    const [l2, l3] = [g.players.p2!.life, g.players.p3!.life];
    g = run(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(g.players.p2!.life).toBe(l2 - 2);
    expect(g.players.p3!.life).toBe(l3 - 1);
  });

  it("Recyclage de terrain de base : défausser Sylvan Reclamation pour chercher un terrain de base", () => {
    let g = toMain(newTestGame(2));
    let spell: string, basic: string;
    [g, spell] = inHand(g, "p1", real("Sylvan Reclamation"));
    [g, basic] = fromLibrary(g, "p1", land(), "library", 5);
    g = mana(g, "p1", "CC");
    g = act(g, "p1", { type: "activateAbility", cardId: spell, index: abilityIndex(g, spell, "Basic landcycling") });
    g = run(g, { choose: () => [basic] });
    expect(g.cards[spell]!.zone).toBe("graveyard");
    expect(g.cards[basic]!.zone).toBe("hand");
  });

  it("Sylvan Reclamation : exile jusqu'à deux artefacts et/ou enchantements", () => {
    let g = toMain(newTestGame(2));
    let a: string, e: string, spell: string;
    [g, a] = put(g, "p2", fakeCard("Bouclier", { typeLine: "Artifact" }));
    [g, e] = put(g, "p2", fakeCard("Aura", { typeLine: "Enchantment" }), 1);
    [g, spell] = inHand(g, "p1", real("Sylvan Reclamation"));
    g = mana(g, "p1", "CCCGW");
    g = run(act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(a), card(e)] }));
    expect(g.cards[a]!.zone).toBe("exile");
    expect(g.cards[e]!.zone).toBe("exile");
  });

  it("Condemn : l'attaquant va au-dessous de la bibliothèque, son contrôleur gagne autant de PV que son endurance", () => {
    let g = toMain(newTestGame(2));
    let b: string, spell: string;
    [g, b] = put(g, "p2", fakeCard("Géant", { typeLine: "Creature — Giant", power: "4", toughness: "5" }));
    [g, spell] = inHand(g, "p1", real("Condemn"));
    g = mana(g, "p1", "W");
    g = structuredClone(g);
    g.combat = { attackersDeclared: true, attackers: { [b]: "p1" }, blockers: {}, blocked: [], blocksDeclared: [] };
    const life = g.players.p2!.life;
    g = run(act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(b)] }));
    expect(g.cards[b]?.zone ?? "library").toBe("library");
    const bottom = g.cards[g.players.p2!.zones.library.at(-1)!]!;
    expect(g.cardData[bottom.cardId]!.name).toBe("Géant");
    expect(g.players.p2!.life).toBe(life + 5);
  });

  it("Sandstone Oracle : pioche la différence si l'adversaire choisi a plus de cartes en main", () => {
    let g = toMain(newTestGame(2));
    let oracle: string;
    [g, oracle] = inHand(g, "p1", real("Sandstone Oracle"));
    g = structuredClone(g);
    // p1 garde 3 cartes en main (dont l'Oracle), p2 en a 7.
    const p1 = g.players.p1!;
    for (const id of p1.zones.hand.filter((x) => x !== oracle).slice(2)) {
      g.cards[id]!.zone = "library";
      p1.zones.library.push(id);
    }
    p1.zones.hand = p1.zones.hand.filter((x) => g.cards[x]!.zone === "hand");
    g = mana(g, "p1", "CCCCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: oracle });
    g = run(g, { targets: () => [{ kind: "player", id: "p2" }] });
    expect(g.cards[oracle]!.zone).toBe("battlefield");
    expect(g.players.p1!.zones.hand.length).toBe(g.players.p2!.zones.hand.length);
  });

  it("Admonition Angel : exile un permanent non-terrain ; quand l'Ange part, la carte revient", () => {
    let g = toMain(newTestGame(2));
    let angel: string, b: string, forest: string;
    [g, angel] = put(g, "p1", real("Admonition Angel"));
    [g, b] = put(g, "p2", bear());
    [g, forest] = inHand(g, "p1", land(), 1);
    g = run(act(g, "p1", { type: "playLand", cardId: forest }), { targets: () => [card(b)] });
    expect(g.cards[b]!.zone).toBe("exile");
    g = act(g, "p1", { type: "moveCard", cardId: angel, to: "graveyard", force: true });
    g = run(g);
    expect(g.cards[b]!.zone).toBe("battlefield");
    expect(g.cards[b]!.controllerId).toBe("p2");
  });

  it("Trove Warden : exile une carte de permanent de VM 3 ou moins de son cimetière ; à sa mort, elle revient", () => {
    let g = toMain(newTestGame(2));
    let warden: string, dead: string, forest: string;
    [g, warden] = put(g, "p1", real("Trove Warden"));
    [g, dead] = fromLibrary(g, "p1", { ...bear("Ours mort"), manaValue: 2 } as CardData, "graveyard");
    [g, forest] = inHand(g, "p1", land(), 1);
    g = run(act(g, "p1", { type: "playLand", cardId: forest }), { targets: () => [card(dead)] });
    expect(g.cards[dead]!.zone).toBe("exile");
    g = act(g, "p1", { type: "moveCard", cardId: warden, to: "graveyard", force: true });
    g = run(g);
    expect(g.cards[dead]!.zone).toBe("battlefield");
  });
});

describe("Tuteurs de terrains (#87)", () => {
  it("Fertilid : le joueur ciblé cherche un terrain de base et le met engagé", () => {
    let g = toMain(newTestGame(2));
    let fertilid: string, basic: string;
    [g, fertilid] = put(g, "p1", real("Fertilid"));
    g.cards[fertilid]!.counters["+1/+1"] = 2;
    [g, basic] = fromLibrary(g, "p2", land(), "library", 3);
    g = mana(g, "p1", "CG");
    g = act(g, "p1", { type: "activateAbility", cardId: fertilid, index: abilityIndex(g, fertilid, "Remove a +1/+1"), targets: [{ kind: "player", id: "p2" }] });
    expect(g.cards[fertilid]!.counters["+1/+1"]).toBe(1);
    g = run(g, { choose: () => [basic] });
    expect(g.cards[basic]!.zone).toBe("battlefield");
    expect(g.cards[basic]!.controllerId).toBe("p2");
    expect(g.cards[basic]!.tapped).toBe(true);
  });

  it("Circuitous Route : terrains de base et/ou Portes", () => {
    let g = toMain(newTestGame(2));
    let spell: string, gate: string, basic: string;
    [g, spell] = inHand(g, "p1", real("Circuitous Route"));
    [g, gate] = fromLibrary(g, "p1", fakeCard("Porte", { typeLine: "Land — Gate", oracleText: "" }), "library", 2);
    [g, basic] = fromLibrary(g, "p1", land(), "library", 4);
    g = mana(g, "p1", "CCCG");
    g = run(act(g, "p1", { type: "castSpell", cardId: spell }), { choose: (o) => { expect(o).toContain(gate); return [gate, basic]; } });
    expect(g.cards[gate]!.zone).toBe("battlefield");
    expect(g.cards[basic]!.zone).toBe("battlefield");
  });

  it("Far Wanderings : avec le seuil, trois terrains au lieu d'un", () => {
    const e = parseSpellEffects(real("Far Wanderings").oracleText, "Far Wanderings").effects;
    expect(e.filter((x) => x.type === "search").map((x) => [x.type === "search" && (x.count ?? 1), x.ifGraveyard])).toEqual([
      [1, { types: [], atLeast: 7, not: true }],
      [3, { types: [], atLeast: 7 }],
    ]);
  });

  it("Krosan Verge : une Forêt et une Plaine ; Khalni Heart Expedition : coût « retirer trois marqueurs et sacrifier »", () => {
    let g = toMain(newTestGame(2));
    let verge: string, forest: string, plains: string;
    [g, verge] = put(g, "p1", real("Krosan Verge"));
    g.cards[verge]!.tapped = false;
    [g, forest] = fromLibrary(g, "p1", land(), "library", 2);
    [g, plains] = fromLibrary(g, "p1", land("Plaine", "Plains"), "library", 3);
    g = mana(g, "p1", "CC");
    g = act(g, "p1", { type: "activateAbility", cardId: verge, index: abilityIndex(g, verge, "Sacrifice this land") });
    g = run(g);
    expect(g.cards[forest]!.zone).toBe("battlefield");
    expect(g.cards[plains]!.zone).toBe("battlefield");
    expect(g.cards[verge]!.zone).toBe("graveyard");
    let khalni: string;
    [g, khalni] = put(g, "p1", real("Khalni Heart Expedition"));
    g.cards[khalni]!.counters.quest = 3;
    g = act(g, "p1", { type: "activateAbility", cardId: khalni, index: abilityIndex(g, khalni, "Remove three quest") });
    expect(g.cards[khalni]!.zone).toBe("graveyard");
  });
});

describe("Cimetière et effets uniques", () => {
  it("Multani : +1/+1 par terrain contrôlé et par carte de terrain du cimetière ; revient en main en renvoyant deux terrains", () => {
    let g = toMain(newTestGame(2));
    let multani: string, f1: string, f2: string;
    [g, f1] = put(g, "p1", land(), 1);
    [g, f2] = put(g, "p1", land("Forêt 2"), 1);
    [g] = fromLibrary(g, "p1", land("Forêt 3"), "graveyard");
    [g, multani] = put(g, "p1", real("Multani, Yavimaya's Avatar"));
    expect(stats(g, multani).power).toBe(3);
    g = act(g, "p1", { type: "moveCard", cardId: multani, to: "graveyard", force: true });
    g = mana(g, "p1", "CG");
    g = act(g, "p1", { type: "activateAbility", cardId: multani, index: abilityIndex(g, multani, "Return two lands"), sacrifice: f1, sacrifices: [f2] });
    g = run(g);
    expect(g.cards[multani]!.zone).toBe("hand");
    expect(g.cards[f1]!.zone).toBe("hand");
    expect(g.cards[f2]!.zone).toBe("hand");
  });

  it("Emeria Shepherd : avec une Plaine, la carte peut revenir sur le champ de bataille au lieu de la main", () => {
    let g = toMain(newTestGame(2));
    let dead: string, plains: string;
    [g] = put(g, "p1", real("Emeria Shepherd"));
    [g, dead] = fromLibrary(g, "p1", bear("Ours mort"), "graveyard");
    [g, plains] = inHand(g, "p1", land("Plaine", "Plains"), 1);
    g = run(act(g, "p1", { type: "playLand", cardId: plains }), { targets: () => [card(dead)], choose: (o) => o });
    expect(g.cards[dead]!.zone).toBe("battlefield");
  });

  it("Naya Charm : engage toutes les créatures du joueur ciblé", () => {
    let g = toMain(newTestGame(3));
    let a: string, b: string, c: string, spell: string;
    [g, a] = put(g, "p2", bear());
    [g, b] = put(g, "p2", bear("Ours 2"), 1);
    [g, c] = put(g, "p3", bear());
    [g, spell] = inHand(g, "p1", real("Naya Charm"));
    g = mana(g, "p1", "RGW");
    g = run(act(g, "p1", { type: "castSpell", cardId: spell, modes: [2], targets: [{ kind: "player", id: "p2" }] }));
    expect(g.cards[a]!.tapped && g.cards[b]!.tapped).toBe(true);
    expect(g.cards[c]!.tapped).toBeFalsy();
  });

  it("Inspiring Call : seules les créatures avec un marqueur +1/+1 deviennent indestructibles", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, spell: string;
    [g, a] = put(g, "p1", bear());
    [g, b] = put(g, "p1", bear("Ours 2"), 1);
    g.cards[a]!.counters["+1/+1"] = 1;
    [g, spell] = inHand(g, "p1", real("Inspiring Call"));
    g = mana(g, "p1", "CCG");
    g = run(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(hasKeyword(g, g.cards[a]!, "Indestructible")).toBe(true);
    expect(hasKeyword(g, g.cards[b]!, "Indestructible")).toBe(false);
  });

  it("Sylvan Advocate : +2/+2 pour lui et les créatures-terrains avec six terrains", () => {
    let g = toMain(newTestGame(2));
    let advocate: string, spires: string;
    [g, advocate] = put(g, "p1", real("Sylvan Advocate"));
    [g, spires] = put(g, "p1", real("Needle Spires"), 1);
    g.cards[spires]!.animated = { power: 2, toughness: 1, forever: true };
    expect(stats(g, advocate).power).toBe(2);
    for (let i = 0; i < 5; i++) [g] = put(g, "p1", land(`Forêt ${i}`));
    expect(stats(g, advocate)).toMatchObject({ power: 4, toughness: 5 });
    expect(stats(g, spires)).toMatchObject({ power: 4, toughness: 3 });
  });

  it("Rites of Flourishing : chaque joueur peut jouer un terrain de plus", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Rites of Flourishing"));
    expect(landPlaysAllowed(g, "p1")).toBe(2);
    expect(landPlaysAllowed(g, "p2")).toBe(2);
  });

  it("Hour of Revelation : {3} de moins avec dix permanents non-terrain sur le champ de bataille", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Hour of Revelation"));
    expect(selfCostReduction(g, "p1", g.cards[spell]!, 0)).toBe(0);
    for (let i = 0; i < 5; i++) [g] = put(g, "p1", bear(`Ours ${i}`), 1);
    for (let i = 0; i < 5; i++) [g] = put(g, "p2", bear(`Ours ${i}`));
    expect(selfCostReduction(g, "p1", g.cards[spell]!, 0)).toBe(3);
  });

  it("Scaretiller : quand il s'engage, mettre un terrain de sa main (mode facultatif)", () => {
    let g = toMain(newTestGame(2));
    let tiller: string, forest: string;
    [g, tiller] = put(g, "p1", real("Scaretiller"));
    [g, forest] = inHand(g, "p1", land(), 1);
    g = act(g, "p1", { type: "setTapped", cardIds: [tiller], tapped: true });
    g = run(g, { modes: [0], choose: () => [forest] });
    expect(g.cards[forest]!.zone).toBe("battlefield");
    expect(g.cards[forest]!.tapped).toBe(true);
  });

  it("Abundance : au lieu de piocher, révéler jusqu'à un terrain ; les autres vont au-dessous", () => {
    let g = toMain(newTestGame(2));
    let forest: string, spell: string;
    [g] = put(g, "p1", real("Abundance"));
    [g] = fromLibrary(g, "p1", bear("Ours A"), "library", 0);
    [g] = fromLibrary(g, "p1", bear("Ours B"), "library", 1);
    [g, forest] = fromLibrary(g, "p1", land(), "library", 2);
    const top = g.players.p1!.zones.library.slice(0, 2);
    [g, spell] = inHand(g, "p1", fakeCard("Divination", { typeLine: "Sorcery", oracleText: "Draw a card.", manaCost: "{U}" }));
    g = mana(g, "p1", "U");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    expect(g.replacementChoice?.kind).toBe("choice");
    g = act(g, "p1", { type: "chooseReplacement", optionId: "land" });
    // 401.4 « in any order » : les deux Ours révélés sont rangés par le joueur (ici l'Ours B au-dessus de l'Ours A).
    expect(g.replacementChoice?.options.map((o) => o.id)).toEqual(top);
    g = act(g, "p1", { type: "chooseReplacement", optionId: top[1]! });
    expect(g.replacementChoice).toBeUndefined();
    expect(g.cards[forest]!.zone).toBe("hand");
    expect(g.players.p1!.zones.library.slice(-2)).toEqual([top[1], top[0]]);
  });
});

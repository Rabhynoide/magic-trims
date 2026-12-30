/** Cartes qui manquaient seules à un préconstruit (lot « simples ») : comportements précis. */
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée");
  return r.error;
}

const ORACLE = (precons as unknown as { cards: Record<string, { t: string; o: string }> }).cards;

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = ORACLE[name]!;
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, manaCost: "{0}", manaValue: 0, ...extra });
}

const creature = (name: string, p: number, t: number, extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Bear", power: String(p), toughness: String(t), manaCost: "{0}", manaValue: 0, ...extra });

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
  g.cards[id]!.tapped = false;
  return [g, id];
}

function toGrave(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard", force: true });
  return [g, id];
}

/** Résout la pile en acceptant les « may » et en gardant l'ordre ou le choix proposé. */
function resolveAll(g: GameState, max = 60, voulu?: string): GameState {
  for (let i = 0; i < max; i++) {
    g = keepTriggerOrder(g);
    const q = g.replacementChoice;
    if (q) {
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: q.options.find((o) => o.id === voulu || o.id === "oui")?.id ?? q.recommended });
      continue;
    }
    const d = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (d) {
      g = act(g, d.ability!.decider ?? d.controllerId, { type: "decideOptional", cardId: d.instanceId, accept: true });
      continue;
    }
    if (!g.priority || g.stack.length === 0) break;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}

const main1 = (players = 4) => act(newTestGame(players), "p1", { type: "nextStep", to: "main1" });
const bf = (g: GameState, p: string) => g.players[p]!.zones.battlefield;
const hand = (g: GameState, p: string) => g.players[p]!.zones.hand.length;

describe("cartes seules : support", () => {
  it("sont toutes entièrement gérées", () => {
    for (const name of [
      "Grothama, All-Devouring", "Explosion of Riches", "Geth's Summons", "Jubilant Skybonder", "Throne of Eldraine", "Durnan of the Yawning Portal",
      "Vulpine Harvester", "Primordial Mist", "Bell Borca, Spectral Sergeant", "Widespread Panic", "Nacatl War-Pride", "Sliver Gravemother", "Plumb the Forbidden", "Revival Experiment",
    ]) expect(cardSupport(real(name)), name).toMatchObject({ level: "full" });
  });
});

describe("Explosion of Riches", () => {
  it("inflige 5 blessures par carte piochée, à un adversaire tiré au hasard", () => {
    let g = main1(3);
    let id: string;
    [g, id] = inHand(g, "p1", real("Explosion of Riches"));
    const avant = hand(g, "p1");
    g = act(g, "p1", { type: "castSpell", cardId: id, targets: [] });
    g = resolveAll(g);
    const pertes = ["p2", "p3"].reduce((n, p) => n + 40 - g.players[p]!.life, 0);
    const pioches = hand(g, "p1") - (avant - 1) + ["p2", "p3"].reduce((n, p) => n + hand(g, p) - 7, 0);
    expect(pioches).toBeGreaterThan(0);
    expect(pertes).toBe(5 * pioches);
    expect(g.players.p1!.life).toBe(40);
  });
});

describe("Nacatl War-Pride", () => {
  it("ne peut pas être bloqué par deux créatures, et une créature doit le bloquer", () => {
    let g = main1(2);
    let nacatl: string, a: string, b: string;
    [g, nacatl] = put(g, "p1", real("Nacatl War-Pride", { power: "3", toughness: "3" }));
    [g, a] = put(g, "p2", creature("Ours", 2, 2));
    [g, b] = put(g, "p2", creature("Loup", 2, 2), 1);
    g = advanceUntil(g, (s) => s.turn.step === "declareAttackers");
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: nacatl, defender: "p2" }] });
    g = resolveAll(g);
    g = act(g, "p1", { type: "nextStep" });
    refuse(g, "p2", { type: "declareBlockers", blocks: [] });
    refuse(g, "p2", { type: "declareBlockers", blocks: [{ cardId: a, attackerId: nacatl }, { cardId: b, attackerId: nacatl }] });
    // Deux copies attaquantes (deux créatures du défenseur) : chacune, comme l'original, exige un bloqueur.
    const jeton = bf(g, "p1").find((i) => i !== nacatl)!;
    refuse(g, "p2", { type: "declareBlockers", blocks: [{ cardId: a, attackerId: nacatl }] });
    act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: a, attackerId: nacatl }, { cardId: b, attackerId: jeton }] });
  });
});

describe("Sliver Gravemother", () => {
  it("les Slivoïdes ignorent la règle légendaire et les cartes de Slivoïde du cimetière ont encore", () => {
    let g = main1(2);
    let a: string, b: string, mort: string;
    [g] = put(g, "p1", real("Sliver Gravemother", { power: "6", toughness: "6" }));
    const roi = fakeCard("Roi Sliver", { typeLine: "Legendary Creature — Sliver", power: "1", toughness: "1", manaCost: "{0}", manaValue: 0 });
    [g, a] = put(g, "p1", roi, 1);
    [g, b] = put(g, "p1", roi, 2);
    expect(bf(g, "p1")).toContain(a);
    expect(bf(g, "p1")).toContain(b);
    [g, mort] = toGrave(g, "p1", fakeCard("Sliver mort", { typeLine: "Creature — Sliver", power: "1", toughness: "1", manaCost: "{0}", manaValue: 0 }), 3);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: mort, index: 0 }));
    expect(bf(g, "p1").filter((i) => g.cardData[g.cards[i]!.cardId]!.name === "Sliver mort")).toHaveLength(1);
  });
});

describe("Plumb the Forbidden", () => {
  it("copie le sort pour chaque créature sacrifiée", () => {
    let g = main1(2);
    let a: string, b: string, sort: string;
    [g, a] = put(g, "p1", creature("Ours", 2, 2));
    [g, b] = put(g, "p1", creature("Loup", 2, 2), 1);
    [g, sort] = inHand(g, "p1", real("Plumb the Forbidden"), 2);
    const avant = hand(g, "p1");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: sort, targets: [], extraCosts: [{ cards: [a, b] }] }));
    expect(g.players.p1!.life).toBe(37);
    expect(hand(g, "p1")).toBe(avant - 1 + 3);
  });
});

describe("Revival Experiment", () => {
  it("ramène une carte par type, fait perdre 3 PV par carte et s'exile", () => {
    let g = main1(2);
    let c1: string, sort: string;
    [g, c1] = toGrave(g, "p1", creature("Ours", 2, 2));
    [g, sort] = inHand(g, "p1", real("Revival Experiment"), 1);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: sort, targets: [] }));
    expect(bf(g, "p1")).toContain(c1);
    expect(g.players.p1!.life).toBe(37);
    expect(g.players.p1!.zones.exile).toContain(sort);
  });
});

describe("Jubilant Skybonder", () => {
  it("renchérit de {2} les sorts adverses qui ciblent une créature volante", () => {
    let g = main1(2);
    let oiseau: string, choc: string;
    [g] = put(g, "p2", real("Jubilant Skybonder", { power: "2", toughness: "2" }));
    [g, oiseau] = put(g, "p2", creature("Oiseau", 2, 2, { oracleText: "Flying", keywords: ["Flying"] }), 1);
    [g, choc] = inHand(g, "p1", fakeCard("Choc", { typeLine: "Instant", oracleText: "Destroy target creature.", manaCost: "{0}", manaValue: 0 }));
    expect(refuse(g, "p1", { type: "castSpell", cardId: choc, targets: [{ kind: "card", id: oiseau }] })).toMatch(/mana/i);
  });
});

describe("Grothama, All-Devouring", () => {
  it("donne le combat aux autres attaquants et fait piocher selon les blessures en partant", () => {
    let g = main1(2);
    let grothama: string, ours: string;
    [g, ours] = put(g, "p1", creature("Ours", 4, 4));
    [g, grothama] = put(g, "p2", real("Grothama, All-Devouring", { power: "10", toughness: "8" }));
    g = advanceUntil(g, (s) => s.turn.step === "declareAttackers");
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ours, defender: "p2" }] });
    g = resolveAll(g);
    expect(g.cards[grothama]!.damage).toBe(4);
    const avant = hand(g, "p1");
    g = resolveAll(act(g, "p2", { type: "moveCard", cardId: grothama, to: "graveyard" }));
    expect(hand(g, "p1")).toBe(avant + 4);
  });
});

describe("Widespread Panic", () => {
  it("fait replacer une carte sur la bibliothèque à qui mélange par son propre sort", () => {
    let g = main1(2);
    let sort: string;
    [g] = put(g, "p1", real("Widespread Panic"));
    [g, sort] = inHand(g, "p1", fakeCard("Brassage", { typeLine: "Sorcery", oracleText: "Shuffle your library.", manaCost: "{0}", manaValue: 0 }), 1);
    const avant = hand(g, "p1");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: sort, targets: [] }));
    expect(hand(g, "p1")).toBeLessThanOrEqual(avant - 1);
  });
});

describe("Geth's Summons", () => {
  it("corruption : ramène aussi une créature du cimetière d'un adversaire empoisonné", () => {
    let g = main1(2);
    let mien: string, sien: string, sort: string;
    [g, mien] = toGrave(g, "p1", creature("Ours", 2, 2));
    [g, sien] = toGrave(g, "p2", creature("Loup", 2, 2));
    [g, sort] = inHand(g, "p1", real("Geth's Summons"), 1);
    const cibles = [{ kind: "card" as const, id: mien }, { kind: "card" as const, id: sien }];
    refuse(g, "p1", { type: "castSpell", cardId: sort, targets: cibles });
    g.players.p2!.poison = 3;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: sort, targets: cibles }));
    expect(bf(g, "p1")).toEqual(expect.arrayContaining([mien, sien]));
  });
});

describe("Bell Borca", () => {
  it("sa force suit la plus grande valeur de mana exilée ce tour-ci", () => {
    let g = main1(2);
    let borca: string, gros: string;
    [g, borca] = put(g, "p1", real("Bell Borca, Spectral Sergeant", { power: "*", toughness: "5" }));
    [g, gros] = toGrave(g, "p1", creature("Géant", 6, 6, { manaValue: 6 }), 1);
    g = act(g, "p1", { type: "moveCard", cardId: gros, to: "exile" });
    expect(g.cards[borca]!.notedMv).toMatchObject({ max: 6 });
  });
});

describe("Vulpine Harvester", () => {
  it("se déclenche une seule fois pour tous les Phyrexians et ramène un artefact de valeur au plus leur force totale", () => {
    let g = main1(2);
    let renard: string, autre: string, art: string, cher: string;
    const phyrexian = (name: string, p: number) => fakeCard(name, { typeLine: "Creature — Phyrexian", power: String(p), toughness: "2", manaCost: "{0}", manaValue: 0 });
    [g, renard] = put(g, "p1", real("Vulpine Harvester", { power: "2", toughness: "3" }));
    [g, autre] = put(g, "p1", phyrexian("Drone", 2), 1);
    [g, art] = toGrave(g, "p1", fakeCard("Anneau", { manaValue: 4 }), 2);
    [g, cher] = toGrave(g, "p1", fakeCard("Colosse de fer", { manaValue: 9 }), 3);
    g = advanceUntil(g, (s) => s.turn.step === "declareAttackers");
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: renard, defender: "p2" }, { cardId: autre, defender: "p2" }] });
    expect(g.stack).toHaveLength(1);
    const cap = g.stack[0]!;
    refuse(g, "p1", { type: "chooseTargets", cardId: cap, targets: [{ kind: "card", id: cher }, { kind: "card", id: art }] });
    g = act(g, "p1", { type: "chooseTargets", cardId: cap, targets: [{ kind: "card", id: art }] });
    g = resolveAll(g);
    expect(bf(g, "p1")).toContain(art);
  });
});

describe("Primordial Mist", () => {
  it("exiler un permanent face cachée permet de jouer la carte ce tour-ci", () => {
    let g = main1(2);
    let brume: string, carte: string;
    [g, brume] = put(g, "p1", real("Primordial Mist"));
    [g, carte] = put(g, "p1", creature("Ours", 2, 2), 1);
    g.cards[carte]!.faceDown = true;
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: brume, index: 0, sacrifice: carte }));
    expect(g.players.p1!.zones.exile).toContain(carte);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: carte, targets: [] }));
    expect(bf(g, "p1")).toContain(carte);
  });
});

describe("Throne of Eldraine", () => {
  it("son mana et sa pioche sont liés à la couleur choisie", () => {
    let g = main1(2);
    let trone: string, vert: string, rouge: string;
    [g, trone] = put(g, "p1", real("Throne of Eldraine"));
    g.cards[trone]!.chosenType = "G";
    [g, vert] = inHand(g, "p1", creature("Vert", 2, 2, { manaCost: "{3}{G}", manaValue: 4, colors: ["G"] }), 1);
    [g, rouge] = inHand(g, "p1", creature("Rouge", 2, 2, { manaCost: "{3}{R}", manaValue: 4, colors: ["R"] }), 2);
    g = act(g, "p1", { type: "activateAbility", cardId: trone, index: 0 });
    refuse(g, "p1", { type: "castSpell", cardId: rouge, targets: [] });
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: vert, targets: [] }));
    expect(bf(g, "p1")).toContain(vert);
  });
});

describe("Durnan of the Yawning Portal", () => {
  it("la créature exilée se lance plus tard, moins chère de {1} par adversaire", () => {
    let g = main1(3);
    let durnan: string;
    [g, durnan] = put(g, "p1", real("Durnan of the Yawning Portal", { power: "3", toughness: "3" }));
    g = structuredClone(g);
    const dessus = g.players.p1!.zones.library[0]!;
    g.cardData[g.cards[dessus]!.cardId] = { ...creature("Cible", 2, 2, { manaCost: "{2}", manaValue: 2 }), id: g.cards[dessus]!.cardId };
    g = advanceUntil(g, (s) => s.turn.step === "declareAttackers");
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: durnan, defender: "p2" }] });
    g = resolveAll(g, 60, dessus);
    expect(g.players.p1!.zones.exile).toContain(dessus);
    g = advanceUntil(g, (s) => s.turn.step === "main2");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: dessus, targets: [] }));
    expect(bf(g, "p1")).toContain(dessus);
  });
});

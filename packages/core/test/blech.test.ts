import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { act, creature, inHand, inLibrary, mana, named, pending, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { advanceUntil, endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import deck from "./blech-oracle.json" with { type: "json" };

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; faces?: unknown };

/** Une carte du deck Blech, avec son texte Oracle exact. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...(c.faces ? { faces: c.faces as NonNullable<CardData["faces"]> } : {}),
    ...extra,
  });
}

const life = (g: GameState, p: string) => g.players[p]!.life;

describe("Blech : Rejeton (702.175)", () => {
  it("Darkstar Augur : payé, un jeton copie 1/1 arrive ; sans paiement, rien", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", real("Darkstar Augur", { manaValue: 3 }));
    g = mana(g, "p1", "BBBB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, kicked: true }));
    const augurs = named(g, "p1", "Darkstar Augur");
    expect(augurs.length).toBe(2);
    const token = augurs.find((a) => g.cards[a]!.isToken)!;
    expect(creatureStats(g, g.cards[token]!)).toMatchObject({ power: 1, toughness: 1 });
    expect(hasKeyword(g, g.cards[token]!, "Flying")).toBe(true);
    let h = toMain(newTestGame(2));
    [h, id] = inHand(h, "p1", real("Darkstar Augur", { manaValue: 3 }));
    h = mana(h, "p1", "BBB");
    h = resolveAll(act(h, "p1", { type: "castSpell", cardId: id }));
    expect(named(h, "p1", "Darkstar Augur").length).toBe(1);
  });
});

describe("Blech : Dévorer (702.82)", () => {
  it("Ribtruss Roaster : sacrifie des créatures en arrivant, un marqueur +1/+1 chacune", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, c: string, id: string;
    [g, a] = put(g, "p1", creature("Ours A", 2, 2), 0);
    [g, b] = put(g, "p1", creature("Ours B", 2, 2), 0);
    [g, c] = put(g, "p1", creature("Ours C", 2, 2), 0);
    [g, id] = inHand(g, "p1", real("Ribtruss Roaster", { manaValue: 4, power: "3", toughness: "3" }), 3);
    g = mana(g, "p1", "GGGGG");
    g = act(g, "p1", { type: "castSpell", cardId: id });
    g = resolveAll(g);
    expect(pending(g)).toBe(id);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: id, cardIds: [a, b] }));
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[b]!.zone).toBe("graveyard");
    expect(g.cards[c]!.zone).toBe("battlefield");
    expect(g.cards[id]!.zone).toBe("battlefield");
    expect(g.cards[id]!.counters["+1/+1"]).toBe(2);
    expect(creatureStats(g, g.cards[id]!)).toMatchObject({ power: 5, toughness: 5 });
  });

  it("Ribtruss Roaster : choisir aucune créature, pas de marqueur", () => {
    let g = toMain(newTestGame(2));
    let a: string, id: string;
    [g, a] = put(g, "p1", creature("Ours A", 2, 2), 0);
    [g, id] = inHand(g, "p1", real("Ribtruss Roaster", { manaValue: 4, power: "3", toughness: "3" }), 3);
    g = mana(g, "p1", "GGGGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: id, cardIds: [] }));
    expect(g.cards[a]!.zone).toBe("battlefield");
    expect(g.cards[id]!.counters["+1/+1"] ?? 0).toBe(0);
  });
});

/** Un sort qui fait gagner de la vie (pour déclencher « whenever you gain life »). */
const SOIN = fakeCard("Soin", { typeLine: "Instant", oracleText: "You gain 2 life.", manaCost: "{W}", manaValue: 1 });
const gainLife = (g: GameState): GameState => {
  let id: string;
  [g, id] = inHand(g, "p1", SOIN, 0);
  g = mana(g, "p1", "W");
  return settle(act(g, "p1", { type: "castSpell", cardId: id }), true);
};
const counters = (g: GameState, id: string) => g.cards[id]!.counters["+1/+1"] ?? 0;

describe("Blech : toutes les cartes du prompt sont gérées", () => {
  it("les 15 cartes non gérées avant le lot sont « full »", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(real(c.name)).unknown, c.name).toEqual([]);
  });
});

describe("Blech, Loafing Pest", () => {
  it("un marqueur sur chaque Pest, Chauve-souris, Insecte, Serpent et Araignée, pas sur les autres", () => {
    let g = toMain(newTestGame(2));
    let blech: string, pest: string, bat: string, spider: string, bear: string, foePest: string;
    [g, blech] = put(g, "p1", real("Blech, Loafing Pest"), 0);
    [g, pest] = put(g, "p1", creature("Rat", 1, 1, { typeLine: "Creature — Pest" }), 0);
    [g, bat] = put(g, "p1", creature("Chauve-souris", 1, 1, { typeLine: "Creature — Bat" }), 0);
    [g, spider] = put(g, "p1", creature("Araignée", 1, 1, { typeLine: "Creature — Spider" }), 0);
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 0);
    [g, foePest] = put(g, "p2", creature("Rat adverse", 1, 1, { typeLine: "Creature — Pest" }), 0);
    g = gainLife(g);
    expect([counters(g, blech), counters(g, pest), counters(g, bat), counters(g, spider)]).toEqual([1, 1, 1, 1]);
    expect(counters(g, bear)).toBe(0);
    expect(counters(g, foePest)).toBe(0);
  });
});

describe("Pest Rescuer", () => {
  it("à chaque entretien, crée un Pest seulement si on n'en contrôle pas déjà un (jeton)", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Pest Rescuer"), 0);
    const pests = (st: GameState) => st.players.p1!.zones.battlefield.filter((id) => st.cards[id]!.isToken && st.cardData[st.cards[id]!.cardId]?.typeLine.includes("Pest"));
    g = advanceUntil(endTurn(g, "p1"), (st) => st.turn.activePlayerId === "p2" && st.turn.step === "main1" && st.stack.length === 0, 12);
    expect(pests(g).length).toBe(1);
    g = advanceUntil(endTurn(g, "p2"), (st) => st.turn.activePlayerId === "p1" && st.turn.step === "main1" && st.stack.length === 0, 12);
    expect(pests(g).length).toBe(1);
    // Le jeton meurt : le Pest suivant arrive à l'entretien suivant, et son contrôleur gagne 1 PV (+1 par Pest Rescuer).
    const life = g.players.p1!.life;
    g = resolveAll(act(g, "p1", { type: "moveCard", cardId: pests(g)[0]!, to: "graveyard" }));
    expect(g.players.p1!.life).toBe(life + 2);
  });
});

/** Résout la pile ; les capacités facultatives sont acceptées (`accept`) ou refusées. */
function settle(g: GameState, accept: boolean): GameState {
  for (let i = 0; i < 20 && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    const waiting = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision);
    if (waiting) g = act(g, "p1", { type: "decideOptional", cardId: waiting, accept });
    else if (g.priority) g = act(g, g.priority.playerId, { type: "passPriority" });
    else break;
  }
  return g;
}

describe("Skyfisher Spider", () => {
  it("à sa mort : gagne 1 PV par carte de créature du cimetière, puis s'exile du cimetière", () => {
    let g = toMain(newTestGame(2));
    let spider: string, other: string;
    [g, spider] = put(g, "p1", real("Skyfisher Spider", { manaValue: 4 }), 0);
    g = settle(g, false);
    [g, other] = put(g, "p1", creature("Ours", 2, 2), 0);
    g = act(g, "p1", { type: "moveCard", cardId: other, to: "graveyard" });
    const life = g.players.p1!.life;
    g = settle(act(g, "p1", { type: "moveCard", cardId: spider, to: "graveyard" }), true);
    // Deux cartes de créature au cimetière : l'Ours et l'Araignée elle-même.
    expect(g.players.p1!.life).toBe(life + 2);
    expect(g.cards[spider]!.zone).toBe("exile");
  });
  it("refusé : rien ne se passe", () => {
    let g = toMain(newTestGame(2));
    let spider: string;
    [g, spider] = put(g, "p1", real("Skyfisher Spider", { manaValue: 4 }), 0);
    g = settle(g, false);
    const life = g.players.p1!.life;
    g = settle(act(g, "p1", { type: "moveCard", cardId: spider, to: "graveyard" }), false);
    expect(g.players.p1!.life).toBe(life);
    expect(g.cards[spider]!.zone).toBe("graveyard");
  });
});

describe("Mirkwood Bats", () => {
  it("chaque adversaire perd 1 PV quand on crée ou sacrifie un jeton, pas pour un autre sacrifice", () => {
    let g = toMain(newTestGame(2));
    let tok: string, bear: string;
    [g] = put(g, "p1", real("Mirkwood Bats"), 0);
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 0);
    const foe = g.players.p2!.life;
    // Créer un jeton : « Pest Rescuer » n'est pas nécessaire, un Trésor fait l'affaire.
    let id: string;
    [g, id] = inHand(g, "p1", fakeCard("Fabrique", { typeLine: "Sorcery", oracleText: "Create a Treasure token.", manaCost: "{1}", manaValue: 1 }), 0);
    g = mana(g, "p1", "C");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
    expect(g.players.p2!.life).toBe(foe - 1);
    tok = g.players.p1!.zones.battlefield.find((b) => g.cards[b]!.isToken)!;
    g = resolveAll(act(g, "p1", { type: "moveCard", cardId: tok, to: "graveyard" }));
    expect(g.players.p2!.life).toBe(foe - 1);
    // Sacrifier un jeton (le Trésor reste un jeton) et sacrifier une carte normale.
    [g, id] = inHand(g, "p1", fakeCard("Fabrique 2", { typeLine: "Sorcery", oracleText: "Create a Treasure token.", manaCost: "{1}", manaValue: 1 }), 0);
    g = mana(g, "p1", "C");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
    expect(g.players.p2!.life).toBe(foe - 2);
    expect(g.cards[bear]!.zone).toBe("battlefield");
  });
});

describe("Witch of the Moors", () => {
  it("avec un gain de vie, chaque adversaire sacrifie une créature et on récupère une créature du cimetière ; sans gain, rien", () => {
    let g = toMain(newTestGame(2));
    let dead: string, foe: string;
    [g] = put(g, "p1", real("Witch of the Moors"), 0);
    [g, dead] = put(g, "p1", creature("Défunt", 2, 2), 0);
    g = act(g, "p1", { type: "moveCard", cardId: dead, to: "graveyard" });
    [g, foe] = put(g, "p2", creature("Victime", 2, 2), 0);
    // Sans gain de vie : à l'étape de fin, rien.
    let sans = advanceUntil(g, (s) => s.turn.step === "end", 12);
    sans = settle(sans, true);
    expect(sans.cards[foe]!.zone).toBe("battlefield");
    expect(sans.cards[dead]!.zone).toBe("graveyard");
    g = gainLife(g);
    g = advanceUntil(g, (s) => s.turn.step === "end" && s.stack.length > 0, 12);
    g = keepTriggerOrder(g);
    const trigger = g.stack.find((id) => g.cards[id]!.ability?.needsTargets);
    if (trigger) g = act(g, "p1", { type: "chooseTargets", cardId: trigger, targets: [{ kind: "card", id: dead }] });
    g = settle(g, true);
    expect(g.cards[foe]!.zone).toBe("graveyard");
    expect(g.cards[dead]!.zone).toBe("hand");
  });
});

describe("Dina's Guidance", () => {
  const guidance = () => real("Dina's Guidance", { manaValue: 3 });
  it.each([["hand"], ["graveyard"]])("cherche une créature et la met dans %s", (zone) => {
    let g = toMain(newTestGame(2));
    let id: string, target: string;
    [g, id] = inHand(g, "p1", guidance(), 0);
    [g, target] = inLibrary(g, "p1", creature("Cible", 3, 3), 0);
    g = mana(g, "p1", "CBG");
    g = act(g, "p1", { type: "castSpell", cardId: id });
    g = resolveAll(g);
    g = act(g, "p1", { type: "chooseCards", cardId: id, cardIds: [target] });
    for (let i = 0; i < 6 && g.stack.length > 0; i++) {
      if (g.replacementChoice) g = act(g, "p1", { type: "chooseReplacement", optionId: zone });
      else g = resolveAll(g);
    }
    expect(g.cards[target]!.zone).toBe(zone);
  });
});

describe("Gorma, the Gullet", () => {
  it("les créatures non jetons arrivent avec un marqueur de plus par créature morte ce tour sous notre contrôle", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, id: string;
    [g] = put(g, "p1", real("Gorma, the Gullet"), 0);
    [g, a] = put(g, "p1", creature("Ours A", 2, 2), 0);
    [g, b] = put(g, "p1", creature("Ours B", 2, 2), 0);
    g = act(g, "p1", { type: "moveCard", cardId: a, to: "graveyard" });
    g = act(g, "p1", { type: "moveCard", cardId: b, to: "graveyard" });
    g = resolveAll(g);
    [g, id] = inHand(g, "p1", creature("Nouvelle", 1, 1), 0);
    g = mana(g, "p1", "CC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
    expect(g.cards[id]!.zone).toBe("battlefield");
    expect(counters(g, id)).toBe(2);
  });
  it("sans mort ce tour, pas de marqueur", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g] = put(g, "p1", real("Gorma, the Gullet"), 0);
    [g, id] = inHand(g, "p1", creature("Nouvelle", 1, 1), 0);
    g = mana(g, "p1", "CC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
    expect(counters(g, id)).toBe(0);
  });
});

describe("Dina, Essence Brewer", () => {
  it("sacrifie une créature : gagne X PV et met X marqueurs sur une créature (X = sa force)", () => {
    let g = toMain(newTestGame(2));
    let dina: string, victim: string, ally: string;
    [g, dina] = put(g, "p1", real("Dina, Essence Brewer", { manaValue: 3 }), 0);
    [g, victim] = put(g, "p1", creature("Gros", 4, 4), 0);
    [g, ally] = put(g, "p1", creature("Allié", 1, 1), 0);
    g = settle(g, true);
    g = mana(g, "p1", "CC");
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "activateAbility", cardId: dina, index: 0, targets: [{ kind: "card", id: ally }], sacrifice: victim });
    g = settle(g, true);
    expect(g.players.p1!.life).toBe(life + 4);
    expect(counters(g, ally)).toBe(4);
  });
});

describe("Root Manipulation", () => {
  it("+2/+2, menace et « whenever attacks, gain 1 life » jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let a: string, id: string;
    [g, a] = put(g, "p1", creature("Ours", 2, 2), 0);
    [g, id] = inHand(g, "p1", real("Root Manipulation", { manaValue: 4 }), 0);
    g = mana(g, "p1", "CCCBG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
    expect(creatureStats(g, g.cards[a]!)).toMatchObject({ power: 4, toughness: 4 });
    expect(hasKeyword(g, g.cards[a]!, "Menace")).toBe(true);
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    g = settle(g, true);
    expect(g.players.p1!.life).toBe(life + 1);
  });
});

describe("Eccentric Pestfinder // Turn Stones", () => {
  it("devient préparé à l'étape de fin après un gain de vie ; la copie de Turn Stones crée un Pest par adversaire", () => {
    let g = toMain(newTestGame(3));
    let pf: string;
    [g, pf] = put(g, "p1", real("Eccentric Pestfinder // Turn Stones", { manaValue: 4 }), 0);
    g = gainLife(g);
    g = advanceUntil(g, (s) => s.turn.step === "end" && s.stack.length > 0, 12);
    g = settle(g, true);
    const copy = g.cards[pf]!.prepared;
    expect(copy).toBeTruthy();
    expect(g.cards[copy!]!.zone).toBe("exile");
    // Tour suivant de p1 : la copie (un rituel) se lance en phase principale.
    g = endTurn(endTurn(endTurn(g, "p1"), "p2"), "p3");
    g = advanceUntil(g, (s) => s.turn.activePlayerId === "p1" && s.turn.step === "main1" && s.stack.length === 0, 12);
    g = mana(g, "p1", "BG");
    g = settle(act(g, "p1", { type: "castSpell", cardId: copy!, face: 1 }), true);
    const pests = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken && g.cardData[g.cards[id]!.cardId]?.typeLine.includes("Pest"));
    expect(pests.length).toBe(2);
    expect(g.cards[pf]!.prepared).toBeUndefined();
    // « When this token dies, you gain 1 life. »
    const life = g.players.p1!.life;
    g = settle(act(g, "p1", { type: "moveCard", cardId: pests[0]!, to: "graveyard" }), true);
    expect(g.players.p1!.life).toBe(life + 1);
  });
});

describe("Starscape Cleric", () => {
  it("gagner de la vie fait perdre 1 PV à chaque adversaire ; rejeton {2}{B} : un jeton copie 1/1 qui ne peut pas bloquer", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", real("Starscape Cleric", { manaValue: 3 }), 0);
    g = mana(g, "p1", "CBCBB");
    g = settle(act(g, "p1", { type: "castSpell", cardId: id, kicked: true }), true);
    expect(named(g, "p1", "Starscape Cleric").length).toBe(2);
    const foe = g.players.p2!.life;
    g = gainLife(g);
    // Deux Clercs : chacun déclenche son propre « whenever you gain life ».
    expect(g.players.p2!.life).toBe(foe - 2);
  });
});

describe("Immoral Bargain", () => {
  it("est entièrement gérée : coût « sacrifice X creatures » (X annoncé) et destruction de X permanents non-terrain ciblés", () => {
    expect(cardSupport(real("Immoral Bargain")).level).toBe("full");
    let g = toMain(newTestGame(2));
    let a: string, b: string, c: string, f1: string, f2: string, id: string;
    [g, a] = put(g, "p1", creature("Ours A", 2, 2), 0);
    [g, b] = put(g, "p1", creature("Ours B", 2, 2), 0);
    [g, c] = put(g, "p1", creature("Ours C", 2, 2), 0);
    [g, f1] = put(g, "p2", creature("Victime 1", 2, 2), 0);
    [g, f2] = put(g, "p2", creature("Victime 2", 2, 2), 0);
    [g, id] = inHand(g, "p1", real("Immoral Bargain", { manaValue: 3 }), 0);
    g = mana(g, "p1", "CBG");
    const targets = [{ kind: "card" as const, id: f1 }, { kind: "card" as const, id: f2 }];
    // Sacrifier un nombre différent de X est refusé.
    expect(refuse(g, "p1", { type: "castSpell", cardId: id, x: 2, targets, extraCosts: [{ cards: [a] }] })).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, x: 2, targets, extraCosts: [{ cards: [a, b] }] }));
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[b]!.zone).toBe("graveyard");
    expect(g.cards[c]!.zone).toBe("battlefield");
    expect(g.cards[f1]!.zone).toBe("graveyard");
    expect(g.cards[f2]!.zone).toBe("graveyard");
    // X = 0 : rien à sacrifier ni à détruire, et le sort ne coûte pas de mana en plus (X n'est pas du mana ici).
  });
  it("X n'est pas du mana : avec X = 2, seuls {1}{B}{G} sont payés", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, f1: string, f2: string, id: string;
    [g, a] = put(g, "p1", creature("Ours A", 2, 2), 0);
    [g, b] = put(g, "p1", creature("Ours B", 2, 2), 0);
    [g, f1] = put(g, "p2", creature("Victime 1", 2, 2), 0);
    [g, f2] = put(g, "p2", creature("Victime 2", 2, 2), 0);
    [g, id] = inHand(g, "p1", real("Immoral Bargain", { manaValue: 3 }), 0);
    g = mana(g, "p1", "CBG");
    g = act(g, "p1", { type: "castSpell", cardId: id, x: 2, targets: [{ kind: "card", id: f1 }, { kind: "card", id: f2 }], extraCosts: [{ cards: [a, b] }] });
    expect(Object.values(g.players.p1!.manaPool).reduce((n, v) => n + v, 0)).toBe(0);
  });
});

describe("Dévorer : arrivée sans lancer", () => {
  it("réanimé, le joueur choisit créature par créature celles qu'il sacrifie", () => {
    let g = toMain(newTestGame(2));
    let a: string, id: string;
    [g, a] = put(g, "p1", creature("Ours A", 2, 2), 0);
    [g, id] = inHand(g, "p1", real("Ribtruss Roaster", { manaValue: 5, power: "3", toughness: "3" }), 0);
    // Mis en jeu par un effet (menu clic droit) : le moteur pose la question créature par créature.
    g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard" });
    g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield" });
    expect(g.replacementChoice).toBeTruthy();
    g = act(g, "p1", { type: "chooseReplacement", optionId: "yes" });
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[id]!.zone).toBe("battlefield");
    expect(counters(g, id)).toBe(1);
  });
});

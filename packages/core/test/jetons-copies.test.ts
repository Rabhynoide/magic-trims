import { describe, expect, it } from "vitest";
import { colorsOf, creatureStats, hasKeyword } from "../src/combat.js";
import { parseCopyExcept, parseSpellEffects } from "../src/effects.js";
import { hasCreatureType } from "../src/statics-couts.js";
import { currentTypeLine } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import type { GameAction } from "./preparation.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";
import lot from "./lots/jetons-copies-1.json" with { type: "json" };

// Jetons copies (111.10, 707.2, 707.9) : exécution, sur les textes Oracle exacts du lot.

function vraie(name: string): CardData {
  const c = (lot.cartes as unknown as { carte: CardData }[]).find((x) => x.carte.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return c.carte;
}
const cible = (id: string) => ({ kind: "card" as const, id });
const jetons = (g: GameState, pid = "p1") => g.players[pid]!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.isToken);
const nom = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;

/** Résout la pile ; accepte les « vous pouvez », vise `cibles` et répond aux choix par `choix` (sinon la première option). */
function regler(g: GameState, cibles: string[] = [], choix?: (g: GameState) => string): GameState {
  for (let i = 0; i < 80; i++) {
    g = keepTriggerOrder(g);
    if (g.replacementChoice) {
      const r = g.replacementChoice;
      g = act(g, r.playerId, { type: "chooseReplacement", optionId: choix?.(g) ?? r.options[0]!.id });
      continue;
    }
    if (g.stack.length === 0) return g;
    const vise = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (vise) g = act(g, vise.controllerId, { type: "chooseTargets", cardId: vise.instanceId, targets: cibles.map(cible) });
    else {
      const attente = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
      g = attente ? act(g, attente.controllerId, { type: "decideOptional", cardId: attente.instanceId, accept: true }) : act(g, g.priority!.playerId, { type: "passPriority" });
    }
  }
  return g;
}
const activer = (g: GameState, cardId: string, index: number, targets: string[] = [], extra: object = {}) =>
  act(g, "p1", { type: "activateAbility", cardId, index, targets: targets.map(cible), ...extra } as GameAction);
const attaquer = (g: GameState, ids: string[], defender = "p2") =>
  act(act(g, "p1", { type: "nextStep", to: "declareAttackers" }), "p1", { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender })) });
const jusqua = (g: GameState, step: string) => {
  for (let i = 0; i < 20 && g.turn.step !== step; i++) g = act(regler(g), "p1", { type: "nextStep" });
  return regler(g);
};

describe("exceptions d'une copie (707.9)", () => {
  it("« in addition to its other types » ajoute, sinon types et couleurs remplacent", () => {
    expect(parseCopyExcept("it's a 5/5 artifact creature in addition to its other types and has haste")).toEqual({ power: "5", toughness: "5", types: ["Artifact", "Creature"], keywords: ["haste"] });
    expect(parseCopyExcept("it's a 6/6 green Dinosaur creature with trample")).toEqual({ power: "6", toughness: "6", setColors: ["G"], setTypes: ["Creature"], setCreatureTypes: ["Dinosaur"], keywords: ["trample"] });
  });

  it("une longue exception inconnue est refusée sans délai", () => {
    const debut = Date.now();
    expect(parseCopyExcept(`it's a ${"abcdefghij ".repeat(20)}!`)).toBeNull();
    expect(Date.now() - debut).toBeLessThan(500);
  });

  it("The Jolly Balloon Man : 1/1 rouge en plus de sa couleur, Ballon, vol et célérité, sacrifié à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let homme: string, ours: string;
    [g, homme] = put(g, "p1", vraie("The Jolly Balloon Man"));
    [g, ours] = put(g, "p1", creature("Ours", 4, 4, { typeLine: "Creature — Bear" }));
    g = regler(activer(mana(g, "p1", "C"), homme, 0, [ours]));
    const [ballon] = jetons(g);
    expect(creatureStats(g, ballon!)).toMatchObject({ power: 1, toughness: 1 });
    expect([...colorsOf(g, ballon!)].sort()).toEqual(["G", "R"]);
    expect(hasCreatureType(g, ballon!, "Bear") && hasCreatureType(g, ballon!, "Balloon")).toBe(true);
    expect(hasKeyword(g, ballon!, "Flying") && hasKeyword(g, ballon!, "Haste")).toBe(true);
    expect(jetons(jusqua(g, "end"))).toHaveLength(0);
  });

  it("Littjara Mirrorlake : arrive avec un marqueur +1/+1 de plus", () => {
    let g = toMain(newTestGame(2));
    let lac: string, ours: string;
    [g, lac] = put(g, "p1", vraie("Littjara Mirrorlake"));
    [g, ours] = put(g, "p1", creature("Ours", 2, 2));
    g = act(g, "p1", { type: "setTapped", cardIds: [lac], tapped: false });
    g = regler(activer(mana(g, "p1", "CCGGU"), lac, 0, [ours]));
    expect(jetons(g)[0]!.counters["+1/+1"]).toBe(1);
  });
});

describe("célérité du jeton", () => {
  it("Saheeli Rai : « gains haste » sans durée, puis exil au début de l'étape de fin", () => {
    let g = toMain(newTestGame(2));
    let saheeli: string, ours: string;
    [g, saheeli] = put(g, "p1", vraie("Saheeli Rai"));
    [g, ours] = put(g, "p1", creature("Ours", 2, 2));
    g = regler(activer(g, saheeli, 1, [ours]));
    const [j] = jetons(g);
    expect(hasKeyword(g, j!, "Haste")).toBe(true);
    expect(currentTypeLine(g, j!)).toMatch(/Artifact/);
    expect(jetons(jusqua(g, "end"))).toHaveLength(0);
  });

  it("Dollhouse of Horrors : copie de la carte exilée pour le coût, 0/0 qui compte les Constructions", () => {
    let g = toMain(newTestGame(2));
    let maison: string, mort: string;
    [g, maison] = put(g, "p1", vraie("Dollhouse of Horrors"));
    [g, mort] = inHand(g, "p1", creature("Ours", 5, 5, { typeLine: "Creature — Bear" }));
    g = act(g, "p1", { type: "moveCard", cardId: mort, to: "graveyard" });
    g = regler(activer(mana(g, "p1", "C"), maison, 0, [], { exile: [mort] }));
    expect(g.cards[mort]!.zone).toBe("exile");
    const [j] = jetons(g);
    expect(nom(g, j!.instanceId)).toBe("Ours");
    expect(creatureStats(g, j!)).toMatchObject({ power: 1, toughness: 1 });
    expect(hasKeyword(g, j!, "Haste")).toBe(true);
  });
});

describe("engagé et attaquant (508.4)", () => {
  it("Mardu Siegebreaker : un jeton de la carte exilée attaque chaque adversaire, sacrifiés à l'étape de fin", () => {
    let g = toMain(newTestGame(3));
    let mardu: string, ours: string;
    [g, ours] = put(g, "p1", creature("Ours", 2, 2));
    [g, mardu] = inHand(g, "p1", vraie("Mardu Siegebreaker"));
    g = regler(act(g, "p1", { type: "moveCard", cardId: mardu, to: "battlefield", force: true }), [ours]);
    expect(g.cards[ours]!.zone).toBe("exile");
    g = regler(attaquer(g, [mardu]));
    const js = jetons(g);
    expect(js.map((j) => [nom(g, j.instanceId), j.tapped, g.combat!.attackers[j.instanceId]]).sort()).toEqual([["Ours", true, "p2"], ["Ours", true, "p3"]]);
    expect(jetons(jusqua(g, "end"))).toHaveLength(0);
  });

  it("Shredder : seulement contre les autres adversaires que le joueur attaqué", () => {
    let g = toMain(newTestGame(3));
    let shredder: string;
    [g, shredder] = put(g, "p1", vraie("Shredder, Shadow Master"));
    g = regler(attaquer(g, [shredder], "p3"));
    expect(jetons(g).map((j) => g.combat!.attackers[j.instanceId])).toEqual(["p2"]);
  });
});

describe("ce qui est copié", () => {
  it("Vesuvan Duplimancy : la créature ciblée par le sort, pas le sort", () => {
    let g = toMain(newTestGame(2));
    let ours: string, sort: string;
    [g] = put(g, "p1", vraie("Vesuvan Duplimancy"));
    [g, ours] = put(g, "p1", creature("Ours légendaire", 2, 2, { typeLine: "Legendary Creature — Bear" }));
    [g, sort] = inHand(g, "p1", fakeCard("Croissance", { typeLine: "Instant", oracleText: "Target creature gets +3/+3 until end of turn.", manaCost: "{G}", manaValue: 1 }));
    g = regler(act(mana(g, "p1", "G"), "p1", { type: "castSpell", cardId: sort, targets: [cible(ours)] }));
    expect(jetons(g).map((j) => nom(g, j.instanceId))).toEqual(["Ours légendaire"]);
    expect(currentTypeLine(g, jetons(g)[0]!)).not.toMatch(/Legendary/);
    expect(g.cards[ours]!.zone).toBe("battlefield");
  });

  it("Gruff Triplets : un jeton n'en crée pas d'autres", () => {
    let g = toMain(newTestGame(2));
    let triples: string;
    [g, triples] = inHand(g, "p1", vraie("Gruff Triplets"));
    g = regler(act(g, "p1", { type: "moveCard", cardId: triples, to: "battlefield", force: true }));
    expect(jetons(g)).toHaveLength(2);
  });

  it("Uchuulon : pas de jeton si aucune carte n'est exilée", () => {
    let g = toMain(newTestGame(2));
    let mort: string;
    [g] = put(g, "p1", vraie("Uchuulon"));
    [g, mort] = inHand(g, "p2", creature("Ours", 2, 2));
    g = act(g, "p2", { type: "moveCard", cardId: mort, to: "graveyard" });
    const sans = jusqua(structuredClone(g), "end");
    expect(jetons(sans)).toHaveLength(0);
    let avec = g;
    for (let i = 0; i < 20 && avec.turn.step !== "end"; i++) avec = act(regler(avec), "p1", { type: "nextStep" });
    avec = regler(avec, [mort]);
    expect(avec.cards[mort]!.zone).toBe("exile");
    expect(jetons(avec).map((j) => nom(avec, j.instanceId))).toEqual(["Uchuulon"]);
  });

  it("God-Pharaoh's Gift : « you may exile … » payé à la résolution, copie 4/4 noire Zombie de cette carte", () => {
    let g = toMain(newTestGame(2));
    let mort: string;
    [g] = put(g, "p1", vraie("God-Pharaoh's Gift"));
    [g, mort] = inHand(g, "p1", creature("Ours", 2, 2, { typeLine: "Creature — Bear" }));
    g = act(g, "p1", { type: "moveCard", cardId: mort, to: "graveyard" });
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = regler(g, [], (x) => x.replacementChoice!.options.find((o) => /oui|payer|exiler/i.test(o.label) || o.id === mort)?.id ?? x.replacementChoice!.options[0]!.id);
    expect(g.cards[mort]!.zone).toBe("exile");
    const [j] = jetons(g);
    expect(creatureStats(g, j!)).toMatchObject({ power: 4, toughness: 4 });
    expect(colorsOf(g, j!)).toEqual(["B"]);
    expect(hasCreatureType(g, j!, "Zombie") && !hasCreatureType(g, j!, "Bear")).toBe(true);
  });

  it("Parallel Evolution : le contrôleur de chaque jeton de créature reçoit la copie", () => {
    let g = toMain(newTestGame(2));
    let ours: string, sort: string;
    [g, ours] = put(g, "p2", creature("Ours", 2, 2));
    g = structuredClone(g);
    g.cards[ours]!.isToken = true;
    [g, sort] = inHand(g, "p1", vraie("Parallel Evolution"));
    g = resolveAll(act(mana(g, "p1", "CCCGG"), "p1", { type: "castSpell", cardId: sort }));
    expect(jetons(g, "p1")).toHaveLength(0);
    expect(jetons(g, "p2")).toHaveLength(2);
  });
});

describe("déclencheur « this turn » dont le corps a un « , then »", () => {
  it("Jace, Cunning Castaway : la défausse appartient à la capacité retardée", () => {
    const lu = parseSpellEffects("Whenever one or more creatures you control deal combat damage to a player this turn, draw a card, then discard a card.", "Jace");
    expect(lu.unknown).toEqual([]);
    expect(lu.effects.map((e) => e.type)).toEqual(["delayedTrigger"]);
  });
});

describe("Aura", () => {
  it("Followed Footsteps : une copie de la créature enchantée à chaque entretien", () => {
    let g = toMain(newTestGame(2));
    let ours: string, aura: string;
    [g, ours] = put(g, "p2", creature("Ours", 2, 2));
    [g, aura] = put(g, "p1", vraie("Followed Footsteps"));
    g = act(g, "p1", { type: "attach", cardId: aura, targetId: ours } as unknown as GameAction);
    g = endTurn(endTurn(g, "p1"), "p2");
    g = regler(g);
    expect(jetons(g).map((j) => nom(g, j.instanceId))).toEqual(["Ours"]);
  });
});

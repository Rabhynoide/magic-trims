import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState, ReplacementOption } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

/** Regroupement (« banding », 702.22) : bandes d'attaquants, blocage commun et répartition des blessures par l'autre camp. */
function essaie(g: GameState, actorId: string, action: GameAction) {
  return applyAction(g, { actorId, action });
}
function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = essaie(g, actorId, action);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
const creature = (name: string, power: number, toughness: number, oracleText = "", keywords: string[] = []) =>
  fakeCard(name, { typeLine: "Creature — Soldier", manaCost: "{1}{W}", manaValue: 2, colors: ["W"], power: String(power), toughness: String(toughness), oracleText, keywords });
const HERO = creature("Benalish Hero", 1, 1, "Banding (Any creatures with banding, and up to one without, can attack in a band. Bands are blocked as a group. If any creatures with banding you control are blocking or being blocked by a creature, you divide that creature's combat damage, not its controller, among any of the creatures it's being blocked by or is blocking.)", ["Banding"]);
const PEGASE = creature("Mesa Pegasus", 1, 1, "Flying; banding", ["Flying", "Banding"]);

function put(g: GameState, playerId: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
type Choix = (what: string, options: ReplacementOption[]) => string;
/** Déclare l'attaque et répond aux questions de bande ; `vues` garde les options proposées. */
function attaque(g: GameState, attackers: { cardId: string; defender: string }[], choix: Choix, vues: string[][] = []): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers });
  while (g.replacementChoice) {
    const q = g.replacementChoice;
    vues.push(q.options.map((o) => o.id));
    g = act(g, q.playerId, { type: "chooseReplacement", optionId: choix(q.what, q.options) });
  }
  return g;
}
function passe(g: GameState, etape: string): GameState {
  for (let i = 0; i < 40 && g.turn.step !== etape; i++) g = g.priority ? act(g, g.priority.playerId, { type: "passPriority" }) : act(g, "p1", { type: "nextStep" });
  return g;
}
const vers = (id: string) => (_: string, options: ReplacementOption[]) => (options.some((o) => o.id === id) ? id : "non");
const zone = (g: GameState, id: string) => g.cards[id]!.zone;

describe("Regroupement (702.22)", () => {
  it("les cartes qui l'ont ou le donnent sont gérées", () => {
    for (const c of [HERO, PEGASE]) expect(cardSupport(c).level).toBe("full");
    expect(cardSupport(fakeCard("Helm of Chatzuk", { typeLine: "Artifact", oracleText: "{1}, {T}: Target creature gains banding until end of turn." })).level).toBe("full");
  });

  it("bloquer une créature bloque toute la bande, et l'attaquant répartit les blessures du bloqueur (702.22h, k)", () => {
    let g = newTestGame(2);
    let hero: string, aile: string, ours: string;
    [g, hero] = put(g, "p1", HERO);
    [g, aile] = put(g, "p1", creature("Aile", 3, 3, "Flying", ["Flying"]));
    [g, ours] = put(g, "p2", creature("Ours", 2, 4));
    g = attaque(g, [{ cardId: hero, defender: "p2" }, { cardId: aile, defender: "p2" }], vers(aile));
    expect(g.combat!.bands).toEqual([[hero, aile]]);
    g = passe(g, "declareBlockers");
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: ours, attackerId: hero }] });
    expect([...g.combat!.blocked].sort()).toEqual([hero, aile].sort());
    g = passe(g, "combatDamage");
    expect(g.combat!.damagePending).toEqual([ours]);
    // Le contrôleur du bloqueur ne répartit pas ; la proposition garde toutes les créatures de la bande si possible.
    expect(essaie(g, "p2", { type: "assignCombatDamage", attackerId: ours, blockers: { [hero]: 2 } }).ok).toBe(false);
    expect(g.combat!.damageSplit![ours]!.blockers).toEqual({ [hero]: 0, [aile]: 2 });
    g = act(g, "p1", { type: "assignCombatDamage", attackerId: ours, blockers: { [aile]: 2, [hero]: 0 } });
    expect([zone(g, hero), zone(g, aile), zone(g, ours)]).toEqual(["battlefield", "battlefield", "graveyard"]);
    expect(g.players.p2!.life).toBe(40);
  });

  it("un bloqueur avec le regroupement laisse le défenseur répartir, même contre le piétinement (702.22j)", () => {
    let g = newTestGame(2);
    let geant: string, hero: string, ours: string;
    [g, geant] = put(g, "p1", creature("Géant", 6, 6, "Trample", ["Trample"]));
    [g, hero] = put(g, "p2", HERO);
    [g, ours] = put(g, "p2", creature("Ours", 2, 2));
    g = attaque(g, [{ cardId: geant, defender: "p2" }], () => "non");
    g = passe(g, "declareBlockers");
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: hero, attackerId: geant }, { cardId: ours, attackerId: geant }] });
    g = passe(g, "combatDamage");
    expect(essaie(g, "p1", { type: "assignCombatDamage", attackerId: geant, blockers: { [hero]: 1, [ours]: 2 }, defender: 3 }).ok).toBe(false);
    expect(essaie(g, "p2", { type: "assignCombatDamage", attackerId: geant, blockers: { [hero]: 1, [ours]: 2 }, defender: 3 }).ok).toBe(false);
    g = act(g, "p2", { type: "assignCombatDamage", attackerId: geant, blockers: { [hero]: 6, [ours]: 0 } });
    expect([zone(g, hero), zone(g, ours)]).toEqual(["graveyard", "battlefield"]);
    expect(g.players.p2!.life).toBe(40);
  });

  it("un piétineur bloqué par une seule créature avec le regroupement ne blesse pas le joueur", () => {
    let g = newTestGame(2);
    let geant: string, hero: string;
    [g, geant] = put(g, "p1", creature("Géant", 6, 6, "Trample", ["Trample"]));
    [g, hero] = put(g, "p2", HERO);
    g = attaque(g, [{ cardId: geant, defender: "p2" }], () => "non");
    g = passe(g, "declareBlockers");
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: hero, attackerId: geant }] });
    g = passe(g, "main2");
    expect(zone(g, hero)).toBe("graveyard");
    expect(g.players.p2!.life).toBe(40);
  });

  it("une bande a au plus une créature sans le regroupement et vise un seul joueur (702.22c-d)", () => {
    let g = newTestGame(3);
    let hero: string, pegase: string, a: string, b: string, c: string;
    [g, hero] = put(g, "p1", HERO);
    [g, pegase] = put(g, "p1", PEGASE);
    [g, a] = put(g, "p1", creature("A", 2, 2));
    [g, b] = put(g, "p1", creature("B", 2, 2));
    [g, c] = put(g, "p1", creature("C", 2, 2));
    const vues: string[][] = [];
    g = attaque(g, [hero, pegase, a, b].map((cardId) => ({ cardId, defender: "p2" })).concat({ cardId: c, defender: "p3" }), (_, o) => (o.some((x) => x.id === a) ? a : (o[1]?.id ?? "non")), vues);
    expect(vues[0]).toEqual(["non", pegase, a, b]);
    expect(vues[1]).toEqual(["non", pegase]);
    expect(g.combat!.bands).toEqual([[hero, a, pegase]]);
  });

  it("refuser la bande : chaque créature attaque seule", () => {
    let g = newTestGame(2);
    let hero: string, a: string, ours: string;
    [g, hero] = put(g, "p1", HERO);
    [g, a] = put(g, "p1", creature("A", 2, 2));
    [g, ours] = put(g, "p2", creature("Ours", 2, 2));
    g = attaque(g, [hero, a].map((cardId) => ({ cardId, defender: "p2" })), () => "non");
    expect(g.combat!.bands).toBeUndefined();
    g = passe(g, "declareBlockers");
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: ours, attackerId: hero }] });
    expect(g.combat!.blocked).toEqual([hero]);
  });

  it("une créature retirée du combat quitte la bande (702.22f)", () => {
    let g = newTestGame(2);
    let hero: string, a: string, ours: string;
    [g, hero] = put(g, "p1", HERO);
    [g, a] = put(g, "p1", creature("A", 2, 2));
    [g, ours] = put(g, "p2", creature("Ours", 2, 2));
    g = attaque(g, [hero, a].map((cardId) => ({ cardId, defender: "p2" })), vers(a));
    g = act(g, "p1", { type: "moveCard", cardId: hero, to: "graveyard", force: true });
    expect(g.combat!.bands).toEqual([]);
    g = passe(g, "declareBlockers");
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: ours, attackerId: a }] });
    expect(g.combat!.blocked).toEqual([a]);
  });
});

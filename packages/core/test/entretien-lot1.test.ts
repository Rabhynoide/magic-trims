// Début d'entretien, lot 1 : comportement en jeu des cas délicats (textes Oracle exacts : test/lots/entretien-1.json).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import type { Target } from "../src/effects.js";
import type { CardData, CardInstance, GameState } from "../src/types.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame, openingTestGame } from "./helpers.js";
import lot from "./lots/entretien-1.json" with { type: "json" };
import suite from "./lots/entretien-1-suite.json" with { type: "json" };

const vraie = (nom: string): CardData => {
  const c = [lot, suite].flatMap((l) => (l as unknown as { cartes: { carte: CardData }[] }).cartes).find((x) => x.carte.name.split(" // ")[0] === nom);
  if (!c) throw new Error(`Carte absente : ${nom}`);
  return c.carte;
};
const act = (g: GameState, joueur: string, action: GameAction): GameState => {
  const r = applyAction(g, { actorId: joueur, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const creature = (nom: string, plus: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "", ...plus });
const terrain = (nom = "Terrain", typeLine = "Land") => fakeCard(nom, { typeLine, oracleText: "", manaCost: "", manaValue: 0 });
const nomDe = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;

/** Une carte (la première de la main) prend les données voulues, puis va dans la zone voulue, sans mal d'invocation. */
function pose(g: GameState, carte: CardData, joueur = "p1", ou: "battlefield" | "graveyard" | "hand" = "battlefield"): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[joueur]!.zones.hand.find((x) => !g.cards[x]!.cardId.startsWith("posee-"))!;
  const cle = `posee-${id}`;
  g.cardData[cle] = { ...carte, id: cle };
  g.cards[id]!.cardId = cle;
  if (ou !== "hand") g = act(g, joueur, { type: "moveCard", cardId: id, to: ou, force: true });
  g.stack = [];
  delete g.triggerOrder;
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
/** Les cartes du dessus de la bibliothèque, dans cet ordre. */
function dessus(g: GameState, joueur: string, cartes: CardData[]): GameState {
  g = structuredClone(g);
  cartes.forEach((c, i) => {
    const id = g.players[joueur]!.zones.library[i]!;
    g.cardData[`dessus-${id}`] = { ...c, id: `dessus-${id}` };
    g.cards[id]!.cardId = `dessus-${id}`;
  });
  return g;
}

type Reponses = { accepte?: boolean; cible?: (c: CardInstance, g: GameState) => Target[]; choix?: (question: string, options: { id: string; label: string }[], joueur: string) => string | undefined; cartes?: (options: string[], g: GameState) => string[]; vues?: string[] };
/** Résout la pile, en répondant à chaque question. */
function resous(g: GameState, r: Reponses = {}): GameState {
  for (let i = 0; i < 300; i++) {
    g = keepTriggerOrder(g);
    if (g.replacementChoice) {
      const q = g.replacementChoice;
      r.vues?.push(`${q.playerId} ${q.what} [${q.options.map((o) => o.label).join(" | ")}]`);
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: r.choix?.(q.what, q.options, q.playerId) ?? q.recommended });
      continue;
    }
    const pile = g.stack.map((id) => g.cards[id]!);
    const cibles = pile.find((c) => c.ability?.needsTargets);
    if (cibles) {
      g = act(g, cibles.controllerId, { type: "chooseTargets", cardId: cibles.instanceId, targets: r.cible?.(cibles, g) ?? [] });
      continue;
    }
    const attente = pile.find((c) => c.ability?.awaitingDecision);
    if (attente) {
      g = act(g, attente.controllerId, { type: "decideOptional", cardId: attente.instanceId, accept: r.accepte ?? true });
      continue;
    }
    const choix = pile.find((c) => c.cardChoice);
    if (choix) {
      const k = choix.cardChoice!;
      g = act(g, k.playerId ?? choix.controllerId, { type: "chooseCards", cardId: choix.instanceId, cardIds: r.cartes?.(k.options, g) ?? k.options.slice(0, k.min) });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  throw new Error("la pile ne se vide pas");
}
const partie = (n = 2): GameState => act(newTestGame(n, 7), "p1", { type: "nextStep", to: "main1" });
/** Fin du tour du joueur actif : la partie s'arrête à l'entretien du suivant, capacités sur la pile. */
const tourSuivant = (g: GameState): GameState => keepTriggerOrder(endTurn(g, g.turn.activePlayerId));
/** Va jusqu'à l'entretien de ce joueur et résout ce qui s'y déclenche. */
function entretienDe(g: GameState, joueur: string, r: Reponses = {}): GameState {
  for (let i = 0; i < 6; i++) {
    g = tourSuivant(g);
    if (g.turn.activePlayerId === joueur) {
      return resous(g, r);
    }
    g = resous(g, { accepte: false });
  }
  throw new Error("tour jamais atteint");
}
const stats = (g: GameState, id: string) => { const s = creatureStats(g, g.cards[id]!); return `${s.power}/${s.toughness}`; };
const pv = (g: GameState, j: string) => g.players[j]!.life;
const enJeu = (g: GameState, j: string) => g.players[j]!.zones.battlefield.map((id) => nomDe(g, id));
const main = (g: GameState, j: string) => g.players[j]!.zones.hand.length;
const oui = (_q: string, o: { id: string; label: string }[]) => (o.some((x) => x.id === "yes") ? "yes" : undefined);
const non = (_q: string, o: { id: string; label: string }[]) => (o.some((x) => x.id === "no") ? "no" : undefined);

describe("Début d'entretien : ce qui s'est passé avant", () => {
  it("First Response : la condition porte sur le tour qui vient de finir, pas sur le tour en cours", () => {
    let [g] = pose(partie(), vraie("First Response"));
    g = act(g, "p1", { type: "adjustLife", playerId: "p1", delta: -2 } as GameAction);
    g = resous(tourSuivant(g));
    expect(enJeu(g, "p1").filter((n) => n === "Soldier")).toHaveLength(1);
    g = resous(tourSuivant(g));
    expect(enJeu(g, "p1").filter((n) => n === "Soldier")).toHaveLength(1);
  });
  it("Power Surge : compte les terrains dégagés au début du tour, donc avant l'étape de dégagement", () => {
    let [g] = pose(partie(), vraie("Power Surge"));
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) { let id; [g, id] = pose(g, terrain(), "p2"); ids.push(id); }
    g = structuredClone(g);
    g.cards[ids[0]!]!.tapped = true;
    const avant = pv(g, "p2");
    g = entretienDe(g, "p2");
    expect(g.cards[ids[0]!]!.tapped).toBe(false);
    expect(pv(g, "p2")).toBe(avant - 2);
  });
});

describe("Début d'entretien : l'autre joueur agit", () => {
  it("Smokestack : chaque joueur sacrifie autant de permanents que de marqueurs suie", () => {
    let [g, id] = pose(partie(), vraie("Smokestack"));
    g = structuredClone(g);
    g.cards[id]!.counters = { soot: 2 };
    for (let i = 0; i < 3; i++) [g] = pose(g, terrain(), "p2");
    g = entretienDe(g, "p2");
    expect(enJeu(g, "p2")).toHaveLength(1);
    expect(enJeu(g, "p1")).toContain("Smokestack");
  });
  it("Hokori : les terrains ne se dégagent pas, puis ce joueur en dégage un", () => {
    let [g] = pose(partie(), vraie("Hokori, Dust Drinker"));
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) { let id; [g, id] = pose(g, terrain(), "p2"); ids.push(id); }
    g = structuredClone(g);
    for (const id of ids) g.cards[id]!.tapped = true;
    g = entretienDe(g, "p2");
    expect(ids.filter((id) => !g.cards[id]!.tapped)).toHaveLength(1);
  });
  it("Doom Foretold : sans permanent à sacrifier, ce joueur se défausse et perd 2 PV, le contrôleur pioche et gagne un Chevalier", () => {
    const [g0] = pose(partie(), vraie("Doom Foretold"));
    const [g1, ours] = pose(g0, creature("Ours"), "p2");
    let g = entretienDe(g1, "p2");
    expect(g.cards[ours]!.zone).toBe("graveyard");
    expect(enJeu(g, "p1")).toContain("Doom Foretold");
    const avant = [main(g0, "p1"), 0, pv(g0, "p1"), pv(g0, "p2")];
    g = entretienDe(g0, "p2");
    // p1 a pu se défausser en fin de tour : on compare après sa main maximale.
    expect(main(g, "p1")).toBe(Math.min(7, avant[0]!) + 1);
    expect([g.players.p2!.zones.graveyard.length, pv(g, "p1"), pv(g, "p2")]).toEqual([1, avant[2]! + 2, avant[3]! - 2]);
    expect(enJeu(g, "p1")).toContain("Knight");
    expect(enJeu(g, "p1")).not.toContain("Doom Foretold");
  });
  it("Fatespinner : la phase principale choisie est sautée deux fois ce tour, l'adversaire choisit", () => {
    let [g] = pose(partie(), vraie("Fatespinner"));
    const vues: string[] = [];
    g = entretienDe(g, "p2", { vues, choix: (_q, o) => o.find((x) => /principale/.test(x.label))?.id });
    expect(vues.some((v) => v.startsWith("p2"))).toBe(true);
    const etapes: string[] = [];
    for (let i = 0; i < 12 && g.turn.activePlayerId === "p2"; i++) {
      etapes.push(g.turn.step);
      if (g.turn.step === "end" || g.turn.step === "cleanup") break;
      g = resous(act(g, "p2", { type: "nextStep" }));
    }
    expect(etapes).toContain("draw");
    expect(etapes).not.toContain("main1");
    expect(etapes).not.toContain("main2");
  });
  it("Oath of Druids : le joueur dont c'est l'entretien vise un adversaire qui a plus de créatures, puis révèle", () => {
    let [g] = pose(partie(3), vraie("Oath of Druids"));
    [g] = pose(g, creature("Ours"), "p3");
    g = dessus(g, "p2", [terrain("Forêt"), creature("Géant")]);
    const vues: string[] = [];
    const cimetiere = g.players.p2!.zones.graveyard.length;
    g = entretienDe(g, "p2", { vues, choix: oui, cible: () => [{ kind: "player", id: "p3" }] });
    expect(enJeu(g, "p2")).toContain("Géant");
    expect(g.players.p2!.zones.graveyard.length).toBe(cimetiere + 1);
    expect(vues.every((v) => v.startsWith("p2"))).toBe(true);
  });
  it("Oath of Lieges : le joueur choisit un terrain de base dans sa bibliothèque et le met en jeu", () => {
    let [g] = pose(partie(), vraie("Oath of Lieges"));
    [g] = pose(g, terrain());
    g = dessus(g, "p2", [terrain("Plaine", "Basic Land — Plains"), terrain("Marais", "Basic Land — Swamp"), terrain("Désert")]);
    const vues: string[] = [];
    g = entretienDe(g, "p2", { vues, cible: () => [{ kind: "player", id: "p1" }], choix: (q, o) => o.find((x) => x.label === "Marais")?.id ?? oui(q, o) });
    expect(vues.some((v) => v.startsWith("p2") && v.includes("Plaine") && !v.includes("Désert"))).toBe(true);
    expect(enJeu(g, "p2")).toEqual(["Marais"]);
  });
  it("Oath of Ghouls : reprend la carte de créature choisie", () => {
    let [g] = pose(partie(), vraie("Oath of Ghouls"));
    let a, b;
    [g, a] = pose(g, creature("Un"), "p2", "graveyard");
    [g, b] = pose(g, creature("Deux"), "p2", "graveyard");
    g = entretienDe(g, "p2", { cible: () => [{ kind: "player", id: "p1" }], choix: (q, o) => o.find((x) => x.id === b)?.id ?? oui(q, o) });
    expect([g.cards[a]!.zone, g.cards[b]!.zone]).toEqual(["graveyard", "hand"]);
  });
  it("Braids : ce joueur met une carte de sa main, sous son contrôle", () => {
    let [g] = pose(partie(), vraie("Braids, Conjurer Adept"));
    let ours, foudre;
    [g, ours] = pose(g, creature("Ours"), "p2", "hand");
    [g, foudre] = pose(g, fakeCard("Foudre", { typeLine: "Instant" }), "p2", "hand");
    const vues: string[] = [];
    g = entretienDe(g, "p2", { vues, choix: (q, o) => o.find((x) => x.id === ours)?.id ?? oui(q, o) });
    expect([g.cards[ours]!.zone, g.cards[ours]!.controllerId, g.cards[foudre]!.zone]).toEqual(["battlefield", "p2", "hand"]);
    expect(vues.join()).not.toContain("Foudre");
  });
  it("Oath of Druids : aucune cible légale quand personne n'a plus de créatures", () => {
    let [g] = pose(partie(), vraie("Oath of Druids"));
    [g] = pose(g, creature("Ours"), "p2");
    g = tourSuivant(g);
    expect(g.stack).toHaveLength(0);
  });
});

describe("Début d'entretien : payer ou subir", () => {
  it("Crovax : sacrifier met un marqueur +1/+1, refuser en retire un", () => {
    let [g, id] = pose(partie(), vraie("Crovax the Cursed"));
    g = structuredClone(g);
    g.cards[id]!.counters = { "+1/+1": 4 };
    const [g2, ours] = pose(g, creature("Ours"));
    const paye = entretienDe(g2, "p1", { choix: oui });
    expect(paye.cards[ours]!.zone).toBe("graveyard");
    expect(stats(paye, id)).toBe("5/5");
    const refuse = entretienDe(g2, "p1", { choix: non, accepte: false });
    expect(refuse.cards[ours]!.zone).toBe("battlefield");
    expect(stats(refuse, id)).toBe("3/3");
  });
  it("Phyrexian Soulgorger : l'entretien cumulatif demande une créature par marqueur d'âge, tout ou rien (118.3)", () => {
    let [g, id] = pose(partie(), vraie("Phyrexian Soulgorger"));
    let a, b;
    [g, a] = pose(g, creature("Ours A"));
    [g, b] = pose(g, creature("Ours B"));
    const paye = entretienDe(g, "p1", { choix: (q, o) => oui(q, o) ?? o.find((x) => x.id === a)?.id });
    expect(paye.cards[id]!.counters.age).toBe(1);
    expect([paye.cards[a]!.zone, paye.cards[b]!.zone, paye.cards[id]!.zone].filter((z) => z === "battlefield")).toHaveLength(2);
    // Au troisième marqueur, deux créatures (dont elle-même) ne suffisent pas.
    g = structuredClone(g);
    g.cards[id]!.counters = { age: 3 };
    const refuse = entretienDe(g, "p1", { choix: oui });
    expect(refuse.cards[id]!.zone).toBe("graveyard");
    expect([refuse.cards[a]!.zone, refuse.cards[b]!.zone]).toEqual(["battlefield", "battlefield"]);
  });
  it("Jötun Grunt : deux cartes d'un même cimetière, sinon elle est sacrifiée", () => {
    let [g, id] = pose(partie(), vraie("Jötun Grunt"));
    expect(entretienDe(g, "p1", { choix: oui }).cards[id]!.zone).toBe("graveyard");
    let x, y;
    [g, x] = pose(g, creature("Un"), "p2", "graveyard");
    [g, y] = pose(g, creature("Deux"), "p2", "graveyard");
    g = entretienDe(g, "p1", { choix: oui });
    expect(g.cards[id]!.zone).toBe("battlefield");
    // Une carte rangée dans la bibliothèque devient un nouvel objet (400.7).
    expect([x, y].filter((k) => g.players.p2!.zones.graveyard.includes(k))).toEqual([]);
    expect(g.players.p2!.zones.library.slice(-2).map((k) => nomDe(g, k)).sort()).toEqual(["Deux", "Un"]);
  });
  it("Innocent Traveler : si aucun adversaire ne sacrifie, elle se transforme", () => {
    let [g, id] = pose(partie(), vraie("Innocent Traveler"));
    [g] = pose(g, creature("Ours"), "p2");
    expect(entretienDe(g, "p1", { choix: oui }).cards[id]!.faceIndex).toBe(0);
    expect(entretienDe(g, "p1", { choix: non }).cards[id]!.faceIndex).toBe(1);
  });
  it("Minion of Leshrac : elle ne peut pas être son propre sacrifice, et s'engage si elle blesse", () => {
    let [g, id] = pose(partie(), vraie("Minion of Leshrac"));
    const avant = pv(g, "p1");
    g = entretienDe(g, "p1", { choix: oui });
    expect(pv(g, "p1")).toBe(avant - 5);
    expect(g.cards[id]!.tapped).toBe(true);
  });
});

describe("Début d'entretien : cartes révélées et zones", () => {
  it("Protection Racket : chaque adversaire paie la valeur de mana pour exiler, sinon la carte va en main", () => {
    let [g] = pose(partie(3), vraie("Protection Racket"));
    g = dessus(g, "p1", [fakeCard("Trois", { manaValue: 3, manaCost: "{3}" }), fakeCard("Quatre", { manaValue: 4, manaCost: "{4}" })]);
    const [p2, p3] = [pv(g, "p2"), pv(g, "p3")];
    g = entretienDe(g, "p1", { choix: (_q, _o, j) => (j === "p2" ? "yes" : "no") });
    expect([pv(g, "p2"), pv(g, "p3")]).toEqual([p2 - 3, p3]);
    expect(g.players.p1!.zones.exile.map((id) => nomDe(g, id))).toContain("Trois");
    expect(g.players.p1!.zones.hand.map((id) => nomDe(g, id))).toContain("Quatre");
  });
  it("Keen Duelist : chacun perd la valeur de la carte de l'autre", () => {
    let [g] = pose(partie(), vraie("Keen Duelist"));
    g = dessus(g, "p1", [fakeCard("Un", { manaValue: 1, manaCost: "{1}" })]);
    g = dessus(g, "p2", [creature("Cinq", { manaValue: 5, manaCost: "{5}" })]);
    const id2 = g.players.p2!.zones.library[0]!;
    const [a, b] = [pv(g, "p1"), pv(g, "p2")];
    g = structuredClone(g);
    // Le tour de p2 lui ferait piocher sa carte : on revient au tour de p1 en gardant le dessus.
    g = tourSuivant(g);
    g.players.p2!.zones.library.unshift(...g.players.p2!.zones.library.splice(1, 1));
    g = resous(tourSuivant(g), { cible: () => [{ kind: "player", id: "p2" }] });
    expect([pv(g, "p1"), pv(g, "p2")]).toEqual([a - 5, b - 1]);
    expect(g.players.p2!.zones.hand).toContain(id2);
  });
  it("Rekindled Flame : du cimetière à la main, seulement si un adversaire a la main vide", () => {
    let [g, id] = pose(partie(), vraie("Rekindled Flame"), "p1", "graveyard");
    expect(entretienDe(g, "p1").cards[id]!.zone).toBe("graveyard");
    g = structuredClone(g);
    const p2 = g.players.p2!;
    for (const x of p2.zones.hand.splice(0)) { g.cards[x]!.zone = "library"; p2.zones.library.push(x); }
    p2.zones.library = p2.zones.library.slice();
    g = tourSuivant(g);
    g = resous(g);
    for (const x of g.players.p2!.zones.hand.splice(0)) { g.cards[x]!.zone = "library"; g.players.p2!.zones.library.push(x); }
    g = tourSuivant(g);
    // La pioche de p2 a lieu à son étape de pioche : on la rend avant l'entretien de p1.
    if (g.players.p2!.zones.hand.length === 0) expect(resous(g).cards[id]!.zone).toBe("hand");
    else expect(resous(g).cards[id]!.zone).toBe("graveyard");
  });
  it("Phytotitan : revient au prochain entretien de son propriétaire, engagé", () => {
    let [g, id] = pose(partie(), vraie("Phytotitan"));
    g = resous(act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true }));
    expect(g.cards[id]!.zone).toBe("graveyard");
    g = resous(tourSuivant(g));
    expect(g.cards[id]!.zone).toBe("graveyard");
    g = resous(tourSuivant(g));
    expect([g.cards[id]!.zone, g.cards[id]!.tapped]).toEqual(["battlefield", true]);
  });
  it("Kozilek's Return : exilée du cimetière quand un gros Eldrazi est lancé", () => {
    let [g, id] = pose(partie(), vraie("Kozilek's Return"), "p1", "graveyard");
    let ours, eldrazi;
    [g, ours] = pose(g, creature("Colosse", { toughness: "5" }), "p2");
    [g, eldrazi] = pose(g, creature("Eldrazi", { typeLine: "Creature — Eldrazi", manaCost: "{0}", manaValue: 7, toughness: "9" }), "p1", "hand");
    g = resous(act(g, "p1", { type: "castSpell", cardId: eldrazi, targets: [] } as GameAction), { choix: oui });
    expect(g.cards[id]!.zone).toBe("exile");
    expect(g.cards[ours]!.zone).toBe("graveyard");
  });
});

describe("Début d'entretien : divers", () => {
  it("Culling Scales : seule la plus petite valeur de mana est une cible légale", () => {
    let [g, id] = pose(partie(), vraie("Culling Scales"));
    let petit, gros;
    [g, petit] = pose(g, creature("Petit", { manaValue: 1, manaCost: "{1}" }), "p2");
    [g, gros] = pose(g, creature("Gros", { manaValue: 6, manaCost: "{6}" }), "p2");
    g = tourSuivant(resous(tourSuivant(g)));
    const capacite = g.stack.find((x) => g.cards[x]!.ability?.needsTargets)!;
    if (capacite) {
      expect(applyAction(g, { actorId: "p1", action: { type: "chooseTargets", cardId: capacite, targets: [{ kind: "card", id: gros }] } }).ok).toBe(false);
      expect(applyAction(g, { actorId: "p1", action: { type: "chooseTargets", cardId: capacite, targets: [{ kind: "card", id }] } }).ok).toBe(false);
    }
    g = resous(g, { cible: () => [{ kind: "card", id: petit }] });
    expect(g.cards[petit]!.zone).toBe("graveyard");
    expect(g.cards[gros]!.zone).toBe("battlefield");
  });
  it("Obeka : autant d'entretiens de plus que de blessures infligées", () => {
    let [g, id] = pose(partie(), vraie("Obeka, Splitter of Seconds"));
    [g] = pose(g, fakeCard("Sablier", { typeLine: "Artifact", oracleText: "At the beginning of your upkeep, you gain 1 life." }));
    const avant = pv(g, "p1");
    const force = creatureStats(g, g.cards[id]!).power;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: id, defender: "p2" }] });
    for (let i = 0; i < 30 && g.turn.activePlayerId === "p1" && g.turn.step !== "main2"; i++) {
      g = resous(g);
      const r = applyAction(g, { actorId: "p1", action: { type: "nextStep" } });
      g = r.ok ? r.state : act(g, "p2", { type: "declareBlockers", blocks: [] });
    }
    expect(pv(resous(g), "p1")).toBe(avant + force);
  });
  it("Sarulf : exile les permanents dont la valeur de mana ne dépasse pas le nombre de marqueurs retirés", () => {
    let [g, id] = pose(partie(), vraie("Sarulf, Realm Eater"));
    let petit, gros, sol;
    [g, petit] = pose(g, creature("Petit", { manaValue: 2, manaCost: "{2}" }), "p2");
    [g, gros] = pose(g, creature("Gros", { manaValue: 3, manaCost: "{3}" }), "p2");
    [g, sol] = pose(g, terrain(), "p2");
    g = structuredClone(g);
    g.cards[id]!.counters = { "+1/+1": 2 };
    g = entretienDe(g, "p1", { choix: oui });
    expect([petit, gros, sol, id].map((x) => g.cards[x]!.zone)).toEqual(["exile", "battlefield", "battlefield", "battlefield"]);
    expect(g.cards[id]!.counters["+1/+1"] ?? 0).toBe(0);
  });
  it("Lavabrink Floodgates : les 6 blessures seulement quand le sacrifice a lieu, au troisième marqueur", () => {
    let [g, id] = pose(partie(), vraie("Lavabrink Floodgates"));
    let ours;
    [g, ours] = pose(g, creature("Ours"));
    const mettre = (_q: string, o: { id: string; label: string }[]) => o.find((x) => x.label === "Mettre un marqueur")?.id;
    for (const j of ["p2", "p1"]) {
      g = entretienDe(g, j, { choix: mettre });
      expect([g.cards[id]!.zone, g.cards[ours]!.zone]).toEqual(["battlefield", "battlefield"]);
    }
    g = entretienDe(g, "p2", { choix: mettre });
    expect([g.cards[id]!.zone, g.cards[ours]!.zone]).toEqual(["graveyard", "graveyard"]);
  });
  it("Curse of Thirst : une blessure par Malédiction attachée à ce joueur", () => {
    let [g, a] = pose(partie(), vraie("Curse of Thirst"));
    let b;
    [g, b] = pose(g, fakeCard("Malédiction", { typeLine: "Enchantment — Aura Curse", oracleText: "Enchant player" }));
    g = structuredClone(g);
    for (const x of [a, b]) g.cards[x]!.attachedPlayer = "p2";
    const avant = pv(g, "p2");
    expect(pv(entretienDe(g, "p2"), "p2")).toBe(avant - 2);
  });
  it("Aven Mimeomancer : 3/1 volante tant qu'elle porte un marqueur plume", () => {
    let [g] = pose(partie(), vraie("Aven Mimeomancer"));
    let ours;
    [g, ours] = pose(g, creature("Ours", { power: "5", toughness: "5" }), "p2");
    g = entretienDe(g, "p1", { choix: oui, cible: () => [{ kind: "card", id: ours }] });
    expect([stats(g, ours), hasKeyword(g, g.cards[ours]!, "flying")]).toEqual(["3/1", true]);
    g = structuredClone(g);
    g.cards[ours]!.counters = {};
    g = act(g, "p1", { type: "adjustLife", playerId: "p1", delta: 1 } as GameAction);
    expect([stats(g, ours), hasKeyword(g, g.cards[ours]!, "flying")]).toEqual(["5/5", false]);
  });
  it("Obzedat : exilé à l'étape de fin, il revient au prochain entretien de son contrôleur avec la célérité", () => {
    let [g, id] = pose(partie(), vraie("Obzedat, Ghost Council"));
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = resous(g);
    expect(g.cards[id]!.zone).toBe("exile");
    g = entretienDe(g, "p1", { cible: () => [{ kind: "player", id: "p2" }] });
    expect([g.cards[id]!.zone, hasKeyword(g, g.cards[id]!, "haste")]).toEqual(["battlefield", true]);
  });
  it("Rally the Ancestors : les créatures revenues sont exilées au prochain entretien de son contrôleur", () => {
    let [g, ours] = pose(partie(), creature("Ours", { manaValue: 0 }), "p1", "graveyard");
    let sort;
    [g, sort] = pose(g, { ...vraie("Rally the Ancestors"), manaCost: "{X}" }, "p1", "hand");
    g = resous(act(g, "p1", { type: "castSpell", cardId: sort, targets: [], xValue: 0 } as GameAction));
    expect(g.cards[ours]!.zone).toBe("battlefield");
    g = resous(tourSuivant(g));
    expect(g.cards[ours]!.zone).toBe("battlefield");
    expect(resous(tourSuivant(g)).cards[ours]!.zone).toBe("exile");
  });
  it("Chancellor of the Dross : révélée de la main de départ, elle agit au premier entretien de la partie, même chez l'adversaire", () => {
    let g = structuredClone(openingTestGame(2, 7, true));
    const id = g.players.p2!.zones.hand[0]!;
    g.cardData.chancelier = { ...vraie("Chancellor of the Dross"), id: "chancelier" };
    g.cards[id]!.cardId = "chancelier";
    for (const j of ["p1", "p2"]) g = act(g, j, { type: "keepHand" });
    const [a, b] = [pv(g, "p1"), pv(g, "p2")];
    expect(g.replacementChoice?.playerId).toBe("p2");
    g = act(g, "p2", { type: "chooseReplacement", optionId: "yes" });
    g = resous(g);
    expect(g.cards[id]!.zone).toBe("hand");
    expect([pv(g, "p1"), pv(g, "p2")]).toEqual([a - 3, b + 3]);
  });
});

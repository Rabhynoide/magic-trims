// « … de cette façon » (this way), lot 1 : comportement en jeu des cas délicats (textes Oracle exacts : test/lots/de-cette-facon-1.json).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { type Target } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import lot from "./lots/de-cette-facon-1.json" with { type: "json" };

const vraie = (nom: string): CardData => {
  const c = (lot as unknown as { cartes: { carte: CardData }[] }).cartes.find((x) => x.carte.name.split(" // ")[0] === nom);
  if (!c) throw new Error(`Carte absente : ${nom}`);
  return c.carte;
};
const essaie = (g: GameState, joueur: string, action: GameAction) => applyAction(g, { actorId: joueur, action });
const act = (g: GameState, joueur: string, action: GameAction): GameState => {
  const r = essaie(g, joueur, action);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const creature = (nom: string, colors: string[] = [], plus: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "", colors, ...plus });
const terrain = (nom: string, typeLine = "Land", oracleText = "") => fakeCard(nom, { typeLine, oracleText, manaCost: "", manaValue: 0, colors: [] });
const foret = () => terrain("Forest", "Basic Land — Forest");

/** Une carte (la première de la main) prend les données voulues, puis va dans la zone voulue, sans mal d'invocation. */
function pose(g: GameState, carte: CardData, joueur = "p1", ou: "battlefield" | "hand" = "battlefield"): [GameState, string] {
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
type Reponses = { choix?: (question: string, options: { id: string; label: string }[], joueur: string) => string | undefined; vues?: string[]; cible?: Target[]; cartes?: (options: string[]) => string[]; paye?: string };
/** Résout la pile, en répondant à chaque question. */
function resous(g: GameState, r: Reponses = {}): GameState {
  for (let i = 0; i < 200; i++) {
    g = keepTriggerOrder(g);
    if (g.replacementChoice) {
      const q = g.replacementChoice;
      r.vues?.push(`${q.playerId} ${q.options.map((o) => o.label).join("|")}`);
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: r.choix?.(q.what, q.options, q.playerId) ?? q.recommended });
      continue;
    }
    const pile = g.stack.map((id) => g.cards[id]!);
    const choix = Object.values(g.cards).find((c) => c.cardChoice);
    if (choix) {
      const k = choix.cardChoice!;
      const par = k.playerId ?? choix.controllerId;
      r.vues?.push(`${par} ${k.options.map((id) => g.cardData[g.cards[id]!.cardId]!.name).join("|")}`);
      g = act(g, par, { type: "chooseCards", cardId: choix.instanceId, cardIds: r.cartes?.(k.options) ?? k.options.slice(0, k.min) });
      continue;
    }
    const cibles = pile.find((c) => c.ability?.needsTargets);
    if (cibles) {
      g = act(g, cibles.controllerId, { type: "chooseTargets", cardId: cibles.instanceId, targets: r.cible ?? [] });
      continue;
    }
    const attente = pile.find((c) => c.ability?.awaitingDecision);
    if (attente) {
      g = act(g, attente.controllerId, { type: "decideOptional", cardId: attente.instanceId, accept: true, ...(r.paye ? { choice: r.paye } : {}) });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  throw new Error("la pile ne se vide pas");
}
const partie = (n = 2): GameState => {
  const g = structuredClone(act(newTestGame(n, 7), "p1", { type: "nextStep", to: "main1" }));
  for (const p of Object.values(g.players)) p.manaPool = { ...p.manaPool, W: 9, U: 9, B: 9, R: 9, G: 9, C: 9 };
  return g;
};
const surCarte = (...ids: string[]): Target[] => ids.map((id) => ({ kind: "card", id }));
/** Lance une carte de la main de p1 sans payer (réserve pleine) et résout. */
function lance(g: GameState, nom: string, targets: Target[], r: Reponses = {}, plus: object = {}): GameState {
  let id;
  [g, id] = pose2(g, vraie(nom));
  return resous(act(g, "p1", { type: "castSpell", cardId: id, targets, ...plus } as GameAction), r);
}
const stats = (g: GameState, id: string) => {
  const s = creatureStats(g, g.cards[id]!);
  return `${s.power}/${s.toughness}`;
};
const main = (g: GameState, j: string) => g.players[j]!.zones.hand.length;
const nomDe = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;
const enJeu = (g: GameState, j: string, nom: RegExp) => g.players[j]!.zones.battlefield.filter((id) => nom.test(nomDe(g, id)));
const zone = (g: GameState, id: string) => g.cards[id]!.zone;
const artefact = (nom: string, plus: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Artifact", oracleText: "", ...plus });
/** Ces cartes deviennent le dessus de la bibliothèque, dans l'ordre. */
function dessus(g: GameState, j: string, ...cartes: CardData[]): [GameState, string[]] {
  g = structuredClone(g);
  const ids = g.players[j]!.zones.library.slice(0, cartes.length);
  cartes.forEach((carte, i) => {
    const cle = `dessus-${ids[i]}`;
    g.cardData[cle] = { ...carte, id: cle };
    g.cards[ids[i]!]!.cardId = cle;
  });
  return [g, ids];
}
/** La carte va de la main au cimetière (les données voulues). */
function auCimetiere(g: GameState, carte: CardData, j = "p1"): [GameState, string] {
  let id;
  [g, id] = pose(g, carte, j, "hand");
  g = act(g, j, { type: "moveCard", cardId: id, to: "graveyard", force: true });
  g.stack = [];
  return [g, id];
}
/** p2 lance ce sort pendant le tour de p1 ; il reste sur la pile. */
function adverse(g: GameState, carte: CardData): [GameState, string] {
  let id;
  [g, id] = pose(g, carte, "p2", "hand");
  return [act(g, "p2", { type: "castSpell", cardId: id, targets: [] } as GameAction), id];
}
const flash = (nom: string, plus: Partial<CardData> = {}) => creature(nom, [], { oracleText: "Flash", keywords: ["Flash"], manaCost: "{2}", manaValue: 2, ...plus });
/** Contre le sort de p2 et résout. */
function contre(nom: string, carte: CardData, r: Reponses = {}): [GameState, string] {
  let g = partie(2), sort;
  [g, sort] = adverse(g, carte);
  g = act(g, "p2", { type: "passPriority" });
  return [lance(g, nom, surCarte(sort), r), sort];
}

/** Lance cette carte quelconque de la main de p1. */
function lance2(g: GameState, carte: CardData, r: Reponses = {}): GameState {
  let id;
  [g, id] = pose2(g, carte);
  return resous(act(g, "p1", { type: "castSpell", cardId: id, targets: [] } as GameAction), r);
}
/** Dans la main de p1, sans toucher à la pile. */
function pose2(g: GameState, carte: CardData): [GameState, string] {
  const pile = [...g.stack];
  const [h, id] = pose(g, carte, "p1", "hand");
  h.stack = pile;
  return [h, id];
}

describe("créatures mortes ou blessées ainsi", () => {
  it("Saw in Half : deux copies à la moitié de la force et de l'endurance, arrondies au supérieur, pour le contrôleur de la créature", () => {
    let g = partie(2), x;
    [g, x] = pose(g, creature("Ourson", [], { power: "5", toughness: "3" }), "p2");
    g = lance(g, "Saw in Half", surCarte(x));
    const copies = enJeu(g, "p2", /Ourson/);
    expect(copies.map((id) => stats(g, id))).toEqual(["3/2", "3/2"]);
    expect(copies.every((id) => g.cards[id]!.isToken)).toBe(true);
  });
  it("Saw in Half : rien si la créature ne meurt pas (indestructible)", () => {
    let g = partie(2), x;
    [g, x] = pose(g, creature("Ourson", [], { oracleText: "Indestructible", keywords: ["Indestructible"] }), "p2");
    g = lance(g, "Saw in Half", surCarte(x));
    expect(enJeu(g, "p2", /Ourson/)).toEqual([x]);
  });
  it("Come Back Wrong : la carte revient sous le contrôle du lanceur, sacrifiée à sa prochaine étape de fin", () => {
    let g = partie(2), x;
    [g, x] = pose(g, creature("Ourson"), "p2");
    g = lance(g, "Come Back Wrong", surCarte(x));
    expect(zone(g, x)).toBe("battlefield");
    expect(g.cards[x]!.controllerId).toBe("p1");
    g = resous(act(g, "p1", { type: "nextStep", to: "end" }));
    expect(zone(g, x)).toBe("graveyard");
  });
  it("Zero Point Ballad : une seule créature détruite ainsi revient (X d'au moins 6)", () => {
    let g = partie(2), a, b, vieux;
    [g, a] = pose(g, creature("Petit A", [], { toughness: "2" }), "p2");
    [g, b] = pose(g, creature("Petit B", [], { toughness: "2", manaValue: 5 }), "p2");
    [g, vieux] = auCimetiere(g, creature("Ancien", [], { manaValue: 9 }), "p2");
    g = lance(g, "Zero Point Ballad", [], {}, { x: 6 });
    expect([a, b].filter((id) => zone(g, id) === "battlefield").length).toBe(1);
    expect(zone(g, vieux)).toBe("graveyard");
  });
  it("Play with Fire : regard 1 seulement si un joueur est blessé", () => {
    let g = partie(2), x;
    [g, x] = pose(g, creature("Ourson"), "p2");
    expect(zone(lance(g, "Play with Fire", surCarte(x)), x)).toBe("graveyard");
    expect(() => lance(g, "Play with Fire", [{ kind: "player", id: "p2" }])).toThrow(/ranger les cartes de son regard/);
  });
  it("« they discard a card » : le joueur blessé ainsi (Sonic Shrieker)", () => {
    let g = partie(2), id;
    [g, id] = pose2(g, creature("Hurleur", [], { oracleText: "When this creature enters, it deals 2 damage to any target and you gain 2 life. If a player is dealt damage this way, they discard a card." }));
    const avant = main(g, "p2");
    g = resous(act(g, "p1", { type: "castSpell", cardId: id, targets: [] } as GameAction), { cible: [{ kind: "player", id: "p2" }], cartes: (o) => o.slice(0, 1) });
    expect(main(g, "p2")).toBe(avant - 1);
  });
  it("Marauding Raptor : +2/+0 seulement si la créature blessée est un Dinosaure", () => {
    for (const [type, attendu] of [["Dinosaur", "4/3"], ["Bear", "2/3"]] as const) {
      let g = partie(2), r;
      [g, r] = pose(g, vraie("Marauding Raptor"));
      g = lance2(g, creature("Arrivant", [], { typeLine: `Creature — ${type}`, toughness: "4", manaCost: "{1}", manaValue: 1 }));
      expect(stats(g, r)).toBe(attendu);
    }
  });
  it("Flood of Tears : une carte de permanent posée si quatre permanents non-jetons à toi sont renvoyés", () => {
    for (const n of [3, 4]) {
      let g = partie(2);
      for (let i = 0; i < n; i++) [g] = pose(g, artefact(`Babiole ${i}`));
      [g] = pose(g, artefact("Autre"), "p2");
      g = lance(g, "Flood of Tears", [], { cartes: (o) => o.slice(0, 1), choix: (_q, o) => o.find((x) => !/^(?:no|non|none|aucun)/i.test(x.id))?.id });
      expect(g.players.p1!.zones.battlefield.length).toBe(n === 4 ? 1 : 0);
    }
  });
  it("Break the Spell : pioche pour un jeton adverse ou un permanent à toi, pas pour un permanent adverse", () => {
    for (const [j, pioche] of [["p1", 1], ["p2", 0]] as const) {
      let g = partie(2), e;
      [g, e] = pose(g, fakeCard("Aura", { typeLine: "Enchantment", oracleText: "" }), j);
      const avant = main(g, "p1");
      g = lance(g, "Break the Spell", surCarte(e));
      expect(main(g, "p1") - avant).toBe(pioche - 1);
    }
  });
});

describe("sorts et capacités contrecarrés ainsi (614.1a)", () => {
  it("Remand : le sort revient dans la main de son propriétaire, et une carte est piochée", () => {
    const [g, sort] = contre("Remand", flash("Ourson"));
    expect(zone(g, sort)).toBe("hand");
    expect(g.players.p2!.zones.hand).toContain(sort);
  });
  it("Hinder : au choix de celui qui contrecarre, dessus ou dessous", () => {
    for (const [id, place] of [["top", 0], ["bottom", -1]] as const) {
      const [g] = contre("Hinder", flash("Ourson"), { choix: (_q, o) => o.find((x) => x.id === id)?.id });
      expect(nomDe(g, g.players.p2!.zones.library.at(place)!)).toBe("Ourson");
    }
  });
  it("Desertion : une créature contrecarrée arrive sous ton contrôle, un éphémère va au cimetière", () => {
    const [g, sort] = contre("Desertion", flash("Ourson"));
    expect(zone(g, sort)).toBe("battlefield");
    expect(g.cards[sort]!.controllerId).toBe("p1");
    const [g2, s2] = contre("Desertion", fakeCard("Éclair", { typeLine: "Instant", oracleText: "Draw a card.", manaCost: "{1}", manaValue: 1 }));
    expect(zone(g2, s2)).toBe("graveyard");
  });
  it("Tishana's Tidebinder : la créature dont la capacité est contrecarrée perd ses capacités tant qu'il reste", () => {
    let g = partie(2), x, t;
    [g, x] = pose(g, creature("Pingeur", [], { oracleText: "Flying\n{T}: Draw a card.", keywords: ["Flying"] }), "p2");
    g = act(g, "p2", { type: "activateAbility", cardId: x, index: 0, targets: [] } as GameAction);
    const capacite = g.stack[0]!;
    g = act(g, "p2", { type: "passPriority" });
    const avant = main(g, "p2");
    [g, t] = pose2(g, vraie("Tishana's Tidebinder"));
    g = resous(act(g, "p1", { type: "castSpell", cardId: t, targets: [] } as GameAction), { cible: surCarte(capacite) });
    expect(main(g, "p2")).toBe(avant);
    expect(hasKeyword(g, g.cards[x]!, "Flying")).toBe(false);
    g = act(g, "p1", { type: "moveCard", cardId: t, to: "graveyard", force: true });
    expect(hasKeyword(g, g.cards[x]!, "Flying")).toBe(true);
  });
});

describe("cartes déplacées, piochées, révélées ainsi", () => {
  it("Truce : deux points de vie par carte non piochée", () => {
    let g = partie(2);
    const [vie, m] = [g.players.p2!.life, main(g, "p2")];
    g = lance(g, "Truce", [], { choix: (_q, o, j) => (j === "p2" ? "0" : o[0]!.id) });
    expect(g.players.p2!.life).toBe(vie + 4);
    expect(main(g, "p2")).toBe(m);
  });
  it("Hex Magic, Memory Jar : la main exilée est remplacée ; le bocal la rend à l'étape de fin", () => {
    let g = partie(2), jar;
    [g, jar] = pose(g, vraie("Memory Jar"));
    const mains = { p1: [...g.players.p1!.zones.hand], p2: [...g.players.p2!.zones.hand] };
    g = resous(act(g, "p1", { type: "activateAbility", cardId: jar, index: 0, targets: [] } as GameAction));
    expect([main(g, "p1"), main(g, "p2")]).toEqual([7, 7]);
    expect(mains.p2.every((id) => zone(g, id) === "exile" && g.cards[id]!.faceDown)).toBe(true);
    const provisoire = [...g.players.p2!.zones.hand];
    g = resous(act(g, "p1", { type: "nextStep", to: "end" }));
    expect([...g.players.p1!.zones.hand].sort()).toEqual(mains.p1.sort());
    expect([...g.players.p2!.zones.hand].sort()).toEqual(mains.p2.sort());
    expect(provisoire.every((id) => zone(g, id) === "graveyard")).toBe(true);
  });
  it("Grindstone : la meule reprend tant que les deux nouvelles cartes partagent une couleur", () => {
    let g = partie(2), m;
    [g, m] = pose(g, vraie("Grindstone"));
    [g] = dessus(g, "p2", ...["U", "U", "B", "B", "R", "G"].map((k, i) => creature(`Carte ${i}`, [k])));
    const avant = g.players.p2!.zones.graveyard.length;
    g = resous(act(g, "p1", { type: "activateAbility", cardId: m, index: 0, targets: [{ kind: "player", id: "p2" }] } as GameAction));
    expect(g.players.p2!.zones.graveyard.length - avant).toBe(6);
  });
  it("Sphinx's Tutelage : deux terrains de la même couleur ne comptent pas", () => {
    let g = partie(2);
    [g] = pose(g, vraie("Sphinx's Tutelage"));
    [g] = dessus(g, "p2", terrain("Dryade", "Land Creature — Forest"), creature("Vert", ["G"]), creature("Bleu", ["U"]), creature("Bleu 2", ["U"]));
    const avant = g.players.p2!.zones.graveyard.length;
    g = resous(act(g, "p1", { type: "draw", count: 1 } as GameAction), { cible: [{ kind: "player", id: "p2" }] });
    expect(g.players.p2!.zones.graveyard.length - avant).toBe(2);
  });
  it("Deadly Brew : la carte sacrifiée ainsi n'est pas « another permanent card »", () => {
    let g = partie(2), x;
    [g, x] = pose(g, creature("Ourson"));
    const vues: string[] = [];
    const seule = lance(g, "Deadly Brew", [], { vues });
    expect(zone(seule, x)).toBe("graveyard");
    let vieux;
    [g, vieux] = auCimetiere(g, artefact("Babiole"));
    g = lance(g, "Deadly Brew", [], { cartes: (o) => o.slice(0, 1), choix: (_q, o) => o.find((k) => !/^(?:no|non|none|aucun|fini|stop)/i.test(k.id))?.id });
    expect(zone(g, vieux)).toBe("hand");
    expect(zone(g, x)).toBe("graveyard");
  });
  it("Primitive Etchings : la première carte piochée du tour est révélée ; une créature fait piocher, une fois", () => {
    let g = partie(2);
    [g] = pose(g, vraie("Primitive Etchings"));
    [g] = dessus(g, "p1", creature("Ourson A"), creature("Ourson B"), creature("Ourson C"));
    delete (g.players.p1! as { drawsThisTurn?: unknown }).drawsThisTurn;
    const avant = main(g, "p1");
    g = resous(act(g, "p1", { type: "draw", count: 1 } as GameAction));
    expect(main(g, "p1") - avant).toBe(2);
  });
  it("Trade Route Envoy : le marqueur seulement sans pioche", () => {
    let g = partie(2), avec;
    const g1 = lance(g, "Trade Route Envoy", []);
    const e1 = enJeu(g1, "p1", /Envoy/)[0]!;
    expect(g1.cards[e1]!.counters["+1/+1"]).toBe(1);
    [g, avec] = pose(g, creature("Marqué"));
    g = structuredClone(g);
    g.cards[avec]!.counters["+1/+1"] = 1;
    const m = main(g, "p1");
    g = lance(g, "Trade Route Envoy", []);
    expect(g.cards[enJeu(g, "p1", /Envoy/)[0]!]!.counters["+1/+1"] ?? 0).toBe(0);
    expect(main(g, "p1")).toBe(m);
  });
  it("Expand the Sphere : prolifère autant de fois qu'il manque de terrains", () => {
    let g = partie(2), x;
    [g, x] = pose(g, creature("Marqué"));
    g.cards[x]!.counters["+1/+1"] = 1;
    [g] = dessus(g, "p1", ...Array.from({ length: 6 }, (_, i) => creature(`Carte ${i}`)));
    const vues: string[] = [];
    g = lance(g, "Expand the Sphere", [], { vues, cartes: (o) => o, choix: (_q, o) => o[0]!.id });
    expect(g.log.filter((e) => /prolif/i.test(e.message)).length).toBeGreaterThanOrEqual(2);
  });
});

describe("permissions de lancer (« if you cast a spell this way »)", () => {
  /** Lance une carte du cimetière ou du dessus de la bibliothèque. */
  const depuis = (g: GameState, id: string, r: Reponses = {}) => resous(act(g, "p1", { type: "castSpell", cardId: id, targets: [] } as GameAction), r);
  it("Edgar, Master Machinist : l'artefact arrive engagé, une fois par tour", () => {
    let g = partie(2), a, b;
    [g] = pose(g, vraie("Edgar, Master Machinist"));
    [g, a] = auCimetiere(g, artefact("Babiole A"));
    [g, b] = auCimetiere(g, artefact("Babiole B"));
    g = depuis(g, a);
    expect([zone(g, a), g.cards[a]!.tapped]).toEqual(["battlefield", true]);
    expect(essaie(g, "p1", { type: "castSpell", cardId: b, targets: [] } as GameAction).ok).toBe(false);
  });
  it("Noctis : 3 PV en plus du coût, marqueur « finality », sans limite de nombre", () => {
    let g = partie(2), a, b;
    [g] = pose(g, vraie("Noctis, Prince of Lucis"));
    [g, a] = auCimetiere(g, artefact("Babiole A"));
    [g, b] = auCimetiere(g, artefact("Babiole B"));
    const vie = g.players.p1!.life;
    g = depuis(depuis(g, a), b);
    expect(g.players.p1!.life).toBe(vie - 6);
    expect([a, b].map((id) => g.cards[id]!.counters.finality)).toEqual([1, 1]);
  });
  it("Leonardo, Sewer Samurai : force ou endurance de 1 ou moins, pendant ton tour", () => {
    let g = partie(2), petit, grand;
    [g] = pose(g, vraie("Leonardo, Sewer Samurai"));
    [g, petit] = auCimetiere(g, creature("Petit", [], { power: "4", toughness: "1" }));
    [g, grand] = auCimetiere(g, creature("Grand"));
    expect(essaie(g, "p1", { type: "castSpell", cardId: grand, targets: [] } as GameAction).ok).toBe(false);
    g = depuis(g, petit);
    expect(g.cards[petit]!.counters.finality).toBe(1);
  });
  it("Elsha : un sort du dessus de la bibliothèque se lance comme avec le flash", () => {
    let g = partie(2), ids: string[];
    [g] = pose(g, vraie("Elsha of the Infinite"));
    [g, ids] = dessus(g, "p1", artefact("Babiole"));
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = structuredClone(g);
    g.players.p1!.manaPool = { ...g.players.p1!.manaPool, C: 9 };
    g = depuis(g, ids[0]!);
    expect(zone(g, ids[0]!)).toBe("battlefield");
  });
  it("Thundermane Dragon : force 4 ou plus, et la célérité ; Mikey & Don : un marqueur +1/+1 pour une créature", () => {
    let g = partie(2), ids: string[];
    [g] = pose(g, vraie("Thundermane Dragon"));
    let petit;
    [petit, ids] = dessus(g, "p1", creature("Ourson"));
    expect(essaie(petit, "p1", { type: "castSpell", cardId: ids[0]!, targets: [] } as GameAction).ok).toBe(false);
    [g, ids] = dessus(g, "p1", creature("Géant", [], { power: "4", toughness: "4" }));
    g = depuis(g, ids[0]!);
    expect(hasKeyword(g, g.cards[ids[0]!]!, "Haste")).toBe(true);
    let h = partie(2);
    [h] = pose(h, vraie("Mikey & Don, Party Planners"));
    [h, ids] = dessus(h, "p1", creature("Tortue", [], { typeLine: "Creature — Turtle" }));
    h = depuis(h, ids[0]!);
    expect(stats(h, ids[0]!)).toBe("3/3");
  });
  it("Galea : l'équipement lancé ainsi gagne « attache-le à une créature ciblée »", () => {
    let g = partie(2), ids: string[], galea;
    [g, galea] = pose(g, vraie("Galea, Kindler of Hope"));
    [g, ids] = dessus(g, "p1", fakeCard("Épée", { typeLine: "Artifact — Equipment", oracleText: "Equipped creature gets +1/+1.\nEquip {2}" }));
    g = depuis(g, ids[0]!, { cible: surCarte(galea) });
    expect(g.cards[ids[0]!]!.attachedTo).toBe(galea);
  });
});

describe("capacités réflexes et quantités", () => {
  it("Cait Sith, Hidetsugu : « that card's mana value » est celle de la carte exilée ainsi", () => {
    let g = partie(2), h, x;
    [g, h] = pose(g, vraie("Hidetsugu, Devouring Chaos"));
    [g] = dessus(g, "p1", artefact("Carte exilée", { manaValue: 4 }));
    [g, x] = pose(g, creature("Cible", [], { toughness: "9", manaValue: 1 }), "p2");
    const cap = [0, 1].find((index) => essaie(g, "p1", { type: "activateAbility", cardId: h, index, targets: [] } as GameAction).ok && /exile/i.test(vraie("Hidetsugu, Devouring Chaos").oracleText.split("\n")[index] ?? ""));
    g = resous(act(g, "p1", { type: "activateAbility", cardId: h, index: cap, targets: [] } as GameAction), { cible: surCarte(x) });
    expect(g.cards[x]!.damage).toBe(4);
  });
  it("Kalitas : un jeton à la force et l'endurance de la créature détruite", () => {
    let g = partie(2), k, x;
    [g, k] = pose(g, vraie("Kalitas, Bloodchief of Ghet"));
    [g, x] = pose(g, creature("Géant", [], { power: "5", toughness: "7" }), "p2");
    g = resous(act(g, "p1", { type: "activateAbility", cardId: k, index: 0, targets: surCarte(x) } as GameAction));
    expect(enJeu(g, "p1", /Vampire/).map((id) => stats(g, id))).toEqual(["5/7"]);
  });
  it("Kaima : un marqueur par créature provoquée ainsi", () => {
    let g = partie(2), k, x;
    [g, k] = pose(g, vraie("Kaima, the Fractured Calm"));
    [g, x] = pose(g, creature("Enchantée"), "p2");
    [g] = pose(g, creature("Libre"), "p2");
    let aura;
    [g, aura] = pose2(g, fakeCard("Entrave", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature" }));
    g = resous(act(g, "p1", { type: "castSpell", cardId: aura, targets: surCarte(x) } as GameAction));
    const avant = g.cards[k]!.counters["+1/+1"] ?? 0;
    g = resous(act(g, "p1", { type: "nextStep", to: "end" }));
    expect((g.cards[k]!.counters["+1/+1"] ?? 0) - avant).toBe(1);
  });
  it("Soul Partition : l'adversaire paie {2} de plus pour relancer sa carte", () => {
    let g = partie(2), x;
    [g, x] = pose(g, artefact("Babiole", { manaCost: "{1}", manaValue: 1 }), "p2");
    g = lance(g, "Soul Partition", surCarte(x));
    expect(g.cards[x]!.castPermission?.costMore).toBe(2);
  });
  it("Kwain : chacun peut piocher ; seuls ceux qui ont pioché gagnent 1 PV", () => {
    let g = partie(2), k;
    [g, k] = pose(g, vraie("Kwain, Itinerant Meddler"));
    const vies = [g.players.p1!.life, g.players.p2!.life];
    g = resous(act(g, "p1", { type: "activateAbility", cardId: k, index: 0, targets: [] } as GameAction), { choix: (_q, o, j) => (j === "p2" ? o.find((x) => /^(?:0|no|non)$/i.test(x.id))?.id : o.find((x) => /^(?:1|yes|oui)$/i.test(x.id))?.id) });
    expect([g.players.p1!.life - vies[0]!, g.players.p2!.life - vies[1]!]).toEqual([1, 0]);
  });
  it("Unleash the Inferno : l'excès fixe la valeur de mana maximale de la cible", () => {
    let g = partie(2), x, petit, gros;
    [g, x] = pose(g, creature("Ourson", [], { toughness: "4" }), "p2");
    [g, petit] = pose(g, artefact("Petit", { manaValue: 3 }), "p2");
    [g, gros] = pose(g, artefact("Gros", { manaValue: 4 }), "p2");
    const vise = (id: string) => lance(g, "Unleash the Inferno", surCarte(x), { cible: surCarte(id) });
    expect(zone(vise(petit), petit)).toBe("graveyard");
    expect(zone(vise(gros), gros)).toBe("battlefield");
  });
  it("Burn at the Stake : trois fois le nombre de créatures engagées pour le coût", () => {
    let g = partie(2), a, b;
    [g, a] = pose(g, creature("Ourson A"));
    [g, b] = pose(g, creature("Ourson B"));
    const vie = g.players.p2!.life;
    g = lance(g, "Burn at the Stake", [{ kind: "player", id: "p2" }], {}, { extraCosts: [{ cards: [a, b] }] });
    expect(g.players.p2!.life).toBe(vie - 6);
  });
  it("Devouring Greed : 2 PV, plus 2 par Esprit sacrifié", () => {
    let g = partie(2), a;
    [g, a] = pose(g, creature("Esprit", [], { typeLine: "Creature — Spirit" }));
    const [moi, lui] = [g.players.p1!.life, g.players.p2!.life];
    expect(zone(lance(g, "Devouring Greed", [{ kind: "player", id: "p2" }], {}, { extraCosts: [{ cards: [a] }] }), a)).toBe("graveyard");
    const sans = lance(g, "Devouring Greed", [{ kind: "player", id: "p2" }], {}, { extraCosts: [{ cards: [] }] });
    expect(sans.players.p2!.life).toBe(lui - 2);
    g = lance(g, "Devouring Greed", [{ kind: "player", id: "p2" }], {}, { extraCosts: [{ cards: [a] }] });
    expect([g.players.p1!.life, g.players.p2!.life]).toEqual([moi + 4, lui - 4]);
  });
  it("The Elderspell : deux marqueurs de loyauté par planeswalker détruit", () => {
    let g = partie(2), mien, a, b;
    const marcheur = (nom: string) => fakeCard(nom, { typeLine: "Legendary Planeswalker — Ral", oracleText: "", loyalty: "3" });
    [g, mien] = pose(g, marcheur("Mien"));
    [g, a] = pose(g, marcheur("A"), "p2");
    [g, b] = pose(g, marcheur("B"), "p2");
    g = lance(g, "The Elderspell", surCarte(a, b));
    expect(g.cards[mien]!.counters.loyalty).toBe(7);
  });
  it("Astarion's Thirst : la force de la créature exilée, sur un commandant", () => {
    let g = partie(2), x, chef;
    [g, chef] = pose(g, creature("Chef"));
    g.cards[chef]!.isCommander = true;
    [g] = pose(g, creature("Autre"));
    [g, x] = pose(g, creature("Géant", [], { power: "5" }), "p2");
    g = lance(g, "Astarion's Thirst", surCarte(x));
    expect(g.cards[chef]!.counters["+1/+1"]).toBe(5);
  });
  it("Matopi Golem : le marqueur -1/-1 quand le bouclier de régénération sert, pas avant", () => {
    let g = partie(2), m;
    [g, m] = pose(g, vraie("Matopi Golem"));
    g = resous(act(g, "p1", { type: "activateAbility", cardId: m, index: 0, targets: [] } as GameAction));
    expect(g.cards[m]!.counters["-1/-1"] ?? 0).toBe(0);
    let tue;
    [g, tue] = pose(g, fakeCard("Meurtre", { typeLine: "Instant", oracleText: "Destroy target creature.", manaCost: "{B}", manaValue: 1 }), "p1", "hand");
    g = resous(act(g, "p1", { type: "castSpell", cardId: tue, targets: surCarte(m) } as GameAction));
    expect(zone(g, m)).toBe("battlefield");
    expect(g.cards[m]!.counters["-1/-1"]).toBe(1);
  });
  it("Debt of Loyalty : le contrôle change quand la créature régénère", () => {
    let g = partie(2), x, tue;
    [g, x] = pose(g, creature("Ourson"), "p2");
    g = lance(g, "Debt of Loyalty", surCarte(x));
    expect(g.cards[x]!.controllerId).toBe("p2");
    [g, tue] = pose(g, fakeCard("Meurtre", { typeLine: "Instant", oracleText: "Destroy target creature.", manaCost: "{B}", manaValue: 1 }), "p1", "hand");
    g = resous(act(g, "p1", { type: "castSpell", cardId: tue, targets: surCarte(x) } as GameAction));
    expect([zone(g, x), g.cards[x]!.controllerId]).toEqual(["battlefield", "p1"]);
  });
  it("Thromok : X marqueurs pour chacune des X créatures dévorées", () => {
    let g = partie(2);
    for (let i = 0; i < 3; i++) [g] = pose(g, creature(`Ourson ${i}`));
    g = lance(g, "Thromok the Insatiable", [], { cartes: (o) => o });
    expect(g.cards[enJeu(g, "p1", /Thromok/)[0]!]!.counters["+1/+1"]).toBe(9);
  });
  it("From the Ashes : une recherche par terrain détruit, pour son contrôleur", () => {
    let g = partie(2);
    [g] = pose(g, terrain("Bidonville"), "p2");
    [g] = pose(g, foret(), "p2");
    [g] = dessus(g, "p2", foret());
    const vues: string[] = [];
    g = lance(g, "From the Ashes", [], { vues, cartes: (o) => o.slice(0, 1) });
    expect(enJeu(g, "p2", /Bidonville/).length).toBe(0);
    expect(enJeu(g, "p2", /Forest/).length).toBe(2);
  });
  it("Boneyard Desecrator : un Trésor seulement pour un hors-la-loi", () => {
    for (const [type, n] of [["Pirate", 1], ["Bear", 0]] as const) {
      let g = partie(2), d, x;
      [g, d] = pose(g, vraie("Boneyard Desecrator"));
      [g, x] = pose(g, creature("Victime", [], { typeLine: `Creature — ${type}` }));
      g = resous(act(g, "p1", { type: "activateAbility", cardId: d, index: 0, targets: [], sacrifice: x } as GameAction));
      expect(enJeu(g, "p1", /Treasure/).length).toBe(n);
    }
  });
});

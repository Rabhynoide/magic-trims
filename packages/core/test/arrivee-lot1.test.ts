// Capacités d'arrivée, lot 1 : comportement en jeu des cas délicats (textes Oracle exacts : test/lots/arrivee-1.json).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword, canBlock } from "../src/combat.js";
import { parseSpellEffects, type Target } from "../src/effects.js";

import { matchesPermanent } from "../src/effects-match.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import lot1 from "./lots/arrivee-1.json" with { type: "json" };
import lot2 from "./lots/arrivee-2.json" with { type: "json" };
import lot3 from "./lots/arrivee-3.json" with { type: "json" };

const vraie = (nom: string): CardData => {
  const c = ([lot1, lot2, lot3] as unknown as { cartes: { carte: CardData }[] }[]).flatMap((l) => l.cartes).find((x) => x.carte.name.split(" // ")[0] === nom);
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
type Reponses = { choix?: (question: string, options: { id: string; label: string }[], joueur: string) => string | undefined; vues?: string[]; cible?: Target[]; cartes?: (options: string[]) => string[]; paye?: string; modes?: number[][] };
const cardNom = (g: GameState, c: { cardId: string }) => g.cardData[c.cardId]?.name ?? "";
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
      g = act(g, attente.ability!.decider ?? attente.controllerId, { type: "decideOptional", cardId: attente.instanceId, accept: true, ...(r.paye ? { choice: r.paye } : {}) });
      continue;
    }
    const modal = pile.find((c) => c.modes && !c.modes.chosen);
    if (modal) {
      r.vues?.push(`modes ${cardNom(g, modal)}`);
      g = act(g, modal.controllerId, { type: "chooseModes", cardId: modal.instanceId, modes: r.modes?.shift() ?? [0] } as GameAction);
      continue;
    }
    const regard = pile.find((c) => c.scry && !c.scry.done);
    if (regard) {
      g = act(g, regard.controllerId, { type: "scry", cardId: regard.instanceId, top: g.players[regard.controllerId]!.zones.library.slice(0, regard.scry!.count), bottom: [] });
      continue;
    }
    if (g.pendingCast || !g.priority || g.stack.length === 0) return g;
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
const surJoueur = (id: string): Target[] => [{ kind: "player", id }];
/** Un éphémère sans effet gênant, de valeur de mana 1 si rien d'autre n'est dit. */
const ephemere = (nom: string, oracleText = "You gain 1 life.", plus: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Instant", oracleText, manaCost: "{R}", manaValue: 1, colors: ["R"], power: undefined, toughness: undefined, ...plus });
/** Met la carte en main et la lance (réserve pleine), sans résoudre ; p2 reçoit d'abord la priorité. */
function annonce(g: GameState, carte: CardData, joueur = "p1", targets: Target[] = [], plus: object = {}): [GameState, string] {
  let id: string;
  [g, id] = pose(g, carte, joueur, "hand");
  for (let i = 0; i < 4 && g.priority && g.priority.playerId !== joueur; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
  return [act(g, joueur, { type: "castSpell", cardId: id, targets, ...plus } as GameAction), id];
}
function lance(g: GameState, carte: CardData, joueur = "p1", targets: Target[] = [], r: Reponses = {}, plus: object = {}): [GameState, string] {
  const [h, id] = annonce(g, carte, joueur, targets, plus);
  return [resous(h, r), id];
}
/** Met une carte au dessus de la bibliothèque. */
function dessus(g: GameState, carte: CardData, joueur = "p1"): [GameState, string] {
  let id: string;
  [g, id] = pose(g, carte, joueur, "hand");
  return [act(g, joueur, { type: "moveCard", cardId: id, to: "library", position: "top", force: true } as GameAction), id];
}
const zone = (g: GameState, id: string) => g.cards[id]!.zone;
const vie = (g: GameState, j: string) => g.players[j]!.life;
const main = (g: GameState, j: string) => g.players[j]!.zones.hand.length;
const marqueurs = (g: GameState, id: string, kind: string) => g.cards[id]!.counters[kind] ?? 0;
const stats = (g: GameState, id: string) => { const s = creatureStats(g, g.cards[id]!); return `${s.power}/${s.toughness}`; };
const jetons = (g: GameState, j: string, nom: RegExp) => g.players[j]!.zones.battlefield.filter((id) => g.cards[id]!.isToken && nom.test(g.cardData[g.cards[id]!.cardId]!.name));
/** La créature arrive sur le champ de bataille sans être lancée, et ses capacités se résolvent. */
function arrive(g: GameState, carte: CardData, joueur = "p1", r: Reponses = {}): [GameState, string] {
  let id: string;
  [g, id] = pose(g, carte, joueur, "hand");
  g = act(g, joueur, { type: "moveCard", cardId: id, to: "battlefield", force: true } as GameAction);
  return [resous(g, r), id];
}
const auCimetiere = (g: GameState, carte: CardData, joueur = "p1"): [GameState, string] => {
  let id: string;
  [g, id] = pose(g, carte, joueur, "hand");
  return [act(g, joueur, { type: "moveCard", cardId: id, to: "graveyard", force: true } as GameAction), id];
};

describe("comment le permanent est arrivé (603.4)", () => {
  it("Codespell Cleric : le deuxième sort lancé ce tour, pas le premier", () => {
    let g = partie(), id;
    [g, id] = lance(g, vraie("Codespell Cleric"));
    expect(marqueurs(g, id, "+1/+1")).toBe(0);
    let g2 = partie();
    [g2] = lance(g2, ephemere("Rien"));
    let ours; [g2, ours] = pose(g2, creature("Ourson"));
    [g2] = lance(g2, vraie("Codespell Cleric"), "p1", [], { cible: surCarte(ours) });
    expect(marqueurs(g2, ours, "+1/+1")).toBe(1);
  });
  it("Deathbringer Regent : lancée de la main, avec cinq autres créatures", () => {
    for (const n of [4, 5]) {
      let g = partie();
      const autres: string[] = [];
      for (let i = 0; i < n; i++) { let x; [g, x] = pose(g, creature(`Ourson ${i}`), i % 2 ? "p2" : "p1"); autres.push(x); }
      let id; [g, id] = lance(g, vraie("Deathbringer Regent"));
      expect(zone(g, id)).toBe("battlefield");
      expect(autres.filter((x) => zone(g, x) === "battlefield")).toHaveLength(n === 5 ? 0 : 4);
    }
  });
  it("Breathless Knight : une créature revenue d'un cimetière, pas une créature lancée de la main", () => {
    let g = partie(), noble, mort;
    [g, noble] = pose(g, vraie("Breathless Knight"));
    [g] = lance(g, creature("Ourson"));
    expect(marqueurs(g, noble, "+1/+1")).toBe(0);
    [g, mort] = auCimetiere(g, creature("Revenant"));
    g = resous(act(g, "p1", { type: "moveCard", cardId: mort, to: "battlefield", force: true } as GameAction));
    expect(marqueurs(g, noble, "+1/+1")).toBe(1);
  });
  it("Tunnel Ignus : le deuxième terrain du tour blesse son contrôleur", () => {
    let g = partie();
    [g] = pose(g, vraie("Tunnel Ignus"), "p2");
    [g] = arrive(g, foret());
    expect(vie(g, "p1")).toBe(40);
    [g] = arrive(g, foret());
    expect(vie(g, "p1")).toBe(37);
  });
  it("Sigil Captain : seulement une créature 1/1", () => {
    let g = partie(), petit, grand;
    [g] = pose(g, vraie("Sigil Captain"));
    [g, petit] = lance(g, creature("Petit", [], { power: "1", toughness: "1" }));
    [g, grand] = lance(g, creature("Grand"));
    expect(marqueurs(g, petit, "+1/+1")).toBe(2);
    expect(marqueurs(g, grand, "+1/+1")).toBe(0);
  });
  it("Pelt Collector : une force plus grande, à l'arrivée comme à la mort", () => {
    let g = partie(), pelt, ours;
    [g, pelt] = pose(g, vraie("Pelt Collector"));
    [g, ours] = lance(g, creature("Géant", [], { power: "4", toughness: "4" }));
    expect(marqueurs(g, pelt, "+1/+1")).toBe(1);
    g = resous(act(g, "p1", { type: "moveCard", cardId: ours, to: "graveyard", force: true } as GameAction));
    expect(marqueurs(g, pelt, "+1/+1")).toBe(2);
    [g] = lance(g, creature("Petit", [], { power: "1", toughness: "1" }));
    expect(marqueurs(g, pelt, "+1/+1")).toBe(2);
  });
  it("Charismatic Conqueror : l'adversaire engage son permanent, ou laisse un Vampire", () => {
    for (const accepte of [true, false]) {
      let g = partie(), ours;
      [g] = pose(g, vraie("Charismatic Conqueror"), "p2");
      const vues: string[] = [];
      [g, ours] = lance(g, creature("Ourson"), "p1", [], { vues, choix: (_q, o) => (o.some((x) => x.id === "yes") ? (accepte ? "yes" : "no") : undefined) });
      expect(vues.some((v) => v.startsWith("p1 "))).toBe(true);
      expect(g.cards[ours]!.tapped).toBe(accepte);
      expect(jetons(g, "p2", /Vampire/)).toHaveLength(accepte ? 0 : 1);
    }
  });
});

describe("marqueurs et état à l'arrivée (614.1c)", () => {
  it("Murktide Regent : un marqueur par éphémère ou rituel exilé par la fouille", () => {
    let g = partie(), id;
    const morts: string[] = [];
    for (const c of [ephemere("Un"), ephemere("Deux"), creature("Mort")]) { let x; [g, x] = auCimetiere(g, c); morts.push(x); }
    [g, id] = lance(g, vraie("Murktide Regent"), "p1", [], {}, { delve: morts });
    expect(morts.map((x) => zone(g, x))).toEqual(["exile", "exile", "exile"]);
    expect(marqueurs(g, id, "+1/+1")).toBe(2);
    let h = partie(), autre;
    [h, autre] = arrive(h, vraie("Murktide Regent"));
    expect(marqueurs(h, autre, "+1/+1")).toBe(0);
  });
  it("Thunderous Velocipede : un marqueur jusqu'à 4 de valeur de mana, trois au-delà, une seule fois", () => {
    let g = partie(), a, b;
    [g] = pose(g, vraie("Thunderous Velocipede"));
    [g, a] = lance(g, creature("Petit", [], { manaCost: "{1}{G}", manaValue: 2 }));
    [g, b] = lance(g, creature("Gros", [], { manaCost: "{4}{G}", manaValue: 5 }));
    expect(marqueurs(g, a, "+1/+1")).toBe(1);
    expect(marqueurs(g, b, "+1/+1")).toBe(3);
  });
  it("Venser : deux marqueurs, sauf si la créature a été lancée de ta main", () => {
    let g = partie(), a, b;
    [g] = pose(g, vraie("Venser, Visionary Traveler"));
    [g, a] = lance(g, creature("Lancé"));
    [g, b] = arrive(g, creature("Posé"));
    expect(marqueurs(g, a, "+1/+1")).toBe(0);
    expect(marqueurs(g, b, "+1/+1")).toBe(2);
  });
  it("Polukranos : six marqueurs s'il ne s'est pas échappé", () => {
    let g = partie(), id;
    [g, id] = lance(g, vraie("Polukranos, Unchained"));
    expect(marqueurs(g, id, "+1/+1")).toBe(6);
  });
  it("Hundred-Battle Veteran : lancé du cimetière, il arrive avec un marqueur finalité", () => {
    let g = partie(), id;
    [g, id] = auCimetiere(g, vraie("Hundred-Battle Veteran"));
    g = resous(act(g, "p1", { type: "castSpell", cardId: id } as GameAction));
    expect(zone(g, id)).toBe("battlefield");
    expect(marqueurs(g, id, "finality")).toBe(1);
    let h = partie(), autre;
    [h, autre] = lance(h, vraie("Hundred-Battle Veteran"));
    expect(marqueurs(h, autre, "finality")).toBe(0);
  });
  it("The Wandering Minstrel : un terrain qui arriverait engagé arrive dégagé", () => {
    let g = partie(), t;
    [g, t] = arrive(g, terrain("Lent", "Land", "Lent enters tapped.\n{T}: Add {G}."));
    expect(g.cards[t]!.tapped).toBe(true);
    [g] = pose(g, vraie("The Wandering Minstrel"));
    [g, t] = arrive(g, terrain("Lent 2", "Land", "Lent 2 enters tapped.\n{T}: Add {G}."));
    expect(g.cards[t]!.tapped).toBe(false);
  });
  it("Brimstone Vandal : le jour se lève avant l'arrivée (730.2)", () => {
    let g = partie();
    expect(g.dayNight).toBeUndefined();
    [g] = arrive(g, vraie("Brimstone Vandal"));
    expect(g.dayNight).toBe("day");
  });
  it("Primal Clay : le joueur choisit la forme", () => {
    let g = partie(), id;
    [g, id] = arrive(g, vraie("Primal Clay"), "p1", { choix: (_q, o) => o.find((x) => /1\/6/.test(x.label))?.id });
    expect(stats(g, id)).toBe("1/6");
  });
  it("Devouring Hellion : deux marqueurs par permanent sacrifié", () => {
    let g = partie(), ours, id;
    [g, ours] = pose(g, creature("Ourson"));
    [g, id] = arrive(g, vraie("Devouring Hellion"), "p1", { choix: (_q, o) => o.find((x) => x.id === ours)?.id });
    expect(zone(g, ours)).toBe("graveyard");
    expect(marqueurs(g, id, "+1/+1")).toBe(2);
  });
  it("Umori : les sorts du type choisi coûtent {1} de moins", () => {
    let g = partie(), id;
    [g, id] = pose(g, vraie("Umori, the Collector"), "p1", "hand");
    g = resous(act(g, "p1", { type: "castSpell", cardId: id, chosenType: "Artifact" } as GameAction));
    expect(g.cards[id]!.chosenType).toBe("Artifact");
    for (const p of Object.values(g.players)) p.manaPool = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 1 };
    let relique; [g, relique] = pose(g, fakeCard("Relique", { typeLine: "Artifact", oracleText: "", manaCost: "{2}", manaValue: 2, colors: [], power: undefined, toughness: undefined }), "p1", "hand");
    expect(essaie(g, "p1", { type: "castSpell", cardId: relique } as GameAction).ok).toBe(true);
    let ours; [g, ours] = pose(g, creature("Ourson", [], { manaCost: "{2}", manaValue: 2 }), "p1", "hand");
    expect(essaie(g, "p1", { type: "castSpell", cardId: ours } as GameAction).ok).toBe(false);
  });
});

describe("effets d'arrivée", () => {
  it("Vexing Devil : un adversaire peut subir les blessures, et le démon est sacrifié", () => {
    for (const accepte of [true, false]) {
      let g = partie(3), id;
      const vues: string[] = [];
      [g, id] = arrive(g, vraie("Vexing Devil"), "p1", { vues, choix: () => (accepte ? "yes" : "no") });
      expect(zone(g, id)).toBe(accepte ? "graveyard" : "battlefield");
      expect([vie(g, "p2"), vie(g, "p3")]).toEqual(accepte ? [36, 40] : [40, 40]);
      expect(vues.some((v) => v.startsWith("p1 "))).toBe(false);
    }
  });
  it("Vendilion Clique : la carte choisie va sous la bibliothèque, son propriétaire pioche", () => {
    let g = partie(), carte;
    [g, carte] = pose(g, ephemere("Secret"), "p2", "hand");
    const avant = main(g, "p2");
    [g] = arrive(g, vraie("Vendilion Clique"), "p1", { cible: surJoueur("p2"), choix: (_q, o) => o.find((x) => x.id === carte)?.id, cartes: (o) => (o.includes(carte) ? [carte] : []) });
    expect(cardNom(g, g.cards[g.players.p2!.zones.library.at(-1)!]!)).toBe("Secret");
    expect(main(g, "p2")).toBe(avant);
  });
  it("Consulate Crackdown : les artefacts reviennent quand il part (610.3)", () => {
    let g = partie(), relique, mienne, id;
    const artefact = (nom: string) => fakeCard(nom, { typeLine: "Artifact", oracleText: "", power: undefined, toughness: undefined });
    [g, relique] = pose(g, artefact("Relique"), "p2");
    [g, mienne] = pose(g, artefact("Mienne"));
    [g, id] = arrive(g, vraie("Consulate Crackdown"));
    expect([zone(g, relique), zone(g, mienne)]).toEqual(["exile", "battlefield"]);
    g = resous(act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true } as GameAction));
    expect(zone(g, relique)).toBe("battlefield");
  });
  it("Tribute to the World Tree : pioche ou marqueurs selon la force, une seule des deux", () => {
    let g = partie(), petit, grand;
    [g] = pose(g, vraie("Tribute to the World Tree"));
    let avant = main(g, "p1");
    [g, petit] = arrive(g, creature("Petit"));
    expect([marqueurs(g, petit, "+1/+1"), main(g, "p1") - avant]).toEqual([2, -1]);
    avant = main(g, "p1");
    [g, grand] = arrive(g, creature("Grand", [], { power: "3", toughness: "3" }));
    expect([marqueurs(g, grand, "+1/+1"), main(g, "p1") - avant]).toEqual([0, 0]);
  });
  it("Scythecat Cub : à la deuxième résolution du tour, les marqueurs doublent", () => {
    let g = partie(), cub;
    [g, cub] = pose(g, vraie("Scythecat Cub"));
    const attendu = [1, 2, 3];
    for (const n of attendu) { [g] = arrive(g, foret(), "p1", { cible: surCarte(cub) }); expect(marqueurs(g, cub, "+1/+1")).toBe(n); }
  });
  it("Tragic Banshee : -13/-13 si une créature est morte ce tour, -1/-1 sinon", () => {
    for (const mort of [false, true]) {
      let g = partie(), gros, x;
      [g, gros] = pose(g, creature("Gros", [], { power: "5", toughness: "5" }), "p2");
      if (mort) { [g, x] = pose(g, creature("Mort")); g = act(g, "p1", { type: "moveCard", cardId: x, to: "graveyard", force: true } as GameAction); }
      [g] = arrive(g, vraie("Tragic Banshee"), "p1", { cible: surCarte(gros) });
      expect(zone(g, gros)).toBe(mort ? "graveyard" : "battlefield");
      if (!mort) expect(stats(g, gros)).toBe("4/4");
    }
  });
  it("Terrapact Intimidator : l'adversaire ciblé choisit", () => {
    for (const accepte of [true, false]) {
      let g = partie(), id;
      [g, id] = arrive(g, vraie("Terrapact Intimidator"), "p1", { cible: surJoueur("p2"), choix: (_q, o, j) => (j === "p2" ? o.find((x) => x.id === (accepte ? "yes" : "no"))?.id : undefined) });
      expect(jetons(g, "p1", /Lander/)).toHaveLength(accepte ? 2 : 0);
      expect(marqueurs(g, id, "+1/+1")).toBe(accepte ? 0 : 2);
    }
  });
  it("Riftsweeper : la carte exilée retourne dans la bibliothèque de son propriétaire", () => {
    let g = partie(), exilee;
    [g, exilee] = pose(g, creature("Exilé"), "p2", "hand");
    g = act(g, "p2", { type: "moveCard", cardId: exilee, to: "exile", force: true } as GameAction);
    [g] = arrive(g, vraie("Riftsweeper"), "p1", { cible: surCarte(exilee) });
    expect(g.players.p2!.zones.exile).toHaveLength(0);
    expect(g.players.p2!.zones.library.some((x) => cardNom(g, g.cards[x]!) === "Exilé")).toBe(true);
  });
  it("Gilt-Leaf Winnower : force et endurance différentes seulement", () => {
    const g = partie();
    let h = g, carre, rect;
    [h, carre] = pose(h, creature("Carré"));
    [h, rect] = pose(h, creature("Rectangle", [], { power: "1", toughness: "3" }), "p2");
    let id; [h, id] = pose(h, vraie("Gilt-Leaf Winnower"), "p1", "hand");
    h = act(h, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true } as GameAction);
    const pile = h.stack.map((x) => h.cards[x]!).find((c) => c.ability)!;
    expect(essaie(h, "p1", { type: "chooseTargets", cardId: pile.instanceId, targets: surCarte(carre) } as GameAction).ok).toBe(false);
    h = resous(h, { cible: surCarte(rect) });
    expect(zone(h, rect)).toBe("graveyard");
  });
  it("Pain for All : n'importe quelle autre cible, jamais la créature enchantée", () => {
    let g = partie(), hote;
    [g, hote] = pose(g, creature("Hôte", [], { power: "3", toughness: "3" }));
    [g] = lance(g, vraie("Pain for All"), "p1", surCarte(hote), { cible: surJoueur("p2") });
    expect(vie(g, "p2")).toBe(37);
  });
  it("Cacophony Unleashed : créature légendaire 6/6, toujours un enchantement", () => {
    let g = partie(), id;
    [g, id] = arrive(g, vraie("Cacophony Unleashed"));
    expect(stats(g, id)).toBe("6/6");
    expect(matchesPermanent(g, g.cards[id]!, { types: ["enchantment"], notTypes: [], legendary: true } as never, "p1")).toBe(true);
    g = endTurn(g, "p1");
    expect(matchesPermanent(g, g.cards[id]!, { types: ["creature"], notTypes: [] }, "p1")).toBe(false);
  });
  it("Desolation Giant : kické, toutes les autres créatures", () => {
    for (const kicked of [false, true]) {
      let g = partie(), mien, sien;
      [g, mien] = pose(g, creature("Mien"));
      [g, sien] = pose(g, creature("Sien"), "p2");
      [g] = lance(g, vraie("Desolation Giant"), "p1", [], {}, kicked ? { kicked: true } : {});
      expect([zone(g, mien), zone(g, sien)]).toEqual(["graveyard", kicked ? "graveyard" : "battlefield"]);
    }
  });
  it("Rest for the Weary : 8 points de vie au lieu de 4 après un terrain", () => {
    let g = partie();
    [g] = lance(g, vraie("Rest for the Weary"), "p1", surJoueur("p1"));
    expect(vie(g, "p1")).toBe(44);
    [g] = arrive(g, foret());
    [g] = lance(g, vraie("Rest for the Weary"), "p1", surJoueur("p1"));
    expect(vie(g, "p1")).toBe(52);
  });
  it("Portal Mage : pendant la déclaration des attaquants, la créature attaque un autre joueur (508.7)", () => {
    for (const etape of ["declareAttackers", "main1"]) {
      let g = partie(3), ours;
      [g, ours] = pose(g, creature("Ourson"));
      if (etape === "declareAttackers") {
        g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
        g = resous(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ours, defender: "p2" }] } as GameAction));
      }
      const avant = g.turn.step;
      [g] = arrive(g, vraie("Portal Mage"), "p2", { cible: surCarte(ours), choix: (_q, o) => o.find((x) => x.id === "p3")?.id });
      expect(avant).toBe(etape);
      expect(g.combat?.attackers[ours]).toBe(etape === "declareAttackers" ? "p3" : undefined);
    }
  });
});

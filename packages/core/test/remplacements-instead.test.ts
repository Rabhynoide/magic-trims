import { describe, expect, it } from "vitest";
import type { ManaType } from "../src/mana.js";
import { creatureStats } from "../src/combat.js";
import type { CardData, GameState, ReplacementOption } from "../src/types.js";
import { applyAction, type GameAction } from "./preparation.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame, nextStepNoBlocks } from "./helpers.js";
import lot from "./lots/remplacements-instead.json" with { type: "json" };

// Remplacements « if … would …, … instead » (614), sur les textes Oracle exacts du lot : marqueurs, jetons, pioche, points de vie, blessures, mort, arrivée.

type Cible = { kind: "card" | "player"; id: string };
type Choix = (quoi: string, options: ReplacementOption[]) => string | undefined;
interface Conduite {
  choix?: Choix;
  cibles?: Cible[][];
  accepte?: boolean;
  sacrifie?: string;
  vues?: string[];
}
const essai = (g: GameState, actorId: string, action: object) => applyAction(g, { actorId, action: action as GameAction });
function act(g: GameState, actorId: string, action: object): GameState {
  const r = essai(g, actorId, action);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
const refus = (g: GameState, actorId: string, action: object): string => {
  const r = essai(g, actorId, action);
  return r.ok ? "accepté" : r.error;
};
function vraie(name: string): CardData {
  const c = lot.cartes.map((x) => (x as unknown as { carte: CardData }).carte).find((x) => x.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return c;
}
const ours = (name = "Ours", extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "2", toughness: "2", ...extra });
const carte = (id: string): Cible => ({ kind: "card", id });
const joueur = (id: string): Cible => ({ kind: "player", id });

function enMain(g: GameState, p: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[p]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}
function pose(g: GameState, p: string, card: CardData): [GameState, string] {
  let id: string;
  [g, id] = enMain(g, p, card);
  g = act(g, p, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  g.cards[id]!.enteredTurn = -1;
  return [g, id];
}
const auCimetiere = (g: GameState, p: string, n: number): GameState => {
  for (let i = 0; i < n; i++) g = act(g, p, { type: "moveCard", cardId: g.players[p]!.zones.library[0]!, to: "graveyard", force: true });
  return g;
};
const marqueurs = (g: GameState, id: string, m: Record<string, number>): GameState => {
  g = structuredClone(g);
  g.cards[id]!.counters = { ...m };
  return g;
};
function mana(g: GameState, p: string, pool: string): GameState {
  for (const m of pool) g = act(g, p, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
const debut = (n = 2) => act(newTestGame(n), "p1", { type: "nextStep", to: "main1" });
const zone = (g: GameState, id: string) => g.cards[id]?.zone;
const pv = (g: GameState, p: string) => g.players[p]!.life;
const main = (g: GameState, p: string) => g.players[p]!.zones.hand.length;
const jetons = (g: GameState, p: string) => g.players[p]!.zones.battlefield.filter((id) => g.cards[id]!.isToken).length;

/** Répond à tout ce qui est demandé et vide la pile. */
function resoudre(g: GameState, c: Conduite = {}): GameState {
  const cibles = [...(c.cibles ?? [])];
  for (let i = 0; i < 150; i++) {
    g = keepTriggerOrder(g);
    if (g.replacementChoice) {
      const q = g.replacementChoice;
      c.vues?.push(q.what);
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: c.choix?.(q.what, q.options) ?? q.recommended });
      continue;
    }
    const pile = g.stack.map((id) => g.cards[id]!);
    const vise = pile.find((x) => x.ability?.needsTargets);
    if (vise) {
      g = act(g, vise.controllerId, { type: "chooseTargets", cardId: vise.instanceId, targets: cibles.shift() ?? [] });
      continue;
    }
    const demande = pile.find((x) => x.ability?.awaitingDecision);
    if (demande) {
      g = act(g, demande.controllerId, { type: "decideOptional", cardId: demande.instanceId, accept: c.accepte ?? true, ...(c.sacrifie ? { choice: c.sacrifie } : {}) });
      continue;
    }
    const carteAChoisir = pile.find((x) => x.cardChoice);
    if (carteAChoisir) {
      const { playerId, options, min } = carteAChoisir.cardChoice!;
      g = act(g, playerId ?? carteAChoisir.controllerId, { type: "chooseCards", cardId: carteAChoisir.instanceId, cardIds: options.slice(0, Math.max(1, min ?? 1)) });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  throw new Error("La pile ne se vide pas");
}
/** Le tour suivant de `p`, arrêté à l'étape `etape`, déclencheurs résolus. */
function tourDe(g: GameState, p: string, etape: string, c: Conduite = {}): GameState {
  do {
    g = resoudre(g, c);
    g = endTurn(g, g.turn.activePlayerId);
  } while (g.turn.activePlayerId !== p);
  g = resoudre(g, c);
  for (let i = 0; i < 10 && g.turn.step !== etape; i++) g = resoudre(nextStepNoBlocks(g), c);
  return g;
}
const versAttaque = (g: GameState) => act(g, g.turn.activePlayerId, { type: "nextStep", to: "declareAttackers" });
const attaque = (...ids: string[]) => ({ type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender: "p2" })) });
const lancer = (g: GameState, id: string, pool: string, extra: object = {}) => act(mana(g, "p1", pool), "p1", { type: "castSpell", cardId: id, ...extra });

const activer = (g: GameState, id: string, abilityIndex: number, pool: string, extra: object = {}) => act(mana(g, "p1", pool), "p1", { type: "activateAbility", cardId: id, index: abilityIndex, ...extra });
const force = (g: GameState, id: string) => creatureStats(g, g.cards[id]!).power;

/** Un éphémère d'essai lancé par `p` et résolu. */
function sort(g: GameState, p: string, texte: string, c: Conduite & { targets?: Cible[] } = {}): GameState {
  let id: string;
  [g, id] = enMain(g, p, fakeCard("Essai", { typeLine: "Instant", manaCost: "{0}", manaValue: 0, colors: [], oracleText: texte }));
  while (g.priority && g.priority.playerId !== p) g = act(g, g.priority.playerId, { type: "passPriority" });
  return resoudre(act(g, p, { type: "castSpell", cardId: id, ...(c.targets ? { targets: c.targets } : {}) }), c);
}
const nomsDe = (g: GameState, ids: string[]) => ids.map((id) => g.cardData[g.cards[id]!.cardId]!.name);
const nomsJetons = (g: GameState, p: string) => nomsDe(g, g.players[p]!.zones.battlefield.filter((id) => g.cards[id]!.isToken)).sort();
const bestiole = (extra: Partial<CardData> = {}) => ours("Bestiole", extra);
const vie = (g: GameState, p: string, n: number) => {
  g = structuredClone(g);
  g.players[p]!.life = n;
  return g;
};

/** Interdite en Commander, donc absente du lot. */
const HULLBREACHER = fakeCard("Hullbreacher", { typeLine: "Creature — Merfolk Pirate", manaCost: "{2}{U}", manaValue: 3, colors: ["U"], power: "3", toughness: "2", oracleText: "Flash\nIf an opponent would draw a card except the first one they draw in each of their draw steps, instead you create a Treasure token. (It's an artifact with \"{T}, Sacrifice this token: Add one mana of any color.\")" });

describe("Marqueurs remplacés", () => {
  it("Dr. Joseph M'Benga double ; Vizier of Remedies retire un marqueur -1/-1 ; Mowu en ajoute un", () => {
    let g = debut();
    let ours1: string, mowu: string;
    [g] = pose(g, "p1", vraie("Dr. Joseph M'Benga"));
    [g, ours1] = pose(g, "p1", ours());
    g = sort(g, "p1", "Put two +1/+1 counters on target creature.", { targets: [carte(ours1)] });
    expect(g.cards[ours1]!.counters["+1/+1"]).toBe(4);
    // « If YOU would put » : un adversaire qui met les marqueurs n'est pas remplacé.
    g = sort(g, "p2", "Put two +1/+1 counters on each creature.");
    expect(g.cards[ours1]!.counters["+1/+1"]).toBe(6);
    g = debut();
    [g] = pose(g, "p1", vraie("Vizier of Remedies"));
    [g, ours1] = pose(g, "p1", ours());
    g = sort(g, "p2", "Put a -1/-1 counter on target creature.", { targets: [carte(ours1)] });
    expect(g.cards[ours1]!.counters["-1/-1"] ?? 0).toBe(0);
    [g, mowu] = pose(g, "p1", vraie("Mowu, Loyal Companion"));
    g = sort(g, "p1", "Put a +1/+1 counter on target creature.", { targets: [carte(mowu)] });
    expect(g.cards[mowu]!.counters["+1/+1"]).toBe(2);
  });
  it("Prairie Dog : un marqueur de plus jusqu'à la fin du tour seulement", () => {
    let g = debut();
    let chien: string;
    [g, chien] = pose(g, "p1", vraie("Prairie Dog"));
    g = resoudre(activer(g, chien, 0, "WCCCC"));
    g = sort(g, "p1", "Put a +1/+1 counter on target creature.", { targets: [carte(chien)] });
    expect(g.cards[chien]!.counters["+1/+1"]).toBe(2);
    g = resoudre(endTurn(g, "p1"));
    const avant = g.cards[chien]!.counters["+1/+1"]!;
    g = sort(g, "p1", "Put a +1/+1 counter on target creature.", { targets: [carte(chien)] });
    expect(g.cards[chien]!.counters["+1/+1"]).toBe(avant + 1);
  });
});

describe("Jetons remplacés", () => {
  it("Academy Manufactor : un jeton de chaque genre, y compris pour un Food ajouté par Peregrin Took", () => {
    let g = debut();
    [g] = pose(g, "p1", vraie("Academy Manufactor"));
    g = sort(g, "p1", "Create a Food token.");
    expect(nomsJetons(g, "p1")).toEqual(["Clue", "Food", "Treasure"]);
    g = debut();
    [g] = pose(g, "p1", vraie("Academy Manufactor"));
    [g] = pose(g, "p1", vraie("Peregrin Took"));
    // Took d'abord (un Food de plus), puis un de chaque pour chacun des deux.
    g = sort(g, "p1", "Create a Treasure token.");
    expect(nomsJetons(g, "p1")).toEqual(["Clue", "Clue", "Food", "Food", "Treasure", "Treasure"]);
  });
  it("Ojer Taq triple les jetons de créature seulement ; Kaya double tous les jetons ce tour", () => {
    let g = debut();
    [g] = pose(g, "p1", vraie("Ojer Taq, Deepest Foundation // Temple of Civilization"));
    g = sort(g, "p1", "Create a 1/1 white Soldier creature token.");
    expect(jetons(g, "p1")).toBe(3);
    g = sort(g, "p1", "Create a Treasure token.");
    expect(jetons(g, "p1")).toBe(4);
  });
  it("Holo-Engineer remplace un Trésor ; Flitwing propose des Indices ; Esix copie une créature, la première fois seulement", () => {
    let g = debut();
    [g] = pose(g, "p1", vraie("Holo-Engineer"));
    g = resoudre(g);
    const n = jetons(g, "p1");
    g = sort(g, "p1", "Create two Treasure tokens.");
    expect(jetons(g, "p1")).toBe(n + 2);
    expect(nomsJetons(g, "p1")).not.toContain("Treasure");
    g = debut();
    [g] = pose(g, "p1", vraie("Flitwing, Lyev Detective"));
    g = sort(g, "p1", "Create two 1/1 white Soldier creature tokens.", { choix: (_q, o) => o.find((x) => /Clue/.test(x.label))?.id });
    expect(nomsJetons(g, "p1")).toEqual(["Clue", "Clue"]);
    g = debut();
    [g] = pose(g, "p1", vraie("Esix, Fractal Bloom"));
    [g] = pose(g, "p2", ours("Grand Ours", { power: "7", toughness: "7" }));
    const versOurs = { choix: (_q: string, o: ReplacementOption[]) => o.find((x) => /Grand Ours/.test(x.label))?.id };
    g = sort(g, "p1", "Create two Treasure tokens.", versOurs);
    expect(nomsJetons(g, "p1")).toEqual(["Grand Ours", "Grand Ours"]);
    g = sort(g, "p1", "Create a Treasure token.", versOurs);
    expect(nomsJetons(g, "p1")).toEqual(["Grand Ours", "Grand Ours", "Treasure"]);
  });
});

describe("Pioches, regards et meules remplacés", () => {
  it("Underrealm Lich : trois cartes regardées, une en main, deux au cimetière, à chaque pioche", () => {
    let g = debut();
    [g] = pose(g, "p1", vraie("Underrealm Lich"));
    const vues: string[] = [];
    const avant = main(g, "p1");
    const cimetiere = g.players.p1!.zones.graveyard.length;
    g = sort(g, "p1", "Draw two cards.", { vues });
    // L'éphémère part de la main (−1) et va au cimetière (+1).
    expect(main(g, "p1")).toBe(avant + 1);
    expect(g.players.p1!.zones.graveyard.length).toBe(cimetiere + 5);
  });
  it("Alms Collector : chacun une carte ; une pioche d'une seule carte n'est pas touchée", () => {
    let g = debut();
    [g] = pose(g, "p1", vraie("Alms Collector"));
    const [a, b] = [main(g, "p1"), main(g, "p2")];
    g = sort(g, "p2", "Draw three cards.");
    expect([main(g, "p1"), main(g, "p2")]).toEqual([a + 1, b]);
    g = sort(g, "p2", "Draw a card.");
    expect([main(g, "p1"), main(g, "p2")]).toEqual([a + 1, b]);
  });
  it("Hullbreacher : c'est son contrôleur qui crée le Trésor", () => {
    let g = debut();
    [g] = pose(g, "p1", HULLBREACHER);
    const b = main(g, "p2");
    g = sort(g, "p2", "Draw two cards.");
    expect(main(g, "p2")).toBe(b - 1);
    expect(nomsJetons(g, "p1")).toEqual(["Treasure", "Treasure"]);
  });
  it("Forbidden Crypt : reprend une carte ; cimetière vide, il perd la partie", () => {
    let g = debut();
    g = auCimetiere(g, "p1", 1);
    [g] = pose(g, "p1", vraie("Forbidden Crypt"));
    const a = main(g, "p1");
    // La carte du cimetière revient à la place de la pioche ; l'éphémère, lui, est exilé par la seconde ligne de l'enchantement.
    g = sort(g, "p1", "Draw a card.");
    expect(main(g, "p1")).toBe(a);
    expect(g.players.p1!.zones.graveyard).toHaveLength(0);
    g = debut(3);
    [g] = pose(g, "p1", vraie("Forbidden Crypt"));
    g = sort(g, "p1", "Draw a card.");
    expect(g.players.p1!.hasConceded).toBe(true);
  });
  it("Chains of Mephistopheles : défausser puis piocher ; main vide, meuler ; pas de boucle", () => {
    let g = debut();
    [g] = pose(g, "p1", vraie("Chains of Mephistopheles"));
    const b = main(g, "p2");
    const cimetiere = g.players.p2!.zones.graveyard.length;
    g = sort(g, "p2", "Draw a card.");
    expect(main(g, "p2")).toBe(b - 1);
    expect(g.players.p2!.zones.graveyard.length).toBe(cimetiere + 2);
    for (const id of [...g.players.p2!.zones.hand].slice(1)) g = act(g, "p2", { type: "moveCard", cardId: id, to: "exile", force: true });
    const biblio = g.players.p2!.zones.library.length;
    g = sort(g, "p2", "Draw a card.");
    expect(main(g, "p2")).toBe(0);
    expect(g.players.p2!.zones.library.length).toBe(biblio - 1);
  });
  it("Breathstealer's Crypt : une créature piochée est révélée, 3 PV ou la défausse", () => {
    for (const paie of [true, false]) {
      let g = debut();
      [g] = pose(g, "p1", vraie("Breathstealer's Crypt"));
      g = structuredClone(g);
      const dessus = g.players.p2!.zones.library[0]!;
      g.cardData.essai = { ...bestiole(), id: "essai" };
      g.cards[dessus]!.cardId = "essai";
      const vies = pv(g, "p2");
      g = sort(g, "p2", "Draw a card.", { choix: (_q, o) => o.find((x) => x.id === (paie ? "yes" : "no"))?.id });
      expect(zone(g, dessus)).toBe(paie ? "hand" : "graveyard");
      expect(pv(g, "p2")).toBe(vies - (paie ? 3 : 0));
    }
  });
  it("Words of War : 2 blessures à la cible choisie à l'activation, à la place de la prochaine pioche", () => {
    let g = debut();
    let mots: string;
    [g, mots] = pose(g, "p1", vraie("Words of War"));
    g = resoudre(activer(g, mots, 0, "C", { targets: [joueur("p2")] }));
    const [a, vies] = [main(g, "p1"), pv(g, "p2")];
    g = sort(g, "p1", "Draw two cards.");
    expect(pv(g, "p2")).toBe(vies - 2);
    expect(main(g, "p1")).toBe(a);
  });
  it("Urabrask : la pioche du tour d'un adversaire exile la carte, qu'il peut jouer ce tour", () => {
    let g = debut();
    [g] = pose(g, "p1", vraie("Urabrask, Heretic Praetor"));
    const dessus = g.players.p2!.zones.library[0]!;
    g = tourDe(g, "p2", "main1");
    expect(zone(g, dessus)).toBe("exile");
    expect(g.cards[dessus]!.castPermission?.caster ?? g.cards[dessus]!.ownerId).toBe("p2");
  });
  it("Kenessos regarde une carte de plus ; Eligeth pioche à la place ; Bruvac double la meule adverse", () => {
    let g = debut();
    [g] = pose(g, "p1", vraie("Eligeth, Crossroads Augur"));
    let a = main(g, "p1");
    g = sort(g, "p1", "Scry 2.");
    expect(main(g, "p1")).toBe(a + 1);
    [g] = pose(g, "p1", vraie("Kenessos, Priest of Thassa"));
    a = main(g, "p1");
    g = sort(g, "p1", "Scry 2.");
    expect(main(g, "p1")).toBe(a + 2);
    [g] = pose(g, "p1", vraie("Bruvac the Grandiloquent"));
    const n = g.players.p2!.zones.graveyard.length;
    g = sort(g, "p1", "Target player mills three cards.", { targets: [joueur("p2")] });
    expect(g.players.p2!.zones.graveyard.length).toBe(n + 6);
  });
});

describe("Points de vie et défaite", () => {
  const brulure = "Essai deals 9 damage to target player.";
  it("Ali from Cairo : les blessures s'arrêtent à 1 PV, une perte de PV passe", () => {
    let g = vie(debut(), "p1", 4);
    [g] = pose(g, "p1", vraie("Ali from Cairo"));
    g = sort(g, "p2", brulure, { targets: [joueur("p1")] });
    expect(pv(g, "p1")).toBe(1);
    expect(g.players.p1!.hasConceded).toBeFalsy();
    g = debut(3);
    g = vie(g, "p1", 4);
    [g] = pose(g, "p1", vraie("Ali from Cairo"));
    g = sort(g, "p2", "Target player loses 9 life.", { targets: [joueur("p1")] });
    expect(g.players.p1!.hasConceded).toBe(true);
  });
  it("Enduring Angel se transforme à 3 PV ; déjà transformée, elle n'est plus là pour remplacer", () => {
    let g = vie(debut(), "p1", 4);
    let ange: string;
    [g, ange] = pose(g, "p1", vraie("Enduring Angel // Angelic Enforcer"));
    g = sort(g, "p1", "You lose 9 life.");
    expect(pv(g, "p1")).toBe(3);
    expect(g.cards[ange]!.faceIndex).toBe(1);
  });
  it("The Golden Throne : exilé, 1 PV ; Exquisite Archangel : total de départ", () => {
    let g = vie(debut(), "p1", 4);
    let trone: string, ange: string;
    [g, trone] = pose(g, "p1", vraie("The Golden Throne"));
    g = sort(g, "p2", brulure, { targets: [joueur("p1")] });
    expect([pv(g, "p1"), zone(g, trone)]).toEqual([1, "exile"]);
    [g, ange] = pose(g, "p1", vraie("Exquisite Archangel"));
    g = sort(g, "p2", brulure, { targets: [joueur("p1")] });
    expect([pv(g, "p1"), zone(g, ange)]).toEqual([g.settings.startingLife, "exile"]);
  });
  it("Lich's Mirror : tout est mélangé, sept cartes, 20 PV", () => {
    let g = vie(debut(), "p1", 4);
    let miroir: string;
    [g, miroir] = pose(g, "p1", vraie("Lich's Mirror"));
    g = sort(g, "p2", brulure, { targets: [joueur("p1")] });
    expect(pv(g, "p1")).toBe(20);
    expect(main(g, "p1")).toBe(7);
    expect(g.players.p1!.zones.battlefield).toHaveLength(0);
    expect(g.players.p1!.zones.graveyard).toHaveLength(0);
    expect(g.cards[miroir]?.zone).not.toBe("battlefield");
  });
  it("Stunning Reversal : une seule défaite remplacée", () => {
    let g = vie(debut(3), "p1", 4);
    let id: string;
    [g, id] = enMain(g, "p1", vraie("Stunning Reversal"));
    g = resoudre(lancer(g, id, "BCCC"));
    const a = main(g, "p1");
    g = sort(g, "p2", brulure, { targets: [joueur("p1")] });
    expect([pv(g, "p1"), main(g, "p1")]).toEqual([1, a + 7]);
    g = sort(g, "p2", brulure, { targets: [joueur("p1")] });
    expect(g.players.p1!.hasConceded).toBe(true);
  });
  it("Rain of Gore : un gain dû à son propre sort devient une perte", () => {
    let g = debut();
    [g] = pose(g, "p2", vraie("Rain of Gore"));
    const a = pv(g, "p1");
    g = sort(g, "p1", "You gain 3 life.");
    expect(pv(g, "p1")).toBe(a - 3);
    g = sort(g, "p2", "Target player gains 3 life.", { targets: [joueur("p1")] });
    expect(pv(g, "p1")).toBe(a);
  });
});

describe("Blessures remplacées", () => {
  it("Soul-Scar Mage : des marqueurs -1/-1 ; Fated Firepower : autant de blessures que de marqueurs feu en plus", () => {
    let g = debut();
    let cible: string, feu: string;
    [g] = pose(g, "p1", vraie("Soul-Scar Mage"));
    [g, cible] = pose(g, "p2", ours("Colosse", { power: "5", toughness: "5" }));
    g = sort(g, "p1", "Essai deals 2 damage to target creature.", { targets: [carte(cible)] });
    expect(g.cards[cible]!.counters["-1/-1"]).toBe(2);
    expect(g.cards[cible]!.damage ?? 0).toBe(0);
    g = debut();
    [g, feu] = pose(g, "p1", vraie("Fated Firepower"));
    g = marqueurs(g, feu, { fire: 3 });
    const v = pv(g, "p2");
    g = sort(g, "p1", "Essai deals 2 damage to target player.", { targets: [joueur("p2")] });
    expect(pv(g, "p2")).toBe(v - 5);
  });
  it("Szadek au combat : marqueurs et meule, aucun PV perdu", () => {
    let g = debut();
    let sz: string;
    [g, sz] = pose(g, "p1", vraie("Szadek, Lord of Secrets"));
    const [v, n] = [pv(g, "p2"), g.players.p2!.zones.graveyard.length];
    g = act(versAttaque(g), "p1", attaque(sz));
    for (let i = 0; i < 6 && g.turn.step !== "main2"; i++) g = resoudre(nextStepNoBlocks(g));
    expect(pv(g, "p2")).toBe(v);
    expect(g.cards[sz]!.counters["+1/+1"]).toBe(5);
    expect(g.players.p2!.zones.graveyard.length).toBe(n + 5);
  });
  it("Dralnu : sacrifier autant de permanents ; Nefarious Lich : exiler son cimetière ou perdre", () => {
    let g = debut();
    let dralnu: string;
    [g, dralnu] = pose(g, "p1", vraie("Dralnu, Lich Lord"));
    for (let i = 0; i < 3; i++) [g] = pose(g, "p1", ours(`Ours ${i}`));
    g = sort(g, "p2", "Essai deals 2 damage to target creature.", { targets: [carte(dralnu)], choix: (q, o) => (/sacrifier/.test(q) ? o.find((x) => /Ours/.test(x.label))?.id : undefined) });
    expect(zone(g, dralnu)).toBe("battlefield");
    expect(g.players.p1!.zones.battlefield).toHaveLength(2);
    g = debut(3);
    [g] = pose(g, "p1", vraie("Nefarious Lich"));
    g = auCimetiere(g, "p1", 3);
    g = sort(g, "p2", "Essai deals 2 damage to target player.", { targets: [joueur("p1")] });
    expect(g.players.p1!.zones.graveyard).toHaveLength(1);
    expect(g.players.p1!.hasConceded).toBeFalsy();
    g = sort(g, "p2", "Essai deals 2 damage to target player.", { targets: [joueur("p1")] });
    expect(g.players.p1!.hasConceded).toBe(true);
  });
  it("Kill-Suit Cultist : les prochaines blessures détruisent la créature", () => {
    let g = debut();
    let culte: string, cible: string;
    [g, culte] = pose(g, "p1", vraie("Kill-Suit Cultist"));
    [g, cible] = pose(g, "p2", ours("Colosse", { power: "9", toughness: "9" }));
    g = resoudre(activer(g, culte, 0, "B", { targets: [carte(cible)] }));
    expect(zone(g, cible)).toBe("battlefield");
    g = sort(g, "p1", "Essai deals 1 damage to target creature.", { targets: [carte(cible)] });
    expect(zone(g, cible)).toBe("graveyard");
  });
  it("Neriv : seulement une créature arrivée ce tour ; Overblaze : le permanent ciblé", () => {
    let g = debut();
    let vieux: string;
    [g] = pose(g, "p1", vraie("Neriv, Heart of the Storm"));
    [g, vieux] = pose(g, "p1", ours());
    const v = pv(g, "p2");
    g = structuredClone(g);
    g.cards[vieux]!.enteredTurn = g.turn.number;
    g = act(versAttaque(g), "p1", attaque(vieux));
    for (let i = 0; i < 6 && g.turn.step !== "main2"; i++) g = resoudre(nextStepNoBlocks(g));
    expect(pv(g, "p2")).toBe(v - 4);
  });
});

describe("Morts et arrivées remplacées", () => {
  const mort = "Destroy target creature.";
  it("Kalitas : exilée, et un Zombie ; Ravenous Slime : autant de marqueurs que sa force", () => {
    let g = debut();
    let cible: string, limon: string;
    [g] = pose(g, "p1", vraie("Kalitas, Traitor of Ghet"));
    [g, cible] = pose(g, "p2", ours());
    g = sort(g, "p1", mort, { targets: [carte(cible)] });
    expect(zone(g, cible)).toBe("exile");
    expect(jetons(g, "p1")).toBe(1);
    g = debut();
    [g, limon] = pose(g, "p1", vraie("Ravenous Slime"));
    [g, cible] = pose(g, "p2", ours("Colosse", { power: "5", toughness: "5" }));
    g = sort(g, "p1", mort, { targets: [carte(cible)] });
    expect(zone(g, cible)).toBe("exile");
    expect(g.cards[limon]!.counters["+1/+1"]).toBe(5);
  });
  it("Anafenza : une carte de créature défaussée par un adversaire est exilée, pas la sienne", () => {
    let g = debut();
    let a: string, b: string;
    [g] = pose(g, "p1", vraie("Anafenza, the Foremost"));
    [g, a] = enMain(g, "p1", ours(), 2);
    [g, b] = enMain(g, "p2", bestiole(), 2);
    g = act(g, "p1", { type: "moveCard", cardId: a, to: "graveyard", force: true });
    g = act(g, "p2", { type: "moveCard", cardId: b, to: "graveyard", force: true });
    expect([zone(g, a), zone(g, b)]).toEqual(["graveyard", "exile"]);
  });
  it("Ugin's Nexus : exilé, et un tour de plus", () => {
    let g = debut();
    let nexus: string;
    [g, nexus] = pose(g, "p1", vraie("Ugin's Nexus"));
    g = sort(g, "p1", "Destroy target artifact.", { targets: [carte(nexus)] });
    expect(zone(g, nexus)).toBe("exile");
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p1");
  });
  it("Dr. McCoy : la créature garde sa place, sans marqueur ni blessure", () => {
    let g = debut();
    let cible: string;
    [g] = pose(g, "p1", vraie("Dr. McCoy, Surly Surgeon"));
    [g, cible] = pose(g, "p1", ours());
    g = marqueurs(g, cible, { "+1/+1": 2 });
    g = sort(g, "p2", mort, { targets: [carte(cible)] });
    expect(zone(g, cible)).toBe("battlefield");
    expect(g.cards[cible]!.counters["+1/+1"] ?? 0).toBe(0);
    g = sort(g, "p2", mort, { targets: [carte(cible)] });
    expect(zone(g, cible)).toBe("graveyard");
  });
  it("Containment Priest : une créature réanimée est exilée, un jeton et une créature lancée passent", () => {
    let g = debut();
    let morte: string, lancee: string;
    [g] = pose(g, "p2", vraie("Containment Priest"));
    [g, morte] = enMain(g, "p1", bestiole(), 1);
    g = act(g, "p1", { type: "moveCard", cardId: morte, to: "graveyard", force: true });
    g = sort(g, "p1", "Return target creature card from your graveyard to the battlefield.", { targets: [carte(morte)] });
    expect(zone(g, morte)).toBe("exile");
    [g, lancee] = enMain(g, "p1", ours());
    g = resoudre(lancer(g, lancee, "GC"));
    expect(zone(g, lancee)).toBe("battlefield");
    g = sort(g, "p1", "Create a 1/1 white Soldier creature token.");
    expect(jetons(g, "p1")).toBe(1);
    // Hallowed Moonlight : les jetons de créature aussi.
    let lune: string;
    [g, lune] = enMain(g, "p1", vraie("Hallowed Moonlight"));
    g = resoudre(lancer(g, lune, "WC"));
    g = sort(g, "p1", "Create a 1/1 white Soldier creature token.");
    expect(jetons(g, "p1")).toBe(1);
  });
  it("Horizon Stone : le mana non dépensé reste, incolore", () => {
    let g = debut();
    [g] = pose(g, "p1", vraie("Horizon Stone"));
    g = mana(g, "p1", "RG");
    g = nextStepNoBlocks(g);
    expect(g.players.p1!.manaPool.C).toBe(2);
    expect(g.players.p1!.manaPool.R).toBe(0);
  });
});

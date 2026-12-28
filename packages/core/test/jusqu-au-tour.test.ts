import { describe, expect, it } from "vitest";
import type { ManaType } from "../src/mana.js";
import { creatureStats, hasKeyword, isCreature } from "../src/combat.js";
import type { CardData, GameState, ReplacementOption } from "../src/types.js";
import { applyAction, type GameAction } from "./preparation.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame, nextStepNoBlocks } from "./helpers.js";
import lot from "./lots/jusqu-au-tour-1.json" with { type: "json" };

// « Until your next turn », « until your next upkeep », « until the end of your next turn » (611.2b, 611.2c), attaques imposées (508.1d), noms interdits, sur les textes Oracle exacts du lot.

type Cible = { kind: "card" | "player"; id: string };
type Choix = (quoi: string, options: ReplacementOption[]) => string | undefined;
interface Conduite {
  choix?: Choix;
  cibles?: Cible[][];
  accepte?: boolean;
  sacrifie?: string;
  mode?: number;
  /** Le nom de carte choisi. */
  nom?: string;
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
    const modes = pile.find((x) => x.modes && !x.modes.chosen);
    if (modes) {
      g = act(g, modes.controllerId, { type: "chooseModes", cardId: modes.instanceId, modes: [c.mode ?? 0] });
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
      g = act(g, playerId ?? carteAChoisir.controllerId, { type: "chooseCards", cardId: carteAChoisir.instanceId, cardIds: c.nom ? [`choix:${c.nom}`] : options.slice(0, Math.max(1, min ?? 1)) });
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
const attaque = (defender: string, ...ids: string[]) => ({ type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender })) });
const lancer = (g: GameState, id: string, pool: string, extra: object = {}) => act(mana(g, "p1", pool), "p1", { type: "castSpell", cardId: id, ...extra });

/** Passe l'étape de fin de ce tour, déclencheurs résolus, et s'arrête au début du tour suivant. */
const finDuTour = (g: GameState, c: Conduite = {}): GameState => {
  const actif = g.turn.activePlayerId;
  for (let i = 0; i < 12 && g.turn.activePlayerId === actif && g.turn.step !== "end"; i++) g = resoudre(nextStepNoBlocks(resoudre(g, c)), c);
  g = resoudre(endTurn(resoudre(g, c), actif), c);
  return g;
};
const activer = (g: GameState, id: string, abilityIndex: number, pool: string, extra: object = {}) => act(mana(g, "p1", pool), "p1", { type: "activateAbility", cardId: id, index: abilityIndex, ...extra });
const force = (g: GameState, id: string) => creatureStats(g, g.cards[id]!).power;

const eclair = () => fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "Éclair deals 3 damage to any target." });
const sort = (name: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Sorcery", manaCost: "{1}", manaValue: 1, oracleText: "You gain 1 life.", ...extra });
const lancerPar = (g: GameState, p: string, id: string, pool: string, extra: object = {}) => essai(mana(g, p, pool), p, { type: "castSpell", cardId: id, ...extra });
/** Active la capacité de loyauté dont le texte contient `texte`. */
function loyaute(g: GameState, id: string, index: number, cibles: Cible[] = [], c: Conduite = {}): GameState {
  g = structuredClone(g);
  return resoudre(act(g, "p1", { type: "activateAbility", cardId: id, index, targets: cibles }), c);
}
/** Lance depuis la main de p1, résout, et rend l'identifiant. */
function jouer(g: GameState, card: CardData, pool: string, extra: object = {}, c: Conduite = {}): [GameState, string] {
  let id: string;
  [g, id] = enMain(g, "p1", card);
  return [resoudre(lancer(g, id, pool, extra), c), id];
}

describe("Durées jusqu'au prochain tour (611.2b)", () => {
  it("Blue Dragon : les malus durent pendant le tour adverse et cessent au début de ton tour", () => {
    let g = debut();
    let a: string, b: string;
    [g, a] = pose(g, "p2", ours("Grand", { power: "5", toughness: "5" }));
    [g, b] = pose(g, "p2", ours("Moyen", { power: "5", toughness: "5" }));
    [g] = jouer(g, vraie("Blue Dragon"), "UUUUUUU", {}, { cibles: [[carte(a), carte(b)]] });
    expect([force(g, a), force(g, b)]).toEqual([2, 3]);
    g = tourDe(g, "p2", "main1");
    expect([force(g, a), force(g, b)]).toEqual([2, 3]);
    g = tourDe(g, "p1", "upkeep");
    expect([force(g, a), force(g, b)]).toEqual([5, 5]);
  });
  it("Xenic Poltergeist : « until your next upkeep », l'artefact est encore une créature pendant le tour adverse", () => {
    let g = debut();
    let p: string, a: string;
    [g, p] = pose(g, "p1", vraie("Xenic Poltergeist"));
    [g, a] = pose(g, "p2", fakeCard("Statue", { typeLine: "Artifact", manaCost: "{4}", manaValue: 4 }));
    g = resoudre(activer(g, p, 0, "", { targets: [carte(a)] }));
    expect(creatureStats(g, g.cards[a]!)).toMatchObject({ power: 4, toughness: 4 });
    g = tourDe(g, "p2", "main1");
    expect(isCreature(g, g.cards[a]!)).toBe(true);
    g = tourDe(g, "p1", "draw");
    expect(isCreature(g, g.cards[a]!)).toBe(false);
  });
  it("Hydro-Man : un terrain, plus une créature, jusqu'à ton prochain tour ; dégagé à l'étape de fin", () => {
    let g = debut();
    let h: string;
    [g, h] = pose(g, "p1", vraie("Hydro-Man, Fluid Felon"));
    g = tourDe(g, "p2", "main1");
    expect(isCreature(g, g.cards[h]!)).toBe(false);
    g = tourDe(g, "p1", "main1");
    expect(isCreature(g, g.cards[h]!)).toBe(true);
    let s: string;
    [g, s] = enMain(g, "p1", sort("Vague", { colors: ["U"], manaCost: "{U}" }));
    g = resoudre(lancer(g, s, "U"));
    expect(force(g, h)).toBe(3);
  });
  it("Blossoming Calm : défense talismanique du joueur pendant le tour adverse (702.11)", () => {
    let g = debut();
    [g] = jouer(g, vraie("Blossoming Calm"), "W");
    expect(pv(g, "p1")).toBe(42);
    g = tourDe(g, "p2", "main1");
    let e: string;
    [g, e] = enMain(g, "p2", eclair());
    expect(lancerPar(g, "p2", e, "R", { targets: [joueur("p1")] }).ok).toBe(false);
    expect(lancerPar(g, "p2", e, "R", { targets: [joueur("p2")] }).ok).toBe(true);
  });
  it("Innocuous Researcher : dégager ses terrains interdit de lancer des sorts jusqu'à ton prochain tour ; refuser n'interdit rien", () => {
    for (const accepte of [true, false]) {
      let g = debut();
      let t: string, e: string;
      [g] = pose(g, "p1", vraie("Innocuous Researcher"));
      [g, t] = pose(g, "p1", fakeCard("Île", { typeLine: "Basic Land — Island" }));
      g = act(g, "p1", { type: "setTapped", cardIds: [t], tapped: true });
      [g, e] = enMain(g, "p1", eclair());
      const oui: Conduite = { accepte, choix: (_, o) => o.find((x) => (accepte ? /^(?:oui|yes|true)/i : /^(?:non|no|false)/i).test(`${x.label}`))?.id };
      g = tourDe(g, "p2", "upkeep", oui);
      expect(g.cards[t]!.tapped).toBe(!accepte);
      if (g.priority?.playerId === "p2") g = act(g, "p2", { type: "passPriority" });
      expect(lancerPar(g, "p1", e, "R", { targets: [joueur("p2")] }).ok).toBe(!accepte);
    }
  });
});

describe("Coûts et noms interdits jusqu'au prochain tour", () => {
  it("Tax Collector : les sorts adverses coûtent {1} de plus pendant le tour adverse (601.2f)", () => {
    let g = debut();
    [g] = jouer(g, vraie("Tax Collector"), "WW", {}, { mode: 0 });
    g = tourDe(g, "p2", "main1");
    let s: string;
    [g, s] = enMain(g, "p2", sort("Rituel"));
    expect(lancerPar(g, "p2", s, "R").ok).toBe(false);
    expect(lancerPar(g, "p2", s, "RR").ok).toBe(true);
  });
  it("Will Kenrith, −2 : {2} de moins pour le joueur ciblé seulement", () => {
    let g = debut();
    let w: string, s: string;
    [g, w] = pose(g, "p1", vraie("Will Kenrith"));
    g = marqueurs(resoudre(g, { cibles: [[joueur("p1")]], accepte: false }), w, { loyalty: 4 });
    g = loyaute(g, w, 1, [joueur("p2")]);
    [g, s] = enMain(g, "p1", sort("Rituel", { manaCost: "{3}", manaValue: 3 }));
    expect(lancerPar(g, "p1", s, "R").ok).toBe(false);
    g = tourDe(g, "p2", "main1");
    [g, s] = enMain(g, "p2", sort("Rituel", { manaCost: "{3}", manaValue: 3 }));
    expect(lancerPar(g, "p2", s, "R").ok).toBe(true);
  });
  it("Conjurer's Ban : ni lancer le sort nommé, ni jouer le terrain nommé, jusqu'à ton prochain tour", () => {
    for (const nom of ["Rituel", "Marais maudit"]) {
      let g = debut();
      let s: string, t: string;
      [g, s] = enMain(g, "p2", sort("Rituel"));
      [g, t] = enMain(g, "p2", fakeCard("Marais maudit", { typeLine: "Land" }), 1);
      [g] = jouer(g, vraie("Conjurer's Ban"), "WB", {}, { nom });
      g = tourDe(g, "p2", "main1");
      expect(lancerPar(g, "p2", s, "R").ok).toBe(nom !== "Rituel");
      expect(essai(g, "p2", { type: "playLand", cardId: t }).ok).toBe(nom === "Rituel");
    }
  });
});

describe("Attaques imposées jusqu'au prochain tour (508.1d)", () => {
  it("Nahiri, +1 : la créature adverse doit attaquer un joueur ; elle est libre ensuite", () => {
    let g = debut();
    let n: string, o: string;
    [g, n] = pose(g, "p1", vraie("Nahiri, the Unforgiving"));
    g = marqueurs(g, n, { loyalty: 5 });
    [g, o] = pose(g, "p2", ours());
    g = loyaute(g, n, 0, [carte(o)]);
    g = versAttaque(tourDe(g, "p2", "main1"));
    expect(refus(g, "p2", attaque("p1"))).not.toBe("accepté");
    expect(refus(g, "p2", { type: "declareAttackers", attackers: [{ cardId: o, defender: "p1", permanent: n }] })).not.toBe("accepté");
    expect(refus(g, "p2", attaque("p1", o))).toBe("accepté");
    g = act(g, "p2", attaque("p1", o));
    g = tourDe(g, "p1", "main1");
    g = versAttaque(tourDe(g, "p2", "main1"));
    expect(refus(g, "p2", attaque("p1"))).toBe("accepté");
  });
  it("Maximum Carnage, I : chaque créature attaque, et un autre joueur que toi si elle peut", () => {
    let g = debut(3);
    let o: string;
    [g, o] = pose(g, "p2", ours());
    [g] = jouer(g, vraie("Maximum Carnage"), "RRRRR");
    g = versAttaque(tourDe(g, "p2", "main1"));
    expect(refus(g, "p2", attaque("p3"))).not.toBe("accepté");
    expect(refus(g, "p2", attaque("p1", o))).not.toBe("accepté");
    expect(refus(g, "p2", attaque("p3", o))).toBe("accepté");
  });
  it("The Brothers' War, II : les créatures de chaque joueur choisi attaquent l'autre", () => {
    let g = debut(3);
    let o: string;
    [g, o] = pose(g, "p2", ours());
    [g] = jouer(g, vraie("The Brothers' War"), "RRRR");
    g = tourDe(g, "p1", "main1", { cibles: [[joueur("p2"), joueur("p3")]] });
    g = versAttaque(tourDe(g, "p2", "main1"));
    expect(refus(g, "p2", attaque("p3"))).not.toBe("accepté");
    expect(refus(g, "p2", attaque("p1", o))).not.toBe("accepté");
    expect(refus(g, "p2", attaque("p3", o))).toBe("accepté");
  });
  it("Silver Surfer : la créature ciblée attaque ce joueur jusqu'à la fin de ton prochain tour", () => {
    let g = debut(3);
    let s: string, o: string;
    [g, s] = pose(g, "p1", vraie("Silver Surfer, Galactus's Herald"));
    [g, o] = pose(g, "p1", ours());
    g = act(versAttaque(resoudre(g, { accepte: false })), "p1", attaque("p2", s));
    g = finDuTour(g, { cibles: [[carte(o)]] });
    g = versAttaque(tourDe(g, "p1", "main1"));
    expect(refus(g, "p1", attaque("p2"))).not.toBe("accepté");
    expect(refus(g, "p1", attaque("p3", o))).not.toBe("accepté");
    expect(refus(g, "p1", attaque("p2", o))).toBe("accepté");
    g = act(g, "p1", attaque("p2", o));
    g = finDuTour(g);
    g = versAttaque(tourDe(g, "p1", "main1"));
    expect(refus(g, "p1", attaque("p2"))).toBe("accepté");
  });
});

describe("Cibles, déclencheurs et conditions du lot", () => {
  it("Hope of Ghirapur : seul le joueur que Hope a blessé ce tour peut être ciblé (601.2c), et il ne lance plus que des créatures", () => {
    let g = debut(3);
    let h: string;
    [g, h] = pose(g, "p1", vraie("Hope of Ghirapur"));
    expect(refus(g, "p1", { type: "activateAbility", cardId: h, index: 0, targets: [joueur("p2")] })).not.toBe("accepté");
    g = act(versAttaque(g), "p1", attaque("p2", h));
    for (let i = 0; i < 6 && g.turn.step !== "main2"; i++) g = resoudre(nextStepNoBlocks(g));
    expect(refus(g, "p1", { type: "activateAbility", cardId: h, index: 0, targets: [joueur("p3")] })).not.toBe("accepté");
    g = resoudre(act(g, "p1", { type: "activateAbility", cardId: h, index: 0, targets: [joueur("p2")] }));
    expect(zone(g, h)).toBe("graveyard");
    g = tourDe(g, "p2", "main1");
    let s: string, c: string;
    [g, s] = enMain(g, "p2", sort("Rituel"));
    [g, c] = enMain(g, "p2", ours(), 1);
    expect(lancerPar(g, "p2", s, "R").ok).toBe(false);
    expect(lancerPar(g, "p2", c, "GG").ok).toBe(true);
  });
  it("Kros : le marqueur mis chez un adversaire engage, incite (701.15) et donne le piétinement jusqu'à ton prochain tour", () => {
    let g = debut(3);
    let o: string;
    [g] = pose(g, "p1", vraie("Kros, Defense Contractor"));
    [g, o] = pose(g, "p2", ours());
    g = tourDe(g, "p1", "main1", { cibles: [[carte(o)]] });
    expect(g.cards[o]!.counters.shield).toBe(1);
    expect(g.cards[o]!.tapped).toBe(true);
    expect(g.cards[o]!.goadedBy).toContain("p1");
    g = tourDe(g, "p2", "main1");
    expect(hasKeyword(g, g.cards[o]!, "Trample")).toBe(true);
  });
  it("Shadow Urchin : autant de cartes exilées que de marqueurs sur la créature morte (603.10a)", () => {
    let g = debut();
    let o: string;
    [g] = pose(g, "p1", vraie("Shadow Urchin"));
    [g, o] = pose(g, "p1", ours());
    g = marqueurs(g, o, { "+1/+1": 3 });
    const exil = () => g.players.p1!.zones.exile.length;
    g = resoudre(act(g, "p1", { type: "moveCard", cardId: o, to: "graveyard", force: true }));
    expect(exil()).toBe(3);
  });
  it("Grand Master of Flowers : la créature sans initiative, double initiative ni vigilance seulement", () => {
    let g = debut();
    let m: string, o: string, v: string;
    [g, m] = pose(g, "p1", vraie("Grand Master of Flowers"));
    g = marqueurs(g, m, { loyalty: 3 });
    [g, o] = pose(g, "p2", ours());
    [g, v] = pose(g, "p2", ours("Veilleur", { oracleText: "Vigilance", keywords: ["Vigilance"] }));
    expect(refus(g, "p1", { type: "activateAbility", cardId: m, index: 0, targets: [carte(v)] })).not.toBe("accepté");
    g = loyaute(g, m, 0, [carte(o)]);
    g = versAttaque(tourDe(g, "p2", "main1"));
    expect(refus(g, "p2", attaque("p1", o))).not.toBe("accepté");
    expect(refus(g, "p2", attaque("p1", v))).toBe("accepté");
  });
  it("Phage : perdre la partie seulement si elle n'a pas été lancée depuis la main", () => {
    let g = debut();
    [g] = jouer(g, vraie("Phage the Untouchable"), "BBBBBBB");
    expect(g.players.p1!.hasConceded).toBeFalsy();
    let h = debut();
    [h] = pose(h, "p1", vraie("Phage the Untouchable"));
    h = resoudre(h);
    expect(h.players.p1!.hasConceded).toBe(true);
  });
  it("Le journal annonce la bonne durée", () => {
    let g = debut();
    let o: string;
    [g, o] = pose(g, "p2", ours());
    [g] = jouer(g, vraie("Blue Dragon"), "UUUUUUU", {}, { cibles: [[carte(o)]] });
    expect(g.log.some((e) => /jusqu'au prochain tour de/.test(e.message))).toBe(true);
  });
});

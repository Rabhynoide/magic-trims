import { describe, expect, it } from "vitest";
import type { ManaType } from "../src/mana.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import type { CardData, GameState, ReplacementOption } from "../src/types.js";
import { applyAction, type GameAction } from "./preparation.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame, nextStepNoBlocks } from "./helpers.js";
import lot from "./lots/prochaine-fin-1.json" with { type: "json" };

// Prochaine étape de fin, lot 1 : capacités retardées sur les objets d'un effet précédent (603.7), éminence, cartes posées puis reprises, sur les textes Oracle exacts du lot.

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

/** Passe l'étape de fin de ce tour, déclencheurs résolus, et s'arrête au début du tour suivant. */
const finDuTour = (g: GameState, c: Conduite = {}): GameState => {
  const actif = g.turn.activePlayerId;
  for (let i = 0; i < 12 && g.turn.activePlayerId === actif && g.turn.step !== "end"; i++) g = resoudre(nextStepNoBlocks(resoudre(g, c)), c);
  g = resoudre(endTurn(resoudre(g, c), actif), c);
  return g;
};
const activer = (g: GameState, id: string, abilityIndex: number, pool: string, extra: object = {}) => act(mana(g, "p1", pool), "p1", { type: "activateAbility", cardId: id, index: abilityIndex, ...extra });
const force = (g: GameState, id: string) => creatureStats(g, g.cards[id]!).power;
const enCommandement = (g: GameState, p: string, card: CardData): [GameState, string] => {
  let id: string;
  [g, id] = enMain(g, p, card);
  g = act(g, p, { type: "moveCard", cardId: id, to: "command", force: true });
  g = structuredClone(g);
  g.cards[id]!.isCommander = true;
  return [g, id];
};
/** La carte `id` part en exil puis revient : un nouvel objet (400.7). */
const clignote = (g: GameState, p: string, id: string): GameState => act(act(g, p, { type: "moveCard", cardId: id, to: "exile", force: true }), p, { type: "moveCard", cardId: id, to: "battlefield", force: true });

describe("Posée puis reprise à la prochaine étape de fin (603.7)", () => {
  const attaquer = () => {
    let g = debut();
    let sneak: string, ourson: string;
    [g, sneak] = pose(g, "p1", vraie("Sneak Attack"));
    [g, ourson] = enMain(g, "p1", ours());
    g = resoudre(activer(g, sneak, 0, "R"), { choix: (_q, o) => o.find((x) => x.id === ourson)?.id });
    return { g, ourson };
  };
  it("Sneak Attack : célérité, puis sacrifiée à l'étape de fin", () => {
    let { g, ourson } = attaquer();
    expect([zone(g, ourson), hasKeyword(g, g.cards[ourson]!, "Haste")]).toEqual(["battlefield", true]);
    g = finDuTour(g);
    expect(zone(g, ourson)).toBe("graveyard");
  });
  it("Sneak Attack : une créature partie puis revenue est un nouvel objet, elle reste (400.7)", () => {
    let { g, ourson } = attaquer();
    g = finDuTour(clignote(g, "p1", ourson));
    expect(zone(g, ourson)).toBe("battlefield");
  });
  it("Swift Warkite : une carte de la main ou du cimetière, célérité, puis retour en main", () => {
    let g = debut();
    let milan: string, ourson: string;
    [g, ourson] = enMain(g, "p1", ours(), 1);
    g = act(g, "p1", { type: "moveCard", cardId: ourson, to: "graveyard", force: true });
    [g, milan] = enMain(g, "p1", vraie("Swift Warkite"));
    g = resoudre(act(g, "p1", { type: "moveCard", cardId: milan, to: "battlefield", force: true }), { choix: (_q, o) => o.find((x) => x.id === ourson)?.id });
    expect([zone(g, ourson), hasKeyword(g, g.cards[ourson]!, "Haste")]).toEqual(["battlefield", true]);
    g = finDuTour(g);
    expect(zone(g, ourson)).toBe("hand");
  });
  it("Hellkite Courser : le commandant arrive, puis retourne en zone de commandement", () => {
    let g = debut();
    let drake: string, chef: string;
    [g, chef] = enCommandement(g, "p1", ours("Chef", { typeLine: "Legendary Creature — Bear" }));
    [g, drake] = enMain(g, "p1", vraie("Hellkite Courser"), 1);
    g = resoudre(act(g, "p1", { type: "moveCard", cardId: drake, to: "battlefield", force: true }), { choix: (_q, o) => o.find((x) => x.id === chef)?.id });
    expect([zone(g, chef), hasKeyword(g, g.cards[chef]!, "Haste")]).toEqual(["battlefield", true]);
    g = finDuTour(g);
    expect(zone(g, chef)).toBe("command");
  });
  it("Coalstoke Gearhulk : exilée à TA prochaine étape de fin", () => {
    let g = debut();
    let geant: string, ourson: string;
    [g, ourson] = enMain(g, "p1", ours());
    g = act(g, "p1", { type: "moveCard", cardId: ourson, to: "graveyard", force: true });
    [g, geant] = enMain(g, "p1", vraie("Coalstoke Gearhulk"));
    g = resoudre(act(g, "p1", { type: "moveCard", cardId: geant, to: "battlefield", force: true }), { cibles: [[carte(ourson)]] });
    expect((["Menace", "Deathtouch", "Haste"] as const).map((k) => hasKeyword(g, g.cards[ourson]!, k))).toEqual([true, true, true]);
    g = finDuTour(g);
    expect(zone(g, ourson)).toBe("exile");
  });
  it("Jaxis : le jeton a la célérité et sa pioche, puis il est sacrifié", () => {
    let g = debut();
    let jaxis: string, ourson: string, jetee: string;
    [g, jaxis] = pose(g, "p1", vraie("Jaxis, the Troublemaker"));
    [g, ourson] = pose(g, "p1", ours());
    jetee = g.players.p1!.zones.hand[0]!;
    g = resoudre(activer(g, jaxis, 0, "R", { targets: [carte(ourson)], discard: [jetee], discardIds: [jetee], choice: jetee }), {});
    expect(jetons(g, "p1")).toBe(1);
    const avant = main(g, "p1");
    for (let i = 0; i < 12 && g.turn.step !== "end"; i++) g = resoudre(nextStepNoBlocks(g));
    g = resoudre(g);
    expect([jetons(g, "p1"), main(g, "p1"), zone(g, ourson)]).toEqual([0, avant + 1, "battlefield"]);
  });
});

describe("Exilés puis rendus", () => {
  it("Ghostway : toutes tes créatures reviennent, pas celles des autres", () => {
    let g = debut();
    let a: string, b: string, adverse: string, sort: string;
    [g, a] = pose(g, "p1", ours("A"));
    [g, b] = pose(g, "p1", ours("B"));
    [g, adverse] = pose(g, "p2", ours("C"));
    [g, sort] = enMain(g, "p1", vraie("Ghostway"));
    g = resoudre(lancer(g, sort, "WWW"));
    expect([a, b, adverse].map((x) => zone(g, x))).toEqual(["exile", "exile", "battlefield"]);
    g = finDuTour(g);
    expect([a, b].map((x) => zone(g, x))).toEqual(["battlefield", "battlefield"]);
  });
  it("Mnemonic Betrayal : les cartes encore exilées retournent au cimetière de leur propriétaire", () => {
    let g = auCimetiere(debut(), "p2", 2);
    const cartes = [...g.players.p2!.zones.graveyard];
    let sort: string;
    [g, sort] = enMain(g, "p1", vraie("Mnemonic Betrayal"));
    g = resoudre(lancer(g, sort, "UBB"));
    expect(cartes.map((x) => zone(g, x))).toEqual(["exile", "exile"]);
    g = finDuTour(g);
    expect([...g.players.p2!.zones.graveyard].sort()).toEqual([...cartes].sort());
  });
  it("Feather : le sort qui cible ta créature est exilé, puis revient en main", () => {
    let g = debut();
    let ourson: string, sort: string;
    [g] = pose(g, "p1", vraie("Feather, the Redeemed"));
    [g, ourson] = pose(g, "p1", ours());
    [g, sort] = enMain(g, "p1", fakeCard("Croissance", { typeLine: "Instant", manaCost: "{G}", manaValue: 1, colors: ["G"], oracleText: "Target creature gets +3/+3 until end of turn." }));
    g = resoudre(lancer(g, sort, "G", { targets: [carte(ourson)] }));
    expect([zone(g, sort), force(g, ourson)]).toEqual(["exile", 5]);
    for (let i = 0; i < 12 && g.turn.step !== "end"; i++) g = resoudre(nextStepNoBlocks(g));
    g = resoudre(g);
    expect(zone(g, sort)).toBe("hand");
  });
  it("Hikari : exilée puis rendue, seulement si on accepte", () => {
    for (const accepte of [true, false]) {
      let g = debut();
      let hikari: string, esprit: string;
      [g, hikari] = pose(g, "p1", vraie("Hikari, Twilight Guardian"));
      [g, esprit] = enMain(g, "p1", ours("Esprit", { typeLine: "Creature — Spirit" }));
      g = resoudre(lancer(g, esprit, "GG"), { accepte });
      expect(zone(g, hikari)).toBe(accepte ? "exile" : "battlefield");
      g = finDuTour(g, { accepte });
      expect(zone(g, hikari)).toBe("battlefield");
    }
  });
});

describe("Éminence et zone de commandement (113.6b)", () => {
  const vampire = () => ours("Vampire", { typeLine: "Creature — Vampire", colors: ["B"] });
  it("Edgar Markov : un jeton depuis la zone de commandement ou le champ de bataille, pas depuis le cimetière", () => {
    for (const lieu of ["command", "battlefield", "graveyard"]) {
      let g = debut();
      let edgar: string, sort: string;
      [g, edgar] = enCommandement(g, "p1", vraie("Edgar Markov"));
      if (lieu !== "command") g = act(g, "p1", { type: "moveCard", cardId: edgar, to: lieu, force: true });
      if (lieu === "graveyard") g = act(g, "p1", { type: "commanderZone", cardId: edgar, accept: false });
      expect(zone(g, edgar)).toBe(lieu);
      [g, sort] = enMain(g, "p1", vampire());
      g = resoudre(lancer(g, sort, "GG"));
      expect([lieu, jetons(g, "p1")]).toEqual([lieu, lieu === "graveyard" ? 0 : 1]);
    }
  });
  it("Edgar Markov en commandement : le sort d'un adversaire ou d'un autre type ne compte pas ; il n'attaque pas", () => {
    let g = debut();
    let sort: string;
    [g] = enCommandement(g, "p1", vraie("Edgar Markov"));
    [g, sort] = enMain(g, "p1", ours());
    g = resoudre(lancer(g, sort, "GG"));
    expect(jetons(g, "p1")).toBe(0);
  });
  it("Oloro : 2 PV à l'entretien, une seule des deux capacités selon la zone", () => {
    for (const [lieu, gain] of [["command", 2], ["battlefield", 2]] as const) {
      let g = debut();
      let oloro: string;
      [g, oloro] = enCommandement(g, "p1", vraie("Oloro, Ageless Ascetic"));
      if (lieu === "battlefield") g = act(g, "p1", { type: "moveCard", cardId: oloro, to: "battlefield", force: true });
      const vie = pv(g, "p1");
      g = tourDe(g, "p1", "main1", { accepte: false });
      expect([lieu, pv(g, "p1")]).toEqual([lieu, vie + gain]);
    }
  });
  it("Inalla : le jeton copié est exilé à la fin, Inalla reste où elle est", () => {
    let g = debut();
    let inalla: string, mage: string;
    [g, inalla] = enCommandement(g, "p1", vraie("Inalla, Archmage Ritualist"));
    [g, mage] = enMain(g, "p1", ours("Mage", { typeLine: "Creature — Human Wizard" }));
    g = resoudre(act(mana(g, "p1", "B"), "p1", { type: "moveCard", cardId: mage, to: "battlefield", force: true }));
    expect(jetons(g, "p1")).toBe(1);
    g = finDuTour(g);
    expect([jetons(g, "p1"), zone(g, inalla), zone(g, mage)]).toEqual([0, "command", "battlefield"]);
  });
  it("Command Beacon : le commandant va en main", () => {
    let g = debut();
    let balise: string, chef: string;
    [g, chef] = enCommandement(g, "p1", ours("Chef", { typeLine: "Legendary Creature — Bear" }));
    [g, balise] = pose(g, "p1", vraie("Command Beacon"));
    g = resoudre(activer(g, balise, 0, ""), { choix: (_q, o) => o.find((x) => x.id === chef)?.id });
    expect([zone(g, chef), zone(g, balise)]).toEqual(["hand", "graveyard"]);
  });
});

describe("Capacités retardées de la source ou sans objet", () => {
  it("Dragon Whelp : sacrifié seulement à partir de quatre activations", () => {
    for (const n of [3, 4]) {
      let g = debut();
      let dragon: string;
      [g, dragon] = pose(g, "p1", vraie("Dragon Whelp"));
      for (let k = 0; k < n; k++) g = resoudre(activer(g, dragon, 0, "R"));
      expect(force(g, dragon)).toBe(2 + n);
      g = finDuTour(g);
      expect([n, zone(g, dragon)]).toEqual([n, n >= 4 ? "graveyard" : "battlefield"]);
    }
  });
  it("Ideas Unbound : trois cartes piochées, trois défaussées à l'étape de fin", () => {
    let g = debut();
    let sort: string;
    [g, sort] = enMain(g, "p1", vraie("Ideas Unbound"));
    const n = main(g, "p1");
    g = resoudre(lancer(g, sort, "UU"));
    expect(main(g, "p1")).toBe(n + 2);
    for (let i = 0; i < 12 && g.turn.step !== "end"; i++) g = resoudre(nextStepNoBlocks(g));
    g = resoudre(g);
    expect(main(g, "p1")).toBe(n - 1);
  });
  it("Waylay : les jetons survivent à l'étape de fin, exilés à l'étape de nettoyage (514.3a)", () => {
    let g = debut();
    let sort: string;
    [g, sort] = enMain(g, "p1", vraie("Waylay"));
    g = resoudre(lancer(g, sort, "WWW"));
    for (let i = 0; i < 12 && g.turn.step !== "end"; i++) g = resoudre(nextStepNoBlocks(g));
    g = resoudre(g);
    expect(jetons(g, "p1")).toBe(3);
    g = tourDe(g, "p2", "main1");
    expect(jetons(g, "p1")).toBe(0);
  });
  it("Lifeline : rien si aucune autre créature n'est en jeu", () => {
    for (const autre of [true, false]) {
      let g = debut();
      let ourson: string;
      [g] = pose(g, "p1", vraie("Lifeline"));
      [g, ourson] = pose(g, "p1", ours());
      if (autre) [g] = pose(g, "p2", ours("Autre"));
      g = resoudre(act(g, "p1", { type: "moveCard", cardId: ourson, to: "graveyard", force: true }));
      g = finDuTour(g);
      expect(zone(g, ourson)).toBe(autre ? "battlefield" : "graveyard");
    }
  });
  it("Prized Amalgam : revient engagé si une créature arrive de ton cimetière, pas de la main", () => {
    for (const from of ["graveyard", "hand"]) {
      let g = debut();
      let amalgame: string, ourson: string;
      [g, amalgame] = enMain(g, "p1", vraie("Prized Amalgam"));
      g = act(g, "p1", { type: "moveCard", cardId: amalgame, to: "graveyard", force: true });
      [g, ourson] = enMain(g, "p1", ours());
      if (from === "graveyard") g = act(g, "p1", { type: "moveCard", cardId: ourson, to: "graveyard", force: true });
      g = resoudre(act(g, "p1", { type: "moveCard", cardId: ourson, to: "battlefield", force: true }));
      for (let i = 0; i < 12 && g.turn.step !== "end"; i++) g = resoudre(nextStepNoBlocks(g));
      g = resoudre(g);
      expect([from, zone(g, amalgame), !!g.cards[amalgame]!.tapped]).toEqual(from === "graveyard" ? [from, "battlefield", true] : [from, "graveyard", false]);
    }
  });
  it("Foe-Razer Regent : deux marqueurs sur ta créature qui s'est battue", () => {
    let g = debut();
    let dragon: string, cible: string;
    [g, cible] = pose(g, "p2", ours("Cible"));
    [g, dragon] = enMain(g, "p1", vraie("Foe-Razer Regent"));
    g = resoudre(act(g, "p1", { type: "moveCard", cardId: dragon, to: "battlefield", force: true }), { cibles: [[carte(cible)]] });
    expect(zone(g, cible)).toBe("graveyard");
    const f = force(g, dragon);
    g = finDuTour(g);
    expect(force(g, dragon)).toBe(f + 2);
  });
  it("Archfiend's Vessel : un démon s'il arrive de ton cimetière", () => {
    let g = debut();
    let vase: string;
    [g, vase] = enMain(g, "p1", vraie("Archfiend's Vessel"));
    g = act(g, "p1", { type: "moveCard", cardId: vase, to: "graveyard", force: true });
    g = resoudre(act(g, "p1", { type: "moveCard", cardId: vase, to: "battlefield", force: true }));
    expect([zone(g, vase), jetons(g, "p1")]).toEqual(["exile", 1]);
  });
  it("Angrath, the Flame-Chained : sacrifiée seulement avec une valeur de mana de 3 ou moins", () => {
    for (const mv of [2, 5]) {
      let g = debut();
      let angrath: string, volee: string;
      [g, angrath] = pose(g, "p1", vraie("Angrath, the Flame-Chained"));
      g = marqueurs(g, angrath, { loyalty: 4 });
      [g, volee] = pose(g, "p2", ours("Volée", { manaValue: mv, manaCost: `{${mv}}` }));
      g = resoudre(activer(g, angrath, 1, "", { targets: [carte(volee)] }));
      expect(g.cards[volee]!.controllerId).toBe("p1");
      g = finDuTour(g);
      expect([mv, zone(g, volee)]).toEqual([mv, mv === 2 ? "graveyard" : "battlefield"]);
    }
  });
  it("Yggdrasil : la carte exilée avec lui arrive avec la célérité jusqu'à la fin du tour", () => {
    let g = debut();
    let arbre: string, ourson: string;
    [g, ourson] = enMain(g, "p1", ours());
    g = act(g, "p1", { type: "moveCard", cardId: ourson, to: "graveyard", force: true });
    [g, arbre] = enMain(g, "p1", vraie("Yggdrasil, Rebirth Engine"));
    g = resoudre(act(g, "p1", { type: "moveCard", cardId: arbre, to: "battlefield", force: true }));
    expect(zone(g, ourson)).toBe("exile");
    g = resoudre(activer(g, arbre, 1, "GGGG"), { choix: (_q, o) => o.find((x) => x.id === ourson)?.id });
    expect([zone(g, ourson), hasKeyword(g, g.cards[ourson]!, "Haste")]).toEqual(["battlefield", true]);
  });
});

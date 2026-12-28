import { describe, expect, it } from "vitest";
import type { ManaType } from "../src/mana.js";
import { creatureStats } from "../src/combat.js";
import { parsePermanentAbilities } from "../src/index.js";
import type { CardData, GameState, ReplacementOption } from "../src/types.js";
import { applyAction, type GameAction } from "./preparation.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame, nextStepNoBlocks } from "./helpers.js";
import lot1 from "./lots/ou-x-est-1.json" with { type: "json" };
import lot2 from "./lots/ou-x-est-2.json" with { type: "json" };
import jetonsLus from "./lots/ou-x-est-jetons.json" with { type: "json" };

// « …, where X is … » sur les textes Oracle exacts du lot : blessures en excès, « empower », force d'un objet, cartes exilées, coûts, jetons comptés.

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
  const c = [...lot1.cartes, ...lot2.cartes, ...jetonsLus.cartes].map((x) => (x as unknown as { carte: CardData }).carte).find((x) => x.name === name);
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

const jeton = (g: GameState, p: string, nom: string) => g.players[p]!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.isToken && g.cardData[c.cardId]!.name === nom);
const stats = (g: GameState, id: string) => {
  const s = creatureStats(g, g.cards[id]!);
  return `${s.power}/${s.toughness}`;
};
const COLOSSE = ours("Colosse", { power: "7", toughness: "9" });
const terrain = (nom = "Forest") => fakeCard(nom, { typeLine: `Basic Land — ${nom}`, manaCost: "", manaValue: 0, colors: [] });

describe("Empower Jace (texte de rappel)", () => {
  it("crée un jeton Jace avec N marqueurs loyauté, puis renforce celui qu'on contrôle", () => {
    let g = debut();
    g = resoudre(pose(g, "p1", vraie("Mindseeker Oculus"))[0]);
    const [jace] = jeton(g, "p1", "Jace");
    expect(jace!.counters.loyalty).toBe(4);
    g = resoudre(pose(g, "p1", vraie("Arcane Amphisbaena"))[0]);
    expect(jeton(g, "p1", "Jace").map((c) => c.counters.loyalty)).toEqual([6]);
    // Sa capacité −3 pioche une carte.
    const avant = main(g, "p1");
    g = resoudre(act(g, "p1", { type: "activateAbility", cardId: jace!.instanceId, index: 1 }));
    expect(main(g, "p1")).toBe(avant + 1);
    expect(g.cards[jace!.instanceId]!.counters.loyalty).toBe(3);
  });
  it("Overwrite the Multiverse : X créatures exilées", () => {
    let g = debut();
    for (const p of ["p1", "p2", "p2"]) [g] = pose(g, p, ours());
    let id: string;
    [g, id] = enMain(g, "p1", { ...vraie("Overwrite the Multiverse"), manaCost: "{0}", manaValue: 0 });
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: id }));
    expect(jeton(g, "p1", "Jace")[0]!.counters.loyalty).toBe(3);
  });
});

describe("Blessures en excès (120.10) et blessures à la source", () => {
  it("Orbital Plunge : un Lander seulement s'il y a un excès", () => {
    for (const [cible, attendu] of [[ours(), 1], [COLOSSE, 0]] as const) {
      let g = debut();
      let c: string, id: string;
      [g, c] = pose(g, "p2", cible);
      [g, id] = enMain(g, "p1", { ...vraie("Orbital Plunge"), manaCost: "{0}", manaValue: 0 });
      g = resoudre(act(g, "p1", { type: "castSpell", cardId: id, targets: [carte(c)] }));
      expect(jeton(g, "p1", "Lander")).toHaveLength(attendu);
    }
  });
  it("Bolg : amasser X, l'excès", () => {
    let g = debut();
    let sacrifie: string, cible: string;
    [g, sacrifie] = pose(g, "p1", COLOSSE);
    [g, cible] = pose(g, "p2", ours());
    g = pose(g, "p1", vraie("Bolg of the North"))[0];
    g = resoudre(g, { sacrifie, cibles: [[carte(cible)]] });
    expect(zone(g, sacrifie)).toBe("graveyard");
    expect(zone(g, cible)).toBe("graveyard");
    const armee = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).find((c) => c.isToken)!;
    expect(armee.counters["+1/+1"]).toBe(5);
  });
  it("Psionic Entity : 2 blessures à la cible, 3 à elle-même", () => {
    let g = debut();
    let id: string;
    [g, id] = pose(g, "p1", { ...vraie("Psionic Entity"), toughness: "5" });
    g = resoudre(activer(g, id, 0, "", { targets: [joueur("p2")] }));
    expect(pv(g, "p2")).toBe(38);
    expect(g.cards[id]!.damage).toBe(3);
  });
});

describe("Valeurs d'un objet", () => {
  it("Geistwave : une pioche seulement si on contrôlait le permanent", () => {
    for (const [p, plus] of [["p1", 1], ["p2", 0]] as const) {
      let g = debut();
      let c: string, id: string;
      [g, c] = pose(g, p, ours());
      [g, id] = enMain(g, "p1", { ...vraie("Geistwave"), manaCost: "{0}", manaValue: 0 });
      const avant = main(g, "p1");
      g = resoudre(act(g, "p1", { type: "castSpell", cardId: id, targets: [carte(c)] }));
      expect(zone(g, c)).toBe("hand");
      expect(main(g, "p1")).toBe(avant - 1 + (p === "p1" ? 1 : 0) + plus);
    }
  });
  it("Drach'Nyen : la force de la carte exilée par lui, pas d'une autre", () => {
    let g = debut();
    let porteur: string, exilee: string, epee: string, autre: string;
    [g, porteur] = pose(g, "p1", ours());
    [g, exilee] = pose(g, "p2", COLOSSE);
    [g, autre] = pose(g, "p2", ours("Autre", { power: "4" }));
    g = sort(g, "p1", "Exile target creature.", { targets: [carte(autre)] });
    [g, epee] = pose(g, "p1", vraie("Drach'Nyen"));
    g = resoudre(g, { cibles: [[carte(exilee)]] });
    g = resoudre(activer(g, epee, 0, "CC", { targets: [carte(porteur)] }));
    expect(stats(g, porteur)).toBe("9/2");
  });
  it("Phyrexian Ingester : force et endurance de la carte exilée", () => {
    let g = debut();
    let exilee: string, id: string;
    [g, exilee] = pose(g, "p2", COLOSSE);
    [g, id] = pose(g, "p1", vraie("Phyrexian Ingester"));
    g = resoudre(g, { cibles: [[carte(exilee)]] });
    expect(stats(g, id)).toBe("10/12");
  });
  it("Death's Approach : le cimetière du contrôleur de la créature enchantée", () => {
    let g = debut();
    let c: string, id: string;
    [g, c] = pose(g, "p2", COLOSSE);
    for (const [p, n] of [["p1", 3], ["p2", 2]] as const) for (let i = 0; i < n; i++) {
      let mort: string;
      [g, mort] = pose(g, p, ours());
      g = act(g, p, { type: "moveCard", cardId: mort, to: "graveyard", force: true });
    }
    [g, id] = enMain(g, "p1", vraie("Death's Approach"));
    g = resoudre(lancer(g, id, "B", { targets: [carte(c)] }));
    expect(stats(g, c)).toBe("5/7");
  });
  it("Elturel Survivors : les terrains du joueur défenseur, en attaque seulement", () => {
    let g = debut();
    let id: string;
    [g, id] = pose(g, "p1", vraie("Elturel Survivors"));
    [g] = pose(g, "p1", terrain());
    for (let i = 0; i < 3; i++) [g] = pose(g, "p2", terrain("Island"));
    const base = force(g, id);
    g = act(versAttaque(g), "p1", attaque(id));
    expect(force(g, id)).toBe(base + 3);
  });
  it("The Scarlet Witch : {X} de moins, X sa force, pour les sorts de valeur 4 ou plus", () => {
    let g = debut();
    let w: string, cher: string, peu: string;
    [g, w] = pose(g, "p1", vraie("The Scarlet Witch"));
    const x = force(g, w);
    expect(x).toBeGreaterThan(0);
    const rituel = (mv: number) => fakeCard(`Rituel ${mv}`, { typeLine: "Sorcery", manaCost: `{${mv}}`, manaValue: mv, colors: [], oracleText: "You gain 1 life." });
    [g, cher] = enMain(g, "p1", rituel(6));
    [g, peu] = enMain(g, "p1", rituel(3), 1);
    expect(refus(mana(g, "p1", "C".repeat(5 - x)), "p1", { type: "castSpell", cardId: cher })).not.toBe("accepté");
    expect(refus(mana(g, "p1", "C".repeat(6 - x)), "p1", { type: "castSpell", cardId: cher })).toBe("accepté");
    expect(refus(mana(g, "p1", "CC"), "p1", { type: "castSpell", cardId: peu })).not.toBe("accepté");
  });
  it("Visions of Glory : le flashback coûte X de moins, X la valeur du commandant ; pas depuis la main", () => {
    let g = debut();
    let id: string, chef: string;
    [g, chef] = enMain(g, "p1", ours("Chef", { typeLine: "Legendary Creature — Bear", manaCost: "{5}", manaValue: 5 }));
    g = act(g, "p1", { type: "moveCard", cardId: chef, to: "battlefield", force: true });
    g = structuredClone(g);
    for (const c of Object.values(g.cards)) if (c.ownerId === "p1") c.isCommander = c.instanceId === chef;
    [g, id] = enMain(g, "p1", vraie("Visions of Glory"));
    const mainAussi = refus(mana(g, "p1", "WW"), "p1", { type: "castSpell", cardId: id });
    expect(mainAussi).not.toBe("accepté");
    g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    expect(refus(mana(g, "p1", "WWCC"), "p1", { type: "castSpell", cardId: id, graveyardCast: "flashback" })).not.toBe("accepté");
    expect(refus(mana(g, "p1", "WWCCC"), "p1", { type: "castSpell", cardId: id, graveyardCast: "flashback" })).toBe("accepté");
  });
});

describe("Quantités", () => {
  it("Communal Brewing : un marqueur, plus un par carte piochée ; la créature lancée ensuite arrive avec X marqueurs", () => {
    let g = debut();
    let id: string, bete: string;
    [g, id] = pose(g, "p1", vraie("Communal Brewing"));
    g = resoudre(g, { cibles: [[joueur("p2")]] });
    expect(g.cards[id]!.counters.ingredient).toBe(2);
    [g, bete] = enMain(g, "p1", ours());
    g = resoudre(lancer(g, bete, "GG"));
    expect(stats(g, bete)).toBe("4/4");
  });
  it("Quarry Colossus : juste sous les X premières cartes", () => {
    let g = debut();
    let cible: string;
    [g, cible] = pose(g, "p2", ours());
    for (let i = 0; i < 2; i++) [g] = pose(g, "p1", terrain("Plains"));
    [g] = pose(g, "p1", vraie("Quarry Colossus"));
    g = resoudre(g, { cibles: [[carte(cible)]] });
    expect(nomsDe(g, g.players.p2!.zones.library).indexOf("Ours")).toBe(2);
  });
  it("Dark Suspicions : l'écart de cartes en main, jamais négatif", () => {
    let g = debut();
    [g] = pose(g, "p1", vraie("Dark Suspicions"));
    const moins = Math.max(0, main(g, "p2") - main(g, "p1"));
    const avant = pv(g, "p2");
    g = tourDe(g, "p2", "upkeep");
    expect(avant - pv(g, "p2")).toBe(moins);
    expect(moins).toBeGreaterThan(0);
  });
  it("Excise the Imperfect : c'est le contrôleur du permanent qui incube", () => {
    let g = debut();
    let c: string, id: string;
    [g, c] = pose(g, "p2", ours("Gros", { manaCost: "{4}", manaValue: 4 }));
    [g, id] = enMain(g, "p1", { ...vraie("Excise the Imperfect"), manaCost: "{0}", manaValue: 0 });
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: id, targets: [carte(c)] }));
    expect(jetons(g, "p1")).toBe(0);
    expect(jeton(g, "p2", "Incubator")[0]!.counters["+1/+1"]).toBe(4);
  });
  it("Brigid, Doun's Mind : X mana d'une même couleur", () => {
    let g = debut();
    let b: string;
    for (let i = 0; i < 3; i++) [g] = pose(g, "p1", ours());
    [g, b] = pose(g, "p1", vraie("Brigid, Clachan's Heart // Brigid, Doun's Mind"));
    g = resoudre(g);
    g = structuredClone(g);
    g.cards[b]!.faceIndex = 1;
    g = act(g, "p1", { type: "activateAbility", cardId: b, index: 0 });
    // Trois Ours et le jeton Kithkin.
    expect(refus(g, "p1", { type: "chooseMana", mana: ["W", "G", "G", "G"] })).not.toBe("accepté");
    g = act(g, "p1", { type: "chooseMana", mana: ["W", "W", "W", "W"] });
    expect(g.players.p1!.manaPool.W).toBe(4);
  });
});

describe("Jetons comptés", () => {
  it("Urabrask's Forge : un jeton X/1, X les marqueurs pétrole", () => {
    let g = debut();
    [g] = pose(g, "p1", vraie("Urabrask's Forge"));
    g = resoudre(nextStepNoBlocks(g));
    const h = g.players.p1!.zones.battlefield.find((id) => g.cards[id]!.isToken)!;
    expect(stats(g, h)).toBe("1/1");
  });
  it("Printlifter Ooze : le jeton, pas la créature retournée, reçoit les marqueurs", () => {
    const p = parsePermanentAbilities(vraie("Printlifter Ooze").oracleText, "Printlifter Ooze", "Creature — Ooze");
    expect(p.triggers[0]!.effects.effects.map((e) => e.type)).toEqual(["token", "counterEvent"]);
  });
  it("Felisa : autant d'Inklings que de marqueurs sur la créature morte", () => {
    let g = debut();
    let c: string;
    [g] = pose(g, "p1", vraie("Felisa, Fang of Silverquill"));
    [g, c] = pose(g, "p1", ours());
    g = marqueurs(g, c, { "+1/+1": 3 });
    g = sort(g, "p1", "Destroy target creature.", { targets: [carte(c)] });
    expect(jetons(g, "p1")).toBe(3);
  });
  it("Tangled Colony : autant de rats que de blessures subies ce tour", () => {
    let g = debut();
    let c: string;
    [g, c] = pose(g, "p1", vraie("Tangled Colony"));
    g = sort(g, "p1", "Essai deals 5 damage to target creature.", { targets: [carte(c)] });
    expect(zone(g, c)).toBe("graveyard");
    expect(jetons(g, "p1")).toBe(5);
  });
  it("Quartzwood Crasher : un seul jeton, de la taille du total des blessures", () => {
    let g = debut();
    let a: string, b: string;
    [g] = pose(g, "p1", vraie("Quartzwood Crasher"));
    const pietine = ours("Rhino", { oracleText: "Trample", keywords: ["Trample"] });
    [g, a] = pose(g, "p1", pietine);
    [g, b] = pose(g, "p1", { ...pietine, power: "3" });
    g = act(versAttaque(g), "p1", attaque(a, b));
    for (let i = 0; i < 4 && jetons(g, "p1") === 0; i++) g = resoudre(nextStepNoBlocks(g));
    const t = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(t.map((id) => stats(g, id))).toEqual(["5/5"]);
  });
  it("Reign of the Pit : la force totale des créatures sacrifiées", () => {
    let g = debut();
    let id: string;
    [g] = pose(g, "p1", ours());
    [g] = pose(g, "p2", COLOSSE);
    [g, id] = enMain(g, "p1", { ...vraie("Reign of the Pit"), manaCost: "{0}", manaValue: 0 });
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: id }));
    const [d] = g.players.p1!.zones.battlefield.filter((x) => g.cards[x]!.isToken);
    expect(stats(g, d!)).toBe("9/9");
  });
  it("Vren : les créatures adverses exilées ce tour, à chaque étape de fin", () => {
    let g = debut();
    let a: string, b: string;
    [g] = pose(g, "p1", vraie("Vren, the Relentless"));
    [g, a] = pose(g, "p2", ours());
    [g, b] = pose(g, "p1", ours());
    g = sort(g, "p1", "Destroy target creature.", { targets: [carte(a)] });
    g = sort(g, "p1", "Exile target creature.", { targets: [carte(b)] });
    expect(zone(g, a)).toBe("exile");
    g = resoudre(act(g, "p1", { type: "nextStep", to: "end" }));
    expect(jetons(g, "p1")).toBe(1);
  });
});

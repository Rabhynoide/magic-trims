import { describe, expect, it } from "vitest";
import type { ManaType } from "../src/mana.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { currentTypeLine } from "../src/reducer-mana.js";
import { looksAtTop } from "../src/statics-zones-de-jeu.js";
import { typeLineHasCreatureType } from "../src/statics-couts.js";
import type { CardData, GameState, ReplacementOption } from "../src/types.js";
import { applyAction, type GameAction } from "./preparation.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame, nextStepNoBlocks } from "./helpers.js";
import lot from "./lots/interdictions-2.json" with { type: "json" };

// Interdictions, lot 2 : « If you can't, … », « each opponent who can't … », « dealt damage this way can't … », restrictions d'attaque et marqueurs retirés, sur les textes Oracle exacts du lot.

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

describe("« If you can't, … » et « … who can't … » (608.2c, 101.3)", () => {
  it("Lord of the Pit : une autre créature est sacrifiée, sinon 7 blessures", () => {
    let g = debut();
    let ourson: string, demon: string;
    [g, demon] = pose(g, "p1", vraie("Lord of the Pit"));
    [g, ourson] = pose(g, "p1", ours());
    const vie = pv(g, "p1");
    g = tourDe(g, "p1", "main1");
    expect([zone(g, ourson), zone(g, demon), pv(g, "p1")]).toEqual(["graveyard", "battlefield", vie]);
    g = tourDe(g, "p1", "main1");
    expect([zone(g, demon), pv(g, "p1")]).toEqual(["battlefield", vie - 7]);
  });
  it("Woebringer Demon : le joueur actif sans créature fait sacrifier le démon", () => {
    let g = debut();
    let demon: string, ourson: string;
    [g, demon] = pose(g, "p1", vraie("Woebringer Demon"));
    [g, ourson] = pose(g, "p2", ours());
    g = tourDe(g, "p2", "main1");
    expect([zone(g, ourson), zone(g, demon)]).toEqual(["graveyard", "battlefield"]);
    g = structuredClone(g);
    g = tourDe(g, "p1", "main1");
    // Son propre entretien : il ne peut sacrifier que le démon lui-même.
    expect(zone(g, demon)).toBe("graveyard");
  });
  it("Liliana, Waker of the Dead : seuls les adversaires à la main vide perdent 3 PV", () => {
    let g = debut(3);
    let lili: string;
    [g, lili] = pose(g, "p1", vraie("Liliana, Waker of the Dead"));
    g = marqueurs(g, lili, { loyalty: 4 });
    for (const id of [...g.players.p2!.zones.hand]) g = act(g, "p2", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    const [v1, v2, v3] = [pv(g, "p1"), pv(g, "p2"), pv(g, "p3")];
    const m3 = main(g, "p3");
    g = act(g, "p1", { type: "activateAbility", cardId: lili, index: 0 });
    g = resoudre(g);
    expect([pv(g, "p1"), pv(g, "p2"), pv(g, "p3")]).toEqual([v1, v2! - 3, v3]);
    expect(main(g, "p3")).toBe(m3 - 1);
  });
  it("Greenbelt Rampager : sans énergie il revient en main et donne {E} ; la troisième fois il reste", () => {
    let g = debut();
    let id: string;
    [g, id] = enMain(g, "p1", vraie("Greenbelt Rampager"));
    for (const attendu of [1, 2]) {
      g = resoudre(lancer(g, id, "G"));
      expect([zone(g, id), g.players.p1!.counters.energy ?? 0]).toEqual(["hand", attendu]);
    }
    g = resoudre(lancer(g, id, "G"));
    expect([zone(g, id), g.players.p1!.counters.energy ?? 0]).toEqual(["battlefield", 0]);
  });
  it("Egon, God of Death : deux cartes exilées du cimetière, sinon sacrifié et une carte piochée", () => {
    let g = debut();
    let egon: string;
    [g, egon] = pose(g, "p1", vraie("Egon, God of Death // Throne of Death"));
    g = auCimetiere(g, "p1", 3);
    g = tourDe(g, "p1", "upkeep");
    expect([zone(g, egon), g.players.p1!.zones.graveyard.length]).toEqual(["battlefield", 1]);
    const m = main(g, "p1");
    g = resoudre(g);
    g = tourDe(g, "p1", "upkeep");
    expect(zone(g, egon)).toBe("graveyard");
    expect(main(g, "p1")).toBeGreaterThan(m);
  });
});

describe("blessures infligées ainsi, régénération, égalités", () => {
  it("Huatli, Warrior Poet : seules les créatures blessées ne bloquent pas", () => {
    let g = debut();
    let hu: string, a: string, b: string, att: string;
    [g, hu] = pose(g, "p1", vraie("Huatli, Warrior Poet"));
    [g, att] = pose(g, "p1", ours("Attaquant"));
    g = marqueurs(g, hu, { loyalty: 5 });
    [g, a] = pose(g, "p2", ours("Blessé", { toughness: "5" }));
    [g, b] = pose(g, "p2", ours("Indemne", { toughness: "5" }));
    g = resoudre(act(g, "p1", { type: "activateAbility", cardId: hu, index: 2, x: 2, targets: [carte(a)] }), { cibles: [[carte(a)]] });
    expect(g.cards[a]!.damage).toBe(2);
    g = act(versAttaque(g), "p1", attaque(att));
    g = act(resoudre(g), "p1", { type: "nextStep", to: "declareBlockers" });
    expect(refus(g, "p2", { type: "declareBlockers", blocks: [{ cardId: a, attackerId: att }] })).not.toBe("accepté");
    expect(refus(g, "p2", { type: "declareBlockers", blocks: [{ cardId: b, attackerId: att }] })).toBe("accepté");
  });
  it("Porphyry Nodes : la plus petite force, au choix du contrôleur à égalité ; sacrifiée quand il n'y a plus de créature", () => {
    let g = debut();
    let nodes: string, a: string, b: string, c: string;
    [g, a] = pose(g, "p1", ours("Petit A", { power: "1" }));
    [g, b] = pose(g, "p2", ours("Petit B", { power: "1" }));
    [g, c] = pose(g, "p2", ours("Gros", { power: "4" }));
    [g, nodes] = pose(g, "p1", vraie("Porphyry Nodes"));
    const vues: string[] = [];
    g = tourDe(g, "p1", "main1", { vues, choix: (_, o) => o.find((x) => x.label.includes("Petit B"))?.id });
    expect(vues.some((v) => /égalité/.test(v))).toBe(true);
    expect([zone(g, a), zone(g, b), zone(g, c)]).toEqual(["battlefield", "graveyard", "battlefield"]);
    g = tourDe(g, "p1", "main1");
    expect(zone(g, a)).toBe("graveyard");
    g = tourDe(g, "p1", "main1");
    expect([zone(g, c), zone(g, nodes)]).toEqual(["graveyard", "graveyard"]);
  });
  it("Kirtar's Wrath : les deux Esprits seulement avec le seuil", () => {
    for (const [cimetiere, esprits] of [[0, 0], [7, 2]] as const) {
      let g = debut();
      let id: string, ourson: string;
      g = auCimetiere(g, "p1", cimetiere);
      [g, ourson] = pose(g, "p2", ours());
      [g, id] = enMain(g, "p1", vraie("Kirtar's Wrath"));
      g = resoudre(lancer(g, id, "WWCCCC"));
      expect([zone(g, ourson), jetons(g, "p1")]).toEqual(["graveyard", esprits]);
    }
  });
});

describe("restrictions d'attaque et enchantements", () => {
  it("Giant Turtle : n'attaque pas deux tours de suite", () => {
    let g = debut();
    let t: string;
    [g, t] = pose(g, "p1", vraie("Giant Turtle"));
    g = act(versAttaque(g), "p1", attaque(t));
    g = tourDe(g, "p1", "main1");
    // Aucune autre créature : le combat est passé, la Tortue ne peut pas être déclarée.
    g = versAttaque(g);
    expect(refus(g, "p1", attaque(t))).not.toBe("accepté");
    g = versAttaque(tourDe(g, "p1", "main1"));
    expect(refus(g, "p1", attaque(t))).toBe("accepté");
  });
  it("Medomai the Ageless : interdite d'attaque pendant un tour supplémentaire", () => {
    let g = debut();
    let m: string;
    [g, m] = pose(g, "p1", vraie("Medomai the Ageless"));
    g = act(versAttaque(g), "p1", attaque(m));
    for (let i = 0; i < 10 && g.turn.step !== "main2"; i++) g = resoudre(nextStepNoBlocks(g));
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p1");
    g = versAttaque(resoudre(act(resoudre(g), "p1", { type: "nextStep", to: "main1" })));
    expect(refus(g, "p1", attaque(m))).not.toBe("accepté");
    g = versAttaque(tourDe(g, "p1", "main1"));
    expect(refus(g, "p1", attaque(m))).toBe("accepté");
  });
  it("Scarred Puma : il lui faut un compagnon d'attaque noir ou vert", () => {
    let g = debut();
    let p: string, vert: string, rouge: string;
    [g, p] = pose(g, "p1", vraie("Scarred Puma"));
    [g, vert] = pose(g, "p1", ours("Vert"));
    [g, rouge] = pose(g, "p1", ours("Rouge", { colors: ["R"], manaCost: "{R}" }));
    g = versAttaque(g);
    expect(refus(g, "p1", attaque(p))).not.toBe("accepté");
    expect(refus(g, "p1", attaque(p, rouge))).not.toBe("accepté");
    expect(refus(g, "p1", attaque(p, vert))).toBe("accepté");
  });
  it("Godhunter Octopus : le défenseur doit contrôler un enchantement", () => {
    let g = debut();
    let o: string;
    [g, o] = pose(g, "p1", vraie("Godhunter Octopus"));
    expect(refus(versAttaque(g), "p1", attaque(o))).not.toBe("accepté");
    [g] = pose(g, "p2", fakeCard("Enchantement", { typeLine: "Enchantment", oracleText: "" }));
    expect(refus(versAttaque(g), "p1", attaque(o))).toBe("accepté");
  });
  it("Eriette of the Charmed Apple : une créature enchantée par mon aura ne m'attaque pas", () => {
    let g = debut();
    let a: string, libre: string, aura: string;
    [g] = pose(g, "p2", vraie("Eriette of the Charmed Apple"));
    [g, a] = pose(g, "p1", ours("Enchantée"));
    [g, libre] = pose(g, "p1", ours("Libre"));
    [g, aura] = pose(g, "p2", fakeCard("Aura", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature" }));
    g = act(g, "p2", { type: "attach", cardId: aura, targetId: a, to: a });
    g = versAttaque(g);
    expect(refus(g, "p1", attaque(a))).not.toBe("accepté");
    expect(refus(g, "p1", attaque(libre))).toBe("accepté");
  });
  it("Fog on the Barrow-Downs remplace les types de créature ; Enchanted River's Grasp engage, retire les marqueurs et les capacités", () => {
    let g = debut();
    let a: string, brume: string, etreinte: string;
    [g, a] = pose(g, "p2", ours("Volant", { oracleText: "Flying" }));
    g = marqueurs(g, a, { "+1/+1": 2, stun: 1 });
    [g, brume] = enMain(g, "p1", vraie("Fog on the Barrow-Downs"));
    g = resoudre(lancer(g, brume, "WCC", { targets: [carte(a)] }));
    const ligne = currentTypeLine(g, g.cards[a]!);
    expect([typeLineHasCreatureType(ligne, "", "Spirit"), typeLineHasCreatureType(ligne, "", "Bear")]).toEqual([true, false]);
    expect(hasKeyword(g, g.cards[a]!, "Flying")).toBe(true);
    [g, etreinte] = enMain(g, "p1", vraie("Enchanted River's Grasp"));
    g = resoudre(lancer(g, etreinte, "UCC", { targets: [carte(a)] }));
    expect([g.cards[a]!.tapped, Object.values(g.cards[a]!.counters).reduce((x, y) => x + y, 0), hasKeyword(g, g.cards[a]!, "Flying")]).toEqual([true, 0, false]);
    expect(zone(g, etreinte)).toBe("battlefield");
  });
});

describe("marqueurs retirés (122.1)", () => {
  it("Heartless Act : jusqu'à trois marqueurs, choisis un par un, avec la possibilité de s'arrêter", () => {
    let g = debut();
    let a: string, id: string;
    [g, a] = pose(g, "p2", ours());
    g = marqueurs(g, a, { "+1/+1": 2, stun: 1 });
    [g, id] = enMain(g, "p1", vraie("Heartless Act"));
    g = lancer(g, id, "BC", { modes: [1], targets: [carte(a)] });
    let n = 0;
    const vues: string[] = [];
    g = resoudre(g, { vues, choix: (quoi, o) => (/marqueur à retirer/.test(quoi) ? (n++ === 0 ? o.find((x) => /\+1\/\+1/.test(x.label))!.id : "fin") : undefined) });
    expect(vues.filter((v) => /marqueur à retirer/.test(v))).toHaveLength(2);
    expect(g.cards[a]!.counters).toMatchObject({ "+1/+1": 1, stun: 1 });
  });
  it("Price of Betrayal peut viser un adversaire et lui retirer ses marqueurs énergie", () => {
    let g = structuredClone(debut());
    g.players.p2!.counters.energy = 4;
    let id: string;
    [g, id] = enMain(g, "p1", vraie("Price of Betrayal"));
    g = resoudre(lancer(g, id, "B", { targets: [joueur("p2")] }), { choix: (_, o) => o.find((x) => x.id === "3")?.id });
    expect(g.players.p2!.counters.energy ?? 0).toBe(1);
  });
  it("Quarry Hauler : pour chaque sorte, en mettre un ou en retirer un", () => {
    let g = debut();
    let a: string, id: string;
    [g, a] = pose(g, "p1", ours());
    g = marqueurs(g, a, { "+1/+1": 1, stun: 1 });
    [g, id] = enMain(g, "p1", vraie("Quarry Hauler"));
    const vues: string[] = [];
    g = resoudre(lancer(g, id, "GCCC"), { cibles: [[carte(a)]], vues, choix: (quoi) => (/étourdissement|stun/i.test(quoi) ? "retirer" : "mettre") });
    expect(vues.filter((v) => /marqueur/.test(v))).toHaveLength(2);
    expect([g.cards[a]!.counters["+1/+1"], g.cards[a]!.counters.stun ?? 0]).toEqual([2, 0]);
  });
  it("Loch Mare : le marqueur du coût, n'importe lequel, vient de la source seulement", () => {
    let g = debut();
    let id: string, autre: string;
    [g, id] = pose(g, "p1", vraie("Loch Mare"));
    [g, autre] = pose(g, "p1", ours());
    g = marqueurs(marqueurs(g, id, { "-1/-1": 1 }), autre, { "+1/+1": 1 });
    g = mana(g, "p1", "UCUC");
    const active = (de: string, kind: string) => ({ type: "activateAbility", cardId: id, index: 0, counters: [{ id: de, kind }] });
    expect(refus(g, "p1", active(autre, "+1/+1"))).not.toBe("accepté");
    const m = main(g, "p1");
    g = resoudre(act(g, "p1", active(id, "-1/-1")));
    expect([main(g, "p1"), g.cards[id]!.counters["-1/-1"] ?? 0, creatureStats(g, g.cards[id]!).power]).toEqual([m + 1, 0, 4]);
    expect(refus(g, "p1", active(id, "-1/-1"))).not.toBe("accepté");
  });
  it("Nazar : rien n'est retiré ni pioché avec moins de trois marqueurs", () => {
    for (const [avant, apres, cartes] of [[2, 2, 0], [4, 1, 3]] as const) {
      let g = debut();
      let n: string;
      [g, n] = pose(g, "p1", vraie("Nazar, the Velvet Fang"));
      g = marqueurs(g, n, { feeding: avant });
      const m = main(g, "p1");
      g = resoudre(act(versAttaque(g), "p1", attaque(n)));
      expect([g.cards[n]!.counters.feeding ?? 0, main(g, "p1") - m]).toEqual([apres, cartes]);
    }
  });
  it("Earthbender Ascension : la capacité réflexe attend le quatrième marqueur, l'initiative comprise", () => {
    for (const [avant, bonus] of [[1, 0], [3, 1]] as const) {
      let g = debut();
      let asc: string, a: string, foret: string;
      [g, asc] = pose(g, "p1", vraie("Earthbender Ascension"));
      [g, a] = pose(g, "p1", ours());
      g.stack = [...g.stack];
      g = resoudre(g, { cibles: [[]] });
      g = marqueurs(g, asc, { quest: avant });
      [g, foret] = enMain(g, "p1", fakeCard("Forest", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0, oracleText: "({T}: Add {G}.)" }));
      g = resoudre(act(g, "p1", { type: "playLand", cardId: foret }), { cibles: [[carte(a)]] });
      expect([g.cards[asc]!.counters.quest, g.cards[a]!.counters["+1/+1"] ?? 0, hasKeyword(g, g.cards[a]!, "Trample")]).toEqual([avant + 1, bonus, bonus === 1]);
    }
  });
  it("Magmasaur : marqueur retiré, ou sacrifié en blessant selon ses marqueurs", () => {
    let g = debut();
    let m: string, a: string;
    [g, m] = pose(g, "p1", vraie("Magmasaur"));
    g = marqueurs(g, m, { "+1/+1": 5 });
    [g, a] = pose(g, "p2", ours("Solide", { toughness: "4" }));
    g = tourDe(g, "p1", "main1", { accepte: true, choix: (_, o) => o.find((x) => /oui|payer|retirer/i.test(x.label))?.id });
    expect([zone(g, m), g.cards[m]!.counters["+1/+1"]]).toEqual(["battlefield", 4]);
    const vie = pv(g, "p2");
    g = tourDe(g, "p1", "main1", { accepte: false, choix: (_, o) => o.find((x) => /non|refus|ne pas/i.test(x.label))?.id });
    expect([zone(g, m), zone(g, a), pv(g, "p2")]).toEqual(["graveyard", "graveyard", vie - 4]);
  });
  it("Plague Boiler : au troisième marqueur, sacrifié puis tout détruit", () => {
    let g = debut();
    let b: string, a: string;
    [g, b] = pose(g, "p1", vraie("Plague Boiler"));
    [g, a] = pose(g, "p2", ours());
    g = marqueurs(g, b, { plague: 2 });
    g = resoudre(act(mana(g, "p1", "CBG"), "p1", { type: "activateAbility", cardId: b, index: 0 }), { choix: (quoi) => (/plague|peste|marqueur/i.test(quoi) ? "mettre" : undefined) });
    expect([zone(g, b), zone(g, a)]).toEqual(["graveyard", "graveyard"]);
  });
  it("Homarid : au quatrième marqueur, tous sont retirés", () => {
    let g = debut();
    let h: string;
    [g, h] = pose(g, "p1", vraie("Homarid"));
    g = marqueurs(g, h, { tide: 3 });
    expect(creatureStats(g, g.cards[h]!).power).toBe(3);
    g = tourDe(g, "p1", "main1");
    expect([g.cards[h]!.counters.tide ?? 0, creatureStats(g, g.cards[h]!).power]).toEqual([0, 2]);
  });
});

describe("coûts et capacités données", () => {
  it("Murderous Betrayal : la moitié des PV, arrondie au supérieur, à l'activation", () => {
    let g = debut();
    let mb: string, a: string;
    [g, mb] = pose(g, "p1", vraie("Murderous Betrayal"));
    [g, a] = pose(g, "p2", ours());
    g = structuredClone(g);
    g.players.p1!.life = 15;
    g = act(mana(g, "p1", "BB"), "p1", { type: "activateAbility", cardId: mb, index: 0, targets: [carte(a)] });
    expect(pv(g, "p1")).toBe(7);
    expect(zone(resoudre(g), a)).toBe("graveyard");
  });
  it("Zombie Assassin : deux cartes du cimetière et lui-même exilés pour le coût", () => {
    let g = debut();
    let z: string, a: string;
    [g, z] = pose(g, "p1", vraie("Zombie Assassin"));
    [g, a] = pose(g, "p2", ours());
    g = auCimetiere(g, "p1", 2);
    const exile = [...g.players.p1!.zones.graveyard];
    const active = { type: "activateAbility", cardId: z, index: 0, targets: [carte(a)], exile };
    g = resoudre(act(g, "p1", active));
    expect([zone(g, z), zone(g, a), ...exile.map((x) => zone(g, x))]).toEqual(["exile", "graveyard", "exile", "exile"]);
  });
  it("Mageta the Lion : toutes les créatures sauf elle", () => {
    let g = debut();
    let m: string, a: string, b: string;
    [g, m] = pose(g, "p1", vraie("Mageta the Lion"));
    [g, a] = pose(g, "p1", ours());
    [g, b] = pose(g, "p2", ours());
    g = resoudre(act(mana(g, "p1", "WWCC"), "p1", { type: "activateAbility", cardId: m, index: 0, discard: g.players.p1!.zones.hand.slice(0, 2) }));
    expect([zone(g, m), zone(g, a), zone(g, b)]).toEqual(["battlefield", "graveyard", "graveyard"]);
  });
  it("Dire Blunderbuss : une seule capacité, l'équipement n'est pas sacrifiable, les blessures viennent de la créature", () => {
    let g = debut();
    let bl: string, a: string, art: string, b: string;
    const verso = vraie("Dire Flail // Dire Blunderbuss").faces![1]!;
    [g, bl] = pose(g, "p1", fakeCard("Dire Blunderbuss", { typeLine: verso.typeLine, oracleText: verso.oracleText }));
    [g, a] = pose(g, "p1", ours());
    [g, b] = pose(g, "p2", ours("Cible", { toughness: "6" }));
    g = act(g, "p1", { type: "attach", cardId: bl, targetId: a, to: a });
    expect(() => resoudre(act(versAttaque(g), "p1", attaque(a)))).toThrow(/artefact que tu contrôles à sacrifier/);
    [g, art] = pose(g, "p1", fakeCard("Bibelot", { typeLine: "Artifact", oracleText: "" }));
    g = act(versAttaque(g), "p1", attaque(a));
    g = resoudre(g, { cibles: [[carte(b)]], sacrifie: art });
    // 2 + 3 : la force de la créature équipée.
    expect([zone(g, art), zone(g, bl), g.cards[b]!.damage]).toEqual(["graveyard", "battlefield", 5]);
  });
  it("une capacité donnée à la créature équipée ne se déclenche qu'une fois (603.2)", () => {
    let g = debut();
    let eq: string, a: string;
    [g, eq] = pose(g, "p1", fakeCard("Fouet", { typeLine: "Artifact — Equipment", oracleText: 'Equipped creature gets +2/+0 and has "Whenever this creature attacks, you gain 1 life."' }));
    [g, a] = pose(g, "p1", ours());
    g = act(g, "p1", { type: "attach", cardId: eq, targetId: a, to: a });
    const vie = pv(g, "p1");
    g = resoudre(act(versAttaque(g), "p1", attaque(a)));
    expect(pv(g, "p1")).toBe(vie + 1);
  });
  it("Glowcap Lantern : la carte du dessus est vue par le contrôleur de la créature équipée", () => {
    let g = debut();
    let eq: string, a: string;
    [g, eq] = pose(g, "p1", fakeCard("Lanterne", { typeLine: "Artifact — Equipment", oracleText: 'Equipped creature has "You may look at the top card of your library any time" and "Whenever this creature attacks, it explores."' }));
    [g, a] = pose(g, "p1", ours());
    expect(looksAtTop(g, "p1")).toBe(false);
    g = act(g, "p1", { type: "attach", cardId: eq, targetId: a, to: a });
    expect([looksAtTop(g, "p1"), looksAtTop(g, "p2")]).toEqual([true, false]);
  });
});

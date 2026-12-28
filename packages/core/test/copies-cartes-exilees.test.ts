import { describe, expect, it } from "vitest";
import { creatureStats } from "../src/combat.js";
import { currentTypeLine } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import type { GameAction } from "./preparation.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import { act, creature, inHand as enMain, mana, put as enJeu, refuse, toMain } from "./argentum-helpers.js";
import lot from "./lots/copies-cartes-1.json" with { type: "json" };

// Copies de cartes exilées (707.12, 607.2a), permanents qui deviennent des copies (707.2) et jetons copies : exécution, sur les textes Oracle exacts du lot.

function vraie(name: string): CardData {
  const c = (lot.cartes as unknown as { carte: CardData }[]).find((x) => x.carte.name === name || x.carte.name.startsWith(`${name} //`));
  if (!c) throw new Error(`Carte absente : ${name}`);
  return c.carte;
}
/** Cartes de main déjà remplacées par une carte du test. */
let prises = new Set<string>();
const partie = () => ((prises = new Set()), toMain(newTestGame(2)));
const libre = (g: GameState, pid: string) => g.players[pid]!.zones.hand.findIndex((id) => !prises.has(id));
const inHand = (g: GameState, pid: string, c: CardData): [GameState, string] => {
  const r = enMain(g, pid, c, libre(g, pid));
  prises.add(r[1]);
  return r;
};
const put = (g: GameState, pid: string, c: CardData): [GameState, string] => enJeu(g, pid, c, libre(g, pid));
const finTour = (g: GameState) => endTurn(g, g.turn.activePlayerId);
const cible = (id: string) => ({ kind: "card" as const, id });
const nom = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;
const pt = (g: GameState, id: string) => { const s = creatureStats(g, g.cards[id]!); return `${s.power}/${s.toughness}`; };
const jetons = (g: GameState, pid = "p1") => g.players[pid]!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.isToken);
const vie = (n: number, mv: number, typeLine = "Instant") => fakeCard(`Vie ${n}`, { typeLine, manaCost: mv ? `{${mv}}` : "", manaValue: mv, oracleText: `You gain ${n} life.` });

interface Reponses { choix?: (question: string, options: { id: string; label: string }[]) => string | undefined; cartes?: string[]; cibles?: string[]; accepter?: boolean }
/** Résout la pile jusqu'à ce qu'elle soit vide ou qu'une copie soit à lancer. */
function regler(g: GameState, r: Reponses = {}): GameState {
  for (let i = 0; i < 120; i++) {
    g = keepTriggerOrder(g);
    if (g.replacementChoice) {
      const q = g.replacementChoice;
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: r.choix?.(q.what, q.options) ?? q.recommended ?? q.options[0]!.id });
      continue;
    }
    if (g.pendingCast) return g;
    if (g.stack.length === 0) return g;
    const pile = g.stack.map((id) => g.cards[id]!);
    const choix = pile.find((c) => c.cardChoice);
    const vise = pile.find((c) => c.ability?.needsTargets);
    const attente = pile.find((c) => c.ability?.awaitingDecision);
    if (choix) g = act(g, choix.cardChoice!.playerId ?? choix.controllerId, { type: "chooseCards", cardId: choix.instanceId, cardIds: r.cartes ?? [] });
    else if (vise) g = act(g, vise.controllerId, { type: "chooseTargets", cardId: vise.instanceId, targets: (r.cibles ?? []).map(cible) });
    else if (attente) g = act(g, attente.controllerId, { type: "decideOptional", cardId: attente.instanceId, accept: r.accepter ?? true });
    else g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}
const lancer = (g: GameState, id: string, plus: object = {}) => act(g, "p1", { type: "castSpell", cardId: id, ...plus } as GameAction);
const activer = (g: GameState, cardId: string, index: number, plus: object = {}) => act(g, "p1", { type: "activateAbility", cardId, index, ...plus } as GameAction);

describe("Empreinte et copie lancée (707.12)", () => {
  function avecSceptre(): [GameState, string, string] {
    let g = partie();
    let sceptre: string, soin: string;
    [g, soin] = inHand(g, "p1", vie(3, 2));
    [g] = inHand(g, "p1", vie(9, 5));
    [g, sceptre] = inHand(g, "p1", vraie("Isochron Scepter"));
    g = regler(lancer(mana(g, "p1", "CC"), sceptre), { cartes: [soin] });
    return [g, sceptre, soin];
  }
  it("Isochron Scepter : exile un éphémère de valeur 2 ou moins, puis la copie se lance gratuitement et la carte reste exilée", () => {
    let [g, sceptre, soin] = avecSceptre();
    expect(g.cards[soin]!.zone).toBe("exile");
    g = regler(activer(mana(g, "p1", "CC"), sceptre, 0));
    const copie = g.pendingCast!.cardId;
    expect(copie).not.toBe(soin);
    const avant = g.players.p1!.life;
    g = regler(lancer(g, copie));
    expect(g.players.p1!.life).toBe(avant + 3);
    expect(g.cards[soin]!.zone).toBe("exile");
    expect(g.players.p1!.zones.graveyard.some((id) => g.cards[id]?.isToken)).toBe(false);
  });
  it("Isochron Scepter : on peut renoncer à lancer la copie", () => {
    let [g, sceptre] = avecSceptre();
    g = regler(activer(mana(g, "p1", "CC"), sceptre, 0));
    const avant = g.players.p1!.life;
    g = act(g, "p1", { type: "declineCast", cardId: g.pendingCast!.cardId });
    expect(regler(g).players.p1!.life).toBe(avant);
  });
  it("Isochron Scepter : revenu sur le champ de bataille, c'est un nouvel objet sans carte liée (400.7, 607.2a)", () => {
    let [g, sceptre] = avecSceptre();
    g = act(g, "p1", { type: "moveCard", cardId: sceptre, to: "hand" });
    g = regler(lancer(mana(g, "p1", "CC"), sceptre), { cartes: [] });
        g = regler(activer(mana(g, "p1", "CC"), sceptre, 0));
    expect(g.cards[sceptre]!.tapped).toBe(true);
    expect(g.pendingCast).toBeUndefined();
  });
  it("Panoptic Mirror : la carte exilée a pour valeur de mana le X payé", () => {
    let g = partie();
    let miroir: string, trois: string, deux: string;
    [g, miroir] = put(g, "p1", vraie("Panoptic Mirror"));
    [g, deux] = inHand(g, "p1", vie(2, 2, "Sorcery"));
    [g, trois] = inHand(g, "p1", vie(3, 3, "Sorcery"));
    g = activer(mana(g, "p1", "CCC"), miroir, 0, { x: 3 });
    expect(() => regler(g, { cartes: [deux] })).toThrow(/proposées/);
    g = regler(g, { cartes: [trois] });
    expect([g.cards[trois]!.zone, g.cards[deux]!.zone]).toEqual(["exile", "hand"]);
  });
  it("Elite Arcanist : X est imposé par la valeur de mana de la carte exilée (107.3)", () => {
    let g = partie();
    let mage: string, soin: string;
    [g, soin] = inHand(g, "p1", vie(4, 3));
    [g, mage] = inHand(g, "p1", vraie("Elite Arcanist"));
    g = regler(lancer(mana(g, "p1", "CCCU"), mage), { cartes: [soin] });
    g = finTour(finTour(g));
    g = toMain(g);
    refuse(mana(g, "p1", "CC"), "p1", { type: "activateAbility", cardId: mage, index: 0 } as GameAction);
    g = regler(activer(mana(g, "p1", "CCC"), mage, 0));
    expect(g.pendingCast).toBeDefined();
  });
  it("Mnemonic Deluge : trois copies à lancer, l'une après l'autre", () => {
    let g = partie();
    let deluge: string, soin: string;
    [g, soin] = put(g, "p1", vie(2, 1));
    g = act(g, "p1", { type: "moveCard", cardId: soin, to: "graveyard" });
    [g, deluge] = inHand(g, "p1", vraie("Mnemonic Deluge"));
    const avant = g.players.p1!.life;
    g = regler(lancer(mana(g, "p1", "CCCCCCUUU"), deluge, { targets: [cible(soin)] }));
    let n = 0;
    while (g.pendingCast && n < 5) { n++; g = lancer(g, g.pendingCast.cardId); }
    g = regler(g);
    expect(n).toBe(3);
    expect(g.players.p1!.life).toBe(avant + 6);
  });
  it("Reversal of Fortune : la copie vient de la main révélée, la carte n'en bouge pas", () => {
    let g = partie();
    let sort: string, adverse: string;
    [g, adverse] = inHand(g, "p2", vie(5, 6));
    [g, sort] = inHand(g, "p1", vraie("Reversal of Fortune"));
    g = regler(lancer(mana(g, "p1", "CCCCRR"), sort, { targets: [{ kind: "player", id: "p2" }] }));
    const avant = g.players.p1!.life;
    g = regler(lancer(g, g.pendingCast!.cardId));
    expect(g.players.p1!.life).toBe(avant + 5);
    expect(g.cards[adverse]!.zone).toBe("hand");
  });
  it("Eye of the Storm : le joueur qui lance une carte copie toutes les cartes exilées ; ses copies ne redéclenchent rien", () => {
    let g = partie();
    let a: string, b: string;
    [g] = put(g, "p2", vraie("Eye of the Storm"));
    [g, a] = inHand(g, "p1", vie(1, 0));
    [g, b] = inHand(g, "p1", vie(10, 0));
    const avant = g.players.p1!.life;
    const tout = (g0: GameState) => { let x = regler(g0); for (let i = 0; i < 6 && x.pendingCast; i++) x = regler(act(x, x.pendingCast.playerId, { type: "castSpell", cardId: x.pendingCast.cardId } as GameAction)); return x; };
    g = tout(lancer(g, a));
    expect(g.cards[a]!.zone).toBe("exile");
    expect(g.players.p1!.life).toBe(avant + 1);
    g = tout(lancer(g, b));
    expect(g.stack).toHaveLength(0);
    expect(g.players.p1!.life).toBe(avant + 12);
  });
});

describe("Devenir une copie (707.2)", () => {
  it("Mirrorweave : toutes les autres créatures, jusqu'à la fin du tour", () => {
    let g = partie();
    let modele: string, a: string, b: string, sort: string;
    [g, modele] = put(g, "p1", creature("Modèle", 5, 6));
    [g, a] = put(g, "p1", creature("A", 1, 1));
    [g, b] = put(g, "p2", creature("B", 2, 2));
    [g, sort] = inHand(g, "p1", vraie("Mirrorweave"));
    g = regler(lancer(mana(g, "p1", "CCUU"), sort, { targets: [cible(modele)] }));
    expect([a, b].map((id) => `${nom(g, id)} ${pt(g, id)}`)).toEqual(["Modèle 5/6", "Modèle 5/6"]);
    g = finTour(g);
    expect([a, b].map((id) => `${nom(g, id)} ${pt(g, id)}`)).toEqual(["A 1/1", "B 2/2"]);
  });
  it("Mirrorform : mes permanents non-terrains, sans durée ; les terrains et ceux de l'adversaire restent", () => {
    let g = partie();
    let modele: string, a: string, t: string, adverse: string, sort: string;
    [g, modele] = put(g, "p2", creature("Modèle", 5, 6));
    [g, adverse] = put(g, "p2", creature("Adverse", 1, 1));
    [g, a] = put(g, "p1", fakeCard("Babiole", { typeLine: "Artifact", oracleText: "" }));
    [g, t] = put(g, "p1", fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" }));
    [g, sort] = inHand(g, "p1", vraie("Mirrorform"));
    g = finTour(finTour(regler(lancer(mana(g, "p1", "CCCCUU"), sort, { targets: [cible(modele)] }))));
    expect([a, t, adverse].map((id) => nom(g, id))).toEqual(["Modèle", "Forest", "Adverse"]);
  });
  it("Absorb Identity : copie la créature renvoyée en main, telle qu'elle était (608.2h) ; facultatif", () => {
    for (const oui of [true, false]) {
      let g = partie();
      let modele: string, change: string, sort: string;
      [g, modele] = put(g, "p2", creature("Modèle", 5, 6));
      [g, change] = put(g, "p1", creature("Mue", 1, 1, { typeLine: "Creature — Shapeshifter" }));
      [g, sort] = inHand(g, "p1", vraie("Absorb Identity"));
      g = regler(lancer(mana(g, "p1", "CU"), sort, { targets: [cible(modele)] }), { choix: () => (oui ? "yes" : "no") });
      expect(g.cards[modele]!.zone).toBe("hand");
      expect(nom(g, change)).toBe(oui ? "Modèle" : "Mue");
    }
  });
  it("Cytoshape : le modèle est choisi à la résolution, non légendaire", () => {
    let g = partie();
    let a: string, sort: string, modele: string;
    [g, a] = put(g, "p1", creature("A", 1, 1));
    [g, modele] = put(g, "p2", creature("Modèle", 3, 3));
    [g] = put(g, "p2", creature("Légende", 9, 9, { typeLine: "Legendary Creature — God" }));
    [g, sort] = inHand(g, "p1", vraie("Cytoshape"));
    let vus: string[] = [];
    g = regler(lancer(mana(g, "p1", "CGU"), sort, { targets: [cible(a)] }), { choix: (_, o) => ((vus = o.map((x) => x.label)), modele) });
    expect(vus).not.toContain("Légende");
    expect(nom(g, a)).toBe("Modèle");
  });
  it("Permeating Mass : la créature blessée devient une copie de la Masse, pour de bon", () => {
    let g = partie();
    let masse: string, bloqueur: string;
    [g, masse] = put(g, "p1", vraie("Permeating Mass"));
    [g, bloqueur] = put(g, "p2", creature("Mur", 0, 8));
    g = act(act(g, "p1", { type: "nextStep", to: "declareAttackers" }), "p1", { type: "declareAttackers", attackers: [{ cardId: masse, defender: "p2" }] });
    g = act(regler(g), "p1", { type: "nextStep" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: bloqueur, attackerId: masse }] });
    for (let i = 0; i < 6 && g.turn.step !== "main2"; i++) g = regler(act(regler(g), "p1", { type: "nextStep" }));
    expect(nom(g, bloqueur)).toBe("Permeating Mass");
  });
  it("The Ever-Changing 'Dane : copie la créature sacrifiée et garde sa capacité", () => {
    let g = partie();
    let dane: string, a: string, b: string;
    [g, dane] = put(g, "p1", vraie("The Ever-Changing 'Dane"));
    [g, a] = put(g, "p1", creature("A", 4, 1));
    [g, b] = put(g, "p1", creature("B", 2, 7));
    g = regler(activer(mana(g, "p1", "C"), dane, 0, { sacrifice: a }));
    expect(`${nom(g, dane)} ${pt(g, dane)}`).toBe("A 4/1");
    g = regler(activer(mana(g, "p1", "C"), dane, 0, { sacrifice: b }));
    expect(`${nom(g, dane)} ${pt(g, dane)}`).toBe("B 2/7");
  });
});

describe("Jetons copies : une copie par objet désigné", () => {
  it("Twinflame : un jeton par cible, avec la célérité, exilés à la fin du tour", () => {
    let g = partie();
    let a: string, b: string, sort: string;
    [g, a] = put(g, "p1", creature("A", 1, 1));
    [g, b] = put(g, "p1", creature("B", 2, 2));
    [g, sort] = inHand(g, "p1", vraie("Twinflame"));
    g = regler(lancer(mana(g, "p1", "CCCCRR"), sort, { targets: [cible(a), cible(b)] }));
    expect(jetons(g).map((c) => nom(g, c.instanceId)).sort()).toEqual(["A", "B"]);
    for (let i = 0; i < 12 && g.turn.step !== "end"; i++) g = act(regler(g), "p1", { type: "nextStep" });
    expect(jetons(regler(g))).toHaveLength(0);
  });
  it("Doppelgang : X = 2, deux jetons de chacune des deux cibles", () => {
    let g = partie();
    let a: string, b: string, sort: string;
    [g, a] = put(g, "p2", creature("A", 1, 1));
    [g, b] = put(g, "p1", creature("B", 2, 2));
    [g, sort] = inHand(g, "p1", vraie("Doppelgang"));
    g = regler(lancer(mana(g, "p1", "CCCCCCGU"), sort, { x: 2, targets: [cible(a), cible(b)] }));
    expect(jetons(g).map((c) => nom(g, c.instanceId)).sort()).toEqual(["A", "A", "B", "B"]);
  });
  it("Faerie Artisans : un seul jeton gardé, celui de la dernière créature arrivée", () => {
    let g = partie();
    [g] = put(g, "p1", vraie("Faerie Artisans"));
    g = toMain(finTour(g));
    for (const n of ["A", "B"]) {
      let id: string;
      [g, id] = inHand(g, "p2", creature(n, 2, 2, { manaCost: "", manaValue: 0 }));
      g = regler(act(g, "p2", { type: "castSpell", cardId: id } as GameAction));
    }
    expect(jetons(g).map((c) => nom(g, c.instanceId))).toEqual(["B"]);
    expect(currentTypeLine(g, jetons(g)[0]!)).toMatch(/Artifact/);
  });
  it("Osgir : la carte exilée pour le coût a la valeur de mana X", () => {
    let g = partie();
    let osgir: string, deux: string, trois: string;
    [g, osgir] = put(g, "p1", vraie("Osgir, the Reconstructor"));
    [g, deux] = put(g, "p1", fakeCard("Deux", { typeLine: "Artifact", manaCost: "{2}", manaValue: 2, oracleText: "" }));
    [g, trois] = put(g, "p1", fakeCard("Trois", { typeLine: "Artifact", manaCost: "{3}", manaValue: 3, oracleText: "" }));
    for (const id of [deux, trois]) g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard" });
    g = mana(g, "p1", "CC");
    refuse(g, "p1", { type: "activateAbility", cardId: osgir, index: 1, x: 2, exile: [trois] } as GameAction);
    g = regler(activer(g, osgir, 1, { x: 2, exile: [deux] }));
    expect(jetons(g).map((c) => nom(g, c.instanceId))).toEqual(["Deux", "Deux"]);
  });
  it("Myrkul : le jeton n'est plus qu'un enchantement", () => {
    let g = partie();
    let ours: string, sort: string;
    [g] = put(g, "p1", vraie("Myrkul, Lord of Bones"));
    [g, ours] = put(g, "p1", creature("Ours", 2, 2, { typeLine: "Creature — Bear" }));
    [g, sort] = inHand(g, "p1", fakeCard("Mort", { typeLine: "Instant", manaCost: "", manaValue: 0, oracleText: "Destroy target creature." }));
    g = regler(lancer(g, sort, { targets: [cible(ours)] }));
    expect(g.cards[ours]!.zone).toBe("exile");
    expect(jetons(g).map((c) => currentTypeLine(g, c))).toEqual(["Enchantment"]);
  });
  it("Arcane Artisan : un seul joueur ciblé, c'est lui qui crée le jeton, et seulement pour une carte de créature", () => {
    for (const estCreature of [true, false]) {
      let g = partie();
      let mage: string, carte: string;
      [g, mage] = put(g, "p1", vraie("Arcane Artisan"));
      [g, carte] = inHand(g, "p2", estCreature ? creature("Colosse", 9, 9) : vie(1, 1));
      g = regler(activer(mana(g, "p1", "CCU"), mage, 0, { targets: [{ kind: "player", id: "p2" }] }), { cartes: [carte] });
      expect(g.cards[carte]!.zone).toBe("exile");
      expect(jetons(g, "p2").map((c) => nom(g, c.instanceId))).toEqual(estCreature ? ["Colosse"] : []);
    }
  });
});

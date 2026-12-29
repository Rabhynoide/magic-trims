// Déclencheurs de lancement, lot 1 : comportement en jeu des cas délicats (textes Oracle exacts : test/lots/lancement-1.json).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword, canBlock } from "../src/combat.js";
import { parseSpellEffects, type Target } from "../src/effects.js";

import { matchesPermanent } from "../src/effects-match.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import lot from "./lots/lancement-1.json" with { type: "json" };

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

describe("enchantements endormis (603.4)", () => {
  it("Opal Champion devient une créature 3/3, et n'est plus un enchantement : le sort suivant ne fait rien", () => {
    let g = partie(), opale;
    [g, opale] = pose(g, vraie("Opal Champion"), "p2");
    [g] = lance(g, creature("Ourson"));
    expect(stats(g, opale)).toBe("3/3");
    expect(hasKeyword(g, g.cards[opale]!, "first strike")).toBe(true);
    const pile = annonce(g, creature("Ourson 2"))[0].stack.length;
    expect(pile).toBe(1);
  });
  it("Opal Titan a la protection contre les couleurs du sort ; Veiled Sentry sa valeur de mana", () => {
    let g = partie(), titan, sentinelle;
    [g, titan] = pose(g, vraie("Opal Titan"), "p2");
    [g, sentinelle] = pose(g, vraie("Veiled Sentry"), "p2");
    [g] = lance(g, creature("Ours vert", ["G"], { manaCost: "{3}{G}", manaValue: 4 }));
    expect(stats(g, titan)).toBe("4/4");
    expect(stats(g, sentinelle)).toBe("4/4");
    let r = essaieCible(g, titan, "G");
    expect(r).toBe(false);
    r = essaieCible(g, titan, "R");
    expect(r).toBe(true);
  });
});
/** Un éphémère de cette couleur peut-il cibler ce permanent ? */
function essaieCible(g: GameState, id: string, couleur: string): boolean {
  let k: string;
  [g, k] = pose(g, ephemere("Trait", "Trait deals 1 damage to target creature.", { manaCost: `{${couleur}}`, colors: [couleur] }), "p1", "hand");
  return essaie(g, "p1", { type: "castSpell", cardId: k, targets: surCarte(id) }).ok;
}

describe("le sort de l'événement", () => {
  it("Judith : le sort gagne contact mortel et lien de vie", () => {
    let g = partie(), judith, gros;
    [g, judith] = pose(g, vraie("Judith, Carnage Connoisseur"));
    [g, gros] = pose(g, creature("Géant", [], { power: "7", toughness: "7" }), "p2");
    const avant = vie(g, "p1");
    let choisi = false;
    [g] = lance(g, ephemere("Étincelle", "Étincelle deals 2 damage to target creature."), "p1", surCarte(gros), { choix: (_q, o) => { choisi = true; return o[0]!.id; } });
    void judith; void choisi;
    expect(zone(g, gros)).toBe("graveyard");
    expect(vie(g, "p1")).toBe(avant + 2);
  });
  it("Counterbalance ne contrecarre que si les valeurs de mana sont égales", () => {
    for (const [mv, fin] of [[1, "graveyard"], [3, "battlefield"]] as const) {
      let g = partie(), ours;
      [g] = pose(g, vraie("Counterbalance"), "p2");
      [g] = dessus(g, ephemere("Dessus", "Draw a card.", { manaValue: mv }), "p2");
      [g, ours] = lance(g, creature("Ourson", [], { manaCost: "{G}", manaValue: 1 }));
      expect(zone(g, ours)).toBe(fin);
      expect(main(g, "p2")).toBe(main(partie(), "p2") - 2);
    }
  });
  it("Swindler's Scheme contrecarre le sort, et l'adversaire peut lancer la carte révélée", () => {
    let g = partie(), ours;
    [g] = pose(g, vraie("Swindler's Scheme"), "p2");
    [g] = dessus(g, creature("Révélée"), "p2");
    [g, ours] = lance(g, creature("Ourson"));
    expect(zone(g, ours)).toBe("graveyard");
    expect(g.pendingCast?.playerId).toBe("p1");
    const offerte = g.pendingCast!.cardId;
    expect(cardNom(g, g.cards[offerte]!)).toBe("Révélée");
    g = resous(act(g, "p1", { type: "castSpell", cardId: offerte, targets: [] } as GameAction));
    expect(zone(g, offerte)).toBe("battlefield");
    expect(g.cards[offerte]!.controllerId).toBe("p1");
  });
  it("Dovescape : contrecarré, son lanceur crée autant d'Oiseaux que la valeur de mana", () => {
    let g = partie(), sort;
    [g] = pose(g, vraie("Dovescape"), "p2");
    [g, sort] = lance(g, ephemere("Gros sort", "Draw a card.", { manaCost: "{2}{R}", manaValue: 3 }));
    expect(zone(g, sort)).toBe("graveyard");
    expect(jetons(g, "p1", /Bird|Oiseau/).length).toBe(3);
  });
  it("Captured by the Consulate détourne le sort vers la créature enchantée", () => {
    let g = partie(), aura, a, b;
    [g, a] = pose(g, creature("Captive"), "p1");
    [g, b] = pose(g, creature("Visée"), "p2");
    [g, aura] = pose(g, vraie("Captured by the Consulate"), "p2");
    g = structuredClone(g);
    g.cards[aura]!.attachedTo = a;
    g.cards[a]!.attachments = [aura];
    [g] = lance(g, ephemere("Étincelle", "Étincelle deals 2 damage to target creature."), "p1", surCarte(b));
    expect(zone(g, a)).toBe("graveyard");
    expect(zone(g, b)).toBe("battlefield");
  });
  it("Speedball : +2/+2, puis son contrôleur peut changer la cible", () => {
    let g = partie(), balle, autre, sort;
    [g, balle] = pose(g, vraie("Speedball, New Warrior"), "p2");
    [g, autre] = pose(g, creature("Autre"), "p1");
    [g, sort] = annonce(g, ephemere("Étincelle", "Étincelle deals 2 damage to target creature."), "p1", surCarte(balle));
    // La capacité seule se résout.
    for (let i = 0; i < 6 && g.stack.length > 1; i++) g = act(keepTriggerOrder(g), g.priority!.playerId, { type: "passPriority" });
    expect(stats(g, balle)).toBe("4/4");
    expect(g.cards[sort]!.newTargets).toBe(true);
    expect(g.cards[sort]!.retargetBy).toBe("p2");
    void autre;
  });
  it("Loki prend la créature ciblée, dégagée et avec la célérité pendant son tour", () => {
    let g = partie(), vise;
    [g] = pose(g, vraie("Loki, God of Lies"));
    [g, vise] = pose(g, creature("Visée"), "p2");
    g = structuredClone(g);
    g.cards[vise]!.tapped = true;
    [g] = lance(g, ephemere("Croissance", "Target creature gets +1/+1 until end of turn."), "p1", surCarte(vise));
    expect(g.cards[vise]!.controllerId).toBe("p1");
    expect(g.cards[vise]!.tapped).toBe(false);
    expect(hasKeyword(g, g.cards[vise]!, "haste")).toBe(true);
    expect(stats(g, vise)).toBe("3/3");
  });
  it("Lux Artillery et Bloodlord of Vaasgoth : les mots-clés donnés au sort mettent leurs marqueurs à l'arrivée", () => {
    let g = partie(), robot, vampire;
    [g] = pose(g, vraie("Lux Artillery"));
    [g] = pose(g, vraie("Bloodlord of Vaasgoth"));
    [g, robot] = lance(g, creature("Robot", ["W", "U"], { typeLine: "Artifact Creature — Robot", manaCost: "{W}{U}", manaValue: 2 }));
    expect(marqueurs(g, robot, "+1/+1")).toBe(2);
    [g] = lance(g, ephemere("Trait", "Trait deals 1 damage to target player."), "p1", surJoueur("p2"));
    [g, vampire] = lance(g, creature("Vampire", ["B"], { typeLine: "Creature — Vampire", manaCost: "{B}", manaValue: 1 }));
    expect(marqueurs(g, vampire, "+1/+1")).toBe(3);
  });
  it("Possibility Storm : le sort est exilé, un autre du même type peut être lancé", () => {
    let g = partie();
    const enBibliotheque = (nom: string) => g.players.p1!.zones.library.filter((id) => cardNom(g, g.cards[id]!) === nom).length;
    [g] = pose(g, vraie("Possibility Storm"));
    [g] = dessus(g, creature("Remplaçante"));
    [g] = dessus(g, ephemere("Passée"));
    [g] = lance(g, creature("Ourson"));
    expect(enBibliotheque("Ourson")).toBe(1);
    expect(enBibliotheque("Passée")).toBe(1);
    const autre = g.pendingCast!.cardId;
    expect(cardNom(g, g.cards[autre]!)).toBe("Remplaçante");
    // Lancée depuis l'exil : la capacité ne se redéclenche pas.
    g = resous(act(g, "p1", { type: "castSpell", cardId: autre, targets: [] } as GameAction));
    expect(zone(g, autre)).toBe("battlefield");
  });
  it("Lady Loki : blessures selon l'écart des valeurs de mana", () => {
    let g = partie(), sort;
    [g] = pose(g, vraie("Lady Loki, Agent of Chaos"));
    [g] = dessus(g, creature("Trouvée", [], { manaCost: "{4}", manaValue: 4 }));
    [g] = dessus(g, terrain("Forest", "Basic Land — Forest"));
    const avant = vie(g, "p2");
    [g, sort] = lance(g, ephemere("Petit sort"));
    expect(zone(g, sort)).toBe("exile");
    expect(vie(g, "p2")).toBe(avant - 3);
    expect(cardNom(g, g.cards[g.pendingCast!.cardId]!)).toBe("Trouvée");
  });
});

describe("exilé en se résolvant (614.1a)", () => {
  it("Lilah : le sort multicolore est comploté, contrecarré il va au cimetière", () => {
    let g = partie(), sort;
    [g] = pose(g, vraie("Lilah, Undefeated Slickshot"));
    [g, sort] = lance(g, ephemere("Duo", "You gain 1 life.", { manaCost: "{U}{R}", manaValue: 2, colors: ["U", "R"] }));
    expect(zone(g, sort)).toBe("exile");
    expect(g.cards[sort]!.castPermission?.plotted).toBe(true);
    [g, sort] = lance(g, ephemere("Mono"));
    expect(zone(g, sort)).toBe("graveyard");
  });
  it("Goliath Daydreamer : marqueur « dream », relancé gratuitement en attaquant", () => {
    let g = partie(), geant, sort;
    [g, geant] = pose(g, vraie("Goliath Daydreamer"));
    [g, sort] = lance(g, ephemere("Rêve", "You gain 5 life."));
    expect(zone(g, sort)).toBe("exile");
    expect(marqueurs(g, sort, "dream")).toBe(1);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = resous(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: geant, defender: "p2" }] }));
    expect(g.pendingCast?.playerId ?? g.freeCast?.playerId).toBe("p1");
  });
  it("Gandalf of the Secret Fire : seulement pendant le tour d'un adversaire, avec trois marqueurs temps et la suspension", () => {
    let g = partie(), sort;
    [g] = pose(g, vraie("Gandalf of the Secret Fire"), "p2");
    [g, sort] = lance(g, ephemere("Éclair"), "p2");
    expect(zone(g, sort)).toBe("exile");
    expect(marqueurs(g, sort, "time")).toBe(3);
    g = resous(endTurn(g, "p1"));
    expect(marqueurs(g, sort, "time")).toBe(2);
  });
});

describe("compteurs et ordre", () => {
  it("Nullstone Gargoyle ne contrecarre que le premier sort non-créature du tour, de n'importe quel joueur", () => {
    let g = partie(), a, b;
    [g] = pose(g, vraie("Nullstone Gargoyle"));
    [g] = lance(g, creature("Ourson"));
    const avant = vie(g, "p1");
    [g, a] = lance(g, ephemere("Premier"));
    expect(vie(g, "p1")).toBe(avant);
    [g, b] = lance(g, ephemere("Second"));
    expect(vie(g, "p1")).toBe(avant + 1);
    void a; void b;
  });
  it("Sentinel Tower : 1 plus les sorts d'avant, pendant ton tour", () => {
    let g = partie();
    [g] = pose(g, vraie("Sentinel Tower"));
    const avant = vie(g, "p2");
    [g] = lance(g, ephemere("Un"), "p1", [], { cible: surJoueur("p2") });
    expect(vie(g, "p2")).toBe(avant - 1);
    [g] = lance(g, ephemere("Deux"), "p2", [], { cible: surJoueur("p2") });
    expect(vie(g, "p2")).toBe(avant - 3 + 1);
  });
  it("Namor compte les symboles bleus du coût", () => {
    let g = partie();
    [g] = pose(g, vraie("Namor the Sub-Mariner"));
    [g] = lance(g, ephemere("Vague", "You gain 1 life.", { manaCost: "{1}{U}{U}", manaValue: 3, colors: ["U"] }));
    expect(jetons(g, "p1", /Merfolk|Ondin/).length).toBe(2);
  });
  it("The Fantastic Four : un mode choisi ne l'est plus ce tour-ci, quel que soit l'événement", () => {
    let g = partie(), quatre;
    [g, quatre] = lance(g, vraie("The Fantastic Four"), "p1", [], { modes: [[1], [3]] });
    // Lancé (valeur de mana 4) avant d'être sur le champ de bataille : seule l'arrivée déclenche.
    expect(vie(g, "p2")).toBe(vie(partie(), "p2") - 3);
    expect(zone(g, quatre)).toBe("battlefield");
    expect(() => lance(g, creature("Quatre", [], { power: "4" }), "p1", [], { modes: [[1]] })).toThrow("déjà été choisi");
    const n = main(g, "p1");
    [g] = lance(g, creature("Quatre", [], { power: "4" }), "p1", [], { modes: [[3]] });
    expect(main(g, "p1")).toBe(n);
    // Ni force, ni endurance, ni valeur de mana 4 : rien.
    expect(annonce(g, creature("Trois", [], { power: "3", toughness: "3", manaCost: "{3}", manaValue: 3 }))[0].stack.length).toBe(1);
  });
  it("Quirion Dryad : une énumération de couleurs, pas le vert", () => {
    let g = partie(), dryade;
    [g, dryade] = pose(g, vraie("Quirion Dryad"));
    [g] = lance(g, creature("Vert", ["G"]));
    expect(marqueurs(g, dryade, "+1/+1")).toBe(0);
    [g] = lance(g, creature("Noir et vert", ["B", "G"]));
    expect(marqueurs(g, dryade, "+1/+1")).toBe(1);
  });
  it("Sarkhan's Unsealing : force 4, 5 ou 6, puis 7 et plus", () => {
    let g = partie(), petit;
    [g] = pose(g, vraie("Sarkhan's Unsealing"));
    [g, petit] = pose(g, creature("Adverse"), "p2");
    const avant = vie(g, "p2");
    [g] = lance(g, creature("Cinq", [], { power: "5" }), "p1", [], { cible: surJoueur("p2") });
    expect(vie(g, "p2")).toBe(avant - 4);
    [g] = lance(g, creature("Sept", [], { power: "7" }));
    expect(vie(g, "p2")).toBe(avant - 8);
    expect(zone(g, petit)).toBe("graveyard");
  });
});

describe("choix des joueurs pendant la résolution (608.2d)", () => {
  it("Standstill : les adversaires du lanceur piochent trois cartes", () => {
    let g = partie(3), calme;
    [g, calme] = pose(g, vraie("Standstill"), "p2");
    const [a, b, c] = ["p1", "p2", "p3"].map((j) => main(g, j));
    [g] = lance(g, creature("Ourson"));
    expect(zone(g, calme)).toBe("graveyard");
    expect(["p1", "p2", "p3"].map((j) => main(g, j))).toEqual([a! - 1, b! + 3, c! + 3]);
  });
  it("Heartwood Storyteller : chaque adversaire du lanceur choisit de piocher", () => {
    let g = partie(3);
    [g] = pose(g, vraie("Heartwood Storyteller"));
    const [b, c] = ["p2", "p3"].map((j) => main(g, j));
    [g] = lance(g, ephemere("Sort"), "p1", [], { choix: (_q, o, j) => (j === "p2" ? o[0]!.id : o.at(-1)!.id) });
    expect(main(g, "p2") + main(g, "p3")).toBe(b! + c! + 1);
  });
  it("Mindmoil : l'ordre du dessous est choisi, puis autant de cartes piochées", () => {
    let g = partie();
    [g] = pose(g, vraie("Mindmoil"));
    const n = main(g, "p1");
    const vues: string[] = [];
    [g] = lance(g, ephemere("Sort"), "p1", [], { vues });
    expect(main(g, "p1")).toBe(n - 1);
    expect(vues.length).toBeGreaterThan(0);
  });
  it("Orvar copie un des autres permanents ciblés", () => {
    let g = partie(), a;
    [g] = pose(g, vraie("Orvar, the All-Form"));
    [g, a] = pose(g, creature("Modèle"));
    [g] = lance(g, ephemere("Croissance", "Target creature gets +1/+1 until end of turn."), "p1", surCarte(a));
    expect(jetons(g, "p1", /Modèle/).length).toBe(1);
  });
  it("Shackle Slinger engage la cible, ou met un marqueur « stun » si elle est déjà engagée", () => {
    for (const engagee of [false, true]) {
      let g = partie(), vise;
      [g] = pose(g, vraie("Shackle Slinger"));
      [g, vise] = pose(g, creature("Visée"), "p2");
      g = structuredClone(g);
      if (engagee) g.cards[vise]!.tapped = true;
      [g] = lance(g, ephemere("Un"));
      [g] = lance(g, ephemere("Deux"), "p1", [], { cible: surCarte(vise) });
      expect(g.cards[vise]!.tapped).toBe(true);
      expect(marqueurs(g, vise, "stun")).toBe(engagee ? 1 : 0);
    }
  });
  it("Hullbreaker Horror : aucun mode est permis, et le sort d'un adversaire peut revenir en main", () => {
    let g = partie(), sort;
    [g] = pose(g, vraie("Hullbreaker Horror"));
    [g, sort] = annonce(g, creature("Adverse"), "p1");
    g = resous(g, { modes: [[]] });
    expect(zone(g, sort)).toBe("battlefield");
    // Le sort de l'adversaire, sous le mien dans la pile, revient dans sa main.
    let adverse, mien;
    [g, mien] = pose(g, ephemere("Mien"), "p1", "hand");
    [g, adverse] = annonce(g, ephemere("Sien"), "p2");
    while (g.priority!.playerId !== "p1") g = act(g, g.priority!.playerId, { type: "passPriority" });
    g = act(g, "p1", { type: "castSpell", cardId: mien, targets: [] } as GameAction);
    g = resous(g, { modes: [[0]], cible: surCarte(adverse) });
    expect(zone(g, adverse)).toBe("hand");
  });
  it("Ertai Resurrected : sans mode choisi, la capacité quitte la pile et la partie continue (603.3c)", () => {
    let g = partie(), ertai;
    [g] = pose(g, creature("Adverse"), "p2");
    [g, ertai] = lance(g, vraie("Ertai Resurrected"), "p1", [], { modes: [[]] });
    expect(zone(g, ertai)).toBe("battlefield");
    expect(g.stack).toEqual([]);
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(g.turn.step).toBe("main2");
  });
  it("The Lord of Pain : le joueur choisi n'est pas celui qui a lancé le sort", () => {
    let g = partie(3), k;
    [g] = pose(g, vraie("The Lord of Pain"));
    [g, k] = annonce(g, ephemere("Sort", "Draw a card.", { manaCost: "{2}{R}", manaValue: 3 }));
    void k;
    g = keepTriggerOrder(g);
    const capacite = g.stack.map((id) => g.cards[id]!).find((c) => c.ability)!;
    expect(essaie(g, "p1", { type: "chooseTargets", cardId: capacite.instanceId, targets: surJoueur("p1") }).ok).toBe(false);
    const avant = vie(g, "p3");
    g = resous(g, { cible: surJoueur("p3") });
    expect(vie(g, "p3")).toBe(avant - 3);
  });
  it("Neerdiv : une capacité activée d'une carte de ton cimetière déclenche aussi", () => {
    let g = partie(), plongeur, k;
    [g, plongeur] = pose(g, vraie("Neerdiv, Devious Diver"));
    [g, k] = pose(g, fakeCard("Recyclable", { typeLine: "Creature — Zombie", power: "1", toughness: "1", oracleText: "{1}, Exile this card from your graveyard: You gain 2 life." }), "p1", "hand");
    g = act(g, "p1", { type: "moveCard", cardId: k, to: "graveyard", force: true });
    g = resous(act(g, "p1", { type: "activateAbility", cardId: k, index: 0 } as GameAction));
    expect(marqueurs(g, plongeur, "+1/+1")).toBe(1);
  });
});

describe("cartes lues d'un bloc", () => {
  it("Vial Smasher blesse l'adversaire tiré au hasard de la valeur de mana du premier sort", () => {
    let g = partie();
    [g] = pose(g, vraie("Vial Smasher the Fierce"));
    const avant = vie(g, "p2");
    [g] = lance(g, creature("Cinq", [], { manaCost: "{5}", manaValue: 5 }));
    expect(vie(g, "p2")).toBe(avant - 5);
    [g] = lance(g, creature("Encore", [], { manaCost: "{5}", manaValue: 5 }));
    expect(vie(g, "p2")).toBe(avant - 5);
  });
  it("Rashmi and Ragavan : lancée sans payer si sa valeur est inférieure au nombre d'artefacts, sinon jouable ce tour-ci", () => {
    for (const mv of [0, 3]) {
      let g = partie();
      [g] = pose(g, vraie("Rashmi and Ragavan"));
      [g] = dessus(g, creature("Volée", [], { manaCost: `{${mv}}`, manaValue: mv }), "p2");
      [g] = lance(g, ephemere("Premier"), "p1", [], { cible: surJoueur("p2") });
      expect(jetons(g, "p1", /Treasure|Trésor/).length).toBe(1);
      const volee = Object.values(g.cards).find((c) => cardNom(g, c) === "Volée")!;
      expect(volee.zone).toBe("exile");
      if (mv === 0) expect(g.pendingCast?.cardId).toBe(volee.instanceId);
      else {
        expect(g.pendingCast).toBeUndefined();
        expect(volee.castPermission?.free).toBeFalsy();
        g = resous(act(g, "p1", { type: "castSpell", cardId: volee.instanceId, targets: [] } as GameAction));
        expect(zone(g, volee.instanceId)).toBe("battlefield");
      }
    }
  });
  it("Kiora : un sort de valeur inférieure parmi les X cartes du dessus", () => {
    let g = partie();
    [g] = pose(g, vraie("Kiora, Sovereign of the Deep"));
    [g] = dessus(g, creature("Trop chère", [], { manaCost: "{3}", manaValue: 3 }));
    [g] = dessus(g, creature("Assez petite", [], { manaCost: "{1}", manaValue: 1 }));
    const options: string[] = [];
    [g] = lance(g, creature("Pieuvre", [], { typeLine: "Creature — Octopus", manaCost: "{3}", manaValue: 3 }), "p1", [], { cartes: (o) => { options.push(...o.map((id) => cardNom(g, g.cards[id] ?? { cardId: "" }))); return o.slice(0, 1); } });
    expect(g.pendingCast ? cardNom(g, g.cards[g.pendingCast.cardId]!) : options.join()).toContain("Assez petite");
  });
  it("Gale : la carte de l'autre type, lancée depuis le cimetière, est exilée", () => {
    let g = partie(), rituel;
    [g] = pose(g, vraie("Gale, Waterdeep Prodigy"));
    [g, rituel] = pose(g, ephemere("Ancien", "You gain 3 life.", { typeLine: "Sorcery" }), "p1", "hand");
    g = act(g, "p1", { type: "moveCard", cardId: rituel, to: "graveyard", force: true });
    const avant = vie(g, "p1");
    [g] = lance(g, ephemere("Éphémère"), "p1", [], { cible: surCarte(rituel) });
    if (g.pendingCast) g = resous(act(g, "p1", { type: "castSpell", cardId: g.pendingCast.cardId, targets: [] } as GameAction));
    expect(vie(g, "p1")).toBe(avant + 4);
    expect(zone(g, rituel)).toBe("exile");
  });
  it("Harness the Storm : même nom seulement", () => {
    let g = partie(), jumeau;
    [g] = pose(g, vraie("Harness the Storm"));
    [g, jumeau] = pose(g, ephemere("Jumeau"), "p1", "hand");
    g = act(g, "p1", { type: "moveCard", cardId: jumeau, to: "graveyard", force: true });
    // Un autre nom : aucune cible, la capacité est retirée.
    expect(annonce(g, ephemere("Autre"))[0].stack.length).toBe(1);
    expect(annonce(g, ephemere("Jumeau"))[0].stack.length).toBe(2);
  });
  it("Kellan : un sort lancé d'ailleurs que de la main ; un sort de la main ne déclenche rien", () => {
    let g = partie();
    [g] = pose(g, vraie("Kellan, the Kid"));
    expect(annonce(g, creature("De la main"))[0].stack.length).toBe(1);
  });
  it("Noyan Dar : trois marqueurs, le terrain devient une créature 0/0 avec la célérité", () => {
    let g = partie(), sol;
    [g] = pose(g, vraie("Noyan Dar, Roil Shaper"));
    [g, sol] = pose(g, terrain("Forest", "Basic Land — Forest"));
    [g] = lance(g, ephemere("Sort"), "p1", [], { cible: surCarte(sol) });
    expect(stats(g, sol)).toBe("3/3");
    expect(hasKeyword(g, g.cards[sol]!, "haste")).toBe(true);
  });
  it("Cori-Steel Cutter : un jeton Moine au deuxième sort, l'Équipement s'y attache au choix", () => {
    let g = partie(), hache;
    [g, hache] = pose(g, vraie("Cori-Steel Cutter"));
    [g] = lance(g, ephemere("Un"));
    expect(jetons(g, "p1", /Monk|Moine/).length).toBe(0);
    [g] = lance(g, ephemere("Deux"), "p1", [], { choix: (_q, o) => o[0]!.id });
    const [moine] = jetons(g, "p1", /Monk|Moine/);
    expect(moine).toBeDefined();
    expect(g.cards[hache]!.attachedTo).toBe(moine);
  });
  it("Horn of Plenty : payé, le joueur pioche au début de la prochaine étape de fin", () => {
    let g = partie();
    [g] = pose(g, vraie("Horn of Plenty"), "p2");
    const n = main(g, "p1");
    [g] = lance(g, creature("Ourson"), "p1", [], { choix: (_q, o) => o[0]!.id });
    expect(main(g, "p1")).toBe(n - 1);
    g = resous(act(g, "p1", { type: "nextStep", to: "end" }));
    expect(main(g, "p1")).toBe(n);
  });
  it("Cemetery Gatekeeper : le type partagé avec la carte exilée, sort lancé ou terrain joué", () => {
    let g = partie(), mort;
    [g, mort] = pose(g, creature("Morte"), "p2", "hand");
    g = act(g, "p2", { type: "moveCard", cardId: mort, to: "graveyard", force: true });
    [g] = lance(g, vraie("Cemetery Gatekeeper"));
    expect(zone(g, mort)).toBe("exile");
    const avant = vie(g, "p1");
    [g] = lance(g, ephemere("Sans type commun", "Draw a card."));
    expect(vie(g, "p1")).toBe(avant);
    [g] = lance(g, creature("Même type"));
    expect(vie(g, "p1")).toBe(avant - 2);
  });
  it("Ms. Marvel : sa force de base suit la main jusqu'à la fin du tour", () => {
    let g = partie(), kamala, a;
    [g, kamala] = pose(g, vraie("Ms. Marvel, Kamala Khan"));
    [g, a] = pose(g, creature("Alliée"));
    [g] = lance(g, ephemere("Croissance", "Target creature gets +1/+1 until end of turn."), "p1", surCarte(a));
    expect(stats(g, kamala)).toBe(`${main(g, "p1")}/4`);
  });
  it("Torgal : un marqueur par Chien ou Loup, sur le premier sort de créature Humain", () => {
    let g = partie(), humain;
    [g] = pose(g, vraie("Torgal, A Fine Hound"));
    [g] = pose(g, creature("Chien", [], { typeLine: "Creature — Dog" }));
    [g, humain] = lance(g, creature("Humain", [], { typeLine: "Creature — Human" }));
    expect(marqueurs(g, humain, "+1/+1")).toBe(2);
    [g, humain] = lance(g, creature("Humain 2", [], { typeLine: "Creature — Human" }));
    expect(marqueurs(g, humain, "+1/+1")).toBe(0);
  });
  it("Eshki : la force du sort sur la pile décide", () => {
    let g = partie(), eshki;
    [g, eshki] = pose(g, vraie("Eshki, Temur's Roar"));
    const [avant, n] = [vie(g, "p2"), main(g, "p1")];
    [g] = lance(g, creature("Géant", [], { power: "6" }));
    expect(marqueurs(g, eshki, "+1/+1")).toBe(1);
    expect(main(g, "p1")).toBe(n);
    expect(vie(g, "p2")).toBe(avant - 3);
  });
  it("Master of Winds : 4/1 ou 1/4 au choix", () => {
    let g = partie(), maitre;
    [g, maitre] = pose(g, vraie("Master of Winds"));
    [g] = lance(g, ephemere("Sort"), "p1", [], { choix: (_q, o) => o.find((x) => x.label.includes("4/1"))!.id });
    expect(stats(g, maitre)).toBe("4/1");
  });
  it("Mentor's Guidance : copié si tu contrôles un des types", () => {
    let g = partie();
    const n = main(g, "p1");
    const [seul] = lance(g, vraie("Mentor's Guidance"));
    expect(main(seul, "p1")).toBe(n);
    [g] = pose(g, creature("Mage", [], { typeLine: "Creature — Wizard" }));
    [g] = lance(g, vraie("Mentor's Guidance"));
    expect(main(g, "p1")).toBe(n);
  });
});

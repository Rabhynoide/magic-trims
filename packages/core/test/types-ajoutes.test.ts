import { describe, expect, it } from "vitest";
import { characteristics } from "../src/layers.js";
import { cardName } from "../src/reducer.js";
import { parsePermanentAbilities } from "../src/triggers.js";
import { parseSpellEffects } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import lot from "./lots/types-ajoutes-1.json" with { type: "json" };
import { applyAction, type GameAction } from "./preparation.js";

// « … in addition to its other types / colors » (205.1b, 105.3, couches 4 à 7c), sur le texte Oracle exact des cartes du lot.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function real(name: string): CardData {
  const c = (lot as unknown as { cartes: { carte: CardData }[] }).cartes.find((x) => x.carte.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return c.carte;
}

const creature = (name: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", colors: ["G"], manaCost: "{1}{G}", ...extra });
const terrain = (name: string) => fakeCard(name, { typeLine: `Basic Land — ${name}`, oracleText: "", manaCost: "", manaValue: 0 });

function enMain(g: GameState, p: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[p]!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

function poser(g: GameState, p: string, card: CardData, to: "battlefield" | "graveyard" = "battlefield"): [GameState, string] {
  let id: string;
  [g, id] = enMain(g, p, card);
  g = act(g, p, { type: "moveCard", cardId: id, to, force: true });
  delete g.cards[id]!.summoningSick;
  g.cards[id]!.tapped = false;
  return [g, id];
}

const choixDeCarte = (g: GameState) => g.stack.map((id) => g.cards[id]).find((c) => c?.cardChoice);

/** Résout la pile ; `choix` : cibles et réponses données dès qu'on les demande. */
function resoudre(g: GameState, cible?: string, accepte = "yes"): GameState {
  for (let i = 0; i < 80; i++) {
    const attente = g.stack.map((id) => g.cards[id]).find((c) => c?.ability?.needsTargets);
    if (attente) g = act(g, attente.controllerId, { type: "chooseTargets", cardId: attente.instanceId, targets: cible ? [{ kind: "card", id: cible }] : [] });
    else if (choixDeCarte(g)) g = act(g, choixDeCarte(g)!.controllerId, { type: "chooseCards", cardId: choixDeCarte(g)!.instanceId, cardIds: cible ? [cible] : [] });
    else if (g.replacementChoice) g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: g.replacementChoice.options.some((o) => o.id === cible) ? cible! : accepte });
    else if (g.priority && g.stack.length > 0) g = act(g, g.priority.playerId, { type: "passPriority" });
    else break;
  }
  return g;
}

function depart(): GameState {
  const g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
  g.players.p1!.manaPool = { W: 20, U: 20, B: 20, R: 20, G: 20, C: 20 };
  return g;
}

const active = (g: GameState, id: string, index: number, cible?: string) => resoudre(act(g, "p1", { type: "activateAbility", cardId: id, index, ...(cible ? { targets: [{ kind: "card" as const, id: cible }] } : {}) }));
const etat = (g: GameState, id: string) => characteristics(g, g.cards[id]!);
const pt = (g: GameState, id: string) => {
  const { power, toughness } = etat(g, id);
  return [power, toughness];
};
const couleurs = (g: GameState, id: string) => [...etat(g, id).colors].sort();

describe("Types et couleurs ajoutés : sorts et capacités", () => {
  it("Indigo Faerie : la couleur s'ajoute, jusqu'à la fin du tour", () => {
    let [g, fee] = poser(depart(), "p1", real("Indigo Faerie"));
    let ours: string;
    [g, ours] = poser(g, "p1", creature("Ours"));
    g = active(g, fee, 0, ours);
    expect(couleurs(g, ours)).toEqual(["G", "U"]);
    g = endTurn(g, "p1");
    expect(couleurs(g, ours)).toEqual(["G"]);
  });

  it("Scuttling Sentinel : « a blue Crab in addition to its other types » remplace la couleur (105.3)", () => {
    let [g, ours] = poser(depart(), "p1", creature("Ours"));
    [g] = poser(g, "p1", real("Scuttling Sentinel"));
    g = resoudre(g, ours);
    expect(couleurs(g, ours)).toEqual(["U"]);
    expect(etat(g, ours).subtypes).toEqual(["Bear", "Crab"]);
    expect(pt(g, ours)).toEqual([3, 3]);
  });

  it("Myth Realized : force et endurance suivent les marqueurs (613.4b)", () => {
    let [g, mythe] = poser(depart(), "p1", real("Myth Realized"));
    g.cards[mythe]!.counters.lore = 3;
    g = active(g, mythe, 1);
    expect(etat(g, mythe).types.sort()).toEqual(["Creature", "Enchantment"]);
    expect(pt(g, mythe)).toEqual([3, 3]);
    g = active(g, mythe, 0);
    expect(pt(g, mythe)).toEqual([4, 4]);
  });

  it("Aquitect's Will : une Île tant que le terrain porte un marqueur flood", () => {
    let [g, foret] = poser(depart(), "p2", terrain("Forest"));
    let sort: string;
    [g, sort] = enMain(g, "p1", real("Aquitect's Will"));
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: sort, targets: [{ kind: "card", id: foret }] }));
    expect(etat(g, foret).subtypes).toEqual(["Forest", "Island"]);
    g = structuredClone(g);
    delete g.cards[foret]!.counters.flood;
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(etat(g, foret).subtypes).toEqual(["Forest"]);
  });

  it("Xu-Ifit : la carte revenue du cimetière est un Squelette sans capacité", () => {
    let [g, xu] = poser(depart(), "p1", real("Xu-Ifit, Osteoharmonist"));
    let oiseau: string;
    [g, oiseau] = poser(g, "p1", creature("Oiseau", { oracleText: "Flying" }), "graveyard");
    g = active(g, xu, 0, oiseau);
    expect(g.cards[oiseau]!.zone).toBe("battlefield");
    expect(etat(g, oiseau)).toMatchObject({ subtypes: ["Bear", "Skeleton"], noPrinted: true });
  });

  it("Wickerwing Effigy : l'effet suit le sort devenu permanent (400.7a)", () => {
    let [g] = poser(depart(), "p1", fakeCard("Wickerwing Effigy", { typeLine: "Artifact Creature — Scarecrow", power: "1", toughness: "4", oracleText: "Defender\nYou may look at the top card of your library any time.\nYou may cast creature spells from the top of your library.\nWhenever you cast a creature spell from your library, it becomes a black Bird in addition to its other colors and types, has flying, and has base power and toughness 1/1." }));
    const dessus = g.players.p1!.zones.library[0]!;
    g = structuredClone(g);
    g.cardData[g.cards[dessus]!.cardId] = { ...creature("Ours", { power: "5", toughness: "5" }), id: g.cards[dessus]!.cardId };
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: dessus }));
    expect(g.cards[dessus]!.zone).toBe("battlefield");
    expect(couleurs(g, dessus)).toEqual(["B", "G"]);
    expect(pt(g, dessus)).toEqual([1, 1]);
    expect(etat(g, dessus).keywords).toContain("flying");
  });

  it("« it » désigne la cible de la capacité réflexe (Guide of Souls), ou du sort (Enlarge)", () => {
    const guide = parsePermanentAbilities(real("Guide of Souls").oracleText, "Guide of Souls", "Creature").triggers[1]!.effects.effects;
    expect(guide.map((e) => e.type)).toEqual(["payEnergy", "reflexive"]);
    expect(parseSpellEffects("Target creature gets +7/+7 and gains trample until end of turn. It must be blocked this turn if able.", "Enlarge").effects.map((e) => e.type)).toEqual(["pumpTarget", "pumpTarget"]);
  });
});

describe("Types et couleurs ajoutés : statiques", () => {
  it("Deep Freeze : 0/4 bleue et verte, défenseur, sans ses autres capacités", () => {
    let [g, ours] = poser(depart(), "p2", creature("Ours", { oracleText: "Flying" }));
    let aura: string;
    [g, aura] = enMain(g, "p1", real("Deep Freeze"));
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: aura, targets: [{ kind: "card", id: ours }] }));
    expect(etat(g, ours)).toMatchObject({ subtypes: ["Bear", "Wall"], noPrinted: true, keywords: ["defender"] });
    expect(couleurs(g, ours)).toEqual(["G", "U"]);
    expect(pt(g, ours)).toEqual([0, 4]);
  });

  it("Life and Limb : Forêts et Saprobiontes sont des créatures 1/1 vertes et des terrains Forêt", () => {
    let [g, foret] = poser(depart(), "p2", terrain("Forest"));
    let sap: string;
    [g, sap] = poser(g, "p1", creature("Saprobionte", { typeLine: "Creature — Saproling", colors: ["B"], power: "3", toughness: "3" }));
    [g] = poser(g, "p1", real("Life and Limb"));
    for (const id of [foret, sap]) {
      expect(etat(g, id).types.sort()).toEqual(["Creature", "Land"]);
      expect(etat(g, id).subtypes.sort()).toEqual(["Forest", "Saproling"]);
      expect(couleurs(g, id)).toEqual(["G"]);
      expect(pt(g, id)).toEqual([1, 1]);
    }
  });

  it("Aerial Modification : un Véhicule enchanté devient créature", () => {
    let [g, char] = poser(depart(), "p1", fakeCard("Char", { typeLine: "Artifact — Vehicle", power: "3", toughness: "3" }));
    let aura: string;
    [g, aura] = enMain(g, "p1", real("Aerial Modification"));
    expect(etat(g, char).types).toEqual(["Artifact"]);
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: aura, targets: [{ kind: "card", id: char }] }));
    expect(etat(g, char).types).toEqual(["Artifact", "Creature"]);
    expect(pt(g, char)).toEqual([5, 5]);
  });

  it("Dan Lewis : un artefact non-créature est un Équipement qui s'attache ; un artefact-créature non", () => {
    let [g] = poser(depart(), "p1", real("Dan Lewis"));
    let bibelot: string, robot: string, ours: string;
    [g, bibelot] = poser(g, "p1", fakeCard("Bibelot"));
    [g, robot] = poser(g, "p1", creature("Robot", { typeLine: "Artifact Creature — Robot" }));
    [g, ours] = poser(g, "p1", creature("Ours"));
    expect(etat(g, bibelot).subtypes).toEqual(["Equipment"]);
    expect(etat(g, robot).subtypes).toEqual(["Robot"]);
    g = active(g, bibelot, 0, ours);
    expect(g.cards[bibelot]!.attachedTo).toBe(ours);
    expect(pt(g, ours)).toEqual([3, 2]);
  });

  it("Biotransference : la créature est aussi un artefact, au lancer comme sur le champ de bataille", () => {
    let [g] = poser(depart(), "p1", real("Biotransference"));
    let ours: string;
    [g, ours] = enMain(g, "p1", creature("Ours"));
    const vie = g.players.p1!.life;
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: ours }));
    expect(etat(g, ours).types.sort()).toEqual(["Artifact", "Creature"]);
    expect(g.players.p1!.life).toBe(vie - 1);
  });
});

describe("Copie d'une carte de cimetière en arrivant (706, 614.12)", () => {
  it("Body Double copie une créature de n'importe quel cimetière", () => {
    let [g, mort] = poser(depart(), "p2", creature("Géant", { power: "7", toughness: "6" }), "graveyard");
    let double: string;
    [g, double] = enMain(g, "p1", real("Body Double"));
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: double }), mort);
    expect(cardName(g, g.cards[double]!)).toBe("Géant");
    expect(pt(g, double)).toEqual([7, 6]);
  });

  it("Activated Sleeper : seulement une carte morte ce tour-ci, avec le type Phyrexian en plus", () => {
    let [g, vieux] = poser(depart(), "p2", creature("Vieux", { power: "7", toughness: "6" }), "graveyard");
    let frais: string, dormeur: string;
    [g, frais] = poser(g, "p2", creature("Frais", { power: "3", toughness: "3" }));
    g = act(g, "p2", { type: "moveCard", cardId: frais, to: "graveyard", force: true });
    [g, dormeur] = enMain(g, "p1", real("Activated Sleeper"));
    g = act(g, "p1", { type: "castSpell", cardId: dormeur });
    for (let i = 0; i < 10 && !choixDeCarte(g); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    const options = choixDeCarte(g)!.cardChoice!.options;
    expect(options).toContain(frais);
    expect(options).not.toContain(vieux);
    g = resoudre(g, frais);
    expect(etat(g, dormeur)).toMatchObject({ subtypes: ["Bear", "Phyrexian"], power: 3, toughness: 3 });
  });
});

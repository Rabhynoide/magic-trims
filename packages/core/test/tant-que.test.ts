import { describe, expect, it } from "vitest";
import { characteristics, grantedAbilityTexts } from "../src/layers.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import lot from "./lots/tant-que-1.json" with { type: "json" };
import { applyAction, type GameAction } from "./preparation.js";

// « … for as long as … » (611.2b) : durées liées à la source, à la cible ou à un marqueur, sur le texte Oracle exact des cartes du lot.

const essai = (g: GameState, actorId: string, action: GameAction) => applyAction(g, { actorId, action });

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = essai(g, actorId, action);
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

function poser(g: GameState, p: string, card: CardData): [GameState, string] {
  let id: string;
  [g, id] = enMain(g, p, card);
  g = act(g, p, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  g.cards[id]!.tapped = false;
  return [g, id];
}

const choixDeCarte = (g: GameState) => g.stack.map((id) => g.cards[id]).find((c) => c?.cardChoice);

/** Résout la pile ; `choix` : cible ou carte donnée dès qu'on la demande. */
function resoudre(g: GameState, choix?: { kind: "card" | "player"; id: string }): GameState {
  for (let i = 0; i < 80; i++) {
    const attente = g.stack.map((id) => g.cards[id]).find((c) => c?.ability?.needsTargets);
    const regard = g.stack.map((id) => g.cards[id]).find((c) => c?.scry && !c.scry.done);
    if (regard) g = act(g, regard.controllerId, { type: "scry", cardId: regard.instanceId, top: g.players[regard.controllerId]!.zones.library.slice(0, regard.scry!.count), bottom: [] });
    else if (attente) g = act(g, attente.controllerId, { type: "chooseTargets", cardId: attente.instanceId, targets: choix ? [choix] : [] });
    else if (choixDeCarte(g)) g = act(g, choixDeCarte(g)!.controllerId, { type: "chooseCards", cardId: choixDeCarte(g)!.instanceId, cardIds: [choixDeCarte(g)!.cardChoice!.options[0]!] });
    else if (g.replacementChoice) g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: "yes" });
    else if (g.priority && g.stack.length > 0) g = act(g, g.priority.playerId, { type: "passPriority" });
    else break;
  }
  return g;
}

const mana = (g: GameState, p = "p1") => {
  g = structuredClone(g);
  g.players[p]!.manaPool = { W: 20, U: 20, B: 20, R: 20, G: 20, C: 20 };
  return g;
};
const depart = () => mana(act(newTestGame(2), "p1", { type: "nextStep", to: "main1" }));
const carte = (id: string) => ({ kind: "card" as const, id });
const active = (g: GameState, id: string, index: number, cible?: string) => resoudre(act(g, "p1", { type: "activateAbility", cardId: id, index, ...(cible ? { targets: [carte(cible)] } : {}) }));
const etat = (g: GameState, id: string) => characteristics(g, g.cards[id]!);
const pt = (g: GameState, id: string) => [etat(g, id).power, etat(g, id).toughness];
const degage = (g: GameState, id: string) => act(g, g.cards[id]!.controllerId, { type: "setTapped", cardIds: [id], tapped: false });
const engage = (g: GameState, id: string) => act(g, g.cards[id]!.controllerId, { type: "setTapped", cardIds: [id], tapped: true });
const enleve = (g: GameState, id: string) => act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
const lancer = (g: GameState, card: CardData, cible?: string): [GameState, string] => {
  let id: string;
  [g, id] = enMain(g, "p1", card);
  return [resoudre(act(g, "p1", { type: "castSpell", cardId: id }), cible ? carte(cible) : undefined), id];
};

describe("tant que la source reste engagée", () => {
  it("Flowstone Armor : le bonus passe la fin du tour, s'arrête au dégagement et ne revient pas", () => {
    let [g, armure] = poser(depart(), "p1", real("Flowstone Armor"));
    let ours: string;
    [g, ours] = poser(g, "p1", creature("Ours"));
    g = active(g, armure, 0, ours);
    expect(pt(g, ours)).toEqual([3, 1]);
    g = endTurn(g, "p1");
    expect(pt(g, ours)).toEqual([3, 1]);
    g = degage(g, armure);
    expect(pt(g, ours)).toEqual([2, 2]);
    g = engage(g, armure);
    expect(pt(g, ours)).toEqual([2, 2]);
  });

  it("aucun effet si la source est déjà dégagée à la résolution (611.2b)", () => {
    let [g, armure] = poser(depart(), "p1", real("Flowstone Armor"));
    let ours: string;
    [g, ours] = poser(g, "p1", creature("Ours"));
    g = act(g, "p1", { type: "activateAbility", cardId: armure, index: 0, targets: [carte(ours)] });
    g = resoudre(degage(g, armure));
    expect(pt(g, ours)).toEqual([2, 2]);
    expect(pt(engage(g, armure), ours)).toEqual([2, 2]);
  });

  it("Rubinia Soulsinger : la créature revient à son propriétaire quand Rubinia se dégage", () => {
    let [g, rubinia] = poser(depart(), "p1", real("Rubinia Soulsinger"));
    let ours: string;
    [g, ours] = poser(g, "p2", creature("Ours"));
    g = active(g, rubinia, 0, ours);
    expect(g.cards[ours]!.controllerId).toBe("p1");
    g = degage(g, rubinia);
    expect(g.cards[ours]!.controllerId).toBe("p2");
  });

  it("Kill Switch : les autres artefacts restent engagés, pas le Kill Switch lui-même", () => {
    let [g, coupe] = poser(depart(), "p1", real("Kill Switch"));
    let pierre: string;
    [g, pierre] = poser(g, "p2", fakeCard("Pierre", { typeLine: "Artifact", manaCost: "{1}" }));
    g = active(g, coupe, 0);
    expect(g.cards[pierre]!.tapped).toBe(true);
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.cards[pierre]!.tapped).toBe(true);
    g = degage(g, coupe);
    g = endTurn(endTurn(g, "p2"), "p1");
    expect(g.cards[pierre]!.tapped).toBe(false);
  });

  it("The Blackstaff of Waterdeep : l'artefact cesse d'être une créature 4/4 au dégagement", () => {
    let [g, baton] = poser(depart(), "p1", real("The Blackstaff of Waterdeep"));
    let pierre: string;
    [g, pierre] = poser(g, "p1", fakeCard("Pierre", { typeLine: "Artifact", manaCost: "{1}" }));
    g = active(g, baton, 0, pierre);
    expect(etat(g, pierre).types).toEqual(expect.arrayContaining(["Artifact", "Creature"]));
    expect(pt(g, pierre)).toEqual([4, 4]);
    expect(etat(degage(g, baton), pierre).types).toEqual(["Artifact"]);
  });
});

describe("tant que la source reste sur le champ de bataille ou sous ton contrôle", () => {
  it("Sower of Temptation : la créature revient quand la Semeuse part", () => {
    let [g, ours] = poser(depart(), "p2", creature("Ours"));
    let semeuse: string;
    [g, semeuse] = lancer(g, real("Sower of Temptation"), ours);
    expect(g.cards[ours]!.controllerId).toBe("p1");
    g = endTurn(endTurn(g, "p1"), "p2");
    expect(g.cards[ours]!.controllerId).toBe("p1");
    expect(enleve(g, semeuse).cards[ours]!.controllerId).toBe("p2");
  });

  it("Spider-Woman : la cible ne se dégage d'aucune façon tant que tu la contrôles", () => {
    let [g, ours] = poser(depart(), "p2", creature("Ours"));
    let araignee: string;
    [g, araignee] = lancer(g, real("Spider-Woman, Secret Agent"), ours);
    expect(g.cards[ours]!.tapped).toBe(true);
    g = endTurn(g, "p1");
    expect(g.cards[ours]!.tapped).toBe(true);
    g = enleve(g, araignee);
    g = endTurn(endTurn(g, "p2"), "p1");
    expect(g.cards[ours]!.tapped).toBe(false);
  });

  it("Origin of Iron Man garde la créature engagée", () => {
    let [g, ours] = poser(depart(), "p2", creature("Ours"));
    let saga: string;
    [g, saga] = lancer(g, real("Origin of Iron Man"), ours);
    expect(g.cards[ours]!.tapped).toBe(true);
    expect(endTurn(g, "p1").cards[ours]!.tapped).toBe(true);
    expect(endTurn(enleve(g, saga), "p1").cards[ours]!.tapped).toBe(false);
  });

  it("The Phasing of Zhalfir : la cible déphasée ne revient pas tant que tu contrôles la Saga, qui ne peut pas se cibler", () => {
    let [g, ours] = poser(depart(), "p2", creature("Ours"));
    let id: string;
    [g, id] = enMain(g, "p1", real("The Phasing of Zhalfir"));
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: id }), carte(ours));
    expect(g.cards[ours]!.zone).toBe("phasedOut");
    g = endTurn(g, "p1");
    expect(g.cards[ours]!.zone).toBe("phasedOut");
    g = enleve(g, id);
    g = endTurn(endTurn(g, "p2"), "p1");
    expect(g.cards[ours]!.zone).toBe("battlefield");
  });
});

describe("tant que la cible porte un marqueur", () => {
  it("Obsidian Fireheart : le terrain garde sa capacité après le départ de la source, la perd avec le marqueur", () => {
    let [g, coeur] = poser(depart(), "p1", real("Obsidian Fireheart"));
    let foret: string;
    [g, foret] = poser(g, "p2", terrain("Forest"));
    g = enleve(active(g, coeur, 0, foret), coeur);
    expect(g.cards[foret]!.counters.blaze).toBe(1);
    expect(grantedAbilityTexts(g, g.cards[foret]!).join(" ")).toMatch(/upkeep.*1 damage/);
    g = act(g, "p2", { type: "adjustCardCounter", cardId: foret, kind: "blaze", delta: -1 });
    expect(grantedAbilityTexts(g, g.cards[foret]!)).toEqual([]);
  });

  it("Shield Broker : tu contrôles la créature tant qu'elle a un marqueur bouclier", () => {
    let [g, ours] = poser(depart(), "p2", creature("Ours"));
    let courtier: string;
    [g, courtier] = lancer(g, real("Shield Broker"), ours);
    g = enleve(g, courtier);
    expect(g.cards[ours]!.controllerId).toBe("p1");
    g = act(g, "p1", { type: "adjustCardCounter", cardId: ours, kind: "shield", delta: -1 });
    expect(g.cards[ours]!.controllerId).toBe("p2");
  });
});

describe("cartes jouables tant qu'elles restent exilées", () => {
  it("Glamorous Outlaw : le terrain donne U, B ou R jusqu'à ce qu'elle soit lancée depuis l'exil", () => {
    let [g, foret] = poser(depart(), "p1", terrain("Forest"));
    let id: string;
    [g, id] = enMain(g, "p1", real("Glamorous Outlaw"));
    g = resoudre(act(g, "p1", { type: "activateAbility", cardId: id, index: 0, targets: [carte(foret)] }));
    expect(g.cards[id]!.zone).toBe("exile");
    expect(grantedAbilityTexts(g, g.cards[foret]!).length).toBe(1);
    g = mana(act(endTurn(endTurn(g, "p1"), "p2"), "p1", { type: "nextStep", to: "main1" }));
    expect(grantedAbilityTexts(g, g.cards[foret]!).length).toBe(1);
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: id }));
    expect(g.cards[id]!.zone).toBe("battlefield");
    expect(grantedAbilityTexts(g, g.cards[foret]!)).toEqual([]);
  });

  it("Elite Spellbinder : le propriétaire rejoue la carte exilée en payant {2} de plus", () => {
    let g = depart();
    let ours: string;
    [g, ours] = enMain(g, "p2", creature("Ours"));
    g.players.p2!.zones.hand = [ours, ...g.players.p2!.zones.hand.filter((x) => x !== ours)];
    let id: string;
    [g, id] = enMain(g, "p1", real("Elite Spellbinder"));
    g = act(g, "p1", { type: "castSpell", cardId: id });
    for (let i = 0; i < 40 && (g.stack.length > 0 || g.replacementChoice); i++) {
      const c = choixDeCarte(g);
      const attente = g.stack.map((x) => g.cards[x]).find((x) => x?.ability?.needsTargets);
      if (attente) g = act(g, "p1", { type: "chooseTargets", cardId: attente.instanceId, targets: [{ kind: "player", id: "p2" }] });
      else if (c) g = act(g, c.controllerId, { type: "chooseCards", cardId: c.instanceId, cardIds: [ours] });
      else g = act(g, g.priority!.playerId, { type: "passPriority" });
    }
    expect(g.cards[ours]!.zone).toBe("exile");
    g = act(endTurn(g, "p1"), "p2", { type: "nextStep", to: "main1" });
    g = structuredClone(g);
    g.players.p2!.manaPool = { W: 0, U: 0, B: 0, R: 0, G: 3, C: 0 };
    expect(essai(g, "p2", { type: "castSpell", cardId: ours }).ok).toBe(false);
    g.players.p2!.manaPool.G = 4;
    g = resoudre(act(g, "p2", { type: "castSpell", cardId: ours }));
    expect(g.cards[ours]!.zone).toBe("battlefield");
    expect(g.players.p2!.manaPool.G).toBe(0);
  });
});

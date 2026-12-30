// Outils des tests d'éphémères et de rituels joués avec leur vrai texte (`lots/ephemeres-rituels-*.json`) : poser une carte, la lancer, répondre aux questions.
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats } from "../src/combat.js";
import { type Target } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import lot1 from "./lots/ephemeres-rituels-1.json" with { type: "json" };
import lot2 from "./lots/ephemeres-rituels-2.json" with { type: "json" };
import lot3 from "./lots/ephemeres-rituels-3.json" with { type: "json" };
import lot4 from "./lots/ephemeres-rituels-4.json" with { type: "json" };
import lot5 from "./lots/ephemeres-rituels-5.json" with { type: "json" };
import decks1 from "./lots/decks-restantes-1.json" with { type: "json" };
import decks2 from "./lots/decks-restantes-2.json" with { type: "json" };

const LOTS = [lot1, lot2, lot3, lot4, lot5, decks1, decks2];
export const vraie = (nom: string): CardData => {
  const c = (LOTS as unknown as { cartes: { carte: CardData }[] }[]).flatMap((l) => l.cartes).find((x) => x.carte.name.split(" // ")[0] === nom);
  if (!c) throw new Error(`Carte absente : ${nom}`);
  return c.carte;
};
export const essaie = (g: GameState, joueur: string, action: GameAction) => applyAction(g, { actorId: joueur, action });
export const act = (g: GameState, joueur: string, action: GameAction): GameState => {
  const r = essaie(g, joueur, action);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
export const creature = (nom: string, colors: string[] = [], plus: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "", colors, ...plus });
export const terrain = (nom: string, typeLine = "Land", oracleText = "") => fakeCard(nom, { typeLine, oracleText, manaCost: "", manaValue: 0, colors: [] });
export const foret = () => terrain("Forest", "Basic Land — Forest");

/** Une carte (la première de la main) prend les données voulues, puis va dans la zone voulue, sans mal d'invocation. */
export function pose(g: GameState, carte: CardData, joueur = "p1", ou: "battlefield" | "hand" = "battlefield"): [GameState, string] {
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
export type Reponses = { choix?: (question: string, options: { id: string; label: string }[], joueur: string) => string | undefined; vues?: string[]; cible?: Target[]; cartes?: (options: string[]) => string[]; paye?: string };
/** Résout la pile, en répondant à chaque question. */
export function resous(g: GameState, r: Reponses = {}): GameState {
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
    const regard = pile.find((c) => c.scry && !c.scry.done);
    if (regard) {
      r.vues?.push("regard");
      g = act(g, regard.controllerId, { type: "scry", cardId: regard.instanceId, top: g.players[regard.controllerId]!.zones.library.slice(0, regard.scry!.count), bottom: [] });
      continue;
    }
    const cibles = pile.find((c) => c.ability?.needsTargets);
    if (cibles) {
      g = act(g, cibles.controllerId, { type: "chooseTargets", cardId: cibles.instanceId, targets: r.cible ?? [] });
      continue;
    }
    const attente = pile.find((c) => c.ability?.awaitingDecision);
    if (attente) {
      g = act(g, attente.controllerId, { type: "decideOptional", cardId: attente.instanceId, accept: true, ...(r.paye ? { choice: r.paye } : {}) });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  throw new Error("la pile ne se vide pas");
}
export const partie = (n = 2): GameState => {
  const g = structuredClone(act(newTestGame(n, 7), "p1", { type: "nextStep", to: "main1" }));
  for (const p of Object.values(g.players)) p.manaPool = { ...p.manaPool, W: 9, U: 9, B: 9, R: 9, G: 9, C: 9 };
  return g;
};
export const surCarte = (...ids: string[]): Target[] => ids.map((id) => ({ kind: "card", id }));
/** Lance une carte de la main de p1 sans payer (réserve pleine) et résout. */
export function lance(g: GameState, nom: string, targets: Target[], r: Reponses = {}, plus: object = {}): GameState {
  let id;
  [g, id] = pose2(g, vraie(nom));
  return resous(act(g, "p1", { type: "castSpell", cardId: id, targets, ...plus } as GameAction), r);
}
export const stats = (g: GameState, id: string) => {
  const s = creatureStats(g, g.cards[id]!);
  return `${s.power}/${s.toughness}`;
};
export const main = (g: GameState, j: string) => g.players[j]!.zones.hand.length;
export const nomDe = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;
export const enJeu = (g: GameState, j: string, nom: RegExp) => g.players[j]!.zones.battlefield.filter((id) => nom.test(nomDe(g, id)));
export const zone = (g: GameState, id: string) => g.cards[id]!.zone;
export const artefact = (nom: string, plus: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Artifact", oracleText: "", ...plus });
/** Le rang dans la bibliothèque de la carte posée par le test (un nouvel objet y a un nouvel identifiant, 400.7). */
export const rangPosee = (g: GameState, j: string) => g.players[j]!.zones.library.findIndex((id) => g.cards[id]!.cardId.startsWith("posee-"));
export const fond = (g: GameState, j: string) => g.players[j]!.zones.library.length - 1;
/** Ces cartes deviennent le dessus de la bibliothèque, dans l'ordre. */
export function dessus(g: GameState, j: string, ...cartes: CardData[]): [GameState, string[]] {
  g = structuredClone(g);
  const ids = g.players[j]!.zones.library.slice(0, cartes.length);
  cartes.forEach((carte, i) => {
    const cle = `dessus-${ids[i]}`;
    g.cardData[cle] = { ...carte, id: cle };
    g.cards[ids[i]!]!.cardId = cle;
  });
  return [g, ids];
}
/** La carte va de la main au cimetière (les données voulues). */
export function auCimetiere(g: GameState, carte: CardData, j = "p1"): [GameState, string] {
  let id;
  [g, id] = pose(g, carte, j, "hand");
  g = act(g, j, { type: "moveCard", cardId: id, to: "graveyard", force: true });
  g.stack = [];
  return [g, id];
}
/** p2 lance ce sort pendant le tour de p1 ; il reste sur la pile. */
export function adverse(g: GameState, carte: CardData): [GameState, string] {
  let id;
  [g, id] = pose(g, carte, "p2", "hand");
  return [act(g, "p2", { type: "castSpell", cardId: id, targets: [] } as GameAction), id];
}
export const flash = (nom: string, plus: Partial<CardData> = {}) => creature(nom, [], { oracleText: "Flash", keywords: ["Flash"], manaCost: "{2}", manaValue: 2, ...plus });
/** Contre le sort de p2 et résout. */
export function contre(nom: string, carte: CardData, r: Reponses = {}): [GameState, string] {
  let g = partie(2), sort;
  [g, sort] = adverse(g, carte);
  g = act(g, "p2", { type: "passPriority" });
  return [lance(g, nom, surCarte(sort), r), sort];
}


/** Dans la main de p1, sans toucher à la pile. */
export function pose2(g: GameState, carte: CardData): [GameState, string] {
  const pile = [...g.stack];
  const [h, id] = pose(g, carte, "p1", "hand");
  h.stack = pile;
  return [h, id];
}
export const ours = (plus: Partial<CardData> = {}) => creature("Ours", ["G"], { manaValue: 2, ...plus });
export const epee = () => artefact("Épée", { typeLine: "Artifact — Equipment", oracleText: "Equipped creature gets +1/+1.\nEquip {1}" });
/** Pose un Équipement de p1 attaché à cette créature. */
export function equipe(g: GameState, hote: string): [GameState, string] {
  let e;
  [g, e] = pose(g, epee());
  g = structuredClone(g);
  g.cards[e]!.attachedTo = hote;
  return [g, e];
}
export const oui = (_q: string, o: { id: string }[]) => o.find((x) => x.id === "oui" || x.id === "yes")?.id;
export const non = (_q: string, o: { id: string }[]) => o.find((x) => x.id === "non" || x.id === "no")?.id;

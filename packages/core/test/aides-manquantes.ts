// Aides partagées des tests de comportement des lots de cartes manquantes (O2 et suivants).
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, keepTriggerOrder, newTestGame, advanceUntil, nextStepNoBlocks } from "./helpers.js";
import { act, creature, inHand, inLibrary, put, refuse, toMain } from "./argentum-helpers.js";
import { creatureStats } from "../src/combat.js";

export type Cible = { kind: "card" | "player"; id: string };
export type Choix = (c: NonNullable<GameState["replacementChoice"]>) => string;
export const conseil: Choix = (c) => c.recommended ?? c.options[0]!.id;

/** Lit une carte du JSON d'un lot (`lots/<lot>.json`), coût gratuit par défaut. */
export const cartesDuLot = (lot: unknown) => (name: string, extra: Partial<CardData> = {}): CardData => {
  const c = (lot as { cartes: { carte: CardData }[] }).cartes.find((x) => x.carte.name === name)?.carte;
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.typeLine, oracleText: c.oracleText, keywords: c.keywords, power: c.power, toughness: c.toughness, colors: c.colors, manaCost: "{0}", ...(c.faces ? { faces: c.faces } : {}), ...extra });
};
export const corps = (power: number, toughness: number): Partial<CardData> => ({ power: String(power), toughness: String(toughness) });

/** Résout la pile en répondant aux choix ; s'arrête sur des cibles à choisir ou un sort proposé. */
export function regler(g: GameState, choix: Choix = conseil, prises: string[] = [], dessous = false): GameState {
  for (let i = 0; i < 160; i++) {
    const pose = g.stack.map((id) => g.cards[id]!).find((k) => k.cardChoice);
    if (pose) {
      const { options, min = 0, playerId } = pose.cardChoice!;
      const voulues = options.filter((o) => prises.includes(o));
      g = act(g, playerId ?? pose.controllerId, { type: "chooseCards", cardId: pose.instanceId, cardIds: voulues.length ? voulues : options.slice(0, min) });
      continue;
    }
    const regard = g.stack.map((id) => g.cards[id]!).find((k) => k.scry);
    if (regard) {
      const vues = g.players[regard.controllerId]!.zones.library.slice(0, regard.scry!.count);
      g = act(g, regard.controllerId, { type: "scry", cardId: regard.instanceId, top: dessous ? [] : vues, bottom: dessous ? vues : [] });
      continue;
    }
    const ordre = keepTriggerOrder(g);
    if (ordre !== g) {
      g = ordre;
      continue;
    }
    if (g.replacementChoice) {
      g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: choix(g.replacementChoice) });
      continue;
    }
    const may = g.stack.map((id) => g.cards[id]!).find((k) => k.ability?.awaitingDecision);
    if (may) {
      const reponse = choix({ playerId: may.controllerId, what: may.ability!.text, options: [{ id: "yes", label: "Oui" }, { id: "no", label: "Non" }], recommended: "yes" } as never);
      g = act(g, may.controllerId, { type: "decideOptional", cardId: may.instanceId, accept: reponse === "yes" });
      continue;
    }
    if (!g.priority || g.stack.length === 0 || g.pendingCast) return g;
    if (g.stack.some((id) => g.cards[id]!.newTargets || g.cards[id]!.ability?.needsTargets)) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
export const lancer = (g: GameState, k: CardData, targets: Cible[] = [], plus: object = {}, choix: Choix = conseil, prises: string[] = []): GameState => {
  let id: string;
  [g, id] = inHand(g, "p1", k);
  return regler(act(g, "p1", { type: "castSpell", cardId: id, ...(targets.length ? { targets } : {}), ...plus } as never), choix, prises);
};
export const carte = (id: string): Cible => ({ kind: "card", id });
export const joueur = (id: string): Cible => ({ kind: "player", id });
export const mana = (g: GameState, pool: Record<string, number>, p = "p1") => Object.entries(pool).reduce((s, [m, delta]) => act(s, p, { type: "adjustMana", mana: m, delta } as never), g);
export const deplacer = (g: GameState, id: string, to: string, p = "p1") => act(g, p, { type: "moveCard", cardId: id, to } as never);
export const auCimetiere = (g: GameState, p: string, c: CardData, n = 0): [GameState, string] => {
  let id: string;
  [g, id] = inLibrary(g, p, c, n);
  return [deplacer(g, id, "graveyard", p), id];
};
export const viserEnAttente = (g: GameState, targets: Cible[], choix: Choix = conseil, p = "p1"): GameState => {
  // Une seule cible possible : elle est déjà choisie.
  const id = g.stack.find((x) => g.cards[x]!.ability?.needsTargets);
  if (!id) return regler(g, choix);
  return regler(act(g, p, { type: "chooseTargets", cardId: id, targets } as never), choix);
};
export const activer = (g: GameState, id: string, abilityIndex = 0, targets: Cible[] = [], plus: object = {}, p = "p1") => act(g, p, { type: "activateAbility", cardId: id, index: abilityIndex, ...(targets.length ? { targets } : {}), ...plus } as never);
export const avancer = (g: GameState, fin: (s: GameState) => boolean, choix: Choix = conseil): GameState => {
  for (let i = 0; i < 120 && !fin(g); i++) {
    g = regler(g, choix);
    if (fin(g)) break;
    const p = g.players[g.turn.activePlayerId]!;
    if (g.turn.step === "cleanup" && p.zones.hand.length > 7) g = act(g, p.id, { type: "discardToHandSize", cardIds: p.zones.hand.slice(7) } as never);
    else g = nextStepNoBlocks(g);
  }
  if (!fin(g)) throw new Error(`Étape non atteinte (${g.turn.step}, ${g.turn.activePlayerId})`);
  return g;
};
export const attaquer = (g: GameState, ids: Record<string, string>) =>
  act(advanceUntil(g, (s) => s.turn.step === "declareAttackers"), g.turn.activePlayerId, { type: "declareAttackers", attackers: Object.entries(ids).map(([cardId, defender]) => ({ cardId, defender })) } as never);
export const force = (g: GameState, id: string) => [creatureStats(g, g.cards[id]!).power, creatureStats(g, g.cards[id]!).toughness];
export const zone = (g: GameState, id: string) => g.cards[id]?.zone;
export const zones = (g: GameState, ...ids: string[]) => ids.map((id) => zone(g, id));
export const pv = (g: GameState, j: string) => g.players[j]!.life;
export const main = (g: GameState, j: string) => g.players[j]!.zones.hand.length;
export const nomDe = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;
export const jetons = (g: GameState, j: string, nom = "") => g.players[j]!.zones.battlefield.filter((id) => g.cards[id]!.isToken && nomDe(g, id).includes(nom));
export const selon = (...regles: [RegExp, string][]): Choix => (c) => {
  for (const [motif, id] of regles) if (motif.test(c.what) && c.options.some((o) => o.id === id)) return id;
  return conseil(c);
};
export const ours = (nom = "Ours", f = 2, e = 2, plus: Partial<CardData> = {}) => creature(nom, f, e, { manaCost: "{0}", ...plus });
export const artefact = (nom: string, plus: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Artifact", oracleText: "", manaCost: "{1}", manaValue: 1, ...plus });
export const terrain = (nom: string, type = "Basic Land — Forest") => fakeCard(nom, { typeLine: type, oracleText: "", manaCost: "" });
export const rituel = (nom: string, mv = 1, texte = "You gain 1 life.") => fakeCard(nom, { typeLine: "Sorcery", oracleText: texte, manaCost: mv ? `{${mv}}` : "{0}", manaValue: mv });
export const detruire = () => rituel("Meurtre", 0, "Destroy target creature.");
export const partie = (n = 3) => toMain(newTestGame(n));

/** Lance un sort proposé pendant une résolution (`pendingCast`). */
export const lancerPropose = (g: GameState, id: string, choix: Choix = conseil, targets: Cible[] = []) => regler(act(g, "p1", { type: "castSpell", cardId: id, ...(targets.length ? { targets } : {}) } as never), choix);
/** Qui prend les décisions de ce joueur (723). */
export const decideur = (g: GameState, j: string) => (g.turnControl?.controlledId === j ? g.turnControl.controllerId : j);
/** `p1` ne peut pas lancer ce sort sur ces cibles. */
export const refuseSort = (g: GameState, k: CardData, targets: Cible[]) => {
  const [h, id] = inHand(g, "p1", k);
  refuse(h, "p1", { type: "castSpell", cardId: id, targets } as never);
};


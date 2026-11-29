import type { GameAction } from "../src/actions.js";
import { applyAction } from "../src/reducer.js";
import { abilitiesOf } from "../src/triggers.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, keepTriggerOrder } from "./helpers.js";
import deck from "./mister-fantastic-oracle.json" with { type: "json" };

export function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

export function fails(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("l'action aurait dû être refusée");
  return r.error;
}

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; manaValue?: number; colors?: string[]; keywords?: string[]; power?: string; toughness?: string; faces?: CardData["faces"] };

/** Une carte du deck Mister Fantastic, avec son texte Oracle exact. */
export function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    manaValue: c.manaValue ?? 0,
    colors: c.colors ?? [],
    keywords: c.keywords ?? [],
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...(c.faces ? { faces: c.faces } : {}),
  });
}

/** Donne à la n-ième carte de la main du joueur les données voulues et la met dans la zone voulue. */
export function place(g: GameState, card: CardData, to: "battlefield" | "hand", playerId = "p1", n = 0, sick = false): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  if (to !== "hand") g = act(g, playerId, { type: "moveCard", cardId: id, to, force: true });
  if (!sick) delete g.cards[id]!.summoningSick;
  return [g, id];
}

export function resolveAll(g: GameState): GameState {
  for (let i = 0; i < 50 && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    // Une décision en attente (choix de carte, cibles) : on s'arrête, le test la prend.
    if (g.stack.some((id) => g.cards[id]!.cardChoice || g.cards[id]!.ability?.needsTargets || g.cards[id]!.ability?.awaitingDecision)) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

/** Index de la première capacité activée dont le texte contient `part`. */
export function abilityIndex(g: GameState, cardId: string, part: string | RegExp): number {
  const data = g.cardData[g.cards[cardId]!.cardId];
  const i = abilitiesOf(data, g.cards[cardId]!.faceIndex).activated.findIndex((a) => (typeof part === "string" ? a.text.includes(part) : part.test(a.text)));
  if (i < 0) throw new Error(`Capacité introuvable : ${part}`);
  return i;
}

export const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });

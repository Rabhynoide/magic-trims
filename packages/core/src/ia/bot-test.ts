/**
 * Bot « test » des campagnes de bugs : le bot simple, plus des lancers d'éphémères et de rituels et des activations de
 * capacités à des moments et avec des cibles variés (choisis au hasard parmi les coups que le moteur accepte). Le bot
 * simple ne lance que des permanents ; sans ce mode, Swords to Plowshares, Harmonize, Blasphemous Act… ne sont jamais
 * exercés par les campagnes. Ce n'est pas un bot pour jouer : il ne sert qu'à faire passer les cartes dans le moteur.
 * Le bot simple et les autres bots ne sont pas touchés (le coût n'existe qu'avec `--ia test`).
 */
import type { GameAction } from "../actions.js";
import { chooseBotAction } from "../bot.js";
import { isActivePlayer } from "../modes.js";
import { withLayerScope } from "../layers.js";
import { tryAction } from "../reducer.js";
import { activeTurnControl } from "../clock.js";
import type { GameState, PlayerId } from "../types.js";
import { testBotExtras } from "./coups.js";

/** Coups supplémentaires par joueur et par tour (borne aussi les boucles de capacités qui se dégèlent elles-mêmes). */
const EXTRAS_PAR_TOUR = 8;
const budget = new Map<string, { turn: number; used: number }>();

/** Hasard déterministe (partie rejouable) : dépend de la partie, du tour, de la version de l'état et du joueur. */
function hasard(g: GameState, botId: PlayerId, salt: number): number {
  let h = 2166136261;
  for (const c of `${g.id}|${g.turn.number}|${g.version}|${botId}|${salt}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return (h >>> 0) / 2 ** 32;
}

export function chooseTestAction(g: GameState, botId: PlayerId): GameAction | null {
  const base = chooseBotAction(g, botId);
  if (g.priority) return base?.type === "passPriority" ? (reponse(g, botId) ?? base) : base;
  // Pendant un combat (attaquants déclarés, étape des attaquants ou des blockers), à son tour comme à celui d'un autre :
  // les éphémères de combat (« cast this spell only during combat », « attacking creature ») n'ont pas d'autre moment.
  const enCombat = (g.turn.step === "declareAttackers" || g.turn.step === "declareBlockers") && !!g.combat && Object.keys(g.combat.attackers).length > 0;
  if (enCombat) {
    if (hasard(g, botId, 4) < 0.5) return base;
  } else {
    if (g.turn.step !== "main1" && g.turn.step !== "main2") return base;
    if (!isActivePlayer(g, botId) || activeTurnControl(g)?.controlledId === botId) return base;
    // Un terrain d'abord (comme le bot simple) ; sinon, une fois sur deux avant les permanents, sinon quand il n'a plus rien d'autre.
    if (base?.type === "playLand") return base;
    const passe = base?.type === "nextStep";
    if (!passe && hasard(g, botId, 1) < 0.5) return base;
  }
  const b = budget.get(g.id) ?? { turn: -1, used: 0 };
  if (b.turn !== g.turn.number) { b.turn = g.turn.number; b.used = 0; }
  budget.set(g.id, b);
  if (b.used >= EXTRAS_PAR_TOUR) return base;
  const extra = withLayerScope(g, () => {
    const { spells, abilities } = testBotExtras(g, botId);
    // Les sorts d'abord (plus rares), les capacités ensuite ; un choix au hasard dans chaque liste.
    // D'abord une carte (ou capacité) au hasard, puis l'une de ses variantes : sinon les cartes qui ont beaucoup de variantes
    // (X, cibles, modes) éclipsent celles qui n'en ont qu'une (Approach of the Second Sun, Unwind… restaient presque jamais lancées, #507).
    const pick = (list: GameAction[]) => {
      const source = (a: GameAction) => (a as { cardId?: string }).cardId ?? "";
      const cartes = [...new Set(list.map(source))];
      const carte = cartes[Math.floor(hasard(g, botId, 7) * cartes.length)];
      const variantes = list.filter((a) => source(a) === carte);
      return variantes[Math.floor(hasard(g, botId, 2) * variantes.length)];
    };
    const choisi = hasard(g, botId, 3) < 0.6 ? (pick(spells) ?? pick(abilities)) : (pick(abilities) ?? pick(spells));
    return choisi && tryAction(g, { actorId: botId, action: choisi }).ok ? choisi : null;
  });
  if (!extra) return base;
  b.used++;
  return extra;
}

/** Probabilité de répondre quand il le peut (contresort, redirection…) : souvent, pour exercer ces cartes, mais pas toujours. */
const REPONSE = 0.6;

/**
 * Réponse à un sort ou une capacité d'un autre joueur au sommet de la pile (Swan Song, Negate, Force of Will, Bolt Bend…) :
 * un sort de sa main, de préférence un qui vise un objet de la pile. Seulement s'il a en main un éphémère ou une carte
 * à flash (sinon le calcul des coups est inutile : les campagnes restent rapides).
 */
function reponse(g: GameState, botId: PlayerId): GameAction | null {
  if (g.priority?.playerId !== botId) return null;
  const topId = g.stack[g.stack.length - 1];
  const top = topId ? g.cards[topId] : undefined;
  if (!top || top.controllerId === botId) return null;
  const me = g.players[botId]!;
  const instantane = me.zones.hand.some((id) => {
    const data = g.cardData[g.cards[id]!.cardId];
    const faces = data?.faces && data.faces.length > 1 ? data.faces : [data];
    return faces.some((f) => /\bInstant\b/.test(f?.typeLine ?? "")) || (data?.keywords ?? []).includes("Flash");
  });
  if (!instantane || hasard(g, botId, 5) >= REPONSE) return null;
  const b = budget.get(g.id) ?? { turn: -1, used: 0 };
  if (b.turn !== g.turn.number) { b.turn = g.turn.number; b.used = 0; }
  budget.set(g.id, b);
  if (b.used >= EXTRAS_PAR_TOUR) return null;
  const choisi = withLayerScope(g, () => {
    const { spells } = testBotExtras(g, botId);
    const surPile = new Set(g.stack);
    const vise = spells.filter((a) => a.type === "castSpell" && (a.targets ?? []).some((t) => t.kind === "card" && surPile.has(t.id)));
    const liste = vise.length > 0 ? vise : spells;
    const cartes = [...new Set(liste.map((x) => (x as { cardId?: string }).cardId))];
    const carte = cartes[Math.floor(hasard(g, botId, 8) * cartes.length)];
    const variantes = liste.filter((x) => (x as { cardId?: string }).cardId === carte);
    const a = variantes[Math.floor(hasard(g, botId, 6) * variantes.length)];
    return a && tryAction(g, { actorId: botId, action: a }).ok ? a : null;
  });
  if (choisi) b.used++;
  return choisi;
}

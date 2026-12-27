/**
 * Aides de MONTAGE D'ÉTAT pour les tests (#479). Ce ne sont plus des actions du jeu : le moteur ne les connaît pas
 * (ni le protocole, ni l'hôte, ni l'interface). Les tests s'en servent pour poser une situation (déplacer une carte,
 * ajouter du mana ou des marqueurs, régler les PV…) ; elles passent par le même réducteur que les vraies actions
 * (états, déclencheurs, journal) grâce au point d'extension `applyActionWith`.
 * Dans un test : `import { applyAction, type GameAction } from "./preparation.js"` à la place du réducteur.
 */
import type { ActionEnvelope, GameAction as CoreAction } from "../src/actions.js";
import type { ManaType } from "../src/mana.js";
import { applyActionWith, type ActionResult } from "../src/reducer.js";
import type { GameState } from "../src/types.js";
import { counterKey, counterLabel } from "../src/counters.js";
import { editCardOf } from "../src/etat-copie.js";
import { lifeSharers, poisonSharers } from "../src/modes.js";
import { MANA_LABELS, formatMana, isManaType } from "../src/mana.js";
import { nextTimestamp } from "../src/layers.js";
import { PUBLIC_ZONES, type CardInstance, type CardInstanceId, type PlayerId, type Zone } from "../src/types.js";
import { ActionError, type Handler as CoreHandler } from "../src/reducer-types.js";
import { assertCount, cardName, deName, drawCards, log, names, plural, setMonarch, zoneFrom, zoneTo } from "../src/reducer-divers.js";
import { assertCanHandle, getCard, getPlayer, isVisibleToAll, moveCardTo } from "../src/reducer-zones.js";
import { emitUnattached, noteLifeLost } from "../src/reducer-instances.js";
import { noteAttached, tapCard, untap } from "../src/reducer-permanents.js";

export type PrepAction =
  | { type: "draw"; count: number }
  | { type: "moveTopOfLibrary"; count: number; to: Zone; faceDown?: boolean }
  | PrepMoveCard
  | { type: "setTapped"; cardIds: CardInstanceId[]; tapped: boolean }
  | { type: "adjustMana"; mana: ManaType; delta: number }
  | { type: "adjustCardCounter"; cardId: CardInstanceId; kind: string; delta: number }
  | { type: "attach"; cardId: CardInstanceId; targetId: CardInstanceId | null }
  | { type: "adjustLife"; playerId: PlayerId; delta: number }
  | { type: "adjustPoison"; playerId: PlayerId; delta: number }
  | { type: "adjustCommanderDamage"; playerId: PlayerId; commanderId: CardInstanceId; delta: number; /** Retire aussi les points de vie (vrai par défaut). */ affectLife?: boolean }
  | { type: "setMonarch"; playerId: PlayerId | null };

type PrepMoveCard = {
  type: "moveCard";
  cardId: CardInstanceId;
  to: Zone;
  /**
   * Pour le champ de bataille : le joueur qui en prend le contrôle
   * (par défaut le propriétaire). Ignoré pour les autres zones, où une
   * carte va toujours chez son propriétaire.
   */
  controllerId?: PlayerId;
  /** "top" (par défaut), "bottom" ou un index (0 = dessus). */
  position?: "top" | "bottom" | number;
  tapped?: boolean;
  faceDown?: boolean;
  /**
   * Contourne les règles (effet qui met une carte en jeu, coût alternatif…) :
   * sans lui, une carte de sa main ou de sa zone de commandement ne va
   * pas directement sur le champ de bataille ou la pile.
   */
  force?: boolean;
};

/** Les actions du jeu et les aides de montage d'état. */
export type GameAction = CoreAction | PrepAction;
export type { ActionEnvelope, ActionResult };

type Prep<T extends PrepAction["type"]> = (g: GameState, actor: Parameters<CoreHandler<"nextStep">>[1], action: Extract<PrepAction, { type: T }>) => void;

const prepHandlers: { [T in PrepAction["type"]]: Prep<T> } = {

  draw(g, actor, { count }) {
    assertCount(count);
    drawCards(g, actor, count);
  },

  moveTopOfLibrary(g, actor, { count, to, faceDown }) {
    assertCount(count);
    const moved: CardInstance[] = [];
    for (let i = 0; i < count && actor.zones.library.length > 0; i++) {
      moved.push(moveCardTo(g, actor.zones.library[0]!, to, "top", { faceDown }));
    }
    const visible = PUBLIC_ZONES.has(to) && !faceDown;
    const names = visible ? ` : ${moved.map((c) => cardName(g, c)).join(", ")}` : "";
    log(
      g,
      actor.id,
      `${actor.name} met ${plural(moved.length, "carte")} du dessus de sa bibliothèque ${zoneTo(to)}${names}.`,
    );
  },

  moveCard(g, actor, { cardId, to, controllerId, position, tapped, faceDown, force }) {
    const card = getCard(g, cardId);
    assertCanHandle(g, actor, card);
    if (controllerId !== undefined) getPlayer(g, controllerId);
    const from = card.zone;
    if (
      !force &&
      (from === "hand" || from === "command") &&
      (to === "battlefield" || to === "stack")
    ) {
      throw new ActionError(
        "Joue cette carte avec un double-clic : le moteur vérifie le moment et paie le coût. Pour un effet qui la met directement en jeu, passe par son menu (clic droit).",
      );
    }
    const wasVisible = isVisibleToAll(card);
    const moved = moveCardTo(g, cardId, to, position ?? "top", { controllerId, tapped, faceDown });
    const nowVisible = g.cards[moved.instanceId] ? isVisibleToAll(moved) : PUBLIC_ZONES.has(to);
    const label = wasVisible || nowVisible ? cardName(g, moved) : "une carte";
    const owner = g.players[moved.ownerId]!;
    const whose = owner.id === actor.id ? "" : ` ${deName(owner.name)}`;
    log(g, actor.id, `${actor.name} déplace ${label}${whose} ${zoneFrom(from)} ${zoneTo(to)}.`);
  },

  setTapped(g, actor, { cardIds, tapped }) {
    const names: string[] = [];
    for (const id of cardIds) {
      const card = getCard(g, id);
      assertCanHandle(g, actor, card);
      if (card.zone !== "battlefield") throw new ActionError("Seuls les permanents s'engagent.");
      if (tapped) tapCard(g, card);
      else untap(g, card, { ignoreStun: true });
      names.push(cardName(g, card));
    }
    log(g, actor.id, `${actor.name} ${tapped ? "engage" : "dégage"} ${names.join(", ")}.`);
  },

  adjustMana(g, actor, { mana, delta }) {
    if (!isManaType(mana)) throw new ActionError("Type de mana inconnu.");
    if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 100) throw new ActionError("Quantité invalide.");
    const value = actor.manaPool[mana] + delta;
    if (value < 0) throw new ActionError(`Tu n'as pas assez de mana ${MANA_LABELS[mana]}.`);
    actor.manaPool[mana] = value;
    log(g, actor.id, `${actor.name} ${delta > 0 ? "ajoute" : "dépense"} ${formatMana(Array(Math.abs(delta)).fill(mana))}.`);
  },

  adjustCardCounter(g, actor, { cardId, kind: typed, delta }) {
    let card = getCard(g, cardId);
    assertCanHandle(g, actor, card);
    if (!typed.trim()) throw new ActionError("Type de marqueur vide.");
    // Un nom saisi en français ou en anglais (« étourdissement », « stun ») désigne le même marqueur (counters.ts).
    const kind = counterKey(typed);
    const value = Math.max(0, (card.counters[kind] ?? 0) + delta);
    card = editCardOf(g, card);
    if (value === 0) delete card.counters[kind];
    else card.counters[kind] = value;
    log(g, actor.id, `${actor.name} ${delta >= 0 ? "ajoute" : "retire"} ${plural(Math.abs(delta), `marqueur ${counterLabel(kind)}`)} ${delta >= 0 ? "sur" : "de"} ${cardName(g, card)}.`);
  },

  attach(g, actor, { cardId, targetId }) {
    let card = getCard(g, cardId);
    assertCanHandle(g, actor, card);
    const previousHost = card.attachedTo;
    if (targetId === null) {
      card = editCardOf(g, card);
      delete card.attachedTo;
      log(g, actor.id, `${actor.name} détache ${cardName(g, card)}.`);
      emitUnattached(g, card, previousHost);
      return;
    }
    if (targetId === cardId) throw new ActionError("Une carte ne peut pas s'attacher à elle-même.");
    const target = getCard(g, targetId);
    if (card.zone !== "battlefield" || target.zone !== "battlefield") {
      throw new ActionError("Les deux cartes doivent être sur le champ de bataille.");
    }
    card = editCardOf(g, card);
    card.attachedTo = targetId;
    card.timestamp = nextTimestamp(g);
    log(g, actor.id, `${actor.name} attache ${cardName(g, card)} à ${cardName(g, target)}.`);
    emitUnattached(g, card, previousHost);
    noteAttached(g, card);
  },

  adjustLife(g, actor, { playerId, delta }) {
    getPlayer(g, playerId);
    const sharers = lifeSharers(g, playerId);
    for (const p of sharers) p.life += delta;
    if (delta < 0) noteLifeLost(g, playerId, -delta);
    const who = names(sharers);
    const verb = sharers.length > 1 ? (delta >= 0 ? "gagnent" : "perdent") : delta >= 0 ? "gagne" : "perd";
    log(g, actor.id, `${who} ${verb} ${Math.abs(delta)} PV (${sharers[0]!.life}).`);
  },

  setMonarch(g, actor, { playerId }) {
    if (playerId === null) {
      delete g.monarch;
      log(g, actor.id, "Il n'y a plus de monarque.");
      return;
    }
    getPlayer(g, playerId);
    setMonarch(g, playerId);
  },

  adjustPoison(g, actor, { playerId, delta }) {
    getPlayer(g, playerId);
    const sharers = lifeSharers(g, playerId);
    for (const p of sharers) p.poison = Math.max(0, p.poison + delta);
    const total = sharers[0]!.poison;
    log(g, actor.id, `${names(sharers)} ${sharers.length > 1 ? "ont" : "a"} ${plural(total, "marqueur poison", "marqueurs poison")}.`);
  },

  adjustCommanderDamage(g, actor, { playerId, commanderId, delta, affectLife }) {
    getPlayer(g, playerId);
    const commander = getCard(g, commanderId);
    if (!commander.isCommander) throw new ActionError("Cette carte n'est pas un commandant.");
    const sharers = lifeSharers(g, playerId);
    const total = Math.max(0, (g.players[playerId]!.commanderDamage[commanderId] ?? 0) + delta);
    const counted = new Set(poisonSharers(g, playerId).map((p) => p.id));
    for (const p of sharers) {
      if (counted.has(p.id)) p.commanderDamage[commanderId] = total;
      if (affectLife ?? true) p.life -= delta;
    }
    const verb = sharers.length > 1 ? (delta >= 0 ? "subissent" : "retirent") : delta >= 0 ? "subit" : "retire";
    log(
      g,
      actor.id,
      `${names(sharers)} ${verb} ${Math.abs(delta)} blessures de ${cardName(g, commander)} (total ${total}/${g.settings.commanderDamageLimit}).`,
    );
  },
};

/** « Quel mana dépenser pour … ? », « Combien de {G} dépenser pour … ? » (`choix-mana.ts`). */
const QUESTION_MANA = /^(?:Quel mana|Combien de .+) dépenser pour /;

/**
 * Comme `applyAction`, avec en plus les aides de montage d'état. Les tests remplissent la réserve largement : la question « quel mana
 * dépenser ? » (601.2h) reçoit d'office la proposition automatique. Pour la tester, passer par l'`applyAction` du moteur.
 */
export function applyAction(state: GameState, envelope: { actorId: string; action: GameAction }): ActionResult {
  let result = applyActionWith(state, envelope as ActionEnvelope, prepHandlers as never);
  while (result.ok && result.state.replacementChoice && QUESTION_MANA.test(result.state.replacementChoice.what)) {
    const { playerId, recommended } = result.state.replacementChoice;
    result = applyActionWith(result.state, { actorId: playerId, action: { type: "chooseReplacement", optionId: recommended } }, prepHandlers as never);
  }
  return result;
}

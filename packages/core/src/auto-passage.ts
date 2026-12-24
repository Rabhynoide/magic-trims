/**
 * Passages automatiques demandés par un joueur (touches 2, 6 et 0 de la barre ; 5 les annule). L'arbitre passe la priorité pour lui
 * tant que son choix le permet, aussitôt après chaque action, dans `applyAction` : la même chose sur le serveur maison et sur le
 * serveur local des parties contre les bots, et un replay se rejoue à l'identique. Seuls comptent le choix du joueur et l'état public
 * (pile, étape, cibles), jamais sa main ni son mana : un passage automatique ne révèle rien. Un joueur sans automatisme passe à la main.
 */
import type { ActionEnvelope } from "./actions.js";
import { activeTurnControl } from "./clock.js";
import { playersChoosingOpeningHand, turnDriverId } from "./modes.js";
import { pendingBlockers } from "./reducer-combat.js";
import { priorityUnits } from "./reducer-instances.js";
import { currentAutoPass } from "./reducer-mana.js";
import type { AutoPass, AutoPassMode, CardInstanceId, GameState, PlayerId } from "./types.js";

/** Nombre maximal de passages faits d'affilée après une action (garde-fou contre une boucle). */
export const AUTO_PASS_LIMIT = 500;

const cancel = (actorId: PlayerId): ActionEnvelope => ({ actorId, action: { type: "setAutoPass", mode: null } });
const pass = (actorId: PlayerId): ActionEnvelope => ({ actorId, action: { type: "passPriority" } });

/** Le sort ou la capacité vise-t-il ce joueur ou un de ses permanents ? */
function targetsPlayerOrPermanents(g: GameState, objectId: CardInstanceId, playerId: PlayerId): boolean {
  return (g.cards[objectId]?.targets ?? []).some((t) => {
    if (t.kind === "player") return t.id === playerId;
    const card = g.cards[t.id];
    return !!card && card.zone === "battlefield" && card.controllerId === playerId;
  });
}

/** La partie attend-elle la décision d'un joueur (choix en attente, bloqueurs, répartition des blessures) ? */
function waitingOnSomeone(g: GameState): boolean {
  if (g.triggerOrder?.length || g.commanderChoices?.length || g.legendChoices?.length) return true;
  if (g.replacementChoice || g.pendingCast || g.pendingMana || g.nameTypeChoice) return true;
  if (g.turn.step === "declareBlockers" && pendingBlockers(g).length > 0) return true;
  return g.turn.step === "combatDamage" && (g.combat?.damagePending?.length ?? 0) > 0;
}

/**
 * Le prochain passage automatique à faire, ou `null`. Un `setAutoPass` à `null` met fin à un automatisme : tour changé, pile vide
 * ou nouvel objet pour la touche 2, sort ou capacité qui vise le joueur ou ses permanents pour 6 et 0, étape de fin atteinte pour 0.
 */
export function nextAutoStep(g: GameState): ActionEnvelope | null {
  if (playersChoosingOpeningHand(g).length > 0 || activeTurnControl(g)) return null;
  for (const p of Object.values(g.players)) {
    if (!p.autoPass) continue;
    const auto = currentAutoPass(g, p);
    if (!auto) return cancel(p.id);
    if (auto.mode === "response" && g.stack.length === 0 && !(auto.passNow && g.priority?.playerId === p.id)) return cancel(p.id);
    if (auto.mode === "endStep" && g.turn.step === "cleanup") return cancel(p.id);
  }
  if (g.priority) {
    const holder = g.priority.playerId;
    const unit = priorityUnits(g).find((u) => u.includes(holder)) ?? [holder];
    for (const id of unit) {
      const auto = currentAutoPass(g, g.players[id]!);
      if (!auto) continue;
      if (auto.passNow) return pass(id);
      const fresh = g.stack.filter((x) => !auto.known.includes(x));
      if (auto.mode === "response") return fresh.length > 0 ? cancel(id) : pass(id);
      if (fresh.some((x) => targetsPlayerOrPermanents(g, x, id))) return cancel(id);
      if (auto.mode === "endStep" && g.turn.step === "end") return cancel(id);
      return pass(id);
    }
    return null;
  }
  // Pile vide, personne n'a la priorité : le joueur actif avance (6 : fin du tour ; 0 : jusqu'à l'étape de fin).
  if (g.stack.length > 0) return null;
  const driver = g.players[turnDriverId(g)]!;
  const auto = currentAutoPass(g, driver);
  if (!auto) return null;
  if (auto.mode === "endStep" && g.turn.step === "end") return cancel(driver.id);
  if (waitingOnSomeone(g)) return null;
  return { actorId: driver.id, action: auto.mode === "turn" ? { type: "passTurn" } : { type: "nextStep", to: "end" } };
}

/** Ce qui doit changer quand un passage automatique avance la partie (sinon il est sans effet et prend fin). */
export function progressKey(g: GameState): string {
  return JSON.stringify([g.turn.number, g.turn.activePlayerId, g.turn.step, g.combat?.damagePasses ?? [], g.priority, g.stack]);
}

const AUTO_PASS_TEXTS: Record<AutoPassMode, string> = {
  response: "Passe jusqu'à une réponse",
  turn: "Passe jusqu'à la fin du tour",
  endStep: "Passe jusqu'à l'étape de fin",
};

/** Texte du bandeau de l'automatisme en cours du joueur (sa vue seulement), ou `null` s'il n'en a pas. */
export function autoPassBanner(view: { turn: { number: number }; players: Record<PlayerId, { autoPass?: AutoPass }> }, viewerId: PlayerId): string | null {
  const auto = view.players[viewerId]?.autoPass;
  if (!auto || auto.turn !== view.turn.number) return null;
  return `${AUTO_PASS_TEXTS[auto.mode]} · 5 pour annuler`;
}

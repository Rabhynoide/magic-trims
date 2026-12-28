/**
 * 727 : recommencer la partie (Karn Liberated −14). L'effet marque la partie (`g.restartPending`) ; la capacité finit de se résoudre,
 * puis la partie est refaite : les cartes de chaque joueur (sauf celles que l'effet laisse en exil, 727.5) retournent dans sa bibliothèque
 * (ou sa zone de commandement), on mélange, chacun repioche sept cartes et peut faire un mulligan ; le joueur qui a recommencé la partie joue
 * en premier (727.1a). Les cartes laissées en exil arrivent sur le champ de bataille sous son contrôle juste avant le premier dégagement (727.4).
 */
import { editCardOf } from "./etat-copie.js";
import { cartesRepresentees } from "./invariants.js";
import { emptyPool } from "./mana.js";
import { playersChoosingOpeningHand } from "./modes.js";
import { log, moveCardTo, newInstance, plural, shuffleZone } from "./reducer.js";
import { faceUpSchemes, schemeToBottom } from "./reducer-machinations.js";
import type { CardInstanceId, GameState, PlayerState, Zone } from "./types.js";

const OPENING_HAND_SIZE = 7;
/** Les zones partagées (plans, machinations) ne font pas partie des cartes qui retournent en bibliothèque. */
const KEPT_ZONES: Zone[] = ["planarDeck", "plane", "schemes"];
/** Ce que la nouvelle partie garde de l'état de la précédente. */
const KEPT_FIELDS = new Set(["id", "version", "settings", "turnOrder", "teams", "players", "cards", "cardData", "rngState", "log", "archenemyId", "planarDeck", "plane", "turn", "stack", "priority", "combat", "monarch"]);

export function performRestart(g: GameState): void {
  const pending = g.restartPending;
  if (!pending) return;
  const keep = new Set(pending.keep);
  const alive = g.turnOrder.filter((id) => !g.players[id]!.hasConceded);
  // 727.2 (et 400.7) : la carte revient telle qu'imprimée, sans copie (`copyBaseId`), niveau de Classe ni Salle.
  // 727.2 : toutes les cartes de la partie, où qu'elles soient, sont dans la nouvelle ; la propriété ne change pas.
  // 314.2 : les machinations restent dans la zone de commandement ; celles face visible retournent dans la pioche de leur propriétaire.
  for (const card of faceUpSchemes(g)) schemeToBottom(g, card.instanceId);
  const rebuild: { cardId: string; ownerId: string; commander: boolean }[] = [];
  for (const card of Object.values(g.cards)) {
    if (keep.has(card.instanceId) || KEPT_ZONES.includes(card.zone)) continue;
    const data = g.cardData[card.cardId];
    if ((card.isToken && !card.merged) || card.ability || data?.typeLine === "Emblem" || !alive.includes(card.ownerId)) {
      delete g.cards[card.instanceId];
      continue;
    }
    // Un permanent fusionné ou muté rend toutes ses cartes (712.21, 730.3).
    for (const k of cartesRepresentees(card)) rebuild.push({ cardId: k.cardId, ownerId: k.ownerId, commander: !!k.isCommander });
    delete g.cards[card.instanceId];
  }
  // État de la partie : on ne garde que ce qui est écrit dans `KEPT_FIELDS`.
  for (const key of Object.keys(g)) if (!KEPT_FIELDS.has(key)) delete (g as unknown as Record<string, unknown>)[key];
  // 103.5c : la nouvelle partie n'a un premier mulligan gratuit que si elle commence à plus de deux joueurs.
  if (alive.length <= 2) g.settings = { ...g.settings, freeFirstMulligan: false };
  g.stack = [];
  g.priority = null;
  g.combat = null;
  delete g.monarch;
  // 727.1a : le joueur qui a recommencé la partie joue en premier (l'ordre autour de la table reste le même).
  const at = Math.max(0, g.turnOrder.indexOf(pending.controllerId));
  g.turnOrder = [...g.turnOrder.slice(at), ...g.turnOrder.slice(0, at)];
  g.teams = g.teams.map((t) => g.turnOrder.filter((id) => t.includes(id)));
  g.turn = { number: 1, activePlayerId: g.turnOrder[0]!, step: "upkeep", planarDieRolls: 0 };
  for (const id of g.turnOrder) {
    const old = g.players[id]!;
    const fresh: PlayerState = {
      id: old.id,
      name: old.name,
      ...(old.sleeve ? { sleeve: old.sleeve } : {}),
      life: id === g.archenemyId ? g.settings.archenemyLife : g.settings.startingLife,
      poison: 0,
      commanderDamage: {},
      counters: {},
      zones: { library: [], hand: [], battlefield: [], graveyard: [], exile: [], command: [], schemes: old.zones.schemes, phasedOut: [] },
      commanderCasts: {},
      mulligans: 0,
      mulliganBottom: 0,
      handKept: old.hasConceded ? true : false,
      manaPool: emptyPool(),
      landsPlayed: 0,
      hasConceded: old.hasConceded,
      ...(old.priorityStops ? { priorityStops: old.priorityStops } : {}),
      ...(old.autoMana ? { autoMana: true as const } : {}),
    };
    // Les cartes laissées en exil restent dans leur zone.
    for (const cardId of pending.keep) if (g.cards[cardId]?.ownerId === id) fresh.zones.exile.push(cardId);
    g.players[id] = fresh;
  }
  for (const r of rebuild) {
    const p = g.players[r.ownerId]!;
    if (r.commander) {
      const instance = newInstance(g, r.cardId, r.ownerId, "command");
      instance.isCommander = true;
      instance.revealedTo = [...g.turnOrder];
      p.zones.command.push(instance.instanceId);
    } else p.zones.library.push(newInstance(g, r.cardId, r.ownerId, "library").instanceId);
  }
  for (const id of alive) {
    const p = g.players[id]!;
    shuffleZone(g, p.zones.library);
    if (p.zones.schemes.length > 0) shuffleZone(g, p.zones.schemes);
    for (let i = 0; i < OPENING_HAND_SIZE && p.zones.library.length > 0; i++) moveCardTo(g, p.zones.library[0]!, "hand", "top");
  }
  // 727.4 : la suite de l'effet attend que chacun ait gardé sa main (`finishRestart`).
  if (pending.putOnBattlefield && pending.keep.length > 0) g.restartReturn = { controllerId: pending.controllerId, cardIds: [...pending.keep] };
  log(g, null, `La partie est recommencée (727) : ${g.players[pending.controllerId]!.name} joue en premier. Chacun garde sa main de départ ou prend un mulligan.`);
}

/**
 * 727.4 : une fois toutes les mains de départ gardées, juste avant le premier dégagement, les cartes laissées en exil arrivent sur le champ
 * de bataille ; leurs capacités déclenchées vont ensuite sur la pile à l'entretien. Avant la fin des mulligans, l'ordre de ces capacités
 * et leurs cibles étaient demandés alors que seul le choix des mains est permis : plus personne ne pouvait jouer (#456).
 */
export function finishRestart(g: GameState): void {
  const pending = g.restartReturn;
  if (!pending || playersChoosingOpeningHand(g).length > 0) return;
  delete g.restartReturn;
  // 800.4a : l'effet d'un joueur qui a quitté la partie ne met plus rien sur le champ de bataille.
  if (g.players[pending.controllerId]!.hasConceded) return;
  const back = pending.cardIds.filter((id) => g.cards[id]?.zone === "exile");
  if (back.length === 0) return;
  log(g, null, `${plural(back.length, "carte")} laissée${back.length > 1 ? "s" : ""} en exil ${back.length > 1 ? "arrivent" : "arrive"} sur le champ de bataille sous le contrôle de ${g.players[pending.controllerId]!.name}.`);
  for (const id of back) {
    moveCardTo(g, id, "battlefield", "top", { controllerId: pending.controllerId });
    // 302.6 : contrôlée sans interruption depuis le début de son premier tour, une créature peut attaquer.
    const card = g.cards[id];
    if (card?.zone === "battlefield") delete editCardOf(g, card).summoningSick;
  }
}

/**
 * La partie vue par un bot, sous la forme d'un `GameState` sur lequel ses fonctions de choix tournent telles quelles
 * (bots des tables en ligne, docs/serveur-maison.md).
 *
 * Sur une table du serveur en ligne, ce n'est pas le serveur qui fait réfléchir les bots : il envoie cet état à
 * l'appli d'un joueur (le pilote), qui choisit le coup et le renvoie. L'appli ne doit rien apprendre de plus que ce
 * que le bot a le droit de voir : on part de l'état complet et on retire tout ce que `viewFor` cache à ce joueur.
 *
 * - Une carte que le bot ne voit pas (`canSee`) devient une « carte cachée » sans données (`HIDDEN_CARD_ID`), avec
 *   seulement ce qui est public (zone, propriétaire, engagée, marqueurs, blessures, face cachée…).
 * - Dans les zones cachées et ordonnées (bibliothèques, plans, machinations), elle reçoit en plus un identifiant tiré
 *   au hasard à chaque envoi (comme `viewFor`, qui n'y donne aucun identifiant) : on ne peut pas suivre une carte
 *   d'un envoi à l'autre ni retrouver l'ordre d'une bibliothèque. Toute mention de l'ancien identifiant dans l'état
 *   (déclencheurs, choix, effets) est remplacée par le nouveau. `aliases` garde la correspondance côté serveur, pour
 *   traduire un coup qui en mentionnerait une (`restoreBotAction`).
 * - Les données des cartes qui ne servent plus qu'à des cartes cachées sont retirées (`cardData`).
 * - Choix secrets d'un autre joueur (nombre de The Toymaker's Trap, adversaire de Stalking Leonin, votes secrets,
 *   options privées d'un remplacement, miracle) : retirés, comme dans `viewFor`.
 * - La graine du hasard est remplacée (sinon les mélanges, pièces et dés à venir seraient connus).
 * - Le journal est raccourci (il ne sert pas aux choix, et il est déjà envoyé à chaque joueur).
 *
 * Ce que voit le bot : comme un joueur (sa main, ce qui lui est révélé, les cartes de sa bibliothèque qu'un effet lui
 * fait regarder pour choisir, et tout ce que voit le joueur dont il contrôle le tour, 722). Le pilote voit donc la
 * main du bot (accepté par le user) mais jamais celle des autres joueurs.
 */
import type { GameAction } from "../actions.js";
import { activeTurnControl } from "../clock.js";
import { canSee } from "../reducer.js";
import { nextRandom } from "../rng.js";
import { HIDDEN_ORDERED_ZONES, type CardData, type CardInstance, type CardInstanceId, type GameState, type PlayerId } from "../types.js";

/** Identifiant des données d'une carte cachée (aucune ligne de texte, aucun type : elle ne se joue pas). */
export const HIDDEN_CARD_ID = "carte-cachee";

const HIDDEN_CARD_DATA: CardData = Object.freeze({
  id: HIDDEN_CARD_ID,
  oracleId: HIDDEN_CARD_ID,
  name: "Carte cachée",
  manaCost: "",
  manaValue: 0,
  typeLine: "",
  oracleText: "",
  colors: [],
  colorIdentity: [],
  keywords: [],
  commanderLegality: "not_legal",
  set: "",
  collectorNumber: "",
}) as CardData;

/** Lignes du journal gardées (le bot ne le lit pas ; les nouvelles lignes continuent la numérotation). */
const LOG_KEPT = 20;

export interface BotState {
  /** La partie telle que le bot la voit. */
  state: GameState;
  /** Identifiant donné à une carte cachée → son vrai identifiant. À garder côté serveur, jamais à envoyer. */
  aliases: Record<string, CardInstanceId>;
}

/** Les champs publics d'une carte que le joueur ne voit pas (les mêmes que la carte cachée de `viewFor`, plus ce qui sert aux règles). */
const PUBLIC_FIELDS = [
  "ownerId",
  "controllerId",
  "zone",
  "tapped",
  "faceDown",
  "manifested",
  "attachedTo",
  "attachedPlayer",
  "damage",
  "summoningSick",
  "enteredTurn",
  "enteredUnder",
  "timestamp",
  "phasedOutIndirectly",
  "foretold",
  "exiledWith",
  "exileLink",
  "exiledUntilLeaves",
  "suspended",
  "goadedBy",
] as const satisfies readonly (keyof CardInstance)[];

/**
 * L'état de la partie que l'on peut confier à l'appli qui pilote le bot `botId`. `seed` : graine neuve pour le
 * hasard (tirée au hasard par le serveur à chaque envoi).
 */
export function botStateFor(g: GameState, botId: PlayerId, seed: number): BotState {
  const control = activeTurnControl(g);
  // 722 : le contrôleur du tour d'un joueur voit tout ce que ce joueur voit.
  const viewers = control?.controllerId === botId ? [botId, control.controlledId] : [botId];
  // Cartes de sa main ou de sa bibliothèque qu'un effet lui fait regarder pour choisir (comme `viewFor`).
  const looked = new Set<CardInstanceId>();
  const rc = g.replacementChoice;
  if (rc && viewers.includes(rc.playerId)) {
    for (const o of rc.options) {
      const card = g.cards[o.cardId ?? o.id];
      if (card && card.ownerId === rc.playerId && (card.zone === "library" || card.zone === "hand")) looked.add(card.instanceId);
    }
  }
  const visible = (card: CardInstance) => looked.has(card.instanceId) || viewers.some((v) => canSee(g, card, v));

  // Identifiants neufs pour les cartes cachées des zones ordonnées.
  let rng = seed >>> 0 || 1;
  const fresh = (): string => {
    let id: string;
    do {
      id = "c";
      for (let i = 0; i < 2; i++) {
        const r = nextRandom(rng);
        rng = r.state;
        id += Math.floor(r.value * 2 ** 32).toString(36).padStart(7, "0");
      }
    } while (g.cards[id]);
    return id;
  };
  const rename = new Map<string, string>();
  const hidden = new Set<CardInstanceId>();
  for (const card of Object.values(g.cards)) {
    if (visible(card)) continue;
    hidden.add(card.instanceId);
    if (HIDDEN_ORDERED_ZONES.has(card.zone)) rename.set(card.instanceId, fresh());
  }

  // Copie de tout l'état, sauf les cartes cachées (reconstruites) et ce qui est retiré plus bas.
  const copy = (v: unknown): unknown => {
    if (typeof v === "string") return rename.get(v) ?? v;
    if (v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map(copy);
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[rename.get(k) ?? k] = copy(x);
    return out;
  };
  const { cards, cardData, log, rngState: _rng, ...rest } = g;
  const state = copy(rest) as GameState;
  state.cards = {};
  for (const card of Object.values(cards)) {
    if (hidden.has(card.instanceId)) {
      const anon = {
        instanceId: rename.get(card.instanceId) ?? card.instanceId,
        cardId: HIDDEN_CARD_ID,
        faceIndex: 0,
        isToken: false,
        isCommander: false,
        revealedTo: [],
        counters: { ...card.counters },
      } as unknown as CardInstance;
      for (const f of PUBLIC_FIELDS) if (card[f] !== undefined) (anon as unknown as Record<string, unknown>)[f] = copy(card[f]);
      state.cards[anon.instanceId] = anon;
      continue;
    }
    const c = copy(card) as CardInstance;
    // Choix secrets d'un autre joueur (mêmes règles que `viewFor`).
    if (!viewers.includes(card.controllerId)) {
      if (c.choices) for (const k of Object.keys(c.choices)) if (Number(k) <= -55000 && Number(k) > -56000 && -Number(k) % 10 === 0) delete c.choices[Number(k)];
      if (!card.secretRevealed) delete c.secretPlayer;
    }
    if (c.choices && card.secretVotes) for (const k of Object.keys(c.choices)) if (Number(k) <= -25000 && Number(k) > -26000) delete c.choices[Number(k)];
    state.cards[c.instanceId] = c;
  }

  // Miracle, arrêts et passage automatique d'un autre joueur : informations privées (l'appli qui pilote le bot est celle d'un joueur).
  for (const [id, p] of Object.entries(state.players)) {
    if (viewers.includes(id)) continue;
    delete p.miracleOffer;
    delete p.priorityStops;
    delete p.autoPass;
  }

  // Options privées d'un autre joueur : on sait seulement qu'il choisit (ses réponses et l'action en cours sont retirées).
  if (rc?.secret && !viewers.includes(rc.playerId) && state.replacementChoice) {
    state.replacementChoice = {
      ...state.replacementChoice,
      what: `${g.players[rc.playerId]?.name ?? "Un joueur"} choisit parmi des cartes cachées.`,
      options: rc.options.map((_, i) => ({ id: `option-${i + 1}`, label: `Option ${i + 1}` })),
      recommended: "option-1",
      envelope: { actorId: rc.playerId, action: { type: "passPriority" } },
      answers: [],
    };
  }

  // Données des cartes : seulement celles que l'état mentionne encore (cartes visibles, jetons, effets).
  const mentioned = new Set<string>();
  const collect = (v: unknown): void => {
    if (typeof v === "string") mentioned.add(v);
    else if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === "object") for (const x of Object.values(v)) collect(x);
  };
  collect(state);
  state.cardData = { [HIDDEN_CARD_ID]: HIDDEN_CARD_DATA };
  for (const [id, data] of Object.entries(cardData)) if (mentioned.has(id)) state.cardData[id] = data;

  state.log = log.slice(-LOG_KEPT).map((e) => ({ ...e }));
  state.rngState = nextRandom(rng).state;

  const aliases: Record<string, CardInstanceId> = {};
  for (const [real, alias] of rename) aliases[alias] = real;
  return { state, aliases };
}

/** Le coup choisi par le pilote, avec les vrais identifiants des cartes renommées (`BotState.aliases`). */
export function restoreBotAction(action: GameAction, aliases: Record<string, CardInstanceId>): GameAction {
  const back = (v: unknown): unknown => {
    if (typeof v === "string") return Object.hasOwn(aliases, v) ? aliases[v] : v;
    if (v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map(back);
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[Object.hasOwn(aliases, k) ? aliases[k]! : k] = back(x);
    return out;
  };
  return back(action) as GameAction;
}

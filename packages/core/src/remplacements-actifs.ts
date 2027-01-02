/**
 * Application des remplacements de `statics-remplacements.ts` : les statiques d'une sorte en vigueur (permanents, puis effets « until end of turn » de
 * `GameState.statiquesTour`), et l'exécution immédiate de ce qui arrive à la place d'un événement (614.6, 614.11a).
 */
import type { Effect, Target } from "./effects-types.js";
import { areTeammates } from "./modes.js";
import { cardName, drawCards, log, transformPermanent } from "./reducer-divers.js";
import { replaceWhoMatches } from "./reducer-degats.js";
import { applySpellEffects } from "./reducer-effets.js";
import { V } from "./reducer-variables.js";
import { resolveReplacements, type Replacement } from "./replacement.js";
import { statiquesEnVigueur, type StatiqueEnVigueur } from "./statiques-en-vigueur.js";
import { cardTypeLine } from "./statics-comptage.js";
import { matchesPermanent, type StaticAbility } from "./statics-types.js";
import type { CardInstance, GameState, PlayerId, PlayerState } from "./types.js";

interface StatiqueActif<K extends StaticAbility["kind"]> extends StatiqueEnVigueur<K> {
  nom: string;
}

/** Les statiques de ces sortes, conditions vérifiées, avec le nom de leur source (`statiquesEnVigueur`) ; `playerId` : seulement ceux que contrôle ce joueur. */
export function statiquesActifs<K extends StaticAbility["kind"]>(g: GameState, playerId: PlayerId | undefined, ...kinds: K[]): StatiqueActif<K>[] {
  return statiquesEnVigueur(g, playerId, ...kinds).map((a) => ({ ...a, nom: a.nomDEffet ?? cardName(g, a.source) }));
}

/** Phyrexian Unlife : à 0 PV ou moins, toutes les blessures sont infligées à ce joueur comme si leur source avait l'infection (702.90b). */
export const infecteSansPv = (g: GameState, playerId: PlayerId): boolean => (g.players[playerId]?.life ?? 1) <= 0 && statiquesActifs(g, playerId, "infectSansPv").length > 0;

/** Deification : combien de marqueurs de loyauté ces blessures retirent ; tous, sauf un si l'effet s'applique à ce planeswalker. */
export function loyautePerdue(g: GameState, card: CardInstance, amount: number): number {
  const loyaute = card.counters["loyalty"] ?? 0;
  if (loyaute === 0 || amount < loyaute) return amount;
  const protege = statiquesActifs(g, card.controllerId, "dernierLoyaute").some(({ source }) => !!source.chosenType && new RegExp(`\\b${source.chosenType}\\b`).test(cardTypeLine(g, card).split("—")[1] ?? ""))
    && g.players[card.controllerId]!.zones.battlefield.some((id) => /\bCreature\b/.test(cardTypeLine(g, g.cards[id]!)));
  return protege ? loyaute - 1 : amount;
}

/** 614.6 : exécute sur-le-champ ce qui arrive à la place d'un événement ; `controllerId` joue l'effet, `amount` vaut « that many » et `cardId` « that creature ». */
export function executerRemplacement(g: GameState, source: CardInstance, controllerId: PlayerId, effets: Effect[], ev: { amount?: number; playerId?: PlayerId; cardId?: string; stats?: { power: number; toughness: number }; targets?: Target[]; legal?: boolean[] } = {}): void {
  const base = source.ability ?? { sourceId: source.instanceId, sourceName: cardName(g, source), text: "", index: -1, faceIndex: 0 };
  const src: CardInstance = { ...source, controllerId, choices: undefined, ability: { ...base, ...(ev.amount !== undefined ? { eventAmount: ev.amount } : {}), ...(ev.playerId ? { eventPlayerId: ev.playerId } : {}), ...(ev.cardId ? { eventCardId: ev.cardId } : {}), ...(ev.stats ? { eventStats: ev.stats } : {}) } };
  applySpellEffects(g, src, effets, ev.targets ?? [], ev.legal ?? (ev.targets ?? []).map(() => true));
}

/** 614.5 : pendant ce qui remplace une pioche, l'effet `rid` ne s'applique pas aux pioches qu'il cause. */
export function sansCesPioches<T>(rids: Iterable<string>, run: () => T): T {
  const avant = V.piochesRemplacees;
  V.piochesRemplacees = new Set([...(avant ?? []), ...rids]);
  try {
    return run();
  } finally {
    V.piochesRemplacees = avant;
  }
}

/** Dr. Joseph M'Benga, Pir, Vizier of Remedies… : les remplacements des marqueurs mis sur `card`, ou donnés au joueur `joueur` (614.1a). */
export function remplacementsDeMarqueurs(g: GameState, sur: { card: CardInstance } | { joueur: PlayerId }, sorte: string): Replacement<{ n: number }>[] {
  const out: Replacement<{ n: number }>[] = [];
  for (const { s, id, source, controllerId, nom } of statiquesActifs(g, undefined, "marqueursRemplaces")) {
    if ((s.sorte && s.sorte !== sorte) || (s.acteur && V.countersActor !== controllerId)) continue;
    if ("card" in sur) {
      const c = sur.card;
      // Un permanent qui arrive avec des marqueurs n'est pas encore là pour remplacer ses propres marqueurs, sauf s'il parle de lui-même (614.12).
      if (source.instanceId === V.arrivee && source.instanceId === c.instanceId && !s.soi) continue;
      const touche = s.soi ? c.instanceId === source.instanceId : s.equipe ? c.controllerId === controllerId || areTeammates(g, c.controllerId, controllerId) : !!s.sur && matchesPermanent(g, c, s.sur, controllerId);
      if (!touche) continue;
    } else if (!s.joueur || sur.joueur !== controllerId) continue;
    out.push({
      id,
      label: `${nom} : ${s.fois ? "deux fois plus de marqueurs" : s.plus! < 0 ? "un marqueur de moins" : "un marqueur de plus"}`,
      applies: (e) => e.n > 0,
      apply: (e) => ({ n: s.fois ? e.n * s.fois : Math.max(0, e.n + s.plus!) }),
    });
  }
  return out;
}

/** Bruvac, The Water Crystal : le nombre de cartes que ce joueur meule vraiment (614.1a ; l'ordre est au choix du joueur qui meule, 616.1). */
export function nombreMeule(g: GameState, playerId: PlayerId, n: number): number {
  if (n <= 0) return n;
  const reps = statiquesActifs(g, undefined, "meuleRemplacee")
    .filter((a) => replaceWhoMatches(g, a.s.qui, a.controllerId, playerId))
    .map((a): Replacement<{ n: number }> => ({ id: a.id, label: `${a.nom} : ${a.s.fois ? "deux fois plus de cartes" : `${a.s.plus} cartes de plus`}`, applies: (e) => e.n > 0, apply: (e) => ({ n: a.s.fois ? e.n * a.s.fois : e.n + a.s.plus! }) }));
  return reps.length ? resolveReplacements({ n }, reps, { score: (e) => e.n, chooser: { playerId, what: `Cartes meulées par ${g.players[playerId]!.name}` } }).event.n : n;
}

/** Kenessos, Eligeth : le regard de N cartes de ce joueur (701.22b : un regard de 0 n'a pas lieu) ; `null` : des pioches l'ont remplacé en entier. */
export function regardRemplace(g: GameState, player: PlayerState, n: number): number | null {
  if (n <= 0) return n;
  type Regard = { n: number; pioche: boolean };
  const reps = statiquesActifs(g, player.id, "regardRemplace").map((a): Replacement<Regard> => ({
    id: a.id,
    label: `${a.nom} : ${a.s.pioche ? "piocher autant de cartes à la place" : "regarder une carte de plus"}`,
    applies: (e) => !e.pioche,
    apply: (e) => (a.s.pioche ? { ...e, pioche: true } : { ...e, n: e.n + a.s.plus! }),
  }));
  if (reps.length === 0) return n;
  const { event } = resolveReplacements<Regard>({ n, pioche: false }, reps, { score: (e) => -e.n - (e.pioche ? 100 : 0), chooser: { playerId: player.id, what: `Regard de ${player.name}` } });
  if (!event.pioche) return event.n;
  log(g, null, `${player.name} pioche au lieu de regarder les cartes du dessus de sa bibliothèque.`);
  drawCards(g, player, event.n);
  return null;
}

/** Topography Tracker, Leader : ce qui s'ajoute quand cette créature explorerait ou connive : N explorations de plus par effet (614.5), ou N cartes piochées avant. */
export function actionsRemplacees(g: GameState, card: CardInstance | undefined, action: "explore" | "connive"): { fois: number; pioches: number; regards: StatiqueActif<"actionRemplacee">[] } {
  const out = { fois: 1, pioches: 0, regards: [] as StatiqueActif<"actionRemplacee">[] };
  if (!card) return out;
  for (const a of statiquesActifs(g, undefined, "actionRemplacee")) {
    if (a.s.action !== action || !matchesPermanent(g, card, a.s.filter, a.controllerId)) continue;
    if (a.s.op === "deuxFois") out.fois *= 2;
    else if (a.s.op === "piocherAvant") out.pioches++;
    else out.regards.push(a);
  }
  return out;
}

/** Ali from Cairo, Worship, Elderscale Wurm : des blessures ne font pas descendre ce joueur sous N points de vie (120.3a) ; la perte qui reste. */
export function plafonnerPerte(g: GameState, p: PlayerState, perte: number): number {
  const planchers = statiquesActifs(g, undefined, "plancherPv").filter((a) => a.controllerId === p.id || (g.settings.sharedTeamLife && areTeammates(g, a.controllerId, p.id)));
  if (planchers.length === 0) return perte;
  const pv = Math.max(...planchers.map((a) => a.s.pv));
  const reste = Math.min(perte, Math.max(0, p.life - pv));
  if (reste < perte) log(g, null, `${planchers.find((a) => a.s.pv === pv)!.nom} : ces blessures ne font pas descendre ${p.name} sous ${pv} PV.`);
  return reste;
}

/** Enduring Angel : le total de points de vie serait réduit à 0 ou moins : la créature se transforme et le total devient 3 ; si elle ne se transforme pas, le joueur perd (614.1a). */
export function pvSousZero(g: GameState, p: PlayerState): void {
  if (p.life > 0) return;
  const a = statiquesActifs(g, p.id, "pvSousZero")[0];
  if (!a) return;
  const transforme = transformPermanent(g, g.cards[a.source.instanceId]!);
  for (const x of g.settings.sharedTeamLife ? Object.values(g.players).filter((q) => q.id === p.id || areTeammates(g, q.id, p.id)) : [p]) x.life = a.s.pv;
  log(g, null, `${a.nom} : le total de vie de ${p.name} devient ${a.s.pv}.`);
  if (!transforme) p.lostReason = a.nom;
}

/** Exquisite Archangel, The Golden Throne, Lich's Mirror, Stunning Reversal : la défaite de ce joueur est remplacée (104.3, 614.1a) ; vrai si elle n'a pas lieu. */
export function defaiteEstRemplacee(g: GameState, p: PlayerState): boolean {
  if (p.hasConceded) return false;
  const actifs = statiquesActifs(g, p.id, "defaiteRemplacee");
  if (actifs.length === 0) return false;
  const reps = actifs.map((a): Replacement<{ perd: boolean }> => ({
    id: a.id,
    label: a.nom,
    applies: (e) => e.perd,
    apply: () => ({ perd: false }),
    commit: () => {
      log(g, null, `${p.name} ne perd pas la partie : ${a.nom} s'applique à la place.`);
      // Les causes ponctuelles sont soldées : la bibliothèque vide n'est vérifiée que depuis le contrôle précédent (704.5b).
      delete p.drewFromEmpty;
      delete p.lostReason;
      a.consommer?.();
      executerRemplacement(g, a.source, p.id, a.s.effets);
    },
  }));
  return !resolveReplacements({ perd: true }, reps, { score: (e) => (e.perd ? 1 : 0), chooser: { playerId: p.id, what: `Défaite de ${p.name}` } }).event.perd;
}

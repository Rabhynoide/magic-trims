/**
 * Invariants d'un état de partie : ce qui doit être vrai à tout instant, quoi que fassent les cartes.
 * Sert au benchmark de recherche de bugs (`scripts/bots/benchmark.mts`, `simulation.ts`) ; le moteur ne l'appelle pas
 * en jeu normal. Chaque message commence par une famille stable (avant « : ») pour regrouper les cas.
 */
import { PLAYER_ZONES, type CardInstance, type CardInstanceId, type GameState } from "./types.js";

const label = (g: GameState, id: CardInstanceId): string => {
  const c = g.cards[id];
  const name = c ? (g.cardData[c.cardId]?.name ?? c.cardId) : "?";
  return `${name} (${id})`;
};

/** Les violations de l'état `g` (liste vide si tout est cohérent). `baseline` : le nombre de cartes de chaque joueur au début de la partie (`deckBaseline`) : il ne change jamais. */
export function checkInvariants(g: GameState, baseline?: DeckBaseline): string[] {
  const out: string[] = [];
  const where = new Map<CardInstanceId, string[]>();
  const put = (id: CardInstanceId, zone: string) => {
    const w = where.get(id);
    if (w) w.push(zone);
    else where.set(id, [zone]);
  };
  for (const p of Object.values(g.players)) {
    for (const z of PLAYER_ZONES) for (const id of p.zones[z] ?? []) put(id, z);
  }
  for (const id of g.stack) put(id, "stack");
  for (const id of g.planarDeck ?? []) put(id, "planarDeck");
  for (const id of g.plane ?? []) put(id, "plane");

  for (const [id, zones] of where) {
    const c = g.cards[id];
    if (!c) {
      out.push(`Carte fantôme : (${id}) listée en ${zones.join(", ")} mais absente de l'état`);
      continue;
    }
    if (zones.length > 1) out.push(`Carte dans plusieurs zones : ${label(g, id)} en ${zones.join(" et ")}`);
    else if (zones[0] !== c.zone) out.push(`Zone incohérente : ${label(g, id)} listée en ${zones[0]} mais marquée ${c.zone}`);
  }
  for (const c of Object.values(g.cards)) {
    if (!where.has(c.instanceId)) {
      // Un jeton disparaît dans les autres zones que le champ de bataille (704.5d), et les objets de la zone de commandement
      // qui ne sont pas des cartes du deck (Radiation, vitesse, l'initiative, donjons) n'ont pas de liste : normal.
      if (!c.isToken && c.zone !== "command") out.push(`Carte hors de toute zone : ${label(g, c.instanceId)} marquée ${c.zone}`);
    }
    if (!g.players[c.ownerId]) out.push(`Propriétaire inconnu : ${label(g, c.instanceId)} appartient à ${c.ownerId}`);
    if (!g.players[c.controllerId]) out.push(`Contrôleur inconnu : ${label(g, c.instanceId)} contrôlée par ${c.controllerId}`);
    for (const [k, v] of Object.entries(c.counters ?? {})) {
      if (!Number.isFinite(v) || !Number.isInteger(v) || v < 0) out.push(`Marqueur invalide : ${label(g, c.instanceId)} a ${v} marqueur ${k}`);
    }
    if (c.attachedTo && !g.cards[c.attachedTo]) out.push(`Attachement orphelin : ${label(g, c.instanceId)} attachée à (${c.attachedTo}), absente de l'état`);
    // Un permanent mis hors phase reste attaché (702.26 : les attachements changent de phase avec leur hôte).
    if (c.attachedTo && c.zone !== "battlefield" && c.zone !== "phasedOut") out.push(`Attachement hors du champ de bataille : ${label(g, c.instanceId)} en ${c.zone} reste attachée`);
    if (c.zone === "library" && c.tapped) out.push(`Carte engagée en bibliothèque : ${label(g, c.instanceId)}`);
  }
  for (const p of Object.values(g.players)) {
    if (!Number.isFinite(p.life)) out.push(`Points de vie invalides : ${p.name} a ${p.life}`);
    if (!Number.isInteger(p.poison) || p.poison < 0) out.push(`Poison invalide : ${p.name} a ${p.poison}`);
    for (const [k, v] of Object.entries(p.counters ?? {})) {
      if (!Number.isFinite(v) || v < 0) out.push(`Marqueur de joueur invalide : ${p.name} a ${v} marqueur ${k}`);
    }
    for (const [k, v] of Object.entries(p.commanderDamage ?? {})) {
      if (!Number.isFinite(v) || v < 0) out.push(`Blessures de commandant invalides : ${p.name} a ${v} de ${k}`);
    }
  }
  if (baseline) {
    const now = countDeckCards(g, baseline.dataIds);
    for (const p of Object.values(g.players)) {
      // 727.2 : au redémarrage de la partie (Karn Liberated −14), les cartes d'un joueur déjà parti ne reviennent pas (sauf celles que Karn laisse en exil) : elles ont quitté la partie (800.4a).
      if (p.hasConceded && (now[p.id] ?? 0) < baseline.counts[p.id]!) continue;
      if ((now[p.id] ?? 0) !== baseline.counts[p.id]) out.push(`Cartes perdues ou créées : ${p.name} possède ${now[p.id] ?? 0} cartes de son deck au lieu de ${baseline.counts[p.id]}`);
    }
  }
  if (g.priority && !g.players[g.priority.playerId]) out.push(`Priorité invalide : joueur ${g.priority.playerId} inconnu`);
  if (!g.players[g.turn.activePlayerId]) out.push(`Joueur actif invalide : ${g.turn.activePlayerId}`);
  return out;
}

/** Nombre de cartes du deck de chaque joueur au début de la partie (les identifiants d'instance changent à chaque mélange, pas les données). */
interface DeckBaseline { dataIds: string[]; counts: Record<string, number> }

// Une copie (Clone, Spark Double, Aurora Shifter) compte pour sa vraie carte (`copyBaseId`). Hors jetons, capacités sur la pile et objets sans carte de deck (Radiation, vitesse, initiative, donjons).
/** Une Salle jouée change d'identifiant de données (`salle:<id>:<portes>`, 709.5) : on la ramène à la carte du deck. */
export function baseDataId(id: string): string {
  const sansNiveau = id.replace(/#niveau:\d+$/, "");
  return sansNiveau.replace(/^salle:(.+):[01]{2}$/, "$1");
}

/**
 * Les vraies cartes que représente un objet : une seule en général, plusieurs pour un permanent fusionné (712.4a, 730.2) ou muté,
 * dont les autres cartes n'ont pas d'objet à elles. Sans les jetons ; une copie compte pour sa vraie carte (`copyBaseId`).
 */
export function cartesRepresentees(c: CardInstance): { cardId: string; ownerId: string; isCommander: boolean }[] {
  if (c.merged) return c.merged.filter((m) => !m.isToken).map((m) => ({ cardId: baseDataId(m.self && c.copyBaseId && !/^(?:mut|meld):/.test(c.copyBaseId) ? c.copyBaseId : m.cardId), ownerId: m.ownerId, isCommander: m.isCommander }));
  if (c.isToken) return [];
  return [{ cardId: baseDataId(c.copyBaseId ?? c.originalCardId ?? c.cardId), ownerId: c.ownerId, isCommander: c.isCommander }];
}

function countDeckCards(g: GameState, dataIds: string[]): Record<string, number> {
  const known = new Set(dataIds);
  const counts: Record<string, number> = {};
  for (const c of Object.values(g.cards)) {
    if (c.ability) continue;
    for (const k of cartesRepresentees(c)) if (known.has(k.cardId)) counts[k.ownerId] = (counts[k.ownerId] ?? 0) + 1;
  }
  return counts;
}

/** Relève la référence au début de la partie, pour `checkInvariants`. */
export function deckBaseline(g: GameState): DeckBaseline {
  const dataIds = [...new Set(Object.values(g.cards).filter((c) => !c.isToken && !c.ability).map((c) => c.cardId))];
  return { dataIds, counts: countDeckCards(g, dataIds) };
}

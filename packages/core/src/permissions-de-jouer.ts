/**
 * Permissions de jouer des cartes hors de la main (601.3) lues par `lecteurs/permissions-de-jouer.ts` : la carte correspond-elle, et à quel prix ?
 * Appelé par `topPlayOption` (dessus de la bibliothèque) et `graveyardPlayOption` (cimetière, cartes exilées avec la source, carte qui se lance elle-même).
 */
import { ligneHorsChamp } from "./layers.js";
import { isActivePlayer } from "./modes.js";
import { RE_ARTEFACT_LEGENDAIRE_SAGA, RE_EPHEMERE_RITUEL, RE_RECYCLAGE } from "./motifs-types.js";
import { staticsOfData, staticsOfKind } from "./statics-acces.js";
import { countValue } from "./statics-comptage.js";
import { staticConditionHolds } from "./statics-conditions.js";
import { typeLineHasCreatureType } from "./statics-couts.js";
import type { AdditionalCost } from "./effects-types-sorts.js";
import type { AvecPermission, SortPermis, StaticAbility } from "./statics-types.js";
import type { CardInstance, CardInstanceId, GameState, PlayerId } from "./types.js";

type Permission = Extract<StaticAbility, { kind: "permissionDeJouer" }>;

/** Ce qu'une permission donne et ce qu'elle demande en plus. */
export interface OptionDeJeu {
  sourceId: CardInstanceId;
  exileIfLeaves: false;
  /** L'usage du tour n'est pas consommé. */
  sansLimite?: true;
  /** La carte se lance elle-même (113.6b) : aucune source n'est marquée. */
  self?: true;
  avec?: AvecPermission;
  exileSpell?: boolean;
  /** Coûts supplémentaires (601.2f), choisis comme ceux du sort. */
  extra?: AdditionalCost[];
  /** Chainer : la permission est celle du joueur, pour un sort de ces types ; elle disparaît une fois utilisée. */
  duJoueur?: string[];
  /** Marqueurs à retirer parmi ses créatures. */
  marqueurs?: number;
  /** Coût alternatif (118.9) à la place du coût de mana. */
  mana?: string;
  /** Des points de vie égaux à la valeur de mana à la place du coût de mana (118.9). */
  vie?: true;
  /** Générique en plus (Risen Executioner). */
  taxe?: number;
  /** « mana of any type can be spent to cast it ». */
  toutMana?: "type" | /** « of any color » : les symboles de couleur seulement. */ "couleur";
  /** Share the Spoils : « When they do, exile the top card of their library » (capacité réflexe du contrôleur de la source). */
  puisExiler?: true;
  /** L'usage du tour que cette carte consomme (Coram : un terrain et un sort). */
  sorte?: "terrain" | "sort";
}

const caracteristiques = (g: GameState, card: CardInstance, faceIndex: number) => {
  const data = g.cardData[card.cardId];
  const face = data?.faces?.[faceIndex];
  return { data, typeLine: faceIndex === 0 && card.zone !== "battlefield" ? ligneHorsChamp(g, card) : (face?.typeLine ?? data?.typeLine ?? ""), oracle: face?.oracleText ?? data?.oracleText ?? "" };
};

/** Ce sort (ou ce terrain) est-il de cette sorte ? `source` : le permanent qui donne la permission (pour les décomptes). */
export function sortPermis(g: GameState, s: SortPermis, card: CardInstance, faceIndex: number, source: CardInstance): boolean {
  const { data, typeLine, oracle } = caracteristiques(g, card, faceIndex);
  const a = (t: string) => new RegExp(`\\b${t}\\b`, "i").test(typeLine);
  if (s.types && !s.types.every(a)) return false;
  if (s.sans?.some(a)) return false;
  if (s.permanent && RE_EPHEMERE_RITUEL.test(typeLine)) return false;
  if (s.historique && !RE_ARTEFACT_LEGENDAIRE_SAGA.test(typeLine)) return false;
  if (s.incolore && (data?.colors.length ?? 0) > 0) return false;
  if (s.sousType && !(new RegExp(`\\b${s.sousType}\\b`).test(typeLine.split("—")[1] ?? "") || typeLineHasCreatureType(typeLine, oracle, s.sousType))) return false;
  const mv = data?.manaValue ?? 0;
  if (s.mvMin !== undefined && mv < s.mvMin) return false;
  if (s.mvMax !== undefined && mv > s.mvMax) return false;
  if (s.mvMaxCompte && mv > countValue(g, s.mvMaxCompte, source)) return false;
  if (s.recyclage && !RE_RECYCLAGE.test(oracle)) return false;
  return !s.motCle || !!data?.keywords.some((k) => k.toLowerCase() === s.motCle);
}

const sorteDe = (g: GameState, card: CardInstance, faceIndex: number): "terrain" | "sort" => (/\bLand\b/.test(caracteristiques(g, card, faceIndex).typeLine) ? "terrain" : "sort");

function permise(g: GameState, st: Permission, source: CardInstance, card: CardInstance, playerId: PlayerId, faceIndex: number): boolean {
  if (st.quand === "tonTour" || st.quand === "unParTonTour") if (!isActivePlayer(g, playerId)) return false;
  if ((st.quand === "unParTour" || st.quand === "unParTonTour") && (st.parSorte ? !!source.sortesJouees && source.sortesJouees.turn === g.turn.number && source.sortesJouees.sortes.includes(sorteDe(g, card, faceIndex)) : source.altGrantTurn === g.turn.number)) return false;
  if (st.when && !staticConditionHolds(g, st.when, source)) return false;
  if (st.arrivee) {
    const cause = card.graveyardCause?.turn === g.turn.number ? card.graveyardCause.kind : undefined;
    if (st.arrivee === "surveillee") {
      if (!cause || card.graveyardCause!.surveillePar !== playerId) return false;
    } else if (st.arrivee === "bibliotheque" ? cause !== "library" && cause !== "mill" : card.graveyardTurn !== g.turn.number || cause === "battlefield") return false;
  }
  if (st.exileeCeTour && card.exileTurn !== g.turn.number) return false;
  if (st.possede === "toi" && card.ownerId !== playerId) return false;
  if (st.possede === "autre" && card.ownerId === playerId) return false;
  const typeLine = caracteristiques(g, card, faceIndex).typeLine;
  if (st.partageTypeExile) {
    const types = Object.values(g.cards).filter((c) => c.zone === "exile" && c.exiledWith === source.instanceId && !c.faceDown).map((c) => caracteristiques(g, c, 0).typeLine);
    if (!TYPES.some((t) => t.test(typeLine) && types.some((x) => t.test(x)))) return false;
  }
  const liste = /\bLand\b/.test(typeLine) ? st.terrains : st.sorts;
  return !!liste?.some((s) => sortPermis(g, s, card, faceIndex, source));
}

const TYPES = ["Artifact", "Battle", "Creature", "Enchantment", "Instant", "Kindred", "Land", "Planeswalker", "Sorcery"].map((t) => new RegExp(`\\b${t}\\b`));

/** Moins une permission demande, mieux elle sert : sans prix en plus d'abord, puis sans limite d'usage. */
const prix = (o: OptionDeJeu): number => (o.extra?.length ?? 0) * 4 + (o.marqueurs ? 4 : 0) + (o.exileSpell ? 2 : 0) + (o.avec ? 2 : 0) + (o.vie ? 2 : 0) + (o.sansLimite ? 0 : 1);

/** La meilleure permission d'un permanent pour cette carte, dans cette zone ; `null` si aucune. */
export function permissionPour(g: GameState, card: CardInstance, playerId: PlayerId, faceIndex: number, zone: Permission["zone"]): OptionDeJeu | null {
  let meilleure: OptionDeJeu | null = null;
  // 400.7 : une source revenue en jeu est un nouvel objet, sans lien avec les cartes exilées avant.
  const liee = card.exiledWith && (card.exiledWithMoves === undefined || card.exiledWithMoves === (g.cards[card.exiledWith]?.moves ?? 0));
  const sources = zone === "exilAvec" ? (liee ? [card.exiledWith!] : []) : (g.players[playerId]?.zones.battlefield ?? []);
  for (const id of sources) {
    const source = g.cards[id];
    if (source?.zone !== "battlefield") continue;
    for (const st of staticsOfKind(g, source, "permissionDeJouer")) {
      if (st.zone === "exilAvec" && (st.parExileur ? card.exiledBy !== playerId : card.faceDown)) continue;
      if (st.zone !== zone || (source.controllerId !== playerId && !st.chacun) || (zone === "cimetiere" && card.ownerId !== playerId && !st.tousLesCimetieres) || !permise(g, st, source, card, playerId, faceIndex)) continue;
      const option: OptionDeJeu = {
        sourceId: source.instanceId, exileIfLeaves: false,
        ...(st.quand === "unParTour" || st.quand === "unParTonTour" ? {} : { sansLimite: true as const }),
        ...(st.parSorte ? { sorte: sorteDe(g, card, faceIndex) } : {}),
        ...(st.avec ? { avec: st.avec } : {}), ...(st.exileSpell ? { exileSpell: true as const } : {}), ...(st.extra ? { extra: st.extra } : {}),
        ...(st.marqueurs ? { marqueurs: st.marqueurs } : {}), ...(st.mana ? { mana: st.mana } : {}), ...(st.vie ? { vie: true as const } : {}), ...(st.toutMana ? { toutMana: st.toutMana } : {}), ...(st.puisExiler ? { puisExiler: true as const } : {}),
      };
      if (!meilleure || prix(option) < prix(meilleure)) meilleure = option;
    }
  }
  // The Great Work : la permission d'un effet, jusqu'à la fin du tour (`GameState.statiquesTour`).
  for (const e of g.statiquesTour ?? []) {
    const st = e.statique;
    if (st.kind !== "permissionDeJouer" || e.controllerId !== playerId || st.zone !== zone || zone === "exilAvec" || (card.ownerId !== playerId && !st.tousLesCimetieres)) continue;
    const source = { ...(g.cards[e.source.instanceId] ?? e.source), controllerId: playerId };
    if (!permise(g, st, source, card, playerId, faceIndex)) continue;
    const option: OptionDeJeu = { sourceId: source.instanceId, exileIfLeaves: false, sansLimite: true, ...(st.exileSpell ? { exileSpell: true as const } : {}) };
    if (!meilleure || prix(option) < prix(meilleure)) meilleure = option;
  }
  return meilleure;
}

/** « You may cast this card from your graveyard / from exile … » : la permission et le prix que donne la carte elle-même. Une carte exilée face cachée n'a pas de texte (406.3). */
export function permissionDeSoi(g: GameState, card: CardInstance, playerId: PlayerId, faceIndex: number): OptionDeJeu | null {
  if (card.ownerId !== playerId || card.faceDown || (card.zone !== "graveyard" && card.zone !== "exile")) return null;
  const moi = { ...card, controllerId: playerId };
  for (const s of staticsOfData(g.cardData[card.cardId], faceIndex)) {
    if (s.kind !== "lancableDuCimetiere" || !(s.zones ?? ["graveyard"]).includes(card.zone) || (s.si && !staticConditionHolds(g, s.si, moi))) continue;
    const taxe = s.plusCher ? countValue(g, s.plusCher, moi) : 0;
    return { sourceId: card.instanceId, exileIfLeaves: false, self: true, ...(s.mana ? { mana: s.mana } : {}), ...(s.extra ? { extra: s.extra } : {}), ...(taxe > 0 ? { taxe } : {}) };
  }
  return null;
}

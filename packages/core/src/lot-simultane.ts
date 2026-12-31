/**
 * Objets qui bougent en même temps (603.10a, 614.12) : ce que le lot en cours (`GameState.zoneBatch` : un effet, un passage de blessures ou d'actions
 * d'état) a déjà fait partir ou arriver. Le moteur déplace les objets l'un après l'autre ; les remplacements doivent les voir ensemble :
 *  - un permanent parti avec les autres remplace encore leur départ (Kalitas détruit par le même balayage) ;
 *  - un permanent arrivé avec les autres ne remplace pas leur arrivée (Containment Priest réanimé avec d'autres créatures).
 */
import type { StaticAbility } from "./statics-types.js";
import type { CardInstance, CardInstanceId, GameState } from "./types.js";

interface Lot {
  partis: { carte: CardInstance; statiques: StaticAbility[] }[];
  arrives: Set<CardInstanceId>;
  /** Réponses déjà données pour cet événement, par question (614.5 : un remplacement s'applique une fois à tout l'événement). */
  reponses: Map<string, string>;
}

/** Par partie (chaque action travaille sur sa propre copie : rien ne survit à une action annulée), puis par numéro de lot. */
const lots = new WeakMap<GameState, Map<number, Lot>>();

function lotEnCours(g: GameState): Lot | undefined {
  if (g.zoneBatch === undefined) return undefined;
  let tous = lots.get(g);
  if (!tous) lots.set(g, (tous = new Map()));
  let lot = tous.get(g.zoneBatch);
  if (!lot) tous.set(g.zoneBatch, (lot = { partis: [], arrives: new Set(), reponses: new Map() }));
  return lot;
}

/** Un permanent quitte le champ de bataille : ses remplacements de mise au cimetière valent pour tout le lot. */
export function noterDepart(g: GameState, carte: CardInstance, statiques: StaticAbility[]): void {
  if (statiques.length > 0) lotEnCours(g)?.partis.push({ carte: { ...carte, counters: { ...carte.counters } }, statiques });
}

/** Un permanent vient d'arriver. */
export function noterArrivee(g: GameState, id: CardInstanceId): void {
  lotEnCours(g)?.arrives.add(id);
}

/** Les permanents partis dans le même lot, tels qu'ils étaient. */
export const partisEnsemble = (g: GameState): Lot["partis"] => lotEnCours(g)?.partis ?? [];

/** Arrivé dans le même lot : il n'était pas encore là pour modifier l'arrivée des autres (614.12). */
export const arriveEnsemble = (g: GameState, id: CardInstanceId): boolean => lotEnCours(g)?.arrives.has(id) ?? false;

/** Une seule question pour tout l'événement : la réponse du premier appel vaut pour les suivants (Esix : un effet qui crée plusieurs sortes de jetons). */
export function reponseUnique(g: GameState, cle: string, demander: () => string): string {
  const lot = lotEnCours(g);
  const deja = lot?.reponses.get(cle);
  if (deja !== undefined) return deja;
  const reponse = demander();
  lot?.reponses.set(cle, reponse);
  return reponse;
}

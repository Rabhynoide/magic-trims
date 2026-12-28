/**
 * Suivi des tours adverses pour l'interface : écoute la session (chaque vue reçue, même si React les
 * regroupe) et fait défiler les sorts adverses montrés en grand. Affichage seulement : ni la priorité
 * ni les actions n'attendent.
 */
import { useSyncExternalStore } from "react";
import { session } from "./session";
import { suivre, type SortVu, type Suivi } from "./tour-adverse";

/** Temps pendant lequel un sort reste en grand. */
const DUREE_GRAND = 3000;
/** Au plus ce nombre de sorts en attente : au-delà, les plus anciens passent directement « juste avant ». */
const FILE_MAX = 3;
const PRECEDENTS_MAX = 4;

interface EtatAides {
  suivi: Suivi | null;
  /** Le premier est montré en grand. */
  file: SortVu[];
  precedents: SortVu[];
}

let etat: EtatAides = { suivi: null, file: [], precedents: [] };
let derniereVue: unknown = null;
let minuteur: ReturnType<typeof setTimeout> | undefined;
const ecouteurs = new Set<() => void>();

function poser(patch: Partial<EtatAides>) {
  etat = { ...etat, ...patch };
  for (const l of ecouteurs) l();
}

function lancerMinuteur() {
  clearTimeout(minuteur);
  if (etat.file.length === 0) return;
  minuteur = setTimeout(() => {
    const [montre, ...file] = etat.file;
    // La rangée « juste avant » ne sert que pendant une suite de sorts.
    poser({ file, precedents: file.length ? [...etat.precedents, montre!].slice(-PRECEDENTS_MAX) : [] });
    lancerMinuteur();
  }, DUREE_GRAND);
}

function recevoir() {
  const view = session.state.view;
  // Spectateur, ou tour joué à la place d'un autre (722) : pas d'aides.
  if (!view || view.spectator || view.turnControl?.viewingAs) {
    if (!view && etat.suivi) {
      clearTimeout(minuteur);
      derniereVue = null;
      poser({ suivi: null, file: [], precedents: [] });
    }
    return;
  }
  if (view === derniereVue) return;
  derniereVue = view;
  const autrePartie = etat.suivi !== null && etat.suivi.cle !== `${view.id} ${view.viewerId}`;
  const { suivi, sorts } = suivre(etat.suivi, view);
  const vide = autrePartie || view.outcome.winners !== null;
  const tous = vide ? [] : [...etat.file, ...sorts];
  const trop = Math.max(0, tous.length - FILE_MAX);
  const file = tous.slice(trop);
  const precedents = vide || file.length === 0 ? [] : [...etat.precedents, ...tous.slice(0, trop)].slice(-PRECEDENTS_MAX);
  const relancer = file[0] !== etat.file[0];
  poser({ suivi, file, precedents });
  if (relancer) lancerMinuteur();
}

session.subscribe(recevoir);
recevoir();

export const aidesTour = {
  /** Une question ou un ciblage commence : le grand sort s'efface (il reste dans la pile). */
  effacerSorts() {
    if (etat.file.length === 0 && etat.precedents.length === 0) return;
    clearTimeout(minuteur);
    poser({ file: [], precedents: [] });
  },
  basculerResume() {
    const s = etat.suivi;
    if (s?.resume) poser({ suivi: { ...s, ferme: !s.ferme } });
  },
};

export function useAidesTour(): EtatAides {
  return useSyncExternalStore(
    (l) => {
      ecouteurs.add(l);
      return () => ecouteurs.delete(l);
    },
    () => etat,
  );
}

/** Ce permanent est arrivé depuis ton dernier tour, pendant que le résumé est ouvert. */
export function useNouveau(id: string | null): boolean {
  const { suivi } = useAidesTour();
  return Boolean(id && suivi?.resume && !suivi.ferme && suivi.resume.nouveaux.includes(id));
}

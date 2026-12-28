import { useEffect, useId, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { GameView, VisibleCardView } from "@magic-trims/core";
import { cardImage, cardName } from "../../cards";
import { useEchap } from "../../components/useEchap";

/**
 * Les choix en bas à droite : chaque question de la table s'affiche dans la colonne de droite, au-dessus du gros
 * bouton (`Question`), et ses réponses prennent la place des boutons du bas. Plus de bandeau en haut de l'écran ni de
 * bouton dans les fenêtres de cartes (`Fenetre`).
 */

/** Priorité d'une question pour les boutons du bas quand plusieurs attendent à la fois (la plus haute l'emporte). */
export const RANG = { ciblage: 100, invite: 90, lancement: 80, choix: 60, combat: 40, main: 20 } as const;

interface DockState {
  /** Emplacement des panneaux de question, puis celui des boutons : posés par la colonne de droite. */
  corps: HTMLElement | null;
  pied: HTMLElement | null;
  /** Questions qui réclament les boutons du bas, par identifiant : leur rang. */
  actifs: ReadonlyMap<string, number>;
}

let state: DockState = { corps: null, pied: null, actifs: new Map() };
const listeners = new Set<() => void>();
function set(patch: Partial<DockState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const snapshot = () => state;

export const dock = {
  /** `ref` des deux emplacements de la colonne. */
  corps: (el: HTMLElement | null) => {
    if (el !== state.corps) set({ corps: el });
  },
  pied: (el: HTMLElement | null) => {
    if (el !== state.pied) set({ pied: el });
  },
};

/** La colonne doit-elle céder ses boutons à une question ? */
export function useQuestionActive(): boolean {
  return useSyncExternalStore(subscribe, snapshot).actifs.size > 0;
}

function gagnant(actifs: ReadonlyMap<string, number>): string | null {
  let id: string | null = null;
  let rang = -Infinity;
  for (const [k, r] of actifs) if (r > rang) [id, rang] = [k, r];
  return id;
}

/** Touche d'un raccourci de la colonne : repris par le clavier (voir `Toolbar`). */
export type Raccourci = "ok" | "oui" | "non" | "annuler";

export interface Bouton {
  label: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  detail?: ReactNode;
  testid?: string;
  title?: string;
}

/** Ce que la question met à la place des boutons du bas. */
export interface Pied {
  rang: number;
  /** Gros bouton (touche 1). */
  ok?: Bouton;
  /** Deux réponses (touches 3 et 4). */
  oui?: Bouton;
  non?: Bouton;
  /** Gros bouton partagé : un clic suffit (une couleur, un tas…). */
  partage?: Bouton[];
  /** Cadre en pointillés quand la réponse se donne sur la table (« Clique sur un portrait doré »). */
  consigne?: string;
  /** Touche 5, juste au-dessus du gros bouton à droite (Annuler, Tout retirer, Effacer). */
  annuler?: Bouton;
  /** Action secondaire, à gauche (Automatique, Voir la table). */
  secondaire?: Bouton;
}

/**
 * Bouton à raccourci de la colonne de droite. Place et taille fixes (table.css) : un libellé qui change
 * (touche 1) ne déplace pas les autres boutons.
 */
export function KeyButton(props: { touche: string; label: ReactNode; title?: string; primary?: boolean; disabled?: boolean; onClick?: () => void; testid?: string; detail?: ReactNode; raccourci?: Raccourci }) {
  const texte = typeof props.label === "string" ? props.label : undefined;
  return (
    <button
      className={`key-button touche-${props.touche} ${props.primary ? "primary" : ""}`}
      disabled={props.disabled}
      title={props.title ? (texte ? `${texte} : ${props.title}` : props.title) : undefined}
      onClick={props.onClick}
      data-testid={props.testid}
      data-raccourci={props.raccourci}
    >
      <kbd>{props.touche}</kbd>
      <span className="key-button-label">{props.label}</span>
      {props.detail && <small className="key-button-detail">{props.detail}</small>}
    </button>
  );
}

function PiedQuestion({ pied }: { pied: Pied }) {
  const grosse = (b: Bouton, touche: string, raccourci: Raccourci | undefined, primary: boolean) => (
    <KeyButton touche={touche} primary={primary} label={b.label} detail={b.detail} disabled={b.disabled} onClick={b.onClick} testid={b.testid ?? `touche-${touche}`} raccourci={raccourci} title={b.title ?? `Réponse à la question (${touche})`} />
  );
  return (
    <>
      {(pied.secondaire || pied.annuler) && (
        <div className="touches">
          {pied.secondaire ? (
            <button className="key-button secondaire" data-testid={pied.secondaire.testid} disabled={pied.secondaire.disabled} onClick={pied.secondaire.onClick}>
              <span className="key-button-label">{pied.secondaire.label}</span>
            </button>
          ) : (
            <span />
          )}
          {pied.annuler && <KeyButton touche="5" label={pied.annuler.label} disabled={pied.annuler.disabled} onClick={pied.annuler.onClick} testid={pied.annuler.testid ?? "touche-5"} raccourci="annuler" />}
        </div>
      )}
      {pied.oui || pied.non ? (
        <div className="gros-boutons oui-non">
          {pied.oui && grosse(pied.oui, "3", "oui", true)}
          {pied.non && grosse(pied.non, "4", "non", false)}
        </div>
      ) : pied.ok ? (
        <div className="gros-boutons">{grosse(pied.ok, "1", "ok", true)}</div>
      ) : pied.partage ? (
        <div className="gros-boutons partage" style={{ gridTemplateColumns: `repeat(${Math.min(pied.partage.length, 3)}, 1fr)` }}>
          {pied.partage.map((b, i) => (
            <button key={i} className="choix-partage" disabled={b.disabled} onClick={b.onClick} data-testid={b.testid} title={b.title}>
              {b.label}
            </button>
          ))}
        </div>
      ) : pied.consigne ? (
        <div className="gros-boutons">
          <div className="gros-consigne">{pied.consigne}</div>
        </div>
      ) : null}
    </>
  );
}

/**
 * Une question (ou une attente) dans le cadre de la colonne de droite. Sans `pied`, les boutons du bas restent ceux de
 * la priorité : attente d'un autre joueur, offre facultative (miracle), passage automatique.
 */
export function Question(props: {
  titre: ReactNode;
  view?: GameView;
  /** La carte qui pose la question : son illustration accompagne le titre. */
  carte?: VisibleCardView | undefined;
  /** Cadre gris : rien à faire pour ce joueur. */
  calme?: boolean;
  testid?: string;
  pied?: Pied;
  /** Réponses écrites dans le cadre : sous le texte, hors de la partie qui défile, donc toujours visibles (#1154). */
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const { corps, pied: emplacement, actifs } = useSyncExternalStore(subscribe, snapshot);
  const id = useId();
  const rang = props.pied?.rang;
  useLayoutEffect(() => {
    if (rang === undefined) return;
    set({ actifs: new Map(state.actifs).set(id, rang) });
    return () => {
      const suivant = new Map(state.actifs);
      suivant.delete(id);
      set({ actifs: suivant });
    };
  }, [id, rang]);
  const image = props.view && props.carte ? cardImage(props.view, props.carte, "normal") : null;
  return (
    <>
      {corps &&
        createPortal(
          <section className={`dock-question ${props.calme ? "calme" : ""}`} role="status" data-testid={props.testid}>
            <header className="dock-titre">
              {image && <img src={image} alt={cardName(props.view!, props.carte!)} />}
              <strong>{props.titre}</strong>
            </header>
            {props.children && <div className="dock-corps">{props.children}</div>}
            {props.actions && <div className="dock-actions">{props.actions}</div>}
          </section>,
          corps,
        )}
      {emplacement && props.pied && gagnant(actifs) === id && createPortal(<PiedQuestion pied={props.pied} />, emplacement)}
    </>
  );
}

/** Bord gauche de la colonne de droite : la fenêtre de cartes s'arrête avant, les boutons restent libres. */
function useBordColonne(): number {
  const [droite, setDroite] = useState(0);
  useLayoutEffect(() => {
    const mesurer = () => {
      const colonne = document.querySelector(".colonne-droite");
      setDroite(colonne ? Math.max(0, window.innerWidth - colonne.getBoundingClientRect().left) : 0);
    };
    mesurer();
    const colonne = document.querySelector(".colonne-droite");
    const observateur = new ResizeObserver(mesurer);
    if (colonne) observateur.observe(colonne);
    window.addEventListener("resize", mesurer);
    return () => {
      observateur.disconnect();
      window.removeEventListener("resize", mesurer);
    };
  }, []);
  return droite;
}

/**
 * Fenêtre de cartes au centre de la table, sans aucun bouton : on clique les cartes, on valide en bas à droite. La
 * colonne n'est jamais couverte. `cachee` : le joueur regarde la table (« Voir la table »).
 */
export function Fenetre(props: { titre: string; cachee?: boolean; onClose?: (() => void) | undefined; children: ReactNode }) {
  const droite = useBordColonne();
  useEchap(props.onClose ?? (() => {}), Boolean(props.onClose));
  if (props.cachee) return null;
  return (
    <div className="fenetre-choix" style={{ right: droite }}>
      <div className="fenetre-cartes" role="dialog" aria-label={props.titre}>
        <h2>{props.titre}</h2>
        <div className="fenetre-corps">{props.children}</div>
      </div>
    </div>
  );
}

/** « Voir la table » : l'action secondaire des questions à fenêtre. La fenêtre revient avec une nouvelle question. */
export function useVoirTable(cle: string): { cachee: boolean; bouton: Bouton } {
  const [cachee, setCachee] = useState(false);
  useEffect(() => setCachee(false), [cle]);
  return { cachee, bouton: { label: cachee ? "Revoir les cartes" : "Voir la table", onClick: () => setCachee((c) => !c), testid: "voir-table" } };
}

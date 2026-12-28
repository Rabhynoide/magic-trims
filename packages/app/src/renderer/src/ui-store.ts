import { useSyncExternalStore } from "react";
import { apresSaut, multiTargetSpecs, placerCible, type CardView, type ManaSource, type ManaType, type Target, type TargetSpec } from "@magic-trims/core";

/** État d'interface local (aperçu de carte, menus, invites). */

export interface MenuItem {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  separator?: boolean;
}

export interface PromptRequest {
  title: string;
  kind: "number" | "text" | "choice";
  initial: string;
  /** Mode « number » : bornes acceptées. */
  min?: number;
  max?: number;
  /** Mode « choice » : menu déroulant (valeur interne, libellé affiché), sans saisie libre. */
  options?: { value: string; label: string }[];
  resolve: (value: string | null) => void;
}

/** Choix des cibles d'un sort qu'on lance : on clique sur des cartes ou des joueurs. */
export interface Targeting {
  sourceName: string;
  sourceId: string;
  specs: TargetSpec[];
  /** L'emplacement (« target ») à remplir maintenant ; il dépasse le nombre de cibles choisies quand un « up to one target » a été passé. */
  index: number;
  chosen: Target[];
  resolve: (targets: Target[] | null) => void;
}

/** Choix des modes d'un sort qu'on lance (« Choose two — » avec des cibles). */
export interface ModesRequest {
  title: string;
  labels: string[];
  min: number;
  max: number;
  /** Le même mode peut être choisi plusieurs fois (Planewide Celebration). */
  repeat?: boolean;
  resolve: (modes: number[] | null) => void;
}

/** Une possibilité d'une source : le mana, et la capacité payante qui le donne (Signet : `cout` = « {1} »). */
export interface ManaPickOption {
  mana: ManaType[];
  source: ManaSource;
  cout?: string;
}

/** Choix des sources de mana pour payer un sort ou une capacité (règles 601.2g-h). */
export interface ManaPick {
  title: string;
  /** Le coût affiché, tel que le moteur le paiera (sans les réductions qu'il applique lui-même). */
  cost: string;
  sources: { cardId: string; name: string; options: ManaPickOption[] }[];
  /** Proposition de paiement automatique, modifiable. */
  initial: ManaSource[];
  /** `null` : annulé ; `[]` : laisser le moteur choisir. */
  resolve: (sources: ManaSource[] | null) => void;
}

/** Carte agrandie près du curseur, avec la position de la carte survolée. */
export interface Zoom {
  card: CardView;
  rect: { left: number; top: number; right: number; bottom: number };
}

/** Délai avant le zoom au survol : un quart de seconde (demande du user, 2026-12-10). */
export const ZOOM_DELAY_MS = 250;

/** Choix de permanents en cliquant directement sur la table (sacrifice, porteur de l'Anneau…). */
export interface BoardPick {
  ids: string[];
  picked: string[];
  min: number;
  max: number;
}

interface UiState {
  boardPick: BoardPick | null;
  preview: CardView | null;
  zoom: Zoom | null;
  menu: { x: number; y: number; items: MenuItem[] } | null;
  prompt: PromptRequest | null;
  targeting: Targeting | null;
  modes: ModesRequest | null;
  manaPick: ManaPick | null;
  /** Sources de mana cochées pendant un paiement : entourées sur la table. */
  manaSel: string[];
}

let state: UiState = { boardPick: null, preview: null, zoom: null, menu: null, prompt: null, targeting: null, modes: null, manaPick: null, manaSel: [] };
let zoomTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

/** Nombre entier tapé par le joueur, `null` s'il manque ou sort des bornes. */
export function nombreSaisi(texte: string, min: number, max?: number): number | null {
  const n = texte.trim() === "" ? NaN : Number(texte);
  return Number.isInteger(n) && n >= min && (max === undefined || n <= max) ? n : null;
}

function set(patch: Partial<UiState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

export const ui = {
  startBoardPick: (ids: string[], min: number, max: number) => set({ boardPick: { ids, picked: [], min, max } }),
  togglePick(id: string) {
    const b = state.boardPick;
    if (!b || !b.ids.includes(id)) return;
    const picked = b.picked.includes(id) ? b.picked.filter((x) => x !== id) : b.max === 1 ? [id] : b.picked.length < b.max ? [...b.picked, id] : b.picked;
    set({ boardPick: { ...b, picked } });
  },
  clearBoardPick: () => {
    if (state.boardPick) set({ boardPick: null });
  },
  setPreview: (preview: CardView | null) => set({ preview }),
  /** Affiche la carte agrandie si le curseur reste dessus. */
  hoverCard(card: CardView, element: HTMLElement) {
    ui.cancelZoom();
    zoomTimer = setTimeout(() => {
      zoomTimer = null;
      if (state.menu || !element.isConnected) return;
      const r = element.getBoundingClientRect();
      set({ zoom: { card, rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } } });
    }, ZOOM_DELAY_MS);
  },
  cancelZoom() {
    if (zoomTimer) clearTimeout(zoomTimer);
    zoomTimer = null;
    if (state.zoom) set({ zoom: null });
  },
  openMenu: (x: number, y: number, items: MenuItem[]) => {
    ui.cancelZoom();
    set({ menu: { x, y, items } });
  },
  closeMenu: () => set({ menu: null }),
  /** Remplace window.prompt (absent d'Electron). */
  ask(title: string, initial = ""): Promise<string | null> {
    return new Promise((resolve) => set({ prompt: { title, kind: "text", initial, resolve } }));
  },
  /** Menu déroulant (avec filtre si la liste est longue) : renvoie la valeur choisie, ou `null` si annulé. */
  askChoice(title: string, options: { value: string; label?: string }[], initial?: string): Promise<string | null> {
    const opts = options.map((o) => ({ value: o.value, label: o.label ?? o.value }));
    const start = opts.some((o) => o.value === initial) ? initial! : (opts[0]?.value ?? "");
    return new Promise((resolve) => set({ prompt: { title, kind: "choice", initial: start, options: opts, resolve } }));
  },
  /** Un nombre entier entre `min` (1 par défaut ; 0 quand « X = 0 » est permis) et `max` ; `null` si annulé. */
  async askNumber(title: string, initial = 1, min = 1, max?: number): Promise<number | null> {
    const value = await new Promise<string | null>((resolve) =>
      set({ prompt: { title, kind: "number", initial: String(initial), min, ...(max !== undefined ? { max } : {}), resolve } }),
    );
    return value === null ? null : nombreSaisi(value, min, max);
  },
  closePrompt: (value: string | null) => {
    state.prompt?.resolve(value);
    set({ prompt: null });
  },
  /** Demande les modes d'un sort modal. `null` si le joueur annule. */
  chooseModes(title: string, labels: string[], min: number, max: number, repeat = false): Promise<number[] | null> {
    state.modes?.resolve(null);
    return new Promise((resolve) => set({ modes: { title, labels, min, max, repeat, resolve } }));
  },
  closeModes(modes: number[] | null) {
    state.modes?.resolve(modes);
    set({ modes: null });
  },
  /** Demande les sources de mana à engager. `null` si le joueur annule. */
  chooseManaSources(request: Omit<ManaPick, "resolve">): Promise<ManaSource[] | null> {
    state.manaPick?.resolve(null);
    return new Promise((resolve) => set({ manaPick: { ...request, resolve } }));
  },
  closeManaPick(sources: ManaSource[] | null) {
    state.manaPick?.resolve(sources);
    set({ manaPick: null });
  },
  setManaSel(manaSel: string[]) {
    set({ manaSel });
  },
  /** Demande les cibles d'un sort, une par une. `null` si le joueur annule. */
  chooseTargets(sourceName: string, sourceId: string, specs: TargetSpec[]): Promise<Target[] | null> {
    state.targeting?.resolve(null);
    return new Promise((resolve) => set({ targeting: { sourceName, sourceId, specs, index: 0, chosen: [], resolve } }));
  },
  /**
   * Choisit de `min` à `max` objets différents d'une même nature (coûts en cartes : fouille, cartes du
   * cimetière à exiler, artefacts à engager…) : une seule fenêtre ou un seul passage sur la table.
   */
  async chooseCards(sourceName: string, sourceId: string, spec: TargetSpec, min: number, max: number): Promise<string[] | null> {
    if (max <= 0) return [];
    const chosen = await ui.chooseTargets(sourceName, sourceId, multiTargetSpecs(spec, min, max));
    return chosen ? chosen.map((t) => t.id) : null;
  },
  pickTarget(target: Target) {
    ui.pickTargets([target]);
  },
  /** Plusieurs cibles d'un même groupe choisies d'un coup ; `finish` : les emplacements restants du groupe (facultatifs) restent vides. */
  pickTargets(targets: Target[], finish = false) {
    const t = state.targeting;
    if (!t) return;
    // Après un emplacement passé, chaque cible dit celui qu'elle remplit (`slot`).
    const placed = targets.map((x, k) => placerCible(t.specs, t.index + k, t.chosen.length + k, x));
    const next = t.index + targets.length;
    ui.advanceTargeting([...t.chosen, ...placed], finish ? (apresSaut(t.specs, next) ?? next) : next);
  },
  /** « up to one target » : laisse cet emplacement vide et passe au suivant. */
  skipTargets() {
    const t = state.targeting;
    if (t) ui.advanceTargeting(t.chosen, apresSaut(t.specs, t.index) ?? t.specs.length);
  },
  advanceTargeting(chosen: Target[], index: number) {
    const t = state.targeting;
    if (!t) return;
    if (index >= t.specs.length) {
      set({ targeting: null });
      t.resolve(chosen);
    } else set({ targeting: { ...t, chosen, index } });
  },
  cancelTargeting() {
    state.targeting?.resolve(null);
    set({ targeting: null });
  },
};

export function useUi(): UiState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

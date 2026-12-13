import { GAME_MODES, type GameModeType } from "@magic-trims/core";
import { MODE_SHORT } from "./DeckBrowser";

/**
 * Filtres et tri des tableaux de decks (decks importés, communauté, préconstruits) :
 * couleurs (sélection multiple), tranche (sélection multiple), légalité par mode de jeu (marche / arrêt),
 * et tri par nom, par « Auto » ou par tranche.
 */

export type SortDir = "desc" | "asc" | null;
export type SortKey = "name" | "auto" | "bracket";
export interface SortState {
  key: SortKey | null;
  dir: SortDir;
}

export interface DeckFilters {
  /** Couleurs cochées (W, U, B, R, G, C) : le deck doit avoir au moins l'une d'elles dans son identité. */
  colors: string[];
  /** Tranches cochées : le deck doit être dans l'une d'elles (tranche inconnue : écarté). */
  brackets: number[];
  /** Modes cochés : le deck doit être légal dans chacun. */
  modes: GameModeType[];
}

export const NO_FILTERS: DeckFilters = { colors: [], brackets: [], modes: [] };

export const FILTER_COLORS = ["W", "U", "B", "R", "G", "C"] as const;
export const FILTER_BRACKETS = [1, 2, 3, 4, 5] as const;

/** Ce qu'il faut savoir d'un deck pour le filtrer. */
export interface DeckFacts {
  colors: string[];
  bracket: number | undefined;
  legalIn: (mode: GameModeType) => boolean;
}

export function filtersActive(f: DeckFilters): boolean {
  return f.colors.length + f.brackets.length + f.modes.length > 0;
}

export function matchesFilters(f: DeckFilters, d: DeckFacts): boolean {
  const colors = d.colors.length > 0 ? d.colors : ["C"];
  if (f.colors.length > 0 && !f.colors.some((c) => colors.includes(c))) return false;
  if (f.brackets.length > 0 && (d.bracket === undefined || !f.brackets.includes(d.bracket))) return false;
  return f.modes.every((m) => d.legalIn(m));
}

export function nextSort(d: SortDir): SortDir {
  return d === null ? "asc" : d === "asc" ? "desc" : null;
}

/** Tri stable sur une valeur numérique ou texte ; les valeurs inconnues restent en bas. */
export function sortByValue<T>(items: T[], value: (item: T) => number | string | null, dir: SortDir): T[] {
  if (!dir) return items;
  const sign = dir === "desc" ? -1 : 1;
  return items
    .map((item, i) => ({ item, i, v: value(item) }))
    .sort((a, b) => {
      if (a.v === null || b.v === null) return a.v === b.v ? a.i - b.i : a.v === null ? 1 : -1;
      const c = typeof a.v === "string" || typeof b.v === "string" ? String(a.v).localeCompare(String(b.v), "fr", { sensitivity: "base" }) : a.v - (b.v as number);
      return c * sign || a.i - b.i;
    })
    .map((x) => x.item);
}

const toggle = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/** Barre de filtres au-dessus des tableaux (une seule ligne : ne change pas la hauteur des lignes du tableau). */
export function DeckFilterBar(props: { filters: DeckFilters; onChange: (f: DeckFilters) => void }) {
  const { filters: f, onChange } = props;
  return (
    <div className="deck-filters" data-testid="filtres-decks">
      <span className="deck-filter-group" role="group" aria-label="Couleurs">
        <span className="hint">Couleurs</span>
        {FILTER_COLORS.map((c) => (
          <button
            key={c}
            className={`deck-filter-chip ${f.colors.includes(c) ? "on" : ""}`}
            aria-pressed={f.colors.includes(c)}
            data-testid={`filtre-couleur-${c}`}
            title={`Seulement les decks qui ont cette couleur dans leur identité (plusieurs choix : l'une ou l'autre)`}
            onClick={() => onChange({ ...f, colors: toggle(f.colors, c) })}
          >
            {c}
          </button>
        ))}
      </span>
      <span className="deck-filter-group" role="group" aria-label="Tranche">
        <span className="hint">Tranche</span>
        {FILTER_BRACKETS.map((b) => (
          <button
            key={b}
            className={`deck-filter-chip ${f.brackets.includes(b) ? "on" : ""}`}
            aria-pressed={f.brackets.includes(b)}
            data-testid={`filtre-tranche-${b}`}
            title="Seulement les decks de cette tranche (plusieurs choix : l'une ou l'autre)"
            onClick={() => onChange({ ...f, brackets: toggle(f.brackets, b) })}
          >
            {b}
          </button>
        ))}
      </span>
      <span className="deck-filter-group" role="group" aria-label="Légal en">
        <span className="hint">Légal en</span>
        {(Object.keys(GAME_MODES) as GameModeType[]).map((m) => (
          <button
            key={m}
            className={`deck-filter-chip wide ${f.modes.includes(m) ? "on" : ""}`}
            aria-pressed={f.modes.includes(m)}
            data-testid={`filtre-mode-${m}`}
            title={`Seulement les decks légaux en ${GAME_MODES[m].label}`}
            onClick={() => onChange({ ...f, modes: toggle(f.modes, m) })}
          >
            {MODE_SHORT[m]}
          </button>
        ))}
      </span>
      {filtersActive(f) && (
        <button className="link" data-testid="filtre-effacer" onClick={() => onChange(NO_FILTERS)}>
          Effacer les filtres
        </button>
      )}
    </div>
  );
}

/** En-tête de colonne triable (flèche de largeur fixe : la mise en page ne bouge pas). */
export function SortableHeader(props: { label: string; className?: string; title?: string; sort: SortDir; onSort: (d: SortDir) => void; testId?: string }) {
  const { sort } = props;
  return (
    <th
      className={`${props.className ?? ""} sortable`}
      aria-sort={sort === "desc" ? "descending" : sort === "asc" ? "ascending" : "none"}
      title={props.title}
      data-testid={props.testId}
      onClick={() => props.onSort(nextSort(sort))}
    >
      {props.label}
      <span className="sort-arrow">{sort === "desc" ? "▼" : sort === "asc" ? "▲" : "↕"}</span>
    </th>
  );
}

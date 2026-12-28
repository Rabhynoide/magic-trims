import { useMemo, useState } from "react";
import { foldName, entryKey, groupEntries, GROUPINGS, SORTINGS, type BuilderEntry, type CardSupport, type CardData, type Grouping, type Sorting } from "@magic-trims/core";
import type { BuilderPrefs } from "../../storage";
import { localizer } from "../../localization";
import { ManaText } from "../ManaText";
import { useHoverZoom } from "../useHoverZoom";
import { CardImageTile, DropZone, shownName, SupportBadge } from "./common";
import { curveColumn } from "./DeckSide";
import { GroupHeading, ProblemMark, QuantityButtons, rowProps, type DeckPaneActions, type RowProps } from "./rows";

const VIEWS = [
  ["images", "Images"],
  ["stacks", "Piles"],
  ["list", "Liste"],
] as const;

/** Onglet « Voir le deck » : les groupes et la réserve en images, en piles ou en liste (le commandant est à droite). */
export function DeckPane(props: {
  entries: BuilderEntry[];
  problems: Map<string, string[]>;
  /** Campagne : carte pas encore possédée, affichée grisée. */
  isMissing?: (card: CardData) => boolean;
  supportFor: (card: CardData) => CardSupport | undefined;
  prefs: BuilderPrefs;
  onPrefs: (patch: Partial<BuilderPrefs>) => void;
  actions: DeckPaneActions;
  /** Valeur de mana choisie sur la courbe (`null` : toutes). */
  column: number | null;
}) {
  const { prefs, actions } = props;
  const [filter, setFilter] = useState("");
  const [onlyIssues, setOnlyIssues] = useState(false);
  const zones = useMemo(() => {
    const wanted = foldName(filter);
    const keep = (e: BuilderEntry) =>
      (!wanted || foldName(e.card.name).includes(wanted) || foldName(shownName(e.card)).includes(wanted)) &&
      (!onlyIssues || props.problems.has(entryKey(e)) || Boolean(props.isMissing?.(e.card)) || (props.supportFor(e.card)?.level ?? "full") !== "full") &&
      (props.column === null || curveColumn(e.card) === props.column);
    const of = (zone: BuilderEntry["zone"]) => props.entries.filter((e) => e.zone === zone && keep(e));
    return {
      groups: groupEntries(of("main"), prefs.group, prefs.sort, shownName),
      maybe: groupEntries(of("maybe"), "none", prefs.sort, shownName)[0],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.entries, props.problems, props.supportFor, filter, onlyIssues, prefs.group, prefs.sort, props.column, localizer.version]);

  const cards = (entries: BuilderEntry[], category: string | null) => <Entries entries={entries} category={category} view={prefs.view} problems={props.problems} isMissing={props.isMissing} supportFor={props.supportFor} actions={actions} />;

  return (
    <div className="builder-deck">
      <div className="ed-filtres">
        <div className="ed-segments" role="group" aria-label="Affichage">
          {VIEWS.map(([id, label]) => (
            <button key={id} aria-pressed={prefs.view === id} data-testid={`vue-${id}`} onClick={() => props.onPrefs({ view: id })}>
              {label}
            </button>
          ))}
        </div>
        <select value={prefs.group} data-testid="grouper" aria-label="Grouper par" onChange={(e) => props.onPrefs({ group: e.target.value as Grouping })}>
          {GROUPINGS.map((g) => (
            <option key={g.id} value={g.id}>
              {g.label}
            </option>
          ))}
        </select>
        <select value={prefs.sort} data-testid="trier" aria-label="Trier par" onChange={(e) => props.onPrefs({ sort: e.target.value as Sorting })}>
          {SORTINGS.map((s) => (
            <option key={s.id} value={s.id}>
              Tri : {s.label}
            </option>
          ))}
        </select>
        <input type="search" value={filter} data-testid="filtre-deck" onChange={(e) => setFilter(e.target.value)} placeholder="Chercher dans le deck" spellCheck={false} />
        <label className="ed-coche" title="Cartes non légales ou pas encore gérées à 100 % par le moteur">
          <input type="checkbox" data-testid="seulement-problemes" checked={onlyIssues} onChange={(e) => setOnlyIssues(e.target.checked)} /> À corriger seulement
        </label>
      </div>

      <div className="ed-defile">
      <DropZone className={`builder-groups ${prefs.view}`} testId="zone-main" onDrop={(d) => actions.onDrop(d, "main")}>
        {zones.groups.length === 0 && <p className="hint builder-drop-hint">Ajoute des cartes dans l'onglet « Ajouter des cartes », pour l'ajouter au deck.</p>}
        {zones.groups.map((g) => (
          <DropZone key={g.id} className="builder-group" testId={`groupe-${g.id}`} onDrop={(d) => actions.onDrop(d, "main", prefs.group === "category" ? g.category : undefined)}>
            <GroupHeading group={g} actions={actions} />
            {cards(g.entries, g.category)}
          </DropZone>
        ))}
      </DropZone>

      <DropZone className="builder-zone builder-maybe" testId="zone-maybe" onDrop={(d) => actions.onDrop(d, "maybe")}>
        <h3>
          Réserve <span>{zones.maybe?.count ?? 0}</span>
        </h3>
        {zones.maybe ? cards(zones.maybe.entries, null) : <p className="hint builder-drop-hint">Les cartes auxquelles tu penses, sans les compter dans le deck.</p>}
      </DropZone>
      </div>
    </div>
  );
}

function Entries(props: {
  entries: BuilderEntry[];
  category: string | null;
  view: BuilderPrefs["view"];
  problems: Map<string, string[]>;
  isMissing: ((card: CardData) => boolean) | undefined;
  supportFor: (card: CardData) => CardSupport | undefined;
  actions: DeckPaneActions;
}) {
  const list = props.view === "list";
  return (
    <div className={list ? "builder-list" : props.view === "stacks" ? "builder-stack" : "deck-cards-grid"}>
      {props.entries.map((e) => {
        const Row = list ? ListRow : ImageRow;
        return <Row key={entryKey(e)} entry={e} category={props.category} problems={props.problems.get(entryKey(e))} support={props.supportFor(e.card)} missing={props.isMissing?.(e.card) ?? false} actions={props.actions} />;
      })}
    </div>
  );
}

function ImageRow(props: RowProps) {
  const { entry, problems } = props;
  return (
    <CardImageTile card={entry.card} className={`clickable ${problems ? "has-problem" : ""} ${props.missing ? "non-possedee" : ""}`} {...rowProps(props)}>
      <SupportBadge support={props.support} onlyGaps />
      {entry.quantity > 1 && <span className="deck-card-qty">×{entry.quantity}</span>}
      <ProblemMark problems={problems} className="builder-problem" />
      <div className="builder-card-actions">
        <QuantityButtons {...props} />
      </div>
    </CardImageTile>
  );
}

function ListRow(props: RowProps) {
  const { entry, problems } = props;
  const data = localizer.card(entry.card);
  const zoom = useHoverZoom(data);
  return (
    <div className={`builder-line ${problems ? "has-problem" : ""} ${props.missing ? "non-possedee" : ""}`} {...rowProps(props)} {...zoom.handlers}>
      {zoom.portal}
      <span className="builder-line-qty">{entry.quantity}</span>
      <span className="builder-line-name">{data.localized?.name ?? entry.card.name}</span>
      {entry.categories.length > 0 && <span className="builder-line-tags">{entry.categories.join(", ")}</span>}
      <ProblemMark problems={problems} />
      <SupportBadge support={props.support} onlyGaps />
      <span className="builder-line-cost">
        <ManaText text={entry.card.manaCost} />
      </span>
      <span className="builder-line-buttons">
        <QuantityButtons {...props} />
      </span>
    </div>
  );
}

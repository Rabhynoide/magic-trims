import { useMemo, useState, type MouseEvent } from "react";
import { foldName, entryKey, groupEntries, GROUPINGS, SORTINGS, type BuilderEntry, type BuilderGroup, type CardSupport, type CardData, type Grouping, type Sorting } from "@magic-trims/core";
import type { BuilderPrefs } from "../../storage";
import { localizer } from "../../localization";
import { ManaText } from "../ManaText";
import { useHoverZoom } from "../useHoverZoom";
import { CardImageTile, DropZone, dragProps, shownName, SupportBadge, type Dragged } from "./common";

const VIEWS = [
  ["images", "Images"],
  ["stacks", "Piles"],
  ["list", "Liste"],
] as const;

export interface DeckPaneActions {
  onQuantity: (entry: BuilderEntry, quantity: number) => void;
  onMenu: (entry: BuilderEntry, x: number, y: number) => void;
  onGroupMenu: (group: BuilderGroup, x: number, y: number) => void;
  /** Carte lâchée sur une zone (et une catégorie, en groupement par catégorie). */
  onDrop: (d: Dragged, zone: "commander" | "main" | "maybe", category?: string | null) => void;
}

/** Les cartes du deck : commandants, groupes, puis réserve, en images, en piles ou en liste. */
export function DeckPane(props: {
  entries: BuilderEntry[];
  problems: Map<string, string[]>;
  /** Campagne : carte pas encore possédée, affichée grisée. */
  isMissing?: (card: CardData) => boolean;
  supportFor: (card: CardData) => CardSupport | undefined;
  prefs: BuilderPrefs;
  onPrefs: (patch: Partial<BuilderPrefs>) => void;
  actions: DeckPaneActions;
}) {
  const { prefs, actions } = props;
  const [filter, setFilter] = useState("");
  const [onlyIssues, setOnlyIssues] = useState(false);
  const zones = useMemo(() => {
    const wanted = foldName(filter);
    const keep = (e: BuilderEntry) =>
      (!wanted || foldName(e.card.name).includes(wanted) || foldName(shownName(e.card)).includes(wanted)) &&
      (!onlyIssues || props.problems.has(entryKey(e)) || Boolean(props.isMissing?.(e.card)) || (props.supportFor(e.card)?.level ?? "full") !== "full");
    const of = (zone: BuilderEntry["zone"]) => props.entries.filter((e) => e.zone === zone && keep(e));
    return {
      commander: of("commander"),
      groups: groupEntries(of("main"), prefs.group, prefs.sort, shownName),
      maybe: groupEntries(of("maybe"), "none", prefs.sort, shownName)[0],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.entries, props.problems, props.supportFor, filter, onlyIssues, prefs.group, prefs.sort, localizer.version]);

  const cards = (entries: BuilderEntry[], category: string | null) => <Entries entries={entries} category={category} view={prefs.view} problems={props.problems} isMissing={props.isMissing} supportFor={props.supportFor} actions={actions} />;
  const empty = props.entries.length === 0;

  return (
    <div className="builder-deck">
      <div className="builder-toolbar">
        <div className="builder-chips" role="group" aria-label="Affichage">
          {VIEWS.map(([id, label]) => (
            <button key={id} className={`chip ${prefs.view === id ? "on" : ""}`} aria-pressed={prefs.view === id} data-testid={`vue-${id}`} onClick={() => props.onPrefs({ view: id })}>
              {label}
            </button>
          ))}
        </div>
        <label>
          Grouper par{" "}
          <select value={prefs.group} data-testid="grouper" onChange={(e) => props.onPrefs({ group: e.target.value as Grouping })}>
            {GROUPINGS.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Trier par{" "}
          <select value={prefs.sort} data-testid="trier" onChange={(e) => props.onPrefs({ sort: e.target.value as Sorting })}>
            {SORTINGS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <input type="search" value={filter} data-testid="filtre-deck" onChange={(e) => setFilter(e.target.value)} placeholder="Chercher dans le deck" spellCheck={false} />
        <label title="Cartes non légales ou pas encore gérées à 100 % par le moteur">
          <input type="checkbox" data-testid="seulement-problemes" checked={onlyIssues} onChange={(e) => setOnlyIssues(e.target.checked)} /> À corriger
        </label>
      </div>

      <DropZone className="builder-zone" testId="zone-commander" onDrop={(d) => actions.onDrop(d, "commander")}>
        <h3>{zones.commander.length > 1 ? "Commandants" : "Commandant"}</h3>
        {zones.commander.length > 0 ? cards(zones.commander, null) : <p className="hint builder-drop-hint">{empty ? "Choisis un commandant dans la recherche à gauche." : "Aucun commandant."}</p>}
      </DropZone>

      <DropZone className={`builder-groups ${prefs.view}`} testId="zone-main" onDrop={(d) => actions.onDrop(d, "main")}>
        {zones.groups.length === 0 && <p className="hint builder-drop-hint">Clique sur une carte de la recherche, ou glisse-la ici, pour l'ajouter au deck.</p>}
        {zones.groups.map((g) => (
          <DropZone key={g.id} className="builder-group" testId={`groupe-${g.id}`} onDrop={(d) => actions.onDrop(d, "main", prefs.group === "category" ? g.category : undefined)}>
            <h3>
              {g.label} <span data-testid="groupe-nombre">({g.count})</span>
              <button className="link builder-group-menu" title="Actions sur ce groupe" aria-label={`Actions sur le groupe ${g.label}`} onClick={(e) => menuAt(e, (x, y) => actions.onGroupMenu(g, x, y))}>
                ⋯
              </button>
            </h3>
            {cards(g.entries, g.category)}
          </DropZone>
        ))}
      </DropZone>

      <DropZone className="builder-zone builder-maybe" testId="zone-maybe" onDrop={(d) => actions.onDrop(d, "maybe")}>
        <h3>
          Réserve <span>({zones.maybe?.count ?? 0})</span>
        </h3>
        {zones.maybe ? cards(zones.maybe.entries, null) : <p className="hint builder-drop-hint">Les cartes auxquelles tu penses, sans les compter dans le deck.</p>}
      </DropZone>
    </div>
  );
}

/** Ouvre un menu au clic sans que la fenêtre ne le referme aussitôt. */
function menuAt(e: MouseEvent, open: (x: number, y: number) => void) {
  e.preventDefault();
  e.stopPropagation();
  open(e.clientX, e.clientY);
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

interface RowProps {
  entry: BuilderEntry;
  category: string | null;
  problems: string[] | undefined;
  support: CardSupport | undefined;
  missing: boolean;
  actions: DeckPaneActions;
}

const rowProps = (p: RowProps) => ({
  "data-testid": "carte-deck",
  "data-card-name": p.entry.card.name,
  "data-quantity": p.entry.quantity,
  "data-zone": p.entry.zone,
  "data-possedee": p.missing ? "non" : undefined,
  onContextMenu: (e: MouseEvent) => menuAt(e, (x, y) => p.actions.onMenu(p.entry, x, y)),
  onClick: (e: MouseEvent) => menuAt(e, (x, y) => p.actions.onMenu(p.entry, x, y)),
  ...dragProps(() => ({ from: "deck", key: entryKey(p.entry), category: p.category })),
});

function QuantityButtons(props: RowProps) {
  const { entry, actions } = props;
  const stop = (n: number) => (e: MouseEvent) => {
    e.stopPropagation();
    actions.onQuantity(entry, n);
  };
  return (
    <>
      <button data-testid="moins" title={entry.quantity > 1 ? "Un exemplaire de moins" : "Retirer"} onClick={stop(entry.quantity - 1)}>
        −
      </button>
      {entry.zone !== "commander" && (
        <button data-testid="plus" title="Un exemplaire de plus" onClick={stop(entry.quantity + 1)}>
          +
        </button>
      )}
    </>
  );
}

function ImageRow(props: RowProps) {
  const { entry, problems } = props;
  return (
    <CardImageTile card={entry.card} className={`clickable ${problems ? "has-problem" : ""} ${props.missing ? "non-possedee" : ""}`} {...rowProps(props)}>
      <SupportBadge support={props.support} onlyGaps />
      {entry.quantity > 1 && <span className="deck-card-qty">×{entry.quantity}</span>}
      {problems && (
        <span className="builder-problem" title={problems.join("\n")} data-testid="probleme-carte">
          ⚠
        </span>
      )}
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
      {problems && (
        <span title={problems.join("\n")} data-testid="probleme-carte">
          ⚠
        </span>
      )}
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

import { useMemo, useState } from "react";
import {
  cardTypeGroup,
  entryKey,
  foldName,
  groupEntries,
  GROUPINGS,
  roleCounts,
  type BuilderEntry,
  type CardData,
  type CardSupport,
  type Grouping,
} from "@magic-trims/core";
import { illustration } from "../../accueil/illustration";
import type { BuilderPrefs } from "../../storage";
import { localizer } from "../../localization";
import { ManaText } from "../ManaText";
import { useHoverZoom } from "../useHoverZoom";
import { DropZone, shownName, SupportBadge } from "./common";
import { GroupHeading, ProblemMark, QuantityButtons, rowProps, type DeckPaneActions, type RowProps } from "./rows";
import { RoleGauges } from "./RoleGauges";

/** Terrain : hors de la courbe de mana. */
const isLand = (card: CardData) => cardTypeGroup(card.typeLine) === "land";
/** Colonne de la courbe (0 à 7 et plus) d'une carte, `null` pour un terrain. */
export const curveColumn = (card: CardData): number | null => (isLand(card) ? null : Math.min(7, Math.floor(card.manaValue)));

/**
 * Le deck, toujours visible à droite : commandant, courbe de mana (cliquable, elle filtre le deck), liste en
 * bandeaux illustrés avec la réserve (ou les rôles, quand le deck est déjà affiché au centre), et `children` en pied.
 */
export function DeckSide(props: {
  entries: BuilderEntry[];
  problems: Map<string, string[]>;
  isMissing?: (card: CardData) => boolean;
  supportFor: (card: CardData) => CardSupport | undefined;
  prefs: BuilderPrefs;
  onPrefs: (patch: Partial<BuilderPrefs>) => void;
  actions: DeckPaneActions;
  /** Valeur de mana choisie sur la courbe. */
  column: number | null;
  onColumn: (column: number | null) => void;
  /** Deck affiché au centre : la liste laisse la place aux rôles. */
  roles: boolean;
  children: React.ReactNode;
}) {
  const { actions, column } = props;
  const [filter, setFilter] = useState("");
  const commanders = props.entries.filter((e) => e.zone === "commander");
  const curve = useMemo(() => {
    const columns = Array.from({ length: 8 }, () => 0);
    for (const e of props.entries) {
      const i = e.zone === "maybe" ? null : curveColumn(e.card);
      if (i !== null) columns[i]! += e.quantity;
    }
    return columns;
  }, [props.entries]);
  const highest = Math.max(1, ...curve);
  const counts = useMemo(() => roleCounts(props.entries.filter((e) => e.zone !== "maybe")), [props.entries]);

  const zones = useMemo(() => {
    const wanted = foldName(filter);
    const keep = (e: BuilderEntry) =>
      (!wanted || foldName(e.card.name).includes(wanted) || foldName(shownName(e.card)).includes(wanted)) && (column === null || curveColumn(e.card) === column);
    const of = (zone: BuilderEntry["zone"]) => props.entries.filter((e) => e.zone === zone && keep(e));
    return { groups: groupEntries(of("main"), props.prefs.group, props.prefs.sort, shownName), maybe: groupEntries(of("maybe"), "none", props.prefs.sort, shownName)[0] };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.entries, filter, column, props.prefs.group, props.prefs.sort, localizer.version]);

  const lines = (entries: BuilderEntry[], category: string | null) =>
    entries.map((e) => (
      <Band key={entryKey(e)} entry={e} category={category} problems={props.problems.get(entryKey(e))} support={props.supportFor(e.card)} missing={props.isMissing?.(e.card) ?? false} actions={actions} />
    ));

  return (
    <aside className="ed-cote">
      <DropZone className="ed-commandants" testId="zone-commander" onDrop={(d) => actions.onDrop(d, "commander")}>
        {commanders.length === 0 ? (
          <div className="ed-sans-commandant builder-drop-hint">
            <strong>Ton commandant</strong>
            <span>Clique une carte ou glisse-la ici. Le deck prendra ses couleurs.</span>
          </div>
        ) : (
          commanders.map((e) => (
            <Commander key={entryKey(e)} entry={e} category={null} problems={props.problems.get(entryKey(e))} support={props.supportFor(e.card)} missing={props.isMissing?.(e.card) ?? false} actions={actions} />
          ))
        )}
      </DropZone>

      <div className="ed-courbe" role="group" aria-label="Courbe de mana (clic : filtrer le deck)">
        {curve.map((n, i) => (
          <button
            key={i}
            aria-pressed={column === i}
            aria-label={`${n} carte${n > 1 ? "s" : ""} de valeur ${i === 7 ? "7 et plus" : i}`}
            title={`${n} carte${n > 1 ? "s" : ""}`}
            data-testid={`courbe-deck-${i}`}
            onClick={() => props.onColumn(column === i ? null : i)}
          >
            <i style={{ height: n ? `${Math.max(4, (n / highest) * 36)}px` : "1px" }} />
            {i === 7 ? "7+" : i}
          </button>
        ))}
      </div>

      {props.roles ? (
        <div className="ed-liste">
          <RoleGauges counts={counts} testid="jauge" />
        </div>
      ) : (
        <>
          <div className="ed-outils">
            <input type="search" value={filter} data-testid="filtre-deck" onChange={(e) => setFilter(e.target.value)} placeholder="Chercher" aria-label="Chercher dans le deck" spellCheck={false} />
            <select value={props.prefs.group} data-testid="grouper" aria-label="Grouper par" onChange={(e) => props.onPrefs({ group: e.target.value as Grouping })}>
              {GROUPINGS.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </select>
          </div>
          <div className="ed-liste">
            <DropZone className="ed-groupes" testId="zone-main" onDrop={(d) => actions.onDrop(d, "main")}>
              {zones.groups.length === 0 && <p className="hint builder-drop-hint">Clique sur une carte, ou glisse-la ici, pour l'ajouter au deck.</p>}
              {zones.groups.map((g) => (
                <DropZone key={g.id} className="builder-group" testId={`groupe-${g.id}`} onDrop={(d) => actions.onDrop(d, "main", props.prefs.group === "category" ? g.category : undefined)}>
                  <GroupHeading group={g} actions={actions} />
                  {lines(g.entries, g.category)}
                </DropZone>
              ))}
            </DropZone>
            <DropZone className="builder-maybe" testId="zone-maybe" onDrop={(d) => actions.onDrop(d, "maybe")}>
              <h3>
                Réserve <span>{zones.maybe?.count ?? 0}</span>
              </h3>
              {zones.maybe ? lines(zones.maybe.entries, null) : <p className="hint builder-drop-hint">Les cartes auxquelles tu penses, sans les compter dans le deck.</p>}
            </DropZone>
          </div>
        </>
      )}

      <footer className="ed-pied">{props.children}</footer>
    </aside>
  );
}

/** Une carte du deck en bandeau : quantité, nom, coût, illustration au fond ; « − » et « + » au survol. */
function Band(props: RowProps) {
  const { entry } = props;
  const data = localizer.card(entry.card);
  const zoom = useHoverZoom(data);
  const art = illustration(entry.card);
  return (
    <div className={`ed-bandeau ${props.problems ? "has-problem" : ""} ${props.missing ? "non-possedee" : ""}`} {...rowProps(props)} {...zoom.handlers}>
      {zoom.portal}
      {art && <img className="ed-fond" src={art} alt="" loading="lazy" draggable={false} />}
      <span className="ed-qte">{entry.quantity}</span>
      <span className="ed-nom">{data.localized?.name ?? entry.card.name}</span>
      <ProblemMark problems={props.problems} />
      <SupportBadge support={props.support} onlyGaps />
      <span className="ed-cout">
        <ManaText text={entry.card.manaCost} />
      </span>
      <span className="ed-plus-moins">
        <QuantityButtons {...props} />
      </span>
    </div>
  );
}

/** Le commandant : son illustration en tête de colonne (deux commandants se partagent la hauteur). */
function Commander(props: RowProps) {
  const { entry } = props;
  const data = localizer.card(entry.card);
  const zoom = useHoverZoom(data);
  const art = illustration(entry.card);
  return (
    <div className={`ed-commandant ${props.missing ? "non-possedee" : ""}`} {...rowProps(props)} {...zoom.handlers}>
      {zoom.portal}
      {art && <img className="ed-fond" src={art} alt="" draggable={false} />}
      <span className="ed-commandant-texte">
        <span className="ed-commandant-nom">{data.localized?.name ?? entry.card.name}</span>
        <span>
          <ManaText text={entry.card.colorIdentity.length > 0 ? entry.card.colorIdentity.map((c) => `{${c}}`).join("") : "{C}"} /> Commandant
          <ProblemMark problems={props.problems} />
          <SupportBadge support={props.support} onlyGaps />
        </span>
      </span>
      <span className="ed-plus-moins">
        <QuantityButtons {...props} />
      </span>
    </div>
  );
}

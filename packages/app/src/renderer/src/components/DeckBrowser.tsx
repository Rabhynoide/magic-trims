import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  bracketTitle,
  cartesAbsentes,
  estPossedee,
  tauxVictoireMesure,
  type DeckBracket,
  deckColorIdentity,
  deckSupportPercent,
  GAME_MODES,
  isDeckLegal,
  type DeckIssue,
  type DeckSupport,
  type GameModeType,
  type ResolvedDeck,
  type SharedDeck,
} from "@magic-trims/core";
import { deckComplet, legaliteDuDeck, supportDuDeck, trancheDuDeck } from "../deck-analyse";
import type { SavedDeck } from "../storage";
import { CommanderThumbs } from "./CommanderThumbs";
import { localizer, traduireNoms } from "../localization";
import { ManaText } from "./ManaText";
import { PreconTable } from "./PreconTable";
import { loadPrecons } from "../precons";
import { copyEnginePrompt, deckEntries, openEnginePromptIssue } from "../engine-prompt";
import { DeckCardsModal } from "./DeckCardsModal";
import { BarreDeck, GrilleDecks, VignettesPrecons, type Vignette } from "./DeckVignettes";
import { normalize } from "./PreconTable";
import { memoriserVueDecks, vueDecksMemorisee, type VueDecks } from "../espaces";
import {
  DeckFilterBar,
  type DeckFacts,
  matchesFilters,
  NO_FILTERS,
  nextSort,
  SortableHeader,
  sortByValue,
  type DeckFilters,
  type SortDir,
  type SortState,
} from "./DeckFilters";

/**
 * Liste des decks en tableau : nom, couleurs, format et légalité pour chaque
 * mode de jeu. Les decks sont rangés en trois catégories : préconstruits
 * officiels (liste embarquée, voir PreconTable), decks importés, et decks partagés par le groupe
 * d'amis sur le serveur central facultatif.
 */

export type DeckCategory = "official" | "imported" | "community";

const CATEGORIES: { id: DeckCategory; label: string; empty: string; available: boolean }[] = [
  {
    id: "official",
    label: "Préconstruits officiels",
    empty: "",
    available: true,
  },
  {
    id: "imported",
    label: "Mes decks importés",
    empty: "Aucun deck pour l'instant. Crée un deck, ou importe une liste depuis Moxfield, Archidekt ou deckstats.net.",
    available: true,
  },
  {
    id: "community",
    label: "Communauté",
    empty: "Aucun deck partagé dans ton groupe pour l'instant.",
    available: true,
  },
];

/** Intitulés courts des colonnes de légalité (le nom complet est en infobulle). */
export const MODE_SHORT: Record<GameModeType, string> = {
  freeForAll: "Chacun pour\u00a0soi",
  duel: "Duel",
  teams: "Équipes",
  twoHeadedGiant: "2 têtes",
  star: "Étoile",
  archenemy: "Archenemy",
  supervillainRumble: "Rumble",
};

export const MODES = Object.keys(GAME_MODES) as GameModeType[];

/** Decks partagés par le groupe sur le serveur central (absent : pas de serveur central sur cet écran). */
export interface CommunityDecks {
  /** `off` : pas connecté à un groupe. */
  status: "off" | "loading" | "ok" | "error";
  error?: string;
  decks: SharedDeck[];
  onRefresh?: () => void;
  /** Boutons propres à chaque deck partagé (copier, retirer…). */
  actions?: (deck: SharedDeck) => ReactNode;
  /** Clic sur une ligne : choisir ce deck partagé (dans le salon d'une table). */
  onSelect?: (deck: SharedDeck) => void;
}

interface DeckLike {
  id: string;
  name: string;
  deck: ResolvedDeck;
}

interface Props {
  decks: SavedDeck[];
  community?: CommunityDecks;
  /** Deck choisi, mis en évidence. */
  selectedId?: string | null;
  /** Mode de la partie en cours, dont la colonne est mise en évidence. */
  currentMode?: GameModeType;
  /** Clic sur une ligne : choisir ce deck. */
  onSelect?: (deck: SavedDeck) => void;
  /** Boutons propres à chaque ligne (modifier, supprimer…). */
  actions?: (deck: SavedDeck) => ReactNode;
  /** Préconstruit choisi : il vient d'être ajouté à « Mes decks ». */
  onPrecon?: (deck: SavedDeck) => void;
  /** Intitulé du bouton des préconstruits (« Ajouter à mes decks », « Jouer ce deck »…). */
  preconLabel?: string;
  /** Seuls les decks gérés à 100 % se jouent : les autres sont grisés et ne se choisissent pas. */
  playableOnly?: boolean;
  /** Une seule liste (les decks reçus), sans préconstruits ni communauté : decks de Campagne. */
  single?: { label: string; empty: string };
  /**
   * Collection du compte (decks de Campagne, noms de face avant en minuscules) : un deck dont une carte manque est grisé,
   * ne se choisit pas, et ses cartes manquantes sont grisées quand on le regarde.
   */
  owned?: Set<string>;
  /** Page « Decks » (hors salon) : titre, vignettes ou liste au choix, et barre du deck choisi. */
  page?: PageDecks;
}

export interface PageDecks {
  /** À côté du titre (état de la synchronisation, taille de la collection). */
  entete?: ReactNode;
  /** Sous les onglets (brouillon à reprendre, avertissements). */
  alertes?: ReactNode;
  creer: { testid: string; onClick(): void };
  importer: { libelle: string; testid: string; onClick(): void };
  /** « Jouer ce deck » : le choisir et ouvrir le panneau de jeu. */
  onJouer(deck: SavedDeck): void;
  /** Deck choisi à l'ouverture de la page. */
  choisi: string | null;
}

export function DeckBrowser(props: Props) {
  // Noms des commandants dans la langue des cartes (recherche des vignettes).
  useSyncExternalStore(localizer.subscribe, () => localizer.version);
  /** Onglet choisi à la main ; sans choix, un nouveau joueur sans deck voit les préconstruits plutôt qu'une liste vide. */
  const [chosen, setCategory] = useState<DeckCategory | null>(null);
  const category: DeckCategory = chosen ?? (props.single || props.decks.length > 0 ? "imported" : "official");
  const community = props.community;
  const [preconCount, setPreconCount] = useState(0);
  useEffect(() => {
    void loadPrecons().then((f) => setPreconCount(f.decks.length));
  }, []);
  const counts: Record<DeckCategory, number> = {
    official: preconCount,
    imported: props.decks.length,
    community: community?.decks.length ?? 0,
  };
  const [sort, setSort] = useState<SortState>({ key: null, dir: null });
  const [filters, setFilters] = useState<DeckFilters>(NO_FILTERS);
  const sortOf = (key: SortState["key"]): SortDir => (sort.key === key ? sort.dir : null);
  const sortBy = (key: NonNullable<SortState["key"]>) => (dir: SortDir) => setSort({ key: dir ? key : null, dir });
  const autoSort = sortOf("auto");
  const setAutoSort = sortBy("auto");
  /** Deck dont on regarde les cartes (clic sur son nom). */
  const [viewing, setViewing] = useState<{ deck: DeckLike; onSelect?: () => void } | null>(null);
  const [vue, setVue] = useState<VueDecks>(vueDecksMemorisee);
  const vignettes = Boolean(props.page) && vue === "vignettes";
  const changerVue = (v: VueDecks) => {
    setVue(v);
    memoriserVueDecks(v);
  };
  /** Recherche (vignettes, et liste des préconstruits). */
  const [recherche, setRecherche] = useState("");
  /** Vignette choisie : ses actions sont dans la barre du bas. */
  const [choisi, setChoisi] = useState<string | null>(props.page?.choisi ?? null);
  const categories = props.single ? [{ ...CATEGORIES[1]!, label: props.single.label, empty: props.single.empty }] : CATEGORIES;
  const current = categories.find((c) => c.id === category)!;
  const rows: { deck: DeckLike; subtitle?: string; actions?: ReactNode; onSelect?: () => void }[] =
    category === "imported"
      ? props.decks.map((d) => ({
          deck: d,
          ...(props.actions ? { actions: props.actions(d) } : {}),
          ...(props.onSelect ? { onSelect: () => props.onSelect!(d) } : {}),
        }))
      : category === "community" && community
        ? community.decks.map((d) => ({
            deck: d,
            subtitle: `partagé par ${d.owner.name}`,
            ...(community.actions ? { actions: community.actions(d) } : {}),
            ...(community.onSelect ? { onSelect: () => community.onSelect!(d) } : {}),
          }))
        : [];
  const percents = useMemo(() => {
    const m = new Map<string, number | null>();
    for (const r of rows) m.set(r.deck.id, deckSupportPercent(supportDuDeck(r.deck.deck)));
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.decks, community?.decks, category]);
  // Couleurs, tranche et légalité de chaque ligne, calculées seulement quand un filtre ou le tri les demande.
  const needsBracket = filters.brackets.length > 0 || sort.key === "bracket";
  const needsLegality = filters.modes.length > 0;
  const facts = useMemo(() => {
    const m = new Map<string, DeckFacts>();
    for (const r of rows) {
      const legality = needsLegality ? legaliteDuDeck(r.deck.deck) : null;
      m.set(r.deck.id, {
        colors: deckColorIdentity(r.deck.deck),
        bracket: needsBracket ? trancheDuDeck(r.deck.deck)?.bracket : undefined,
        legalIn: (mode) => (legality ? isDeckLegal(legality[mode] ?? []) : true),
      });
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.decks, community?.decks, category, needsBracket, needsLegality]);
  const filteredRows = rows.filter((r) => matchesFilters(filters, facts.get(r.deck.id)!));
  const sortedRows =
    sort.key === "name"
      ? sortByValue(filteredRows, (r) => r.deck.name, sort.dir)
      : sort.key === "bracket"
        ? sortByValue(filteredRows, (r) => facts.get(r.deck.id)?.bracket ?? null, sort.dir)
        : sortByPercent(filteredRows, (r) => percents.get(r.deck.id) ?? null, autoSort);
  const hasActions = category === "imported" ? Boolean(props.actions) : Boolean(community?.actions);
  const communityMessage =
    category !== "community"
      ? null
      : !community
        ? "Les decks partagés par ton groupe se copient dans tes decks depuis l'accueil."
        : community.status === "off"
          ? "Connecte-toi à un serveur central (facultatif) pour voir les decks partagés par tes amis."
          : community.status === "loading"
            ? "Chargement des decks partagés…"
            : community.status === "error"
              ? `Decks partagés indisponibles : ${community.error ?? "erreur inconnue"}`
              : null;

  const cartesVues = viewing && (
        <DeckCardsModal
          title={viewing.deck.name}
          {...(props.owned ? { isMissing: (name: string) => !estPossedee(name, props.owned!) } : {})}
          load={() =>
            Promise.resolve({
              commanders: viewing.deck.deck.commanders.map((c) => ({ support: c, quantity: 1, data: c })),
              cards: viewing.deck.deck.cards.map((e) => ({ support: e.card, quantity: e.quantity, data: e.card })),
            })
          }
          onClose={() => setViewing(null)}
          {...(viewing.onSelect
            ? {
                onSelect: () => {
                  viewing.onSelect!();
                  setViewing(null);
                },
              }
            : {})}
        />
      );
  const onglets = (
      <div className="deck-tabs" role="tablist">
        {categories.map((c) => (
          <button
            key={c.id}
            role="tab"
            aria-selected={c.id === category}
            className={`deck-tab ${c.id === category ? "active" : ""} ${c.available ? "" : "soon"}`}
            onClick={() => setCategory(c.id)}
            title={c.available ? undefined : "Bientôt"}
          >
            {c.label}
            {c.available ? <span className="deck-tab-count">{counts[c.id]}</span> : <span className="deck-tab-soon">bientôt</span>}
          </button>
        ))}
        {category === "community" && community?.onRefresh && community.status !== "off" && (
          <button className="link deck-refresh" onClick={community.onRefresh} disabled={community.status === "loading"}>
            Actualiser
          </button>
        )}
      </div>
  );
  const liste = (
    <>
      {category === "official" ? (
        <PreconTable
          {...(props.currentMode ? { currentMode: props.currentMode } : {})}
          actionLabel={props.preconLabel ?? "Ajouter à mes decks"}
          {...(props.playableOnly ? { playableOnly: true } : {})}
          onAdded={(deck) => props.onPrecon?.(deck)}
          autoSort={autoSort}
          onAutoSort={setAutoSort}
          sort={sort}
          onSort={(key) => sortBy(key)}
          filters={filters}
          query={recherche}
          onQuery={setRecherche}
        />
      ) : communityMessage ? (
        <p className="hint deck-empty">{communityMessage}</p>
      ) : rows.length === 0 ? (
        <p className="hint deck-empty">{current.empty}</p>
      ) : sortedRows.length === 0 ? (
        <p className="hint deck-empty">Aucun deck ne correspond aux filtres.</p>
      ) : (
        <div className="deck-table-wrap">
          <table className="deck-table">
            <thead>
              <tr>
                <SortableHeader label="Nom" title="Clic : trier par ordre alphabétique" sort={sortOf("name")} onSort={sortBy("name")} testId="tri-nom" />
                <th className="deck-colors-col">Couleurs</th>
                <AutoHeader sort={autoSort} onSort={setAutoSort} />
                <BracketHeader sort={sortOf("bracket")} onSort={sortBy("bracket")} />
                <th className="deck-prompt-col" title="Copie un texte à coller à Claude (ou crée une issue GitHub préremplie) : les cartes du deck que le moteur ne gère pas encore">
                  Moteur
                </th>
                {MODES.map((m) => (
                  <th
                    key={m}
                    className={`deck-mode-col ${m === props.currentMode ? "current" : ""}`}
                    title={`${GAME_MODES[m].label} : ${GAME_MODES[m].description}`}
                  >
                    {MODE_SHORT[m]}
                  </th>
                ))}
                {hasActions && <th aria-label="Actions" />}
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((r) => {
                const manquantes = props.owned ? cartesAbsentes(r.deck.deck, props.owned) : [];
                const locked = manquantes.length > 0 || (Boolean(props.playableOnly) && !isPlayable(r.deck.deck));
                const onSelect = locked ? undefined : r.onSelect;
                return (
                <DeckRow
                  key={r.deck.id}
                  deck={r.deck}
                  subtitle={r.subtitle}
                  actions={r.actions}
                  hasActions={hasActions}
                  onSelect={onSelect}
                  locked={locked}
                  missing={manquantes}
                  onView={() => setViewing({ deck: r.deck, ...(onSelect ? { onSelect } : {}) })}
                  currentMode={props.currentMode}
                  selected={category === "imported" && r.deck.id === props.selectedId}
                />
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );

  if (!props.page) {
    return (
      <div className="deck-browser">
        {onglets}
        <DeckFilterBar filters={filters} onChange={setFilters} />
        {liste}
        {cartesVues}
      </div>
    );
  }

  const page = props.page;
  // La tuile « Nouveau deck » remplace les boutons de l'en-tête quand elle est affichée.
  const tuileCreation = vignettes && category === "imported" && !recherche && filters.colors.length + filters.brackets.length + filters.modes.length === 0;
  const mots = normalize(recherche).split(/\s+/).filter(Boolean);
  const cherches = sortedRows.filter((r) => {
    const texte = normalize(`${r.deck.name} ${r.deck.deck.commanders.map((c) => `${c.name} ${localizer.card(c).localized?.name ?? ""}`).join(" ")} ${r.subtitle ?? ""}`);
    return mots.every((m) => texte.includes(m));
  });

  return (
    <div className={`deck-browser decks-page ${vignettes ? "en-vignettes" : "en-liste"}`} data-testid="page-decks">
      <div className="decks-corps">
        <div className="decks-tete">
          <h1>Decks</h1>
          {onglets}
          {page.entete}
          {!tuileCreation && (
            <span className="decks-creation">
              <button className="primary" data-testid={page.creer.testid} onClick={page.creer.onClick}>
                Créer un deck
              </button>
              <button data-testid={page.importer.testid} onClick={page.importer.onClick}>
                {page.importer.libelle}
              </button>
            </span>
          )}
          <div className="decks-vues" role="group" aria-label="Affichage">
            {(["vignettes", "liste"] as const).map((v) => (
              <button key={v} data-testid={`vue-${v}`} aria-pressed={vue === v} onClick={() => changerVue(v)}>
                {v === "vignettes" ? "Vignettes" : "Liste"}
              </button>
            ))}
          </div>
        </div>
        {page.alertes}
        <div className="decks-filtres">
          {vignettes && (
            <>
              <input type="search" className="decks-recherche" data-testid="recherche-decks" aria-label="Chercher un deck ou un commandant" placeholder="Chercher un deck, un commandant" value={recherche} onChange={(e) => setRecherche(e.target.value)} />
              <select
                aria-label="Trier les decks"
                data-testid="tri-vignettes"
                value={sort.key && sort.dir ? `${sort.key}:${sort.dir}` : ""}
                onChange={(e) => {
                  const [key, dir] = e.target.value.split(":") as [SortState["key"], SortDir];
                  setSort(e.target.value ? { key, dir } : { key: null, dir: null });
                }}
              >
                <option value="">Ordre d'origine</option>
                <option value="name:asc">Nom (A → Z)</option>
                <option value="name:desc">Nom (Z → A)</option>
                <option value="auto:desc">Auto (le plus géré)</option>
                <option value="auto:asc">Auto (le moins géré)</option>
                <option value="bracket:asc">Tranche (croissante)</option>
                <option value="bracket:desc">Tranche (décroissante)</option>
              </select>
            </>
          )}
          <DeckFilterBar filters={filters} onChange={setFilters} />
        </div>

        {!vignettes ? (
          <section className="panel">{liste}</section>
        ) : category === "official" ? (
          <VignettesPrecons
            query={recherche}
            sort={sort}
            autoSort={autoSort}
            filters={filters}
            choisi={choisi}
            onChoisir={setChoisi}
            onAdded={(deck) => props.onPrecon?.(deck)}
            onJouer={page.onJouer}
            actionLabel={props.preconLabel ?? "Ajouter à mes decks"}
          />
        ) : communityMessage ? (
          <p className="hint deck-empty">{communityMessage}</p>
        ) : (
          grille(cherches, tuileCreation)
        )}
      </div>
      {cartesVues}
    </div>
  );

  function grille(lignes: typeof sortedRows, avecCreation: boolean) {
    if (lignes.length === 0 && !avecCreation) {
      return <p className="hint deck-empty">{rows.length === 0 ? current.empty : "Aucun deck ne correspond à la recherche ou aux filtres."}</p>;
    }
    const manquantes = new Map(lignes.map((r) => [r.deck.id, props.owned ? cartesAbsentes(r.deck.deck, props.owned) : []]));
    const items: Vignette[] = lignes.map((r) => {
      const absentes = manquantes.get(r.deck.id)!.length;
      const percent = percents.get(r.deck.id) ?? null;
      const note =
        absentes > 0
          ? `${absentes} carte${absentes > 1 ? "s" : ""} à obtenir`
          : r.deck.deck.commanders.length === 0
            ? "Sans commandant"
            : deckComplet(r.deck.deck)
              ? null
              : percent === null
                ? "Cartes inconnues"
                : `${percent} % géré`;
      return {
        id: r.deck.id,
        nom: r.deck.name,
        cartes: r.deck.deck.commanders,
        couleurs: facts.get(r.deck.id)!.colors,
        mention: r.subtitle,
        note,
      };
    });
    const ligne = lignes.find((r) => r.deck.id === choisi) ?? lignes[0];
    return (
      <>
        {lignes.length === 0 && <p className="hint">{current.empty}</p>}
        <GrilleDecks items={items} choisi={ligne?.deck.id ?? null} onChoisir={setChoisi} creation={avecCreation ? page!.creer : undefined} importation={avecCreation ? page!.importer : undefined} />
        {ligne && barre(ligne, manquantes.get(ligne.deck.id)!)}
      </>
    );
  }

  function barre(r: (typeof sortedRows)[number], absentes: string[]) {
    const deck = r.deck.deck;
    const complet = deckComplet(deck);
    const jouable = absentes.length === 0 && isPlayable(deck);
    const commandants = deck.commanders.map((c) => c.name).join(" & ");
    const nombre = deck.commanders.length + deck.cards.reduce((n, c) => n + c.quantity, 0);
    const legality = legaliteDuDeck(deck);
    const mien = category === "imported" ? props.decks.find((d) => d.id === r.deck.id) : undefined;
    return (
      <BarreDeck
        nom={r.deck.name}
        cartes={deck.commanders}
        mention={[r.subtitle, nombre !== 100 ? `${nombre} cartes` : null, absentes.length > 0 ? "pas encore jouable" : null].filter(Boolean).join(" · ")}
        support={supportDuDeck(deck)}
        bracket={trancheDuDeck(deck)}
        issues={(m) => issuesTraduites(deck, legality[m])}
        {...(complet
          ? {}
          : {
              onPrompt: () => void copyEnginePrompt(r.deck.name, commandants, deckEntries(deck)),
              onIssue: () => void openEnginePromptIssue(r.deck.name, commandants, deckEntries(deck)),
            })}
        onVoir={() => setViewing({ deck: r.deck })}
        actions={r.actions}
        {...(mien && jouable ? { onJouer: () => page!.onJouer(mien) } : {})}
      />
    );
  }
}

const issuesTraduites = (deck: ResolvedDeck, issues: DeckIssue[] = []) => issues.map((i) => ({ ...i, message: traduireNoms(deck, i.message) }));

/** Un deck en construction peut être enregistré sans commandant : il ne se joue pas encore. */
export const isPlayable = (deck: ResolvedDeck) => deck.commanders.length > 0 && deckComplet(deck);

function DeckRow(props: {
  deck: DeckLike;
  subtitle?: string | undefined;
  actions?: ReactNode;
  hasActions: boolean;
  onSelect?: (() => void) | undefined;
  /** Clic sur le nom : voir les cartes du deck. */
  onView: () => void;
  currentMode?: GameModeType | undefined;
  selected: boolean;
  /** Deck qu'on ne peut pas jouer (incomplet en Campagne, ou non géré à 100 % dans un choix de deck) : ligne grisée. */
  locked?: boolean;
  /** Cartes pas encore possédées (Campagne). */
  missing?: string[];
}) {
  const { deck, onSelect } = props;
  const legality = legaliteDuDeck(deck.deck);
  const support = supportDuDeck(deck.deck);
  const complete = deckComplet(deck.deck);
  const bracket = trancheDuDeck(deck.deck);
  const colors = deckColorIdentity(deck.deck);
  const commanders = deck.deck.commanders.map((c) => c.name).join(" & ");
  const cardCount = deck.deck.commanders.length + deck.deck.cards.reduce((n, c) => n + c.quantity, 0);

  return (
    <tr
      className={`${props.selected ? "selected" : ""} ${onSelect ? "selectable" : ""} ${props.locked ? "locked" : ""}`}
      data-testid="ligne-deck"
      data-jouable={props.locked ? "non" : "oui"}
      title={!props.locked ? undefined : props.missing?.length ? `Deck non jouable : il te manque\n${traduireNoms(deck.deck, nameList(props.missing))}` : deck.deck.commanders.length === 0 ? "Deck sans commandant : il ne peut pas être joué" : "Deck non géré à 100 % par le moteur : il ne peut pas être joué"}
      onClick={onSelect}
    >
      <td
        className={`deck-name viewable ${thumbClass(deck.deck.commanders.length)}`}
        title="Clic : voir les cartes du deck"
        onClick={(e) => {
          e.stopPropagation();
          props.onView();
        }}
      >
        <CommanderThumbs cards={deck.deck.commanders} />
        <strong>{deck.name}</strong>
        {commanders && commanders !== deck.name && <span>{commanders}</span>}
        {props.subtitle && <span className="deck-owner">{props.subtitle}</span>}
        {cardCount !== 100 && <span className="badge badge-warn">{cardCount} cartes</span>}
      </td>
      <td className="deck-colors">
        <ManaText text={colors.length > 0 ? colors.map((c) => `{${c}}`).join("") : "{C}"} />
      </td>
      <td className="deck-auto-col">
        <SupportMark support={support} />
      </td>
      <td className="deck-auto-col">
        <BracketMark bracket={bracket} deckName={deck.name} />
      </td>
      <td className="deck-prompt-col" onClick={complete ? undefined : (e) => e.stopPropagation()}>
        {!complete && (
          <>
            <PromptButton onClick={() => void copyEnginePrompt(deck.name, commanders, deckEntries(deck.deck))} />
            <IssueButton onClick={() => void openEnginePromptIssue(deck.name, commanders, deckEntries(deck.deck))} />
          </>
        )}
      </td>
      {MODES.map((m) => (
        <td key={m} className={`deck-mode-col ${m === props.currentMode ? "current" : ""}`}>
          <LegalityMark issues={issuesTraduites(deck.deck, legality[m])} mode={m} />
        </td>
      ))}
      {props.hasActions && (
        <td className="deck-actions" onClick={(e) => e.stopPropagation()}>
          {props.actions}
        </td>
      )}
    </tr>
  );
}

/** Bouton « Prompt moteur » d'une ligne (une icône : la hauteur des lignes ne change pas). */
export function PromptButton(props: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      className="link prompt-btn"
      disabled={props.disabled}
      onClick={props.onClick}
      title="Prompt moteur : copie les cartes de ce deck que le moteur ne gère pas (texte Oracle, effets manquants, issues), à coller à Claude"
      aria-label="Copier le prompt moteur"
    >
      📋
    </button>
  );
}

/** Bouton « Créer une issue » d'une ligne : ouvre l'issue GitHub préremplie avec le prompt moteur (une icône, hauteur de ligne inchangée). */
export function IssueButton(props: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      className="link prompt-btn"
      disabled={props.disabled}
      onClick={props.onClick}
      title="Créer une issue GitHub : ouvre dans ton navigateur une issue préremplie avec le prompt moteur de ce deck (tu la valides avec ton compte GitHub)"
      aria-label="Créer une issue GitHub avec le prompt moteur"
    >
      🐙
    </button>
  );
}

export type { SortDir };

/** Tri de la colonne « Auto » : décroissant, croissant, puis ordre d'origine. */
function nextAutoSort(d: SortDir): SortDir {
  return d === null ? "desc" : d === "desc" ? "asc" : null;
}

/** Tri stable par pourcentage ; les decks sans pourcentage (inconnu, analyse en cours) restent en bas. */
export function sortByPercent<T>(items: T[], percent: (item: T) => number | null, dir: SortDir): T[] {
  if (!dir) return items;
  const sign = dir === "desc" ? -1 : 1;
  return items
    .map((item, i) => ({ item, i, p: percent(item) }))
    .sort((a, b) => {
      if (a.p === null || b.p === null) return a.p === b.p ? a.i - b.i : a.p === null ? 1 : -1;
      return (a.p - b.p) * sign || a.i - b.i;
    })
    .map((x) => x.item);
}

/** En-tête « Auto » cliquable, avec indicateur de tri (largeur fixe : la mise en page ne bouge pas). */
export function AutoHeader(props: { sort: SortDir; onSort: (d: SortDir) => void }) {
  const { sort } = props;
  return (
    <th
      className="deck-auto-col sortable"
      aria-sort={sort === "desc" ? "descending" : sort === "asc" ? "ascending" : "none"}
      title="Part des cartes que le moteur gère entièrement en mode automatique (détail au survol de chaque valeur). Clic : trier par ce pourcentage"
      onClick={() => props.onSort(nextAutoSort(sort))}
    >
      Auto<span className="sort-arrow">{sort === "desc" ? "▼" : sort === "asc" ? "▲" : "↕"}</span>
    </th>
  );
}

/** Place réservée à gauche du nom pour les miniatures des commandants. */
export function thumbClass(count: number): string {
  return count === 0 ? "" : count === 1 ? "with-thumbs" : "with-thumbs two";
}

export function LegalityMark(props: { issues: DeckIssue[]; mode: GameModeType }) {
  const legal = isDeckLegal(props.issues);
  const label = GAME_MODES[props.mode].label;
  const title = legal
    ? `Légal en ${label}`
    : `Non légal en ${label} :\n${props.issues.map((i) => `• ${i.message}`).join("\n")}`;
  return (
    <span className={`legal-mark ${legal ? "ok" : "ko"}`} title={title} aria-label={title}>
      {legal ? "✓" : "✗"}
    </span>
  );
}

/** Noms de cartes pour l'infobulle, sans la rendre interminable. */
function nameList(names: string[], max = 12): string {
  const shown = names.slice(0, max).map((n) => `    ${n}`);
  if (names.length > max) shown.push(`    … et ${names.length - max} autres`);
  return shown.join("\n");
}

/** En-tête « Tranche » (tranches officielles de Commander). */
export function BracketHeader(props: { sort: SortDir; onSort: (d: SortDir) => void }) {
  return (
    <SortableHeader
      label="Tranche"
      className="deck-auto-col"
      title="Tranche officielle de Commander (Brackets), estimée d'après les Game Changers, la destruction de terrains et les tours supplémentaires. Clic : trier par tranche"
      sort={props.sort}
      onSort={props.onSort}
      testId="tri-tranche"
    />
  );
}

/** Tranche Commander estimée, avec le détail et le taux de victoire mesuré en bots au survol. */
export function BracketMark(props: { bracket: DeckBracket | undefined; deckName: string }) {
  if (!props.bracket) return <span className="support-mark none">…</span>;
  const rate = tauxVictoireMesure(props.deckName);
  const title = bracketTitle(props.bracket, rate);
  return (
    <span className={`support-mark bracket b${props.bracket.bracket}`} title={title} aria-label={title}>
      {props.bracket.bracket}
      {rate !== null && <small> · {rate} %</small>}
    </span>
  );
}

/** Pourcentage de cartes entièrement gérées par le moteur, avec le détail au survol. */
export function SupportMark(props: { support: DeckSupport }) {
  const s = props.support;
  const percent = deckSupportPercent(s);
  if (percent === null) {
    return (
      <span className="support-mark none" title="Cartes du deck inconnues">
        —
      </span>
    );
  }
  const withPartial = Math.floor(((s.full + s.partial) / s.total) * 100);
  const lines = [
    `${percent} % des cartes sont entièrement gérées par le moteur.`,
    `✓ ${s.full} automatiques sur ${s.total}`,
  ];
  if (s.partial > 0) lines.push(`½ ${s.partial} en partie (${withPartial} % avec elles) :`, nameList(s.partialNames));
  if (s.manual > 0) lines.push(`✋ ${s.manual} à la main :`, nameList(s.manualNames));
  const title = lines.join("\n");
  const level = percent >= 95 ? "high" : percent >= 80 ? "mid" : "low";
  return (
    <span className={`support-mark ${level}`} title={title} aria-label={title}>
      {percent} %
    </span>
  );
}

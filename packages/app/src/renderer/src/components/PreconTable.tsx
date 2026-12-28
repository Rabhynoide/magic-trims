import { texteErreur } from "../erreurs";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { deckSupportPercent, GAME_MODES, type CardData, type DeckBracket, type DeckSupport, type GameModeType } from "@magic-trims/core";
import { commanderCards } from "../commander-cards";
import {
  addPrecon,
  loadPreconOracle,
  loadPrecons,
  preconCommanders,
  preconEntries,
  preconIssues,
  preconBracket,
  preconSupport,
  savedPrecon,
  type Precon,
  loadPreconCards,
} from "../precons";
import { session } from "../session";
import type { SavedDeck } from "../storage";
import { CommanderThumbs } from "./CommanderThumbs";
import { copyEnginePrompt, openEnginePromptIssue } from "../engine-prompt";
import { AutoHeader, BracketHeader, BracketMark, LegalityMark, MODES, MODE_SHORT, IssueButton, PromptButton, SupportMark, sortByPercent, thumbClass, type SortDir } from "./DeckBrowser";
import { matchesFilters, SortableHeader, sortByValue, type DeckFilters, type SortKey, type SortState } from "./DeckFilters";
import { isDeckLegal } from "@magic-trims/core";
import { ManaText } from "./ManaText";
import { DeckCardsModal } from "./DeckCardsModal";

/**
 * Préconstruits filtrés et triés, avec leur analyse (« Auto », tranche) : commun à la liste et aux vignettes.
 */
export function usePrecons(props: {
  query: string;
  /** Tri courant (nom, Auto, tranche) et filtres, gardés par DeckBrowser. */
  sort: SortState;
  autoSort: SortDir;
  filters: DeckFilters;
  onAdded: (deck: SavedDeck) => void;
}) {
  const { query } = props;
  const [precons, setPrecons] = useState<Precon[] | null>(null);
  /** Colonne « Auto », remplie au fur et à mesure (analyse des 186 decks ≈ 8 s en tout, pendant les temps morts de l'écran). */
  const [supports, setSupports] = useState<ReadonlyMap<string, DeckSupport>>(new Map());
  const [brackets, setBrackets] = useState<ReadonlyMap<string, DeckBracket>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const [, refresh] = useState(0);
  // Miniatures des commandants : cherchées sur Scryfall pour toute la liste d'un coup.
  const cartesVersion = useSyncExternalStore(commanderCards.subscribe, () => commanderCards.version);

  useEffect(() => {
    let alive = true;
    void loadPrecons().then((file) => {
      if (!alive) return;
      setPrecons(file.decks);
      // Le texte Oracle (colonne « Auto ») arrive après : la liste s'affiche sans
      // l'attendre, puis les decks sont analysés par petits lots pour ne pas figer l'écran.
      void loadPreconOracle().then((oracle) => {
        let next = 0;
        const done = new Map<string, DeckSupport>();
        const doneB = new Map<string, DeckBracket>();
        let affiche = 0;
        const step = () => {
          if (!alive) return;
          const until = performance.now() + 12;
          while (next < file.decks.length && performance.now() < until) {
            const p = file.decks[next++]!;
            done.set(p.id, preconSupport(p, oracle));
            doneB.set(p.id, preconBracket(p, oracle));
          }
          // Redessiner 186 lignes coûte bien plus que l'analyse d'un lot : l'écran suit deux fois par seconde au plus.
          if (next >= file.decks.length || performance.now() - affiche > 500) {
            affiche = performance.now();
            setSupports(new Map(done));
            setBrackets(new Map(doneB));
          }
          // Clics, défilement et saisie passent avant le deck suivant. Délai court : quand l'écran n'est jamais au
          // repos (PC chargé), un deck par seconde laisserait « Jouer ce deck » grisé pendant des minutes.
          if (next < file.decks.length) requestIdleCallback(step, { timeout: 60 });
        };
        step();
      });
    });
    return () => {
      alive = false;
    };
  }, []);

  const filtered = useMemo(() => {
    if (!precons) return [];
    const words = normalize(query).split(/\s+/).filter(Boolean);
    if (words.length === 0) return precons;
    return precons.filter((p) => {
      const haystack = normalize(`${p.name} ${preconCommanders(p)} ${p.setName} ${p.set}`);
      return words.every((w) => haystack.includes(w));
    });
  }, [precons, query]);
  const matching = filtered.filter((p) =>
    matchesFilters(props.filters, {
      colors: p.colors,
      bracket: brackets.get(p.id)?.bracket,
      legalIn: (m) => isDeckLegal(preconIssues(p, m)),
    }),
  );
  const shown =
    props.sort.key === "name"
      ? sortByValue(matching, (p) => p.name, props.sort.dir)
      : props.sort.key === "bracket"
        ? sortByValue(matching, (p) => brackets.get(p.id)?.bracket ?? null, props.sort.dir)
        : sortByPercent(
            matching,
            (p) => {
              const s = supports.get(p.id);
              return s ? deckSupportPercent(s) : null;
            },
            props.autoSort,
          );

  const fullyAuto = (p: Precon) => {
    const s = supports.get(p.id);
    return s !== undefined && s.total > 0 && s.full === s.total;
  };

  const add = async (p: Precon) => {
    if (busy) return;
    setBusy(p.id);
    try {
      const { deck, missing } = await addPrecon(p);
      if (missing.length > 0) session.toast(`Cartes introuvables sur Scryfall : ${missing.join(", ")}`);
      refresh((n) => n + 1);
      props.onAdded(deck);
    } catch (err) {
      session.toast(`Ajout impossible : ${texteErreur(err)}`);
    } finally {
      setBusy(null);
    }
  };

  const copyPrompt = async (p: Precon) => {
    const oracle = await loadPreconOracle();
    await copyEnginePrompt(p.name, preconCommanders(p), preconEntries(p, oracle));
  };

  const issuePrompt = async (p: Precon) => {
    const oracle = await loadPreconOracle();
    await openEnginePromptIssue(p.name, preconCommanders(p), preconEntries(p, oracle));
  };

  return { precons, supports, brackets, shown, fullyAuto, busy, add, copyPrompt, issuePrompt, cartesVersion };
}

/**
 * Onglet « Préconstruits officiels » : tous les decks Commander vendus par
 * Wizards (liste générée depuis mtg.wtf). Choisir un deck l'ajoute à « Mes
 * decks » (cartes cherchées sur Scryfall), puis le passe au parent.
 */
export function PreconTable(props: {
  currentMode?: GameModeType;
  /** Intitulé du bouton de chaque ligne. */
  actionLabel: string;
  /** Choix d'un deck à jouer : un préconstruit non géré à 100 % ne se choisit pas. */
  playableOnly?: boolean;
  onAdded: (deck: SavedDeck) => void;
  /** Tri de la colonne « Auto » (état gardé par DeckBrowser). */
  autoSort: SortDir;
  onAutoSort: (d: SortDir) => void;
  sort: SortState;
  onSort: (key: SortKey) => (d: SortDir) => void;
  filters: DeckFilters;
  /** Recherche, gardée par DeckBrowser (la même dans les deux vues). */
  query: string;
  onQuery: (query: string) => void;
}) {
  const { query, onQuery: setQuery } = props;
  const { precons, supports, brackets, shown, fullyAuto, busy, add, copyPrompt, issuePrompt } = usePrecons(props);
  /** Préconstruit dont on regarde les cartes (clic sur son nom). */
  const [viewing, setViewing] = useState<Precon | null>(null);
  const sortDir = (key: SortKey): SortDir => (props.sort.key === key ? props.sort.dir : null);

  if (!precons) return <p className="hint deck-empty">Chargement des préconstruits…</p>;

  return (
    <>
      <input
        className="deck-search"
        type="search"
        placeholder="Chercher un deck, un commandant ou une édition…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {shown.length === 0 ? (
        <p className="hint deck-empty">Aucun préconstruit ne correspond à la recherche ou aux filtres.</p>
      ) : (
        <div className="deck-table-wrap">
          <table className="deck-table">
            <thead>
              <tr>
                <SortableHeader label="Nom" title="Clic : trier par ordre alphabétique" sort={sortDir("name")} onSort={props.onSort("name")} testId="tri-nom" />
                <th className="deck-colors-col">Couleurs</th>
                <AutoHeader sort={props.autoSort} onSort={props.onAutoSort} />
                <BracketHeader sort={sortDir("bracket")} onSort={props.onSort("bracket")} />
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
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const saved = savedPrecon(p);
                const commanders = p.commanders.flatMap((l) => {
                  const card = commanderCards.get(l);
                  return card ? [card] : ([] as CardData[]);
                });
                return (
                  <tr key={p.id}>
                    <td
                      className={`deck-name viewable ${thumbClass(p.commanders.length)}`}
                      title={p.note ? `${p.note}\nClic : voir les cartes du deck` : "Clic : voir les cartes du deck"}
                      onClick={() => setViewing(p)}
                    >
                      <CommanderThumbs cards={commanders} />
                      <strong>{p.name}</strong>
                      <span>{preconCommanders(p)}</span>
                      <span className="deck-set">
                        {p.setName}
                        {p.edition === "collector" && (
                          <span className="badge" title="Édition collector : mêmes cartes, illustrations alternatives">
                            collector
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="deck-colors">
                      <ManaText text={p.colors.length > 0 ? p.colors.map((c) => `{${c}}`).join("") : "{C}"} />
                    </td>
                    <td className="deck-auto-col">
                      {supports.has(p.id) ? (
                        <SupportMark support={supports.get(p.id)!} />
                      ) : (
                        <span className="support-mark none" title="Analyse des cartes en cours…">
                          …
                        </span>
                      )}
                    </td>
                    <td className="deck-auto-col">
                      <BracketMark bracket={brackets.get(p.id)} deckName={p.name} />
                    </td>
                    <td className="deck-prompt-col">
                      {!fullyAuto(p) && (
                        <>
                          <PromptButton onClick={() => void copyPrompt(p)} />
                          <IssueButton onClick={() => void issuePrompt(p)} />
                        </>
                      )}
                    </td>
                    {MODES.map((m) => (
                      <td key={m} className={`deck-mode-col ${m === props.currentMode ? "current" : ""}`}>
                        <LegalityMark issues={preconIssues(p, m)} mode={m} />
                      </td>
                    ))}
                    <td className="deck-actions">
                      <button className="link" disabled={busy !== null || (props.playableOnly === true && !fullyAuto(p))} title={props.playableOnly !== true || fullyAuto(p) ? undefined : supports.has(p.id) ? "Deck non géré à 100 % par le moteur : il ne peut pas être joué" : "Analyse des cartes en cours : encore quelques secondes"} onClick={() => void add(p)}>
                        {busy === p.id ? "Recherche des cartes…" : saved ? `${props.actionLabel} (déjà ajouté)` : props.actionLabel}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {viewing && <DeckCardsModal title={viewing.name} load={() => loadPreconCards(viewing)} onClose={() => setViewing(null)} />}
    </>
  );
}

export function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

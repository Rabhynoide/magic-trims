import { texteErreur } from "../erreurs";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addCard,
  BASIC_LANDS,
  changePrinting,
  allCategories,
  bracketTitle,
  builderText,
  canBeCommander,
  cartesAbsentes,
  estPossedee,
  cleanCategory,
  deckBracket,
  deckCount,
  EMPTY_BUILDER,
  entryKey,
  entryProblems,
  maybeLine,
  moveCategory,
  moveEntry,
  openBuilder,
  renameCategory,
  roleCounts,
  setQuantity,
  toggleCategory,
  toResolvedDeck,
  validateCommanderDeck,
  withMaybe,
  type BuilderDeck,
  type BuilderEntry,
  type BuilderGroup,
  type BuilderZone,
  type CardData,
  type CardSearchFilters,
} from "@magic-trims/core";
import { Overlays } from "../components/Overlays";
import { Modal } from "../components/Modal";
import { DeckStatsPanel, TestHandPanel } from "../components/DeckStatsPanel";
import { traduireNoms } from "../localization";
import { shownName, useLocalized, useSupports, type Dragged } from "../components/builder/common";
import { SearchPane } from "../components/builder/SearchPane";
import { DeckPane } from "../components/builder/DeckPane";
import { DeckSide } from "../components/builder/DeckSide";
import { RoleGauges } from "../components/builder/RoleGauges";
import { BasicsModal } from "../components/builder/BasicsModal";
import { ChancePanel } from "../components/builder/ChancePanel";
import { PrintingModal } from "../components/builder/PrintingModal";
import { SuggestionsPanel } from "../components/builder/SuggestionsPanel";
import { ExportModal, readDeckText, TextModal } from "../components/builder/TextModal";
import { session } from "../session";
import { storage, type BuilderDraft, type BuilderPrefs, type SavedDeck } from "../storage";
import { ui, type MenuItem } from "../ui-store";
import "../components/builder/editeur.css";

/** Nombre de modifications gardées pour « Annuler ». */
const HISTORY = 200;

interface History {
  past: BuilderDeck[];
  present: BuilderDeck;
  future: BuilderDeck[];
}

function useHistory(initial: BuilderDeck) {
  const [h, setH] = useState<History>({ past: [], present: initial, future: [] });
  const change = useCallback((f: (d: BuilderDeck) => BuilderDeck) => {
    setH((s) => {
      const next = f(s.present);
      return next === s.present ? s : { past: [...s.past, s.present].slice(-HISTORY), present: next, future: [] };
    });
  }, []);
  /** Nom et notes : frappe continue, hors de l'historique des cartes. */
  const type = useCallback((patch: Pick<Partial<BuilderDeck>, "name" | "notes">) => setH((s) => ({ ...s, present: { ...s.present, ...patch } })), []);
  const undo = useCallback(() => setH((s) => (s.past.length === 0 ? s : { past: s.past.slice(0, -1), present: keepTyped(s.past.at(-1)!, s.present), future: [s.present, ...s.future] })), []);
  const redo = useCallback(() => setH((s) => (s.future.length === 0 ? s : { past: [...s.past, s.present], present: keepTyped(s.future[0]!, s.present), future: s.future.slice(1) })), []);
  /** Charge un deck sans rien laisser à annuler. */
  const reset = useCallback((deck: BuilderDeck) => setH({ past: [], present: deck, future: [] }), []);
  return { deck: h.present, change, type, undo, redo, reset, canUndo: h.past.length > 0, canRedo: h.future.length > 0 };
}
const keepTyped = (deck: BuilderDeck, now: BuilderDeck): BuilderDeck => ({ ...deck, name: now.name, notes: now.notes });

/** Remplace les terrains de base par ceux choisis ; une édition déjà présente est gardée. */
function setBasics(deck: BuilderDeck, lands: { card: CardData; quantity: number }[]): BuilderDeck {
  const names = new Set<string>(Object.values(BASIC_LANDS));
  let next: BuilderDeck = deck;
  for (const e of deck.entries) {
    if (e.zone !== "main" || !names.has(e.card.name)) continue;
    const total = deck.entries.reduce((n, x) => (x.zone === "main" && x.card.name === e.card.name ? n + x.quantity : n), 0);
    if (lands.find((l) => l.card.name === e.card.name)?.quantity !== total) next = setQuantity(next, entryKey(e), 0);
  }
  for (const { card, quantity } of lands) {
    const kept = deck.entries.filter((e) => e.zone === "main" && e.card.name === card.name);
    if (kept.reduce((n, e) => n + e.quantity, 0) !== quantity) next = addCard(next, kept[0]?.card ?? card, "main", quantity, kept[0]?.categories ?? []);
  }
  return next;
}

const contentOf = (deck: BuilderDeck) => `${deck.name}\n${builderText(deck)}`;

type Tab = "ajout" | "deck" | "ideas" | "stats" | "hand" | "check" | "notes";

/** Éditeur de deck : créer un deck ou modifier un des siens. */
export function DeckBuilder(props: {
  /** Deck à modifier ; absent : nouveau deck. */
  initial?: SavedDeck | undefined;
  /** Modifications non enregistrées à reprendre. */
  draft?: BuilderDraft | undefined;
  onClose: () => void;
  onSaved: (deck: SavedDeck) => void;
  /**
   * Deck de Campagne : la recherche se limite à la collection (`owned`, noms de face avant en minuscules), et
   * l'enregistrement passe par le serveur (`save` renvoie son message d'erreur) au lieu des decks de la Partie libre.
   */
  campagne?: { owned: Set<string>; save: (deck: SavedDeck) => Promise<string | null> };
}) {
  useLocalized();
  const [saved, setSaved] = useState<SavedDeck | null>(props.initial ?? null);
  const start = useMemo(() => (props.initial ? openBuilder(props.initial.name, props.initial.deck, props.initial.text) : { deck: EMPTY_BUILDER, maybe: [] }), [props.initial]);
  const { deck, change, type, undo, redo, reset, canUndo, canRedo } = useHistory(start.deck);
  const [savedContent, setSavedContent] = useState(() => contentOf(start.deck));
  const [loading, setLoading] = useState(start.maybe.length > 0 || Boolean(props.draft));
  const [tab, setTab] = useState<Tab>("ajout");
  /** Valeur de mana choisie sur la courbe de la colonne du deck. */
  const [column, setColumn] = useState<number | null>(null);
  const [dialog, setDialog] = useState<"text" | "export" | "leave" | "basics" | null>(null);
  const [printing, setPrinting] = useState<{ key: string; card: CardData } | null>(null);
  const [preset, setPreset] = useState<({ id: number } & Partial<CardSearchFilters>) | null>(null);
  const [prefs, setPrefs] = useState<BuilderPrefs>(storage.getBuilderPrefs);
  const [synced, setSynced] = useState(!props.initial?.edited);
  const patchPrefs = (patch: Partial<BuilderPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    storage.setBuilderPrefs(next);
  };

  // La réserve et un brouillon ne contiennent que des noms : leurs cartes viennent du cache du PC, sinon de Scryfall.
  const loaded = useRef(false);
  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    if (!loading) return;
    void (async () => {
      let base = start.deck;
      if (start.maybe.length > 0) {
        const cards = await window.magic?.resolveCards(start.maybe.map(maybeLine)).catch(() => null);
        base = withMaybe(start.deck, start.maybe, cards ?? start.maybe.map(() => null));
      }
      setSavedContent(contentOf(base));
      reset(base);
      if (props.draft) {
        try {
          const r = await readDeckText(props.draft.name, props.draft.text);
          reset({ ...r.deck, name: props.draft.name });
          for (const w of r.warnings) session.toast(w);
        } catch (err) {
          session.toast(`Reprise impossible : ${texteErreur(err)}`);
          props.onClose();
          return;
        }
      }
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const content = useMemo(() => contentOf(deck), [deck]);
  const dirty = !loading && content !== savedContent;

  // Brouillon : gardé pendant l'édition, effacé une fois le deck enregistré ou abandonné.
  useEffect(() => {
    if (loading || props.campagne) return;
    const timer = setTimeout(() => storage.setBuilderDraft(dirty ? { deckId: saved?.id ?? null, name: deck.name, text: builderText(deck) } : null), 400);
    return () => clearTimeout(timer);
  }, [content, dirty, loading, saved, deck]);

  const resolved = useMemo(() => toResolvedDeck(deck), [deck]);
  const issues = useMemo(() => validateCommanderDeck(resolved), [resolved]);
  const problems = useMemo(() => entryProblems(deck), [deck]);
  const bracket = useMemo(() => deckBracket(resolved), [resolved]);
  const played = useMemo(() => deck.entries.filter((e) => e.zone !== "maybe"), [deck.entries]);
  const allCards = useMemo(() => deck.entries.map((e) => e.card), [deck.entries]);
  const supportFor = useSupports(allCards);
  const notFull = played.filter((e) => (supportFor(e.card)?.level ?? "full") !== "full");
  const commanders = deck.entries.filter((e) => e.zone === "commander").map((e) => e.card);
  const identity = useMemo(() => (commanders.length > 0 ? ["W", "U", "B", "R", "G"].filter((c) => commanders.some((k) => k.colorIdentity.includes(c))) : null), [commanders.map((c) => c.id).join()]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of deck.entries) m.set(e.card.oracleId, (m.get(e.card.oracleId) ?? 0) + e.quantity);
    return m;
  }, [deck.entries]);
  const total = deckCount(deck);

  const absentes = useMemo(() => (props.campagne ? cartesAbsentes(resolved, props.campagne.owned) : []), [resolved, props.campagne]);

  const save = async (): Promise<boolean> => {
    const name = deck.name.trim() || commanders.map(shownName).join(" & ") || "Deck sans nom";
    const named = { ...deck, name };
    const next: SavedDeck = {
      ...(saved ?? { id: crypto.randomUUID(), importedAt: Date.now() }),
      name,
      text: builderText(named),
      deck: resolved,
      edited: !synced,
    };
    if (props.campagne) {
      const error = await props.campagne.save(next);
      if (error) {
        session.toast(`Enregistrement impossible : ${error}`);
        return false;
      }
    } else {
      // Le deck a pu être modifié ou supprimé ailleurs entre-temps (synchronisation) : seul le nôtre est remplacé.
      const all = storage.getDecks();
      const ok = storage.setDecks(all.some((d) => d.id === next.id) ? all.map((d) => (d.id === next.id ? next : d)) : [...all, next]);
      if (!ok) {
        session.toast("Enregistrement impossible : l'espace de l'appli est plein. Supprime un deck dont tu ne te sers plus, puis réessaie.");
        return false;
      }
    }
    type({ name });
    setSaved(next);
    setSavedContent(contentOf(named));
    if (!props.campagne) storage.setBuilderDraft(null);
    props.onSaved(next);
    session.toast(`« ${name} » est enregistré.`, "info");
    return true;
  };
  /** Enregistre l'état actuel comme un nouveau deck ; l'éditeur reste sur le deck d'origine. */
  const saveCopy = async () => {
    const name = `${(deck.name.trim() || commanders.map(shownName).join(" & ") || "Deck sans nom").slice(0, 50)} (copie)`;
    const copy: SavedDeck = { id: crypto.randomUUID(), name, text: builderText(deck), deck: resolved, importedAt: Date.now(), edited: true };
    if (props.campagne) {
      const error = await props.campagne.save(copy);
      if (error) return session.toast(`Copie impossible : ${error}`);
    } else if (!storage.setDecks([...storage.getDecks(), copy])) return session.toast("Copie impossible : l'espace de l'appli est plein.");
    props.onSaved(copy);
    session.toast(`« ${name} » est dans tes decks.`, "info");
  };
  const leave = () => (dirty ? setDialog("leave") : props.onClose());

  const edit = (f: (d: BuilderDeck) => BuilderDeck) => {
    setSynced(false);
    change(f);
  };

  const keys = useRef({ save, undo, redo, dirty });
  keys.current = { save, undo, redo, dirty };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === "s") {
        e.preventDefault();
        if (keys.current.dirty) void keys.current.save();
      }
      const el = e.target as HTMLElement | null;
      if (el && ["INPUT", "TEXTAREA"].includes(el.tagName) && (el as HTMLInputElement).type !== "checkbox") return;
      if (key === "z" && !e.shiftKey) keys.current.undo();
      else if (key === "y" || (key === "z" && e.shiftKey)) keys.current.redo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const onDrop = (d: Dragged, zone: BuilderZone, category?: string | null) => {
    if (d.from === "search" && props.campagne && !estPossedee(d.card.name, props.campagne.owned))
      return session.toast("Cette carte n'est pas dans ta collection : obtiens-la à la boutique.");
    if (d.from === "search") return edit((x) => addCard(x, d.card, zone, 1, category ? [category] : []));
    const entry = deck.entries.find((e) => entryKey(e) === d.key);
    if (!entry) return;
    if (entry.zone !== zone) return edit((x) => moveEntry(x, d.key, zone));
    if (zone === "main" && category !== undefined && category !== d.category) edit((x) => moveCategory(x, d.key, d.category, category));
  };

  const newCategory = async (apply: (name: string) => void) => {
    const name = cleanCategory((await ui.ask("Nom de la catégorie", "")) ?? "");
    if (name) apply(name);
  };

  const onMenu = (entry: BuilderEntry, x: number, y: number) => {
    const key = entryKey(entry);
    const items: MenuItem[] = [];
    if (entry.zone !== "commander") {
      items.push({
        label: "Nombre d'exemplaires…",
        onClick: () => void ui.askNumber(`Nombre d'exemplaires de ${shownName(entry.card)}`, entry.quantity, 0).then((n) => n !== null && edit((d) => setQuantity(d, key, n))),
      });
      if (canBeCommander(entry.card)) items.push({ label: "Choisir comme commandant", onClick: () => edit((d) => moveEntry(d, key, "commander")) });
    }
    if (entry.zone !== "main") items.push({ label: "Mettre dans le deck", onClick: () => edit((d) => moveEntry(d, key, "main")) });
    if (entry.zone !== "maybe") items.push({ label: "Mettre dans la réserve", onClick: () => edit((d) => moveEntry(d, key, "maybe")) });
    items.push({ label: "Changer d'édition…", onClick: () => setPrinting({ key, card: entry.card }) });
    items.push({ label: "Retirer", onClick: () => edit((d) => setQuantity(d, key, 0)) }, { label: "", separator: true });
    for (const c of allCategories(deck)) items.push({ label: `${entry.categories.includes(c) ? "✓" : "\u2003"} ${c}`, onClick: () => edit((d) => toggleCategory(d, key, c)) });
    items.push({ label: "Nouvelle catégorie…", onClick: () => void newCategory((name) => edit((d) => toggleCategory(d, key, name))) });
    ui.openMenu(x, y, items);
  };

  const onGroupMenu = (group: BuilderGroup, x: number, y: number) => {
    const every = (f: (d: BuilderDeck, e: BuilderEntry) => BuilderDeck) => edit((d) => group.entries.reduce(f, d));
    const items: MenuItem[] = [];
    if (group.category) {
      const category = group.category;
      items.push(
        { label: "Renommer la catégorie…", onClick: () => void ui.ask("Nouveau nom de la catégorie", category).then((n) => n?.trim() && edit((d) => renameCategory(d, category, n))) },
        { label: "Supprimer la catégorie (garde les cartes)", onClick: () => edit((d) => renameCategory(d, category, "")) },
      );
    }
    items.push(
      { label: "Ajouter ces cartes à une catégorie…", onClick: () => void newCategory((name) => every((d, e) => (e.categories.includes(name) ? d : toggleCategory(d, entryKey(e), name)))) },
      { label: "Mettre ces cartes dans la réserve", onClick: () => every((d, e) => moveEntry(d, entryKey(e), "maybe")) },
      { label: "Retirer ces cartes", onClick: () => every((d, e) => setQuantity(d, entryKey(e), 0)) },
    );
    ui.openMenu(x, y, items);
  };

  const statEntries = (list: BuilderEntry[]) => list.map((e) => ({ support: e.card, quantity: e.quantity, data: e.card as CardData }));
  const mains = useMemo(() => statEntries(deck.entries.filter((e) => e.zone === "main")), [deck.entries]);
  const leaders = useMemo(() => statEntries(deck.entries.filter((e) => e.zone === "commander")), [deck.entries]);
  const alerts = issues.length + notFull.length + (absentes.length > 0 ? 1 : 0);
  const tabs: [Tab, string][] = [
    ["ajout", "Ajouter des cartes"],
    ["deck", "Voir le deck"],
    ["ideas", "Suggestions"],
    ["stats", "Statistiques"],
    ["hand", "Mains d'essai"],
    ["check", alerts > 0 ? `À corriger (${alerts})` : "Prêt à jouer ✓"],
    ["notes", "Notes"],
  ];
  // Pied de la colonne du deck : le premier point à corriger.
  const blocking =
    commanders.length === 0
      ? "Choisis un commandant"
      : absentes.length > 0
        ? `${absentes.length} carte${absentes.length > 1 ? "s" : ""} à obtenir`
        : issues.length > 0
          ? traduireNoms(resolved, issues[0]!.message)
          : notFull.length > 0
            ? `${notFull.length} carte${notFull.length > 1 ? "s" : ""} pas encore gérée${notFull.length > 1 ? "s" : ""}`
            : null;
  const others = alerts - 1;
  const isMissing = props.campagne ? (card: CardData) => !estPossedee(card.name, props.campagne!.owned) : undefined;
  const actions = { onMenu, onGroupMenu, onDrop, onQuantity: (e: BuilderEntry, n: number) => edit((d) => setQuantity(d, entryKey(e), n)) };
  const paneProps = { entries: deck.entries, problems, ...(isMissing ? { isMissing } : {}), supportFor, prefs, onPrefs: patchPrefs, actions };

  return (
    <div className="builder ed" data-testid="editeur-deck">
      <header className="ed-haut">
        <button className="ed-b" data-testid="quitter-editeur" onClick={leave}>
          ← Mes decks
        </button>
        <input className="builder-name" data-testid="nom-deck" value={deck.name} maxLength={60} placeholder={commanders.map(shownName).join(" & ") || "Nom du deck"} aria-label="Nom du deck" onChange={(e) => type({ name: e.target.value })} />
        {props.campagne && <span className="ed-etiquette camp">Campagne</span>}
        <span className={`ed-etiquette builder-count ${total === 100 ? "ok" : ""}`} data-testid="nombre-cartes" title="Cartes du deck, commandant compris">
          {total} / 100
        </span>
        {total > 0 && (
          <span className={`ed-etiquette bracket b${bracket.bracket}`} title={bracketTitle(bracket)}>
            Tranche {bracket.bracket}
          </span>
        )}
        <span className="builder-spacer" />
        <button className="ed-b ed-icone" title="Annuler (Ctrl+Z)" aria-label="Annuler" data-testid="annuler" disabled={!canUndo} onClick={undo}>
          ↶
        </button>
        <button className="ed-b ed-icone" title="Rétablir (Ctrl+Y)" aria-label="Rétablir" data-testid="retablir" disabled={!canRedo} onClick={redo}>
          ↷
        </button>
        <button className="ed-b" data-testid="terrains-base" title="Terrains de base" onClick={() => setDialog("basics")}>
          <span className="long">Terrains de base</span>
          <span className="court">Terrains</span>
        </button>
        <button className="ed-b" data-testid="modifier-liste" title="Coller ou modifier la liste" onClick={() => setDialog("text")}>
          <span className="long">Coller ou modifier la liste</span>
          <span className="court">Liste</span>
        </button>
        <button className="ed-b" data-testid="exporter-deck" disabled={total === 0} onClick={() => setDialog("export")}>
          Exporter
        </button>
      </header>

      {loading ? (
        <p className="hint builder-loading">Chargement des cartes…</p>
      ) : (
        <div className="ed-corps">
          <main className="ed-centre">
            <div className="ed-onglets" role="tablist">
              {tabs.map(([id, label]) => (
                <button key={id} role="tab" aria-selected={tab === id} data-testid={`onglet-editeur-${id}`} onClick={() => setTab(id)}>
                  {label}
                </button>
              ))}
            </div>
            {/* La recherche reste montée : ses filtres et ses résultats survivent au changement d'onglet. */}
            <div className="ed-panneau" hidden={tab !== "ajout"}>
              <SearchPane owned={props.campagne?.owned ?? null} preset={preset} identity={identity} counts={counts} onlyFull={prefs.onlyFull} onOnlyFull={(onlyFull) => patchPrefs({ onlyFull })} onAdd={(card, zone) => edit((d) => addCard(d, card, zone))} />
            </div>
            {tab === "deck" && (
              <div className="ed-panneau">
                <DeckPane {...paneProps} column={column} />
              </div>
            )}
            {tab !== "ajout" && tab !== "deck" && (
              <div className="ed-defile">
                {tab === "ideas" && (
                  <SuggestionsPanel
                    deck={deck}
                    identity={identity}
                    onAdd={(card, zone) => edit((d) => addCard(d, card, zone))}
                    onSearch={(asked) => {
                      setPreset((p) => ({ id: (p?.id ?? 0) + 1, ...asked }));
                      setTab("ajout");
                    }}
                  />
                )}
                {tab === "stats" && (
                  <div className="ed-stats">
                    <DeckStatsPanel commanders={leaders} cards={mains} />
                    <RolePanel entries={played} />
                    <ChancePanel deck={deck} />
                  </div>
                )}
                {tab === "hand" && <TestHandPanel cards={mains} />}
                {tab === "check" && (
                  <div className="ed-problemes" data-testid="liste-problemes">
                    {alerts === 0 && <div className="issue issue-ok">Deck légal et entièrement géré : il est prêt à jouer.</div>}
                    {alerts > 0 && <h2>À corriger avant de jouer</h2>}
                    {absentes.length > 0 && (
                      <div className="issue issue-error" data-testid="cartes-absentes">
                        Pas encore dans ta collection (grisées : le deck ne pourra pas être joué tant que tu ne les as pas) :
                        <ul>
                          {absentes.map((n) => (
                            <li key={n}>{traduireNoms(resolved, n)}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {issues.map((i) => (
                      <div key={i.message} className={`issue issue-${i.level}`}>
                        {traduireNoms(resolved, i.message)}
                      </div>
                    ))}
                    {notFull.length > 0 && (
                      <div className="issue issue-warning">
                        Pas encore gérées à 100 % par le moteur (le deck ne pourra pas être joué) :
                        <ul>
                          {notFull.map((e) => (
                            <li key={entryKey(e)}>{shownName(e.card)}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
                {tab === "notes" && (
                  <textarea className="builder-notes" data-testid="notes-deck" value={deck.notes} maxLength={20_000} placeholder="Plan de jeu, idées, cartes à tester… Tes notes suivent le deck, y compris si tu le partages avec ton groupe." onChange={(e) => type({ notes: e.target.value })} />
                )}
              </div>
            )}
          </main>

          <DeckSide {...paneProps} column={column} onColumn={setColumn} roles={tab === "deck"}>
            <button className={`ed-etat ${blocking ? "" : "pret"}`} data-testid="etat-deck" title="Voir le détail" onClick={() => setTab("check")}>
              <strong>{blocking ?? "Prêt à jouer"}</strong>
              <span>{!blocking ? "Légal, géré à 100 %" : others > 0 ? `et ${others} autre${others > 1 ? "s" : ""} point${others > 1 ? "s" : ""}` : "Voir le détail"}</span>
            </button>
            <button className="ed-or" data-testid="enregistrer-deck" disabled={!dirty} title="Ctrl+S" onClick={() => void save()}>
              {dirty || !saved ? "Enregistrer" : "Enregistré"}
            </button>
          </DeckSide>
        </div>
      )}

      {dialog === "text" && (
        <TextModal
          deck={deck}
          sourceUrl={saved?.sourceUrl}
          onClose={() => setDialog(null)}
          onApply={(next, fromSite) => {
            change(() => ({ ...next, name: deck.name || next.name }));
            setSynced(fromSite);
            setDialog(null);
          }}
        />
      )}
      {dialog === "basics" && (
        <BasicsModal
          deck={deck}
          onClose={() => setDialog(null)}
          onApply={(lands) => {
            setDialog(null);
            edit((d) => setBasics(d, lands));
          }}
        />
      )}
      {printing && (
        <PrintingModal
          card={printing.card}
          onClose={() => setPrinting(null)}
          onPick={(card) => {
            setPrinting(null);
            edit((d) => changePrinting(d, printing.key, card));
          }}
        />
      )}
      {dialog === "export" && <ExportModal deck={deck} onClose={() => setDialog(null)} onCopy={() => { setDialog(null); void saveCopy(); }} />}
      {dialog === "leave" && (
        <Modal title="Enregistrer les modifications ?" onClose={() => setDialog(null)}>
          <div className="row">
            <button className="primary" data-testid="quitter-enregistrer" onClick={() => void save().then((ok) => ok && props.onClose())}>
              Enregistrer
            </button>
            <button
              className="danger"
              data-testid="quitter-abandonner"
              onClick={() => {
                storage.setBuilderDraft(null);
                props.onClose();
              }}
            >
              Ne pas enregistrer
            </button>
            <button onClick={() => setDialog(null)}>Continuer l'édition</button>
          </div>
        </Modal>
      )}
      <Overlays />
    </div>
  );
}

/** Cartes par rôle, avec les repères habituels d'un deck Commander. */
function RolePanel(props: { entries: BuilderEntry[] }) {
  const counts = useMemo(() => roleCounts(props.entries), [props.entries]);
  return (
    <div className="deck-stats" data-testid="stats-roles">
      <h3>Rôles et repères</h3>
      <RoleGauges counts={counts} testid="role" utiles />
      <p className="hint">Estimation d'après le texte des cartes ; une carte peut avoir plusieurs rôles. Les repères sont des habitudes, pas des règles.</p>
    </div>
  );
}

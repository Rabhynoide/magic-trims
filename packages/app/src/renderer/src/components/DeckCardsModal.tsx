import { texteErreur } from "../erreurs";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  CARD_TYPE_GROUPS,
  cardSupport,
  cardTypeGroup,
  deckSupportPercent,
  cardsSupport,
  type CardData,
  type CardSupport,
  type SupportCardData,
} from "@magic-trims/core";
import { dataImage, supportHint } from "../cards";
import { localizer } from "../localization";
import { useHoverZoom } from "./useHoverZoom";
import { Modal } from "./Modal";
import { DeckStatsPanel, TestHandPanel } from "./DeckStatsPanel";

/** Une carte de la liste : texte Oracle (pour le niveau de support), exemplaires, et carte Scryfall si on l'a (images, traduction). */
export interface DeckCardEntry {
  support: SupportCardData;
  quantity: number;
  data?: CardData | undefined;
}

export interface DeckCardsContent {
  commanders: DeckCardEntry[];
  cards: DeckCardEntry[];
}

/**
 * Fenêtre « cartes du deck » : le commandant en tête, puis les cartes rangées
 * par type, avec leur image (dans la langue choisie) et ce que le moteur gère
 * de chacune (✓ automatique, ½ en partie, ✋ à la main).
 */
export function DeckCardsModal(props: {
  title: string;
  /** Contenu direct, ou chargement (préconstruits : les images sont cherchées sur Scryfall). */
  load: () => Promise<DeckCardsContent>;
  onClose: () => void;
  /** Bouton « Choisir ce deck » (decks importés, préconstruits de la Campagne). */
  onSelect?: (() => void) | undefined;
  /** Autre libellé pour ce bouton (achat en boutique). */
  selectLabel?: string;
  /** Campagne : carte pas encore possédée, affichée grisée. */
  isMissing?: (name: string) => boolean;
}) {
  const [content, setContent] = useState<DeckCardsContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [onlyGaps, setOnlyGaps] = useState(false);
  const [view, setView] = useState<"cards" | "stats" | "hand">("cards");
  useSyncExternalStore(localizer.subscribe, () => localizer.version);

  useEffect(() => {
    let alive = true;
    props.load().then(
      (c) => alive && setContent(c),
      (e) => alive && setError(texteErreur(e)),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const levels = useMemo(() => {
    const m = new Map<string, CardSupport>();
    if (content) for (const e of [...content.commanders, ...content.cards]) m.set(e.support.name, cardSupport(e.support));
    return m;
  }, [content]);

  const summary = useMemo(() => {
    if (!content) return null;
    const s = cardsSupport([...content.commanders, ...content.cards].map((e) => ({ card: e.support, quantity: e.quantity })));
    return { total: s.total, percent: deckSupportPercent(s), partial: s.partial, manual: s.manual };
  }, [content]);

  const groups = useMemo(() => {
    if (!content) return [];
    const keep = (e: DeckCardEntry) => !onlyGaps || levels.get(e.support.name)?.level !== "full";
    return CARD_TYPE_GROUPS.map((g) => ({
      ...g,
      entries: content.cards
        .filter((e) => cardTypeGroup(e.support.typeLine) === g.id && keep(e))
        .sort((a, b) => a.support.name.localeCompare(b.support.name)),
    })).filter((g) => g.entries.length > 0);
  }, [content, onlyGaps, levels]);

  const missingCount = useMemo(
    () => (content && props.isMissing ? [...content.commanders, ...content.cards].filter((e) => props.isMissing!(e.support.name)).length : 0),
    [content, props.isMissing],
  );

  const commanders = content?.commanders.filter((e) => !onlyGaps || levels.get(e.support.name)?.level !== "full") ?? [];

  return (
    <Modal title={props.title} onClose={props.onClose} wide>
      {error ? (
        <p className="hint">Liste des cartes indisponible : {error}</p>
      ) : !content ? (
        <p className="hint">Chargement des cartes…</p>
      ) : (
        <div className="deck-cards">
          <div className="deck-tabs deck-cards-views" role="tablist">
            {([["cards", "Cartes"], ["stats", "Stats"], ["hand", "Mains d'essai"]] as const).map(([id, label]) => (
              <button key={id} role="tab" aria-selected={view === id} data-testid={`onglet-${id}`} className={`deck-tab ${view === id ? "active" : ""}`} onClick={() => setView(id)}>
                {label}
              </button>
            ))}
          </div>
          <div className="deck-cards-bar">
            <span>
              {summary!.total} cartes
              {summary!.percent !== null && ` · ${summary!.percent} % gérées par le moteur`}
              {summary!.partial > 0 && ` · ½ ${summary!.partial}`}
              {summary!.manual > 0 && ` · ✋ ${summary!.manual}`}
              {missingCount > 0 && ` · ${missingCount} pas dans ta collection (grisées)`}
            </span>
            {view === "cards" && <label>
              <input type="checkbox" checked={onlyGaps} onChange={(e) => setOnlyGaps(e.target.checked)} /> Seulement les cartes non gérées
            </label>}
            {props.onSelect && (
              <button className="primary" onClick={props.onSelect}>
                {props.selectLabel ?? "Choisir ce deck"}
              </button>
            )}
          </div>
          {view === "stats" && <DeckStatsPanel commanders={content.commanders} cards={content.cards} />}
          {view === "hand" && <TestHandPanel cards={content.cards} />}
          {view === "cards" && commanders.length > 0 && <Section label={commanders.length > 1 ? "Commandants" : "Commandant"} entries={commanders} levels={levels} isMissing={props.isMissing} />}
          {view === "cards" && groups.map((g) => (
            <Section key={g.id} label={g.label} entries={g.entries} levels={levels} isMissing={props.isMissing} />
          ))}
          {view === "cards" && commanders.length === 0 && groups.length === 0 && <p className="hint">Toutes les cartes sont gérées.</p>}
        </div>
      )}
    </Modal>
  );
}

function Section(props: { label: string; entries: DeckCardEntry[]; levels: Map<string, CardSupport>; isMissing?: ((name: string) => boolean) | undefined }) {
  const count = props.entries.reduce((n, e) => n + e.quantity, 0);
  return (
    <section className="deck-cards-section">
      <h3>
        {props.label} <span>({count})</span>
      </h3>
      <div className="deck-cards-grid">
        {props.entries.map((e) => (
          <CardTile key={e.support.name} entry={e} support={props.levels.get(e.support.name)!} missing={props.isMissing?.(e.support.name) ?? false} />
        ))}
      </div>
    </section>
  );
}

function CardTile(props: { entry: DeckCardEntry; support: CardSupport; missing: boolean }) {
  const { entry, support } = props;
  const data = entry.data ? localizer.card(entry.data) : undefined;
  const img = data ? dataImage(data, "normal") : null;
  const name = data?.localized?.name ?? entry.support.name;
  const hint =
    support.level === "full" ? "Gérée entièrement par le moteur." : supportHint(support);
  const zoom = useHoverZoom(data);
  return (
    <div
      className={`deck-card ${props.missing ? "non-possedee" : ""}`}
      {...(props.missing ? { "data-testid": "carte-non-possedee", "data-card-name": entry.support.name, title: "Pas dans ta collection" } : {})}
      {...zoom.handlers}
    >
      {zoom.portal}
      {img ? (
        <img src={img} alt={name} loading="lazy" draggable={false} />
      ) : (
        <div className="deck-card-text">
          <strong>{name}</strong>
          <span>{entry.support.typeLine}</span>
        </div>
      )}
      {entry.quantity > 1 && <span className="deck-card-qty">×{entry.quantity}</span>}
      <span className={`deck-card-support ${support.level}`}>{support.level === "full" ? "✓" : support.level === "partial" ? "½" : "✋"}</span>
    </div>
  );
}

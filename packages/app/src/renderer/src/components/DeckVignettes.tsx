import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { deckSupportPercent, GAME_MODES, type CardData, type DeckBracket, type DeckIssue, type DeckSupport, type GameModeType } from "@magic-trims/core";
import { illustration } from "../accueil/illustration";
import { commanderCards } from "../commander-cards";
import { localizer } from "../localization";
import { loadPreconCards, preconCommanders, preconIssues, savedPrecon, type Precon } from "../precons";
import type { SavedDeck } from "../storage";
import { ZOOM_DELAY_MS } from "../ui-store";
import { ThumbZoom, type Rect } from "./CommanderThumbs";
import { BracketMark, IssueButton, LegalityMark, MODES, MODE_SHORT, PromptButton, SupportMark } from "./DeckBrowser";
import { DeckCardsModal } from "./DeckCardsModal";
import type { DeckFilters, SortDir, SortState } from "./DeckFilters";
import { usePrecons } from "./PreconTable";

/** Decks en vignettes : l'illustration du commandant, et une barre en bas pour le deck choisi. */

export interface Vignette {
  id: string;
  nom: string;
  /** Cartes des commandants (absentes tant que Scryfall n'a pas répondu). */
  cartes: CardData[];
  couleurs: string[];
  /** Propriétaire d'un deck partagé, édition d'un préconstruit. */
  mention?: string | undefined;
  /** Pourquoi le deck n'est pas jouable (vignette grisée). */
  note: string | null;
}

const NOMS_COULEURS: Record<string, string> = { W: "blanc", U: "bleu", B: "noir", R: "rouge", G: "vert", C: "incolore" };
const ORDRE_COULEURS = ["W", "U", "B", "R", "G"];

const nomsCartes = (cartes: CardData[]) => cartes.map((c) => localizer.card(c).localized?.name ?? c.name).join(" & ");

export function Pastilles(props: { couleurs: string[] }) {
  const couleurs = props.couleurs.length > 0 ? ORDRE_COULEURS.filter((c) => props.couleurs.includes(c)) : ["C"];
  return (
    <span role="img" aria-label={`Couleurs : ${couleurs.map((c) => NOMS_COULEURS[c]).join(", ")}`} className="hp-pastilles">
      {couleurs.map((c) => (
        <span key={c} className={`hp-pastille ${c}`} />
      ))}
    </span>
  );
}

/** Carte agrandie au survol d'une illustration (la première, ou celle du second commandant). */
function useZoomCarte() {
  const [zoom, setZoom] = useState<{ carte: CardData; rect: Rect } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [fin] = useState(() => () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setZoom(null);
  });
  useEffect(() => fin, [fin]);
  // La page défile sous la souris : la carte agrandie ne suivrait plus.
  useEffect(() => {
    if (!zoom) return;
    window.addEventListener("scroll", fin, true);
    return () => window.removeEventListener("scroll", fin, true);
  }, [zoom, fin]);
  const debut = (carte: CardData, el: Element) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      if (!el.isConnected) return;
      const r = el.getBoundingClientRect();
      setZoom({ carte: localizer.card(carte), rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } });
    }, ZOOM_DELAY_MS);
  };
  return { debut, fin, portail: zoom && createPortal(<ThumbZoom card={zoom.carte} rect={zoom.rect} />, document.body) };
}

/** Une vignette (mémorisée : l'analyse des préconstruits ne redessine que celles qui changent). */
const Tuile = memo(function Tuile(props: {
  id: string;
  nom: string;
  commandants: string;
  cartes: CardData[];
  couleurs: string[];
  mention?: string | undefined;
  note: string | null;
  choisie: boolean;
  onChoisir(id: string): void;
}) {
  const zoom = useZoomCarte();
  const artiste = props.cartes[0]?.artist;
  return (
    <>
      <button
        className={`deck-vignette-tuile ${props.note ? "grisee" : ""}`}
        data-testid="vignette-deck"
        data-jouable={props.note ? "non" : "oui"}
        aria-pressed={props.choisie}
        title={artiste ? `Illustration : ${artiste}` : undefined}
        onClick={() => {
          zoom.fin();
          props.onChoisir(props.id);
        }}
        onMouseLeave={zoom.fin}
      >
        <span className="deck-vignette-art">
          {props.cartes.map((c, i) => {
            const src = illustration(c);
            return src ? <img key={c.id + i} src={src} alt="" loading="lazy" decoding="async" draggable={false} onMouseEnter={(e) => zoom.debut(c, e.currentTarget.closest("button")!)} /> : null;
          })}
        </span>
        <span className="deck-vignette-voile" />
        {props.note && <span className="deck-vignette-note">{props.note}</span>}
        <span className="deck-vignette-texte">
          <strong>{props.nom}</strong>
          {props.commandants !== props.nom && <span>{props.commandants}</span>}
          {props.mention && <em>{props.mention}</em>}
          <Pastilles couleurs={props.couleurs} />
        </span>
      </button>
      {zoom.portail}
    </>
  );
});

export function GrilleDecks(props: {
  items: Vignette[];
  choisi: string | null;
  onChoisir(id: string): void;
  creation?: { testid: string; onClick(): void } | undefined;
  importation?: { libelle: string; testid: string; onClick(): void } | undefined;
}) {
  useSyncExternalStore(localizer.subscribe, () => localizer.version);
  return (
    <div className="deck-vignettes">
      {props.creation && props.importation && (
        <div className="deck-vignette-nouveau">
          <strong>Nouveau deck</strong>
          <button className="deck-vignette-creer" data-testid={props.creation.testid} onClick={props.creation.onClick}>
            Créer un deck
          </button>
          <button className="hp-secondaire" data-testid={props.importation.testid} onClick={props.importation.onClick}>
            {props.importation.libelle}
          </button>
        </div>
      )}
      {props.items.map((v) => (
        <Tuile
          key={v.id}
          id={v.id}
          nom={v.nom}
          commandants={nomsCartes(v.cartes)}
          cartes={v.cartes}
          couleurs={v.couleurs}
          mention={v.mention}
          note={v.note}
          choisie={v.id === props.choisi}
          onChoisir={props.onChoisir}
        />
      ))}
    </div>
  );
}

/** Barre du deck choisi, collée en bas de la page. */
export function BarreDeck(props: {
  nom: string;
  cartes: CardData[];
  mention?: string;
  support: DeckSupport | undefined;
  bracket: DeckBracket | undefined;
  issues: (mode: GameModeType) => DeckIssue[];
  onPrompt?: () => void;
  onIssue?: () => void;
  onVoir(): void;
  /** Boutons propres au deck (modifier, partager, supprimer, copier, ajouter…). */
  actions?: ReactNode;
  /** Absent : deck non jouable tel quel. */
  onJouer?: () => void;
  occupe?: boolean;
}) {
  const zoom = useZoomCarte();
  const carte = props.cartes[0];
  const image = illustration(carte);
  return (
    <section className="deck-barre" aria-label="Deck choisi" data-testid="barre-deck">
      {carte && image && <img src={image} alt="" onMouseEnter={(e) => zoom.debut(carte, e.currentTarget)} onMouseLeave={zoom.fin} />}
      {zoom.portail}
      <div className="deck-barre-texte">
        <strong>{props.nom}</strong>
        <span>
          {[nomsCartes(props.cartes), props.mention].filter(Boolean).join(" · ")}
        </span>
        <span className="deck-barre-faits">
          <span>
            Auto {props.support ? <SupportMark support={props.support} /> : <span className="support-mark none">…</span>}
          </span>
          <span>
            Tranche <BracketMark bracket={props.bracket} deckName={props.nom} />
          </span>
          <span className="deck-barre-modes">
            {MODES.map((m) => (
              <span key={m} title={GAME_MODES[m].label}>
                {MODE_SHORT[m]} <LegalityMark issues={props.issues(m)} mode={m} />
              </span>
            ))}
          </span>
        </span>
      </div>
      <div className="deck-barre-actions">
        {props.onPrompt && <PromptButton onClick={props.onPrompt} />}
        {props.onIssue && <IssueButton onClick={props.onIssue} />}
        <button data-testid="voir-cartes" onClick={props.onVoir}>
          Voir les cartes
        </button>
        {props.actions}
        {props.onJouer && (
          <button className="deck-barre-jouer" data-testid="jouer-deck" disabled={props.occupe} onClick={props.onJouer}>
            Jouer ce deck
          </button>
        )}
      </div>
    </section>
  );
}

/** Vignettes des préconstruits officiels. */
export function VignettesPrecons(props: {
  query: string;
  sort: SortState;
  autoSort: SortDir;
  filters: DeckFilters;
  choisi: string | null;
  onChoisir(id: string): void;
  onAdded(deck: SavedDeck): void;
  onJouer(deck: SavedDeck): void;
  actionLabel: string;
}) {
  /** Deck ajouté par « Jouer ce deck » : à jouer dès qu'il est enregistré. */
  const jouerApres = useRef(false);
  const { precons, supports, brackets, shown, fullyAuto, busy, add, copyPrompt, issuePrompt, cartesVersion } = usePrecons({
    ...props,
    onAdded: (deck) => {
      props.onAdded(deck);
      if (jouerApres.current) props.onJouer(deck);
    },
  });
  const [voir, setVoir] = useState<Precon | null>(null);
  // Cartes des commandants : le même tableau tant qu'aucune nouvelle carte n'arrive, pour ne pas redessiner les vignettes.
  const cartes = useMemo(
    () =>
      new Map(
        (precons ?? []).map((p) => [
          p.id,
          p.commanders.flatMap((l) => {
            const c = commanderCards.get(l);
            return c ? [c] : [];
          }),
        ]),
      ),
    [precons, cartesVersion],
  );
  if (!precons) return <p className="hint deck-empty">Chargement des préconstruits…</p>;
  if (shown.length === 0) return <p className="hint deck-empty">Aucun préconstruit ne correspond à la recherche ou aux filtres.</p>;

  const items: Vignette[] = shown.map((p) => {
    const s = supports.get(p.id);
    return {
      id: p.id,
      nom: p.name,
      cartes: cartes.get(p.id)!,
      couleurs: p.colors,
      mention: p.edition === "collector" ? `${p.setName} (collector)` : p.setName,
      note: s && !fullyAuto(p) ? `${deckSupportPercent(s) ?? 0} % géré` : null,
    };
  });
  const p = shown.find((x) => x.id === props.choisi) ?? shown[0]!;
  const miennes = cartes.get(p.id)!;
  const jouer = (ensuite: boolean) => {
    jouerApres.current = ensuite;
    void add(p);
  };
  return (
    <>
      <GrilleDecks items={items} choisi={p.id} onChoisir={props.onChoisir} />
      <BarreDeck
        nom={p.name}
        cartes={miennes}
        mention={[miennes.length === 0 ? preconCommanders(p) : null, p.setName, p.note].filter(Boolean).join(" · ")}
        support={supports.get(p.id)}
        bracket={brackets.get(p.id)}
        issues={(m) => preconIssues(p, m)}
        {...(fullyAuto(p) ? {} : { onPrompt: () => void copyPrompt(p), onIssue: () => void issuePrompt(p) })}
        onVoir={() => setVoir(p)}
        actions={
          <button disabled={busy !== null} onClick={() => jouer(false)}>
            {busy === p.id ? "Recherche des cartes…" : savedPrecon(p) ? `${props.actionLabel} (déjà ajouté)` : props.actionLabel}
          </button>
        }
        {...(fullyAuto(p) ? { onJouer: () => jouer(true) } : {})}
        occupe={busy !== null}
      />
      {voir && <DeckCardsModal title={voir.name} load={() => loadPreconCards(voir)} onClose={() => setVoir(null)} />}
    </>
  );
}

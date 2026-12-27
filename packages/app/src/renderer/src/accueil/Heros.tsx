import { useSyncExternalStore, type ReactNode } from "react";
import { localizer } from "../localization";
import type { SavedDeck } from "../storage";
import { commandants, couleurs, illustration, illustrationDeck } from "./illustration";

const NOMS_COULEURS: Record<string, string> = { W: "blanc", U: "bleu", B: "noir", R: "rouge", G: "vert", C: "incolore" };

export interface Tuile {
  testid: string;
  titre: string;
  texte: string;
  action: string;
  onClick(): void;
  /** Illustration de fond (URL art_crop) ; sinon fond uni. */
  image?: string | null;
  inactif?: boolean;
}

/**
 * Accueil d'un mode : l'illustration du commandant choisi en fond, le deck et ses voisins, le grand bouton
 * « Jouer » et des tuiles d'accès rapide.
 */
export function Heros(props: {
  etiquette: string;
  /** Deck mis en avant (absent : `vide` est affiché à la place). */
  deck: SavedDeck | undefined;
  decks: SavedDeck[];
  onChoisir(deck: SavedDeck): void;
  onTousLesDecks(): void;
  vide: ReactNode;
  onJouer(): void;
  tuiles: Tuile[];
  pied?: ReactNode;
}) {
  useSyncExternalStore(localizer.subscribe, () => localizer.version);
  const { deck } = props;
  const fond = illustrationDeck(deck);
  const artiste = deck?.deck.commanders[0]?.artist;
  // Le deck choisi d'abord, puis les plus récents.
  const voisins = deck ? [deck, ...props.decks.filter((d) => d.id !== deck.id).sort((a, b) => (b.updatedAt ?? b.importedAt) - (a.updatedAt ?? a.importedAt))].slice(0, 4) : [];
  // Ordre stable : changer de deck ne déplace pas les vignettes.
  const vignettes = props.decks.filter((d) => voisins.includes(d));
  return (
    <div className="hp-heros">
      {fond && <img className="hp-fond" src={fond} alt="" />}
      <div className="hp-voile" />
      <main>
        <div className="hp-tete">
          <div className="hp-deck">
            {deck ? (
              <>
                <span className="hp-etiquette">{props.etiquette}</span>
                <h1 data-testid="accueil-deck">{deck.name}</h1>
                <div className="hp-commandant">
                  <span role="img" aria-label={`Couleurs : ${couleurs(deck).map((c) => NOMS_COULEURS[c]).join(", ")}`} className="hp-pastilles">
                    {couleurs(deck).map((c) => (
                      <span key={c} className={`hp-pastille ${c}`} />
                    ))}
                  </span>
                  <span>{commandants(deck)}</span>
                </div>
                <div className="hp-vignettes" role="group" aria-label="Changer de deck">
                  {vignettes.map((d) => (
                    <button key={d.id} data-testid="deck-vignette" aria-pressed={d.id === deck.id} aria-label={`Choisir ${d.name}`} title={d.name} onClick={() => props.onChoisir(d)}>
                      {illustrationDeck(d) ? <img src={illustrationDeck(d)!} alt="" /> : <span>{d.name.slice(0, 2)}</span>}
                    </button>
                  ))}
                  <button className="hp-secondaire" data-testid="tous-mes-decks" onClick={props.onTousLesDecks}>
                    Tous mes decks
                  </button>
                </div>
              </>
            ) : (
              props.vide
            )}
          </div>
          <button className="hp-jouer" data-testid="jouer" onClick={props.onJouer}>
            Jouer
          </button>
        </div>
        <div className="hp-tuiles">
          {props.tuiles.map((t) => (
            <button key={t.testid} className="hp-tuile" data-testid={t.testid} disabled={t.inactif} onClick={t.onClick}>
              {t.image && <img src={t.image} alt="" />}
              <span className="hp-tuile-voile" />
              <span className="hp-tuile-texte">
                <span>
                  <strong>{t.titre}</strong>
                  <span>{t.texte}</span>
                </span>
                <span className="hp-tuile-action">{t.action}</span>
              </span>
            </button>
          ))}
        </div>
        <footer>
          {props.pied}
          {fond && <span>Illustration{artiste ? ` : ${artiste}` : ""}, © Wizards of the Coast</span>}
        </footer>
      </main>
    </div>
  );
}

/** Illustrations des commandants d'autres decks, pour le fond des tuiles. */
export function illustrationsTuiles(decks: SavedDeck[], sauf: SavedDeck | undefined, n: number): (string | null)[] {
  const images = [...decks.filter((d) => d.id !== sauf?.id), ...(sauf ? [sauf] : [])].map((d) => illustration(d.deck.commanders.at(-1))).filter((x): x is string => !!x);
  return Array.from({ length: n }, (_, i) => (images.length ? images[i % images.length]! : null));
}

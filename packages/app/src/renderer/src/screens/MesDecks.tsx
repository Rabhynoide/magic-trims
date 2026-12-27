import { useState } from "react";
import type { SharedDeck } from "@magic-trims/core";
import { session } from "../session";
import { storage, type BuilderDraft, type SavedDeck } from "../storage";
import type { useDeckSync } from "../deckSync";
import { DeckBuilder } from "./DeckBuilder";
import { DeckImport } from "./DeckImport";
import { DeckBrowser } from "../components/DeckBrowser";
import type { Community } from "../community";

/** Page « Decks » de la Partie libre : mes decks, préconstruits et decks partagés par le groupe. */
export function MesDecks(props: {
  community: Community;
  deckSync: ReturnType<typeof useDeckSync>;
  decks: SavedDeck[];
  setDecks(decks: SavedDeck[]): void;
  choisi: string | null;
  onJouer(deck: SavedDeck): void;
}) {
  const { community, deckSync, decks, setDecks } = props;
  const [importing, setImporting] = useState(false);
  /** Éditeur ouvert : deck modifié (absent : nouveau deck), et modifications à reprendre. */
  const [building, setBuilding] = useState<{ initial?: SavedDeck; draft?: BuilderDraft } | null>(null);
  const [draft, setDraft] = useState(storage.getBuilderDraft);

  const removeDeck = (deck: SavedDeck) => {
    if (!confirm(`Supprimer le deck « ${deck.name} » ?`)) return;
    const next = decks.filter((d) => d.id !== deck.id);
    storage.setDecks(next);
    setDecks(next);
  };

  /** Copie un deck partagé par le groupe dans mes decks. */
  const copyDeck = (shared: SharedDeck) => {
    const copy: SavedDeck = {
      id: crypto.randomUUID(),
      name: shared.name,
      text: shared.text,
      deck: shared.deck,
      importedAt: Date.now(),
    };
    const next = [...storage.getDecks(), copy];
    storage.setDecks(next);
    setDecks(next);
    session.toast(`« ${shared.name} » est copié dans tes decks.`, "info");
  };

  return (
    <>
          <DeckBrowser
            page={{
              choisi: props.choisi,
              onJouer: props.onJouer,
              creer: { testid: "creer-deck", onClick: () => setBuilding({}) },
              importer: { libelle: "Importer un deck", testid: "importer-deck", onClick: () => setImporting(true) },
              entete: deckSync.status !== "off" && (
                <span className="hint" title={deckSync.error}>
                  {deckSync.status === "syncing" ? "Synchronisation…" : deckSync.status === "ok" ? "Synchronisés entre tes PC" : "Synchro impossible (copie locale conservée)"}
                </span>
              ),
              alertes: draft && (
                <div className="issue issue-warning builder-draft" data-testid="brouillon-deck">
                  <span>Modifications non enregistrées : « {draft.name || "Deck sans nom"} ».</span>
                  <button
                    onClick={() => {
                      const initial = decks.find((d) => d.id === draft.deckId);
                      setBuilding({ draft, ...(initial ? { initial } : {}) });
                    }}
                  >
                    Reprendre
                  </button>
                  <button
                    className="link danger"
                    onClick={() => {
                      storage.setBuilderDraft(null);
                      setDraft(null);
                    }}
                  >
                    Oublier
                  </button>
                </div>
              ),
            }}
            decks={decks}
            onPrecon={(deck) => {
              setDecks(storage.getDecks());
              session.toast(`« ${deck.name} » est dans Mes decks.`, "info");
            }}
            community={{
              status: community.status,
              ...(community.error !== undefined ? { error: community.error } : {}),
              // Seuls les decks des autres : les miens sont dans « Mes decks ».
              decks: community.decks.filter((d) => !community.isMine(d)),
              onRefresh: community.refresh,
              actions: (d) => (
                <>
                  <button className="link" title="Copier dans mes decks" onClick={() => copyDeck(d)}>
                    Copier
                  </button>
                </>
              ),
            }}
            actions={(d) => (
              <>
                <button className="link" onClick={() => setBuilding({ initial: d })}>
                  Modifier
                </button>
                {community.status === "ok" &&
                  (community.isSharedByMe(d.id) ? (
                    <button
                      className="link"
                      title="Ne plus partager ce deck avec le groupe"
                      disabled={community.busy}
                      onClick={() => void community.unshare(d.id)}
                    >
                      Ne plus partager
                    </button>
                  ) : (
                    <button className="link" disabled={community.busy} onClick={() => void community.share(d)}>
                      Partager
                    </button>
                  ))}
                <button className="link danger" onClick={() => removeDeck(d)}>
                  Supprimer
                </button>
              </>
            )}
          />

      {importing && (
        <DeckImport
          onClose={() => setImporting(false)}
          onSaved={() => {
            setDecks(storage.getDecks());
            setImporting(false);
          }}
        />
      )}
      {building && (
        <DeckBuilder
          {...building}
          onClose={() => {
            setBuilding(null);
            setDraft(storage.getBuilderDraft());
          }}
          onSaved={(saved) => {
            setDecks(storage.getDecks());
            // Un deck déjà partagé est mis à jour pour le groupe.
            if (community.isSharedByMe(saved.id)) void community.share(saved);
          }}
        />
      )}
    </>
  );
}

import { useMemo, useState } from "react";
import { DeckBrowser } from "./DeckBrowser";
import { CampagneImport } from "./CampagneImport";
import { DeckBuilder } from "../screens/DeckBuilder";
import { cartesAbsentes, clesPossedees } from "@magic-trims/core";
import { useCampagneDecks } from "../campagne-decks";
import { session } from "../session";
import type { SavedDeck } from "../storage";

/**
 * Section « Decks » de la Campagne : decks construits uniquement avec la collection du compte. Une carte possédée (dans
 * n'importe quelle édition ou illustration) sert dans autant de decks que voulu ; les terrains de base sont gratuits.
 * Un deck peut garder des cartes pas encore possédées (liste importée) : il est grisé et non jouable jusque-là.
 */
export function CampagneDecks(props: { onSection: (section: "collection" | "boutique") => void }) {
  const prog = useCampagneDecks();
  const [building, setBuilding] = useState<{ initial?: SavedDeck } | null>(null);
  const [importing, setImporting] = useState(false);
  const owned = useMemo(() => clesPossedees(prog.collection ?? []), [prog.collection]);

  if (prog.error) {
    return (
      <>
        <p className="issue issue-warning" data-testid="decks-campagne-erreur">{prog.error}</p>
        <button onClick={prog.reload}>Réessayer</button>
      </>
    );
  }
  if (!prog.decks || !prog.collection) return <p className="hint">Chargement de tes decks de Campagne…</p>;

  return (
    <>
      {prog.avertissement && (
        <p className="issue issue-warning" data-testid="decks-campagne-avertissement">
          {prog.avertissement} <button className="link" onClick={prog.reload}>Réessayer</button>
        </p>
      )}
      <div className="row">
        <button className="primary" data-testid="creer-deck-campagne" onClick={() => setBuilding({})}>
          Créer un deck
        </button>
        <button data-testid="importer-liste-campagne" onClick={() => setImporting(true)}>
          Importer une liste
        </button>
        <span className="hint">
          {prog.collection.length === 0
            ? "Ta collection est vide : choisis ton préconstruit de départ dans « Départ »."
            : `${new Set(prog.collection.map((c) => c.nom.toLowerCase())).size} cartes différentes dans ta collection.`}
        </span>
      </div>
      <DeckBrowser
        decks={prog.decks}
        owned={owned}
        single={{ label: "Mes decks de Campagne", empty: "Aucun deck de Campagne. Crée-en un avec les cartes de ta collection." }}
        actions={(d) => {
          const absentes = cartesAbsentes(d.deck, owned);
          return (
            <>
              {absentes.length > 0 && (
                <span className="hint" data-testid="deck-manquantes" title={`Deck non jouable, cartes pas encore possédées : ${absentes.join(", ")}`}>
                  ⚠ {absentes.length}
                </span>
              )}
              <button className="link" onClick={() => setBuilding({ initial: d })}>
                Modifier
              </button>
              <button
                className="link danger"
                onClick={async () => {
                  if (!(confirm(`Supprimer le deck « ${d.name} » ?`))) return;
                  const error = await prog.remove(d);
                  if (error) session.toast(`Suppression impossible : ${error}`);
                }}
              >
                Supprimer
              </button>
            </>
          );
        }}
      />
      {importing && <CampagneImport collection={prog.collection} save={prog.save} onSection={props.onSection} onClose={() => setImporting(false)} />}
      {building && (
        <DeckBuilder
          {...building}
          campagne={{ owned, save: prog.save }}
          onClose={() => setBuilding(null)}
          onSaved={() => undefined}
        />
      )}
    </>
  );
}

import { useState } from "react";
import { OnlineTables } from "../components/OnlineTables";
import { useCommunity } from "../community";
import { CampagneDecks } from "../components/CampagneDecks";
import { storage } from "../storage";

/** Sections prévues de la Campagne ; chaque écran arrive dans un lot séparé. */
const SECTIONS = [
  { id: "depart", titre: "Départ", texte: "Choisis ton préconstruit de départ : ses cartes entrent dans ta collection." },
  { id: "collection", titre: "Collection", texte: "Toutes les cartes que tu as débloquées, utilisables dans tous tes decks." },
  { id: "boutique", titre: "Boutique", texte: "Boosters, cartes à l'unité et préconstruits, payés avec tes pièces." },
  { id: "decks", titre: "Decks", texte: "Les decks de campagne, construits uniquement avec ta collection." },
  { id: "parties", titre: "Parties", texte: "Le salon de la Campagne : parties entre joueurs ou contre des bots." },
  { id: "classement", titre: "Classement", texte: "Ton Elo et celui du groupe." },
] as const;

/** Espace Campagne : en ligne obligatoire, decks et collection séparés de la Partie libre. */
export function Campagne() {
  const [section, setSection] = useState<(typeof SECTIONS)[number]["id"]>("depart");
  const connecte = storage.getCentral() !== null;
  const community = useCommunity();
  const courante = SECTIONS.find((x) => x.id === section)!;
  return (
    <div className="home" data-testid="espace-campagne-contenu">
      <header className="home-header">
        <h1>Campagne</h1>
        <p>Une progression permanente, en ligne, avec ses propres decks et sa collection.</p>
      </header>
      {!connecte ? (
        <section className="panel">
          <h2>Connexion requise</h2>
          <p className="hint">
            La Campagne se joue en ligne : connecte-toi au serveur du groupe (compte Discord) depuis la Partie libre, panneau « Jouer ». La Partie libre
            reste disponible hors ligne.
          </p>
        </section>
      ) : (
        <>
          <div className="deck-tabs" role="tablist">
            {SECTIONS.map((x) => (
              <button key={x.id} role="tab" aria-selected={section === x.id} className={`deck-tab ${section === x.id ? "active" : ""}`} onClick={() => setSection(x.id)}>
                {x.titre}
              </button>
            ))}
          </div>
          <section className="panel">
            <h2>{courante.titre}</h2>
            <p className="hint">{courante.texte}</p>
            {section === "parties" ? (
              community.status === "ok" ? (
                <>
                  <OnlineTables community={community} campagne />
                  <p className="hint">
                    Tes decks doivent venir de ta collection : le serveur vérifie chaque deck. Les gains (pièces) sont versés à la fin de la partie,
                    contre des bots comme entre joueurs ; abandonner ne rapporte rien.
                  </p>
                </>
              ) : (
                <p className="hint">Connexion au groupe en cours…</p>
              )
            ) : section === "decks" ? (
              <CampagneDecks />
            ) : (
              <p className="hint">Cet écran arrive bientôt.</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

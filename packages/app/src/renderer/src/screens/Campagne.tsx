import { useCallback, useMemo, useState } from "react";
import type { ResultatAchat } from "@magic-trims/core";
import { OnlineTables } from "../components/OnlineTables";
import { useCommunity } from "../community";
import { storage } from "../storage";
import { CampagneDecks } from "../components/CampagneDecks";
import { Boutique } from "../campagne/Boutique";
import { Collection } from "../campagne/Collection";
import { Classement } from "../campagne/Classement";
import { Depart } from "../campagne/Depart";
import { Ouverture } from "../campagne/Ouverture";
import { compteDe, useAchats, useBoutique, useDonneesCampagne } from "../campagne/useCampagne";
import { memoriserSection, sectionMemorisee } from "../espaces";
import type { Demande } from "../campagne/operations";

/** Sections de la Campagne. */
const SECTIONS = [
  { id: "depart", titre: "Départ", texte: "Ton préconstruit de départ : ses cartes entrent dans ta collection." },
  { id: "collection", titre: "Collection", texte: "Toutes les cartes que tu as débloquées, par édition, utilisables dans tous tes decks." },
  { id: "boutique", titre: "Boutique", texte: "Boosters, cartes à l'unité et préconstruits, payés avec tes pièces." },
  { id: "decks", titre: "Decks", texte: "Les decks de campagne, construits uniquement avec ta collection." },
  { id: "parties", titre: "Parties", texte: "Le salon de la Campagne : parties entre joueurs ou contre des bots." },
  { id: "classement", titre: "Classement", texte: "Ton Elo et le classement du groupe." },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];

/** Espace Campagne : en ligne obligatoire, decks et collection séparés de la Partie libre. */
export function Campagne() {
  const conn = storage.getCentral();
  return (
    <div className="home" data-testid="espace-campagne-contenu">
      <header className="home-header">
        <h1>Campagne</h1>
        <p>Une progression permanente, en ligne, avec ses propres decks et sa collection.</p>
      </header>
      {!conn ? (
        <section className="panel">
          <h2>Connexion requise</h2>
          <p className="hint">
            La Campagne se joue en ligne : connecte-toi au serveur du groupe (compte Discord) depuis la Partie libre, panneau « Jouer ». La Partie libre
            reste disponible hors ligne.
          </p>
        </section>
      ) : (
        <CampagneConnectee conn={conn} />
      )}
    </div>
  );
}

function CampagneConnectee(props: { conn: NonNullable<ReturnType<typeof storage.getCentral>> }) {
  const { conn } = props;
  const donnees = useDonneesCampagne(conn);
  const community = useCommunity();
  const [section, choisirSection] = useState<SectionId>(() => sectionMemorisee(SECTIONS.map((x) => x.id), "depart"));
  const setSection = useCallback((s: SectionId) => {
    choisirSection(s);
    memoriserSection(s);
  }, []);
  const [ouverture, setOuverture] = useState<{ resultat: ResultatAchat; demande: Demande } | null>(null);
  const { appliquer } = donnees;
  const surResultat = useCallback(
    (r: ResultatAchat, d: Demande) => {
      appliquer(r);
      setOuverture({ resultat: r, demande: d });
    },
    [appliquer],
  );
  const achats = useAchats(conn, surResultat);
  const { etat, collection } = donnees;
  const courante = SECTIONS.find((x) => x.id === section)!;
  const commence = etat?.commence ?? false;
  const boutique = useBoutique(conn, commence);
  // Noms lisibles des sources d'un achat : préconstruits de départ et de la boutique, éditions de booster.
  const noms = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of etat?.departs ?? []) m.set(d.id, d.nom);
    for (const p of boutique.catalogue?.preconstruits ?? []) m.set(p.id, p.nom);
    for (const e of boutique.catalogue?.editions ?? []) m.set(e.code, e.nom);
    return m;
  }, [etat, boutique.catalogue]);

  return (
    <>
      {etat && (
        <div className="camp-solde" data-testid="solde">
          <span>Elo</span> <strong data-testid="solde-elo">{etat.elo.elo}{etat.elo.provisoire ? "?" : ""}</strong> · <span>Pièces</span> <strong>{etat.pieces} 🪙</strong>
        </div>
      )}
      <div className="deck-tabs" role="tablist">
        {SECTIONS.map((x) => (
          <button key={x.id} role="tab" aria-selected={section === x.id} className={`deck-tab ${section === x.id ? "active" : ""}`} onClick={() => setSection(x.id)} data-testid={`campagne-${x.id}`}>
            {x.titre}
          </button>
        ))}
      </div>
      <section className="panel">
        <h2>{courante.titre}</h2>
        <p className="hint">{courante.texte}</p>
        {donnees.chargement && <p className="hint">Chargement de ta progression…</p>}
        {donnees.erreur && (
          <div className="camp-alerte" role="alert" data-testid="campagne-erreur">
            <p>{donnees.erreur}</p>
            <button onClick={donnees.recharger}>Réessayer</button>
          </div>
        )}
        {etat && collection && section === "depart" && <Depart etat={etat} achats={achats} onSection={setSection} />}
        {etat && collection && section === "collection" && (commence ? <Collection compte={compteDe(conn)} etat={etat} collection={collection} achats={achats} /> : <Verrou onDepart={() => setSection("depart")} />)}
        {etat && collection && section === "boutique" && (commence ? <Boutique boutique={boutique} etat={etat} achats={achats} /> : <Verrou onDepart={() => setSection("depart")} />)}
        {section === "parties" &&
          (community.status === "ok" ? (
            <>
              <OnlineTables community={community} campagne />
              <p className="hint">
                Tes decks doivent venir de ta collection : le serveur vérifie chaque deck. Les gains (pièces) sont versés à la fin de la partie,
                contre des bots comme entre joueurs ; abandonner ne rapporte rien.
              </p>
            </>
          ) : (
            <p className="hint">Connexion au groupe en cours…</p>
          ))}
        {section === "decks" && <CampagneDecks onSection={setSection} />}
        {etat && section === "classement" && <Classement conn={conn} etat={etat} />}
      </section>
      {ouverture && <Ouverture resultat={ouverture.resultat} demande={ouverture.demande} noms={noms} onFermer={() => setOuverture(null)} />}
    </>
  );
}

function Verrou(props: { onDepart(): void }) {
  return (
    <p>
      Choisis d'abord ton préconstruit de départ.{" "}
      <button onClick={props.onDepart} data-testid="verrou-depart">
        Aller au Départ
      </button>
    </p>
  );
}

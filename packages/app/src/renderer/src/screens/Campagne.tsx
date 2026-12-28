import { useCallback, useMemo, useState, type ReactNode } from "react";
import { clesPossedees, type ResultatAchat } from "@magic-trims/core";
import { OnlineTables, type TablesEnLigne } from "../components/OnlineTables";
import type { Community } from "../community";
import { storage, type SavedDeck } from "../storage";
import { CampagneDecks } from "../components/CampagneDecks";
import { Boutique } from "../campagne/Boutique";
import { Collection } from "../campagne/Collection";
import { Classement } from "../campagne/Classement";
import { Depart } from "../campagne/Depart";
import { Historique } from "../historique/Historique";
import { Ouverture } from "../campagne/Ouverture";
import { useEchap } from "../components/useEchap";
import { compteDe, useAchats, useBoutique, useDonneesCampagne } from "../campagne/useCampagne";
import { useCampagneDecks } from "../campagne-decks";
import { deckDuJoueur } from "../deck-analyse";
import { Bandeau, type LienBandeau } from "../accueil/Bandeau";
import { Heros, illustrationsTuiles } from "../accueil/Heros";
import { Panneau } from "../accueil/Panneau";
import { LignePanneauDeck } from "../accueil/LignePanneauDeck";
import { tuileTable } from "../accueil/tuile-table";
import type { Espace, Page } from "../espaces";
import type { Demande } from "../campagne/operations";

/** Ce que la coquille de l'accueil donne à l'espace Campagne. */
export interface PropsCampagne {
  community: Community;
  tables: TablesEnLigne;
  page: Page;
  onPage(page: Page): void;
  onEspace(e: Espace): void;
  outils: ReactNode;
  onReglages(): void;
  pied: ReactNode;
}

const PAGES: { page: Page; titre: string; texte: string }[] = [
  { page: "accueil", titre: "Accueil", texte: "" },
  { page: "decks", titre: "Decks", texte: "Les decks de campagne, construits uniquement avec ta collection." },
  { page: "collection", titre: "Collection", texte: "Toutes les cartes que tu as débloquées, par édition, utilisables dans tous tes decks." },
  { page: "boutique", titre: "Boutique", texte: "Boosters, cartes à l'unité et préconstruits, payés avec tes pièces." },
  { page: "classement", titre: "Classement", texte: "Ton Elo et le classement du groupe." },
  { page: "historique", titre: "Historique", texte: "Les parties de Campagne du groupe." },
  { page: "depart", titre: "Départ", texte: "Ton préconstruit de départ : ses cartes entrent dans ta collection." },
];

const lien = (p: { page: Page; titre: string }): LienBandeau => ({ page: p.page, titre: p.titre, testid: `campagne-${p.page}` });

/** Espace Campagne : en ligne obligatoire, decks et collection séparés de la Partie libre. */
export function Campagne(props: PropsCampagne) {
  const conn = storage.getCentral();
  if (conn) return <CampagneConnectee {...props} conn={conn} />;
  return (
    <div className="hp-espace" data-testid="espace-campagne-contenu">
      <Bandeau espace="campagne" onEspace={props.onEspace} page={props.page} onPage={props.onPage} liens={PAGES.filter((p) => p.page !== "depart").map(lien)} outils={props.outils} />
      <div className="hp-contenu">
        <div className="home">
          <section className="panel">
            <h2>Connexion requise</h2>
            <p className="hint">
              La Campagne est une progression permanente, en ligne, avec ses propres decks et sa collection : connecte-toi au serveur du groupe
              (compte Discord). La Partie libre reste disponible hors ligne.
            </p>
            <button onClick={props.onReglages}>Compte et réglages</button>
          </section>
        </div>
      </div>
    </div>
  );
}

function CampagneConnectee(props: PropsCampagne & { conn: NonNullable<ReturnType<typeof storage.getCentral>> }) {
  const { conn, community, tables, page } = props;
  const donnees = useDonneesCampagne(conn);
  const [panneau, setPanneau] = useState(false);
  const [choisi, setChoisi] = useState(storage.getSelectedCampaignDeck);
  const setPage = useCallback(
    (p: Page) => {
      setPanneau(false);
      props.onPage(p);
    },
    [props.onPage],
  );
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


  // Les decks servent à l'accueil et au classement (illustration) ; la page « Decks » charge les siens.
  const prog = useCampagneDecks(commence && (page === "accueil" || page === "classement"));
  const decks = prog.decks ?? [];
  const possedees = useMemo(() => clesPossedees(prog.collection ?? []), [prog.collection]);
  const deck = deckDuJoueur(decks, choisi, possedees);
  const choisir = (d: SavedDeck) => {
    setChoisi(d.id);
    storage.setSelectedCampaignDeck(d.id);
  };
  const jouer = () => (etat && !commence ? setPage("depart") : setPanneau(true));
  const [imageTable, imageBoutique, imageCollection, imageClassement] = illustrationsTuiles(decks, deck, 4);
  const courante = PAGES.find((x) => x.page === page);
  const liens = PAGES.filter((p) => p.page !== "depart" || page === "depart" || (etat && !commence)).map(lien);
  const verrou = <Verrou onDepart={() => setPage("depart")} />;

  return (
    <div className="hp-espace" data-testid="espace-campagne-contenu">
      <Bandeau
        espace="campagne"
        onEspace={props.onEspace}
        page={page}
        onPage={setPage}
        liens={liens}
        solde={
          etat && (
            <div className="hp-solde" data-testid="solde">
              <span>
                Elo <strong data-testid="solde-elo">{etat.elo.elo}{etat.elo.provisoire ? "?" : ""}</strong>
              </span>
              <span>
                <strong data-testid="solde-pieces">{etat.pieces}</strong> <span aria-label="pièces" title="Pièces">🪙</span>
              </span>
            </div>
          )
        }
        outils={props.outils}
      />
      <div className="hp-contenu">
        {donnees.erreur && (
          <div className="camp-alerte hp-alerte" role="alert" data-testid="campagne-erreur">
            <p>{donnees.erreur}</p>
            <button onClick={donnees.recharger}>Réessayer</button>
          </div>
        )}
        {page === "accueil" ? (
          <Heros
            etiquette="Ton deck de Campagne"
            deck={deck}
            decks={decks}
            onChoisir={choisir}
            onTousLesDecks={() => setPage("decks")}
            vide={
              <>
                <h1>Campagne</h1>
                <p>
                  {donnees.erreur
                    ? "Ta progression n'a pas pu être chargée."
                    : donnees.chargement
                    ? "Chargement de ta progression…"
                    : etat && !commence
                      ? "Choisis d'abord ton préconstruit de départ : ses cartes entrent dans ta collection."
                      : (prog.error ?? "Chargement de tes decks…")}
                </p>
                {etat && !commence && (
                  <button className="hp-secondaire" onClick={() => setPage("depart")}>
                    Choisir mon deck de départ
                  </button>
                )}
              </>
            }
            onJouer={jouer}
            tuiles={[
              { ...tuileTable({ community, tables, campagne: true, creer: jouer, reglages: props.onReglages }), image: imageTable ?? null },
              { testid: "tuile-boutique", titre: "Boutique", texte: etat ? `${etat.pieces} pièces à dépenser` : "Boosters et cartes", action: "Entrer", onClick: () => setPage("boutique"), image: imageBoutique ?? null },
              { testid: "tuile-collection", titre: "Collection", texte: etat ? `${etat.cartesEnCollection} cartes` : "Tes cartes", action: "Ouvrir", onClick: () => setPage("collection"), image: imageCollection ?? null },
              { testid: "tuile-classement", titre: "Classement", texte: etat ? `Elo ${etat.elo.elo}` : "Le groupe", action: "Voir", onClick: () => setPage("classement"), image: imageClassement ?? null },
            ]}
            pied={props.pied}
          />
        ) : page === "decks" ? (
          <CampagneDecks
            onSection={setPage}
            choisi={choisi}
            onJouer={(d) => {
              choisir(d);
              setPage("accueil");
              jouer();
            }}
          />
        ) : page === "boutique" && etat && collection && commence ? (
          <Boutique boutique={boutique} etat={etat} achats={achats} onCollection={() => setPage("collection")} />
        ) : page === "collection" && etat && collection && commence ? (
          <Collection compte={compteDe(conn)} etat={etat} collection={collection} achats={achats} />
        ) : page === "historique" ? (
          <Historique espace="campagne" />
        ) : page === "classement" && etat ? (
          <Classement conn={conn} etat={etat} deck={deck} onJouer={jouer} />
        ) : (
          <div className="home">
            <section className="panel">
              <h2>{courante?.titre}</h2>
              <p className="hint">{courante?.texte}</p>
              {donnees.chargement && <p className="hint">Chargement de ta progression…</p>}
              {etat && collection && page === "depart" && (
                <Depart etat={etat} achats={achats} onSection={(s) => (s === "parties" ? setPanneau(true) : setPage(s))} />
              )}
              {etat && collection && (page === "collection" || page === "boutique") && verrou}
            </section>
          </div>
        )}
      </div>
      {panneau && (
        <PanneauCampagne community={community} tables={tables} deck={deck} onFermer={() => setPanneau(false)} onDecks={() => setPage("decks")} />
      )}
      {ouverture && <Ouverture resultat={ouverture.resultat} demande={ouverture.demande} noms={noms} onFermer={() => setOuverture(null)} />}
    </div>
  );
}

/** « Jouer » en Campagne : les parties de Campagne du groupe (les bots s'ajoutent au salon). */
function PanneauCampagne(props: { community: Community; tables: TablesEnLigne; deck: SavedDeck | undefined; onFermer(): void; onDecks(): void }) {
  useEchap(props.onFermer);
  return (
    <Panneau titre="Partie de Campagne" testid="panneau-jouer" onFermer={props.onFermer}>
      <p className="hint">
        Les gains (pièces) sont versés à la fin de la partie, contre des bots (à ajouter au salon) comme entre joueurs ; abandonner ne rapporte
        rien. Tes decks doivent venir de ta collection.
      </p>
      {props.community.status === "ok" ? (
        <OnlineTables community={props.community} tables={props.tables} campagne />
      ) : (
        <p className="hint">Connexion au groupe en cours…</p>
      )}
      {props.deck && <LignePanneauDeck deck={props.deck} onChanger={props.onDecks} />}
    </Panneau>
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

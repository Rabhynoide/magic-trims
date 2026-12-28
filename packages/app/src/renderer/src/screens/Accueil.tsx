import { useEffect, useState } from "react";
import { diffDecks, formatAppVersion, isDiffEmpty } from "@magic-trims/core";
import { session, useSession } from "../session";
import { DECKS_CHANGED, DECKS_SYNCED, storage, type SavedDeck } from "../storage";
import { useDeckSync } from "../deckSync";
import { useCommunity } from "../community";
import { deckDuJoueur } from "../deck-analyse";
import { OnlineTables, useTablesEnLigne, type TablesEnLigne } from "../components/OnlineTables";
import { OnlineMembers } from "../components/OnlineMembers";
import { Historique } from "../historique/Historique";
import { useEchap } from "../components/useEchap";
import { Bandeau, type LienBandeau } from "../accueil/Bandeau";
import { Heros, illustrationsTuiles } from "../accueil/Heros";
import { Panneau } from "../accueil/Panneau";
import { ChampNom, PanneauReglages } from "../accueil/PanneauReglages";
import { LignePanneauDeck } from "../accueil/LignePanneauDeck";
import { tuileTable } from "../accueil/tuile-table";
import { useDernierePartie } from "../accueil/dernierePartie";
import { espaceMemorise, memoriserEspace, memoriserPage, pageDansEspace, pageMemorisee, type Espace, type Page } from "../espaces";
import statsCartes from "../data/stats-cartes.json";
import { Campagne } from "./Campagne";
import { MesDecks } from "./MesDecks";

const LIENS: LienBandeau[] = [
  { page: "accueil", titre: "Accueil", testid: "onglet-accueil" },
  { page: "decks", titre: "Decks", testid: "onglet-decks" },
  { page: "historique", titre: "Historique", testid: "onglet-historique" },
];

/**
 * Menus hors partie : bandeau du haut (mode, pages, amis, réglages) et pages de la Partie libre ou de la
 * Campagne. Ce qui doit tourner sur toutes les pages (connexion, tables, synchro des decks) vit ici.
 */
export function Accueil() {
  const s = useSession();
  const [espace, setEspace] = useState<Espace>(espaceMemorise);
  const [page, setPageEtat] = useState<Page>(() => pageDansEspace(pageMemorisee(), espaceMemorise()));
  const [reglages, setReglages] = useState(false);
  const [panneau, setPanneau] = useState(false);
  const [name, setName] = useState(storage.getName());
  const [decks, setDecks] = useState<SavedDeck[]>(storage.getDecks());
  const [choisi, setChoisi] = useState(storage.getSelectedDeck);
  const [hasSave, setHasSave] = useState(false);
  const [version, setVersion] = useState<string | null>(null);
  const inApp = Boolean(window.magic);
  const community = useCommunity();
  const deckSync = useDeckSync(community.settings);
  const tables = useTablesEnLigne(community);
  const derniere = useDernierePartie(community.status === "ok");

  const setPage = (p: Page) => {
    setPanneau(false);
    setPageEtat(p);
    memoriserPage(p);
  };
  const choisirEspace = (e: Espace) => {
    setEspace(e);
    memoriserEspace(e);
    setPage(pageDansEspace(page, e));
  };
  const ouvrirReglages = () => {
    setPanneau(false);
    setReglages(true);
  };

  // Decks reçus des autres PC par la synchronisation, ou ajoutés ailleurs.
  useEffect(() => {
    const refresh = () => setDecks(storage.getDecks());
    window.addEventListener(DECKS_SYNCED, refresh);
    window.addEventListener(DECKS_CHANGED, refresh);
    return () => {
      window.removeEventListener(DECKS_SYNCED, refresh);
      window.removeEventListener(DECKS_CHANGED, refresh);
    };
  }, []);

  // Au lancement : relit les decks liés à un site et signale ceux qui ont changé (rien n'est modifié sans ton accord).
  useEffect(() => {
    const api = window.magic;
    if (!api) return;
    let annule = false;
    void (async () => {
      for (const d of storage.getDecks().filter((x) => x.sourceUrl && !x.edited)) {
        try {
          const r = await api.importDeck(d.sourceUrl!);
          if (!annule && !isDiffEmpty(diffDecks(d.deck, r.deck))) {
            session.toast(`« ${d.name} » a changé sur le site : ouvre « Modifier », puis « Coller ou modifier la liste » et « Synchroniser ».`, "info");
          }
        } catch {
          // Site injoignable ou deck devenu privé : on ne dérange pas au lancement.
        }
      }
    })();
    return () => {
      annule = true;
    };
  }, []);

  useEffect(() => {
    void window.magic?.hasSavedGame().then(setHasSave);
    void window.magic?.appInfo().then((info) => setVersion(formatAppVersion(info)));
  }, []);

  // Connecté au serveur central : le nom de joueur est celui du compte Discord, non modifiable.
  // Si le serveur ne répond pas, le champ redevient libre pour pouvoir jouer quand même.
  const nomDiscord = community.settings && community.status !== "error" ? community.settings.member.name.slice(0, 24) : null;
  // Sans nom déjà saisi, le champ libre reprend celui du compte : une panne n'empêche pas de lancer une partie.
  useEffect(() => {
    if (nomDiscord) setName((n) => n || nomDiscord);
  }, [nomDiscord]);
  const cleanName = (nomDiscord ?? name).trim();
  const updateName = (value: string) => {
    setName(value);
    storage.setName(value.trim());
  };

  const mesTables = tables.data?.tables.filter((t) => t.seated).map((t) => t.id);
  const deck = deckDuJoueur(decks, choisi);
  const choisir = (d: SavedDeck) => {
    setChoisi(d.id);
    storage.setSelectedDeck(d.id);
  };
  const reprendre = () => (cleanName ? session.host(cleanName, true) : ouvrirReglages());

  const outils = (
    <>
      <OnlineMembers community={community} {...(mesTables ? { mesTables } : {})} />
      <button className="hp-icone" data-testid="reglages" aria-label="Compte et réglages" title="Compte et réglages" onClick={() => (reglages ? setReglages(false) : ouvrirReglages())}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M4 7h9M19 7h1M4 17h1M11 17h9" />
          <circle cx="16" cy="7" r="3" />
          <circle cx="8" cy="17" r="3" />
        </svg>
      </button>
    </>
  );
  const pied = (
    <>
      <span>
        {version && `Version ${version} · `}
        <span data-testid="cartes-gerees" title="Cartes gérées par le moteur / cartes légales en Commander">
          {statsCartes.gerees.toLocaleString("fr-FR")} / {statsCartes.legales.toLocaleString("fr-FR")} cartes gérées
        </span>
      </span>
    </>
  );
  const [imageBots, imageTable, imageHistorique] = illustrationsTuiles(decks, deck, 3);

  return (
    <div className="hors-partie">
      {espace === "campagne" ? (
        <Campagne community={community} tables={tables} page={page} onPage={setPage} onEspace={choisirEspace} outils={outils} onReglages={ouvrirReglages} pied={pied} />
      ) : (
        <div className="hp-espace">
          <Bandeau espace="libre" onEspace={choisirEspace} page={page} onPage={setPage} liens={LIENS} outils={outils} />
          <div className="hp-contenu">
            {page === "accueil" && (
              <Heros
                etiquette="Ton deck"
                deck={deck}
                decks={decks}
                onChoisir={choisir}
                onTousLesDecks={() => setPage("decks")}
                vide={
                  <>
                    <h1>Magic Trims</h1>
                    <p>Importe ou crée ton premier deck, ou prends un préconstruit.</p>
                    <button className="hp-secondaire" data-testid="tous-mes-decks" onClick={() => setPage("decks")}>
                      Voir les decks
                    </button>
                  </>
                }
                onJouer={() => {
                  setReglages(false);
                  setPanneau(true);
                }}
                tuiles={[
                  hasSave
                    ? { testid: "reprendre-partie", titre: "Partie en cours", texte: "Ta partie sauvegardée contre des bots", action: "Reprendre", onClick: reprendre, inactif: s.connecting, image: imageBots ?? null }
                    : { testid: "tuile-bots", titre: "Contre des bots", texte: "Sur ton PC, même sans réseau", action: "Jouer", onClick: () => setPanneau(true), image: imageBots ?? null },
                  { ...tuileTable({ community, tables, campagne: false, creer: () => setPanneau(true), reglages: ouvrirReglages }), image: imageTable ?? null },
                  { testid: "tuile-historique", titre: derniere ? "Dernière partie" : "Historique", texte: derniere ?? "Tes parties à revoir", action: "Voir", onClick: () => setPage("historique"), image: imageHistorique ?? null },
                ]}
                pied={pied}
              />
            )}
            {page === "decks" && (
              <MesDecks
                community={community}
                deckSync={deckSync}
                decks={decks}
                setDecks={setDecks}
                choisi={choisi}
                onJouer={(d) => {
                  choisir(d);
                  setPage("accueil");
                  setReglages(false);
                  setPanneau(true);
                }}
              />
            )}
            {page === "historique" && <Historique espace="libre" />}
          </div>
          {panneau && (
            <PanneauLibre
              community={community}
              tables={tables}
              deck={deck}
              nom={name}
              nomDiscord={nomDiscord}
              onNom={updateName}
              hasSave={hasSave}
              connexion={s.connecting}
              inApp={inApp}
              onReglages={ouvrirReglages}
              onDecks={() => setPage("decks")}
              onFermer={() => setPanneau(false)}
            />
          )}
        </div>
      )}
      {reglages && (
        <PanneauReglages community={community} nom={name} nomDiscord={nomDiscord} onNom={updateName} decks={decks} version={version} onFermer={() => setReglages(false)} />
      )}
    </div>
  );
}

/** « Jouer » en Partie libre : table en ligne du groupe, ou contre des bots sur ce PC. */
function PanneauLibre(props: {
  community: ReturnType<typeof useCommunity>;
  tables: TablesEnLigne;
  deck: SavedDeck | undefined;
  nom: string;
  nomDiscord: string | null;
  onNom(valeur: string): void;
  hasSave: boolean;
  connexion: boolean;
  inApp: boolean;
  onReglages(): void;
  onDecks(): void;
  onFermer(): void;
}) {
  const { community, inApp } = props;
  const [mode, setMode] = useState<"table" | "bots">(community.status === "ok" && !props.tables.unavailable ? "table" : "bots");
  const cleanName = (props.nomDiscord ?? props.nom).trim();
  // Le champ reste affiché pendant la saisie du premier pseudo.
  const [sansNom] = useState(!cleanName);
  useEchap(props.onFermer);
  const modes = [
    { id: "table" as const, titre: "Table en ligne", texte: "Ouvre une table pour tes amis, de 2 à 5 joueurs" },
    { id: "bots" as const, titre: "Contre des bots", texte: "Sur ton PC, même sans connexion" },
  ];
  return (
    <Panneau titre="Lancer une partie" testid="panneau-jouer" onFermer={props.onFermer}>
      <div className="hp-types" role="group" aria-label="Type de partie">
        {modes.map((m) => (
          <button key={m.id} data-testid={`mode-${m.id}`} aria-pressed={mode === m.id} onClick={() => setMode(m.id)}>
            <strong>{m.titre}</strong>
            <span>{m.texte}</span>
          </button>
        ))}
      </div>
      {mode === "table" &&
        (community.status === "ok" ? (
          <OnlineTables community={community} tables={props.tables} />
        ) : (
          <>
            <p className="hint">
              {community.settings ? (community.status === "error" ? "Le serveur du groupe est injoignable." : "Connexion au groupe en cours…") : "Connecte-toi avec Discord pour jouer en ligne avec tes amis."}
            </p>
            <button onClick={props.onReglages}>Compte et réglages</button>
          </>
        ))}
      {mode === "bots" && (
        <>
          {sansNom && <ChampNom nom={props.nom} nomDiscord={props.nomDiscord} onNom={props.onNom} />}
          <button className="hp-lancer" data-testid="nouvelle-partie" disabled={!cleanName || props.connexion || !inApp} onClick={() => session.host(cleanName, false)}>
            Nouvelle partie
          </button>
          {props.hasSave && (
            <button data-testid="reprendre-sauvegarde" disabled={!cleanName || props.connexion} onClick={() => session.host(cleanName, true)}>
              Reprendre la partie sauvegardée
            </button>
          )}
          {!cleanName && (
            <p className="hint" data-testid="nom-manquant">
              Écris d'abord ton nom ci-dessus.
            </p>
          )}
          {!inApp && <p className="hint">Le jeu solo n'est disponible que dans l'appli Windows.</p>}
          {inApp && (
            <p className="hint">
              Les parties contre des bots sont enregistrées en local (hors historique du groupe) pour analyse.{" "}
              <button className="link" onClick={() => void window.magic?.openBotLogsFolder()}>
                Ouvrir le dossier des journaux
              </button>
            </p>
          )}
        </>
      )}
      <LignePanneauDeck deck={props.deck} onChanger={props.onDecks} />
    </Panneau>
  );
}

import { useEffect, useState } from "react";
import { diffDecks, formatAppVersion, isDiffEmpty, type SharedDeck } from "@magic-trims/core";
import { session, useSession } from "../session";
import { DECKS_SYNCED, storage, type BuilderDraft, type SavedDeck } from "../storage";
import { useDeckSync } from "../deckSync";
import { CardLanguageSelect, DeckTranslationsButton } from "../components/CardLanguage";
import { DeckBuilder } from "./DeckBuilder";
import { DeckImport } from "./DeckImport";
import { DeckBrowser } from "../components/DeckBrowser";
import { OnlineMembers } from "../components/OnlineMembers";
import { OnlineTables } from "../components/OnlineTables";
import { CentralPanel } from "../components/CentralPanel";
import { useCommunity } from "../community";
import { HistoryPanel } from "../components/HistoryPanel";
import { UpdateCheckButton } from "../components/UpdateCheckButton";
import { BugReportButton } from "../components/BugReport";
import statsCartes from "../data/stats-cartes.json";

export function Home() {
  const s = useSession();
  const [name, setName] = useState(storage.getName());
  const [decks, setDecks] = useState<SavedDeck[]>(storage.getDecks());
  const [mesTables, setMesTables] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  /** Éditeur ouvert : deck modifié (absent : nouveau deck), et modifications à reprendre. */
  const [building, setBuilding] = useState<{ initial?: SavedDeck; draft?: BuilderDraft } | null>(null);
  const [draft, setDraft] = useState(storage.getBuilderDraft);
  const [hasSave, setHasSave] = useState(false);
  const [version, setVersion] = useState<string | null>(null);
  const [tab, setTab] = useState<"play" | "history">("play");
  const inApp = Boolean(window.magic);
  const community = useCommunity();
  const deckSync = useDeckSync(community.settings);

  // Decks reçus des autres PC par la synchronisation.
  useEffect(() => {
    const refresh = () => setDecks(storage.getDecks());
    window.addEventListener(DECKS_SYNCED, refresh);
    return () => window.removeEventListener(DECKS_SYNCED, refresh);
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
  const discordName = community.settings && community.status !== "error" ? community.settings.member.name.slice(0, 24) : null;
  const cleanName = (discordName ?? name).trim();
  const updateName = (value: string) => {
    setName(value);
    storage.setName(value.trim());
  };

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
    <div className="home">
      <header className="home-header">
        <h1>Magic Trims</h1>
        <p>
          {version && (
            <span className="app-version">
              Version {version}
              {" · "}
              <span data-testid="cartes-gerees" title="Cartes gérées par le moteur / cartes légales en Commander">
                {statsCartes.gerees.toLocaleString("fr-FR")} / {statsCartes.legales.toLocaleString("fr-FR")} cartes gérées
              </span>
            </span>
          )}
          {inApp && <UpdateCheckButton />}
          {inApp && <BugReportButton />}
        </p>
      </header>

      <div className="deck-tabs home-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "play"} className={`deck-tab ${tab === "play" ? "active" : ""}`} onClick={() => setTab("play")}>
          Jouer
        </button>
        <button
          role="tab"
          aria-selected={tab === "history"}
          data-testid="onglet-historique"
          className={`deck-tab ${tab === "history" ? "active" : ""}`}
          onClick={() => setTab("history")}
        >
          Historique
        </button>
      </div>

      {tab === "history" && <HistoryPanel />}
      <div className="home-grid" style={tab === "play" ? undefined : { display: "none" }}>
        <section className="panel">
          <h2>Jouer</h2>
          <label className="field">
            Ton nom
            <input
              data-testid="nom-joueur"
              value={discordName ?? name}
              onChange={(e) => updateName(e.target.value)}
              maxLength={24}
              placeholder="Pseudo"
              readOnly={discordName !== null}
              {...(discordName !== null ? { title: "Nom de ton compte Discord" } : {})}
            />
          </label>
          {discordName !== null && <p className="hint">Nom de ton compte Discord, repris automatiquement.</p>}
          <CentralPanel community={community} />
          <div className="row">
            <CardLanguageSelect label="Langue des cartes" />
            {inApp && <DeckTranslationsButton decks={decks.map((d) => d.deck)} />}
          </div>

          {community.status === "ok" && <OnlineTables community={community} onMesTables={setMesTables} />}
          {community.status === "ok" && <OnlineMembers community={community} mesTables={mesTables} />}

          <div className="play-block">
            <h3>Solo hors ligne</h3>
            <p className="hint">Une partie sur ton PC contre des bots, sans réseau.</p>
            <div className="row">
              <button
                data-testid="nouvelle-partie"
                className="primary"
                disabled={!cleanName || s.connecting || !inApp}
                onClick={() => session.host(cleanName, false)}
              >
                Nouvelle partie
              </button>
              {hasSave && (
                <button data-testid="reprendre-partie" disabled={!cleanName || s.connecting} onClick={() => session.host(cleanName, true)}>
                  Reprendre la partie sauvegardée
                </button>
              )}
            </div>
            {!inApp && <p className="hint">Le jeu solo n'est disponible que dans l'appli Windows.</p>}
            {inApp && (
              <p className="hint">
                Les parties contre des bots sont enregistrées en local (hors historique du groupe) pour analyse.{" "}
                <button className="link" onClick={() => void window.magic?.openBotLogsFolder()}>
                  Ouvrir le dossier des journaux
                </button>
              </p>
            )}
          </div>

        </section>

        <section className="panel">
          <div className="panel-title">
            <h2>Mes decks</h2>
            {deckSync.status !== "off" && (
              <span className="hint" title={deckSync.error}>
                {deckSync.status === "syncing" ? "Synchronisation…" : deckSync.status === "ok" ? "Synchronisés entre tes PC" : "Synchro impossible (copie locale conservée)"}
              </span>
            )}
            <button className="primary" data-testid="creer-deck" onClick={() => setBuilding({})}>
              Créer un deck
            </button>
            <button onClick={() => setImporting(true)}>Importer un deck</button>
          </div>
          {draft && (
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
          )}
          <DeckBrowser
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
        </section>
      </div>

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
    </div>
  );
}

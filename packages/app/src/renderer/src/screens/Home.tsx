import { useEffect, useState } from "react";
import { formatAppVersion, type SharedDeck } from "@magic-trims/core";
import { session, useSession } from "../session";
import { DECKS_SYNCED, storage, type SavedDeck } from "../storage";
import { useDeckSync } from "../deckSync";
import { CardLanguageSelect, DeckTranslationsButton } from "../components/CardLanguage";
import { DeckImport } from "./DeckImport";
import { DeckBrowser } from "../components/DeckBrowser";
import { OnlineTables } from "../components/OnlineTables";
import { OpenRooms } from "../components/OpenRooms";
import { CentralPanel } from "../components/CentralPanel";
import { useCommunity } from "../community";
import { HistoryPanel } from "../components/HistoryPanel";
import { UpdateCheckButton } from "../components/UpdateCheckButton";

export function Home() {
  const s = useSession();
  const [name, setName] = useState(storage.getName());
  const [code, setCode] = useState(storage.getLastCode());
  const [decks, setDecks] = useState<SavedDeck[]>(storage.getDecks());
  const [importing, setImporting] = useState<SavedDeck | "new" | null>(null);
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
          Commander entre amis, jusqu'à 5 joueurs.
          {version && <span className="app-version"> · Version {version}</span>}
          {inApp && <UpdateCheckButton />}
        </p>
      </header>

      <div className="deck-tabs home-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "play"} className={`deck-tab ${tab === "play" ? "active" : ""}`} onClick={() => setTab("play")}>
          Jouer
        </button>
        <button
          role="tab"
          aria-selected={tab === "history"}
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
              {...(discordName !== null ? { title: "Nom de ton compte Discord (connecté au groupe)" } : {})}
            />
          </label>
          {discordName !== null && <p className="hint">Nom de ton compte Discord, repris automatiquement.</p>}
          <div className="row">
            <CardLanguageSelect label="Langue des cartes" />
            {inApp && <DeckTranslationsButton decks={decks.map((d) => d.deck)} />}
          </div>

          <div className="play-block">
            <h3>Héberger</h3>
            <p className="hint">Ton PC accueille la partie ; tes amis te rejoignent avec un code.</p>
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
            {!inApp && <p className="hint">L'hébergement n'est disponible que dans l'appli Windows.</p>}
            {inApp && (
              <p className="hint">
                Les parties contre des bots sont enregistrées en local (hors historique du groupe) pour analyse.{" "}
                <button className="link" onClick={() => void window.magic?.openBotLogsFolder()}>
                  Ouvrir le dossier des journaux
                </button>
              </p>
            )}
          </div>

          <div className="play-block">
            <h3>Rejoindre</h3>
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                void session.joinWithCode(cleanName, code);
              }}
            >
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Code (ex. 2J8CS-E5EBJ) ou adresse"
                aria-label="Code de connexion"
              />
              <button type="submit" disabled={!cleanName || !code.trim() || s.connecting}>
                {s.connecting ? "Connexion…" : "Rejoindre"}
              </button>
            </form>
          </div>

          {community.status === "ok" && <OnlineTables community={community} />}
          {community.status === "ok" && <OpenRooms community={community} playerName={cleanName} />}

          <CentralPanel community={community} />
        </section>

        <section className="panel">
          <div className="panel-title">
            <h2>Mes decks</h2>
            {deckSync.status !== "off" && (
              <span className="hint" title={deckSync.error}>
                {deckSync.status === "syncing" ? "Synchronisation…" : deckSync.status === "ok" ? "Synchronisés entre tes PC" : "Synchro impossible (copie locale conservée)"}
              </span>
            )}
            <button onClick={() => setImporting("new")}>Importer un deck</button>
          </div>
          <DeckBrowser
            decks={decks}
            onPrecon={(deck) => {
              setDecks(storage.getDecks());
              session.toast(`« ${deck.name} » est dans Mes decks.`, "info");
            }}
            community={{
              status: community.status,
              ...(community.error !== undefined ? { error: community.error } : {}),
              decks: community.decks,
              onRefresh: community.refresh,
              actions: (d) => (
                <>
                  <button className="link" title="Copier dans mes decks" onClick={() => copyDeck(d)}>
                    Copier
                  </button>
                  {community.isMine(d) && (
                    <button
                      className="link danger"
                      title="Ne plus partager ce deck avec le groupe"
                      disabled={community.busy}
                      onClick={() => void community.unshare(d.id)}
                    >
                      Retirer
                    </button>
                  )}
                </>
              ),
            }}
            actions={(d) => (
              <>
                <button className="link" onClick={() => setImporting(d)}>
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
          {...(importing !== "new" ? { initial: importing } : {})}
          onClose={() => setImporting(null)}
          onSaved={(saved) => {
            setDecks(storage.getDecks());
            setImporting(null);
            // Un deck déjà partagé est mis à jour pour le groupe.
            if (community.isSharedByMe(saved.id)) void community.share(saved);
          }}
        />
      )}
    </div>
  );
}

import { useEffect, useMemo, useState } from "react";
import {
  deckFullySupported,
  BOT_LEVELS,
  type BotLevel,
  formatAppVersion,
  GAME_MODES,
  sameAppVersion,
  type CardData,
  type GameModeType,
  type LobbyConfig,
  type LobbyPlayer,
  type PlayerId,
  type ResolvedDeck,
} from "@magic-trims/core";
import { Chat } from "../components/Chat";
import { supportOf } from "../cards";
import { localizer } from "../localization";
import { session, useSession } from "../session";
import { storage, type SavedDeck } from "../storage";
import { DeckImport } from "./DeckImport";
import { DeckBrowser } from "../components/DeckBrowser";
import { Modal } from "../components/Modal";

const MODE_ORDER: GameModeType[] = ["freeForAll", "duel", "teams", "twoHeadedGiant", "star", "archenemy"];

const ROOM_BEAT_MS = 20_000;

/**
 * L'hôte connecté au groupe peut ouvrir sa salle aux autres membres : elle est
 * déclarée au serveur central (liste « Parties ouvertes » et message Discord),
 * renouvelée toutes les 20 s, et retirée quand la partie commence ou qu'il quitte.
 * Désactivé par défaut : une partie solo contre des bots n'est jamais annoncée.
 */
function useOpenRoom(on: boolean, room: { code: string; kind: string; mode: string; players: number; maxPlayers: number } | null) {
  const settings = storage.getCentral();
  const api = window.magic?.central;
  const key = JSON.stringify(room);
  useEffect(() => {
    if (!on || !settings || !api || !room) return;
    const declare = () => void api.openRoom(settings, room);
    declare();
    const timer = window.setInterval(declare, ROOM_BEAT_MS);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, key]);
  // Retrait quand on referme ou décoche : séparé pour ne pas retirer à chaque changement du nombre de joueurs.
  useEffect(() => {
    if (!on || !settings || !api) return;
    return () => void api.closeRoom(settings);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on]);
}

export function Lobby() {
  const s = useSession();
  const lobby = s.lobby!;
  const me = lobby.players.find((p) => p.id === s.playerId);
  const [decks, setDecks] = useState<SavedDeck[]>(storage.getDecks());
  const [selected, setSelected] = useState<string | null>(storage.getSelectedDeck());
  const [importing, setImporting] = useState(false);
  const [picking, setPicking] = useState(false);
  const [botLevel, setBotLevel] = useState<BotLevel>("moyen");
  const selectedDeck = decks.find((d) => d.id === selected);
  const [loadingExtras, setLoadingExtras] = useState(false);
  const config = lobby.config;
  const mode = GAME_MODES[config.mode];

  const configure = (patch: Partial<LobbyConfig>, planarDeck?: CardData[]) => {
    const next: LobbyConfig = { ...config, ...patch };
    session.client?.configure(next, planarDeck);
  };

  const chooseDeck = (id: string) => {
    const deck = storage.getDecks().find((d) => d.id === id);
    if (!deck) return;
    if (!deckFullySupported(deck.deck)) {
      session.toast("Ce deck n'est pas géré à 100 % par le moteur : il ne peut pas être joué.");
      return;
    }
    setSelected(id);
    storage.setSelectedDeck(id);
    session.client?.setDeck(deck.deck);
    localizer.shareDeck(deck.deck);
  };

  // Renvoie automatiquement le dernier deck choisi en arrivant dans le salon.
  useEffect(() => {
    const saved = decks.find((d) => d.id === selected);
    if (selected && me && !me.deck && saved && deckFullySupported(saved.deck)) chooseDeck(selected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id]);

  const teamsFor = (count: number): PlayerId[][] => {
    if (config.teams && config.teams.flat().length === lobby.players.length) return config.teams;
    const ids = lobby.players.map((p) => p.id);
    const teams: PlayerId[][] = [];
    for (let i = 0; i < ids.length; i += 2) teams.push(ids.slice(i, i + 2));
    if (teams.length > 1 && teams.at(-1)!.length === 1) teams.at(-2)!.push(...teams.pop()!);
    return teams.slice(0, count);
  };
  const teamMode = config.mode === "teams" || config.mode === "twoHeadedGiant";
  const teams = teamMode ? teamsFor(3) : [];
  const setTeam = (playerId: PlayerId, index: number) => {
    const next = teams.map((t) => t.filter((id) => id !== playerId));
    while (next.length <= index) next.push([]);
    next[index]!.push(playerId);
    configure({ teams: next.filter((t) => t.length > 0) });
  };

  const loadPlanes = async () => {
    if (!window.magic) return;
    setLoadingExtras(true);
    try {
      const planes = await window.magic.searchCards("(t:plane or t:phenomenon) -is:digital");
      if (planes.length === 0) return session.toast("Aucun plan trouvé sur Scryfall.");
      configure({ settings: { ...config.settings, planechase: true } }, planes);
    } catch (err) {
      session.toast(`Plans introuvables : ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingExtras(false);
    }
  };

  const loadSchemes = async () => {
    const deck = decks.find((d) => d.id === selected);
    if (!window.magic || !deck) return session.toast("Choisis d'abord ton deck.");
    setLoadingExtras(true);
    try {
      const schemes = await window.magic.searchCards("t:scheme -is:digital");
      session.client?.setDeck(deck.deck, schemes);
    } catch (err) {
      session.toast(`Machinations introuvables : ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingExtras(false);
    }
  };

  const playerCountOk = lobby.players.length >= mode.minPlayers && lobby.players.length <= mode.maxPlayers;
  const allDecks = lobby.players.every((p) => p.deck);
  const illegal = lobby.players.filter((p) => p.deck && !p.deck.legal);
  const blockedByLegality = config.allowIllegalDecks === false && illegal.length > 0;
  const notReady = lobby.players.filter((p) => !p.isHost && !p.isBot && !p.ready);
  const canStart = s.isHost && playerCountOk && allDecks && notReady.length === 0 && !blockedByLegality;
  const startingLife = config.settings?.startingLife ?? mode.defaults.startingLife ?? 40;
  const amArchenemy = config.mode === "archenemy" && (config.archenemyId ?? lobby.players[0]?.id) === s.playerId;

  // Versions de l'appli : tout le monde devrait avoir celle de l'hôte.
  const hostApp = lobby.players.find((p) => p.isHost)?.app;
  const versionDiffers = (p: LobbyPlayer) =>
    !p.isBot && !p.isHost && hostApp !== undefined && (p.app === undefined || !sameAppVersion(p.app, hostApp));
  const outdated = lobby.players.filter(versionDiffers);

  const [openRoom, setOpenRoom] = useState(storage.getOpenRoom());
  const canOpenRoom = s.isHost && Boolean(storage.getCentral()) && Boolean(window.magic?.central) && s.host !== null;
  const bestAddress = s.host?.addresses[0];
  useOpenRoom(
    openRoom && canOpenRoom && Boolean(bestAddress) && !lobby.started,
    bestAddress
      ? {
          code: bestAddress.code,
          kind: bestAddress.kind,
          mode: config.mode,
          players: lobby.players.filter((p) => !p.isBot).length,
          maxPlayers: Math.min(5, Math.max(2, lobby.maxPlayers)),
        }
      : null,
  );

  const playerCountText = useMemo(
    () => (mode.minPlayers === mode.maxPlayers ? `${mode.minPlayers}` : `${mode.minPlayers} à ${mode.maxPlayers}`),
    [mode],
  );

  return (
    <div className="lobby">
      <header className="lobby-header">
        <h1>Salon</h1>
        <button
          className="link"
          onClick={() => {
            if (!s.isHost || confirm("Quitter fermera la partie pour tout le monde. Continuer ?")) session.leave();
          }}
        >
          Quitter
        </button>
      </header>

      <div className="lobby-grid">
        <section className="panel">
          <h2>
            Joueurs ({lobby.players.length}/{lobby.maxPlayers})
          </h2>
          {outdated.length > 0 && (
            <p className="version-warning">
              {outdated.map((p) => p.name).join(", ")} {outdated.length > 1 ? "n'ont" : "n'a"} pas la même version du
              moteur de règles que l'hôte ({formatAppVersion(hostApp!)}). La partie peut se comporter bizarrement : mettez-vous
              tous à jour (bouton « Mettre à jour » en haut de l'écran, ou git pull).
            </p>
          )}
          <ul className="player-list">
            {lobby.players.map((p) => (
              <li key={p.id} className={p.connected ? "" : "disconnected"}>
                <div className="player-line">
                  <strong>{p.name}</strong>
                  {p.isHost && <span className="badge">hôte</span>}
                  {p.isBot && (
                    <span className="badge" title={p.botLevel ? BOT_LEVELS[p.botLevel].description : undefined}>
                      {p.botLevel ? `bot ${BOT_LEVELS[p.botLevel].label.toLowerCase()}` : "bot"}
                    </span>
                  )}
                  {p.isBot && p.pilotId && (
                    <span
                      className="badge"
                      title="Table en ligne : le serveur ne fait pas réfléchir les bots. L'appli de ce joueur les fait jouer, avec seulement ce que le bot voit."
                    >
                      {p.pilotId === s.playerId ? "joué par ton appli" : `joué par l'appli de ${lobby.players.find((o) => o.id === p.pilotId)?.name ?? "?"}`}
                    </span>
                  )}
                  {p.id === s.playerId && <span className="badge badge-me">toi</span>}
                  {!p.isHost && !p.isBot && (
                    <span
                      className={`badge ${p.ready ? "badge-ok" : "badge-warn"}`}
                      data-testid={`ready-${p.id}`}
                    >
                      {p.ready ? "✓ prêt" : "pas prêt"}
                    </span>
                  )}
                  {!p.connected && <span className="badge badge-warn">déconnecté</span>}
                  {versionDiffers(p) && (
                    <span
                      className="badge badge-warn"
                      title={`Sa version : ${p.app ? formatAppVersion(p.app) : "ancienne (inconnue)"}\nHôte : ${formatAppVersion(hostApp!)}`}
                    >
                      autre version
                    </span>
                  )}
                  {s.isHost && !p.isHost && (
                    <button className="link danger" onClick={() => session.client?.kick(p.id)}>
                      Exclure
                    </button>
                  )}
                </div>
                {p.deck ? (
                  <div className="player-deck">
                    <span>
                      {p.deck.commanders.join(" & ")} · {p.deck.cardCount} cartes
                      {p.schemeCount > 0 ? ` · ${p.schemeCount} machinations` : ""}
                    </span>
                    <span
                      className={`badge ${p.deck.legal ? "badge-ok" : "badge-warn"}`}
                      title={p.deck.issues.map((i) => i.message).join("\n")}
                    >
                      {p.deck.legal ? "légal" : `non légal (${p.deck.issues.length})`}
                    </span>
                    {p.deck.bracket !== undefined && (
                      <span
                        className={`badge bracket-badge b${p.deck.bracket}`}
                        title="Tranche officielle de Commander estimée (Game Changers, destruction de terrains, tours supplémentaires). Les combos ne sont pas détectés : la tranche réelle peut être plus haute."
                      >
                        Tranche {p.deck.bracket}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="player-deck hint">Choisit son deck…</div>
                )}
                {teamMode && s.isHost && (
                  <select
                    aria-label={`Équipe de ${p.name}`}
                    value={teams.findIndex((t) => t.includes(p.id))}
                    onChange={(e) => setTeam(p.id, Number(e.target.value))}
                  >
                    {[0, 1, 2].map((i) => (
                      <option key={i} value={i}>
                        Équipe {i + 1}
                      </option>
                    ))}
                  </select>
                )}
                {teamMode && !s.isHost && (
                  <span className="hint">Équipe {teams.findIndex((t) => t.includes(p.id)) + 1}</span>
                )}
              </li>
            ))}
          </ul>

          {s.isHost && lobby.players.length < lobby.maxPlayers && (
            <div className="row">
              <select
                value={botLevel}
                aria-label="Niveau du bot"
                title={BOT_LEVELS[botLevel].description}
                onChange={(e) => setBotLevel(e.target.value as BotLevel)}
              >
                {(Object.keys(BOT_LEVELS) as BotLevel[]).map((l) => (
                  <option key={l} value={l}>
                    Bot {BOT_LEVELS[l].label.toLowerCase()}
                  </option>
                ))}
              </select>
              <select
                value=""
                aria-label="Ajouter un bot"
                onChange={(e) => {
                  const deck = decks.find((d) => d.id === e.target.value);
                  if (deck) session.client?.addBot(deck.deck, botLevel);
                }}
              >
                <option value="" disabled>
                  Ajouter un bot avec le deck…
                </option>
                {decks.filter((d) => deckFullySupported(d.deck)).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <h3>Mon deck</h3>
          <div className="row">
            <span className="chosen-deck">{selectedDeck ? selectedDeck.name : <span className="hint">Aucun deck choisi</span>}</span>
            <button className={selectedDeck ? "" : "primary"} onClick={() => setPicking(true)}>
              {selectedDeck ? "Changer" : "Choisir un deck"}
            </button>
            <button onClick={() => setImporting(true)}>Importer</button>
          </div>
          {selectedDeck && <DeckSupport deck={selectedDeck.deck} />}
          {me?.deck && !me.deck.legal && (
            <ul className="issues">
              {me.deck.issues.map((i) => (
                <li key={i.message} className={`issue issue-${i.level}`}>
                  {i.message}
                </li>
              ))}
            </ul>
          )}
          {amArchenemy && (
            <div className="row">
              <button disabled={loadingExtras} onClick={loadSchemes}>
                {me?.schemeCount ? "Recharger les machinations" : "Charger les machinations (Scryfall)"}
              </button>
            </div>
          )}
        </section>

        <section className="panel">
          <h2>Partie</h2>
          {s.isHost && s.host && (
            <div className="join-codes">
              <h3>Codes à donner à tes amis</h3>
              {s.host.addresses.map((a) => (
                <div key={a.ip} className="join-code">
                  <code>{a.code}</code>
                  <span className="hint">
                    {a.ip}:{s.host!.port} · {a.kind}
                  </span>
                  <button className="link" onClick={() => void navigator.clipboard.writeText(a.code)}>
                    Copier
                  </button>
                </div>
              ))}
              {canOpenRoom && (
                <label className="row" title="Les membres du groupe voient ta salle dans « Parties ouvertes » et Discord peut prévenir le salon.">
                  <input
                    type="checkbox"
                    data-testid="ouvrir-salle"
                    checked={openRoom}
                    onChange={(e) => {
                      setOpenRoom(e.target.checked);
                      storage.setOpenRoom(e.target.checked);
                    }}
                  />
                  Ouvrir cette salle aux membres du groupe
                </label>
              )}
              {!s.host.upnp.ok && (
                <p className="issue issue-warning">
                  La box n'a pas ouvert le port automatiquement. Pour jouer par internet, ouvre le port {s.host.port}{" "}
                  dans ta box, ou utilisez tous Radmin VPN ou Tailscale.
                </p>
              )}
            </div>
          )}

          <label className="field">
            Mode de jeu
            <select
              value={config.mode}
              disabled={!s.isHost}
              onChange={(e) => {
                const { teams: _t, archenemyId: _a, ...rest } = config;
                configure({ ...rest, mode: e.target.value as GameModeType, settings: {} }, undefined);
              }}
            >
              {MODE_ORDER.map((m) => (
                <option key={m} value={m}>
                  {GAME_MODES[m].label}
                </option>
              ))}
            </select>
          </label>
          <p className="hint">{mode.description}</p>
          {!playerCountOk && <p className="issue issue-warning">Ce mode se joue à {playerCountText} joueurs.</p>}

          {config.mode === "archenemy" && (
            <label className="field">
              Archenemy
              <select
                value={config.archenemyId ?? lobby.players[0]?.id}
                disabled={!s.isHost}
                onChange={(e) => configure({ archenemyId: e.target.value })}
              >
                {lobby.players.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="field">
            Points de vie de départ
            <input
              type="number"
              min={1}
              max={999}
              value={startingLife}
              disabled={!s.isHost}
              onChange={(e) =>
                configure({ settings: { ...config.settings, startingLife: Number(e.target.value) || 1 } })
              }
            />
          </label>

          <label className="field">
            Chrono de réflexion (par décision)
            <select
              value={config.turnTimerSeconds ?? 0}
              disabled={!s.isHost}
              onChange={(e) => configure({ turnTimerSeconds: Number(e.target.value) })}
            >
              <option value={0}>Désactivé</option>
              <option value={15}>15 secondes</option>
              <option value={30}>30 secondes</option>
              <option value={60}>1 minute</option>
              <option value={120}>2 minutes</option>
              <option value={300}>5 minutes</option>
            </select>
            {(config.turnTimerSeconds ?? 0) > 0 && (
              <span className="hint">
                Quand le temps est écoulé, la partie joue à la place du joueur attendu : il passe la priorité, ne
                bloque ni n'attaque, garde sa main.
              </span>
            )}
          </label>

          <label className="check">
            <input
              type="checkbox"
              checked={config.allowIllegalDecks !== false}
              disabled={!s.isHost}
              onChange={(e) => configure({ allowIllegalDecks: e.target.checked })}
            />
            Autoriser les decks non légaux pour ce mode
          </label>

          <label className="check">
            <input
              type="checkbox"
              checked={Boolean(config.settings?.planechase) && lobby.planeCount > 0}
              disabled={!s.isHost || loadingExtras}
              onChange={(e) => {
                if (e.target.checked && lobby.planeCount === 0) void loadPlanes();
                else configure({ settings: { ...config.settings, planechase: e.target.checked } });
              }}
            />
            Variante Planechase {lobby.planeCount > 0 ? `(${lobby.planeCount} plans)` : ""}
          </label>

          {s.isHost ? (
            <button className="primary big" disabled={!canStart} onClick={() => session.client?.start()}>
              Lancer la partie
            </button>
          ) : (
            <>
              <button
                className={me?.ready ? "" : "primary big"}
                data-testid="ready-button"
                disabled={!me?.deck}
                title={me?.deck ? undefined : "Choisis d'abord ton deck."}
                onClick={() => session.client?.setReady(!me?.ready)}
              >
                {me?.ready ? "Je ne suis plus prêt" : "Je suis prêt"}
              </button>
              <p className="hint">L'hôte lancera la partie quand tout le monde sera prêt.</p>
            </>
          )}
          {s.isHost && allDecks && notReady.length > 0 && (
            <p className="hint">En attente que {notReady.map((p) => p.name).join(", ")} se déclare(nt) prêt(s).</p>
          )}
          {s.isHost && !allDecks && <p className="hint">En attente des decks de tous les joueurs.</p>}
          {blockedByLegality && (
            <p className="issue issue-warning">Decks non légaux : {illegal.map((p) => p.name).join(", ")}.</p>
          )}
        </section>

        <section className="panel chat-panel">
          <h2>Discussion</h2>
          <Chat />
        </section>
      </div>

      {picking && (
        <Modal title="Choisir mon deck" wide onClose={() => setPicking(false)}>
          <DeckBrowser
            decks={decks}
            selectedId={selected}
            currentMode={config.mode}
            onSelect={(d) => {
              chooseDeck(d.id);
              setPicking(false);
            }}
            preconLabel="Jouer ce deck"
            playableOnly
            onPrecon={(d) => {
              setDecks(storage.getDecks());
              chooseDeck(d.id);
              setPicking(false);
            }}
          />
          <p className="hint">
            La colonne surlignée est le mode de cette partie. Survole une croix pour voir ce qui rend le deck non légal.
          </p>
        </Modal>
      )}

      {importing && (
        <DeckImport
          onClose={() => setImporting(false)}
          onSaved={(deck) => {
            setDecks(storage.getDecks());
            setImporting(false);
            chooseDeck(deck.id);
          }}
        />
      )}
    </div>
  );
}

/**
 * Ce que le moteur de règles gère du deck : cartes entièrement automatiques,
 * en partie, ou à jouer à la main (la liste détaillée se déplie).
 */
function DeckSupport(props: { deck: ResolvedDeck }) {
  const entries = [...props.deck.commanders.map((card) => ({ card, quantity: 1 })), ...props.deck.cards];
  const counts = { full: 0, partial: 0, manual: 0 };
  const names = { partial: [] as string[], manual: [] as string[] };
  let total = 0;
  for (const { card, quantity } of entries) {
    total += quantity;
    const level = supportOf(card).level;
    counts[level] += quantity;
    if (level !== "full") names[level].push(quantity > 1 ? `${quantity} ${card.name}` : card.name);
  }
  return (
    <details className="deck-support">
      <summary>
        Moteur de règles : {counts.full}/{total} cartes automatiques, {counts.partial} en partie, {counts.manual} à gérer à
        la main
      </summary>
      {names.partial.length > 0 && (
        <p>
          <strong>En partie :</strong> {names.partial.join(", ")}
        </p>
      )}
      {names.manual.length > 0 && (
        <p>
          <strong>À la main :</strong> {names.manual.join(", ")}
        </p>
      )}
      <p className="hint">Sur la table, ces cartes portent une pastille ; survole-la pour voir ce qui reste à faire.</p>
    </details>
  );
}

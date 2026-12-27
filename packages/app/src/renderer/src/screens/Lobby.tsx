import { useEffect, useMemo, useState } from "react";
import {
  cartesAbsentes,
  clesPossedees,
  deckFullySupported,
  BOT_LEVELS,
  type BotLevel,
  niveauConseille,
  formatAppVersion,
  GAME_MODES,
  drawSchemeDeck,
  MIN_SCHEME_DECK,
  sameAppVersion,
  type CardData,
  type GameModeType,
  type LobbyConfig,
  type LobbyPlayer,
  type PlayerId,
  type ResolvedDeck,
  bracketLimitProblem,
  deckBracket,
  RANDOM_DECK_BRACKETS,
  RANDOM_DECK_POOLS,
  type RandomDeckPool,
} from "@magic-trims/core";
import { drawBotDeck, drawDecksFor, randomCandidates, type RandomCandidate } from "../random-table";
import { Chat } from "../components/Chat";
import { supportOf } from "../cards";
import { localizer } from "../localization";
import { session, useSession } from "../session";
import { DECKS_CHANGED, DECKS_SYNCED, storage, type SavedDeck } from "../storage";
import { questionQuitterSalon } from "../sortie";
import { ChampNombre } from "../components/ChampNombre";
import { useEtatSalon } from "../campagne/useCampagne";
import { DeckImport } from "./DeckImport";
import { SchemePicker } from "../components/SchemePicker";
import { DeckBrowser } from "../components/DeckBrowser";
import { Modal } from "../components/Modal";
import { BugReportButton } from "../components/BugReport";
import { SleevePicker, SleeveThumb } from "../components/SleevePicker";
import { deckSleeve } from "../sleeves";
import { useCommunity } from "../community";
import { useCampagneDecks } from "../campagne-decks";

const MODE_ORDER: GameModeType[] = ["freeForAll", "duel", "teams", "twoHeadedGiant", "star", "archenemy", "supervillainRumble"];

/** Choix « un préconstruit au hasard » dans la liste des decks de bot. */
const BOT_AU_HASARD = "hasard";

export function Lobby() {
  const s = useSession();
  const lobby = s.lobby!;
  const me = lobby.players.find((p) => p.id === s.playerId);
  const community = useCommunity();
  // Table de Campagne : seuls les decks de Campagne (construits avec la collection) peuvent être choisis.
  const campagne = lobby.config.campagne === true;
  const prog = useCampagneDecks(campagne);
  const [freeDecks, setDecks] = useState<SavedDeck[]>(storage.getDecks());
  // Un préconstruit ajouté à l'accueil (ses cartes viennent de Scryfall) ou un deck synchronisé peut arriver après l'entrée au salon.
  useEffect(() => {
    const refresh = () => setDecks(storage.getDecks());
    window.addEventListener(DECKS_CHANGED, refresh);
    window.addEventListener(DECKS_SYNCED, refresh);
    return () => {
      window.removeEventListener(DECKS_CHANGED, refresh);
      window.removeEventListener(DECKS_SYNCED, refresh);
    };
  }, []);
  const decks = campagne ? (prog.decks ?? []) : freeDecks;
  const owned = useMemo(() => (campagne ? clesPossedees(prog.collection ?? []) : null), [campagne, prog.collection]);
  const [selected, setSelected] = useState<string | null>(campagne ? storage.getSelectedCampaignDeck() : storage.getSelectedDeck());
  const [importing, setImporting] = useState(false);
  const [picking, setPicking] = useState(false);
  const [botLevel, setBotLevel] = useState<BotLevel>("moyen");
  const selectedDeck = decks.find((d) => d.id === selected);
  // Partie Campagne : niveau de bot conseillé d'après l'Elo (jamais imposé).
  const etatCampagne = useEtatSalon(!!lobby.config.campagne);
  const conseille = etatCampagne ? niveauConseille(etatCampagne.elo.elo, etatCampagne.niveauxBot) : null;
  const [niveauChoisi, setNiveauChoisi] = useState(false);
  useEffect(() => {
    if (conseille && !niveauChoisi) setBotLevel(conseille);
  }, [conseille, niveauChoisi]);
  const [loadingExtras, setLoadingExtras] = useState(false);
  const [addingBot, setAddingBot] = useState(false);
  /** Le bot reçoit un préconstruit tiré au hasard, différent de ceux des bots déjà à table. */
  const addRandomBot = async () => {
    setAddingBot(true);
    try {
      const pris = lobby.players.flatMap((p) => (p.deck ? [p.deck.commanders.join(" & ")] : []));
      const deck = await drawBotDeck(config.mode, config.maxBracket, pris);
      session.client?.addBot(deck, botLevel);
      localizer.shareDeck(deck);
    } catch (err) {
      session.toast(`Impossible d'ajouter un bot : ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setAddingBot(false);
    }
  };
  /** Archenemy : toutes les machinations de Scryfall, pour les choisir une par une (fenêtre ouverte tant que non nul). */
  const [schemePool, setSchemePool] = useState<CardData[] | null>(null);
  const config = lobby.config;
  const mode = GAME_MODES[config.mode];
  const random = config.randomDecks;
  // Table « deck aléatoire pour tous » : decks possibles (réserve et tranche choisies), calculés chez l'hôte.
  const [candidates, setCandidates] = useState<RandomCandidate[] | null>(null);
  const [drawing, setDrawing] = useState(false);
  useEffect(() => {
    setCandidates(null);
    if (!random || !s.isHost) return;
    let live = true;
    void randomCandidates(random, community.decks).then((c) => live && setCandidates(c));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [random?.pool, random?.bracket, s.isHost, community.decks.length]);
  const draw = async () => {
    if (!random || !candidates) return;
    setDrawing(true);
    try {
      const decks = await drawDecksFor(lobby.players.map((p) => p.id), candidates, random.bracket);
      session.client?.assignDecks(decks);
      for (const d of decks) localizer.shareDeck(d.deck);
    } catch (err) {
      session.toast(`Tirage impossible : ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setDrawing(false);
    }
  };

  const configure = (patch: Partial<LobbyConfig>, planarDeck?: CardData[]) => {
    const next: LobbyConfig = { ...config, ...patch };
    session.client?.configure(next, planarDeck);
  };

  const chooseDeck = (id: string) => {
    const deck = (campagne ? decks : storage.getDecks()).find((d) => d.id === id);
    if (!deck) return;
    const manquantes = owned ? cartesAbsentes(deck.deck, owned) : [];
    if (manquantes.length > 0) {
      session.toast(`Deck non jouable : ${manquantes.length} carte${manquantes.length > 1 ? "s" : ""} pas encore dans ta collection (${manquantes.slice(0, 5).join(", ")}${manquantes.length > 5 ? "…" : ""}).`);
      return;
    }
    if (!deckFullySupported(deck.deck)) {
      session.toast("Ce deck n'est pas géré à 100 % par le moteur : il ne peut pas être joué.");
      return;
    }
    const tooStrong = bracketLimitProblem(deckBracket(deck.deck).bracket, config.maxBracket);
    if (tooStrong) {
      session.toast(tooStrong);
      return;
    }
    setSelected(id);
    if (campagne) storage.setSelectedCampaignDeck(id);
    else storage.setSelectedDeck(id);
    session.client?.setDeck(deck.deck);
    // Sleeve mémorisé pour ce deck ; null : le serveur prend celui de l'identité du commandant.
    session.client?.setSleeve(deckSleeve(id));
    localizer.shareDeck(deck.deck);
  };

  // Renvoie automatiquement le dernier deck choisi en arrivant dans le salon.
  useEffect(() => {
    const saved = decks.find((d) => d.id === selected);
    if (selected && me && !me.deck && saved && deckFullySupported(saved.deck) && !lobby.config.randomDecks) chooseDeck(selected);
    // Les decks de Campagne arrivent du serveur après l'entrée au salon.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id, decks.length > 0]);

  /** Tire une pioche de machinations légale (904.13d), celles que le moteur gère d'abord ; `null` (message affiché) si Scryfall ne répond pas. */
  const drawSchemes = async (count: number): Promise<CardData[][] | null> => {
    if (!window.magic) return null;
    try {
      const all = await window.magic.searchCards("t:scheme -is:digital");
      const decks = Array.from({ length: count }, () => drawSchemeDeck(all, (c) => supportOf(c).level === "full"));
      if (decks.every((d) => d.length >= MIN_SCHEME_DECK)) return decks;
      session.toast("Pas assez de machinations trouvées sur Scryfall.");
    } catch (err) {
      session.toast(`Machinations introuvables : ${err instanceof Error ? err.message : String(err)}`);
    }
    return null;
  };

  // Qui a une pioche de machinations : l'archenemy désigné, ou tout le monde en Supervillain Rumble (904.12a).
  const rumble = config.mode === "supervillainRumble";
  const archenemies = lobby.players.filter((p) => rumble || (config.mode === "archenemy" && p.id === (config.archenemyId ?? lobby.players[0]?.id)));
  // L'hôte tire une pioche pour chaque bot archenemy ; en Supervillain Rumble, chaque joueur en reçoit une au hasard en arrivant (il peut la changer).
  const botsToServe = s.isHost ? archenemies.filter((p) => p.isBot && p.schemeCount === 0).map((p) => p.id) : [];
  const serveMe = rumble && me?.schemeCount === 0;
  useEffect(() => {
    if (botsToServe.length === 0 && !serveMe) return;
    let cancelled = false;
    void drawSchemes(botsToServe.length + (serveMe ? 1 : 0)).then((decks) => {
      if (cancelled || !decks) return;
      if (serveMe) session.client?.setSchemes(decks.pop()!);
      botsToServe.forEach((id, i) => session.client?.setBotSchemes(id, decks[i]!));
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [botsToServe.join(" "), serveMe]);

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
    setLoadingExtras(true);
    const decks = await drawSchemes(1);
    if (decks) session.client?.setSchemes(decks[0]!);
    setLoadingExtras(false);
  };

  const pickSchemes = async () => {
    if (!window.magic) return;
    setLoadingExtras(true);
    try {
      setSchemePool(await window.magic.searchCards("t:scheme -is:digital"));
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
  const overBracket = lobby.players.filter((p) => p.deck?.bracket !== undefined && p.deck.bracket > (config.maxBracket ?? 5));
  const notReady = lobby.players.filter((p) => !p.isHost && !p.isBot && !p.ready);
  const absents = lobby.players.filter((p) => !p.isBot && !p.connected);
  const notDrawn = random ? lobby.players.filter((p) => p.drawnDeck === undefined) : [];
  const noSchemes = rumble ? lobby.players.filter((p) => p.schemeCount === 0) : [];
  // Campagne : pas de partie seul (et pas de départ pendant que le deck du bot se prépare).
  const sansAdversaire = campagne && lobby.players.length < 2;
  const canStart = s.isHost && !addingBot && !sansAdversaire && noSchemes.length === 0 && notDrawn.length === 0 && playerCountOk && allDecks && notReady.length === 0 && absents.length === 0 && !blockedByLegality && overBracket.length === 0;
  const startingLife = config.settings?.startingLife ?? mode.defaults.startingLife ?? 40;
  const amArchenemy = archenemies.some((p) => p.id === s.playerId);

  // Versions de l'appli : tout le monde devrait avoir celle de l'hôte.
  const hostApp = lobby.players.find((p) => p.isHost)?.app;
  const versionDiffers = (p: LobbyPlayer) =>
    !p.isBot && !p.isHost && hostApp !== undefined && (p.app === undefined || !sameAppVersion(p.app, hostApp));
  const outdated = lobby.players.filter(versionDiffers);

  const playerCountText = useMemo(
    () => (mode.minPlayers === mode.maxPlayers ? `${mode.minPlayers}` : `${mode.minPlayers} à ${mode.maxPlayers}`),
    [mode],
  );

  return (
    <div className="lobby">
      <header className="lobby-header">
        <h1>{campagne ? "Salon de Campagne" : "Salon"}</h1>
        <span>
          <BugReportButton />
          <button
            className="link"
            onClick={() => {
              const question = questionQuitterSalon({ enLigne: s.onlineTableId !== null, hote: s.isHost });
              if (question === null || confirm(question)) session.leave();
            }}
          >
            Quitter
          </button>
        </span>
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
                    <SleeveThumb sleeve={p.sleeve} testId={`sleeve-${p.id}`} title="Dos de ses cartes (sleeve)" />
                    <span>
                      {p.drawnDeck !== undefined && (
                        <strong className="drawn-deck" data-testid={`deck-tire-${p.id}`}>
                          🎲 {p.drawnDeck} ·{" "}
                        </strong>
                      )}
                      {p.deck.commanders.join(" & ")} · {p.deck.cardCount} cartes
                      {p.schemeCount > 0 && archenemies.includes(p) ? ` · ${p.schemeCount} machinations` : ""}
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
                  <div className="player-deck hint">{random ? "Deck pas encore tiré" : "Choisit son deck…"}</div>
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
                onChange={(e) => (setNiveauChoisi(true), setBotLevel(e.target.value as BotLevel))}
              >
                {(Object.keys(BOT_LEVELS) as BotLevel[]).map((l) => (
                  <option key={l} value={l}>
                    Bot {BOT_LEVELS[l].label.toLowerCase()}
                    {etatCampagne ? ` · ${etatCampagne.gainsContreBot[l]} 🪙${l === conseille ? " · conseillé" : ""}` : ""}
                  </option>
                ))}
              </select>
              {campagne ? (
                <button data-testid="ajouter-bot" disabled={addingBot} title="Il joue un préconstruit tiré au hasard" onClick={() => void addRandomBot()}>
                  {addingBot ? "Ajout du bot…" : "Ajouter un bot"}
                </button>
              ) : (
              <select
                value=""
                aria-label="Ajouter un bot"
                disabled={addingBot}
                onChange={(e) => {
                  if (e.target.value === BOT_AU_HASARD) return void addRandomBot();
                  const deck = decks.find((d) => d.id === e.target.value);
                  if (!deck) return;
                  const tooStrong = bracketLimitProblem(deckBracket(deck.deck).bracket, config.maxBracket);
                  if (tooStrong) return session.toast(tooStrong);
                  session.client?.addBot(deck.deck, botLevel);
                }}
              >
                <option value="" disabled>
                  {addingBot ? "Ajout du bot…" : "Ajouter un bot avec le deck…"}
                </option>
                <option value={BOT_AU_HASARD}>🎲 Un préconstruit au hasard</option>
                {decks.filter((d) => deckFullySupported(d.deck)).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              )}
            </div>
          )}
          {s.isHost && etatCampagne && conseille && (
            <p className="hint" data-testid="bot-conseille">
              Niveau conseillé : <strong>{BOT_LEVELS[conseille].label}</strong> (ton Elo {etatCampagne.elo.elo}
              {etatCampagne.elo.provisoire ? ", provisoire" : ""} ; ce bot ≈ {etatCampagne.niveauxBot[conseille]}). C'est un conseil : tu peux choisir n'importe quel niveau. Une victoire contre des bots rapporte plus
              quand leur niveau est plus fort.
            </p>
          )}

          <h3>Mon deck</h3>
          {random && (
            <p className="hint" data-testid="mon-deck-tire">
              {me?.drawnDeck !== undefined ? `Deck tiré au sort : ${me.drawnDeck}.` : "Les decks de cette table sont tirés au sort par l'hôte."}
            </p>
          )}
          {!random && (
          <div className="row">
            {/* De retour dans le salon : le serveur a gardé le deck, même si cet écran ne sait plus lequel des siens c'était. */}
            <span className="chosen-deck" data-testid="deck-choisi">
              {selectedDeck ? selectedDeck.name : me?.deck ? me.deck.commanders.join(" · ") || "Deck déjà choisi" : <span className="hint">Aucun deck choisi</span>}
            </span>
            <button className={selectedDeck || me?.deck ? "" : "primary"} onClick={() => setPicking(true)}>
              {selectedDeck || me?.deck ? "Changer" : "Choisir un deck"}
            </button>
            {!campagne && <button onClick={() => setImporting(true)}>Importer</button>}
          </div>
          )}
          {!random && selectedDeck && (
            <SleevePicker deckId={selectedDeck.id} deck={selectedDeck.deck} onChange={(v) => session.client?.setSleeve(v)} />
          )}
          {!random && selectedDeck && <DeckSupport deck={selectedDeck.deck} />}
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
                {me?.schemeCount ? "Tirer une autre pioche de machinations" : "Tirer une pioche de machinations (Scryfall)"}
              </button>
              <button disabled={loadingExtras} onClick={() => void pickSchemes()} data-testid="choisir-machinations">
                Choisir mes machinations
              </button>
              {me?.schemeCount ? <span className="hint">{me.schemeCount} machinations dans ta pioche</span> : null}
            </div>
          )}
          {schemePool && (
            <SchemePicker
              all={schemePool}
              initial={[]}
              onClose={() => setSchemePool(null)}
              onConfirm={(schemes) => {
                session.client?.setSchemes(schemes);
                setSchemePool(null);
              }}
            />
          )}
        </section>

        <section className="panel">
          <h2>Partie</h2>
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
            <ChampNombre
              valeur={startingLife}
              min={1}
              max={999}
              disabled={!s.isHost}
              testid="points-de-vie"
              onValider={(v) => configure({ settings: { ...config.settings, startingLife: v } })}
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

          {/* Campagne : le serveur impose des decks légaux, choisis par chacun ; ces deux réglages n'y auraient aucun effet. */}
          {!campagne && (
          <label className="field">
            Decks
            <select
              data-testid="choix-decks-table"
              value={random?.pool ?? ""}
              disabled={!s.isHost}
              onChange={(e) => {
                const pool = e.target.value as RandomDeckPool | "";
                const { randomDecks: _old, ...rest } = config;
                session.client?.configure(pool === "" ? rest : { ...rest, randomDecks: { pool, bracket: random?.bracket ?? 2 } });
              }}
            >
              <option value="">Chacun choisit son deck</option>
              {(Object.keys(RANDOM_DECK_POOLS) as RandomDeckPool[]).map((pool) => (
                <option key={pool} value={pool}>
                  {RANDOM_DECK_POOLS[pool]}
                </option>
              ))}
            </select>
          </label>
          )}
          {random && (
            <div className="random-decks" data-testid="tirage-decks">
              <label className="field">
                Tranche des decks tirés (à choisir avant le tirage)
                <select
                  data-testid="tranche-tirage"
                  value={random.bracket}
                  disabled={!s.isHost}
                  onChange={(e) => configure({ randomDecks: { ...random, bracket: Number(e.target.value) } })}
                >
                  {RANDOM_DECK_BRACKETS.map((b) => (
                    <option key={b} value={b}>
                      Tranche {b}
                    </option>
                  ))}
                </select>
              </label>
              {s.isHost ? (
                <div className="row">
                  <button
                    className="primary"
                    data-testid="tirer-decks"
                    disabled={drawing || !candidates || candidates.length === 0}
                    onClick={() => void draw()}
                  >
                    {drawing ? "Tirage…" : notDrawn.length < lobby.players.length ? "🎲 Retirer les decks" : "🎲 Tirer les decks"}
                  </button>
                  <span
                    className="hint"
                    data-testid="decks-possibles"
                    data-nombre={candidates?.length ?? ""}
                    data-candidats={candidates?.map((c) => c.id).join("\n") ?? ""}
                  >
                    {candidates === null ? "Recherche des decks possibles…" : `${candidates.length} deck${candidates.length > 1 ? "s" : ""} possible${candidates.length > 1 ? "s" : ""} (tranche ${random.bracket}, gérés à 100 %)`}
                  </span>
                </div>
              ) : (
                <p className="hint">L'hôte tire un deck pour chaque joueur, bots compris.</p>
              )}
              {random.pool === "preconsCommunity" && community.status !== "ok" && s.isHost && (
                <p className="hint">Connecte-toi avec Discord pour ajouter les decks de la communauté au tirage.</p>
              )}
            </div>
          )}

          <label className="field">
            Tranche Commander maximale de la table
            <select
              value={config.maxBracket ?? 0}
              disabled={!s.isHost}
              onChange={(e) => {
                const v = Number(e.target.value);
                const { maxBracket: _old, ...rest } = config;
                session.client?.configure(v === 0 ? rest : { ...rest, maxBracket: v });
              }}
            >
              <option value={0}>Aucune limite</option>
              {[1, 2, 3, 4, 5].map((b) => (
                <option key={b} value={b}>
                  Tranche {b} au maximum
                </option>
              ))}
            </select>
            <span className="hint">
              Un deck estimé au-dessus est refusé. L'estimation est un minimum (combos à deux cartes non détectés).
            </span>
          </label>

          {!campagne && (
          <label className="check">
            <input
              type="checkbox"
              checked={config.allowIllegalDecks !== false}
              disabled={!s.isHost}
              onChange={(e) => configure({ allowIllegalDecks: e.target.checked })}
            />
            Autoriser les decks non légaux pour ce mode
          </label>
          )}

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
            <div className="lancement">
              <button className="primary big" disabled={!canStart} onClick={() => session.client?.start()}>
                Lancer la partie
              </button>
            </div>
          ) : (
            <>
              <div className="lancement">
                <button
                  className={me?.ready ? "big" : "primary big"}
                  data-testid="ready-button"
                  disabled={!me?.deck}
                  title={me?.deck ? undefined : "Choisis d'abord ton deck."}
                  onClick={() => session.client?.setReady(!me?.ready)}
                >
                  {me?.ready ? "Je ne suis plus prêt" : "Je suis prêt"}
                </button>
              </div>
              <p className="hint">L'hôte lancera la partie quand tout le monde sera prêt.</p>
            </>
          )}
          {s.isHost && sansAdversaire && <p className="hint">Ajoute un bot, ou attends qu'un ami te rejoigne.</p>}
          {s.isHost && absents.length > 0 && (
            <p className="hint" data-testid="absents">
              {absents.map((p) => p.name).join(", ")} {absents.length > 1 ? "sont déconnectés : attends leur retour ou retire-les" : "est déconnecté : attends son retour ou retire-le"} de la table.
            </p>
          )}
          {s.isHost && allDecks && notReady.length > 0 && (
            <p className="hint">Pas encore {notReady.length > 1 ? "prêts" : "prêt"} : {notReady.map((p) => p.name).join(", ")}.</p>
          )}
          {overBracket.length > 0 && (
            <p className="hint" data-testid="limite-tranche">
              Decks au-dessus de la tranche {config.maxBracket} : {overBracket.map((p) => p.name).join(", ")}. Changez de
              deck ou relevez la limite.
            </p>
          )}
          {s.isHost && noSchemes.length > 0 && (
            <p className="hint">En attente de la pioche de machinations de {noSchemes.map((p) => p.name).join(", ")}.</p>
          )}
          {s.isHost && random && notDrawn.length > 0 && (
            <p className="hint">Tire les decks : {notDrawn.map((p) => p.name).join(", ")} n'en {notDrawn.length > 1 ? "ont" : "a"} pas encore.</p>
          )}
          {s.isHost && !random && !allDecks && <p className="hint">En attente des decks de tous les joueurs.</p>}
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
          {campagne && (prog.error ?? prog.avertissement) && (
            <p className="issue issue-warning">
              {prog.error ?? prog.avertissement} <button className="link" onClick={prog.reload}>Réessayer</button>
            </p>
          )}
          {campagne && !prog.error && !prog.decks && <p className="hint">Préparation de tes decks de Campagne…</p>}
          <DeckBrowser
            decks={decks}
            {...(owned ? { owned } : {})}
            {...(campagne ? { single: { label: "Mes decks de Campagne", empty: "Aucun deck de Campagne : construis-en un avec ta collection dans l'espace Campagne, section « Decks »." } } : {})}
            selectedId={selected}
            currentMode={config.mode}
            community={{
              status: community.status,
              ...(community.error !== undefined ? { error: community.error } : {}),
              // Seuls les decks des autres : les miens sont dans « Mes decks ».
              decks: community.decks.filter((d) => !community.isMine(d)),
              onRefresh: community.refresh,
              // Un deck de la communauté se joue en le copiant d'abord dans « Mes decks » (une seule copie par deck).
              onSelect: (shared) => {
                let copy = storage.getDecks().find((d) => d.name === shared.name && d.text === shared.text);
                if (!copy) {
                  copy = { id: crypto.randomUUID(), name: shared.name, text: shared.text, deck: shared.deck, importedAt: Date.now() };
                  storage.setDecks([...storage.getDecks(), copy]);
                  setDecks(storage.getDecks());
                }
                chooseDeck(copy.id);
                setPicking(false);
              },
            }}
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
          {config.maxBracket !== undefined && (
            <p className="hint">Cette table refuse les decks au-dessus de la tranche {config.maxBracket}.</p>
          )}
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

import { useCallback, useEffect, useState } from "react";
import { deckStats, formatDuration, GAME_MODES, playerStats, winRate, type GameHistoryEntry } from "@magic-trims/core";
import { session } from "../session";
import { storage } from "../storage";
import { replayStore, replayTitle } from "../replay-store";
import type { LocalReplay } from "../../../shared/api";

/** Ouvre l'écran de replay, ou dit pourquoi la partie ne peut pas être revue. */
function openReplay(log: Parameters<typeof replayStore.open>[0] | null, fallbackTitle?: string): void {
  if (!log) return;
  const error = replayStore.open(log, replayTitle(log.summary) || fallbackTitle || "Partie");
  if (error) session.toast(error);
}

/** Revoir une partie contre des bots gardée sur ce PC, ou un journal choisi (téléchargé de l'historique, rapport de bug). */
function LocalReplays() {
  const api = window.magic?.replay;
  const [games, setGames] = useState<LocalReplay[] | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  useEffect(() => {
    if (!api) return;
    void api.listLocal().then(setGames, () => setGames([]));
  }, [api]);
  if (!api) return null;
  const open = async (file: string | null) => {
    setOpening(file ?? "");
    try {
      openReplay(file === null ? await api.openFile() : await api.readLocal(file));
    } catch {
      session.toast("Ce fichier n'est pas un journal de partie lisible.");
    } finally {
      setOpening(null);
    }
  };
  return (
    <div className="play-block" data-testid="replays-locaux">
      <div className="panel-title">
        <h3>Revoir une partie contre des bots</h3>
        <button data-testid="replay-ouvrir-fichier" disabled={opening !== null} onClick={() => void open(null)} title="Un journal de partie (.json) : téléchargé de l'historique, partie contre des bots, rapport de bug">
          Ouvrir un journal…
        </button>
      </div>
      {games !== null && games.length === 0 && <p className="hint">Aucune partie contre des bots sur ce PC pour l'instant.</p>}
      {games !== null && games.length > 0 && (
        <ul className="replay-list">
          {games.map((g) => (
            <li key={g.file}>
              <button
                className="link"
                data-testid="replay-local"
                disabled={!g.canReplay || opening !== null}
                title={g.canReplay ? "Revoir la partie" : "Partie jouée avant l'arrivée du replay : elle ne peut pas être revue"}
                onClick={() => void open(g.file)}
              >
                {opening === g.file ? "…" : "▶ Revoir"}
              </button>{" "}
              {new Date(g.summary.endedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} ·{" "}
              {g.summary.players.map((p) => `${p.winner ? "🏆 " : ""}${p.name} (${p.commanders.join(" / ") || "sans commandant"})`).join(", ")}
              {!g.finished && <span className="hint"> · interrompue</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Onglet Historique : les parties terminées du groupe d'amis (serveur central),
 * avec leurs statistiques et le journal de chaque partie à télécharger.
 */
export function HistoryPanel() {
  const api = window.magic?.central;
  const settings = storage.getCentral();
  const [games, setGames] = useState<GameHistoryEntry[]>([]);
  const [status, setStatus] = useState<"loading" | "ok" | "error">("loading");
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!api || !settings) return;
    setStatus("loading");
    void api.listGames(settings).then((r) => {
      if (r.ok) {
        setGames(r.value);
        setStatus("ok");
      } else {
        setError(r.error);
        setStatus("error");
      }
    });
    // `settings` est relu dans le stockage à chaque rendu : seule sa valeur compte.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, settings?.url, settings?.token]);
  useEffect(load, [load]);

  if (!settings) {
    return (
      <section className="panel">
        <h2>Historique des parties</h2>
        <p className="hint">
          L'historique est partagé entre les membres du serveur Discord : connecte-toi avec Discord dans l'onglet Jouer, sous ton nom. Les
          parties que tu héberges ensuite, entre vrais joueurs, y seront inscrites toutes seules.
        </p>
        <LocalReplays />
      </section>
    );
  }

  const download = async (game: GameHistoryEntry) => {
    if (!api) return;
    setDownloading(game.id);
    const day = new Date(game.endedAt).toISOString().slice(0, 16).replace(/[T:]/g, "-");
    const r = await api.downloadGameLog(settings, game.id, `journal-partie-${day}.json`);
    setDownloading(null);
    if (!r.ok) session.toast(`Téléchargement impossible : ${r.error}`);
    else if (r.value) session.toast(`Journal enregistré : ${r.value}`, "info");
  };

  const replay = async (game: GameHistoryEntry) => {
    if (!api) return;
    setDownloading(game.id);
    const r = await api.gameLog(settings, game.id);
    setDownloading(null);
    if (!r.ok) session.toast(`Journal indisponible : ${r.error}`);
    else openReplay(r.value, replayTitle(game));
  };

  const stats = playerStats(games);
  const decks = deckStats(games);

  return (
    <section className="panel history">
      <div className="panel-title">
        <h2>
          Historique des parties <span className="badge">{settings.group.name}</span>
        </h2>
        <button onClick={load} disabled={status === "loading"}>
          Actualiser
        </button>
      </div>
      <p className="hint">
        Seules les parties entre vrais joueurs (sans bot), hébergées avec une connexion au serveur central, sont inscrites.
        Le journal de chaque partie sert à analyser un bug : télécharge-le et envoie-le.
      </p>
      {status === "error" && <p className="central-offline">Historique indisponible : {error}</p>}
      {status === "ok" && games.length === 0 && <p className="deck-empty hint">Aucune partie enregistrée pour l'instant.</p>}
      {games.length > 0 && (
        <>
          <div className="history-stats" data-testid="stats-joueurs">
            {stats.map((s) => (
              <span key={s.name} className="history-stat" data-testid="stat-joueur" data-joueur={s.name}>
                <strong>{s.name}</strong> {s.wins} victoire{s.wins > 1 ? "s" : ""} sur {s.games} partie{s.games > 1 ? "s" : ""} ({winRate(s.wins, s.games)} %)
                {s.kills > 0 && <>, {s.kills} élimination{s.kills > 1 ? "s" : ""}</>}
                {s.damage > 0 && <>, {s.damage} blessures infligées</>}
              </span>
            ))}
          </div>
          <details className="history-decks" data-testid="stats-decks">
            <summary>Statistiques par deck ({decks.length})</summary>
            <table className="deck-table">
              <thead>
                <tr>
                  <th>Deck</th>
                  <th>Parties</th>
                  <th>Victoires</th>
                  <th>Taux</th>
                  <th>Joué par</th>
                </tr>
              </thead>
              <tbody>
                {decks.map((d) => (
                  <tr key={d.deck} data-testid="stat-deck" data-deck={d.deck}>
                    <td>{d.deck}</td>
                    <td>{d.games}</td>
                    <td>{d.wins}</td>
                    <td>{winRate(d.wins, d.games)} %</td>
                    <td>{d.players.join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
          <div className="deck-table-wrap">
            <table className="deck-table history-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Durée</th>
                  <th>Mode</th>
                  <th>Vainqueur</th>
                  <th>Joueurs et decks</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {games.map((g) => (
                  <tr key={g.id}>
                    <td>{new Date(g.endedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</td>
                    <td>
                      {formatDuration(g.durationMs)}
                      <div className="hint">{g.turns} tour{g.turns > 1 ? "s" : ""}</div>
                    </td>
                    <td>{GAME_MODES[g.mode]?.label ?? g.mode}</td>
                    <td>{g.winners.length > 0 ? g.winners.join(", ") : "Égalité"}</td>
                    <td>
                      {g.players.map((p) => (
                        <div key={p.name} className={p.winner ? "history-winner" : ""}>
                          {p.winner && "🏆 "}
                          <strong>{p.name}</strong> · {p.commanders.join(" / ") || "deck sans commandant"}
                          {p.eliminated && <span className="hint"> ({p.eliminated})</span>}
                        </div>
                      ))}
                      {g.recap && (
                        <details className="history-recap" data-testid="recap-historique">
                          <summary>Récapitulatif</summary>
                          {g.recap.eliminations.map((e) => (
                            <div key={e.player}>
                              {e.player} : {e.by ? `éliminé par ${e.by} (${e.source})` : e.reason}
                            </div>
                          ))}
                          {g.recap.biggestTurn && (
                            <div>
                              Plus gros tour : {g.recap.biggestTurn.player} ({g.recap.biggestTurn.amount} blessures, tour {g.recap.biggestTurn.turn})
                            </div>
                          )}
                          {g.recap.mvp && (
                            <div>
                              Carte MVP : {g.recap.mvp.card} ({g.recap.mvp.player}, {g.recap.mvp.amount} blessures)
                            </div>
                          )}
                        </details>
                      )}
                    </td>
                    <td>
                      {g.logSize > 0 ? (
                        <>
                        <button
                          className="link"
                          data-testid="replay-historique"
                          title="Revoir la partie étape par étape (lecture, pause, pas à pas)"
                          disabled={downloading !== null}
                          onClick={() => void replay(g)}
                        >
                          ▶ Revoir
                        </button>{" "}
                        <button
                          className="link"
                          title={`Journal de partie (${Math.max(1, Math.round(g.logSize / 1024))} Ko), à fournir pour analyser un bug`}
                          disabled={downloading !== null}
                          onClick={() => void download(g)}
                        >
                          {downloading === g.id ? "…" : "Journal"}
                        </button>
                        </>
                      ) : (
                        <span className="hint">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <LocalReplays />
    </section>
  );
}

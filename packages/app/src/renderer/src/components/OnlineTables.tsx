import { useCallback, useEffect, useState } from "react";
import { ENGINE_VERSION, GAME_MODES, type GameModeType, type OnlineTables as OnlineTableList } from "@magic-trims/core";
import type { Community } from "../community";
import { session } from "../session";

const REFRESH_MS = 10_000;

export interface TablesEnLigne {
  data: OnlineTableList | null;
  error: string | null;
  /** Le serveur du groupe n'héberge pas de tables (404). */
  unavailable: boolean;
  load(): void;
}

/** Liste des tables du serveur maison, relue toutes les 10 s tant que l'accueil est affiché. */
export function useTablesEnLigne(community: Community): TablesEnLigne {
  const settings = community.status === "ok" ? community.settings : null;
  const { refresh } = community;
  const [data, setData] = useState<OnlineTableList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  const load = useCallback(() => {
    if (!settings || !window.magic) return;
    void window.magic.central.listTables(settings).then((r) => {
      if (r.ok) {
        setData(r.value);
        // Le serveur du groupe donne sa version exacte : la mise à jour de l'appli s'y aligne.
        void window.magic?.updates.follow(r.value.version ?? null);
        setError(null);
        setUnavailable(false);
      } else if (r.status === 404) {
        setUnavailable(true);
        void window.magic?.updates.follow(null);
      }
      else {
        setError(r.error);
        // Connexion refusée en cours de route : l'état du compte est relu, il propose de se reconnecter.
        if (r.status === 401) refresh();
      }
    });
  }, [settings, refresh]);

  useEffect(() => {
    if (!settings) {
      setData(null);
      return;
    }
    load();
    const timer = window.setInterval(load, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load, settings]);

  return { data, error, unavailable, load };
}

/**
 * Tables en ligne du groupe (serveur maison) : créer sa table, rejoindre celle d'un ami, reprendre sa place
 * (même depuis un autre PC : la place suit le membre). On y entre avec le jeton du groupe, sans code.
 * Le bloc n'apparaît que si le serveur du groupe héberge des tables (sinon réponse 404, par exemple
 * l'essai local de `npm run central`) ; le solo hors ligne contre des bots reste à part.
 */
export function OnlineTables(props: { community: Community; tables: TablesEnLigne; campagne?: boolean }) {
  const campagne = props.campagne === true;
  const settings = props.community.settings;
  const { data, error, unavailable, load } = props.tables;
  const [busy, setBusy] = useState(false);
  // La liste reçue date de quelques secondes : relue à l'ouverture, elle montre la table qu'un ami vient de créer.
  useEffect(load, [load]);

  if (!settings) return null;
  if (unavailable) return <p className="hint">Le serveur du groupe n'héberge pas de tables.</p>;

  // Chaque espace ne montre que ses tables (Campagne / Partie libre).
  const ici = (t: { campagne?: boolean }) => (t.campagne === true) === campagne;
  const mine = data?.tables.find((t) => t.mine && !t.finished && ici(t));
  const autreType = data?.tables.find((t) => t.mine && !t.finished && !ici(t));
  const enter = async (id: string) => {
    setBusy(true);
    try {
      await session.joinOnlineTable(id);
    } finally {
      setBusy(false);
    }
  };
  const watch = async (id: string) => {
    setBusy(true);
    try {
      await session.spectateOnlineTable(id);
    } finally {
      setBusy(false);
    }
  };
  const create = async () => {
    if (!window.magic) return;
    setBusy(true);
    try {
      const r = await window.magic.central.createTable(settings, campagne);
      if (!r.ok) return session.toast(r.error);
      await session.joinOnlineTable(r.value.id);
    } finally {
      setBusy(false);
    }
  };
  const visible = (data?.tables ?? []).filter((t) => !t.finished && ici(t));
  // Lot 6 : une appli d'une autre version des règles que le serveur ne joue pas en ligne ; pendant une mise à
  // jour en attente, plus de nouvelle table (le serveur refuse aussi : ces messages évitent l'essai inutile).
  const serverEngine = data?.engine;
  const versionProblem =
    serverEngine === undefined || serverEngine === ENGINE_VERSION
      ? null
      : serverEngine > ENGINE_VERSION
        ? `Le serveur joue une version des règles plus récente que ton appli (serveur ${serverEngine}, appli ${ENGINE_VERSION}) : mets l'appli à jour pour jouer en ligne.`
        : `Le serveur n'a pas encore la nouvelle version des règles (serveur ${serverEngine}, appli ${ENGINE_VERSION}) : il se met à jour après les parties en cours.`;
  const maintenance = data?.maintenance ?? null;

  return (
    <div className="play-block" data-testid="tables-en-ligne">
      <div className="panel-title">
        <h3>{campagne ? "Parties de Campagne du groupe" : "Tables en ligne du groupe"}</h3>
        <button className="link" onClick={load}>
          Actualiser
        </button>
      </div>
      {error && <p className="hint">Liste indisponible. {error}</p>}
      {versionProblem && <p className="hint" data-testid="tables-version">{versionProblem}</p>}
      {!versionProblem && maintenance && <p className="hint" data-testid="tables-maintenance">{maintenance}</p>}
      {!error && data && visible.length === 0 && <p className="hint">Aucune table ouverte pour le moment.</p>}
      <ul className="open-rooms">
        {visible.map((t) => {
          const full = t.players.length >= t.maxPlayers;
          const label = t.seated ? "Reprendre ma place" : t.started ? "En cours" : full ? "Pleine" : "Rejoindre";
          return (
            <li key={t.id} className="row" data-testid="table-en-ligne">
              <span title={t.players.map((p) => `${p.name}${p.connected ? "" : " (absent)"}`).join(", ")}>
                <strong>{t.mine ? "Ma table" : t.creatorName}</strong> · {GAME_MODES[t.mode as GameModeType]?.label ?? t.mode} ·{" "}
                {t.players.length}/{t.maxPlayers} joueurs · {t.started ? "partie en cours" : "salon ouvert"}
                {t.maxBracket !== undefined && ` · tranche ${t.maxBracket} max`}
              </span>
              <span className="row">
                {t.started && !t.seated && (
                  <button
                    data-testid="regarder"
                    disabled={busy || !!versionProblem}
                    title="Regarder la partie sans jouer : tu vois la table et le journal, jamais les mains ni les bibliothèques."
                    onClick={() => void watch(t.id)}
                  >
                    👁 Regarder{t.spectators ? ` (${t.spectators})` : ""}
                  </button>
                )}
                <button disabled={busy || !!versionProblem || (!t.seated && (t.started || full))} onClick={() => void enter(t.id)}>
                  {label}
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      {!versionProblem && !mine && autreType && (
        <p className="hint" data-testid="table-autre-espace">
          Tu as déjà une table ouverte {campagne ? "en Partie libre" : "en Campagne"} : retourne-y, ou attends sa fermeture (quelques minutes après le départ du dernier joueur).
        </p>
      )}
      {data && (
        <div className="row">
          <button
            className="hp-lancer"
            data-testid="creer-table"
            disabled={busy || !!versionProblem || (!mine && !!autreType) || (!mine && (!!maintenance || data.tables.filter((t) => !t.finished).length >= data.max))}
            title={mine ? "Tu as déjà une table ouverte" : undefined}
            onClick={() => void create()}
          >
            {mine ? "Retourner à ma table" : campagne ? "Créer une partie de Campagne" : "Créer une table en ligne"}
          </button>
          <span className="hint">
            {data.tables.filter((t) => !t.finished).length}/{data.max} tables ouvertes sur le serveur
          </span>
        </div>
      )}
    </div>
  );
}

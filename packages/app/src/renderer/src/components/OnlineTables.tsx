import { useCallback, useEffect, useState } from "react";
import { GAME_MODES, type GameModeType, type OnlineTable } from "@magic-trims/core";
import type { Community } from "../community";
import { session } from "../session";

const REFRESH_MS = 10_000;

/**
 * Tables en ligne du groupe (serveur maison) : créer sa table, rejoindre celle d'un ami, reprendre sa place
 * (même depuis un autre PC : la place suit le membre). On y entre avec le jeton du groupe, sans code.
 * Le bloc n'apparaît que si le serveur du groupe héberge des tables (le serveur Cloudflare d'essai n'en a
 * pas : réponse 404) ; le jeu par code et le réseau local restent plus bas, pour le hors ligne.
 */
export function OnlineTables(props: { community: Community }) {
  const settings = props.community.settings;
  const [data, setData] = useState<{ max: number; tables: OnlineTable[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (!settings || !window.magic) return;
    void window.magic.central.listTables(settings).then((r) => {
      if (r.ok) {
        setData(r.value);
        setError(null);
        setUnavailable(false);
      } else if (r.status === 404) setUnavailable(true);
      else setError(r.error);
    });
  }, [settings]);

  useEffect(() => {
    load();
    const timer = window.setInterval(load, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  if (!settings || unavailable) return null;

  const mine = data?.tables.find((t) => t.mine && !t.finished);
  const enter = async (id: string) => {
    setBusy(true);
    try {
      await session.joinOnlineTable(id);
    } finally {
      setBusy(false);
    }
  };
  const create = async () => {
    if (!window.magic) return;
    setBusy(true);
    try {
      const r = await window.magic.central.createTable(settings);
      if (!r.ok) return session.toast(r.error);
      await session.joinOnlineTable(r.value.id);
    } finally {
      setBusy(false);
    }
  };
  const visible = (data?.tables ?? []).filter((t) => !t.finished);

  return (
    <div className="play-block" data-testid="tables-en-ligne">
      <div className="panel-title">
        <h3>Tables en ligne du groupe</h3>
        <button className="link" onClick={load}>
          Actualiser
        </button>
      </div>
      {error && <p className="hint">Liste indisponible ({error}).</p>}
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
              </span>
              <button disabled={busy || (!t.seated && (t.started || full))} onClick={() => void enter(t.id)}>
                {label}
              </button>
            </li>
          );
        })}
      </ul>
      {data && (
        <div className="row">
          <button
            disabled={busy || (!mine && data.tables.filter((t) => !t.finished).length >= data.max)}
            title={mine ? "Tu as déjà une table ouverte" : undefined}
            onClick={() => void create()}
          >
            {mine ? "Retourner à ma table" : "Créer une table en ligne"}
          </button>
          <span className="hint">
            {data.tables.filter((t) => !t.finished).length}/{data.max} tables ouvertes sur le serveur
          </span>
        </div>
      )}
    </div>
  );
}

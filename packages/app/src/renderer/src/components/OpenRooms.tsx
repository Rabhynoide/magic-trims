import { useCallback, useEffect, useState } from "react";
import { GAME_MODES, type GameModeType, type OpenRoom } from "@magic-trims/core";
import type { Community } from "../community";
import { session } from "../session";

const REFRESH_MS = 10_000;

/**
 * Parties ouvertes du groupe : salles d'attente déclarées au serveur central
 * par leur hôte. Rejoindre = utiliser leur code, sans le taper. Tout reste
 * facultatif : sans groupe ou si le serveur ne répond pas, rien ne s'affiche
 * ou un message discret, et le code reste utilisable.
 */
export function OpenRooms(props: { community: Community; playerName: string }) {
  const settings = props.community.settings;
  const [rooms, setRooms] = useState<OpenRoom[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);

  const load = useCallback(() => {
    if (!settings || !window.magic) return;
    void window.magic.central.listRooms(settings).then((r) => {
      if (r.ok) {
        setRooms(r.value);
        setError(null);
      } else setError(r.error);
    });
  }, [settings]);

  useEffect(() => {
    load();
    const timer = window.setInterval(load, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  if (!settings) return null;

  const join = async (room: OpenRoom) => {
    setConnecting(true);
    try {
      await session.joinWithCode(props.playerName, room.code);
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div className="play-block" data-testid="parties-ouvertes">
      <div className="panel-title">
        <h3>Parties ouvertes du groupe</h3>
        <button className="link" onClick={load}>
          Actualiser
        </button>
      </div>
      {error && <p className="hint">Liste indisponible ({error}). Tu peux toujours rejoindre avec un code.</p>}
      {!error && rooms?.length === 0 && <p className="hint">Aucune partie ouverte pour le moment.</p>}
      <ul className="open-rooms">
        {(rooms ?? []).map((room) => {
          const full = room.players >= room.maxPlayers;
          const mine = room.hostId === settings.member.id;
          return (
            <li key={room.hostId} className="row">
              <span>
                <strong>{room.hostName}</strong> · {GAME_MODES[room.mode as GameModeType]?.label ?? room.mode} · {room.players}/
                {room.maxPlayers} joueurs
              </span>
              <button
                disabled={!props.playerName || connecting || full || mine}
                title={mine ? "C'est ta propre salle" : full ? "Salle pleine" : `Via ${room.kind}`}
                onClick={() => void join(room)}
              >
                {full ? "Pleine" : "Rejoindre"}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

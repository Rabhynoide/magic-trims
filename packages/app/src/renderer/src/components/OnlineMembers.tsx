import { useCallback, useEffect, useRef, useState } from "react";
import { session } from "../session";
import type { MemberPresence, OnlineMember } from "@magic-trims/core";
import type { Community } from "../community";

const BEAT_MS = 20_000;
/** Sans souris ni clavier depuis ce délai, le membre apparaît « absent » aux autres. */
const IDLE_MS = 5 * 60_000;

const LABELS: Record<MemberPresence, string> = {
  "en-partie": "en partie",
  "en-ligne": "en ligne",
  absent: "absent",
  "hors-ligne": "hors ligne",
};
const DOTS: Record<MemberPresence, string> = { "en-partie": "🟣", "en-ligne": "🟢", absent: "🟠", "hors-ligne": "⚪" };
const ORDER: MemberPresence[] = ["en-partie", "en-ligne", "absent", "hors-ligne"];

/**
 * Membres du groupe et leur état (en ligne, absent, en partie, hors ligne). L'appli signale sa présence toute
 * seule toutes les 20 s ; si le serveur est injoignable ou n'a pas cette fonction (404), le bloc disparaît ou
 * se tait, sans gêner le jeu. `mesTables` : tables où le joueur a sa place (il la reprend, il ne regarde pas).
 */
export function OnlineMembers(props: { community: Community; mesTables?: readonly string[] }) {
  const settings = props.community.settings;
  const [members, setMembers] = useState<OnlineMember[] | null>(null);
  const lastInput = useRef(Date.now());

  const beat = useCallback(() => {
    if (!settings || !window.magic) return;
    const active = Date.now() - lastInput.current < IDLE_MS && !document.hidden;
    void window.magic.central.heartbeatMembers(settings, active).then((r) => {
      if (r.ok) setMembers(r.value.members);
      else if (r.status === 404) setMembers(null);
    });
  }, [settings]);

  useEffect(() => {
    const touch = () => {
      lastInput.current = Date.now();
    };
    window.addEventListener("mousemove", touch);
    window.addEventListener("keydown", touch);
    window.addEventListener("pointerdown", touch);
    beat();
    const timer = window.setInterval(beat, BEAT_MS);
    return () => {
      window.removeEventListener("mousemove", touch);
      window.removeEventListener("keydown", touch);
      window.removeEventListener("pointerdown", touch);
      window.clearInterval(timer);
    };
  }, [beat]);

  if (!settings || !members) return null;
  const sorted = [...members].sort((a, b) => ORDER.indexOf(a.presence) - ORDER.indexOf(b.presence) || a.name.localeCompare(b.name));
  const online = members.filter((m) => m.presence !== "hors-ligne").length;

  return (
    <div className="play-block" data-testid="membres-en-ligne">
      <div className="panel-title">
        <h3>Membres du groupe</h3>
        <span className="hint">
          {online}/{members.length} en ligne
        </span>
      </div>
      <ul className="open-rooms">
        {sorted.map((m) => (
          <li key={m.name} className="row" data-testid="membre">
            <span>
              {DOTS[m.presence]} <strong>{m.name}</strong>
              {m.me && " (toi)"} · {LABELS[m.presence]}
              {m.table && !m.table.started && " · au salon"}
            </span>
            {m.table?.started && !m.me && !props.mesTables?.includes(m.table.id) && (
              <button
                data-testid="regarder-membre"
                title={`Regarder la partie de ${m.name} (sans jouer, sans voir les mains)`}
                onClick={() => void session.spectateOnlineTable(m.table!.id)}
              >
                👁 Regarder
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

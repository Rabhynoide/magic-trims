import { de } from "../francais";
import { useCallback, useEffect, useRef, useState } from "react";
import { session } from "../session";
import type { MemberPresence, OnlineMember } from "@magic-trims/core";
import type { Community } from "../community";
import { useEchap } from "./useEchap";

const BEAT_MS = 20_000;
/** Sans souris ni clavier depuis ce délai, le membre apparaît « absent » aux autres. */
const IDLE_MS = 5 * 60_000;

const LABELS: Record<MemberPresence, string> = {
  "en-partie": "en partie",
  "en-ligne": "en ligne",
  absent: "absent",
  "hors-ligne": "hors ligne",
};
const ORDER: MemberPresence[] = ["en-partie", "en-ligne", "absent", "hors-ligne"];

/**
 * Amis (membres du groupe) en menu déroulant du bandeau, avec le nombre d'amis en ligne quand il est replié.
 * L'appli signale sa présence toute seule toutes les 20 s, menu ouvert ou non ; si le serveur est injoignable
 * ou n'a pas cette fonction (404), le menu disparaît ou se tait, sans gêner le jeu. `mesTables` : tables où
 * le joueur a sa place (il la reprend, il ne regarde pas).
 */
export function OnlineMembers(props: { community: Community; mesTables?: readonly string[] }) {
  const settings = props.community.status === "ok" ? props.community.settings : null;
  const [members, setMembers] = useState<OnlineMember[] | null>(null);
  const [ouvert, setOuvert] = useState(false);
  const boite = useRef<HTMLDivElement>(null);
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

  useEchap(() => setOuvert(false), ouvert);
  // Un clic ailleurs replie le menu.
  useEffect(() => {
    if (!ouvert) return;
    const ailleurs = (e: PointerEvent) => {
      if (!boite.current?.contains(e.target as Node)) setOuvert(false);
    };
    window.addEventListener("pointerdown", ailleurs);
    return () => window.removeEventListener("pointerdown", ailleurs);
  }, [ouvert]);

  if (!settings || !members) return null;
  const amis = members.filter((m) => !m.me).sort((a, b) => ORDER.indexOf(a.presence) - ORDER.indexOf(b.presence) || a.name.localeCompare(b.name));
  const enLigne = amis.filter((m) => m.presence !== "hors-ligne").length;

  return (
    <div className="hp-amis" ref={boite} data-testid="membres-en-ligne">
      <button className="hp-amis-bouton" data-testid="amis-bouton" aria-expanded={ouvert} title="Amis en ligne" aria-label={`Amis en ligne : ${enLigne}`} onClick={() => setOuvert((o) => !o)}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="9" cy="8" r="4" />
          <path d="M1.5 20c0-4.200 3.300-6.500 7.500-6.500s7.500 2.300 7.500 6.500z" />
          <circle cx="17.500" cy="9" r="3" />
          <path d="M18 20h4.500c0-3.600-1.900-5.800-5-6 1.200 1.600.5 3.500.5 6z" />
        </svg>
        <span className="hp-compteur">{enLigne}</span>
        <span aria-hidden="true">{ouvert ? "▴" : "▾"}</span>
      </button>
      <div className="hp-amis-liste" hidden={!ouvert}>
        <div className="hp-amis-titre">
          <strong>Amis</strong>
          <span>
            {enLigne} en ligne sur {amis.length}
          </span>
        </div>
        {amis.length === 0 && <p className="hint">Personne d'autre dans le groupe pour l'instant.</p>}
        <ul>
          {amis.map((m) => {
            const maTable = !!m.table && !!props.mesTables?.includes(m.table.id);
            return (
              <li key={m.name} data-testid="membre">
                <span className={`hp-point ${m.presence}`} aria-hidden="true" />
                <span className="hp-ami">
                  <strong>{m.name}</strong>
                  <span>
                    {" "}
                    · {LABELS[m.presence]}
                    {m.table && !m.table.started && " · au salon"}
                  </span>
                </span>
                {m.table?.started && !maTable && (
                  <button data-testid="regarder-membre" title={`Regarder la partie ${de(m.name)} (sans jouer, sans voir les mains)`} onClick={() => void session.spectateOnlineTable(m.table!.id)}>
                    Regarder
                  </button>
                )}
                {m.table && !m.table.started && !maTable && (
                  <button data-testid="rejoindre-membre" onClick={() => void session.joinOnlineTable(m.table!.id)}>
                    Rejoindre
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

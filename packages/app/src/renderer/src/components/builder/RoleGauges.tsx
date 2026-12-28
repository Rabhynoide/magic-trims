import { CARD_ROLES, type CardRole } from "@magic-trims/core";

/** Au-delà, la barre est pleine (les terrains se comptent sur une autre échelle). */
const scaleOf = (role: CardRole) => (role === "land" ? 45 : 18);

/**
 * Cartes par rôle en jauges, avec la zone des repères habituels d'un deck Commander. `onPick` : la jauge est un
 * bouton (chercher des cartes de ce rôle).
 */
export function RoleGauges(props: {
  counts: Record<CardRole, number>;
  testid: "piste" | "role" | "jauge";
  /** Seulement les rôles présents ou qui ont un repère. */
  utiles?: boolean;
  onPick?: (role: CardRole) => void;
}) {
  const roles = CARD_ROLES.filter((r) => !props.utiles || props.counts[r.id] > 0 || r.range);
  return (
    <div className="ed-jauges">
      {roles.map((r) => {
        const n = props.counts[r.id];
        const max = scaleOf(r.id);
        const low = r.range !== null && n < r.range[0];
        const content = (
          <>
            <span>
              {r.label}
              {r.range && <span className="hint"> {r.range[0]} à {r.range[1]}</span>}
            </span>
            <b>{n}</b>
            <span className="ed-barre">
              {r.range && <i className="zone" style={{ left: `${(r.range[0] / max) * 100}%`, width: `${((r.range[1] - r.range[0]) / max) * 100}%` }} />}
              <i className="valeur" style={{ width: `${Math.min(100, (n / max) * 100)}%` }} />
            </span>
          </>
        );
        const common = {
          className: `ed-jauge ${low ? "low" : ""}`,
          "data-testid": `${props.testid}-${r.id}`,
          "data-count": n,
          title: r.range ? `Repère habituel : ${r.range[0]} à ${r.range[1]}` : "Pas de repère",
        };
        return props.onPick ? (
          <button key={r.id} {...common} onClick={() => props.onPick!(r.id)}>
            {content}
          </button>
        ) : (
          <div key={r.id} {...common}>
            {content}
          </div>
        );
      })}
    </div>
  );
}

import { useMemo, useState, useSyncExternalStore } from "react";
import { MIN_SCHEME_DECK, schemeDeckProblem, type CardData } from "@magic-trims/core";
import { supportOf } from "../cards";
import { localizer } from "../localization";
import { Modal } from "./Modal";

/**
 * Archenemy (904.13d) : choisir sa pioche de machinations carte par carte, parmi toutes celles de Scryfall.
 * Les machinations gérées entièrement par le moteur viennent d'abord ; « Au hasard » complète jusqu'à 20.
 */
export function SchemePicker(props: { all: CardData[]; initial: string[]; onClose: () => void; onConfirm: (schemes: CardData[]) => void }) {
  useSyncExternalStore(localizer.subscribe, () => localizer.version);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(props.initial));
  const [filter, setFilter] = useState("");
  const sorted = useMemo(() => {
    const rank = (c: CardData) => (supportOf(c).level === "full" ? 0 : 1);
    return [...props.all].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  }, [props.all]);
  const shown = sorted.filter((c) => {
    const f = filter.trim().toLowerCase();
    return !f || c.name.toLowerCase().includes(f) || localizer.card(c).name.toLowerCase().includes(f);
  });
  const picked = sorted.filter((c) => chosen.has(c.name));
  const problem = schemeDeckProblem(picked);
  const toggle = (name: string) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  const fillRandom = () => {
    const next = new Set(chosen);
    const pool = sorted.filter((c) => !next.has(c.name) && supportOf(c).level === "full");
    while (next.size < 20 && pool.length > 0) next.add(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]!.name);
    setChosen(next);
  };

  return (
    <Modal title="Choisir mes machinations" onClose={props.onClose} wide>
      <div className="row">
        <input data-testid="machinations-filtre" placeholder="Chercher une machination" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <button onClick={fillRandom} title="Ajoute au hasard des machinations gérées entièrement, jusqu'à 20">
          Compléter au hasard
        </button>
        <button onClick={() => setChosen(new Set())}>Tout retirer</button>
      </div>
      <p className="hint">
        {picked.length} choisie{picked.length > 1 ? "s" : ""} (au moins {MIN_SCHEME_DECK}, toutes différentes). Une machination marquée « partielle » a des effets que le moteur n'applique pas encore.
      </p>
      <ul className="scheme-list" data-testid="machinations-liste">
        {shown.map((c) => {
          const local = localizer.card(c);
          const full = supportOf(c).level === "full";
          return (
            <li key={c.name} className={chosen.has(c.name) ? "selected" : ""}>
              <label title={local.oracleText}>
                <input type="checkbox" checked={chosen.has(c.name)} onChange={() => toggle(c.name)} />
                <span className="scheme-name">{local.name}</span>
                {/\bOngoing\b/.test(c.typeLine) && <span className="badge">Permanente</span>}
                {!full && <span className="badge badge-warn">Partielle</span>}
              </label>
            </li>
          );
        })}
      </ul>
      {problem && picked.length > 0 && <p className="issue issue-warning">{problem}</p>}
      <div className="row">
        <button className="primary" disabled={!!problem} onClick={() => props.onConfirm(picked)} data-testid="machinations-valider">
          Valider ma pioche ({picked.length})
        </button>
      </div>
    </Modal>
  );
}

import { useMemo, useState } from "react";
import { allCategories, CARD_ROLES, cardRoles, cardTypeGroup, CARD_TYPE_GROUPS, drawChance, MANA_COLORS, producedColors, type BuilderDeck, type BuilderEntry } from "@magic-trims/core";

const COLOR_LABEL = { W: "blanches", U: "bleues", B: "noires", R: "rouges", G: "vertes" } as const;
const TURNS = [0, 1, 2, 3, 4, 5, 6, 8, 10];

/** Chances de piocher une sorte de carte au fil des tours. */
export function ChancePanel(props: { deck: BuilderDeck }) {
  const [what, setWhat] = useState("role:land");
  const main = useMemo(() => props.deck.entries.filter((e) => e.zone === "main"), [props.deck.entries]);
  const options = useMemo(() => {
    const all: { group: string; id: string; label: string; test: (e: BuilderEntry) => boolean }[] = [
      ...CARD_ROLES.map((r) => ({ group: "Rôles", id: `role:${r.id}`, label: r.label, test: (e: BuilderEntry) => cardRoles(e.card).includes(r.id) })),
      ...MANA_COLORS.map((c) => ({ group: "Sources de mana", id: `mana:${c}`, label: `Sources ${COLOR_LABEL[c]}`, test: (e: BuilderEntry) => producedColors(e.card).includes(c) })),
      ...CARD_TYPE_GROUPS.filter((g) => g.id !== "land").map((g) => ({ group: "Types", id: `type:${g.id}`, label: g.label, test: (e: BuilderEntry) => cardTypeGroup(e.card.typeLine) === g.id })),
      ...allCategories(props.deck).map((c) => ({ group: "Mes catégories", id: `cat:${c}`, label: c, test: (e: BuilderEntry) => e.categories.includes(c) })),
    ];
    return all.map((o) => ({ ...o, hits: main.reduce((n, e) => (o.test(e) ? n + e.quantity : n), 0) })).filter((o) => o.hits > 0);
  }, [main, props.deck]);
  const size = main.reduce((n, e) => n + e.quantity, 0);
  const chosen = options.find((o) => o.id === what) ?? options[0];
  if (size < 7 || !chosen) return null;
  const percent = (p: number) => `${Math.round(p * 100)} %`;
  return (
    <div className="deck-stats">
      <h3>Chances de pioche</h3>
      <select value={chosen.id} data-testid="chances-quoi" onChange={(e) => setWhat(e.target.value)}>
        {[...new Set(options.map((o) => o.group))].map((g) => (
          <optgroup key={g} label={g}>
            {options.filter((o) => o.group === g).map((o) => (
              <option key={o.id} value={o.id}>
                {o.label} ({o.hits})
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <table className="deck-colors-table" data-testid="chances">
        <thead>
          <tr>
            <th>Au moins</th>
            {TURNS.map((t) => (
              <th key={t}>{t === 0 ? "Main" : `Tour ${t}`}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[1, 2, 3, 4].map((wanted) => (
            <tr key={wanted}>
              <td>{wanted}</td>
              {TURNS.map((t) => (
                <td key={t}>{percent(drawChance(size, chosen.hits, 7 + t, wanted))}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">Main de 7 cartes puis une carte par tour, sans mulligan ni pioche supplémentaire.</p>
    </div>
  );
}

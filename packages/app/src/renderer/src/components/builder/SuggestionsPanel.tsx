import { useEffect, useMemo, useState } from "react";
import {
  CARD_ROLES,
  deckCombos,
  deckThemes,
  roleCounts,
  type BuilderDeck,
  type BuilderZone,
  type CardData,
  type CardRole,
  type ComboHint,
} from "@magic-trims/core";
import { CardImageTile, SupportBadge, useSupports } from "./common";

/** Combos à une carte près montrés au plus. */
const MAX_NEAR = 24;

/** Pistes pour compléter le deck : rôles à renforcer, thèmes du commandant, combos. Les résultats s'affichent dans la recherche. */
export function SuggestionsPanel(props: {
  deck: BuilderDeck;
  identity: string[] | null;
  onSearch: (preset: { role?: CardRole; text?: string }) => void;
  onAdd: (card: CardData, zone: BuilderZone) => void;
}) {
  const { deck, identity } = props;
  const played = useMemo(() => deck.entries.filter((e) => e.zone !== "maybe"), [deck.entries]);
  const counts = useMemo(() => roleCounts(played), [played]);
  const themes = useMemo(() => deckThemes(deck), [deck]);
  const combos = useMemo(() => deckCombos(played.map((e) => e.card)), [played]);
  const complete = combos.filter((c) => c.missing === null);
  const near = useNearCombos(combos, identity);
  const supportFor = useSupports(near.cards);

  if (identity === null) return <p className="hint">Choisis d'abord un commandant : les suggestions dépendent de ses couleurs et de ses capacités.</p>;
  return (
    <div className="deck-stats" data-testid="suggestions">
      <h3>Renforcer un rôle</h3>
      <p className="hint">Un clic montre à gauche les cartes les plus jouées pour ce rôle dans tes couleurs.</p>
      <div className="builder-chips">
        {CARD_ROLES.map((r) => {
          const low = r.range !== null && counts[r.id] < r.range[0];
          return (
            <button key={r.id} className={`chip ${low ? "low" : ""}`} data-testid={`piste-${r.id}`} title={r.range ? `Repère habituel : ${r.range[0]} à ${r.range[1]}` : undefined} onClick={() => props.onSearch({ role: r.id })}>
              {r.label} : {counts[r.id]}
              {low ? ` (repère ${r.range![0]})` : ""}
            </button>
          );
        })}
      </div>
      {themes.length > 0 && (
        <>
          <h3>Thèmes de ton deck</h3>
          <div className="builder-chips">
            {themes.map((t) => (
              <button key={t.id} className="chip" data-testid={`theme-${t.id}`} onClick={() => props.onSearch({ text: t.query })}>
                {t.label}
              </button>
            ))}
          </div>
        </>
      )}
      <h3>Combos dans le deck ({complete.length})</h3>
      {complete.length === 0 ? (
        <p className="hint">Aucun combo connu de 2 ou 3 cartes.</p>
      ) : (
        <ul data-testid="combos-complets">
          {complete.map((c) => (
            <li key={c.cards.join()}>
              {c.cards.join(" + ")} <span className="hint">(tranche {c.bracket})</span>
            </li>
          ))}
        </ul>
      )}
      <h3>Combos à une carte près</h3>
      {near.busy ? (
        <p className="hint">Recherche des cartes…</p>
      ) : near.cards.length === 0 ? (
        <p className="hint">Aucun dans tes couleurs.</p>
      ) : (
        <div className="deck-cards-grid builder-near" data-testid="combos-proches">
          {near.cards.map((card) => (
            <div key={card.id}>
              <CardImageTile card={card} className="clickable" title="Clic : ajouter au deck" onClick={() => props.onAdd(card, "main")}>
                <SupportBadge support={supportFor(card)} onlyGaps />
              </CardImageTile>
              {near.combosOf(card).slice(0, 2).map((c) => (
                <div key={c.cards.join()} className="hint">
                  avec {c.cards.filter((n) => n !== c.missing).join(" + ")} (tranche {c.bracket})
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      <p className="hint">Combos : Commander Spellbook (2 ou 3 cartes). Un combo complet peut faire monter la tranche du deck.</p>
    </div>
  );
}

/** Cherche les cartes qui manquent aux combos presque complets, et garde celles que le deck peut jouer. */
function useNearCombos(combos: ComboHint[], identity: string[] | null) {
  const byCard = useMemo(() => {
    const m = new Map<string, ComboHint[]>();
    for (const c of combos) if (c.missing) m.set(c.missing, [...(m.get(c.missing) ?? []), c]);
    return m;
  }, [combos]);
  // Les cartes qui complètent le plus de combos d'abord ; deux fois trop, car certaines sont hors couleurs.
  const names = useMemo(() => [...byCard].sort((a, b) => b[1].length - a[1].length).slice(0, 72).map(([n]) => n), [byCard]);
  const key = names.join("|");
  const [found, setFound] = useState<{ key: string; cards: CardData[] }>({ key: "", cards: [] });
  useEffect(() => {
    if (!key) return setFound({ key, cards: [] });
    let alive = true;
    window.magic?.resolveCards(names.map((n) => `1 ${n}`)).then(
      (cards) => alive && setFound({ key, cards: cards.filter((c): c is CardData => c !== null) }),
      () => alive && setFound({ key, cards: [] }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const cards = useMemo(
    () => found.cards.filter((c) => c.commanderLegality === "legal" && c.colorIdentity.every((x) => identity?.includes(x))).slice(0, MAX_NEAR),
    [found, identity],
  );
  return { cards, busy: found.key !== key, combosOf: (card: CardData) => byCard.get(card.name) ?? byCard.get(card.name.split(" // ")[0]!) ?? [] };
}

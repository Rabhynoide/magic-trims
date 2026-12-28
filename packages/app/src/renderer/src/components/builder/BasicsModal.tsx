import { texteErreur } from "../../erreurs";
import { useState } from "react";
import { BASIC_LANDS, basicCounts, basicsProposed, basicsToFill, splitBasics, type BuilderDeck, type CardData, type ManaColor } from "@magic-trims/core";
import { session } from "../../session";
import { ManaText } from "../ManaText";
import { Modal } from "../Modal";

type Counts = Record<ManaColor | "C", number>;
const COLORS = Object.keys(BASIC_LANDS) as (ManaColor | "C")[];
const sum = (c: Counts) => COLORS.reduce((n, x) => n + c[x], 0);

/** Choisir d'un coup les terrains de base, répartis selon les coûts du deck. */
export function BasicsModal(props: { deck: BuilderDeck; onApply: (lands: { card: CardData; quantity: number }[]) => void; onClose: () => void }) {
  const fill = basicsToFill(props.deck);
  const [counts, setCounts] = useState<Counts>(() => {
    const now = basicCounts(props.deck);
    return sum(now) > 0 ? now : splitBasics(props.deck, basicsProposed(props.deck));
  });
  const [busy, setBusy] = useState(false);
  // Les couleurs du deck, et celles dont il a déjà des terrains.
  const usable = splitBasics(props.deck, COLORS.length);
  const colors = COLORS.filter((c) => usable[c] > 0 || counts[c] > 0);
  const apply = async () => {
    const wanted = COLORS.filter((c) => counts[c] > 0);
    setBusy(true);
    try {
      const cards = wanted.length > 0 ? await window.magic!.resolveCards(wanted.map((c) => `1 ${BASIC_LANDS[c]}`)) : [];
      if (cards.some((c) => !c)) throw new Error("terrains introuvables");
      props.onApply(wanted.map((c, i) => ({ card: cards[i]!, quantity: counts[c] })));
    } catch (err) {
      session.toast(`Terrains de base indisponibles : ${texteErreur(err)}`);
      setBusy(false);
    }
  };
  return (
    <Modal title="Terrains de base" onClose={props.onClose}>
      <div className="builder-basics">
        {colors.map((c) => (
          <label key={c}>
            <ManaText text={`{${c}}`} />
            <input type="number" min={0} max={99} value={counts[c]} data-testid={`base-${c}`} onChange={(e) => setCounts({ ...counts, [c]: Math.min(99, Math.max(0, Math.floor(Number(e.target.value)) || 0)) })} />
          </label>
        ))}
      </div>
      <p className="hint">
        {sum(counts)} terrain{sum(counts) > 1 ? "s" : ""} de base ; il en faut {fill} pour arriver à 100 cartes.
      </p>
      <div className="row">
        <button data-testid="repartir-bases" onClick={() => setCounts(splitBasics(props.deck, fill))}>
          Compléter à 100 selon les coûts
        </button>
        <button className="primary" data-testid="appliquer-bases" disabled={busy} onClick={() => void apply()}>
          Appliquer
        </button>
      </div>
    </Modal>
  );
}

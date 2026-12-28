import { de } from "../../francais";
import { texteErreur } from "../../erreurs";
import { useEffect, useState } from "react";
import type { CardData } from "@magic-trims/core";
import { dataImage } from "../../cards";
import { localizer } from "../../localization";
import { Modal } from "../Modal";
import { shownName } from "./common";

const STEP = 60;

/** Choisir l'édition (donc l'illustration) d'une carte du deck. */
export function PrintingModal(props: { card: CardData; onPick: (card: CardData) => void; onClose: () => void }) {
  const [prints, setPrints] = useState<CardData[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(STEP);
  useEffect(() => {
    let alive = true;
    window.magic?.cardPrints(props.card.oracleId).then(
      (p) => alive && setPrints(p),
      (e) => alive && setError(texteErreur(e)),
    );
    return () => {
      alive = false;
    };
  }, [props.card.oracleId]);
  return (
    <Modal title={`Édition ${de(shownName(props.card))}`} onClose={props.onClose} wide>
      {localizer.lang !== "en" && <p className="hint">Si une édition n'existe pas dans ta langue, le jeu montre l'image d'une autre édition traduite.</p>}
      {error ? (
        <p className="hint">Éditions indisponibles : {error}</p>
      ) : !prints ? (
        <p className="hint">Recherche des éditions…</p>
      ) : (
        <>
          <div className="deck-cards-grid" data-testid="editions">
            {prints.slice(0, shown).map((p) => (
              <button key={p.id} className={`builder-print ${p.id === props.card.id ? "current" : ""}`} data-testid="edition" data-set={p.set} onClick={() => props.onPick(p)}>
                {dataImage(p) ? <img src={dataImage(p)!} alt="" loading="lazy" /> : null}
                <span>
                  {p.set.toUpperCase()} · {p.collectorNumber}
                </span>
              </button>
            ))}
          </div>
          {prints.length > shown && (
            <button className="builder-more" onClick={() => setShown((n) => n + STEP)}>
              Afficher plus d'éditions ({prints.length - shown})
            </button>
          )}
        </>
      )}
    </Modal>
  );
}

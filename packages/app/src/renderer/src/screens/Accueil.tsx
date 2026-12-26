import { useState } from "react";
import { Home } from "./Home";
import { Campagne } from "./Campagne";
import { espaceMemorise, memoriserEspace, type Espace } from "../espaces";

/** Accueil de l'appli : choix de l'espace. Les deux espaces gardent leur état en changeant d'onglet. */
export function Accueil() {
  const [espace, setEspace] = useState<Espace>(espaceMemorise);
  const choisir = (e: Espace) => {
    setEspace(e);
    memoriserEspace(e);
  };
  return (
    <>
      <nav className="deck-tabs espaces" role="tablist" aria-label="Espace de jeu">
        <button role="tab" data-testid="espace-libre" aria-selected={espace === "libre"} className={`deck-tab ${espace === "libre" ? "active" : ""}`} onClick={() => choisir("libre")}>
          Partie libre
        </button>
        <button role="tab" data-testid="espace-campagne" aria-selected={espace === "campagne"} className={`deck-tab ${espace === "campagne" ? "active" : ""}`} onClick={() => choisir("campagne")}>
          Campagne
        </button>
      </nav>
      <div style={{ display: espace === "libre" ? "contents" : "none" }}>
        <Home />
      </div>
      {espace === "campagne" && <Campagne />}
    </>
  );
}

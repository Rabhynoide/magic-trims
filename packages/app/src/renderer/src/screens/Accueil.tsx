import { useState } from "react";
import { Home } from "./Home";
import { Campagne } from "./Campagne";
import { campagneVisible, espaceMemorise, memoriserEspace, type Espace } from "../espaces";

/**
 * Accueil de l'appli : choix de l'espace. Si la Campagne est cachée, c'est exactement l'ancien accueil
 * (Partie libre), sans sélecteur. Les deux espaces restent montés pour garder leur état en changeant d'onglet.
 */
export function Accueil() {
  const visible = campagneVisible();
  const [espace, setEspace] = useState<Espace>(espaceMemorise);
  if (!visible) return <Home />;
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

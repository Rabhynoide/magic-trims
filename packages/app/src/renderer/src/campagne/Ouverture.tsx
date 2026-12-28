import { useMemo, useState, useSyncExternalStore } from "react";
import type { ResultatAchat } from "@magic-trims/core";
import { animationPrefs } from "../animations";
import { nomAffiche, useEditions, useLangueCartes } from "./cartes-edition";
import { useEchap } from "../components/useEchap";
import { carteOuverte } from "./logique";
import type { Demande } from "./operations";
import { Tuile } from "./Tuile";

const DELAI_CARTE_MS = 160;

function titre(r: ResultatAchat, d: Demande | null): string {
  if (r.type === "depart") return "Ton préconstruit de départ";
  if (r.type === "booster") return d?.type === "booster" && d.edition ? "Booster ouvert" : "Booster au hasard ouvert";
  if (r.type === "preconstruit") return "Préconstruit acheté";
  return "Carte achetée";
}

/** Ouverture d'un booster (ou d'un autre achat) : les nouvelles cartes sont marquées, les doublons rendent des pièces. */
export function Ouverture(props: { resultat: ResultatAchat; demande: Demande | null; noms: Map<string, string>; onFermer(): void }) {
  const r = props.resultat;
  useLangueCartes();
  useEchap(props.onFermer);
  const niveau = useSyncExternalStore(animationPrefs.subscribe, animationPrefs.getLevel);
  const codes = useMemo(() => [...new Set(r.cartes.map((c) => c.edition.toLowerCase()))], [r]);
  const { cartes } = useEditions(codes);
  const [tout, setTout] = useState(niveau !== "full");
  const nouvelles = r.cartes.filter((c) => c.nouvelle).length;
  const seule = r.type === "carte" ? r.cartes[0] : undefined;
  const source = seule
    ? `${nomAffiche(carteOuverte(cartes, seule), seule.nom)} (${seule.edition.toUpperCase()} ${seule.numero})`
    : props.noms.get(r.source) ?? props.noms.get(r.source.toLowerCase()) ?? r.source;
  // Animation « révélation » seulement au niveau complet ; sinon tout est affiché d'un coup.
  const anime = niveau === "full" && !tout;
  return (
    <div className="camp-ouverture" role="dialog" aria-label={titre(r, props.demande)} data-testid="ouverture">
      <div className="camp-ouverture-corps">
        <header className="camp-ouverture-entete">
          <h2>{titre(r, props.demande)}</h2>
          <p className="hint">
            {source}
            {r.rejoue ? " · achat déjà traité : rien n'a été débité une seconde fois" : ""}
          </p>
        </header>
        <div className="camp-grille" data-testid="ouverture-cartes">
          {r.cartes.map((c, i) => (
            <Tuile
              key={`${c.edition}/${c.numero}/${i}`}
              data={carteOuverte(cartes, c)}
              nom={c.nom}
              rarete={c.rarete}
              nouveau={c.nouvelle}
              pieces={c.pieces}
              delai={anime ? i * DELAI_CARTE_MS : undefined}
              testid="carte-ouverte"
              zoomable
            />
          ))}
        </div>
        <footer className="camp-ouverture-pied">
          <span data-testid="ouverture-bilan">
            {nouvelles} nouvelle{nouvelles > 1 ? "s" : ""} carte{nouvelles > 1 ? "s" : ""}
            {r.piecesDoublons > 0 ? ` · doublons : +${r.piecesDoublons} 🪙` : ""}
            {r.prix > 0 ? ` · payé ${r.prix} 🪙` : ""} · solde {r.pieces} 🪙
          </span>
          <span className="spacer" />
          {anime && <button onClick={() => setTout(true)}>Tout révéler</button>}
          <button className="primary" onClick={props.onFermer} data-testid="ouverture-fermer">
            Fermer
          </button>
        </footer>
      </div>
    </div>
  );
}

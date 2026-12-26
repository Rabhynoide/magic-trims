import { useEffect, useState } from "react";
import type { EtatCampagne, LigneClassement } from "@magic-trims/core";
import { niveauConseille, BOT_LEVELS } from "@magic-trims/core";
import type { CentralSettings } from "../storage";
import { messageErreur } from "./useCampagne";

/** Classement Elo du groupe (parties Campagne seulement) et ton propre Elo. */
export function Classement(props: { conn: CentralSettings; etat: EtatCampagne }) {
  const { conn, etat } = props;
  const [lignes, setLignes] = useState<LigneClassement[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [essai, setEssai] = useState(0);
  useEffect(() => {
    let vivant = true;
    setErreur(null);
    void window.magic?.central.campagneClassement(conn).then((r) => {
      if (!vivant) return;
      if (r.ok) setLignes(r.value);
      else setErreur(messageErreur(r));
    });
    return () => {
      vivant = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn.url, conn.token, essai]);
  const conseille = niveauConseille(etat.elo.elo, etat.niveauxBot);
  return (
    <>
      <p className="hint" data-testid="mon-elo">
        Ton Elo : <strong>{etat.elo.elo}</strong>
        {etat.elo.provisoire && " (provisoire : il bouge vite pendant tes 10 premières parties)"} · {etat.elo.parties} partie{etat.elo.parties > 1 ? "s" : ""}, {etat.elo.victoires} victoire{etat.elo.victoires > 1 ? "s" : ""}. Niveau de
        bot conseillé : <strong>{BOT_LEVELS[conseille].label}</strong>.
      </p>
      <p className="hint">
        L'Elo mesure toi et tes decks, sur les parties Campagne seulement. Un abandon compte comme une défaite. Battre un joueur plus fort que toi rapporte plus de pièces.
      </p>
      {erreur && (
        <div className="camp-alerte" role="alert">
          <p>{erreur}</p>
          <button onClick={() => setEssai((n) => n + 1)}>Réessayer</button>
        </div>
      )}
      {!lignes && !erreur && <p className="hint">Chargement du classement…</p>}
      {lignes && (
        <table className="camp-classement" data-testid="classement">
          <thead>
            <tr>
              <th>#</th>
              <th>Joueur</th>
              <th>Elo</th>
              <th>Parties</th>
              <th>Victoires</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((l, i) => (
              <tr key={l.nom} className={l.moi ? "moi" : undefined} data-testid="classement-ligne">
                <td>{i + 1}</td>
                <td>
                  {l.nom}
                  {l.moi && " (toi)"}
                </td>
                <td>
                  {l.elo}
                  {l.provisoire && <span className="hint" title="Provisoire : moins de 10 parties"> ?</span>}
                </td>
                <td>{l.parties}</td>
                <td>{l.victoires}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {lignes && lignes.length <= 1 && <p className="hint">Personne d'autre n'a encore joué de partie Campagne dans ce groupe.</p>}
    </>
  );
}

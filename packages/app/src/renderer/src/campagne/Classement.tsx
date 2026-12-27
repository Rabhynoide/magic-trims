import { useEffect, useState, useSyncExternalStore } from "react";
import type { EtatCampagne, LigneClassement } from "@magic-trims/core";
import { niveauConseille, BOT_LEVELS } from "@magic-trims/core";
import { illustrationDeck } from "../accueil/illustration";
import { localizer } from "../localization";
import type { CentralSettings, SavedDeck } from "../storage";
import { messageErreur } from "./useCampagne";
import "./classement.css";

/** Nombre de parties pendant lesquelles le serveur tient l'Elo pour provisoire. */
const PARTIES_PROVISOIRES = 10;
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

/** Classement Elo du groupe (parties Campagne seulement) et ton propre Elo. */
export function Classement(props: { conn: CentralSettings; etat: EtatCampagne; deck: SavedDeck | undefined; onJouer(): void }) {
  const { conn, etat, deck } = props;
  useSyncExternalStore(localizer.subscribe, () => localizer.version);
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
  const fond = illustrationDeck(deck);
  const artiste = deck?.deck.commanders[0]?.artist;
  const rang = lignes ? lignes.findIndex((l) => l.moi) + 1 : 0;
  const { elo, parties, victoires, provisoire } = etat.elo;
  return (
    <div className="classement">
      <section className="cl-moi" aria-label="Ton Elo" data-testid="mon-elo">
        {fond && <img src={fond} alt="" />}
        <span className="cl-voile" />
        <span className="cl-titre">Ton Elo</span>
        <strong className="cl-elo">{elo}</strong>
        <span className="cl-bilan">
          {rang > 0 && `${rang === 1 ? "1er" : `${rang}e`} sur ${lignes!.length}, avec `}
          {pluriel(victoires, "victoire")} en {pluriel(parties, "partie")}
        </span>
        {provisoire && <span>Elo provisoire : il bouge vite pendant tes {PARTIES_PROVISOIRES} premières parties.</span>}
        <div className="cl-jouer">
          <span>
            Niveau de bot conseillé : <strong>{BOT_LEVELS[conseille].label}</strong>
          </span>
          <button className="hp-jouer" onClick={props.onJouer}>
            Jouer
          </button>
        </div>
        {fond && <span className="cl-credit">Illustration{artiste ? ` : ${artiste}` : ""}, © Wizards of the Coast</span>}
      </section>
      <section className="cl-groupe">
        <h1>Classement du groupe</h1>
        {erreur && (
          <div className="camp-alerte" role="alert">
            <p>{erreur}</p>
            <button onClick={() => setEssai((n) => n + 1)}>Réessayer</button>
          </div>
        )}
        {!lignes && !erreur && <p>Chargement du classement…</p>}
        {lignes && (
          <table data-testid="classement">
            <thead>
              <tr>
                <th>Rang</th>
                <th>Joueur</th>
                <th>Elo</th>
                <th>Parties</th>
                <th>Victoires</th>
              </tr>
            </thead>
            <tbody>
              {lignes.map((l, i) => (
                <tr key={l.nom} className={l.moi ? "moi" : undefined} data-testid="classement-ligne">
                  <td className="cl-rang">{i + 1}</td>
                  <td className="cl-nom">
                    {l.nom}
                    {l.moi && " (toi)"}
                    {l.provisoire && (
                      <span>
                        Elo provisoire, {pluriel(l.parties, "partie")} sur {PARTIES_PROVISOIRES}
                      </span>
                    )}
                  </td>
                  <td className="cl-score">{l.elo}</td>
                  <td>{l.parties}</td>
                  <td>{l.victoires}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {lignes && lignes.length <= 1 && <p>Personne d'autre n'a encore joué de partie Campagne dans ce groupe.</p>}
        <div className="cl-explications">
          <p>
            <strong>Ce que l'Elo mesure</strong>
            Toi et tes decks, sur les parties Campagne seulement. Un abandon compte comme une défaite.
          </p>
          <p>
            <strong>Battre plus fort que toi</strong>
            300 pièces au vainqueur, 400 si les adversaires humains battus ont en moyenne 100 points de plus, 500 au-delà de 200.
          </p>
        </div>
      </section>
    </div>
  );
}

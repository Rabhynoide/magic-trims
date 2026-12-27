import { useMemo, useState } from "react";
import type { EtatCampagne } from "@magic-trims/core";
import { useCommandants } from "./cartes-edition";
import { sansAccents } from "./logique";
import { FichePrecon, MessagesAchat } from "./Depart";
import type { Achats, useBoutique } from "./useCampagne";

const PRECONS_PAR_PAGE = 12;

/** Boutique : boosters (au hasard ou d'une édition), préconstruits ; les cartes à l'unité s'achètent depuis la Collection. */
export function Boutique(props: { boutique: ReturnType<typeof useBoutique>; etat: EtatCampagne; achats: Achats }) {
  const { etat, achats } = props;
  const { catalogue, erreur, recharger } = props.boutique;
  const [recherche, setRecherche] = useState("");
  const [edition, setEdition] = useState("");
  const editions = useMemo(() => {
    const mot = sansAccents(recherche.trim());
    return (catalogue?.editions ?? [])
      .filter((e) => !mot || sansAccents(e.nom).includes(mot) || e.code.toLowerCase().includes(mot))
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [catalogue, recherche]);
  const [recherchePrecon, setRecherchePrecon] = useState("");
  const [nbPrecons, setNbPrecons] = useState(PRECONS_PAR_PAGE);
  const precons = useMemo(() => {
    const mot = sansAccents(recherchePrecon.trim());
    return (catalogue?.preconstruits ?? []).filter((p) => !mot || sansAccents(p.nom).includes(mot) || p.edition.toLowerCase().includes(mot) || p.commandants.some((c) => sansAccents(c).includes(mot)));
  }, [catalogue, recherchePrecon]);
  const affiches = precons.slice(0, nbPrecons);
  // Seuls les préconstruits affichés sont cherchés chez Scryfall (une demande pour tous).
  const commandants = useCommandants(affiches.flatMap((p) => p.commandants));
  const tarifs = catalogue?.tarifs ?? etat.tarifs;
  const bloque = achats.enCours || !!achats.enAttente;
  const assez = (prix: number) => etat.pieces >= prix;
  // Seule une édition visible dans la liste filtrée s'achète : sinon le bouton vendrait autre chose que ce qui est montré.
  const choisie = editions.find((e) => e.code === edition);

  return (
    <>
      <p className="hint">
        Tu as <strong data-testid="boutique-pieces">{etat.pieces}</strong> 🪙. Un doublon (même carte, même édition, même numéro) est converti en pièces ; une autre édition ou une illustration alternative est une nouvelle carte.
      </p>
      <MessagesAchat achats={achats} />
      {erreur && (
        <div className="camp-alerte" role="alert">
          <p>{erreur}</p>
          <button onClick={recharger}>Réessayer</button>
        </div>
      )}
      {!catalogue && !erreur && <p className="hint">Chargement de la boutique…</p>}
      {catalogue && (
        <>
          <h3>Boosters</h3>
          <div className="camp-boosters">
            <div className="camp-offre" data-testid="booster-hasard">
              <h4>Booster au hasard</h4>
              <p className="hint">Le serveur tire l'édition et les cartes.</p>
              <button className="primary" disabled={bloque || !assez(tarifs.boosterAuHasard)} title={assez(tarifs.boosterAuHasard) ? undefined : "Pas assez de pièces"} onClick={() => void achats.lancer({ type: "booster" })} data-testid="acheter-booster-hasard">
                Acheter · {tarifs.boosterAuHasard} 🪙
              </button>
            </div>
            <div className="camp-offre" data-testid="booster-choisi">
              <h4>Booster d'une édition</h4>
              <input type="search" placeholder="Chercher une édition (nom ou code)…" value={recherche} onChange={(e) => setRecherche(e.target.value)} data-testid="recherche-edition" />
              <select size={6} value={choisie?.code ?? ""} onChange={(e) => setEdition(e.target.value)} data-testid="liste-editions" aria-label="Édition">
                {/* Sans choix : évite que le navigateur surligne la première édition comme si elle était choisie. */}
                <option value="" hidden />
                {editions.map((e) => (
                  <option key={e.code} value={e.code}>
                    {e.nom} ({e.code.toUpperCase()}, {e.date.slice(0, 4)})
                  </option>
                ))}
              </select>
              {editions.length === 0 && <p className="hint" data-testid="editions-vide">Aucune édition ne correspond à « {recherche.trim()} ».</p>}
              <button className="primary" disabled={bloque || !choisie || !assez(tarifs.boosterChoisi)} title={assez(tarifs.boosterChoisi) ? undefined : "Pas assez de pièces"} onClick={() => choisie && void achats.lancer({ type: "booster", edition: choisie.code })} data-testid="acheter-booster-choisi">
                {choisie ? `Acheter · ${choisie.nom} · ${tarifs.boosterChoisi} 🪙` : `Choisis une édition · ${tarifs.boosterChoisi} 🪙`}
              </button>
            </div>
          </div>
          <h3>Préconstruits</h3>
          <p className="hint">Toutes les cartes d'un préconstruit entrent en collection ; celles que tu as déjà sont converties en pièces.</p>
          <div className="camp-filtres">
            <input type="search" placeholder="Chercher un préconstruit, un commandant, une édition…" value={recherchePrecon} onChange={(e) => (setRecherchePrecon(e.target.value), setNbPrecons(PRECONS_PAR_PAGE))} data-testid="recherche-precon" />
            <span className="hint">{precons.length} préconstruit{precons.length > 1 ? "s" : ""}</span>
          </div>
          <div className="camp-precons">
            {affiches.map((p) => (
              <FichePrecon key={p.id} precon={p} commandants={commandants} prix={p.prix} pieces={etat.pieces} achats={achats} action={`Acheter · ${p.prix} 🪙`} confirmer={`Acheter ce préconstruit pour ${p.prix} 🪙 ? Il te restera ${etat.pieces - p.prix} 🪙.`} onAction={() => void achats.lancer({ type: "precon", preconId: p.id })} testid="boutique-precon" />
            ))}
          </div>
          {precons.length === 0 && <p className="hint" data-testid="precons-vide">Aucun préconstruit ne correspond à « {recherchePrecon.trim()} ».</p>}
          {precons.length > nbPrecons && (
            <div className="row">
              <button onClick={() => setNbPrecons((n) => n + PRECONS_PAR_PAGE)}>Afficher {Math.min(PRECONS_PAR_PAGE, precons.length - nbPrecons)} préconstruits de plus</button>
            </div>
          )}
          <h3>Cartes à l'unité</h3>
          <p className="hint">
            Ouvre la Collection, choisis une carte que tu n'as pas : le bouton d'achat y affiche son prix (commune {tarifs.carte.c} 🪙, peu commune {tarifs.carte.u} 🪙, rare {tarifs.carte.r} 🪙, mythique {tarifs.carte.m} 🪙).
          </p>
        </>
      )}
    </>
  );
}

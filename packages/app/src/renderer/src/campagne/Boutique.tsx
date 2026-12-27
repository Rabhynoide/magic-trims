import { useMemo, useState } from "react";
import type { CardData, EditionEnVente, EtatCampagne } from "@magic-trims/core";
import { illustration } from "../accueil/illustration";
import { useCommandants } from "./cartes-edition";
import { sansAccents } from "./logique";
import { FichePrecon, MessagesAchat } from "./Depart";
import { useArtsEditions } from "./useArtsEditions";
import type { Achats, useBoutique } from "./useCampagne";
import { useDonneesCollection } from "./donnees";
import "./boutique.css";

/** Boosters d'édition montrés avant « Afficher plus » (avec « Au hasard » : deux rangées de six). */
const EDITIONS_AU_DEPART = 11;
const EDITIONS_DE_PLUS = 24;
const PRECONS_PAR_PAGE = 12;

/** Teinte du bas d'un booster, stable d'une visite à l'autre. */
const TEINTES = ["#1c3d1c", "#26361a", "#0e2a2e", "#3b2a12", "#4a1708", "#1f1838", "#1b2a3a", "#3a1430"];
const teinteDe = (code: string) => TEINTES[[...code].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 997, 0) % TEINTES.length]!;

const nombre = (n: number) => n.toLocaleString("fr-FR");

function Piece() {
  return (
    <svg className="bq-piece" viewBox="0 0 18 18" role="img" aria-label="pièces">
      <circle cx="9" cy="9" r="8" fill="#f0c05a" />
      <circle cx="9" cy="9" r="5.4" fill="none" stroke="#9a6a14" strokeWidth="1.6" />
    </svg>
  );
}

/** Booster dessiné pour l'appli : une illustration de carte, les soudures et un reflet. */
function Booster(props: { carte: CardData | undefined; nom: string; teinte: string }) {
  const art = illustration(props.carte);
  return (
    <span className="bq-booster" title={props.carte?.artist ? `Illustration : ${props.carte.artist}` : undefined}>
      {art && <img src={art} alt="" loading="lazy" decoding="async" draggable={false} />}
      <span className="bq-voile" style={{ background: `linear-gradient(180deg, transparent 45%, ${props.teinte} 76%)` }} />
      <span className="bq-soudure haut" />
      <span className="bq-soudure bas" />
      <span className="bq-reflet" />
      <strong>{props.nom}</strong>
    </span>
  );
}

/** Boutique : boosters (au hasard ou d'une édition), préconstruits ; les cartes à l'unité s'achètent depuis la Collection. */
export function Boutique(props: { boutique: ReturnType<typeof useBoutique>; etat: EtatCampagne; achats: Achats; onCollection(): void }) {
  const { etat, achats } = props;
  const { catalogue, erreur, recharger } = props.boutique;
  const { donnees } = useDonneesCollection();

  const [recherche, setRecherche] = useState("");
  const [nbEditions, setNbEditions] = useState(EDITIONS_AU_DEPART);
  /** Booster choisi : code de l'édition, ou « hasard ». */
  const [choix, setChoix] = useState("hasard");
  const toutes = useMemo(() => [...(catalogue?.editions ?? [])].sort((a, b) => b.date.localeCompare(a.date)), [catalogue]);
  const editions = useMemo(() => {
    const mot = sansAccents(recherche.trim());
    return toutes.filter((e) => !mot || sansAccents(e.nom).includes(mot) || e.code.toLowerCase().includes(mot));
  }, [toutes, recherche]);
  const montrees = editions.slice(0, nbEditions);
  const choisie: EditionEnVente | undefined = toutes.find((e) => e.code === choix);
  const arts = useArtsEditions(donnees?.index.donnees ?? null, catalogue ? ["hasard", ...montrees.map((e) => e.code), ...(choisie ? [choisie.code] : [])] : []);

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
  const prix = choisie ? tarifs.boosterChoisi : tarifs.boosterAuHasard;
  const manque = prix - etat.pieces;
  const bloque = achats.enCours || !!achats.enAttente;

  return (
    <div className="boutique" data-testid="boutique">
      <div className="bq-messages">
        <MessagesAchat achats={achats} />
        {erreur && (
          <div className="camp-alerte" role="alert">
            <p>{erreur}</p>
            <button onClick={recharger}>Réessayer</button>
          </div>
        )}
        {!catalogue && !erreur && <p className="hint">Chargement de la boutique…</p>}
      </div>
      {catalogue && (
        <>
          <section className="bq-boosters" aria-labelledby="bq-titre-boosters">
            <div className="bq-selection" data-testid="booster-selection">
              <div className="bq-grand">
                <Booster carte={arts.get(choisie?.code ?? "hasard")} nom={choisie?.nom ?? "Au hasard"} teinte={teinteDe(choisie?.code ?? "hasard")} />
              </div>
              <div className="bq-selection-texte">
                <h2>{choisie?.nom ?? "Booster au hasard"}</h2>
                <span>{choisie ? `Édition ${choisie.code.toUpperCase()}, ${choisie.date.slice(0, 4)}` : "Le serveur tire l'édition et les cartes."}</span>
                <span className="bq-prix">
                  <Piece /> {nombre(prix)}
                </span>
                <button className="bq-acheter" disabled={bloque || manque > 0} title={manque > 0 ? "Pas assez de pièces" : undefined} onClick={() => void achats.lancer(choisie ? { type: "booster", edition: choisie.code } : { type: "booster" })} data-testid={choisie ? "acheter-booster-choisi" : "acheter-booster-hasard"}>
                  Acheter
                </button>
                <span role="status">{manque > 0 ? `Il te manque ${nombre(manque)} pièces.` : `Il te restera ${nombre(-manque)} pièces.`}</span>
                <span className="bq-note">Un doublon (même carte, même édition, même numéro) est converti en pièces.</span>
              </div>
            </div>
            <div className="bq-rayon">
              <div className="bq-tete">
                <h1 id="bq-titre-boosters">Boosters</h1>
                <input type="search" placeholder={`Chercher parmi ${toutes.length} éditions`} aria-label="Chercher une édition (nom ou code)" value={recherche} onChange={(e) => (setRecherche(e.target.value), setNbEditions(EDITIONS_AU_DEPART))} data-testid="recherche-edition" />
              </div>
              <div className="bq-grille">
                <button type="button" className="bq-offre" aria-pressed={!choisie} onClick={() => setChoix("hasard")} data-testid="booster-hasard">
                  <Booster carte={arts.get("hasard")} nom="Au hasard" teinte={teinteDe("hasard")} />
                  <span className="bq-prix">
                    <Piece /> {nombre(tarifs.boosterAuHasard)}
                  </span>
                </button>
                {montrees.map((e) => (
                  <button key={e.code} type="button" className="bq-offre" aria-pressed={choisie?.code === e.code} title={`${e.nom} (${e.code.toUpperCase()}, ${e.date.slice(0, 4)})`} onClick={() => setChoix(e.code)} data-testid="booster-edition" data-code={e.code}>
                    <Booster carte={arts.get(e.code)} nom={e.nom} teinte={teinteDe(e.code)} />
                    <span className="bq-prix">
                      <Piece /> {nombre(tarifs.boosterChoisi)}
                    </span>
                  </button>
                ))}
              </div>
              {editions.length === 0 && <p data-testid="editions-vide">Aucune édition ne correspond à « {recherche.trim()} ».</p>}
              {editions.length > nbEditions && (
                <button className="hp-secondaire bq-plus" onClick={() => setNbEditions((n) => n + EDITIONS_DE_PLUS)} data-testid="plus-editions">
                  Afficher {Math.min(EDITIONS_DE_PLUS, editions.length - nbEditions)} éditions de plus
                </button>
              )}
            </div>
          </section>

          <section className="bq-precons" aria-labelledby="bq-titre-precons">
            <div className="bq-tete">
              <h2 id="bq-titre-precons">Préconstruits</h2>
              <span className="bq-note">Toutes les cartes du deck entrent dans ta collection ; celles que tu as déjà sont converties en pièces.</span>
              <input type="search" placeholder="Chercher un préconstruit, un commandant, une édition…" value={recherchePrecon} onChange={(e) => (setRecherchePrecon(e.target.value), setNbPrecons(PRECONS_PAR_PAGE))} data-testid="recherche-precon" />
              <span className="bq-note">
                {precons.length} préconstruit{precons.length > 1 ? "s" : ""}
              </span>
            </div>
            <div className="bq-grille-precons">
              {affiches.map((p) => (
                <FichePrecon key={p.id} illustre edition={donnees?.nomsPrecons.get(p.edition.toLowerCase())} precon={p} commandants={commandants} prix={p.prix} pieces={etat.pieces} achats={achats} action={`Acheter, ${nombre(p.prix)} pièces`} confirmer={`Acheter ce préconstruit pour ${p.prix} pièces ? Il te restera ${etat.pieces - p.prix} pièces.`} onAction={() => void achats.lancer({ type: "precon", preconId: p.id })} testid="boutique-precon" />
              ))}
            </div>
            {precons.length === 0 && <p data-testid="precons-vide">Aucun préconstruit ne correspond à « {recherchePrecon.trim()} ».</p>}
            {precons.length > nbPrecons && (
              <button className="hp-secondaire bq-plus" onClick={() => setNbPrecons((n) => n + PRECONS_PAR_PAGE)}>
                Afficher {Math.min(PRECONS_PAR_PAGE, precons.length - nbPrecons)} préconstruits de plus
              </button>
            )}
          </section>

          <section className="bq-unite" aria-labelledby="bq-titre-unite">
            <div className="bq-unite-texte">
              <h2 id="bq-titre-unite">Cartes à l'unité</h2>
              <span className="bq-note">Choisis une carte qui te manque dans la Collection : son prix dépend de sa rareté.</span>
            </div>
            {(
              [
                ["Commune", tarifs.carte.c],
                ["Peu commune", tarifs.carte.u],
                ["Rare", tarifs.carte.r],
                ["Mythique", tarifs.carte.m],
              ] as const
            ).map(([rarete, montant]) => (
              <div key={rarete} className="bq-tarif">
                <span className="bq-note">{rarete}</span>
                <strong className="bq-prix">
                  <Piece /> {nombre(montant)}
                </strong>
              </div>
            ))}
            <button className="hp-secondaire" onClick={props.onCollection} data-testid="boutique-collection">
              Ouvrir la Collection
            </button>
          </section>
          <p className="bq-credit">Boosters dessinés pour l'appli à partir d'illustrations de cartes, © Wizards of the Coast.</p>
        </>
      )}
    </div>
  );
}

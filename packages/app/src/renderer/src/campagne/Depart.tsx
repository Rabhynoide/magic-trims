import type { EtatCampagne, PreconPropose } from "@magic-trims/core";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CardData } from "@magic-trims/core";
import { illustration } from "../accueil/illustration";
import { DeckCardsModal } from "../components/DeckCardsModal";
import { Pastilles } from "../components/DeckVignettes";
import { useHoverZoom } from "../components/useHoverZoom";
import { loadPreconCards, loadPrecons } from "../precons";
import { nomAffiche, imageCarte, traduite, useCommandants, useLangueCartes } from "./cartes-edition";
import type { Achats } from "./useCampagne";

/** Image d'un commandant, agrandie au survol avec ses capacités, comme sur la table. */
function ImageCommandant(props: { carte: CardData; image: string; nom: string }) {
  const zoom = useHoverZoom(traduite(props.carte));
  return (
    <>
      <img src={props.image} alt={props.nom} loading="lazy" draggable={false} {...zoom.handlers} />
      {zoom.portal}
    </>
  );
}

/** Cartes d'un préconstruit proposé par le serveur (même liste que l'onglet des préconstruits). */
async function cartesDuPrecon(id: string) {
  const precon = (await loadPrecons()).decks.find((p) => p.id === id);
  if (!precon) throw new Error("Ce préconstruit n'est pas connu de cette version de l'appli : mets-la à jour.");
  return loadPreconCards(precon);
}

/** Vignette d'un préconstruit : commandants (traduits, avec image), édition, nombre de cartes, liste complète. */
export function FichePrecon(props: { precon: PreconPropose; commandants: Map<string, CardData>; prix?: number; pieces?: number; achats: Achats; action: string; /** Question posée avant `onAction` (achat) ; sans elle, l'action part tout de suite. */ confirmer?: string; onAction(): void; testid: string; /** Présentation de la boutique : illustration en bandeau, couleurs, nom complet de l'édition. */ illustre?: boolean; edition?: string | undefined }) {
  useLangueCartes();
  const commandants = props.commandants;
  const insuffisant = props.prix !== undefined && props.pieces !== undefined && props.pieces < props.prix;
  const bloque = props.achats.enCours || !!props.achats.enAttente || insuffisant;
  const [voir, setVoir] = useState(false);
  const [demande, setDemande] = useState(false);
  const agir = () => (props.confirmer ? setDemande(true) : props.onAction());
  return (
    <article className={props.illustre ? "bq-precon" : "camp-precon"} data-testid={props.testid} data-precon-id={props.precon.id}>
      <div className={props.illustre ? "bq-precon-art" : "camp-precon-images"}>
        {props.precon.commandants.map((n) => {
          const c = commandants.get(n);
          const image = props.illustre ? illustration(c) : imageCarte(c, "normal");
          return c && image ? <ImageCommandant key={n} carte={c} image={image} nom={nomAffiche(c, n)} /> : null;
        })}
      </div>
      <div className="camp-precon-titre">
        <h3>{props.precon.nom}</h3>
        {props.illustre && <Pastilles couleurs={props.precon.commandants.flatMap((n) => commandants.get(n)?.colorIdentity ?? [])} />}
      </div>
      <p className="hint">{props.precon.commandants.map((n) => nomAffiche(commandants.get(n), n)).join(" · ")}</p>
      <p className="hint">
        {props.edition ?? props.precon.edition.toUpperCase()} · {props.precon.cartes} cartes différentes
      </p>
      <button className="camp-precon-voir" onClick={() => setVoir(true)} data-testid="precon-voir">
        Voir les cartes
      </button>
      {demande && !insuffisant ? (
        <div className="camp-confirmer" role="alertdialog" aria-label={`Acheter ${props.precon.nom}`} data-testid="precon-confirmation">
          <p>{props.confirmer}</p>
          <div className="row">
            <button className="primary" disabled={bloque} onClick={() => (setDemande(false), props.onAction())} data-testid="precon-confirmer">
              Confirmer
            </button>
            <button onClick={() => setDemande(false)}>Annuler</button>
          </div>
        </div>
      ) : (
        <button className="primary" disabled={bloque} title={insuffisant ? "Pas assez de pièces" : undefined} onClick={agir} data-testid="precon-action">
          {props.action}
        </button>
      )}
      {voir &&
        createPortal(
          <DeckCardsModal
            title={props.precon.nom}
            load={() => cartesDuPrecon(props.precon.id)}
            onClose={() => setVoir(false)}
            selectLabel={props.action}
            onSelect={
              bloque
                ? undefined
                : () => {
                    setVoir(false);
                    agir();
                  }
            }
          />,
          document.body,
        )}
    </article>
  );
}

/** Messages d'un achat : erreur, ou demande restée sans réponse à renvoyer. */
export function MessagesAchat(props: { achats: Achats }) {
  const a = props.achats;
  if (!a.erreur && !a.enAttente) return null;
  return (
    <div className="camp-alerte" role="alert" data-testid="achat-alerte">
      <p>{a.erreur ?? "Un achat est resté sans réponse du serveur."}</p>
      {a.enAttente && (
        <div className="row">
          <button className="primary" disabled={a.enCours} onClick={() => void a.renvoyer()} data-testid="achat-renvoyer">
            Renvoyer l'achat
          </button>
          <button disabled={a.enCours} onClick={a.abandonner} title="Si l'achat était passé, tu le retrouveras dans ta collection et ton solde.">
            Abandonner
          </button>
        </div>
      )}
    </div>
  );
}

/** Choix du préconstruit de départ : ses cartes entrent dans la collection (une seule fois). */
export function Depart(props: { etat: EtatCampagne; achats: Achats; onSection(section: "parties" | "decks" | "collection"): void }) {
  const [choisi, setChoisi] = useState<PreconPropose | null>(null);
  const { etat, achats } = props;
  // La confirmation est en haut de page : on l'amène sous les yeux du joueur, qui a pu défiler.
  const confirmation = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Accolades voulues : Chrome renvoie une promesse, que React prendrait pour une fonction de nettoyage.
    void confirmation.current?.scrollIntoView({ block: "nearest" });
  }, [choisi]);
  // Une seule demande pour tous les commandants : Scryfall est interrogé à petit débit, une demande par deck serait lente.
  const commandants = useCommandants(etat.departs.flatMap((p) => p.commandants));
  if (etat.commence) {
    const depart = etat.departs.find((d) => d.id === etat.departId);
    return (
      <>
        <p>
          Tu as commencé la Campagne avec <strong data-testid="depart-choisi">{depart?.nom ?? etat.departId}</strong>. Ses cartes sont dans ta collection.
        </p>
        <p>Ce deck est prêt à jouer. Chaque partie finie rapporte des pièces, à dépenser à la Boutique.</p>
        <div className="row">
          <button className="primary" onClick={() => props.onSection("parties")} data-testid="depart-jouer">
            Jouer une partie
          </button>
          <button onClick={() => props.onSection("decks")}>Voir mes decks</button>
          <button onClick={() => props.onSection("collection")}>Voir ma collection</button>
        </div>
      </>
    );
  }
  return (
    <>
      <p>Choisis le préconstruit avec lequel tu commences : ses cartes entrent dans ta collection, tu pourras ensuite en acquérir d'autres à la Boutique. Ce choix est définitif.</p>
      <MessagesAchat achats={achats} />
      {choisi && (
        <div ref={confirmation} className="camp-confirmer" role="alertdialog" data-testid="depart-confirmation">
          <p>
            Commencer avec <strong>{choisi.nom}</strong> ? Tu ne pourras plus changer ce choix.
          </p>
          <div className="row">
            <button
              className="primary"
              disabled={achats.enCours || !!achats.enAttente}
              onClick={() => void achats.lancer({ type: "depart", preconId: choisi.id }).then(() => setChoisi(null))}
              data-testid="depart-confirmer"
            >
              Oui, commencer avec ce deck
            </button>
            <button disabled={achats.enCours} onClick={() => setChoisi(null)}>
              Choisir un autre deck
            </button>
          </div>
        </div>
      )}
      <div className="camp-precons">
        {etat.departs.map((p) => (
          <FichePrecon key={p.id} precon={p} commandants={commandants} achats={achats} action="Choisir ce deck" onAction={() => setChoisi(p)} testid="depart-precon" />
        ))}
      </div>
    </>
  );
}

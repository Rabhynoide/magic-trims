import type { EtatCampagne, PreconPropose } from "@magic-trims/core";
import { useState } from "react";
import type { CardData } from "@magic-trims/core";
import { nomAffiche, imageCarte, useCommandants, useLangueCartes } from "./cartes-edition";
import type { Achats } from "./useCampagne";

/** Vignette d'un préconstruit : commandants (traduits, avec image), édition, nombre de cartes. */
export function FichePrecon(props: { precon: PreconPropose; commandants: Map<string, CardData>; prix?: number; pieces?: number; achats: Achats; action: string; onAction(): void; testid: string }) {
  useLangueCartes();
  const commandants = props.commandants;
  const insuffisant = props.prix !== undefined && props.pieces !== undefined && props.pieces < props.prix;
  return (
    <article className="camp-precon" data-testid={props.testid} data-precon-id={props.precon.id}>
      <div className="camp-precon-images">
        {props.precon.commandants.map((n) => {
          const c = commandants.get(n);
          const image = imageCarte(c, "normal");
          return image ? <img key={n} src={image} alt={nomAffiche(c, n)} loading="lazy" draggable={false} /> : null;
        })}
      </div>
      <h3>{props.precon.nom}</h3>
      <p className="hint">{props.precon.commandants.map((n) => nomAffiche(commandants.get(n), n)).join(" · ")}</p>
      <p className="hint">
        {props.precon.edition.toUpperCase()} · {props.precon.cartes} cartes
        {props.prix !== undefined ? ` · ${props.prix} 🪙` : ""}
      </p>
      <button
        className="primary"
        disabled={props.achats.enCours || !!props.achats.enAttente || insuffisant}
        title={insuffisant ? "Pas assez de pièces" : undefined}
        onClick={props.onAction}
      >
        {props.action}
      </button>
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
export function Depart(props: { etat: EtatCampagne; achats: Achats }) {
  const [choisi, setChoisi] = useState<PreconPropose | null>(null);
  const { etat, achats } = props;
  // Une seule demande pour tous les commandants : Scryfall est interrogé à petit débit, une demande par deck serait lente.
  const commandants = useCommandants(etat.departs.flatMap((p) => p.commandants));
  if (etat.commence) {
    const depart = etat.departs.find((d) => d.id === etat.departId);
    return (
      <>
        <p>
          Tu as commencé la Campagne avec <strong data-testid="depart-choisi">{depart?.nom ?? etat.departId}</strong>. Ses cartes sont dans ta collection.
        </p>
        <p className="hint">Ouvre la Boutique pour dépenser tes pièces, ou la Collection pour voir tes cartes.</p>
      </>
    );
  }
  return (
    <>
      <p>Choisis le préconstruit avec lequel tu commences : ses cartes entrent dans ta collection, tu pourras ensuite en acquérir d'autres à la Boutique. Ce choix est définitif.</p>
      <MessagesAchat achats={achats} />
      {choisi && (
        <div className="camp-confirmer" role="alertdialog" data-testid="depart-confirmation">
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

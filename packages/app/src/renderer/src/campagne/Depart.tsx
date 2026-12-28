import type { EtatCampagne, PreconPropose } from "@magic-trims/core";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { CardData } from "@magic-trims/core";
import { illustration } from "../accueil/illustration";
import { DeckCardsModal } from "../components/DeckCardsModal";
import { Pastilles } from "../components/DeckVignettes";
import { useHoverZoom } from "../components/useHoverZoom";
import { ManaText } from "../components/ManaText";
import { loadPreconCards, loadPrecons, type Precon } from "../precons";
import { nomAffiche, imageCarte, traduite, useCommandants, useLangueCartes } from "./cartes-edition";
import { PRESENTATION_DEPARTS } from "./departs";
import type { Achats } from "./useCampagne";
import "./depart.css";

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

const ORDRE_MANA = ["W", "U", "B", "R", "G"];

/** Symboles de l'identité de couleur des commandants (rien tant que les cartes ne sont pas reçues). */
function Couleurs(props: { precon: PreconPropose; cartes: Map<string, CardData> }) {
  const recues = props.precon.commandants.flatMap((n) => props.cartes.get(n) ?? []);
  if (recues.length === 0) return null;
  const ids = new Set(recues.flatMap((c) => c.colorIdentity));
  const couleurs = ORDRE_MANA.filter((c) => ids.has(c as never));
  return (
    <span className="dp-pips">
      <ManaText text={(couleurs.length > 0 ? couleurs : ["C"]).map((c) => `{${c}}`).join("")} />
    </span>
  );
}

function Illustrations(props: { precon: PreconPropose; cartes: Map<string, CardData> }) {
  const cadrage = PRESENTATION_DEPARTS[props.precon.id]?.cadrage;
  return (
    <span className="dp-arts" aria-hidden="true">
      {props.precon.commandants.map((n, i) => {
        const url = illustration(props.cartes.get(n));
        return url ? <img key={n} src={url} alt="" draggable={false} style={{ objectPosition: cadrage?.[i] ?? "50% 10%" }} /> : null;
      })}
    </span>
  );
}

/** Une carte clé : image dans la langue du joueur, agrandie au survol ; son nom tant que l'image manque. */
function CarteCle(props: { carte: CardData | undefined; nom: string }) {
  const zoom = useHoverZoom(props.carte && traduite(props.carte));
  const image = imageCarte(props.carte, "normal");
  return (
    <span className="dp-carte" data-testid="depart-carte-cle" {...zoom.handlers}>
      {image ? <img src={image} alt={nomAffiche(props.carte, props.nom)} draggable={false} /> : nomAffiche(props.carte, props.nom)}
      {zoom.portal}
    </span>
  );
}

/** Liste des préconstruits de l'appli, pour le nom complet des éditions. */
function useEditionsPrecons(): Map<string, Precon> {
  const [m, setM] = useState<Map<string, Precon>>(new Map());
  useEffect(() => {
    let vivant = true;
    void loadPrecons().then((f) => vivant && setM(new Map(f.decks.map((p) => [p.id, p]))), () => undefined);
    return () => {
      vivant = false;
    };
  }, []);
  return m;
}

type Section = "parties" | "decks" | "collection";

/** Après le choix : le deck choisi en grand, et où aller ensuite. */
function DeckChoisi(props: { depart: PreconPropose | undefined; departId: string | null; cartes: Map<string, CardData>; onSection(section: Section): void }) {
  return (
    <div className="depart dp-fini">
      {props.depart && <Illustrations precon={props.depart} cartes={props.cartes} />}
      <div className="dp-fini-texte">
        <h1>
          <span data-testid="depart-choisi">{props.depart?.nom ?? props.departId}</span> est à toi
        </h1>
        <p>Ses cartes sont dans ta collection et le deck est prêt à jouer. Chaque partie finie rapporte des pièces, à dépenser à la Boutique.</p>
        <div className="dp-boutons">
          <button className="dp-or" onClick={() => props.onSection("parties")} data-testid="depart-jouer">
            Jouer une partie
          </button>
          <button className="dp-b" onClick={() => props.onSection("decks")}>
            Voir mes decks
          </button>
          <button className="dp-b" onClick={() => props.onSection("collection")}>
            Voir ma collection
          </button>
        </div>
      </div>
    </div>
  );
}

/** Choix du préconstruit de départ : ses cartes entrent dans la collection (une seule fois). */
export function Depart(props: { etat: EtatCampagne; achats: Achats; onSection(section: Section): void }) {
  const { etat, achats } = props;
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [confirme, setConfirme] = useState(false);
  const [voir, setVoir] = useState(false);
  useLangueCartes();
  const precons = useEditionsPrecons();
  // Une seule demande pour toutes les cartes : Scryfall est interrogé à petit débit, une demande par deck serait lente.
  const cartes = useCommandants([...new Set(etat.departs.flatMap((p) => [...p.commandants, ...(PRESENTATION_DEPARTS[p.id]?.cles ?? [])]))]);
  if (etat.commence) return <DeckChoisi depart={etat.departs.find((d) => d.id === etat.departId)} departId={etat.departId} cartes={cartes} onSection={props.onSection} />;

  const choisi = etat.departs.find((d) => d.id === ouvert) ?? etat.departs[0];
  if (!choisi) return <p className="depart dp-titre">Le serveur ne propose aucun deck de départ.</p>;
  const bloque = achats.enCours || !!achats.enAttente;
  const choisir = (id: string) => {
    if (achats.enCours || id === choisi.id) return;
    setOuvert(id);
    setConfirme(false);
  };
  // Les decks présentés ici sont vérifiés gérés à 100 % (test/departs.test.ts) ; pour un autre, on ne l'affirme pas.
  const tousVerifies = etat.departs.every((d) => PRESENTATION_DEPARTS[d.id]);
  return (
    <div className="depart">
      <div className="dp-titre">
        <h1>Choisis ton premier deck</h1>
        <p>Ses cartes entrent dans ta collection. Tu pourras en acquérir d'autres à la Boutique.</p>
        <MessagesAchat achats={achats} />
      </div>
      <div className="dp-volets">
        {etat.departs.map((p) => {
          const on = p.id === choisi.id;
          const presentation = PRESENTATION_DEPARTS[p.id];
          return (
            <section key={p.id} className={on ? "dp-volet on" : "dp-volet"} data-testid="depart-precon" data-precon-id={p.id}>
              <Illustrations precon={p} cartes={cartes} />
              <button className="dp-prend" aria-pressed={on} aria-label={p.nom} onClick={() => choisir(p.id)}>
                {!on && (
                  <span className="dp-bas">
                    <strong>{p.nom}</strong>
                    <Couleurs precon={p} cartes={cartes} />
                  </span>
                )}
              </button>
              {on && (
                <div className="dp-fiche">
                  <div className="dp-texte">
                    <h2>{p.nom}</h2>
                    <div className="dp-commandants">
                      <Couleurs precon={p} cartes={cartes} />
                      <strong>{p.commandants.map((n) => nomAffiche(cartes.get(n), n).split(" // ")[0]).join(" et ")}</strong>
                    </div>
                    {presentation && <p>{presentation.jeu}</p>}
                    <div className="dp-chiffres">
                      {presentation && (
                        <>
                          <span>
                            <b>{presentation.creatures}</b> créatures
                          </span>
                          <span>
                            <b>{presentation.mana.toLocaleString("fr-FR", { minimumFractionDigits: 1 })}</b> de mana en moyenne
                          </span>
                        </>
                      )}
                      <span>{precons.get(p.id)?.setName ?? p.edition.toUpperCase()}</span>
                    </div>
                    <button className="dp-b" onClick={() => setVoir(true)} data-testid="precon-voir">
                      Voir toutes les cartes
                    </button>
                  </div>
                  {presentation && (
                    <div className="dp-main" aria-label="Cartes clés">
                      {presentation.cles.map((n) => (
                        <CarteCle key={n} carte={cartes.get(n)} nom={n} />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>
      {confirme ? (
        <div className="dp-pied dp-confirmer" role="alertdialog" aria-label="Confirmer le deck de départ" data-testid="depart-confirmation">
          <div className="dp-d">
            <strong>Commencer avec {choisi.nom} ?</strong>
            <br />
            <span>Tu ne pourras plus changer ce choix.</span>
          </div>
          <button className="dp-b dp-haut" disabled={achats.enCours} onClick={() => setConfirme(false)}>
            Choisir un autre deck
          </button>
          <button className="dp-or" disabled={bloque} onClick={() => void achats.lancer({ type: "depart", preconId: choisi.id }).then(() => setConfirme(false))} data-testid="depart-confirmer">
            Oui, commencer
          </button>
        </div>
      ) : (
        <div className="dp-pied">
          <div className="dp-d">
            <strong>Ce choix est définitif.</strong>
            <br />
            {tousVerifies && <span>{etat.departs.length > 1 ? "Tous ces decks sont gérés à 100 % et prêts à jouer." : "Ce deck est géré à 100 % et prêt à jouer."}</span>}
          </div>
          <button className="dp-or" disabled={bloque} onClick={() => setConfirme(true)} data-testid="precon-action">
            Commencer avec ce deck
          </button>
        </div>
      )}
      {voir &&
        createPortal(
          <DeckCardsModal
            title={choisi.nom}
            load={() => cartesDuPrecon(choisi.id)}
            onClose={() => setVoir(false)}
            selectLabel="Commencer avec ce deck"
            onSelect={
              bloque
                ? undefined
                : () => {
                    setVoir(false);
                    setConfirme(true);
                  }
            }
          />,
          document.body,
        )}
    </div>
  );
}

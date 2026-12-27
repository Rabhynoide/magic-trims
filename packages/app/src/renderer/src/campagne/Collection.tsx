import { useEffect, useMemo, useRef, useState } from "react";
import { cleNomCarte, type CarteCollection, type EditionBooster, type EtatCampagne, type OuTrouver, type Rarete } from "@magic-trims/core";
import { imageCarte, infosDe, nomAffiche, useEditions, useLangueCartes } from "./cartes-edition";
import { useDonneesCollection, type DonneesCollection } from "./donnees";
import {
  apercuEditions,
  cleCarte,
  compteParEdition,
  comparerNumeros,
  COULEURS,
  editionsHorsBoosters,
  ensembleCollection,
  entreesEdition,
  filtrer,
  filtresAvances,
  pourcentage,
  SANS_FILTRE,
  sansAccents,
  TYPES,
  type Couleur,
  type EntreeClasseur,
  type Filtres,
  type InfosCarte,
} from "./logique";
import { illustration } from "../accueil/illustration";
import { useEchap } from "../components/useEchap";
import { MessagesAchat } from "./Depart";
import { RARETES, Tuile } from "./Tuile";
import { useArtsEditions } from "./useArtsEditions";
import type { Achats } from "./useCampagne";
import "./collection.css";

const PAGE = 60;
const NOM_COULEUR: Record<Couleur, string> = { W: "Blanc", U: "Bleu", B: "Noir", R: "Rouge", G: "Vert", C: "Incolore" };
const TEINTE_COULEUR: Record<Couleur, string> = { W: "#f4ecc9", U: "#4d9fe0", B: "#7b6a82", R: "#e2583e", G: "#3f9d5a", C: "#b9bdbd" };
const POSSESSIONS: [Filtres["possession"], string][] = [["toutes", "Toutes"], ["possedees", "Possédées"], ["manquantes", "Manquantes"]];
/** Prix à l'unité d'une carte selon sa rareté (une « spéciale » se paie au prix d'une rare). */
const prixCarte = (etat: EtatCampagne, rarete: Rarete) => etat.tarifs.carte[(rarete === "s" ? "r" : rarete) as "c" | "u" | "r" | "m"];
const CLE_VU = "magic-trims.campagne.vu";

function lireVu(compte: string): number {
  try {
    return Number(localStorage.getItem(`${CLE_VU}.${compte}`)) || 0;
  } catch {
    return 0;
  }
}

function ecrireVu(compte: string): void {
  try {
    localStorage.setItem(`${CLE_VU}.${compte}`, String(Date.now()));
  } catch {
    // Pas de mémoire des cartes vues : la marque « nouveau » ne s'affichera pas.
  }
}

/** Éditions montrées dans la liste avant « Afficher plus » : chacune demande une illustration à Scryfall. */
const EDITIONS_PAR_PAGE = 30;

type TriApercu = "recentes" | "avancement" | "reste";

/** Écran Collection : les éditions à gauche avec leur progression, le classeur de l'édition choisie à droite. */
export function Collection(props: { compte: string; etat: EtatCampagne; collection: CarteCollection[]; achats: Achats }) {
  const { donnees, erreur } = useDonneesCollection();
  // « Nouveau » : cartes entrées depuis la dernière fois que cet écran a été fermé (mesuré une fois à l'ouverture).
  const [vuAvant] = useState(() => lireVu(props.compte));
  useEffect(() => () => ecrireVu(props.compte), [props.compte]);

  if (erreur || !donnees)
    return (
      <div className="collection col-attente">
        {erreur ? <p className="camp-alerte">Les données des éditions n'ont pas pu être chargées. Relance l'appli puis réessaie.</p> : <p>Chargement des éditions…</p>}
      </div>
    );
  return <Ecran donnees={donnees} {...props} vuAvant={vuAvant} />;
}

function Ecran(props: { donnees: DonneesCollection; compte: string; etat: EtatCampagne; collection: CarteCollection[]; achats: Achats; vuAvant: number }) {
  const { donnees, collection } = props;
  const [choisie, setChoisie] = useState<string | null>(null);
  const [recherche, setRecherche] = useState("");
  const [tri, setTri] = useState<TriApercu>("recentes");
  const [masquerComplets, setMasquerComplets] = useState(false);
  const [toutes, setToutes] = useState(false);
  const [montrer, setMontrer] = useState(EDITIONS_PAR_PAGE);
  const parEdition = useMemo(() => compteParEdition(collection), [collection]);
  const lignes = useMemo(() => apercuEditions(donnees.index.donnees, parEdition), [donnees, parEdition]);
  const hors = useMemo(
    () => editionsHorsBoosters(donnees.index.donnees, parEdition).map((h) => ({ ...h, nom: donnees.nomsPrecons.get(h.code) ?? h.code.toUpperCase() })),
    [donnees, parEdition],
  );
  // Sans choix : la plus récente des éditions où le joueur a une carte.
  const code = choisie ?? lignes.find((l) => l.possedees > 0)?.code ?? hors[0]?.code ?? lignes[0]?.code;

  const mot = sansAccents(recherche.trim());
  const correspond = (e: { nom: string; code: string }) => !mot || sansAccents(e.nom).includes(mot) || e.code.includes(mot);
  // Une recherche porte sur toutes les éditions, même sans carte dans la collection.
  const visibles = lignes
    .filter(correspond)
    .filter((l) => toutes || mot || l.possedees > 0)
    .filter((l) => !masquerComplets || l.possedees < l.total)
    .sort((a, b) => {
      if (tri === "avancement") return b.possedees / b.total - a.possedees / a.total;
      if (tri === "reste") return a.total - a.possedees - (b.total - b.possedees);
      return 0;
    });
  const montrees = visibles.slice(0, montrer);
  const autres = hors.filter(correspond);

  // Édition sans booster : son illustration vient d'une carte possédée.
  const secours = useMemo(() => new Map(collection.map((c) => [c.edition.toLowerCase(), c] as const)), [collection]);
  const arts = useArtsEditions(donnees.index.donnees, [...montrees.map((l) => l.code), ...autres.map((h) => h.code)], secours);
  const revenirAuDebut = () => setMontrer(EDITIONS_PAR_PAGE);
  const total = collection.length;

  const tuileEdition = (e: { code: string; nom: string }, sousTitre: string, compte: string, part: number | null, testid: string) => {
    const art = illustration(arts.get(e.code));
    return (
      <li key={e.code}>
        <button type="button" className="col-edition" aria-pressed={e.code === code} onClick={() => setChoisie(e.code)} title={`${e.nom} (${sousTitre})`} data-testid={testid} data-code={e.code}>
          {art && <img src={art} alt="" loading="lazy" decoding="async" draggable={false} />}
          <span className="col-voile" />
          <span className="col-edition-texte">
            <span className="col-edition-code">{sousTitre}</span>
            <span className="col-edition-ligne">
              <strong>{e.nom}</strong>
              <span>{compte}</span>
            </span>
          </span>
          {part !== null && (
            <span className="col-jauge" role="progressbar" aria-valuenow={part} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ width: `${part}%` }} />
            </span>
          )}
        </button>
      </li>
    );
  };

  return (
    <div className="collection" data-testid="collection">
      <section className="col-editions" aria-label="Éditions">
        <h1>Collection</h1>
        <p className="col-note" data-testid="collection-total">
          {total} carte{total > 1 ? "s" : ""} dans ta collection.
        </p>
        <input type="search" placeholder="Chercher une édition…" aria-label="Chercher une édition (nom ou code)" value={recherche} onChange={(e) => (setRecherche(e.target.value), revenirAuDebut())} data-testid="apercu-recherche" />
        <div className="col-segments" role="group" aria-label="Éditions montrées">
          <button type="button" aria-pressed={!toutes} onClick={() => (setToutes(false), revenirAuDebut())} data-testid="apercu-miennes">
            Mes éditions
          </button>
          <button type="button" aria-pressed={toutes} onClick={() => (setToutes(true), revenirAuDebut())} data-testid="apercu-toutes">
            Toutes
          </button>
        </div>
        <label className="col-tri">
          Trier par
          <select value={tri} onChange={(e) => (setTri(e.target.value as TriApercu), revenirAuDebut())} data-testid="apercu-tri">
            <option value="recentes">Plus récentes</option>
            <option value="avancement">Plus avancées</option>
            <option value="reste">Moins de cartes à trouver</option>
          </select>
        </label>
        <label className="col-case">
          <input type="checkbox" checked={masquerComplets} onChange={(e) => setMasquerComplets(e.target.checked)} /> Cacher les éditions complètes
        </label>
        <ul data-testid="apercu-editions">
          {montrees.map((l) => tuileEdition(l, `${l.code.toUpperCase()} · ${l.date.slice(0, 4)}`, `${l.possedees} / ${l.total}`, pourcentage(l.possedees, l.total), "apercu-edition"))}
        </ul>
        {visibles.length === 0 && <p className="col-note">Aucune édition à boosters ne correspond.</p>}
        {visibles.length > montrer && (
          <button type="button" className="hp-secondaire" onClick={() => setMontrer((n) => n + EDITIONS_PAR_PAGE)} data-testid="apercu-plus">
            Afficher {Math.min(EDITIONS_PAR_PAGE, visibles.length - montrer)} éditions de plus
          </button>
        )}
        {autres.length > 0 && (
          <>
            <h2>Autres éditions (préconstruits, promos)</h2>
            <ul>{autres.map((h) => tuileEdition(h, h.code.toUpperCase(), `${h.possedees} carte${h.possedees > 1 ? "s" : ""}`, null, "autre-edition"))}</ul>
          </>
        )}
        {!toutes && !mot && <p className="col-note">Une édition apparaît ici dès ta première carte. « Toutes » montre aussi les autres.</p>}
        <p className="col-note">Une carte compte par édition et par numéro : une réimpression ou une illustration alternative est une carte de plus, et n'importe laquelle suffit pour un deck.</p>
      </section>
      {code !== undefined && <Classeur key={code} {...props} code={code} />}
    </div>
  );
}

function Classeur(props: {
  donnees: DonneesCollection;
  code: string;
  etat: EtatCampagne;
  collection: CarteCollection[];
  achats: Achats;
  vuAvant: number;
}) {
  const { donnees, code, etat } = props;
  useLangueCartes();
  const edition: EditionBooster | undefined = donnees.index.edition(code);
  const possedees = useMemo(() => ensembleCollection(props.collection), [props.collection]);
  const depuis = useMemo(() => new Map(props.collection.filter((c) => c.edition === code).map((c) => [c.numero, c.depuis])), [props.collection, code]);
  const [filtres, setFiltres] = useState<Filtres>(SANS_FILTRE);
  const [plusDeFiltres, setPlusDeFiltres] = useState(false);
  const [montrer, setMontrer] = useState(PAGE);
  // Numéro seulement : l'entrée est relue dans `entrees`, pour que la fiche sache que la carte vient d'être achetée.
  const [numeroDetail, setNumeroDetail] = useState<string | null>(null);
  const { cartes, erreur, recharger } = useEditions([code]);
  // Édition sans booster dans les données : on ne montre que les cartes possédées.
  const entrees = useMemo(() => {
    const liste = edition
      ? entreesEdition(donnees.index.donnees, edition, possedees)
      : props.collection
          .filter((c) => c.edition === code)
          .map<EntreeClasseur>((c) => ({ nom: c.nom, numero: c.numero, rarete: "c", couleurs: [], possedee: true }));
    return liste.sort((a, b) => comparerNumeros(a.numero, b.numero));
  }, [edition, donnees, possedees, props.collection, code]);

  const infos = useMemo<Map<string, InfosCarte> | null>(() => {
    if (!cartes) return null;
    const m = new Map<string, InfosCarte>();
    for (const e of entrees) {
      const d = cartes.get(`${code}/${e.numero.toLowerCase()}`);
      if (d) m.set(e.numero, infosDe(d));
    }
    return m;
  }, [cartes, entrees, code]);

  const detail = numeroDetail === null ? undefined : entrees.find((e) => e.numero === numeroDetail);
  const nomDe = (e: EntreeClasseur) => nomAffiche(cartes?.get(`${code}/${e.numero.toLowerCase()}`), e.nom);
  const visibles = filtrer(entrees, filtres, nomDe, infos);
  const nbPossedees = entrees.filter((e) => e.possedee).length;
  const maj = (p: Partial<Filtres>) => {
    setFiltres((f) => ({ ...f, ...p }));
    setMontrer(PAGE);
  };
  const bascule = <T,>(l: T[], v: T) => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]);
  const avance = filtresAvances(filtres);
  // Filtres repliés sous « Plus de filtres » : leur nombre reste visible quand le volet est fermé.
  const replies = filtres.raretes.length + (filtres.type ? 1 : 0) + (filtres.commandants ? 1 : 0) + (filtres.moteur !== "tous" ? 1 : 0);
  const reste = visibles.length - montrer;
  const suite = useRef<HTMLButtonElement>(null);
  // La suite du classeur arrive d'elle-même à l'approche du bas, sans tout dessiner d'un coup.
  useEffect(() => {
    const bouton = suite.current;
    if (!bouton) return;
    const o = new IntersectionObserver((v) => v.some((x) => x.isIntersecting) && setMontrer((n) => n + PAGE), { root: bouton.closest(".col-classeur"), rootMargin: "600px" });
    o.observe(bouton);
    return () => o.disconnect();
  }, [montrer, reste > 0]);

  return (
    <section className="col-classeur" aria-label="Classeur">
      <div className="col-titre">
        <h2>{edition?.nom ?? donnees.nomsPrecons.get(code) ?? code.toUpperCase()}</h2>
        <span data-testid="classeur-progression">
          {nbPossedees} carte{nbPossedees > 1 ? "s" : ""}
          {edition ? ` sur ${entrees.length}` : ""}
        </span>
      </div>
      <div className="col-filtres" data-testid="classeur-filtres">
        <input type="search" placeholder="Nom de la carte" aria-label="Chercher une carte" value={filtres.recherche} onChange={(e) => maj({ recherche: e.target.value })} data-testid="filtre-nom" />
        <span className="col-couleurs" role="group" aria-label="Filtrer par couleur">
          {([...COULEURS, "C"] as Couleur[]).map((c) => (
            <button key={c} type="button" aria-pressed={filtres.couleurs.includes(c)} aria-label={NOM_COULEUR[c]} title={NOM_COULEUR[c]} onClick={() => maj({ couleurs: bascule(filtres.couleurs, c) })} data-testid={`filtre-couleur-${c}`}>
              <span style={{ background: TEINTE_COULEUR[c] }} />
            </button>
          ))}
        </span>
        <span className="col-segments" role="group" aria-label="Possession">
          {POSSESSIONS.map(([valeur, nom]) => (
            <button key={valeur} type="button" aria-pressed={filtres.possession === valeur} onClick={() => maj({ possession: valeur })} data-testid={`filtre-possession-${valeur}`}>
              {nom}
            </button>
          ))}
        </span>
        <button type="button" className="hp-secondaire" aria-expanded={plusDeFiltres} onClick={() => setPlusDeFiltres((v) => !v)} data-testid="filtres-plus">
          Plus de filtres{replies > 0 ? ` (${replies})` : ""}
        </button>
        {(replies > 0 || filtres.recherche || filtres.couleurs.length > 0 || filtres.possession !== "toutes") && (
          <button type="button" className="hp-secondaire" onClick={() => maj(SANS_FILTRE)}>
            Effacer les filtres
          </button>
        )}
      </div>
      {plusDeFiltres && (
        <div className="col-filtres col-volet">
          <span className="col-segments" role="group" aria-label="Rareté">
            {(["c", "u", "r", "m"] as Rarete[]).map((r) => (
              <button key={r} type="button" aria-pressed={filtres.raretes.includes(r)} onClick={() => maj({ raretes: bascule(filtres.raretes, r) })} data-testid={`filtre-rarete-${r}`}>
                {RARETES[r]}
              </button>
            ))}
          </span>
          <select value={filtres.type} onChange={(e) => maj({ type: e.target.value })} aria-label="Type" data-testid="filtre-type">
            <option value="">Tous les types</option>
            {TYPES.map(([type, nom]) => (
              <option key={type} value={type}>
                {nom}
              </option>
            ))}
          </select>
          <select value={filtres.moteur} onChange={(e) => maj({ moteur: e.target.value as Filtres["moteur"] })} aria-label="Moteur" data-testid="filtre-moteur">
            <option value="tous">Gérées ou non par le moteur</option>
            <option value="geres">Gérées par le moteur</option>
            <option value="non-geres">Pas (entièrement) gérées</option>
          </select>
          <label className="col-case">
            <input type="checkbox" checked={filtres.commandants} onChange={(e) => maj({ commandants: e.target.checked })} data-testid="filtre-commandants" /> Commandants possibles
          </label>
        </div>
      )}
      {erreur && (
        <div className="camp-alerte" role="alert">
          <p>Les images et les types des cartes n'ont pas pu être chargés ({erreur}).</p>
          <button onClick={recharger}>Réessayer</button>
        </div>
      )}
      {avance && !infos && !erreur && <p className="col-note">Chargement des cartes de l'édition pour appliquer les filtres…</p>}
      <p className="col-note" data-testid="classeur-compte">
        {visibles.length} carte{visibles.length > 1 ? "s" : ""} affichée{visibles.length > 1 ? "s" : ""}
      </p>
      <div className="col-grille" data-testid="classeur-grille">
        {visibles.slice(0, montrer).map((e) => (
          <Tuile
            key={e.numero}
            data={cartes?.get(`${code}/${e.numero.toLowerCase()}`)}
            nom={e.nom}
            rarete={e.rarete}
            grisee={!e.possedee}
            prix={!e.possedee && edition ? prixCarte(etat, e.rarete) : undefined}
            nouveau={e.possedee && props.vuAvant > 0 && (depuis.get(e.numero) ?? 0) > props.vuAvant}
            onClick={() => setNumeroDetail(e.numero)}
            testid={e.possedee ? "carte-possedee" : "carte-manquante"}
          />
        ))}
      </div>
      {visibles.length === 0 && !(avance && !infos) && <p>Aucune carte ne correspond à ces filtres.</p>}
      {reste > 0 && (
        <button ref={suite} type="button" className="hp-secondaire col-plus" onClick={() => setMontrer((n) => n + PAGE)} data-testid="classeur-plus">
          Afficher {Math.min(PAGE, reste)} cartes de plus ({reste} restantes)
        </button>
      )}
      <p className="col-credit">Cartes © Wizards of the Coast.</p>
      {detail && <Detail entree={detail} code={code} donnees={donnees} collection={props.collection} etat={etat} achats={props.achats} data={cartes?.get(`${code}/${detail.numero.toLowerCase()}`)} onFermer={() => setNumeroDetail(null)} />}
    </section>
  );
}

/** Détail d'une carte : zoom, éditions où la trouver, achat à l'unité si elle manque. */
function Detail(props: {
  entree: EntreeClasseur;
  code: string;
  donnees: DonneesCollection;
  collection: CarteCollection[];
  etat: EtatCampagne;
  achats: Achats;
  data: import("@magic-trims/core").CardData | undefined;
  onFermer(): void;
}) {
  const { entree: e, achats, etat } = props;
  useLangueCartes();
  const [confirme, setConfirme] = useState(false);
  useEchap(props.onFermer);
  const où: OuTrouver = useMemo(() => props.donnees.recherche.ouTrouver(e.nom), [props.donnees, e.nom]);
  const possede = e.possedee;
  const autres = props.collection.filter((c) => cleNomCarte(c.nom) === cleNomCarte(e.nom) && cleCarte(c.edition, c.numero) !== cleCarte(props.code, e.numero));
  const prix = prixCarte(etat, e.rarete);
  const bloque = achats.enCours || !!achats.enAttente;
  // Seules les éditions à boosters vendent des cartes à l'unité.
  const vendue = !!props.donnees.index.edition(props.code);
  const image = imageCarte(props.data, "large");
  const nom = nomAffiche(props.data, e.nom);
  // Une fois la carte achetée, plus rien à confirmer : la fiche la montre dans la collection.
  useEffect(() => {
    if (possede) setConfirme(false);
  }, [possede]);
  return (
    <div className="col-detail" role="dialog" aria-label={nom} data-testid="detail-carte" onMouseDown={props.onFermer}>
      <div className="col-detail-corps" onMouseDown={(ev) => ev.stopPropagation()}>
        <div className="col-detail-image">{image ? <img src={image} alt={nom} draggable={false} /> : <div className="camp-tuile-nom">{nom}</div>}</div>
        <div className="col-detail-texte">
          <h2>{nom}</h2>
          <span className="col-note">
            {props.code.toUpperCase()} {e.numero}, {(RARETES[e.rarete] ?? e.rarete).toLowerCase()}
          </span>
          <strong data-testid="detail-possession">{possede ? "Dans ta collection" : etat.pieces < prix && vendue ? `Il te manque ${prix - etat.pieces} pièces` : "Tu ne l'as pas encore"}</strong>
          {autres.length > 0 && (
            <span className="col-note" data-testid="detail-autres">
              Tu possèdes déjà ce nom dans {autres.length === 1 ? "une autre impression" : `${autres.length} autres impressions`} ({autres.slice(0, 4).map((c) => `${c.edition.toUpperCase()} ${c.numero}`).join(", ")}) : n'importe laquelle suffit pour un deck.
            </span>
          )}
          <h3>Où la trouver</h3>
          <ul data-testid="detail-trouver">
            {où.editions.map((x) => (
              <li key={x.code}>
                Booster {x.nom} ({x.code.toUpperCase()}, {x.date.slice(0, 4)}) · {RARETES[x.rarete] ?? x.rarete}
              </li>
            ))}
            {où.precons.map((p) => (
              <li key={p.id}>Préconstruit {p.nom} ({p.edition.toUpperCase()})</li>
            ))}
            {où.exclusiveDe.map((x) => (
              <li key={`${x.editionBooster}/${x.editionPrecon}`}>Exclusive d'un préconstruit ({x.editionPrecon.toUpperCase()}) : petite chance dans un booster {x.editionBooster.toUpperCase()}</li>
            ))}
            {où.editions.length + où.precons.length + où.exclusiveDe.length === 0 && <li className="col-note">Aucune source connue dans les données.</li>}
          </ul>
          <div className="col-detail-actions">
            {!possede && vendue && (
              <>
                <MessagesAchat achats={achats} />
                {!confirme ? (
                  <button className="col-acheter" disabled={bloque || etat.pieces < prix} title={etat.pieces < prix ? "Pas assez de pièces" : undefined} onClick={() => setConfirme(true)} data-testid="detail-acheter">
                    Acheter, {prix} pièces
                  </button>
                ) : (
                  <div className="camp-confirmer">
                    <p>
                      Acheter {nom} ({props.code.toUpperCase()} {e.numero}) pour {prix} pièces ? Il te restera {etat.pieces - prix} pièces.
                    </p>
                    <div className="row">
                      <button className="primary" disabled={bloque} onClick={() => void achats.lancer({ type: "carte", nom: e.nom, edition: props.code, numero: e.numero })} data-testid="detail-confirmer">
                        Confirmer l'achat
                      </button>
                      <button onClick={() => setConfirme(false)}>Annuler</button>
                    </div>
                  </div>
                )}
              </>
            )}
            <button type="button" className="hp-secondaire" onClick={props.onFermer}>
              Fermer
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

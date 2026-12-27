import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
import { useEchap } from "../components/useEchap";
import { MessagesAchat } from "./Depart";
import { RARETES, Tuile } from "./Tuile";
import type { Achats } from "./useCampagne";

const PAGE = 60;
const NOM_COULEUR: Record<Couleur, string> = { W: "Blanc", U: "Bleu", B: "Noir", R: "Rouge", G: "Vert", C: "Incolore" };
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

function Barre(props: { possedees: number; total: number }) {
  const p = pourcentage(props.possedees, props.total);
  return (
    <span className="camp-barre" role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ width: `${p}%` }} />
    </span>
  );
}

/** Écran Collection : vue d'ensemble des éditions, puis classeur d'une édition avec filtres et détail d'une carte. */
export function Collection(props: { compte: string; etat: EtatCampagne; collection: CarteCollection[]; achats: Achats }) {
  const { donnees, erreur } = useDonneesCollection();
  const [edition, setEdition] = useState<string | null>(null);
  // « Nouveau » : cartes entrées depuis la dernière fois que cet écran a été fermé (mesuré une fois à l'ouverture).
  const [vuAvant] = useState(() => lireVu(props.compte));
  useEffect(() => () => ecrireVu(props.compte), [props.compte]);

  // Hauteur de la liste des éditions, retrouvée au retour d'un classeur (qui, lui, s'ouvre par le haut).
  const racine = useRef<HTMLDivElement>(null);
  const hauteur = useRef(0);
  const page = () => racine.current?.closest(".home") ?? null;
  const ouvrir = (code: string) => {
    hauteur.current = page()?.scrollTop ?? 0;
    setEdition(code);
  };
  useLayoutEffect(() => {
    const p = page();
    if (!p) return;
    if (edition === null) p.scrollTop = hauteur.current;
    else p.scrollTop = Math.min(hauteur.current, p.scrollTop + racine.current!.getBoundingClientRect().top - p.getBoundingClientRect().top);
  }, [edition]);

  if (erreur) return <p className="camp-alerte">Les données des éditions n'ont pas pu être chargées. Relance l'appli puis réessaie.</p>;
  if (!donnees) return <p className="hint">Chargement des éditions…</p>;
  return (
    <div ref={racine}>
      {/* La liste reste montée derrière un classeur : recherche et tri sont retrouvés au retour. */}
      <div style={edition === null ? undefined : { display: "none" }}>
        <Apercu donnees={donnees} collection={props.collection} onOuvrir={ouvrir} />
      </div>
      {edition !== null && <Classeur key={edition} donnees={donnees} code={edition} {...props} vuAvant={vuAvant} onRetour={() => setEdition(null)} />}
    </div>
  );
}

type TriApercu = "recentes" | "avancement" | "reste";

function Apercu(props: { donnees: DonneesCollection; collection: CarteCollection[]; onOuvrir(code: string): void }) {
  const [recherche, setRecherche] = useState("");
  const [tri, setTri] = useState<TriApercu>("recentes");
  const [masquerComplets, setMasquerComplets] = useState(false);
  const parEdition = useMemo(() => compteParEdition(props.collection), [props.collection]);
  const lignes = useMemo(() => apercuEditions(props.donnees.index.donnees, parEdition), [props.donnees, parEdition]);
  const hors = useMemo(() => editionsHorsBoosters(props.donnees.index.donnees, parEdition), [props.donnees, parEdition]);
  const mot = sansAccents(recherche.trim());
  const visibles = lignes
    .filter((l) => !mot || sansAccents(l.nom).includes(mot) || l.code.includes(mot))
    .filter((l) => !masquerComplets || l.possedees < l.total)
    .sort((a, b) => {
      if (tri === "avancement") return b.possedees / b.total - a.possedees / a.total;
      if (tri === "reste") return a.total - a.possedees - (b.total - b.possedees);
      return 0;
    });
  const total = props.collection.length;
  return (
    <>
      <p className="hint" data-testid="collection-total">
        {total} carte{total > 1 ? "s" : ""} dans ta collection. Une carte compte par édition et par numéro : une réimpression ou une illustration alternative est une carte de plus, et n'importe laquelle suffit pour un deck.
      </p>
      <div className="camp-filtres">
        <input type="search" placeholder="Chercher une édition…" value={recherche} onChange={(e) => setRecherche(e.target.value)} data-testid="apercu-recherche" />
        <label>
          Trier par{" "}
          <select value={tri} onChange={(e) => setTri(e.target.value as TriApercu)}>
            <option value="recentes">Plus récentes</option>
            <option value="avancement">Plus avancées</option>
            <option value="reste">Moins de cartes à trouver</option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={masquerComplets} onChange={(e) => setMasquerComplets(e.target.checked)} /> Cacher les éditions complètes
        </label>
      </div>
      <ul className="camp-editions" data-testid="apercu-editions">
        {visibles.map((l) => (
          <li key={l.code}>
            <button className="camp-edition" onClick={() => props.onOuvrir(l.code)} data-testid="apercu-edition" data-code={l.code}>
              <span className="camp-edition-nom">{l.nom}</span>
              <span className="hint">
                {l.code.toUpperCase()} · {l.date.slice(0, 4)}
              </span>
              <Barre possedees={l.possedees} total={l.total} />
              <span className="camp-edition-compte">
                {l.possedees} / {l.total} · {pourcentage(l.possedees, l.total)} %
              </span>
            </button>
          </li>
        ))}
        {visibles.length === 0 && <li className="hint">Aucune édition ne correspond.</li>}
      </ul>
      {hors.length > 0 && (
        <>
          <h3>Autres éditions (préconstruits, promos)</h3>
          <ul className="camp-editions">
            {hors.map((h) => (
              <li key={h.code}>
                <button className="camp-edition" onClick={() => props.onOuvrir(h.code)} data-code={h.code}>
                  <span className="camp-edition-nom">{props.donnees.nomsPrecons.get(h.code) ?? h.code.toUpperCase()}</span>
                  <span className="camp-edition-compte">{h.possedees} carte{h.possedees > 1 ? "s" : ""}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Classeur(props: {
  donnees: DonneesCollection;
  code: string;
  compte: string;
  etat: EtatCampagne;
  collection: CarteCollection[];
  achats: Achats;
  vuAvant: number;
  onRetour(): void;
}) {
  const { donnees, code } = props;
  useLangueCartes();
  const edition: EditionBooster | undefined = donnees.index.edition(code);
  const possedees = useMemo(() => ensembleCollection(props.collection), [props.collection]);
  const depuis = useMemo(() => new Map(props.collection.filter((c) => c.edition === code).map((c) => [c.numero, c.depuis])), [props.collection, code]);
  const [filtres, setFiltres] = useState<Filtres>(SANS_FILTRE);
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

  return (
    <>
      <div className="row">
        <button onClick={props.onRetour} data-testid="classeur-retour">
          ← Toutes les éditions
        </button>
        <h3 className="camp-classeur-titre">{edition?.nom ?? donnees.nomsPrecons.get(code) ?? code.toUpperCase()}</h3>
        <span className="badge" data-testid="classeur-progression">
          {edition ? `${nbPossedees} / ${entrees.length}` : `${nbPossedees} carte${nbPossedees > 1 ? "s" : ""}`}
        </span>
        {edition && <Barre possedees={nbPossedees} total={entrees.length} />}
      </div>
      <div className="camp-filtres" data-testid="classeur-filtres">
        <input type="search" placeholder="Nom de la carte…" value={filtres.recherche} onChange={(e) => maj({ recherche: e.target.value })} data-testid="filtre-nom" />
        <span className="camp-pastilles" aria-label="Couleur">
          {([...COULEURS, "C"] as Couleur[]).map((c) => (
            <button key={c} className={`camp-pastille ${filtres.couleurs.includes(c) ? "actif" : ""}`} aria-pressed={filtres.couleurs.includes(c)} onClick={() => maj({ couleurs: bascule(filtres.couleurs, c) })} title={NOM_COULEUR[c]} data-testid={`filtre-couleur-${c}`}>
              {c}
            </button>
          ))}
        </span>
        <span className="camp-pastilles" aria-label="Rareté">
          {(["c", "u", "r", "m"] as Rarete[]).map((r) => (
            <button key={r} className={`camp-pastille ${filtres.raretes.includes(r) ? "actif" : ""}`} aria-pressed={filtres.raretes.includes(r)} onClick={() => maj({ raretes: bascule(filtres.raretes, r) })} title={RARETES[r]} data-testid={`filtre-rarete-${r}`}>
              {r.toUpperCase()}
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
        <select value={filtres.possession} onChange={(e) => maj({ possession: e.target.value as Filtres["possession"] })} aria-label="Possession" data-testid="filtre-possession">
          <option value="toutes">Possédées et manquantes</option>
          <option value="possedees">Possédées</option>
          <option value="manquantes">Manquantes</option>
        </select>
        <label>
          <input type="checkbox" checked={filtres.commandants} onChange={(e) => maj({ commandants: e.target.checked })} data-testid="filtre-commandants" /> Commandants possibles
        </label>
        <select value={filtres.moteur} onChange={(e) => maj({ moteur: e.target.value as Filtres["moteur"] })} aria-label="Moteur" data-testid="filtre-moteur">
          <option value="tous">Gérées ou non par le moteur</option>
          <option value="geres">Gérées par le moteur</option>
          <option value="non-geres">Pas (entièrement) gérées</option>
        </select>
        <button onClick={() => maj(SANS_FILTRE)}>Effacer les filtres</button>
      </div>
      {erreur && (
        <div className="camp-alerte" role="alert">
          <p>Les images et les types des cartes n'ont pas pu être chargés ({erreur}).</p>
          <button onClick={recharger}>Réessayer</button>
        </div>
      )}
      {avance && !infos && !erreur && <p className="hint">Chargement des cartes de l'édition pour appliquer les filtres…</p>}
      <p className="hint" data-testid="classeur-compte">
        {visibles.length} carte{visibles.length > 1 ? "s" : ""} affichée{visibles.length > 1 ? "s" : ""}
      </p>
      <div className="camp-grille" data-testid="classeur-grille">
        {visibles.slice(0, montrer).map((e) => (
          <Tuile
            key={e.numero}
            data={cartes?.get(`${code}/${e.numero.toLowerCase()}`)}
            nom={e.nom}
            rarete={e.rarete}
            grisee={!e.possedee}
            nouveau={e.possedee && props.vuAvant > 0 && (depuis.get(e.numero) ?? 0) > props.vuAvant}
            onClick={() => setNumeroDetail(e.numero)}
            testid={e.possedee ? "carte-possedee" : "carte-manquante"}
          />
        ))}
      </div>
      {visibles.length > montrer && (
        <div className="row">
          <button onClick={() => setMontrer((n) => n + PAGE)} data-testid="classeur-plus">
            Afficher {Math.min(PAGE, visibles.length - montrer)} cartes de plus ({visibles.length - montrer} restantes)
          </button>
        </div>
      )}
      {detail && <Detail entree={detail} code={code} donnees={donnees} collection={props.collection} etat={props.etat} achats={props.achats} data={cartes?.get(`${code}/${detail.numero.toLowerCase()}`)} onFermer={() => setNumeroDetail(null)} />}
    </>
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
  const rareteAchat = (e.rarete === "s" ? "r" : e.rarete) as "c" | "u" | "r" | "m";
  const prix = etat.tarifs.carte[rareteAchat];
  const bloque = achats.enCours || !!achats.enAttente;
  const image = imageCarte(props.data, "large");
  const nom = nomAffiche(props.data, e.nom);
  // Une fois la carte achetée, plus rien à confirmer : la fiche la montre dans la collection.
  useEffect(() => {
    if (possede) setConfirme(false);
  }, [possede]);
  return (
    <div className="camp-detail" role="dialog" aria-label={nom} data-testid="detail-carte" onMouseDown={props.onFermer}>
      <div className="camp-detail-corps" onMouseDown={(ev) => ev.stopPropagation()}>
        <button className="camp-detail-fermer" onClick={props.onFermer} aria-label="Fermer">
          ✕
        </button>
        <div className="camp-detail-image">{image ? <img src={image} alt={nom} draggable={false} /> : <div className="camp-tuile-nom">{nom}</div>}</div>
        <div className="camp-detail-texte">
          <h3>{nom}</h3>
          <p className="hint">
            {props.code.toUpperCase()} {e.numero} · {RARETES[e.rarete] ?? e.rarete}
          </p>
          <p data-testid="detail-possession">{possede ? "✅ Dans ta collection." : "Tu ne possèdes pas cette carte."}</p>
          {autres.length > 0 && (
            <p className="hint" data-testid="detail-autres">
              Tu possèdes déjà ce nom dans {autres.length === 1 ? "une autre impression" : `${autres.length} autres impressions`} ({autres.slice(0, 4).map((c) => `${c.edition.toUpperCase()} ${c.numero}`).join(", ")}) : n'importe laquelle suffit pour un deck.
            </p>
          )}
          <h4>Où la trouver</h4>
          <ul className="camp-trouver" data-testid="detail-trouver">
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
            {où.editions.length + où.precons.length + où.exclusiveDe.length === 0 && <li className="hint">Aucune source connue dans les données.</li>}
          </ul>
          {!possede && props.donnees.index.edition(props.code) && (
            <>
              <MessagesAchat achats={achats} />
              {!confirme ? (
                <button className="primary" disabled={bloque || etat.pieces < prix} title={etat.pieces < prix ? "Pas assez de pièces" : undefined} onClick={() => setConfirme(true)} data-testid="detail-acheter">
                  Acheter cette carte · {prix} 🪙
                </button>
              ) : (
                <div className="camp-confirmer">
                  <p>
                    Acheter {nom} ({props.code.toUpperCase()} {e.numero}) pour {prix} 🪙 ? Il te restera {etat.pieces - prix} 🪙.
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
        </div>
      </div>
    </div>
  );
}

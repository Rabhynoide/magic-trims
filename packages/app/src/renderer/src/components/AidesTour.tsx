/**
 * Les deux aides des tours adverses, dans la colonne de droite (maquette validée par le user) : le sort
 * adverse montré en grand quelques secondes, et le résumé depuis ton dernier tour. Rien n'attend rien :
 * la priorité et les touches marchent pendant l'affichage.
 */
import { useEffect, useSyncExternalStore } from "react";
import type { GameView } from "@magic-trims/core";
import { cardArt, cardImage, cardName, cardText, localizeLogMessage } from "../cards";
import { animationPrefs } from "../animations";
import { DISGUISE_IMAGE } from "../disguise-image";
import { ui, useUi } from "../ui-store";
import { useQuestionActive } from "../screens/table/dock";
import { aidesTour, useAidesTour } from "../tour-adverse-store";
import type { CarteVue, Destination, LigneAdverse, LigneToi, Resume, SortVu } from "../tour-adverse";
import { ManaText } from "./ManaText";

/** Au plus ce nombre de cartes nommées par liste ; la suite est dans le journal. */
const PLAFOND = 6;

/** La vue, complétée des données d'une carte qui l'a peut-être quittée. */
const avecDonnees = (view: GameView, c: CarteVue): GameView => (!c.data || view.cardData[c.card.hidden ? "" : c.card.cardId] ? view : { ...view, cardData: { ...view.cardData, [c.data.id]: c.data } });

const nomDe = (view: GameView, c: CarteVue): string => (c.card.hidden ? "une carte face cachée" : cardName(avecDonnees(view, c), c.card));

const survol = (view: GameView, c: CarteVue) => {
  const card = c.card;
  if (card.hidden || !view.cardData[card.cardId]) return {};
  return {
    onMouseEnter: (e: React.MouseEvent) => ui.hoverCard(card, e.currentTarget as HTMLElement),
    onMouseLeave: () => ui.cancelZoom(),
  };
};

function Vignette(props: { view: GameView; carte: CarteVue }) {
  const img = cardArt(avecDonnees(props.view, props.carte), props.carte.card);
  return img ? <img className="aide-art" src={img} alt="" {...survol(props.view, props.carte)} /> : <span className="aide-art card-back" />;
}

const nomJoueur = (view: GameView, id: string): string => view.players[id]?.name ?? "?";

function Cibles(props: { view: GameView; sort: SortVu }) {
  const { view, sort } = props;
  if (sort.cibles.length === 0) return <p>Sans cible</p>;
  return (
    <p>
      Cible{sort.cibles.length > 1 ? "s" : ""} :{" "}
      {sort.cibles.map((c, i) => (
        <span key={i}>
          {i > 0 && ", "}
          <b>{"joueur" in c ? (c.joueur === view.viewerId ? "toi" : nomJoueur(view, c.joueur)) : nomDe(view, c.carte)}</b>
          {"carte" in c && c.carte.controllerId !== view.viewerId && ` (${nomJoueur(view, c.carte.controllerId)})`}
        </span>
      ))}
    </p>
  );
}

function SortEnGrand(props: { view: GameView; sort: SortVu; precedents: SortVu[] }) {
  const { view, sort, precedents } = props;
  const animations = useSyncExternalStore(animationPrefs.subscribe, animationPrefs.getLevel);
  const { carte } = sort;
  const vue = avecDonnees(view, carte);
  const image = carte.card.hidden ? (carte.card.disguise ? DISGUISE_IMAGE : null) : cardImage(vue, carte.card, "large");
  const texte = !carte.card.hidden && carte.data ? cardText(carte.data, carte.card.faceIndex).oracleText : "";
  return (
    <>
      <section className={`sort-grand ${sort.meVise ? "vise" : ""} anim-${animations}`} aria-label="Sort adverse" data-testid="sort-grand" key={carte.id} data-grand-id={carte.id}>
        <header>
          {nomJoueur(view, carte.controllerId)} {sort.meVise ? "te vise" : "lance"}
        </header>
        {image ? <img className="sort-carte" src={image} alt={nomDe(view, carte)} /> : <div className="sort-carte card-back">{nomDe(view, carte)}</div>}
        {/* Petite fenêtre : la carte entière serait illisible, on écrit son nom et son texte. */}
        <div className="sort-lire">
          <Vignette view={view} carte={carte} />
          <strong>{nomDe(view, carte)}</strong>
          <ManaText text={texte} />
        </div>
        <Cibles view={view} sort={sort} />
      </section>
      {precedents.length > 0 && (
        <div className="sort-precedents">
          <span>Juste avant</span>
          {precedents.map((s) => (
            <Vignette key={s.carte.id} view={view} carte={s.carte} />
          ))}
        </div>
      )}
    </>
  );
}

const OU: Record<Exclude<Destination, object>, string> = {
  cimetiere: "au cimetière",
  exil: "en exil",
  main: "en main",
  commandement: "en zone de commandement",
  parti: "parti du champ de bataille",
};
const ou = (view: GameView, v: Destination): string => (typeof v === "string" ? OU[v] : `pris par ${nomJoueur(view, v.prisPar)}`);

/** La carte nommée par le journal (nom anglais écrit par le moteur), pour son illustration. */
function carteNommee(view: GameView, nom: string): CarteVue | null {
  for (const data of Object.values(view.cardData)) {
    const face = data.faces?.findIndex((f) => f.name === nom) ?? -1;
    if (data.name !== nom && face < 0) continue;
    return { id: data.id, controllerId: "", data, card: { hidden: false, cardId: data.id, faceIndex: Math.max(face, 0) } as CarteVue["card"] };
  }
  return null;
}

function eclairer(id: string, oui: boolean) {
  document.querySelector(`[data-instance-id="${CSS.escape(id)}"]`)?.classList.toggle("vu", oui);
}

function LigneMoi(props: { view: GameView; ligne: LigneToi }) {
  const { view, ligne } = props;
  if (ligne.genre === "permanent") {
    return (
      <li onMouseEnter={() => eclairer(ligne.carte.id, true)} onMouseLeave={() => eclairer(ligne.carte.id, false)}>
        <Vignette view={view} carte={ligne.carte} />
        <span>
          <b>{nomDe(view, ligne.carte)}</b> {ou(view, ligne.vers)}
        </span>
      </li>
    );
  }
  const source = carteNommee(view, ligne.source);
  const unite = ligne.genre === "poison" ? "marqueur poison" : ligne.genre === "perte" ? "PV perdu" : "blessure";
  return (
    <li>
      {source && <Vignette view={view} carte={source} />}
      <span>
        <b>{source ? nomDe(view, source) : localizeLogMessage(view, ligne.source)}</b> : {ligne.montant}{" "}
        {ligne.montant > 1 ? unite.replace(/marqueur|perdu|blessure/g, "$&s") : unite}
      </span>
      {ligne.genre !== "poison" && <em>−{ligne.montant}</em>}
    </li>
  );
}

/** Noms des cartes, identiques regroupés (« 3 × Elfe »), plafonnés. */
function Noms(props: { view: GameView; cartes: { carte: CarteVue; suite?: string }[] }) {
  const { view } = props;
  const groupes = new Map<string, { carte: CarteVue; nom: string; suite: string; n: number }>();
  for (const { carte, suite = "" } of props.cartes) {
    const nom = nomDe(view, carte);
    const g = groupes.get(`${nom} ${suite}`);
    if (g) g.n++;
    else groupes.set(`${nom} ${suite}`, { carte, nom, suite, n: 1 });
  }
  const liste = [...groupes.values()];
  return (
    <>
      {liste.slice(0, PLAFOND).map((g, i) => (
        <span key={i}>
          {i > 0 && ", "}
          <span className="aide-nom" {...survol(view, g.carte)}>
            {g.n > 1 && `${g.n} × `}
            {g.nom}
          </span>
          {g.suite && ` (${g.suite})`}
        </span>
      ))}
      {liste.length > PLAFOND && ` et ${liste.length - PLAFOND} de plus (voir le journal)`}
    </>
  );
}

function LigneAdversaire(props: { view: GameView; ligne: LigneAdverse }) {
  const { view, ligne } = props;
  const parts = [
    ligne.lances.length > 0 && (
      <>
        a lancé <Noms view={view} cartes={ligne.lances.map((carte) => ({ carte }))} />
      </>
    ),
    ligne.arrives.length > 0 && (
      <>
        en jeu : <Noms view={view} cartes={ligne.arrives.map((carte) => ({ carte }))} />
      </>
    ),
    ligne.perdus.length > 0 && (
      <>
        perdu : <Noms view={view} cartes={ligne.perdus.map((p) => ({ carte: p.carte, suite: ou(view, p.vers) }))} />
      </>
    ),
    ligne.pvAvant !== ligne.pvApres && `PV ${ligne.pvAvant} → ${ligne.pvApres}`,
  ].filter(Boolean);
  return (
    <li className="aide-adversaire">
      <span>
        <b>{nomJoueur(view, ligne.joueur)}</b>{" "}
        {parts.map((p, i) => (
          <span key={i}>
            {i > 0 && " · "}
            {p}
          </span>
        ))}
      </span>
    </li>
  );
}

function ResumeTour(props: { view: GameView; resume: Resume }) {
  const { view, resume } = props;
  return (
    <section className="resume-tour" aria-label="Résumé" data-testid="resume-tour">
      <header>
        <span>Depuis ton dernier tour</span>
        <button type="button" aria-label="Fermer le résumé" data-testid="fermer-resume" onClick={aidesTour.basculerResume}>
          ✕
        </button>
      </header>
      <div className="resume-corps">
        {resume.pvAvant !== resume.pvApres && (
          <div className="resume-pv">
            <span>Tes PV</span>
            <b>
              {resume.pvAvant} → {resume.pvApres}
            </b>
          </div>
        )}
        <ul>
          {resume.toi.map((l, i) => (
            <LigneMoi key={i} view={view} ligne={l} />
          ))}
          {resume.adversaires.map((l) => (
            <LigneAdversaire key={l.joueur} view={view} ligne={l} />
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Une question ou un ciblage en cours : les aides laissent la place. */
function useOccupe(): boolean {
  const question = useQuestionActive();
  const { targeting, boardPick, modes, manaPick, prompt } = useUi();
  return question || Boolean(targeting || boardPick || modes || manaPick || prompt);
}

/** Le contenu haut de la colonne de droite : le sort en grand à la place de la pile, sinon le résumé sous elle. */
export function AidesTour(props: { view: GameView; children: React.ReactNode }) {
  const { view } = props;
  const { suivi, file, precedents } = useAidesTour();
  const occupe = useOccupe();
  const sort = file[0];
  // Question ou ciblage qui commence : le grand sort ne revient pas ensuite, il est dans la pile.
  useEffect(() => {
    if (occupe) aidesTour.effacerSorts();
  }, [occupe, sort]);
  if (sort && !occupe) return <SortEnGrand view={view} sort={sort} precedents={precedents} />;
  const resume = suivi?.resume;
  return (
    <>
      {props.children}
      {resume && !suivi.ferme && !occupe && view.outcome.winners === null && <ResumeTour view={view} resume={resume} />}
    </>
  );
}

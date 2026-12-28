import { useEffect, useRef, useState } from "react";
import { useEchap } from "../../components/useEchap";
import { de } from "../../francais";
import { choixBloquant, useAttendus } from "./attendus";
import { combatDamageStep, isArchenemy, RESPONSE_STEPS, STEP_LABELS, tableEventFromLog, type TableEvent, priorityStopsOf, playersChoosingOpeningHand, TURN_PHASES, type GameView, type TurnStep, type AutoPassMode } from "@magic-trims/core";
import { CardLanguageSelect } from "../../components/CardLanguage";
import { SoundSettings } from "../../components/SoundSettings";
import { BackgroundSettings } from "../../components/BackgroundSettings";
import { MusicSettings } from "../../components/MusicSettings";
import { AudioSettings } from "../../components/AudioSettings";
import { AnimationSettings } from "../../components/AnimationSettings";
import { session } from "../../session";
import { BoutonRevanche } from "../../components/EndScreen";
import { questionAbandon, questionQuitterPartie } from "../../sortie";
import { act, hasPriority, sameSide } from "./utils";
import { ManualManaToggle } from "./panneaux";
import { BugReportButton } from "../../components/BugReport";
import { useUi } from "../../ui-store";
import { CoinFlip, DieRoll, PlanarDieRoll } from "../../components/DieRoll";

/** Événements publics du journal (pile ou face, dé, vote) : mis en file pour que chaque jet soit montré, l'un après l'autre. */
function useTableEvent(view: GameView): (TableEvent & { key: number }) | null {
  const last = view.log.length > 0 ? view.log[view.log.length - 1]!.seq : 0;
  const seen = useRef(last);
  const [queue, setQueue] = useState<(TableEvent & { key: number })[]>([]);
  useEffect(() => {
    if (last <= seen.current) {
      seen.current = last;
      return;
    }
    const fresh = view.log.filter((e) => e.seq > seen.current);
    seen.current = last;
    const found: (TableEvent & { key: number })[] = [];
    for (const e of fresh) {
      const ev = tableEventFromLog(e.message);
      if (ev) found.push({ ...ev, key: e.seq });
    }
    if (found.length > 0) setQueue((q) => [...q, ...found].slice(-12));
  }, [last]);
  const event = queue[0] ?? null;
  const waiting = queue.length > 1;
  useEffect(() => {
    if (!event) return;
    // Un jet suivi d'un autre cède la place plus vite (le temps de voir le résultat).
    const t = setTimeout(() => setQueue((q) => q.slice(1)), waiting ? 2200 : 4000);
    return () => clearTimeout(t);
  }, [event?.key, waiting]);
  return event;
}

function Icone(props: { d: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={props.d} />
    </svg>
  );
}

/** Libellés courts de la frise (le libellé complet est dans l'infobulle). */
const FRISE_LABELS: Record<TurnStep, string> = {
  untap: "Dégagement",
  upkeep: "Entretien",
  draw: "Pioche",
  main1: "Principale",
  beginCombat: "Combat",
  declareAttackers: "Attaque",
  declareBlockers: "Blocage",
  combatDamage: "Blessures",
  endCombat: "Fin combat",
  main2: "Principale",
  end: "Fin",
  cleanup: "Nettoyage",
};

/**
 * Frise du tour, entre les adversaires et soi : numéro du tour et à qui il est,
 * toutes les étapes du tour (l'étape en cours dans un cadre doré). Un clic sur
 * une des étapes où l'on peut répondre pose ou retire l'arrêt de ce joueur
 * (réglage du client : on reçoit la priorité à cette étape pendant le tour des
 * autres, avec ou sans éphémère). Rien ici ne dépend de la main d'un joueur.
 */
export function TurnBand(props: {
  view: GameView;
  isActive: boolean;
  /** Bouton du journal (fermé par défaut), avec les messages de discussion non lus. Absent en relecture. */
  journal?: { ouvert: boolean; nonLus: number; basculer: () => void };
  /** Menu de réglages et de partie, à droite de la frise. */
  menu?: React.ReactNode;
}) {
  const { view } = props;
  const meState = view.players[view.viewerId];
  const stops = meState ? priorityStopsOf(meState) : [];
  // Tours partagés (Géant à deux têtes) : c'est aussi le tour du coéquipier.
  const mine = sameSide(view, view.turn.activePlayerId, view.viewerId);
  const actifs = view.turnOrder.filter((id) => id !== view.viewerId && sameSide(view, view.turn.activePlayerId, id)).map((id) => view.players[id]?.name ?? "?");
  const event = useTableEvent(view);
  const order = TURN_PHASES.flatMap((p) => p.steps);
  const currentIndex = order.indexOf(view.turn.step);
  const damageStep = combatDamageStep(view);
  return (
    <div className={`turn-band ${mine ? "mine" : ""}`} role="status" aria-label="Étape en cours" data-testid="turn-band">
      <span className="turn-band-owner">
        <strong>Tour {view.turn.number}</strong>
        <small>
          {mine ? ["À toi", ...actifs].join(" et ") : actifs.join(" et ")}
          {view.dayNight && (
            <span
              className="dayNight-chip"
              title={
                view.dayNight === "day"
                  ? "Jour (règle 726). Au début de l'étape de dégagement, il devient nuit si le joueur actif précédent n'a lancé aucun sort pendant son propre tour."
                  : "Nuit (règle 726). Au début de l'étape de dégagement, il devient jour si le joueur actif précédent a lancé au moins deux sorts pendant son propre tour."
              }
            >
              {view.dayNight === "day" ? " · ☀ jour" : " · ☾ nuit"}
            </span>
          )}
        </small>
      </span>
      <span className="turn-band-steps" aria-label="Étapes du tour">
        {TURN_PHASES.map((phase) =>
          phase.steps.map((step, i) => {
            const index = order.indexOf(step);
            const state = index < currentIndex ? "past" : index === currentIndex ? "current" : "future";
            // On ne règle un arrêt que sur les étapes où l'on peut répondre (pas de priorité au dégagement).
            const settable = !!meState && RESPONSE_STEPS.has(step);
            const stop = settable && stops.includes(step);
            return (
              <button
                key={step}
                className={`turn-step ${state} ${i === 0 ? "phase-start" : ""} ${stop ? "stop" : ""} ${settable ? "settable" : ""}`}
                disabled={!settable}
                aria-label={STEP_LABELS[step]}
                aria-pressed={settable ? stop : undefined}
                aria-current={state === "current" ? "step" : undefined}
                data-testid={`frise-${step}`}
                title={
                  settable
                    ? `${phase.label} · ${STEP_LABELS[step]} · ${stop ? "arrêt posé : clique pour le retirer" : "clique pour poser un arrêt"} (tu reçois la priorité ici pendant le tour des autres)`
                    : `${phase.label} · ${STEP_LABELS[step]}`
                }
                onClick={() =>
                  void act({
                    type: "setPriorityStops",
                    stops: stop ? stops.filter((x) => x !== step) : [...stops, step],
                  })
                }
              >
                {FRISE_LABELS[step]}
                {step === "combatDamage" && damageStep && ` ${damageStep}/2`}
              </button>
            );
          }),
        )}
      </span>
      <span className="turn-band-outils">
        {props.journal && (
          <button
            className={`frise-journal ${!props.journal.ouvert && props.journal.nonLus > 0 ? "blink" : ""}`}
            data-testid="bouton-journal"
            title={props.journal.ouvert ? "Fermer le journal" : "Ouvrir le journal"}
            aria-expanded={props.journal.ouvert}
            onClick={props.journal.basculer}
          >
            <Icone d="M5 4h14v16H5zM8.5 8.5h7M8.5 12h7M8.5 15.5h4" />
            Journal
            {!props.journal.ouvert && props.journal.nonLus > 0 && <span className="unread-badge">{props.journal.nonLus}</span>}
          </button>
        )}
        {props.menu}
      </span>
      {event?.kind === "die" && <DieRoll key={`de-${event.key}`} event={event} />}
      {event?.kind === "planar" && <PlanarDieRoll key={`planaire-${event.key}`} event={event} />}
      {event?.kind === "coin" && <CoinFlip key={`piece-${event.key}`} event={event} />}
      {event && (
        <span className="turn-band-event" key={event.key} role="status">
          {event.kind === "coin" && <span className="coin">🪙 </span>}
          {(event.kind === "die" || event.kind === "planar") && "🎲 "}
          {event.kind === "vote" && "🗳 "}
          {event.text}
        </span>
      )}
    </div>
  );
}

/** Clic sur le premier bouton actif portant ce raccourci (les questions et fenêtres de choix les posent). */
function clickShortcut(kind: "ok" | "oui" | "non"): boolean {
  const button = document.querySelector<HTMLButtonElement>(`[data-raccourci="${kind}"]:not(:disabled)`);
  if (!button) return false;
  button.click();
  return true;
}

/** Une fenêtre modale couvre la table. */
const fenetreOuverte = (): boolean => document.querySelector(".modal-backdrop") !== null;

/** Touche d'un chiffre lu par position (`e.code`) : marche en AZERTY sans Maj, clavier numérique compris. */
function digitOf(e: KeyboardEvent): string | null {
  const m = /^(?:Digit|Numpad)(\d)$/.exec(e.code);
  return m ? m[1]! : null;
}

/**
 * Bouton d'une question ou d'un combat affiché dans la colonne de droite (`selecteur`) : son libellé, repris par les
 * gros boutons du bas. Le bouton d'origine est marqué (`data-repris`) et masqué : un seul endroit où cliquer.
 */
function useRepris(selecteur: string): string | null {
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    let frame = 0;
    let repris: Element | null = null;
    const check = () => {
      frame = 0;
      const button = document.querySelector<HTMLButtonElement>(`${selecteur}:not(:disabled)`);
      if (repris !== button) repris?.removeAttribute("data-repris");
      if (button && !button.hasAttribute("data-repris")) button.setAttribute("data-repris", "");
      repris = button;
      setLabel(button ? (button.textContent ?? "").trim() : null);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    check();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["disabled", "data-raccourci"] });
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      repris?.removeAttribute("data-repris");
    };
  }, [selecteur]);
  return label;
}

/**
 * Bouton à raccourci de la colonne de droite. Place et taille fixes (table.css) : un libellé qui change
 * (touche 1) ne déplace pas les autres boutons.
 */
function KeyButton(props: { touche: string; label: string; title: string; primary?: boolean; disabled?: boolean; onClick?: () => void; testid: string; detail?: string }) {
  return (
    <button
      className={`key-button touche-${props.touche} ${props.primary ? "primary" : ""}`}
      disabled={props.disabled}
      title={`${props.label} : ${props.title}`}
      onClick={props.onClick}
      data-testid={props.testid}
    >
      <kbd>{props.touche}</kbd>
      <span className="key-button-label">{props.label}</span>
      {props.detail && <small className="key-button-detail">{props.detail}</small>}
    </button>
  );
}

export function Toolbar(props: { view: GameView; isActive: boolean }) {
  const { view } = props;
  const me = view.players[view.viewerId]!;
  // Mains de départ en cours : le tour 1 n'a pas commencé.
  const choosing = playersChoosingOpeningHand(view).length > 0;
  const myPriority = hasPriority(view, view.viewerId);
  // Passages automatiques (2, 6, 0 ; 5 annule) : faits par l'arbitre, réglage privé (seule ma vue a `autoPass`).
  const canAuto = !choosing && !me.hasConceded;
  const auto = me.autoPass && me.autoPass.turn === view.turn.number ? me.autoPass.mode : null;
  const setAuto = (mode: AutoPassMode | null) => void act({ type: "setAutoPass", mode });
  // Nettoyage : le tour ne passe pas avant la défausse (choisie dans la main).
  const aDefausser = me.handSizeDiscards ?? 0;
  const attendus = useAttendus(view);
  // Un choix à faire sur la pile (cibles, cartes, modes…) : passer serait refusé, le bouton le dit au lieu d'échouer.
  // De même pendant le choix des cibles d'un sort : le tour avancerait sous le sort en train d'être lancé.
  const { targeting } = useUi();
  const bloquant = targeting ? view.viewerId : choixBloquant(view);
  // Touche 1 : passer la priorité si on l'a, sinon étape suivante.
  const advance = view.priority
    ? myPriority && !bloquant
      ? () => void act({ type: "passPriority" })
      : null
    : props.isActive && !choosing && aDefausser === 0 && !targeting
      ? () => void act({ type: "nextStep" })
      : null;
  // Dé planaire (901.9) : action spéciale du joueur actif, pendant une phase principale, pile vide ; {1} de plus à chaque lancer du tour.
  const peutLancerDePlanaire = props.isActive && !choosing && !targeting && !view.priority && view.stack.length === 0 && (view.turn.step === "main1" || view.turn.step === "main2");
  const coutDePlanaire = view.turn.planarDieRolls;
  const okLabel =
    (myPriority || targeting) && bloquant
      ? bloquant === view.viewerId
        ? "Fais d'abord ton choix"
        : `Attend le choix ${de(view.players[bloquant]?.name ?? "?")}`
      : view.priority
        ? myPriority
          ? view.stack.length > 0
            ? "Passer la priorité"
            : "Passer (pas de réponse)"
          : view.stack.length > 0
            ? `Priorité : ${view.players[view.priority.playerId]!.name}`
            : `${view.players[view.priority.playerId]!.name} peut répondre…`
        : aDefausser > 0
          ? `Défausse d'abord ${aDefausser} carte${aDefausser > 1 ? "s" : ""}`
          : !advance && attendus.length > 0
            ? `Attend ${attendus.map((id) => view.players[id]?.name ?? "?").join(", ")}`
            : "OK / Passer";
  const okTitle = view.priority
    ? view.stack.length > 0
      ? "Laisse la pile se résoudre ou les autres joueurs répondre (1 ou Entrée)"
      : "Tu ne réponds pas : le tour peut avancer (1 ou Entrée)"
    : "Passe à l'étape suivante, ou valide la fenêtre de choix ouverte (1 ou Entrée)";
  const oui = useRepris('.choice-dock [data-raccourci="oui"]');
  const non = useRepris('.choice-dock [data-raccourci="non"]');
  // Attaque ou blocages préparés : le gros bouton les déclare (touche 1).
  const combat = useRepris('.colonne-haut .combat-panel:not(.damage-split) [data-raccourci="ok"]');
  const detail = view.priority && myPriority && !bloquant && view.stack.length > 0 ? "la pile se résout si tous passent" : undefined;

  // 1 ou Entrée : valider la fenêtre de choix ouverte, sinon passer la priorité / l'étape suivante.
  // 3 / 4 : Oui / Non à la première question en attente.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select")) return;
      const digit = digitOf(e);
      if (e.key === "Enter" || digit === "1") {
        if (e.key === "Enter" && target?.closest("button")) return;
        e.preventDefault();
        // Une fenêtre ouverte (paiement, cimetière…) couvre la table : la touche ne joue rien derrière elle.
        if (!clickShortcut("ok") && !fenetreOuverte()) advance?.();
      } else if (digit === "3") {
        if (clickShortcut("oui")) e.preventDefault();
      } else if (digit === "4") {
        if (clickShortcut("non")) e.preventDefault();
      } else if (canAuto && !fenetreOuverte() && (digit === "2" || digit === "6" || digit === "0")) {
        e.preventDefault();
        setAuto(digit === "2" ? "response" : digit === "6" ? "turn" : "endStep");
      } else if (digit === "5" && auto) {
        e.preventDefault();
        setAuto(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [advance === null, view.priority?.playerId, view.stack.length, props.isActive, choosing, aDefausser, canAuto, auto]);

  if (view.outcome.winners) {
    return (
      <div className="toolbar" data-testid="barre-fin">
        <span className="spacer" />
        <BoutonRevanche testid="revanche-barre" />
        <QuitButton finie />
      </div>
    );
  }

  return (
    <div className="toolbar">
      <div className="touches">
        <KeyButton touche="2" label="Jusqu'à une réponse" title="Passe la priorité tant que personne n'ajoute rien à la pile (2)" disabled={!canAuto} onClick={() => setAuto("response")} testid="touche-2" />
        <KeyButton
          touche="6"
          label="Passer le tour"
          title={props.isActive ? "Finis ton tour (6)" : "Passe jusqu'au tour suivant en ignorant tes arrêts ; s'arrête si on te vise (6)"}
          disabled={!canAuto}
          onClick={() => setAuto("turn")}
          testid="touche-6"
        />
        <KeyButton touche="0" label="Céder jusqu'à la fin" title="Passe jusqu'à l'étape de fin du tour, où tu t'arrêtes (0)" disabled={!canAuto} onClick={() => setAuto("endStep")} testid="touche-0" />
        <KeyButton touche="5" label="Tout annuler" title="Annule le passage automatique en cours (5)" disabled={!auto} onClick={() => setAuto(null)} testid="touche-5" />
      </div>
      {view.settings.planechase && (
        <div className="touches">
          <button
            data-testid="lancer-de-planaire"
            disabled={!peutLancerDePlanaire}
            title={`Seulement pendant une de tes phases principales, pile vide (901.9).${coutDePlanaire > 0 ? ` Coûte {${coutDePlanaire}} cette fois.` : " Gratuit la première fois du tour, puis {1} de plus à chaque fois."}`}
            onClick={() => void act({ type: "rollPlanarDie" })}
          >
            Dé planaire{coutDePlanaire > 0 ? ` {${coutDePlanaire}}` : ""}
          </button>
        </div>
      )}
      {isArchenemy(view, view.viewerId) && (
        <span className="hint" data-testid="pioche-machinations" title="Une machination est mise en marche automatiquement au début de ta première phase principale (règle 904.9).">
          Machinations {me.zones.schemes.length}
        </span>
      )}
      {!choosing && (oui !== null || non !== null) ? (
        <div className="gros-boutons oui-non">
          <KeyButton touche="3" primary label={oui ?? "Oui"} title="Répond à la question en attente (3)" disabled={oui === null} onClick={() => clickShortcut("oui")} testid="touche-3" />
          <KeyButton touche="4" label={non ?? "Non"} title="Répond à la question en attente (4)" disabled={non === null} onClick={() => clickShortcut("non")} testid="touche-4" />
        </div>
      ) : (
        <div className="gros-boutons">
          <KeyButton
            touche="1"
            primary
            label={combat ?? okLabel}
            title={combat ? "Déclare les créatures choisies (1 ou Entrée)" : okTitle}
            {...(detail && !combat ? { detail } : {})}
            disabled={!combat && !advance}
            onClick={() => (combat ? void clickShortcut("ok") : advance?.())}
            testid="touche-1"
          />
        </div>
      )}
    </div>
  );
}

/**
 * Bouton de réglages de la frise : réglages de ce client, puis la partie (signaler un bug, abandonner, quitter).
 * `view` absent : table d'un spectateur, qui a son propre « Quitter ».
 */
export function MenuPartie(props: { view: GameView }) {
  const { view } = props;
  const me = view.players[view.viewerId]!;
  // Éliminé ou partie finie : plus rien à abandonner.
  const peutAbandonner = !me.hasConceded && !view.outcome.eliminated[view.viewerId] && !view.outcome.winners;
  const menu = useRef<HTMLDetailsElement>(null);
  const [ouvert, setOuvert] = useState(false);
  // Le panneau couvre le champ de bataille : un clic ailleurs ou Échap le referme.
  const fermer = () => setOuvert(false);
  useEchap(fermer, ouvert);
  useEffect(() => {
    if (!ouvert) return;
    const clic = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node)) fermer();
    };
    window.addEventListener("mousedown", clic, true);
    return () => window.removeEventListener("mousedown", clic, true);
  }, [ouvert]);
  return (
    <details className="gear-menu" ref={menu} open={ouvert}>
      <summary
        title="Réglages"
        aria-label="Réglages"
        data-testid="engrenage"
        onClick={(e) => {
          // Ouverture décidée ici : l'événement « toggle » arrive en retard, un Échap immédiat serait perdu.
          e.preventDefault();
          setOuvert(!ouvert);
        }}
      >
        <Icone d="M4 7h9M17 7h3M4 17h3M11 17h9M17 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM11 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0z" />
      </summary>
      <div className="gear-list">
        <div className="gear-titre">Jeu</div>
        <ManualManaToggle />
        <CardLanguageSelect label="Langue des cartes" grille />
        <div className="gear-titre">Sons</div>
        <SoundSettings />
        <AudioSettings />
        <MusicSettings />
        <div className="gear-titre">Apparence</div>
        <AnimationSettings />
        <BackgroundSettings />
        <div className="gear-titre">Partie</div>
        {/* Le menu se referme : il ne doit ni figurer sur la capture d'un rapport de bug ni cacher la table. */}
        <div className="gear-partie" onClickCapture={fermer}>
          <BugReportButton className="" />
          {peutAbandonner && (
            <button
              className="danger"
              onClick={() => {
                if (confirm(questionAbandon(session.state.lobby?.config.campagne === true))) void act({ type: "concede" });
              }}
            >
              Abandonner
            </button>
          )}
          <QuitButton finie={view.outcome.winners !== null} />
        </div>
      </div>
    </details>
  );
}

/** Quitter la table (aussi possible une fois la partie terminée, sans question). */
function QuitButton(props: { finie: boolean }) {
  return (
    <button
      onClick={() => {
        const { onlineTableId, lobby } = session.state;
        const question = questionQuitterPartie({ enLigne: onlineTableId !== null, campagne: lobby?.config.campagne === true, finie: props.finie });
        if (question === null || confirm(question)) session.leave();
      }}
    >
      Quitter
    </button>
  );
}

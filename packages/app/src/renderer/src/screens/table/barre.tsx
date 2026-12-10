import { useEffect, useRef, useState } from "react";
import { GAME_MODES, RESPONSE_STEPS, STEP_LABELS, tableEventFromLog, type TableEvent, priorityStopsOf, playersChoosingOpeningHand, TURN_PHASES, type GameAction, type GameView, type TurnStep } from "@magic-trims/core";
import { CardLanguageSelect } from "../../components/CardLanguage";
import { SoundSettings } from "../../components/SoundSettings";
import { session } from "../../session";
import { act, hasPriority } from "./utils";
import { ManualManaToggle } from "./panneaux";
import { BugReportButton } from "../../components/BugReport";

/** Dernier événement public du journal (pile ou face, dé, vote), gardé quelques secondes au centre de la table. */
export function useTableEvent(view: GameView): (TableEvent & { key: number }) | null {
  const last = view.log.length > 0 ? view.log[view.log.length - 1]!.seq : 0;
  const seen = useRef(last);
  const [event, setEvent] = useState<(TableEvent & { key: number }) | null>(null);
  useEffect(() => {
    if (last <= seen.current) {
      seen.current = last;
      return;
    }
    const fresh = view.log.filter((e) => e.seq > seen.current);
    seen.current = last;
    for (const e of fresh.reverse()) {
      const found = tableEventFromLog(e.message);
      if (found) return setEvent({ ...found, key: e.seq });
    }
  }, [last]);
  useEffect(() => {
    if (!event) return;
    const t = setTimeout(() => setEvent(null), 4000);
    return () => clearTimeout(t);
  }, [event?.key]);
  return event;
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
 * toutes les étapes du tour (l'étape en cours dans un cadre doré), et qui a la
 * priorité. Le joueur actif clique sur une étape plus loin pour y aller
 * directement (les étapes traversées ont lieu quand même). Information
 * publique : rien ici ne dépend de la main d'un joueur.
 */
export function TurnBand(props: { view: GameView; isActive: boolean }) {
  const { view, isActive } = props;
  const active = view.players[view.turn.activePlayerId];
  const mine = view.turn.activePlayerId === view.viewerId;
  const holder = view.priority && !view.outcome.winners ? view.players[view.priority.playerId] : undefined;
  const event = useTableEvent(view);
  const order = TURN_PHASES.flatMap((p) => p.steps);
  const currentIndex = order.indexOf(view.turn.step);
  const myPriority = hasPriority(view, view.viewerId);
  // Personne n'attend de réponse : le joueur actif peut avancer.
  const free = view.stack.length === 0 && view.priority === null;

  // Entrée : passer la priorité quand on l'a, sinon étape suivante.
  useEffect(() => {
    const action: GameAction | null = myPriority
      ? { type: "passPriority" }
      : isActive && free
        ? { type: "nextStep" }
        : null;
    if (!action) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.key !== "Enter" || e.repeat || target?.closest("input, textarea, select, button")) return;
      e.preventDefault();
      void act(action);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isActive, free, myPriority]);

  return (
    <div className={`turn-band ${mine ? "mine" : ""}`} role="status" aria-label="Étape en cours" data-testid="turn-band">
      <span className="turn-band-owner">
        <strong>Tour {view.turn.number}</strong>
        <small>
          {mine ? "À toi" : (active?.name ?? "?")}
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
            // Pas de priorité pendant le dégagement : on ne peut pas s'y arrêter.
            const reachable = isActive && free && state === "future" && step !== "untap";
            return (
              <button
                key={step}
                className={`turn-step ${state} ${i === 0 ? "phase-start" : ""}`}
                disabled={!reachable}
                aria-label={STEP_LABELS[step]}
                aria-current={state === "current" ? "step" : undefined}
                title={reachable ? `${phase.label} · aller à : ${STEP_LABELS[step]}` : `${phase.label} · ${STEP_LABELS[step]}`}
                onClick={() => void act({ type: "nextStep", to: step })}
              >
                {FRISE_LABELS[step]}
              </button>
            );
          }),
        )}
      </span>
      <span className="turn-band-priority">
        {holder ? (holder.id === view.viewerId ? "Tu as la priorité" : `Priorité : ${holder.name}`) : ""}
      </span>
      {event && (
        <span className="turn-band-event" key={event.key} role="status">
          {event.kind === "coin" && <span className="coin">🪙 </span>}
          {event.kind === "die" && "🎲 "}
          {event.kind === "vote" && "🗳 "}
          {event.text}
        </span>
      )}
    </div>
  );
}

/**
 * Les étapes du tour des autres où le joueur s'arrête pour pouvoir répondre.
 * On s'arrête à ces étapes même sans rien à jouer : les autres ne peuvent
 * rien deviner de ta main.
 */
export function StopsMenu(props: { view: GameView }) {
  const me = props.view.players[props.view.viewerId]!;
  const stops = priorityStopsOf(me);
  const steps = [...RESPONSE_STEPS];
  const toggle = (step: (typeof steps)[number]) =>
    void act({
      type: "setPriorityStops",
      stops: stops.includes(step) ? stops.filter((s) => s !== step) : [...stops, step],
    });
  return (
    <details className="stops-menu">
      <summary title="Étapes du tour des autres où tu peux répondre">
        Arrêts ({stops.length}/{steps.length})
      </summary>
      <div className="stops-list">
        <p>Pendant le tour des autres, tu reçois la priorité à ces étapes, que tu aies un éphémère ou non.</p>
        {steps.map((step) => (
          <label key={step}>
            <input type="checkbox" checked={stops.includes(step)} onChange={() => toggle(step)} />
            {STEP_LABELS[step]}
          </label>
        ))}
      </div>
    </details>
  );
}

export function Toolbar(props: { view: GameView; isActive: boolean }) {
  const { view } = props;
  const me = view.players[view.viewerId]!;
  // Mains de départ en cours : le tour 1 n'a pas commencé.
  const choosing = playersChoosingOpeningHand(view).length > 0;
  return (
    <div className="toolbar">
      <span className="turn-info">
        Tour {view.turn.number} · {GAME_MODES[view.settings.mode].label}
      </span>
      {view.priority ? (
        <button
          className="primary"
          disabled={!hasPriority(view, view.viewerId)}
          title={
            view.stack.length > 0
              ? "Laisse la pile se résoudre ou les autres joueurs répondre (Entrée)"
              : "Tu ne réponds pas : le tour peut avancer (Entrée)"
          }
          onClick={() => void act({ type: "passPriority" })}
        >
          {hasPriority(view, view.viewerId)
            ? view.stack.length > 0
              ? "Passer la priorité"
              : "Passer (pas de réponse)"
            : view.stack.length > 0
              ? `Priorité : ${view.players[view.priority.playerId]!.name}`
              : `${view.players[view.priority.playerId]!.name} peut répondre…`}
        </button>
      ) : (
        <button
          className="primary"
          disabled={!props.isActive || choosing}
          title="Passe à l'étape suivante (Entrée)"
          onClick={() => void act({ type: "nextStep" })}
        >
          Étape suivante
        </button>
      )}
      <button
        disabled={!props.isActive || choosing || view.stack.length > 0 || view.priority !== null}
        onClick={() => void act({ type: "passTurn" })}
      >
        Finir le tour
      </button>
      <StopsMenu view={view} />
      <button onClick={() => void act({ type: "rollDie", sides: 6 })}>Dé 6</button>
      <button onClick={() => void act({ type: "rollDie", sides: 20 })}>Dé 20</button>
      {view.settings.planechase && (
        <>
          <button onClick={() => void act({ type: "rollPlanarDie" })}>Dé planaire</button>
          <button onClick={() => void act({ type: "planeswalk" })}>Planeswalk</button>
        </>
      )}
      {view.archenemyId === view.viewerId && (
        <button onClick={() => void act({ type: "setSchemeInMotion" })}>Machination ({me.zones.schemes.length})</button>
      )}
      <span className="spacer" />
      <ManualManaToggle />
      <SoundSettings />
      <CardLanguageSelect />
      <BugReportButton />
      <button
        className="link danger"
        onClick={() => {
          if (!me.hasConceded && confirm("Abandonner la partie ?")) void act({ type: "concede" });
        }}
      >
        Abandonner
      </button>
      <button
        className="link"
        onClick={() => {
          const host = session.state.isHost;
          if (
            confirm(
              host
                ? "Quitter fermera la partie pour tout le monde (elle reste sauvegardée). Continuer ?"
                : "Quitter la partie ? Tu pourras la rejoindre avec le même code.",
            )
          )
            session.leave();
        }}
      >
        Quitter
      </button>
    </div>
  );
}

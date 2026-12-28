import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ENGINE_VERSION, SPECTATOR_ID, viewFor, type GameView } from "@magic-trims/core";
import { StackTargetsProvider } from "../components/StackTargets";
import { CardZoom } from "../components/CardZoom";
import { EndScreen } from "../components/EndScreen";
import { backgroundCss, tableBackground } from "../table-bg";
import { TABLE_BG_IMAGES } from "../table-bg-images";
import { localizer } from "../localization";
import { replayStore, type ReplayOpen } from "../replay-store";
import { type ZoneTarget } from "./table/utils";
import { useCombatUi } from "./table/combat";
import { PlayerArea } from "./table/joueur";
import { TurnBand } from "./table/barre";
import { SharedZones, CenterStack, RevealPanel, Log, ZoneViewer } from "./table/centre";

/** Pause entre deux étapes en lecture, en millisecondes. */
const SPEEDS = [
  { label: "×0,5", ms: 2400 },
  { label: "×1", ms: 1200 },
  { label: "×2", ms: 600 },
  { label: "×4", ms: 300 },
];

/**
 * Revoir une partie : la table telle qu'un spectateur la voyait (jamais les mains ni les bibliothèques), étape par
 * étape. Le moteur rejoue la partie depuis son état de départ ; rien n'est envoyé à aucun serveur.
 */
export function ReplayScreen(props: { open: ReplayOpen }) {
  const { replay, title } = props.open;
  const [step, setStep] = useState(0);
  const [ready, setReady] = useState(replay.ready);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [zoneViewer, setZoneViewer] = useState<ZoneTarget | null>(null);
  const bgPrefs = useSyncExternalStore(tableBackground.subscribe, tableBackground.getPrefs);
  const fond = backgroundCss(bgPrefs, TABLE_BG_IMAGES);
  const lang = useSyncExternalStore(localizer.subscribe, () => localizer.version);

  // Le moteur rejoue la partie par morceaux, sans figer l'interface ; on peut déjà regarder le début.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = () => {
      const done = replay.prepare(25);
      setReady(replay.ready);
      if (!done) timer = setTimeout(run, 0);
    };
    run();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [replay]);

  // Lecture : une étape visible (une ligne de journal de plus) à chaque pause.
  useEffect(() => {
    if (!playing) return;
    if (step >= ready) {
      if (replay.done) setPlaying(false);
      return;
    }
    const timer = setTimeout(() => setStep((s) => replay.nextVisible(s)), SPEEDS[speed]!.ms);
    return () => clearTimeout(timer);
  }, [playing, step, ready, speed, replay]);

  const view: GameView = useMemo(() => {
    const v = viewFor(replay.stateAt(step), SPECTATOR_ID);
    v.spectator = true;
    return localizer.apply(v);
    // `ready` : l'état de la dernière étape change tant que la préparation avance ; `lang` : traductions reçues.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replay, step, ready, lang]);
  const combatUi = useCombatUi(view, false);

  // Raccourcis : espace = lecture / pause, flèches = étape, Maj + flèches = tour.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === " ") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === "ArrowRight") setStep((s) => (e.shiftKey ? replay.nextTurn(s) : replay.nextVisible(s)));
      else if (e.key === "ArrowLeft") setStep((s) => (e.shiftKey ? replay.previousTurn(s) : replay.previousVisible(s)));
      else if (e.key === "Escape") replayStore.close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [replay]);

  const players = view.turnOrder;
  const preparing = !replay.done;
  const percent = replay.total === 0 ? 100 : Math.floor((ready / replay.total) * 100);
  const go = (s: number) => {
    setPlaying(false);
    setStep(s);
  };
  return (
    <StackTargetsProvider view={view}>
      <div className="table replay" data-testid="replay">
        <div className="table-main" data-testid="table" style={fond ? { background: fond } : undefined}>
          <div className="replay-bar" role="toolbar" aria-label="Revoir la partie">
            <strong className="replay-title">🎞 {title}</strong>
            <div className="replay-controls">
              <button title="Début" onClick={() => go(0)} disabled={step === 0}>
                ⏮
              </button>
              <button title="Tour précédent (Maj + ←)" data-testid="replay-tour-precedent" onClick={() => go(replay.previousTurn(step))} disabled={step === 0}>
                « Tour
              </button>
              <button title="Étape précédente (←)" data-testid="replay-precedent" onClick={() => go(replay.previousVisible(step))} disabled={step === 0}>
                ◀
              </button>
              <button
                className="primary"
                data-testid="replay-lecture"
                title="Lecture / pause (espace)"
                onClick={() => setPlaying((p) => !p)}
                disabled={!playing && step >= ready && replay.done}
              >
                {playing ? "⏸ Pause" : "▶ Lecture"}
              </button>
              <button title="Étape suivante (→)" data-testid="replay-suivant" onClick={() => go(replay.nextVisible(step))} disabled={step >= ready}>
                ▶
              </button>
              <button title="Tour suivant (Maj + →)" data-testid="replay-tour-suivant" onClick={() => go(replay.nextTurn(step))} disabled={step >= ready}>
                Tour »
              </button>
              <button title="Fin" onClick={() => go(ready)} disabled={step >= ready}>
                ⏭
              </button>
              <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} title="Vitesse de lecture" data-testid="replay-vitesse">
                {SPEEDS.map((s, i) => (
                  <option key={s.label} value={i}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <input
              className="replay-progress"
              type="range"
              min={0}
              max={Math.max(ready, 1)}
              value={step}
              onChange={(e) => go(Number(e.target.value))}
              aria-label="Avancement de la partie"
            />
            <span className="hint" data-testid="replay-position" data-etape={step} data-total={replay.total}>
              Tour {view.turn.number} · étape {step} / {replay.total}
              {preparing && ` · préparation ${percent} %`}
            </span>
            <button onClick={() => replayStore.close()} data-testid="replay-quitter">
              Quitter
            </button>
          </div>
          {replay.stopped && step >= replay.stopped.at && (
            <p className="replay-warning" role="status" data-testid="replay-arret">
              Le replay s'arrête ici : le moteur actuel refuse l'action suivante ({replay.stopped.error}).
              {replay.otherEngine && ` La partie a été jouée avec le moteur v${replay.source.engine}, l'appli a le moteur v${ENGINE_VERSION}.`}
            </p>
          )}
          <div className="board">
            <div className={`opponents opponents-${players.length}`}>
              {players.map((id) => (
                <PlayerArea key={id} view={view} playerId={id} compact onOpenZone={setZoneViewer} combat={combatUi} />
              ))}
            </div>
            <TurnBand view={view} isActive={false} />
            <div className="center-layer">
              <RevealPanel view={view} />
              <CenterStack view={view} />
            </div>
          </div>
        </div>
        <aside className="sidebar">
          <SharedZones view={view} />
          <Log view={view} />
        </aside>
        {step >= replay.total && <EndScreen view={view} onQuit={() => replayStore.close()} />}
        {zoneViewer && <ZoneViewer view={view} target={zoneViewer} onClose={() => setZoneViewer(null)} />}
        <CardZoom view={view} />
      </div>
    </StackTargetsProvider>
  );
}

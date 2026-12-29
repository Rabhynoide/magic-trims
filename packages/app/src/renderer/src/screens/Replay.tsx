import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ENGINE_VERSION, SPECTATOR_ID, viewFor, type GameView, type PlayerId } from "@magic-trims/core";
import { StackTargetsProvider } from "../components/StackTargets";
import { CardZoom } from "../components/CardZoom";
import { EndScreen } from "../components/EndScreen";
import { backgroundCss, tableBackground } from "../table-bg";
import { TABLE_BG_IMAGES } from "../table-bg-images";
import { localizer } from "../localization";
import { replayStore, type ReplayOpen } from "../replay-store";
import { useEchap } from "../components/useEchap";
import { bilanDeFin, useBilanFerme } from "../end-screen-store";
import { storage } from "../storage";
import "./table/table.css";
import "./replay.css";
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
  // Journal ouvert au départ (on revoit une partie pour la lire) ; sa largeur est celle choisie à la table.
  const [logOpen, setLogOpen] = useState(true);
  const [logWidth] = useState(() => storage.getLogWidth());
  // Joueur dont le champ de bataille est agrandi.
  const [agrandi, setAgrandi] = useState<PlayerId | null>(null);
  // Échap ferme d'abord ce qui est par-dessus (fin de partie, zone consultée, agrandissement), puis le replay.
  useEchap(() => replayStore.close());
  useEchap(() => setAgrandi(null), agrandi !== null);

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
      // Une fenêtre (zone consultée…) est ouverte : les touches ne font rien derrière elle.
      if (document.querySelector(".modal-backdrop")) return;
      if (e.key === " ") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === "ArrowRight") setStep((s) => (e.shiftKey ? replay.nextTurn(s) : replay.nextVisible(s)));
      else if (e.key === "ArrowLeft") setStep((s) => (e.shiftKey ? replay.previousTurn(s) : replay.previousVisible(s)));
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
  const atStart = step === 0;
  const atEnd = step >= ready;
  const bilanFerme = useBilanFerme(view.id);
  const basculer = () => setLogOpen((o) => !o);
  const pile = (
    <>
      <RevealPanel view={view} />
      <CenterStack view={view} />
    </>
  );
  return (
    <StackTargetsProvider view={view}>
      <div
        className={`table replay ${logOpen ? "" : "log-closed"}`}
        data-testid="replay"
        style={{ "--log-w": logWidth ? `${logWidth}px` : "clamp(240px, 20vw, 520px)" } as React.CSSProperties}
      >
        <div className="table-main" data-testid="table" style={fond ? { background: fond } : undefined}>
          {!logOpen && (
            <div className="communes-spectateur">
              <SharedZones view={view} />
            </div>
          )}
          {replay.stopped && step >= replay.stopped.at && (
            <p className="replay-warning" role="status" data-testid="replay-arret">
              Le replay s'arrête ici : le moteur actuel refuse l'action suivante ({replay.stopped.error}).
              {replay.otherEngine && ` La partie a été jouée avec le moteur v${replay.source.engine}, l'appli a le moteur v${ENGINE_VERSION}.`}
            </p>
          )}
          <div className="board">
            <div
              className={`opponents opponents-${players.length}`}
              // Les autres gardent une colonne étroite : leurs cartes et portraits restent cliquables.
              style={agrandi ? { gridTemplateColumns: players.map((id) => (id === agrandi ? "minmax(0, 1fr)" : "clamp(112px, 10vw, 220px)")).join(" ") } : undefined}
            >
              {players.map((id) => (
                <PlayerArea
                  key={id}
                  view={view}
                  playerId={id}
                  compact
                  onOpenZone={setZoneViewer}
                  combat={combatUi}
                  agrandi={agrandi === id}
                  onAgrandir={() => setAgrandi((a) => (a === id ? null : id))}
                />
              ))}
            </div>
            <TurnBand view={view} isActive={false} journal={{ ouvert: logOpen, nonLus: 0, basculer }} />
            {!logOpen && <div className="center-layer">{pile}</div>}
          </div>

          <div className="replay-bar" role="toolbar" aria-label="Revoir la partie">
            <div className="replay-suivi">
              <div className="replay-infos">
                <strong className="replay-title" title={title}>
                  {title}
                </strong>
                <span data-testid="replay-position" data-etape={step} data-total={replay.total}>
                  Tour {view.turn.number} · étape {step} / {replay.total}
                  {preparing && ` · préparation ${percent} %`}
                </span>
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
            </div>
            <div className="replay-controls">
              <Commande libelle="⏮ Début" titre="Début" disabled={atStart} onClick={() => go(0)} />
              <Commande touche="Maj ←" libelle="« Tour" titre="Tour précédent (Maj + ←)" testid="replay-tour-precedent" disabled={atStart} onClick={() => go(replay.previousTurn(step))} />
              <Commande touche="←" libelle="‹ Étape" titre="Étape précédente (←)" testid="replay-precedent" disabled={atStart} onClick={() => go(replay.previousVisible(step))} />
              <button
                className="replay-lecture"
                data-testid="replay-lecture"
                title="Lecture / pause (espace)"
                onClick={() => setPlaying((p) => !p)}
                disabled={!playing && atEnd && replay.done}
              >
                <span>{playing ? "⏸\uFE0E Pause" : "▶\uFE0E Lecture"}</span>
                <kbd>Espace</kbd>
              </button>
              <Commande touche="→" libelle="Étape ›" titre="Étape suivante (→)" testid="replay-suivant" disabled={atEnd} onClick={() => go(replay.nextVisible(step))} />
              <Commande touche="Maj →" libelle="Tour »" titre="Tour suivant (Maj + →)" testid="replay-tour-suivant" disabled={atEnd} onClick={() => go(replay.nextTurn(step))} />
              <Commande libelle="Fin ⏭" titre="Fin" disabled={atEnd} onClick={() => go(ready)} />
            </div>
            <div className="replay-fin">
              <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} title="Vitesse de lecture" aria-label="Vitesse de lecture" data-testid="replay-vitesse">
                {SPEEDS.map((s, i) => (
                  <option key={s.label} value={i}>
                    {s.label}
                  </option>
                ))}
              </select>
              {bilanFerme && step >= replay.total && view.outcome.winners && (
                <button data-testid="voir-bilan" onClick={() => bilanDeFin.rouvrir()}>
                  Voir le bilan
                </button>
              )}
              <button onClick={() => replayStore.close()} data-testid="replay-quitter">
                Quitter
              </button>
            </div>
          </div>
        </div>
        {logOpen && (
          <aside className="sidebar">
            <SharedZones view={view} />
            <div className="replay-pile">{pile}</div>
            <div className="sidebar-tabs">
              <button className="active" onClick={basculer} title="Fermer le journal">
                Journal
              </button>
              <button className="sidebar-fermer" aria-label="Fermer le journal" title="Fermer le journal" data-testid="fermer-journal" onClick={basculer}>
                ✕
              </button>
            </div>
            <Log view={view} />
          </aside>
        )}
        {step >= replay.total && <EndScreen view={view} onQuit={() => replayStore.close()} />}
        {zoneViewer && <ZoneViewer view={view} target={zoneViewer} onClose={() => setZoneViewer(null)} />}
        <CardZoom view={view} />
      </div>
    </StackTargetsProvider>
  );
}

/** Bouton de la barre de lecture : son raccourci en doré, comme les touches de la table. */
function Commande(props: { touche?: string; libelle: string; titre: string; testid?: string; disabled: boolean; onClick: () => void }) {
  return (
    <button className="replay-touche" title={props.titre} data-testid={props.testid} disabled={props.disabled} onClick={props.onClick}>
      <span>{props.libelle}</span>
      {props.touche && <kbd>{props.touche}</kbd>}
    </button>
  );
}

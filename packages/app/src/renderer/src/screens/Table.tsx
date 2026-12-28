import { useEffect, useState, useSyncExternalStore } from "react";
import "./table/table.css";
import { Chat } from "../components/Chat";
import { StackTargetsProvider } from "../components/StackTargets";
import { turnDriverId } from "@magic-trims/core";
import { Overlays } from "../components/Overlays";
import { MusicPlayer } from "../components/MusicPlayer";
import { AnimationLayer } from "../components/AnimationLayer";
import { AutoAim } from "../components/AutoAim";
import { EndScreen } from "../components/EndScreen";
import { CardZoom } from "../components/CardZoom";
import { backgroundCss, tableBackground } from "../table-bg";
import { TABLE_BG_IMAGES } from "../table-bg-images";
import { session, useSession } from "../session";
import { useUi } from "../ui-store";
import { storage } from "../storage";
import { type ZoneTarget, opponents, sameSide, usePrioritySound } from "./table/utils";
import { useCombatUi, CombatPanel, DamageSplitPanel } from "./table/combat";
import { CardChoicePanel, GraveyardTargetPicker } from "./table/choix-cartes";
import { useTriggerTargets, CopyTargetsBanner, MiracleBanner, AutoPassBanner, DecisionBanner, TargetingBanner, CastPermissionBanner, PendingCastBanner, NameTypeBanner, VoteBanner } from "./table/bannieres";
import { ScryPanel, TriggerOrderPanel, ReplacementChoicePanel, ManaChoicePanel, LegendRulePanel, CommanderZonePanel, ModesPanel, ModesPrompt, ManaPickPrompt } from "./table/panneaux";
import { TurnClock, PlayerArea, OpeningHandPanel, Hand } from "./table/joueur";
import { TurnBand, Toolbar } from "./table/barre";
import { SharedZones, CenterStack, RevealPanel, Log, ZoneViewer } from "./table/centre";

/** Onglet affiché dans la colonne de droite (journal ou discussion) et nombre de messages non lus des autres. */
function useChatTabs(me: string, logOpen: boolean) {
  const s = useSession();
  const [tab, setTab] = useState<"journal" | "chat">("journal");
  const lastChatAt = s.chat.at(-1)?.at ?? 0;
  const [seenAt, setSeenAt] = useState(() => Date.now());
  const chatVisible = logOpen && tab === "chat";
  useEffect(() => {
    if (chatVisible) setSeenAt(lastChatAt);
  }, [chatVisible, lastChatAt]);
  const unread = chatVisible ? 0 : s.chat.filter((c) => c.at > seenAt && c.fromId !== me).length;
  return { tab, setTab, unread };
}

/** Onglets Journal / Discussion ; l'onglet Discussion clignote tant qu'il y a des messages non lus. */
function ChatTabs({ tab, setTab, unread }: { tab: "journal" | "chat"; setTab: (t: "journal" | "chat") => void; unread: number }) {
  return (
    <div className="sidebar-tabs" role="tablist">
      <button role="tab" aria-selected={tab === "journal"} data-testid="onglet-journal" className={tab === "journal" ? "active" : ""} onClick={() => setTab("journal")}>
        Journal
      </button>
      <button
        role="tab"
        aria-selected={tab === "chat"}
        data-testid="onglet-discussion"
        className={`${tab === "chat" ? "active" : ""} ${unread > 0 ? "blink" : ""}`}
        onClick={() => setTab("chat")}
      >
        Discussion{unread > 0 && <span className="unread-badge" data-testid="non-lus">{unread}</span>}
      </button>
    </div>
  );
}

/** Mode spectateur : la table et le journal de tous les joueurs, sans main ni commande de jeu. */
function SpectatorTable() {
  const s = useSession();
  const view = s.view!;
  const [zoneViewer, setZoneViewer] = useState<ZoneTarget | null>(null);
  const [logOpen, setLogOpen] = useState(() => storage.getLogOpen());
  const combatUi = useCombatUi(view, false);
  const bgPrefs = useSyncExternalStore(tableBackground.subscribe, tableBackground.getPrefs);
  const fond = backgroundCss(bgPrefs, TABLE_BG_IMAGES);
  const players = view.turnOrder;
  const { tab, setTab, unread } = useChatTabs(view.viewerId, logOpen);
  return (
    <StackTargetsProvider view={view}>
      <div className={`table ${logOpen ? "" : "log-closed"}`} data-testid="table-spectateur">
        <div className="table-main" data-testid="table" style={fond ? { background: fond } : undefined}>
          <div className="targeting-banner" role="status">
            <span>👁 Tu regardes la partie : tu vois la table et le journal, jamais les mains ni les bibliothèques.</span>
            <button onClick={() => session.leave()}>Quitter</button>
          </div>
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
        <button className={`sidebar-toggle ${logOpen ? "open" : ""} ${!logOpen && unread > 0 ? "blink" : ""}`} onClick={() => { storage.setLogOpen(!logOpen); setLogOpen(!logOpen); }}>
          {logOpen ? "▸" : "◂ Journal"}
          {!logOpen && unread > 0 && <span className="unread-badge">{unread}</span>}
        </button>
        {logOpen && (
          <aside className="sidebar">
            <SharedZones view={view} />
            <ChatTabs tab={tab} setTab={setTab} unread={unread} />
            {tab === "journal" ? <Log view={view} /> : <Chat />}
          </aside>
        )}
        <EndScreen view={view} />
        {zoneViewer && <ZoneViewer view={view} target={zoneViewer} onClose={() => setZoneViewer(null)} />}
        <CardZoom view={view} />
        <AnimationLayer view={view} />
        <MusicPlayer />
        <Overlays />
      </div>
    </StackTargetsProvider>
  );
}

export function Table() {
  const view = useSession().view!;
  return view.spectator ? <SpectatorTable /> : <PlayerTable />;
}

function PlayerTable() {
  const s = useSession();
  const view = s.view!;
  const me = view.viewerId;
  const [zoneViewer, setZoneViewer] = useState<ZoneTarget | null>(null);
  const [logOpen, setLogOpen] = useState(() => storage.getLogOpen());
  // Largeur du journal : relative à la fenêtre par défaut, ou celle choisie en tirant son bord gauche.
  const [logWidth, setLogWidth] = useState(() => storage.getLogWidth());
  // Colonne de droite : journal de partie ou discussion ; pastille de messages non lus des autres joueurs.
  const { tab, setTab, unread } = useChatTabs(me, logOpen);

  // Les adversaires, dans l'ordre du tour à partir du joueur suivant.
  const myIndex = view.turnOrder.indexOf(me);
  const others = [...view.turnOrder.slice(myIndex + 1), ...view.turnOrder.slice(0, myIndex)];
  const isActive = sameSide(view, view.turn.activePlayerId, me);
  // 800.4j : le joueur actif est parti pendant son tour ; le suivant dans l'ordre du tour fait avancer les étapes.
  const drivesTurn = isActive || (view.players[view.turn.activePlayerId]?.hasConceded === true && turnDriverId(view) === me);
  const combatUi = useCombatUi(view, isActive);
  usePrioritySound(view);
  const bgPrefs = useSyncExternalStore(tableBackground.subscribe, tableBackground.getPrefs);
  const myZones = view.players[me]!.zones;
  const fond = backgroundCss(bgPrefs, TABLE_BG_IMAGES);
  const { targeting } = useUi();
  const trigger = useTriggerTargets(view);
  // Partie terminée (104.1) : plus aucune commande de jeu, seulement le journal, la lecture de la table et « Quitter ».
  const ended = view.outcome.winners !== null;

  return (
    <StackTargetsProvider view={view}>
    <div
      className={`table ${targeting ? "targeting" : ""} ${logOpen ? "" : "log-closed"}`}
      style={{ "--log-w": logWidth ? `${logWidth}px` : "clamp(240px, 20vw, 520px)" } as React.CSSProperties}
    >
      <div className="table-main" data-testid="table" style={fond ? { background: fond } : undefined}>
        {!ended && (
        <>
        <TargetingBanner />
        <ScryPanel view={view} />
        <CardChoicePanel view={view} />
        <GraveyardTargetPicker view={view} />
        <TriggerOrderPanel view={view} />
        <CommanderZonePanel view={view} />
        <ReplacementChoicePanel view={view} />
        <LegendRulePanel view={view} />
        <ManaChoicePanel view={view} />
        <ModesPanel view={view} />
        <ModesPrompt />
        <ManaPickPrompt />
        <OpeningHandPanel view={view} />
        </>
        )}
        {!ended && trigger.waitingName && !targeting && (
          <div className="targeting-banner" role="status">
            <span>
              La capacité de <strong>{trigger.waitingName}</strong> attend ses cibles : la partie ne peut pas continuer avant.
            </span>
            <button onClick={trigger.reopen}>Choisir les cibles</button>
          </div>
        )}
        <div className="board">
          <div className={`opponents opponents-${others.length}`}>
            {others.map((id) => (
              <PlayerArea key={id} view={view} playerId={id} compact onOpenZone={setZoneViewer} combat={combatUi} />
            ))}
          </div>
          <TurnBand view={view} isActive={drivesTurn} />
          {/* Partie basse (3/5 de la hauteur, demande du user) : son board, sa main, ses boutons. */}
          <div className="board-mine">
            <PlayerArea view={view} playerId={me} onOpenZone={setZoneViewer} combat={combatUi} />
            {!ended && <Hand view={view} />}
            {!ended && <CombatPanel view={view} isActive={isActive} combat={combatUi} />}
            {!ended && <DamageSplitPanel view={view} />}
            {!ended && <AutoPassBanner view={view} />}
            <Toolbar view={view} isActive={drivesTurn} />
          </div>
          {/* Au centre : la pile, et à sa droite les questions Oui / Non (panneau du style de la pile) ;
              sans pile, le panneau est seul au centre. */}
          <div className="center-layer">
            <RevealPanel view={view} />
            <CenterStack view={view} />
            {!ended && <div className="choice-dock">
              <VoteBanner view={view} />
              {/* Pendant le choix d'une carte (« Oui », puis la créature à sacrifier), la question s'efface : elle cachait les cartes à cliquer. « Annuler » la fait revenir. */}
              {!targeting && <DecisionBanner view={view} />}
              {!targeting && <CopyTargetsBanner view={view} />}
              {!targeting && <MiracleBanner view={view} />}
              {!targeting && <CastPermissionBanner view={view} />}
              {!targeting && <PendingCastBanner view={view} />}
              {!targeting && <NameTypeBanner view={view} />}
            </div>}
          </div>
        </div>
      </div>

      {/* Colonne du journal, sur toute la hauteur ; on peut la fermer pour agrandir la table. */}
      <button
        className={`sidebar-toggle ${logOpen ? "open" : ""} ${!logOpen && unread > 0 ? "blink" : ""}`}
        data-testid="bouton-journal"
        title={logOpen ? "Fermer le journal" : "Ouvrir le journal"}
        aria-expanded={logOpen}
        onClick={() => {
          storage.setLogOpen(!logOpen);
          setLogOpen(!logOpen);
        }}
      >
        {logOpen ? "▸" : "◂ Journal"}
        {!logOpen && unread > 0 && <span className="unread-badge">{unread}</span>}
      </button>
      {logOpen && (
        <aside className="sidebar">
          <div
            className="sidebar-resize"
            data-testid="poignee-journal"
            title="Tirer pour élargir ou réduire le journal (double-clic : largeur par défaut)"
            onPointerDown={(e) => {
              e.preventDefault();
              const handle = e.currentTarget;
              handle.setPointerCapture(e.pointerId);
              let width = logWidth;
              const move = (ev: PointerEvent) => {
                width = Math.round(Math.min(Math.max(window.innerWidth - ev.clientX, 200), window.innerWidth * 0.6));
                setLogWidth(width);
              };
              const up = () => {
                handle.removeEventListener("pointermove", move);
                handle.removeEventListener("pointerup", up);
                storage.setLogWidth(width);
              };
              handle.addEventListener("pointermove", move);
              handle.addEventListener("pointerup", up);
            }}
            onDoubleClick={() => {
              setLogWidth(null);
              storage.setLogWidth(null);
            }}
          />
          <SharedZones view={view} />
          <ChatTabs tab={tab} setTab={setTab} unread={unread} />
          {tab === "journal" ? <Log view={view} /> : <Chat />}
        </aside>
      )}

      <EndScreen view={view} />
      {zoneViewer && <ZoneViewer view={view} target={zoneViewer} onClose={() => setZoneViewer(null)} />}
      <TurnClock view={view} />
      <CardZoom view={view} />
      <AnimationLayer view={view} />
      <AutoAim view={view} />
      <MusicPlayer />
      <Overlays />
    </div>
    </StackTargetsProvider>
  );
}

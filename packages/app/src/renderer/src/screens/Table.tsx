import { useState } from "react";
import { StackTargetsProvider } from "../components/StackTargets";
import { turnDriverId } from "@magic-trims/core";
import { Overlays } from "../components/Overlays";
import { CardZoom } from "../components/CardZoom";
import { useSession } from "../session";
import { useUi } from "../ui-store";
import { storage } from "../storage";
import { type ZoneTarget, opponents, sameSide, usePrioritySound } from "./table/utils";
import { useCombatUi, CombatPanel, DamageSplitPanel } from "./table/combat";
import { CardChoicePanel, GraveyardTargetPicker } from "./table/choix-cartes";
import { useTriggerTargets, CopyTargetsBanner, MiracleBanner, DecisionBanner, TargetingBanner, CastPermissionBanner, PendingCastBanner, NameTypeBanner, VoteBanner } from "./table/bannieres";
import { ScryPanel, TriggerOrderPanel, ReplacementChoicePanel, ManaChoicePanel, LegendRulePanel, CommanderZonePanel, ModesPanel, ModesPrompt, ManaPickPrompt } from "./table/panneaux";
import { TurnClock, PlayerArea, OpeningHandPanel, Hand } from "./table/joueur";
import { TurnBand, Toolbar } from "./table/barre";
import { SharedZones, CenterStack, Log, ZoneViewer } from "./table/centre";

export function Table() {
  const s = useSession();
  const view = s.view!;
  const me = view.viewerId;
  const [zoneViewer, setZoneViewer] = useState<ZoneTarget | null>(null);
  const [logOpen, setLogOpen] = useState(() => storage.getLogOpen());

  // Les adversaires, dans l'ordre du tour à partir du joueur suivant.
  const myIndex = view.turnOrder.indexOf(me);
  const others = [...view.turnOrder.slice(myIndex + 1), ...view.turnOrder.slice(0, myIndex)];
  const isActive = sameSide(view, view.turn.activePlayerId, me);
  // 800.4j : le joueur actif est parti pendant son tour ; le suivant dans l'ordre du tour fait avancer les étapes.
  const drivesTurn = isActive || (view.players[view.turn.activePlayerId]?.hasConceded === true && turnDriverId(view) === me);
  const combatUi = useCombatUi(view, isActive);
  const winners = view.outcome.winners;
  usePrioritySound(view);
  const { targeting } = useUi();
  const trigger = useTriggerTargets(view);

  return (
    <StackTargetsProvider view={view}>
    <div className={`table ${targeting ? "targeting" : ""} ${logOpen ? "" : "log-closed"}`}>
      <div className="table-main" data-testid="table">
        <VoteBanner view={view} />
        <TargetingBanner />
        {!targeting && <DecisionBanner view={view} />}
        {!targeting && <CopyTargetsBanner view={view} />}
        {!targeting && <MiracleBanner view={view} />}
        {!targeting && <CastPermissionBanner view={view} />}
        {!targeting && <PendingCastBanner view={view} />}
        {!targeting && <NameTypeBanner view={view} />}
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
        {trigger.waitingName && !targeting && (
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
            <Hand view={view} />
            <CombatPanel view={view} isActive={isActive} combat={combatUi} />
            <DamageSplitPanel view={view} />
            <Toolbar view={view} isActive={drivesTurn} />
          </div>
          <CenterStack view={view} />
        </div>
      </div>

      {/* Colonne du journal, sur toute la hauteur ; on peut la fermer pour agrandir la table. */}
      <button
        className={`sidebar-toggle ${logOpen ? "open" : ""}`}
        data-testid="bouton-journal"
        title={logOpen ? "Fermer le journal" : "Ouvrir le journal"}
        aria-expanded={logOpen}
        onClick={() => {
          storage.setLogOpen(!logOpen);
          setLogOpen(!logOpen);
        }}
      >
        {logOpen ? "▸" : "◂ Journal"}
      </button>
      {logOpen && (
        <aside className="sidebar">
          <SharedZones view={view} />
          <Log view={view} />
        </aside>
      )}

      {winners && (
        <div className="outcome">
          {winners.length === 0
            ? "Tous les joueurs sont éliminés : égalité."
            : `Victoire de ${winners.map((id) => view.players[id]!.name).join(" et ")} !`}
        </div>
      )}
      {zoneViewer && <ZoneViewer view={view} target={zoneViewer} onClose={() => setZoneViewer(null)} />}
      <TurnClock view={view} />
      <CardZoom view={view} />
      <Overlays />
    </div>
    </StackTargetsProvider>
  );
}

import { useEffect, useRef } from "react";
import { useStackTargets } from "../../components/StackTargets";
import { type CardView, type GameView, type PlayerView, type VisibleCardView } from "@magic-trims/core";
import { Card } from "../../components/Card";
import { Modal } from "../../components/Modal";
import { ManaText } from "../../components/ManaText";
import { cardData, cardImage, cardName, cardText, abilityText, localizeLogMessage } from "../../cards";
import { useUi } from "../../ui-store";
import { type ZoneTarget, useDrop, findCard, targetProps, openCardMenu, stackOffset, ZONE_TITLES } from "./utils";
import { Pile } from "./joueur";

export function Preview(props: { view: GameView }) {
  const { preview } = useUi();
  const card = preview;
  const img = card ? cardImage(props.view, card, "normal") : null;
  const data = card ? cardData(props.view, card) : undefined;
  const text = data && card && !card.hidden ? cardText(data, card.faceIndex) : undefined;
  return (
    <div className="preview">
      {img ? (
        <img src={img} alt={card ? cardName(props.view, card) : ""} />
      ) : data && text ? (
        <div className="preview-text">
          <strong>{text.name}</strong> {data.manaCost}
          <div>{text.typeLine}</div>
          <p>{text.oracleText}</p>
        </div>
      ) : (
        <div className="preview-empty">Survole une carte pour l'agrandir</div>
      )}
    </div>
  );
}

export function SharedZones(props: { view: GameView }) {
  const { view } = props;
  const stackDrop = useDrop({ zone: "stack", playerId: view.viewerId }, view);
  const { targeting } = useUi();
  return (
    <div className="shared-zones">
      {view.plane.length > 0 && (
        <div className="plane">
          <span className="zone-label">Plan actif</span>
          {view.plane.map((c) => (
            <Card key={c.instanceId} view={view} card={c} size="small" />
          ))}
        </div>
      )}
      <div className={`stack ${stackDrop.className}`} {...stackDrop.handlers}>
        <span className="zone-label">
          Pile {view.stack.length > 0 ? `(${view.stack.length})` : ""}
          {view.priority && ` · priorité : ${view.players[view.priority.playerId]!.name}`}
        </span>
        {view.stack.length === 0 && <div className="hint stack-hint">Les sorts lancés s'affichent au centre de la table.</div>}
      </div>
    </div>
  );
}

/**
 * La pile, au centre de la table : chaque sort lancé ou capacité activée y arrive par-dessus
 * le précédent (le dernier, en haut de la pile, est au premier plan), jusqu'à sa résolution.
 */
export function CenterStack(props: { view: GameView }) {
  const { view } = props;
  const { targeting } = useUi();
  const stackDrop = useDrop({ zone: "stack", playerId: view.viewerId }, view);
  const stackTargets = useStackTargets();
  if (view.stack.length === 0) return null;
  const offset = stackOffset(view.stack.length);
  const top = view.stack.at(-1)!;
  const topController = top.controllerId ? view.players[top.controllerId]?.name : undefined;
  const topLabel = top.hidden ? "" : top.ability ? `Capacité de ${cardName(view, top)}` : cardName(view, top);
  // Pendant un ciblage qui ne vise pas un sort, la pile s'efface pour laisser cliquer les cartes dessous.
  const spec = targeting?.specs[targeting.chosen.length];
  const passive = Boolean(targeting && !spec?.spell);
  return (
    <div className={`center-stack ${passive ? "passive" : ""}`} aria-label="Pile">
      <div className={`center-stack-box ${stackDrop.className}`} {...stackDrop.handlers}>
        <div className="center-stack-title">
          Pile ({view.stack.length})
          {view.priority && <> · priorité : {view.players[view.priority.playerId]!.name}</>}
        </div>
        <div
          className="center-stack-cards"
          style={{ width: 118 + offset * (view.stack.length - 1), height: 165 + offset * (view.stack.length - 1) }}
        >
          {view.stack.map((c, i) => (
            <div
              key={c.instanceId ?? i}
              className={`center-stack-item ${c.controllerId === view.viewerId ? "from-me" : "from-other"}`}
              style={{ left: i * offset, top: i * offset, zIndex: i + 1 }}
              onMouseEnter={() => c.instanceId && stackTargets.setHovered(c.instanceId)}
              onMouseLeave={() => stackTargets.setHovered(null)}
            >
              <Card
                view={view}
                card={c}
                size="medium"
                draggable
                onMenu={(e) => openCardMenu(e, view, c)}
                {...(targeting ? targetProps(view, targeting, c) : {})}
              />
            </div>
          ))}
        </div>
        <div className="center-stack-caption">
          {topLabel}
          {topController && <span className="center-stack-who"> · {topController}</span>}
        </div>
        <StackEffect view={view} item={top} />
      </div>
    </div>
  );
}

/** Effet de l'objet du dessus de la pile (le prochain à se résoudre) : texte, valeur de X et cibles. */
export function StackEffect(props: { view: GameView; item: CardView }) {
  const { view, item } = props;
  if (item.hidden) return null;
  const v = item as VisibleCardView;
  let text = "";
  const data = cardData(view, v);
  if (v.ability) {
    // Texte imprimé dans la langue du client ; l'anglais (lu par le moteur) en repli.
    text = abilityText(view, v);
  } else if (data) text = cardText(data, v.faceIndex).oracleText;
  const targetName = (t: { kind: "card" | "player"; id: string }): string => {
    if (t.kind === "player") return view.players[t.id]?.name ?? "joueur";
    const c = findCard(view, t.id);
    return c ? cardName(view, c) : "carte";
  };
  const targets = (v.targets ?? []).map(targetName);
  const modes = v.modes?.chosen;
  if (!text && targets.length === 0 && v.xValue === undefined) return null;
  return (
    <div className="center-stack-effect" aria-label="Effet en cours de résolution">
      <div className="center-stack-effect-title">
        {v.ability ? (v.ability.activated ? "Capacité activée" : "Capacité déclenchée") : "Sort"} · prochain à se résoudre
      </div>
      {text && (
        <div className="center-stack-effect-text">
          <ManaText text={text} />
        </div>
      )}
      {v.xValue !== undefined && <div className="center-stack-effect-line">X = {v.xValue}</div>}
      {targets.length > 0 && <div className="center-stack-effect-line">Cible{targets.length > 1 ? "s" : ""} : {targets.join(", ")}</div>}
      {modes && modes.length > 0 && <div className="center-stack-effect-line">Mode{modes.length > 1 ? "s" : ""} choisi{modes.length > 1 ? "s" : ""} : {modes.map((m) => m + 1).join(", ")}</div>}
    </div>
  );
}

export function Log(props: { view: GameView }) {
  const end = useRef<HTMLDivElement>(null);
  const last = props.view.log.at(-1)?.seq;
  useEffect(() => {
    void end.current?.scrollIntoView({ block: "end" });
  }, [last]);
  return (
    <div className="log">
      {props.view.log.map((e) => (
        <div key={e.seq} className="log-line">
          <ManaText text={localizeLogMessage(props.view, e.message)} />
        </div>
      ))}
      <div ref={end} />
    </div>
  );
}

export function ZoneViewer(props: { view: GameView; target: ZoneTarget; onClose: () => void }) {
  const { view, target } = props;
  const player: PlayerView = view.players[target.playerId]!;
  const cards = (player.zones[target.zone as keyof PlayerView["zones"]] ?? []).filter(
    (c) => !c.hidden || target.zone !== "library",
  );
  const shown = target.zone === "graveyard" ? [...cards].reverse() : cards;
  return (
    <Modal title={`${ZONE_TITLES[target.zone] ?? target.zone} de ${player.name}`} onClose={props.onClose} wide>
      {shown.length === 0 && <p className="hint">Aucune carte.</p>}
      <p className="hint">Clic droit sur une carte pour la déplacer (ou la lancer, quand un effet le permet).</p>
      <div className="zone-grid">
        {shown.map((c, i) => (
          <Card key={c.instanceId ?? i} view={view} card={c} size="medium" onMenu={(e) => openCardMenu(e, view, c)} />
        ))}
      </div>
    </Modal>
  );
}

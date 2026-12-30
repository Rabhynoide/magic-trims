import { de } from "../../francais";
import { useEffect, useMemo, useRef, useState } from "react";
import { useStackTargets } from "../../components/StackTargets";
import { type CardView, type GameView, type PlayerView, type VisibleCardView, logLineKind, logSegments } from "@magic-trims/core";
import { Card } from "../../components/Card";
import { Modal } from "../../components/Modal";
import { ManaText } from "../../components/ManaText";
import { cardData, cardName, cardText, abilityText, localizeLogMessage } from "../../cards";
import { ui, useUi } from "../../ui-store";
import { localizer } from "../../localization";
import { type ZoneTarget, useDrop, estMachination, findCard, targetProps, openCardMenu, stackOffset, ZONE_TITLES } from "./utils";

/**
 * Cartes dont les effets touchent toute la table : plan actif (Planechase) et machinations en marche (Archenemy, 904.8).
 * Elles restent visibles journal fermé, sans couvrir les commandants ; la carte entière au survol.
 */
export function SharedZones(props: { view: GameView }) {
  const { view } = props;
  const { targeting } = useUi();
  const machinations = Object.values(view.players).flatMap((p) => p.zones.command.filter((c) => estMachination(view, c)).map((c) => ({ c, joueur: p.name })));
  if (view.plane.length === 0 && machinations.length === 0) return null;
  return (
    <div className="shared-zones">
      {view.plane.length > 0 && (
        <div className="plane" data-testid="plan-actif">
          <span className="zone-label">Plan actif</span>
          {view.plane.map((c) => (
            <Card key={c.instanceId} view={view} card={c} vignette />
          ))}
        </div>
      )}
      {machinations.map(({ c, joueur }) => (
        <div className="plane" key={c.instanceId}>
          <span className="zone-label" data-testid="machination-en-cours" title="Machination en marche (zone de commandement, règle 904.8)">
            {/\bOngoing\b/.test(cardData(view, c)?.typeLine ?? "") ? "Machination permanente" : "Machination en cours"} {de(joueur)}
          </span>
          <Card view={view} card={c} vignette onMenu={(e) => openCardMenu(e, view, c)} {...(targeting ? targetProps(view, targeting, c) : {})} />
        </div>
      ))}
    </div>
  );
}

/**
 * Cartes révélées (#366) : montrées à tous au-dessus de la pile (colonne de droite, sans rien couvrir), jusqu'à ce que le joueur ferme le panneau
 * (ou qu'une nouvelle révélation arrive). Les cartes viennent de la vue : copies figées au moment de la révélation.
 */
export function RevealPanel(props: { view: GameView }) {
  const { view } = props;
  const [closed, setClosed] = useState(0);
  const reveal = view.reveal;
  if (!reveal || reveal.seq <= closed) return null;
  const who = view.players[reveal.playerId]?.name ?? "?";
  return (
    <div className="reveal-panel" data-testid="reveal-panel" aria-label="Cartes révélées">
      <div className="center-stack-title">
        {reveal.label ?? `${who} révèle`}
        <button type="button" className="reveal-close" aria-label="Fermer" onClick={() => setClosed(reveal.seq)}>
          ✕
        </button>
      </div>
      <div className="reveal-cards">
        {reveal.cards.map((c, i) => (
          <Card key={`${reveal.seq}-${i}`} view={view} card={c} size="medium" />
        ))}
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
  // Pile masquable : elle peut cacher une carte à cibler derrière elle.
  const [masquee, setMasquee] = useState(false);
  if (view.stack.length === 0) return null;
  if (masquee) {
    return (
      <div className="center-stack" aria-label="Pile">
        <button className="center-stack-toggle" data-testid="pile-afficher" onClick={() => setMasquee(false)}>
          Afficher la pile ({view.stack.length})
        </button>
      </div>
    );
  }
  const offset = stackOffset(view.stack.length);
  const top = view.stack.at(-1)!;
  const topController = top.controllerId ? view.players[top.controllerId]?.name : undefined;
  const topLabel = top.hidden ? "" : top.ability ? `Capacité ${de(cardName(view, top))}` : cardName(view, top);
  // Pendant un ciblage qui ne vise pas un sort, la pile s'efface pour laisser cliquer les cartes dessous.
  const spec = targeting?.specs[targeting.index];
  const passive = Boolean(targeting && !spec?.spell);
  return (
    <div className={`center-stack ${passive ? "passive" : ""}`} aria-label="Pile">
      {/* Une seule ligne quand la question en bas à droite prend la place (table.css). */}
      <div className="pile-ligne">
        <strong>Pile ({view.stack.length})</strong> : {topLabel}
        {topController && ` · ${topController}`}
      </div>
      <div className={`center-stack-box ${stackDrop.className}`} {...stackDrop.handlers}>
        <div className="center-stack-title">
          Pile ({view.stack.length})
          {view.priority && <> · priorité : {view.players[view.priority.playerId]!.name}</>}
          {view.priority?.playerId === view.viewerId && view.stack.length > 0 && <> · à toi : passe pour résoudre la pile</>}
          <button className="center-stack-toggle" data-testid="pile-masquer" title="Masquer la pile pour voir derrière" onClick={() => setMasquee(true)}>
            Masquer
          </button>
        </div>
        <div
          className="center-stack-cards"
          style={{
            width: `calc(var(--stack-card-w) + ${offset * (view.stack.length - 1)}px)`,
            height: `calc(var(--stack-card-h) + ${offset * (view.stack.length - 1)}px)`,
          }}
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
function StackEffect(props: { view: GameView; item: CardView }) {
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
  // Suit les nouvelles lignes seulement si on est déjà en bas : on peut remonter lire le début de la partie.
  const atBottom = useRef(true);
  useEffect(() => {
    if (atBottom.current) void end.current?.scrollIntoView({ block: "end" });
  }, [last]);
  const names = useMemo(() => logCardNames(props.view), [props.view.cardData, localizer.version]);
  const playerNames = props.view.turnOrder.map((id) => props.view.players[id]?.name ?? "").filter(Boolean);
  const playerIndex = new Map(playerNames.map((n, i) => [n, i]));
  return (
    <div
      className="log"
      data-testid="journal"
      onScroll={(e) => {
        const el = e.currentTarget;
        atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      }}
    >
      {props.view.log.map((e) => {
        const text = localizeLogMessage(props.view, e.message);
        return (
          <div key={e.seq} className={`log-line ${logLineKind(text)}`}>
            {logSegments(text, names.list, playerNames).map((seg, i) =>
              seg.kind === "card" ? (
                <LogCardName key={i} view={props.view} name={seg.text} card={names.byName.get(seg.text)!} />
              ) : seg.kind === "player" ? (
                <span key={i} className={`log-player log-player-${playerIndex.get(seg.text) ?? 0}`}>
                  {seg.text}
                </span>
              ) : seg.kind === "text" ? (
                <ManaText key={i} text={seg.text} />
              ) : (
                <span key={i} className={`log-${seg.kind}`}>
                  {seg.text}
                </span>
              ),
            )}
          </div>
        );
      })}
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
    <Modal title={`${ZONE_TITLES[target.zone] ?? target.zone} ${de(player.name)}`} onClose={props.onClose} wide>
      {shown.length === 0 && <p className="hint">Aucune carte.</p>}
      {target.zone !== "hand" && <p className="hint">Clic droit sur une carte pour voir ce que tu peux en faire (la lancer ou l'activer, quand c'est permis).</p>}
      <div className="zone-grid">
        {shown.map((c, i) => (
          <Card key={c.instanceId ?? i} view={view} card={c} size="medium" onMenu={(e) => openCardMenu(e, view, c)} />
        ))}
      </div>
    </Modal>
  );
}

/** Noms de cartes (anglais et traduits, faces comprises) repérés dans le journal, avec la carte à agrandir. */
function logCardNames(view: GameView): { list: string[]; byName: Map<string, VisibleCardView> } {
  const byName = new Map<string, VisibleCardView>();
  const add = (name: string | undefined, cardId: string, faceIndex: number) => {
    if (name && !byName.has(name)) byName.set(name, { cardId, faceIndex, hidden: false } as unknown as VisibleCardView);
  };
  for (const [cardId, data] of Object.entries(view.cardData)) {
    add(data.localized?.name, cardId, 0);
    add(data.name, cardId, 0);
    data.faces?.forEach((f, i) => {
      add(data.localized?.faces?.[i]?.name, cardId, i);
      add(f.name, cardId, i);
    });
  }
  return { list: [...byName.keys()], byName };
}

/** Nom de carte dans le journal : la carte agrandie s'affiche au survol, comme sur la table. */
function LogCardName(props: { view: GameView; name: string; card: VisibleCardView }) {
  return (
    <span
      className="log-card"
      onMouseEnter={(e) => ui.hoverCard(props.card, e.currentTarget)}
      onMouseLeave={() => ui.cancelZoom()}
    >
      {props.name}
    </span>
  );
}

import { DISGUISE_IMAGE } from "../disguise-image";
import type { CardView, GameView } from "@magic-trims/core";
import { cardArt, cardData, cardImage, cardName, creaturePT, supportHint, supportOf } from "../cards";
import { counterLabel, keywordBadgeId, playableIds, timingBlockedIds } from "@magic-trims/core";
import { KeywordIcons } from "./KeywordIcons";
import { ui, useUi } from "../ui-store";
import { session } from "../session";
import { useSignaledBy } from "../signals";
import { useStackTargets } from "./StackTargets";
import { useNouveau } from "../tour-adverse-store";

/** Zones où une carte est visible de tous : seules celles-ci se signalent. */
const SIGNALABLE_ZONES: string[] = ["battlefield", "graveyard", "exile", "command", "stack"];

export const DRAG_TYPE = "application/x-magic-card";

/** Une carte sur la table : image, état engagé, marqueurs. */
export function Card(props: {
  view: GameView;
  card: CardView;
  size?: "tiny" | "small" | "medium";
  /** Champ de bataille : illustration recadrée, nom et force/endurance ; la carte entière au survol. */
  vignette?: boolean;
  /** Vignette : nombre d'icônes de capacités qui tiennent en largeur. */
  keywordSlots?: number;
  onMenu?: (e: React.MouseEvent) => void;
  onDoubleClick?: (e: React.MouseEvent) => void;
  draggable?: boolean;
  attachments?: CardView[];
  /** Menu, choix de cible… d'une carte attachée (Aura, Équipement). */
  attachmentProps?: (a: CardView) => AttachmentProps;
  /** Mode sélection (par exemple pour un mulligan) : un clic choisit la carte. */
  selected?: boolean;
  onSelect?: () => void;
  /** Étiquette de combat (« attaque Bruno », « bloque Ours »…). */
  combat?: { kind: "attacking" | "blocking"; label: string };
}) {
  const { view, card } = props;
  // Créature face cachée par déguisement, vue par les autres joueurs : la carte de rappel (parade {2} publique).
  const img = card.hidden && card.disguise ? DISGUISE_IMAGE : props.vignette ? cardArt(view, card) : cardImage(view, card, props.size === "medium" ? "normal" : "small");
  const name = cardName(view, card);
  const counters = Object.entries(card.counters);
  const id = card.instanceId;
  const stackTargets = useStackTargets();
  const signaledBy = useSignaledBy("card", id ?? undefined);
  const nouveau = useNouveau(props.vignette ? id : null);
  const keywords = props.vignette ? (card.keywords ?? []) : [];
  // Sur une vignette, un mot-clé gagné est montré par son icône : pas de second badge écrit.
  const effects = (card.hidden ? [] : (card.effects ?? [])).filter((e) => !(e.kind === "gain" && e.keyword && keywords.some((k) => k.id === keywordBadgeId(e.keyword!))));
  const { targeting, boardPick, manaSel } = useUi();
  // Choix de permanents sur la table : la carte devient cliquable sans que chaque endroit qui l'affiche s'en occupe.
  const pickable = Boolean(id && boardPick?.ids.includes(id));
  const selected = pickable ? boardPick!.picked.includes(id!) : props.selected || (!!id && manaSel.includes(id));
  const onSelect = pickable ? () => ui.togglePick(id!) : props.onSelect;
  const stackTargeted = Boolean(id && stackTargets.cards.has(id));
  // Contour lumineux : le moteur accepterait de jouer ou d'activer cette carte maintenant (jamais pendant un choix de cibles ou de cartes).
  const playable = Boolean(id && !onSelect && !targeting && playableIds(view).has(id));
  // Grisée : carte de ta main que le moteur refuse maintenant pour une question de timing (jamais pendant un choix).
  const timingBlocked = Boolean(id && !playable && !onSelect && !targeting && card.zone !== "battlefield" && timingBlockedIds(view).has(id));
  return (
    <div
      className={`card card-${props.size ?? "small"} ${props.vignette ? "vignette" : ""} ${keywords.length > 0 ? "has-keywords" : ""} ${playable ? "playable" : ""} ${timingBlocked ? "timing-blocked" : ""} ${stackTargeted ? "stack-targeted" : ""} ${card.tapped ? "tapped" : ""} ${pickable ? "pickable" : ""} ${onSelect ? "selectable" : ""} ${selected ? "selected" : ""} ${props.combat ? props.combat.kind : ""} ${signaledBy.length > 0 ? "signaled" : ""} ${nouveau ? "neuf" : ""}`}
      draggable={Boolean(props.draggable && id)}
      onDragStart={(e) => {
        if (!id) return;
        e.dataTransfer.setData(DRAG_TYPE, id);
        e.dataTransfer.effectAllowed = "move";
        ui.setPreview(null);
        ui.cancelZoom();
      }}
      onContextMenu={(e) => {
        if (!props.onMenu) return;
        e.preventDefault();
        props.onMenu(e);
      }}
      onClick={(e) => {
        if (onSelect && e.button === 0) return onSelect();
        if (props.onMenu && e.button === 0 && e.altKey) props.onMenu(e);
      }}
      onDoubleClick={props.onDoubleClick}
      onMouseEnter={(e) => {
        if (card.hidden) return;
        ui.setPreview(card);
        ui.hoverCard(card, e.currentTarget);
      }}
      onMouseLeave={() => {
        ui.setPreview(null);
        ui.cancelZoom();
      }}
      onMouseDown={(e) => {
        ui.cancelZoom();
        // Clic molette : montre la carte aux autres (zones visibles de tous seulement ; le moteur le revérifie).
        if (e.button === 1) {
          e.preventDefault();
          if (id && !card.hidden && SIGNALABLE_ZONES.includes(card.zone)) session.signal({ kind: "card", id });
        }
      }}
      data-signale={signaledBy.length > 0 ? signaledBy.join(", ") : undefined}
      data-testid="carte"
      data-card-name={name}
      data-instance-id={id ?? undefined}
    >
      {img ? (
        <img src={img} alt={name} draggable={false} loading="lazy" />
      ) : (
        <div className="card-back">{card.hidden || props.vignette ? "" : name}</div>
      )}
      {props.vignette && !card.hidden && <span className="vignette-nom">{name}</span>}
      {props.vignette && card.tapped && (
        <span className="vignette-engagee" title="Engagée" aria-label="engagée">
          ⟳
        </span>
      )}
      {card.faceDown && !card.hidden && <span className="card-flag">face cachée</span>}
      {!card.hidden && card.ability && (
        <span className="card-flag" title={card.ability.text}>
          capacité{card.ability.needsTargets ? " · cible ?" : ""}
        </span>
      )}
      {(() => {
        const data = card.faceDown ? undefined : cardData(view, card);
        const support = data && supportOf(data);
        if (!support || support.level === "full") return null;
        return (
          <span className={`card-support ${support.level}`} title={supportHint(support)}>
            {support.level === "manual" ? "main" : "½"}
          </span>
        );
      })()}
      {props.combat && <span className={`card-combat ${props.combat.kind}`}>{props.combat.label}</span>}
      {/* Marqueurs et force/endurance : calque qui reste à l'endroit même si la carte est engagée. */}
      <div className="card-stats">
        {keywords.length > 0 && <KeywordIcons keywords={keywords} places={props.keywordSlots ?? 3} />}
        {counters.length > 0 && (
          <div className="card-counters">
            {counters.map(([kind, n]) => {
              const c = counterBadge(kind, n);
              return (
                <span key={kind} data-testid="marqueur" data-kind={kind} className={`counter ${c.tone}`} title={`${n} marqueur${n > 1 ? "s" : ""} ${kind}`}>
                  {c.label}
                </span>
              );
            })}
          </div>
        )}
        {effects.length > 0 && (
          <div className="card-effects">
            {effects.map((e, i) => (
              <span key={i} data-testid="badge-effet" className={`card-effect ${e.temporary ? "temporary" : "granted"} ${e.kind}`} title={`${e.label} ${e.duration}${e.source ? ` (${e.source})` : ""}`}>
                {e.badge}
              </span>
            ))}
          </div>
        )}
        {(() => {
          // Face cachée vue de l'extérieur : force et endurance publiques (2/2 de base).
          const pt = card.hidden && card.faceDownStats ? { ...card.faceDownStats, base: card.faceDownStats.power === 2 && card.faceDownStats.toughness === 2, printed: { power: "2", toughness: "2" } } : creaturePT(view, card);
          if (!pt) return null;
          const damage = card.damage ?? 0;
          const toughness = pt.toughness - damage;
          const printedP = Number(pt.printed?.power);
          const printedT = Number(pt.printed?.toughness);
          const tone = (value: number, printed: number) =>
            Number.isNaN(printed) || value === printed ? "" : value > printed ? "up" : "down";
          const title = [
            pt.printed ? `Imprimée : ${pt.printed.power}/${pt.printed.toughness}` : null,
            pt.base ? null : `Actuelle : ${pt.power}/${pt.toughness}`,
            damage > 0 ? `${damage} blessure${damage > 1 ? "s" : ""}` : null,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <span className={`card-pt ${pt.base ? "" : "modified"} ${damage > 0 ? "damaged" : ""}`} title={title}>
              <span className={tone(pt.power, printedP)}>{pt.power}</span>/
              <span className={damage > 0 ? "hurt" : tone(pt.toughness, printedT)}>{toughness}</span>
            </span>
          );
        })()}
      </div>
      {props.attachments && props.attachments.length > 0 && (
        <div className="card-attachments">
          {props.attachments.map((a) => (
            <Attachment key={a.instanceId ?? ""} view={view} card={a} host={card} {...props.attachmentProps?.(a)} />
          ))}
        </div>
      )}
    </div>
  );
}

export interface AttachmentProps {
  onMenu?: (e: React.MouseEvent) => void;
  selected?: boolean;
  onSelect?: () => void;
}

/**
 * Étiquette d'une carte attachée, posée sur la carte hôte : le survol agrandit
 * l'Aura ou l'Équipement lui-même (pas l'hôte), le clic droit ouvre son menu,
 * on peut la glisser ailleurs et la choisir comme cible.
 */
function Attachment(props: { view: GameView; card: CardView; host: CardView } & AttachmentProps) {
  const { view, card, host } = props;
  const id = card.instanceId;
  const name = cardName(view, card);
  const stackTargets = useStackTargets();
  const stackTargeted = Boolean(id && stackTargets.cards.has(id));
  return (
    <span
      data-instance-id={id ?? undefined}
      className={`card-attachment ${stackTargeted ? "stack-targeted" : ""} ${props.onSelect ? "selectable" : ""} ${props.selected ? "selected" : ""}`}
      title={name}
      draggable={Boolean(id)}
      onDragStart={(e) => {
        e.stopPropagation();
        if (!id) return;
        e.dataTransfer.setData(DRAG_TYPE, id);
        e.dataTransfer.effectAllowed = "move";
        ui.setPreview(null);
        ui.cancelZoom();
      }}
      onMouseEnter={(e) => {
        if (card.hidden) return;
        ui.setPreview(card);
        ui.hoverCard(card, e.currentTarget);
      }}
      onMouseLeave={(e) => {
        ui.cancelZoom();
        // De retour sur la carte hôte : c'est elle qu'on agrandit de nouveau.
        const hostEl = e.currentTarget.closest(".card");
        if (hostEl instanceof HTMLElement && e.relatedTarget instanceof Node && hostEl.contains(e.relatedTarget)) {
          ui.setPreview(host);
          ui.hoverCard(host, hostEl);
        } else ui.setPreview(null);
      }}
      onMouseDown={(e) => {
        e.stopPropagation();
        ui.cancelZoom();
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (props.onSelect && e.button === 0) return props.onSelect();
        if (props.onMenu && e.button === 0 && e.altKey) props.onMenu(e);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        props.onMenu?.(e);
      }}
    >
      {card.tapped && <span className="card-attachment-tapped" aria-label="engagée">↷</span>}
      {name}
    </span>
  );
}

/** Pastille compacte d'un type de marqueur : « +3 », « −2 », « 4 charge »… */
function counterBadge(kind: string, n: number): { label: string; tone: string } {
  if (kind === "+1/+1") return { label: `+${n}`, tone: "plus" };
  if (kind === "-1/-1") return { label: `−${n}`, tone: "minus" };
  if (kind === "loyalty") return { label: `◆${n}`, tone: "loyalty" };
  return { label: `${n} ${counterLabel(kind)}`, tone: "" };
}

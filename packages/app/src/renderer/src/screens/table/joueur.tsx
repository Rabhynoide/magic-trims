import { Bandeau, attaquantsDe } from "./bandeau";
import { useCallback, useEffect, useRef, useState } from "react";
import { useStackTargets } from "../../components/StackTargets";
import { playableIds, TURN_TIMER_WARNING_SECONDS, playersChoosingOpeningHand, type CardView, type GameView, type PlayerId, type VisibleCardView } from "@magic-trims/core";
import { Card } from "../../components/Card";
import { battlefieldRow, cardImage, cardName } from "../../cards";
import { libraryTopItems } from "../../menus";
import { session, useSession } from "../../session";
import { sleeveCss } from "../../sleeves";
import { ui, useUi } from "../../ui-store";
import { act, type ZoneTarget, sameSide, useDrop, tapOrProduce, targetProps, playCard, openCardMenu, estMachination } from "./utils";
import { type CombatUi } from "./combat";
import { Question, RANG, type Pied } from "./dock";
import { ECART, tailleVignettes } from "./taille-cartes";
import { groupIdentical, type PermanentGroup } from "./piles";

/**
 * Chrono de réflexion (option de la partie) : une pastille flottante, qui ne touche pas à la mise en
 * page. Elle prévient quand il reste peu de temps ; c'est l'hôte qui décide de l'échéance.
 */
export function TurnClock(props: { view: GameView }) {
  const { view } = props;
  const clock = useSession().clock;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!clock) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [clock]);
  if (!clock || view.outcome.winners) return null;
  const remaining = Math.max(0, clock.remainingMs - (now - clock.receivedAt));
  const seconds = Math.ceil(remaining / 1000);
  const mine = clock.waiting.includes(view.viewerId);
  const names = clock.waiting.map((id) => view.players[id]?.name ?? "?").join(", ");
  const level = seconds <= 3 ? "urgent" : seconds <= TURN_TIMER_WARNING_SECONDS ? "warning" : "";
  const text = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <div className={`turn-clock ${level} ${mine ? "mine" : ""}`} role="timer" aria-live={level ? "polite" : "off"}>
      <span className="turn-clock-time">{text}</span>
      <span className="turn-clock-who">{mine ? "À toi de jouer" : `Attend ${names}`}</span>
    </div>
  );
}

export function PlayerArea(props: {
  view: GameView;
  playerId: PlayerId;
  compact?: boolean;
  onOpenZone: (t: ZoneTarget) => void;
  combat: CombatUi;
  /** Adversaire : son champ de bataille est agrandi ; `onAgrandir` bascule (absent : pas d'agrandissement). */
  agrandi?: boolean;
  onAgrandir?: () => void;
}) {
  const { view, playerId } = props;
  const p = view.players[playerId]!;
  const isMe = playerId === view.viewerId;
  const sleeve = sleeveCss(p.sleeve);
  const bandeau = (
    <Bandeau view={view} playerId={playerId} compact={props.compact === true} onOpenZone={props.onOpenZone} agrandi={props.agrandi} onAgrandir={props.onAgrandir} />
  );
  const battlefieldDrop = useDrop({ zone: "battlefield", playerId }, view);
  const commandDrop = useDrop({ zone: "command", playerId }, view);
  // Les machinations en marche sont montrées avec les cartes communes (`SharedZones`), pas par-dessus les commandants.
  const commandement = view.players[playerId]!.zones.command.filter((c) => !estMachination(view, c));
  const graveDrop = useDrop({ zone: "graveyard", playerId }, view);
  const exileDrop = useDrop({ zone: "exile", playerId }, view);
  const libraryDrop = useDrop({ zone: "library", playerId }, view);
  // Carte du dessus connue (Bolas's Citadel, Realmwalker, Verge Rangers, Oracle of Mul Daya…) : le serveur ne l'envoie qu'aux joueurs qui peuvent la voir.
  const topCandidate = p.zones.library[0];
  const topKnown = topCandidate && !topCandidate.hidden ? topCandidate : null;
  const topImg = topKnown ? cardImage(view, topKnown, "small") : null;
  const active = sameSide(view, view.turn.activePlayerId, playerId);
  const eliminated = view.outcome.eliminated[playerId];
  const size = props.compact ? "tiny" : "small";
  const { targeting, boardPick } = useUi();
  const stackTargets = useStackTargets();

  // Une Aura ou un Équipement s'affiche sur la carte hôte, même si celle-ci est
  // à un autre joueur (Pacifisme posé sur une créature adverse).
  const allBattlefield = view.turnOrder.flatMap((pid) => view.players[pid]?.zones.battlefield ?? []);
  const onBattlefield = new Set(allBattlefield.map((c) => c.instanceId).filter(Boolean));
  const battlefield = p.zones.battlefield.filter((c) => !c.attachedTo || !onBattlefield.has(c.attachedTo));
  const attachmentsOf = (id: string | null) => (id ? allBattlefield.filter((c) => c.attachedTo === id) : []);
  const creatures = battlefield.filter((c) => battlefieldRow(view, c) === "creatures");
  const others = battlefield.filter((c) => battlefieldRow(view, c) === "others");
  const lands = battlefield.filter((c) => battlefieldRow(view, c) === "lands");

  // Permanents identiques (même carte, même état visible) : une pile avec un compteur « ×N », comme MTG Arena.
  // Pendant un choix de cibles, de permanents ou la préparation du combat, rien n'est regroupé : chaque exemplaire reste choisissable.
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const grouping = !targeting && !boardPick && !props.combat.mode;
  const playable = grouping ? playableIds(view) : new Set<string>();
  const pileOf = (cards: CardView[]) =>
    groupIdentical(
      cards,
      (c) => {
        const id = c.instanceId;
        if (!id || stackTargets.cards.has(id) || attachmentsOf(id).length > 0) return null;
        const label = props.combat.cardProps(c);
        if (label.combat || label.onSelect) return null;
        return playable.has(id) ? "jouable" : "";
      },
      grouping,
    );
  const creatureGroups = pileOf(creatures);
  const otherGroups = pileOf(others);
  const landGroups = pileOf(lands);

  // Taille des vignettes : les plus grandes qui laissent chaque rangée tenir sur une ligne (demande du user).
  const [battlefieldRef, battlefieldBox] = useElementSize<HTMLDivElement>();
  const shown = (groups: PermanentGroup[]) => groups.reduce((n, g) => n + (unfolded.has(g.key) ? g.cards.length : 1), 0);
  // Terrains et autres permanents partagent une rangée : les autres à gauche, les terrains à droite.
  // Une pile déborde de 5 px (marge de .card-pile) : sans les retirer, les terrains passent à la ligne.
  const piles = [...otherGroups, ...landGroups].filter((g) => g.cards.length > 1 && !unfolded.has(g.key)).length;
  const tailles = tailleVignettes(battlefieldBox.width - 4 - 5 * piles, battlefieldBox.height - 2, shown(creatureGroups), [shown(otherGroups), shown(landGroups)], props.agrandi ? 220 : props.compact ? 150 : 176, isMe && !props.compact);

  // Icônes de capacités (de 16 à 22 px, comme dans table.css) : autant qu'il en tient en largeur, quatre au plus.
  const slots = (w: number) => Math.max(1, Math.min(4, Math.floor((w - 2) / (Math.max(16, Math.min(22, w * 0.15)) + 1))));
  const renderCard = (c: CardView) => (
    <Card
      key={c.instanceId ?? Math.random()}
      view={view}
      card={c}
      size={size}
      vignette
      keywordSlots={slots(battlefieldRow(view, c) === "creatures" ? tailles.creature.w : tailles.bas.w)}
      draggable
      attachments={attachmentsOf(c.instanceId)}
      attachmentProps={(a) => ({
        onMenu: (e) => openCardMenu(e, view, a),
        ...(targeting ? targetProps(view, targeting, a) : {}),
      })}
      onMenu={(e) => openCardMenu(e, view, c)}
      onDoubleClick={(e) => c.instanceId && tapOrProduce(e, view, c)}
      {...(targeting ? targetProps(view, targeting, c) : props.combat.cardProps(c))}
    />
  );

  const toggleUnfolded = (key: string) =>
    setUnfolded((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const renderGroup = (g: PermanentGroup) => {
    if (g.cards.length === 1) return renderCard(g.cards[0]!);
    const open = unfolded.has(g.key);
    return (
      <div key={g.key} className={`card-pile ${open ? "open" : ""}`}>
        {open ? g.cards.map(renderCard) : renderCard(g.cards[0]!)}
        <button
          type="button"
          className="pile-count"
          data-testid="pile-compteur"
          title={open ? "Replier la pile" : `${g.cards.length} exemplaires identiques : clique pour les déplier`}
          onClick={() => toggleUnfolded(g.key)}
        >
          {open ? "▾" : `×${g.cards.length}`}
        </button>
      </div>
    );
  };

  return (
    <section
      className={`player-area ${props.compact ? "compact" : "mine"} ${active ? "active" : ""} ${attaquantsDe(view, playerId) > 0 ? "attaque" : ""} ${eliminated ? "eliminated" : ""} ${props.agrandi ? "agrandi" : ""}`}
      style={sleeve ? ({ "--sleeve": sleeve } as React.CSSProperties) : undefined}
    >
      {props.compact && bandeau}

      <div className="player-body">
        {/* Sa colonne : zones en 2 × 2 au format carte (Bibliothèque, Commandement / Cimetière, Exil), puis son portrait. Les adversaires ont des puces dans leur bandeau. */}
        {!props.compact && (
        <div className="colonne-moi">
        <div className="side-zones" style={{ "--rows": p.zones.phasedOut?.length > 0 ? 3 : 2 } as React.CSSProperties}>
          <div
            className={`pile ${libraryDrop.className}`}
            data-zone="library"
            data-owner={playerId}
            {...libraryDrop.handlers}
            onClick={(e) => {
              const items = libraryTopItems(view, playerId);
              if (items.length) ui.openMenu(e.clientX, e.clientY, items);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              const items = libraryTopItems(view, playerId);
              if (items.length) ui.openMenu(e.clientX, e.clientY, items);
            }}
            title={topKnown ? `Dessus de la bibliothèque : ${cardName(view, topKnown)}` : isMe ? "Bibliothèque : clic pour piocher, mélanger…" : "Bibliothèque"}
          >
            {topImg ? <img className="pile-top-known" src={topImg} alt="" /> : <div className="card-back pile-back" />}
            {topKnown && <span className="pile-top-badge">Dessus</span>}
            {isMe && p.zones.library.some((c) => !c.hidden) && (
              <button
                data-testid="cartes-connues"
                className="pile-known"
                onClick={(e) => {
                  e.stopPropagation();
                  props.onOpenZone({ zone: "library", playerId });
                }}
              >
                Cartes connues
              </button>
            )}
            <span className="pile-label">Bibliothèque {p.zones.library.length}</span>
          </div>
          <div className={`command-zone ${commandDrop.className}`} {...commandDrop.handlers} title="Zone de commandement">
            {commandement.length === 0 && <div className="pile-empty" />}
            {commandement.map((c) => (
              <div key={c.instanceId} className="command-card">
                <Card view={view} card={c} size={size} draggable onMenu={(e) => openCardMenu(e, view, c)} onDoubleClick={(e) => c.instanceId && tapOrProduce(e, view, c)} {...(targeting ? targetProps(view, targeting, c) : props.combat.cardProps(c))} />
                {!c.hidden && (c as VisibleCardView).isCommander && (
                  <span className="tax">taxe {2 * (p.commanderCasts[c.instanceId!] ?? 0)}</span>
                )}
              </div>
            ))}
            {commandement.length === 0 && <span className="pile-label">Commandement</span>}
          </div>
          <Pile
            view={view}
            cards={p.zones.graveyard}
            label="Cimetière"
            zone="graveyard"
            owner={playerId}
            drop={graveDrop}
            onOpen={() => props.onOpenZone({ zone: "graveyard", playerId })}
          />
          <Pile
            view={view}
            cards={p.zones.exile}
            label="Exil"
            zone="exile"
            owner={playerId}
            drop={exileDrop}
            onOpen={() => props.onOpenZone({ zone: "exile", playerId })}
          />
          {p.zones.phasedOut?.length > 0 && (
            <Pile
              view={view}
              cards={p.zones.phasedOut}
              label="Hors phase"
              onOpen={() => props.onOpenZone({ zone: "phasedOut", playerId })}
            />
          )}
        </div>
        {bandeau}
        </div>
        )}

        <div
          ref={battlefieldRef}
          className={`battlefield ${battlefieldDrop.className} ${tailles.creature.w < 80 ? "etroites" : ""} ${tailles.bas.w < 80 ? "bas-etroites" : ""}`}
          style={{ "--v-w": `${tailles.creature.w}px`, "--v-h": `${tailles.creature.h}px`, "--vb-w": `${tailles.bas.w}px`, "--vb-h": `${tailles.bas.h}px` } as React.CSSProperties}
          {...battlefieldDrop.handlers}
          // Clic à côté des cartes chez un adversaire : agrandir ou réduire. Les cartes et les piles gardent leurs clics.
          onClick={
            props.onAgrandir
              ? (e) => {
                  if (!(e.target as Element).closest(".card, .card-pile, button")) props.onAgrandir!();
                }
              : undefined
          }
        >
          {/* Les créatures sont du côté de la frise : en haut chez soi, en bas chez un adversaire (colonne inversée, qui défile depuis le bas). */}
          {["creatures", "bas"].map((rangee) =>
            rangee === "creatures" ? (
              creatures.length > 0 && (
                <div key={rangee} className="battlefield-row creatures" title="Créatures">
                  {creatureGroups.map(renderGroup)}
                </div>
              )
            ) : (
              otherGroups.length + landGroups.length > 0 && (
                <div key={rangee} className={`battlefield-row bas ${others.length ? "others" : ""} ${lands.length ? "lands" : ""}`}>
                  {otherGroups.length > 0 && (
                    <div
                      className="groupe-autres"
                      title="Artefacts, enchantements et autres permanents"
                      style={tailles.colonnesAutres ? { flex: "none", width: tailles.colonnesAutres * (tailles.bas.w + ECART) - ECART } : undefined}
                    >
                      {otherGroups.map(renderGroup)}
                    </div>
                  )}
                  {landGroups.length > 0 && (
                    <div className="groupe-terrains" title="Terrains">
                      {landGroups.map(renderGroup)}
                    </div>
                  )}
                </div>
              )
            ),
          )}
          {battlefield.length === 0 && <span className="zone-label">Champ de bataille</span>}
        </div>
      </div>
    </section>
  );
}

export function Pile(props: {
  view: GameView;
  cards: CardView[];
  label: string;
  /** Zone et propriétaire : repères des animations (cartes qui vont au cimetière ou en exil). */
  zone?: string;
  owner?: string;
  /** Sans `drop` : on ne peut rien y déposer (zone hors phase). */
  drop?: ReturnType<typeof useDrop>;
  onOpen: () => void;
}) {
  const top = props.cards.at(-1);
  const img = top ? cardImage(props.view, top, "small") : null;
  return (
    <div
      className={`pile ${props.drop?.className ?? ""}`}
      data-zone={props.zone}
      data-owner={props.owner}
      {...(props.drop?.handlers ?? {})}
      onClick={props.onOpen}
      title={`${props.label} : clic pour voir`}
    >
      {img ? <img src={img} alt="" /> : <div className="pile-empty" />}
      <span className="pile-label">
        {props.label} {props.cards.length}
      </span>
    </div>
  );
}

/**
 * Début de partie : chacun garde sa main ou prend un mulligan, en même temps.
 * Le tour 1 commence quand tout le monde a gardé ; l'hôte peut faire garder
 * sa main à un joueur qui tarde ou s'est déconnecté.
 */
export function OpeningHandPanel(props: { view: GameView }) {
  const { view } = props;
  if (playersChoosingOpeningHand(view).length === 0) return null;
  const me = view.players[view.viewerId]!;
  const isHost = session.state.isHost;
  const choosing = me.handKept === false;
  const toBottom = me.mulliganBottom ?? 0;
  const handSize = me.zones.hand.length - toBottom;
  const nextFree = view.settings.freeFirstMulligan && me.mulligans === 0;
  const pied: Pied | undefined =
    choosing && toBottom === 0
      ? {
          rang: RANG.main,
          oui: { label: `Garder (${handSize} ${handSize > 1 ? "cartes" : "carte"})`, onClick: () => void act({ type: "keepHand" }) },
          non: { label: "Mulligan", onClick: () => void act({ type: "mulligan" }) },
        }
      : undefined;
  return (
    <Question titre="Main de départ" calme={!choosing} testid="main-de-depart" {...(pied ? { pied } : {})}>
      {/* Cartes à mettre au-dessous : la consigne est dans le cadre « Mulligan » posé par la main. */}
      {(!choosing || toBottom === 0) && (
        <p>
          {!choosing
            ? "Tu as gardé ta main. On attend les autres joueurs…"
            : `Garde ta main ou prends un mulligan${nextFree ? " (le premier est gratuit)" : ""}. Le tour 1 commence quand tout le monde a gardé.`}
        </p>
      )}
      <ul className="opening-hands-players">
        {view.turnOrder.map((id) => {
          const p = view.players[id]!;
          if (p.hasConceded) return null;
          const kept = p.handKept !== false;
          const cards = p.zones.hand.length - (p.mulliganBottom ?? 0);
          const status = kept
            ? `a gardé (${cards} ${cards > 1 ? "cartes" : "carte"})`
            : p.mulligans > 0
              ? `réfléchit (mulligan n°${p.mulligans})`
              : "réfléchit";
          return (
            <li key={id} className={kept ? "kept" : ""}>
              <span>
                {p.name}
                {id === view.turnOrder[0] ? " (commence)" : ""} : {status}
              </span>
              {isHost && !kept && id !== view.viewerId && (
                <button
                  className="link"
                  title="Garde sa main actuelle à sa place (cartes les plus chères au-dessous après un mulligan)"
                  onClick={() => {
                    if (confirm(`Faire garder sa main à ${p.name} ?`)) void act({ type: "forceKeep", playerId: id });
                  }}
                >
                  Forcer à garder
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </Question>
  );
}

export function Hand(props: { view: GameView }) {
  const { view } = props;
  const me = view.players[view.viewerId]!;
  const { targeting } = useUi();
  const drop = useDrop({ zone: "hand", playerId: view.viewerId }, view);
  // Après un mulligan : choisir les cartes à mettre au-dessous de la bibliothèque.
  // Au nettoyage : choisir les cartes à défausser pour revenir à 7 en main.
  const toBottom = me.mulliganBottom ?? 0;
  const toDiscard = toBottom > 0 ? 0 : (me.handSizeDiscards ?? 0);
  const toChoose = toBottom || toDiscard;
  const [chosen, setChosen] = useState<string[]>([]);
  useEffect(() => setChosen([]), [toBottom, toDiscard, me.mulligans, view.turn.number]);
  const toggle = (id: string) =>
    setChosen((list) =>
      list.includes(id) ? list.filter((x) => x !== id) : list.length < toChoose ? [...list, id] : list,
    );
  const cardsWord = toChoose > 1 ? `les ${toChoose} cartes` : "la carte";
  return (
    <div className={`hand ${drop.className}`} data-zone="hand" {...drop.handlers}>
      {toBottom > 0 ? (
        <Question
          titre="Mulligan"
          pied={{
            rang: RANG.main,
            ok: { label: "Garder cette main", detail: `${chosen.length} sur ${toBottom}`, disabled: chosen.length !== toBottom, onClick: () => void act({ type: "bottomMulligan", cardIds: chosen }) },
            ...(me.handKept === false ? { secondaire: { label: "Mulligan à nouveau", onClick: () => void act({ type: "mulligan" }) } } : {}),
          }}
        >
          <p>Clique dans ta main sur {cardsWord} à mettre au-dessous de ta bibliothèque.</p>
        </Question>
      ) : toDiscard > 0 ? (
        <Question
          titre="Trop de cartes en main"
          pied={{
            rang: RANG.main,
            ok: { label: "Défausser", detail: `${chosen.length} sur ${toDiscard}`, disabled: chosen.length !== toDiscard, onClick: () => void act({ type: "discardToHandSize", cardIds: chosen }) },
          }}
        >
          <p>Fin du tour : tu as plus de 7 cartes en main. Clique sur {cardsWord} à défausser.</p>
        </Question>
      ) : (
        <span className="zone-label">Main ({me.zones.hand.length})</span>
      )}
      {/* En éventail : les cartes se chevauchent selon leur nombre, l'écart à la carte du milieu (--d) les incline. */}
      <div className="hand-cards eventail" style={{ "--n": me.zones.hand.length } as React.CSSProperties}>
        {me.zones.hand.map((c, i) => (
          <div key={c.instanceId} className="hand-slot" style={{ "--d": i - (me.zones.hand.length - 1) / 2 } as React.CSSProperties}>
          <Card
            view={view}
            card={c}
            size="medium"
            draggable={toBottom === 0}
            onMenu={(e) => openCardMenu(e, view, c)}
            {...(toChoose > 0 && c.instanceId
              ? { selected: chosen.includes(c.instanceId), onSelect: () => toggle(c.instanceId!) }
              : targeting
                ? targetProps(view, targeting, c)
                : { onDoubleClick: (e: React.MouseEvent) => playCard(e, view, c) })}
          />
          </div>
        ))}
      </div>
      {view.ownHand && view.ownHand.length > 0 && (
        <div className="own-hand" title="Tu joues le tour d'un autre joueur : voici ta propre main (lecture seule).">
          <span className="zone-label">Ta main ({view.ownHand.length}), lecture seule</span>
          <div className="hand-cards">
            {view.ownHand.map((c, i) => (
              <Card key={c.instanceId ?? `own-${i}`} view={view} card={c} size="small" />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Taille du contenu d'un élément (sans le padding), suivie au redimensionnement. */
function useElementSize<T extends HTMLElement>(): [(el: T | null) => void, { width: number; height: number }] {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: T | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      setSize((s) => (s.width === Math.floor(width) && s.height === Math.floor(height) ? s : { width: Math.floor(width), height: Math.floor(height) }));
    });
    ro.observe(el);
    observer.current = ro;
  }, []);
  return [ref, size];
}

import { useAttendus } from "./attendus";
import { useCallback, useEffect, useRef, useState } from "react";
import { useStackTargets } from "../../components/StackTargets";
import { isArchenemy, playableIds, MANA_LABELS, MANA_TYPES, manaRestrictionLabel, TURN_TIMER_WARNING_SECONDS, playersChoosingOpeningHand, counterLabel, starEnemies, battlefieldCardWidth, type CardView, type GameView, type PlayerId, type VisibleCardView } from "@magic-trims/core";
import { Card } from "../../components/Card";
import { battlefieldRow, cardImage, cardName, manaSymbolUrl } from "../../cards";
import { libraryTopItems } from "../../menus";
import { session, useSession } from "../../session";
import { useSignaledBy } from "../../signals";
import { sleeveCss } from "../../sleeves";
import { ui, useUi } from "../../ui-store";
import { act, type ZoneTarget, sameSide, hasPriority, useDrop, tapOrProduce, targetProps, playCard, openCardMenu } from "./utils";
import { type CombatUi } from "./combat";
import { DungeonBadge } from "./choix-cartes";
import { largeurCartesAdversaire } from "./taille-cartes";
import { estCoequipier, numeroEquipe } from "./equipes";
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
}) {
  const { view, playerId } = props;
  const p = view.players[playerId]!;
  const isMe = playerId === view.viewerId;
  const sleeve = sleeveCss(p.sleeve);
  const battlefieldDrop = useDrop({ zone: "battlefield", playerId }, view);
  const commandDrop = useDrop({ zone: "command", playerId }, view);
  const graveDrop = useDrop({ zone: "graveyard", playerId }, view);
  const exileDrop = useDrop({ zone: "exile", playerId }, view);
  const libraryDrop = useDrop({ zone: "library", playerId }, view);
  // Carte du dessus connue (Bolas's Citadel, Realmwalker, Verge Rangers, Oracle of Mul Daya…) : le serveur ne l'envoie qu'aux joueurs qui peuvent la voir.
  const topCandidate = p.zones.library[0];
  const topKnown = topCandidate && !topCandidate.hidden ? topCandidate : null;
  const topImg = topKnown ? cardImage(view, topKnown, "small") : null;
  const active = sameSide(view, view.turn.activePlayerId, playerId);
  const priority = hasPriority(view, playerId);
  const attendu = useAttendus(view).includes(playerId);
  const eliminated = view.outcome.eliminated[playerId];
  // Cartes en main que le serveur nous montre : coéquipier du Géant à deux têtes, main révélée par un effet.
  const mainVisible = p.zones.hand.some((c) => !c.hidden);
  const size = props.compact ? "tiny" : "small";
  const { targeting, boardPick } = useUi();
  const stackTargets = useStackTargets();
  const signaledBy = useSignaledBy("player", playerId);
  // Le salon reste tenu à jour pendant la partie : c'est lui qui dit qui a perdu la connexion.
  const absent = useSession().lobby?.players.some((j) => j.id === playerId && !j.isBot && !j.connected) ?? false;
  const playerTarget = targeting?.specs[targeting.index]?.player && !p.hasConceded;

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

  // Taille des cartes : la plus grande qui laisse chaque rangée tenir sur une ligne (demande du user).
  const [battlefieldRef, battlefieldBox] = useElementSize<HTMLDivElement>();
  const rowCount = (groups: PermanentGroup[]) => {
    const shown = groups.flatMap((g) => (unfolded.has(g.key) ? g.cards : [g.cards[0]!]));
    return { count: shown.length, tapped: shown.filter((c) => c.tapped).length };
  };
  const [zoneW, zoneH, rangees] = [battlefieldBox.width - 2, battlefieldBox.height - 2, [creatureGroups, otherGroups, landGroups].map(rowCount)] as const;
  const cardWidth = props.compact ? largeurCartesAdversaire(zoneW, zoneH, rangees) : battlefieldCardWidth(zoneW, zoneH, rangees, { max: 160 });
  // Image en haute définition quand la carte est grande.
  const imageSize = cardWidth > 110 ? "medium" : size;

  const renderCard = (c: CardView) => (
    <Card
      key={c.instanceId ?? Math.random()}
      view={view}
      card={c}
      size={imageSize}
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
      className={`player-area ${props.compact ? "compact" : "mine"} ${active ? "active" : ""} ${eliminated ? "eliminated" : ""}`}
      style={sleeve ? ({ "--sleeve": sleeve } as React.CSSProperties) : undefined}
    >
      <header
        className={`player-header ${stackTargets.players.has(playerId) ? "stack-targeted" : ""} ${signaledBy.length > 0 ? "signaled" : ""}`}
        data-player-id={playerId}
        data-signale={signaledBy.length > 0 ? signaledBy.join(", ") : undefined}
        onMouseDown={(e) => {
          // Clic molette sur l'en-tête : montre ce joueur aux autres.
          if (e.button !== 1) return;
          e.preventDefault();
          session.signal({ kind: "player", id: playerId });
        }}
      >
        <strong className="player-name">{p.name}</strong>
        {playerTarget && (
          <button className="primary small" onClick={() => ui.pickTarget({ kind: "player", id: playerId })}>
            Cibler
          </button>
        )}
        {priority && <span className="badge badge-priority">priorité</span>}
        {attendu && !priority && !absent && (
          <span className="badge badge-priority" title="La table attend une décision de ce joueur." data-testid="joueur-attendu">
            attendu
          </span>
        )}
        {view.turnControl?.controlledId === playerId && (
          <span className="badge badge-warn" title="Un effet comme Mindslaver : le contrôleur prend toutes les décisions de ce joueur pendant ce tour, avec ses cartes et ses ressources.">
            tour contrôlé par {view.players[view.turnControl.controllerId]?.name ?? "un joueur"}
          </span>
        )}
        <PlayerTags view={view} playerId={playerId} />
        {eliminated && <span className="badge badge-warn">éliminé ({eliminated})</span>}
        {absent && !eliminated && !view.outcome.winners && (
          <span className="badge badge-warn" title="Ce joueur a perdu la connexion : la partie l'attend." data-testid="joueur-deconnecte">
            déconnecté
          </span>
        )}
        {view.monarch === playerId && (
          <span className="badge badge-ok" title="Monarque : pioche une carte au début de son étape de fin.">
            ♛ monarque
          </span>
        )}
        {view.initiative === playerId && (
          <span className="badge badge-ok" title="Initiative : s'aventure dans Undercity au début de son entretien ; un joueur dont les créatures le blessent au combat la prend.">
            initiative
          </span>
        )}
        {(p.dungeon || p.completedDungeons?.length) && <DungeonBadge player={p} />}
        {p.ring && (
          <span
            className="badge badge-ok"
            title={`L'Anneau l'a tenté ${p.ring.tempted} fois (niveau ${Math.min(4, p.ring.tempted)})${(() => {
              const bearer = p.zones.battlefield.find((c) => c.instanceId === p.ring!.bearer);
              return bearer ? ` ; porteur : ${cardName(view, bearer)}` : "";
            })()}`}
          >
            💍 Anneau {Math.min(4, p.ring.tempted)}
          </span>
        )}
        {p.speed !== undefined && (
          <span className={`badge${p.speed >= 4 ? " badge-ok" : ""}`} title="Vitesse : augmente de 1 une fois par tour quand un adversaire perd des points de vie pendant son tour (au plus 4, vitesse maximale).">
            vitesse {p.speed}{p.speed >= 4 ? " (max)" : ""}
          </span>
        )}
        {p.untilNextTurn?.protection && (
          <span className="badge badge-ok" title="Jusqu'à son prochain tour : ni ciblé, ni blessé">
            protection contre tout
          </span>
        )}
        {p.untilNextTurn?.lifeCantChange && (
          <span className="badge badge-ok" title="Jusqu'à son prochain tour, ses points de vie ne peuvent pas changer">
            PV figés
          </span>
        )}
        <Stepper
          label="PV"
          value={p.life}
          className="life"
                  />
        <Stepper
          label="Poison"
          value={p.poison}
                  />
        {!isMe && mainVisible && (
          <button
            className="hand-count"
            title={`Voir la main de ${p.name} (${p.zones.hand.length} carte(s))`}
            data-testid="voir-main"
            onClick={() => props.onOpenZone({ zone: "hand", playerId })}
          >
            <span className="hand-count-icon" aria-hidden="true" />
            {p.zones.hand.length}
            <small>voir la main</small>
          </button>
        )}
        {!isMe && !mainVisible && (
          <span className="hand-count" title={`${p.zones.hand.length} carte(s) en main`}>
            <span className="hand-count-icon" aria-hidden="true" />
            {p.zones.hand.length}
            <small>en main</small>
          </span>
        )}
        <ManaPoolView view={view} playerId={playerId} />
        {Object.entries(p.counters).map(([kind, n]) => (
          <Stepper
            key={kind}
            label={counterLabel(kind)}
            value={n}
          />
        ))}
        {p.assistOffer && p.assistOffer.turn === view.turn.number && (
          <span className="badge badge-ok" title="Aide (assist) : cet autre joueur paiera une part du coût générique de son prochain sort avec l'aide.">
            aide de {view.players[p.assistOffer.from]?.name} : {"{"}{p.assistOffer.amount}{"}"}
          </span>
        )}
        {!isMe && !view.spectator && !view.outcome.winners && (
          <button
            className="link small"
            title="Aide (assist) : proposer de payer une part du coût générique de son prochain sort avec l'aide, depuis ta réserve de mana."
            onClick={async () => {
              const value = await ui.ask(`Aider ${p.name} : combien de mana générique payer au plus (0 pour retirer) ?`, "2", "number");
              if (value !== null) void act({ type: "offerAssist", playerId, amount: Math.max(0, Math.floor(Number(value) || 0)) });
            }}
          >
            aider
          </button>
        )}
      </header>

      <CommanderDamage view={view} playerId={playerId} />

      <div className="player-body">
        {/* 2 colonnes au format carte (demande du user) : Bibliothèque, Cimetière, Exil empilés à gauche, Commandement à droite, le tout centré verticalement. */}
        <div className="side-zones" style={{ "--rows": p.zones.phasedOut?.length > 0 ? 4 : 3 } as React.CSSProperties}>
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
            {p.zones.command.length === 0 && <div className="pile-empty" />}
            {p.zones.command.map((c) => (
              <div key={c.instanceId} className="command-card">
                {renderCard(c)}
                {!c.hidden && (c as VisibleCardView).isCommander && (
                  <span className="tax">taxe {2 * (p.commanderCasts[c.instanceId!] ?? 0)}</span>
                )}
                {!c.hidden && /\bScheme\b/.test(view.cardData[(c as VisibleCardView).cardId]?.typeLine ?? "") && (
                  <span className="tax" data-testid="machination-en-cours" title="Machination en marche (zone de commandement, règle 904.8)">
                    {/\bOngoing\b/.test(view.cardData[(c as VisibleCardView).cardId]?.typeLine ?? "") ? "machination permanente" : "machination en cours"}
                  </span>
                )}
              </div>
            ))}
            {p.zones.command.length === 0 && <span className="pile-label">Commandement</span>}
            {(p.zones.schemes?.length ?? 0) > 0 && (
              <span className="pile-label" data-testid="pioche-machinations" title="Pioche de machinations : la première est mise en marche au début de la première phase principale de son propriétaire (904.9)">
                Machinations {p.zones.schemes.length}
              </span>
            )}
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

        <div
          ref={battlefieldRef}
          className={`battlefield ${battlefieldDrop.className}`}
          style={{ "--bf-card-w": `${cardWidth}px` } as React.CSSProperties}
          {...battlefieldDrop.handlers}
        >
          {creatures.length > 0 && (
            <div className="battlefield-row creatures" title="Créatures">
              {creatureGroups.map(renderGroup)}
            </div>
          )}
          {others.length > 0 && (
            <div className="battlefield-row others" title="Artefacts, enchantements, planeswalkers…">
              {otherGroups.map(renderGroup)}
            </div>
          )}
          {lands.length > 0 && (
            <div className="battlefield-row lands" title="Terrains">
              {landGroups.map(renderGroup)}
            </div>
          )}
          {battlefield.length === 0 && <span className="zone-label">Champ de bataille</span>}
        </div>
      </div>
    </section>
  );
}

function PlayerTags(props: { view: GameView; playerId: PlayerId }) {
  const { view, playerId } = props;
  const salon = useSession().lobby;
  const tags: string[] = [];
  if (view.settings.mode !== "supervillainRumble" && isArchenemy(view, playerId)) tags.push("archenemy");
  const mode = view.settings.mode;
  if (mode === "teams" || mode === "twoHeadedGiant" || mode === "archenemy") {
    if (mode !== "archenemy") tags.push(`équipe ${numeroEquipe(view, playerId, salon)}`);
    if (estCoequipier(view, playerId)) tags.push("coéquipier");
  }
  if (mode === "star" && playerId === view.viewerId) {
    tags.push(
      `ennemis : ${starEnemies(view as never, playerId)
        .map((id) => view.players[id]!.name)
        .join(", ")}`,
    );
  }
  return (
    <>
      {tags.map((t) => (
        <span key={t} className="badge">
          {t}
        </span>
      ))}
    </>
  );
}

/**
 * Réserve de mana. La sienne : clic pour ajouter, clic droit pour dépenser.
 * Celle des autres : seulement le mana présent.
 */
function ManaPoolView(props: { view: GameView; playerId: PlayerId }) {
  const { view, playerId } = props;
  const pool = view.players[playerId]!.manaPool;
  if (!pool) return null;
  const reserved = view.players[playerId]!.restrictedMana ?? [];
  const isMe = playerId === view.viewerId;
  const shown = MANA_TYPES.filter((m) => isMe || pool[m] > 0);
  if (shown.length === 0) return null;
  return (
    <span className="mana-pool" title="Réserve de mana">
      {shown.map((m) => (
        <span
          key={m}
          className={`mana ${pool[m] > 0 ? "has" : ""}`}
          aria-label={`Mana ${MANA_LABELS[m]} : ${pool[m]}`}
        >
          <img src={manaSymbolUrl(m)} alt={m} />
          {pool[m] > 0 && <span className="mana-count">{pool[m]}</span>}
        </span>
      ))}
      {isMe && view.players[playerId]!.lifeForMana === view.turn.number && (
        // Channel : payer 1 PV pour ajouter {C}, à tout moment où une capacité de mana peut être activée (jusqu'à la fin du tour).
        <button className="mana-life" data-testid="payer-pv-mana" title="Payer 1 point de vie pour ajouter {C} (jusqu'à la fin du tour)" onClick={() => void act({ type: "payLifeForMana" })}>
          1 PV → <img src={manaSymbolUrl("C")} alt="C" />
        </button>
      )}
      {reserved.length > 0 && (
        <span className="mana-reserved" title="Mana réservé à certains sorts">
          {reserved.map((r) => `{${r.mana}}`).join("")} ({[...new Set(reserved.map((r) => manaRestrictionLabel(r)))].join(", ")})
        </span>
      )}
    </span>
  );
}

function Stepper(props: { label: string; value: number; onChange?: (delta: number) => void; className?: string }) {
  const { onChange } = props;
  // Sans `onChange` (jeu manuel désactivé) : simple affichage de la valeur.
  if (!onChange) {
    return (
      <span className={`stepper ${props.className ?? ""}`}>
        <span className="stepper-value">
          {props.value}
          <small>{props.label}</small>
        </span>
      </span>
    );
  }
  return (
    <span className={`stepper ${props.className ?? ""}`} title="Maj+clic : ±5">
      <button onClick={(e) => onChange(e.shiftKey ? -5 : -1)} aria-label={`${props.label} moins`}>
        −
      </button>
      <span className="stepper-value">
        {props.value}
        <small>{props.label}</small>
      </span>
      <button onClick={(e) => onChange(e.shiftKey ? 5 : 1)} aria-label={`${props.label} plus`}>
        +
      </button>
    </span>
  );
}

/** Blessures reçues de chaque commandant adverse : comptées par le moteur, jamais modifiables à la main. */
function CommanderDamage(props: { view: GameView; playerId: PlayerId }) {
  const { view, playerId } = props;
  const p = view.players[playerId]!;
  const commanders: VisibleCardView[] = [];
  for (const other of Object.values(view.players)) {
    if (other.id === playerId) continue;
    if (view.settings.sharedTeamLife && view.teams.some((t) => t.includes(other.id) && t.includes(playerId))) continue;
    for (const cards of Object.values(other.zones)) {
      for (const c of cards) if (!c.hidden && c.isCommander) commanders.push(c);
    }
  }
  if (commanders.length === 0) return null;
  return (
    <div className="commander-damage">
      {commanders.map((c) => {
        const dmg = p.commanderDamage[c.instanceId] ?? 0;
        const name = cardName(view, c).split(",")[0];
        // Deux adversaires jouent le même commandant : le nom du joueur les distingue.
        const joueur = view.players[c.ownerId]?.name ?? "?";
        const homonyme = commanders.some((autre) => autre !== c && cardName(view, autre) === cardName(view, c));
        return (
          <span
            key={c.instanceId}
            className={`cmd-chip ${dmg >= view.settings.commanderDamageLimit ? "lethal" : ""}`}
            title={`Blessures de combat reçues de ${cardName(view, c)} (${joueur}) : ${dmg} sur ${view.settings.commanderDamageLimit}`}
            data-testid="blessures-commandant"
          >
            <span className="cmd-chip-nom">{name}</span> {homonyme && <span>({joueur})</span>} <span>{dmg}</span>
          </span>
        );
      })}
    </div>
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
  return (
    <div className="opening-hands" role="status">
      <div className="opening-hands-head">
        <strong>Main de départ</strong>
        {choosing ? (
          toBottom > 0 ? (
            <span>Choisis dans ta main les cartes à mettre au-dessous de ta bibliothèque.</span>
          ) : (
            <>
              <span>
                Garde ta main ou prends un mulligan{nextFree ? " (le premier est gratuit)" : ""}. Le tour 1 commence quand
                tout le monde a gardé.
              </span>
              <button className="primary" data-raccourci="oui" onClick={() => void act({ type: "keepHand" })}>
                Garder ({handSize} {handSize > 1 ? "cartes" : "carte"})
              </button>
              <button data-raccourci="non" onClick={() => void act({ type: "mulligan" })}>Mulligan</button>
            </>
          )
        ) : (
          <span>Tu as gardé ta main. On attend les autres joueurs…</span>
        )}
      </div>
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
    </div>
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
        <div className="mulligan-bar">
          <span>
            Mulligan : clique sur {cardsWord} à mettre au-dessous de ta bibliothèque ({chosen.length}/{toBottom}).
          </span>
          <button
            className="primary"
            disabled={chosen.length !== toBottom} data-raccourci="ok"
            onClick={() => void act({ type: "bottomMulligan", cardIds: chosen })}
          >
            Garder cette main
          </button>
          {me.handKept === false && <button onClick={() => void act({ type: "mulligan" })}>Mulligan à nouveau</button>}
        </div>
      ) : toDiscard > 0 ? (
        <div className="mulligan-bar">
          <span>
            Fin du tour : tu as plus de 7 cartes en main. Clique sur {cardsWord} à défausser ({chosen.length}/
            {toDiscard}).
          </span>
          <button
            className="primary"
            disabled={chosen.length !== toDiscard} data-raccourci="ok"
            onClick={() => void act({ type: "discardToHandSize", cardIds: chosen })}
          >
            Défausser
          </button>
        </div>
      ) : (
        <span className="zone-label">Main ({me.zones.hand.length})</span>
      )}
      <div className="hand-cards">
        {me.zones.hand.map((c) => (
          <Card
            key={c.instanceId}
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

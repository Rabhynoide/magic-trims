import { useEffect, useRef, useState } from "react";
import { StackTargetsProvider, useStackTargets } from "../components/StackTargets";
import {
  GAME_MODES,
  MANA_LABELS,
  MANA_TYPES,
  RESPONSE_STEPS,
  STEP_LABELS,
  dungeonRooms,
  tableEventFromLog,
  type TableEvent,
  abilitiesOf,
  mayExert,
  hasEnlist,
  isLegalTarget,
  modesMax,
  parseSpellEffects,
  stackAbilityEffects,
  stackTrigger,
  expandTargetSpecs,
  exilePermissionHolds,
  flattenModes,
  creatureStats,
  hasKeyword,
  stateFromView,
  permanentLabel,
  manaRestrictionLabel,
  permanentMatches,
  priorityStopsOf,
  TURN_TIMER_WARNING_SECONDS,
  playersChoosingOpeningHand,
  spellMatches,
  type TargetSpec,
  TURN_PHASES,
  CREATURE_TYPES,
  counterLabel,
  PLAYER_COUNTER_KINDS,
  starEnemies,
  turnDriverId,
  type CardData,
  type CardView,
  type GameAction,
  type GameView,
  type PlayerId,
  type PlayerView,
  type VisibleCardView,
  type Zone,
} from "@magic-trims/core";
import { Card, DRAG_TYPE } from "../components/Card";
import { Chat } from "../components/Chat";
import { Modal } from "../components/Modal";
import { ManaText } from "../components/ManaText";
import { Overlays } from "../components/Overlays";
import { battlefieldRow, cardData, cardImage, cardManaOptions, cardName, cardText, manaSymbolUrl, translateOracleLine, abilityText, abilitySourceName, localizeLogMessage } from "../cards";
import { CardLanguageSelect } from "../components/CardLanguage";
import { SoundSettings } from "../components/SoundSettings";
import { storage } from "../storage";
import { prioritySound } from "../sound";
import { CardZoom } from "../components/CardZoom";
import { cardMenu, libraryTopItems, manaItems, playItems, targetSlots } from "../menus";
import { session, useSession } from "../session";
import { ui, useUi, type Targeting } from "../ui-store";

const act = session.act.bind(session);

type ZoneTarget = { zone: Zone; playerId: PlayerId };

/** Joueurs adverses encore en lice, dans l'ordre du tour. */
function opponents(view: GameView): PlayerId[] {
  return view.turnOrder.filter(
    (id) => !sameSide(view, view.turn.activePlayerId, id) && !view.outcome.eliminated[id] && !view.players[id]!.hasConceded,
  );
}

/** Planeswalkers et batailles que le joueur actif peut attaquer (cibles `perm:<id>` du panneau d'attaque). */
function attackableCards(view: GameView): { key: string; defender: PlayerId; permanent: string; name: string }[] {
  const foes = new Set(opponents(view));
  const found: { key: string; defender: PlayerId; permanent: string; name: string }[] = [];
  for (const pid of view.turnOrder) {
    for (const card of view.players[pid]!.zones.battlefield) {
      if (card.hidden || !card.instanceId || card.faceDown) continue;
      const data = view.cardData[card.cardId];
      const type = data?.faces?.[card.faceIndex]?.typeLine ?? data?.typeLine ?? "";
      const defender = /\bBattle\b/.test(type) ? card.protectorId : /\bPlaneswalker\b/.test(type) ? card.controllerId : undefined;
      if (!defender || !foes.has(defender)) continue;
      found.push({ key: `perm:${card.instanceId}`, defender, permanent: card.instanceId, name: cardName(view, card) });
    }
  }
  return found;
}

/** Joueurs attaqués (ou leurs coéquipiers en tours partagés) qui doivent encore déclarer leurs bloqueurs. */
function pendingBlockers(view: GameView): PlayerId[] {
  const combat = view.combat;
  if (!combat || view.turn.step !== "declareBlockers") return [];
  const side = (id: PlayerId) => (view.settings.sharedTurns ? (view.teams.find((t) => t.includes(id)) ?? [id]) : [id]);
  const attacked = new Set(Object.values(combat.attackers).flatMap(side));
  return [...attacked].filter((id) => !combat.blocksDeclared.includes(id) && !view.players[id]!.hasConceded);
}

interface CombatUi {
  mode: "attack" | "block" | null;
  target: string | null;
  setTarget: (key: string) => void;
  attackPlan: Record<string, string>;
  blockPlan: Record<string, string>;
  blocker: string | null;
  clear: () => void;
  unblock: (blockerId: string) => void;
  /** Props à ajouter à une carte du champ de bataille : étiquette de combat et sélection. */
  cardProps: (card: CardView) => Partial<Parameters<typeof Card>[0]>;
}

/** Préparation des attaques et des blocages avant de les déclarer. */
function useCombatUi(view: GameView, isActive: boolean): CombatUi {
  const me = view.viewerId;
  const combat = view.combat;
  const mode: CombatUi["mode"] =
    combat && view.turn.step === "declareAttackers" && !combat.attackersDeclared && isActive
      ? "attack"
      : pendingBlockers(view).includes(me)
        ? "block"
        : null;
  const [target, setTarget] = useState<string | null>(null);
  const [attackPlan, setAttackPlan] = useState<Record<string, string>>({});
  const [blockPlan, setBlockPlan] = useState<Record<string, string>>({});
  const [blocker, setBlocker] = useState<string | null>(null);
  const clear = () => {
    setAttackPlan({});
    setBlockPlan({});
    setBlocker(null);
  };
  useEffect(clear, [view.turn.number, view.turn.step]);
  const foes = opponents(view);
  const walkers = mode === "attack" ? attackableCards(view) : [];
  const currentTarget = target && (foes.includes(target) || walkers.some((w) => w.key === target)) ? target : (foes[0] ?? null);
  const planLabel = (key: string) => (key.startsWith("perm:") ? name(key.slice(5)) : view.players[key]!.name);
  const name = (id: string) => {
    const card = findCard(view, id);
    return card ? cardName(view, card) : "?";
  };

  const cardProps = (card: CardView): Partial<Parameters<typeof Card>[0]> => {
    const id = card.instanceId;
    if (!id || card.zone !== "battlefield") return {};
    const props: Partial<Parameters<typeof Card>[0]> = {};
    // Étiquettes : ce qui est déclaré, sinon ce qui est prévu.
    if (combat?.attackers[id]) {
      const permanent = combat.attackTargets?.[id];
      props.combat = { kind: "attacking", label: `attaque ${permanent ? name(permanent) : view.players[combat.attackers[id]]!.name}` };
    }
    else if (combat?.blockers[id]) props.combat = { kind: "blocking", label: `bloque ${name(combat.blockers[id])}` };
    else if (attackPlan[id]) props.combat = { kind: "attacking", label: `→ ${planLabel(attackPlan[id]!)}` };
    else if (blockPlan[id]) props.combat = { kind: "blocking", label: `bloquera ${name(blockPlan[id])}` };

    const mine = card.controllerId === me || (mode === "attack" && sameSide(view, card.controllerId, me));
    // Le moteur dit quelles créatures peuvent attaquer (mal d'invocation, défenseur, effets) : les autres ne sont pas sélectionnables.
    if (mode === "attack" && mine && !card.tapped && !card.hidden && card.canAttack === false) {
      props.onSelect = () =>
        session.toast(
          card.summoningSick ? `${cardName(view, card)} vient d'arriver : mal d'invocation, elle ne peut pas attaquer ce tour.` : `${cardName(view, card)} ne peut pas attaquer.`,
          "info",
        );
    } else if (mode === "attack" && mine && !card.tapped) {
      props.selected = Boolean(attackPlan[id]);
      props.onSelect = () =>
        setAttackPlan((plan) => {
          const next = { ...plan };
          // Un clic sur une créature déjà prévue contre la cible courante l'annule ;
          // sinon elle part (ou repart) vers la cible courante.
          if (next[id] && next[id] === currentTarget) delete next[id];
          else if (currentTarget) next[id] = currentTarget;
          else delete next[id];
          return next;
        });
    }
    if (mode === "block") {
      if (card.controllerId === me && !card.tapped) {
        props.selected = blocker === id;
        props.onSelect = () => {
          if (blockPlan[id]) {
            setBlockPlan((plan) => {
              const next = { ...plan };
              delete next[id];
              return next;
            });
          } else setBlocker((b) => (b === id ? null : id));
        };
      } else if (combat?.attackers[id] && sameSide(view, combat.attackers[id], me)) {
        // Seuls les attaquants qui visent mon camp peuvent être bloqués par moi.
        props.onSelect = () => {
          if (!blocker) return session.toast("Choisis d'abord une de tes créatures, puis l'attaquant à bloquer.", "info");
          setBlockPlan((plan) => ({ ...plan, [blocker]: id }));
          setBlocker(null);
        };
      }
    }
    return props;
  };

  return {
    mode,
    target: currentTarget,
    setTarget,
    attackPlan,
    blockPlan,
    blocker,
    clear,
    unblock: (blockerId) =>
      setBlockPlan((plan) => {
        const next = { ...plan };
        delete next[blockerId];
        return next;
      }),
    cardProps,
  };
}

function CombatPanel(props: { view: GameView; isActive: boolean; combat: CombatUi }) {
  const { view, combat: ui } = props;
  const combat = view.combat;
  // Épuiser (701.43) : les attaquants prévus que le joueur choisit d'épuiser (« You may exert this creature as it attacks »).
  const [exerted, setExerted] = useState<Record<string, boolean>>({});
  // Enrôlement (702.154) : pour un attaquant avec « Enlist », la créature dégagée qui n'attaque pas à engager.
  const [enlisted, setEnlisted] = useState<Record<string, string>>({});
  const name = (id: string) => {
    const card = findCard(view, id);
    return card ? cardName(view, card) : "?";
  };
  if (ui.mode === "attack") {
    const planned = Object.entries(ui.attackPlan);
    return (
      <div className="combat-panel">
        <span className="combat-title">Attaque</span>
        <span className="attack-targets" role="radiogroup" aria-label="Cible de l'attaque">
          {opponents(view).map((id) => {
            const count = planned.filter(([, d]) => d === id).length;
            return (
              <button
                key={id}
                role="radio"
                aria-checked={ui.target === id}
                className={`attack-target${ui.target === id ? " active" : ""}`}
                onClick={() => ui.setTarget(id)}
              >
                {view.players[id]!.name}
                {count > 0 && <span className="attack-target-count">{count}</span>}
              </button>
            );
          })}
          {attackableCards(view).map((w) => {
            const count = planned.filter(([, d]) => d === w.key).length;
            return (
              <button
                key={w.key}
                role="radio"
                aria-checked={ui.target === w.key}
                className={`attack-target${ui.target === w.key ? " active" : ""}`}
                title={`Attaquer ${w.name} (${view.players[w.defender]!.name})`}
                onClick={() => ui.setTarget(w.key)}
              >
                {w.name}
                {count > 0 && <span className="attack-target-count">{count}</span>}
              </button>
            );
          })}
        </span>
        <span className="hint">
          {opponents(view).length > 1 || attackableCards(view).length > 0
            ? `Clique sur tes créatures pour qu'elles attaquent ${ui.target ? (ui.target.startsWith("perm:") ? attackableCards(view).find((w) => w.key === ui.target)?.name : view.players[ui.target]!.name) : "la cible choisie"}. Change de cible (joueur, planeswalker, bataille) pour envoyer les suivantes ailleurs.`
            : "Clique sur tes créatures pour les faire attaquer."}
        </span>
        {planned
          .filter(([cardId]) => {
            const card = findCard(view, cardId);
            return !!card && !card.hidden && !card.faceDown && mayExert(view.cardData[card.cardId], card.faceIndex);
          })
          .map(([cardId]) => (
            <label key={`exert-${cardId}`} className="attack-exert">
              <input type="checkbox" checked={!!exerted[cardId]} onChange={(e) => setExerted((x) => ({ ...x, [cardId]: e.target.checked }))} />
              Épuiser {name(cardId)}
            </label>
          ))}
        {planned
          .filter(([cardId]) => {
            const card = findCard(view, cardId);
            return !!card && !card.hidden && !card.faceDown && hasEnlist(view.cardData[card.cardId], card.faceIndex);
          })
          .map(([cardId]) => {
            const candidates = view.players[view.viewerId]!.zones.battlefield.filter((c): c is VisibleCardView => {
              if (c.hidden || c.faceDown || c.tapped || c.instanceId === cardId || planned.some(([p]) => p === c.instanceId)) return false;
              const d = view.cardData[c.cardId];
              return /\bCreature\b/.test(d?.faces?.[c.faceIndex]?.typeLine ?? d?.typeLine ?? "");
            });
            return (
              <label key={`enlist-${cardId}`} className="attack-exert">
                Enrôler pour {name(cardId)} :{" "}
                <select value={enlisted[cardId] ?? ""} onChange={(e) => setEnlisted((x) => ({ ...x, [cardId]: e.target.value }))}>
                  <option value="">personne</option>
                  {candidates.map((c) => (
                    <option key={c.instanceId} value={c.instanceId}>
                      {cardName(view, c)}
                    </option>
                  ))}
                </select>
              </label>
            );
          })}
        <button
          className="primary"
          disabled={planned.length === 0}
          onClick={() =>
            void act({
              type: "declareAttackers",
              attackers: planned.map(([cardId, key]) => {
                const exert = { ...(exerted[cardId] ? { exert: true } : {}), ...(enlisted[cardId] && planned.every(([p]) => p !== enlisted[cardId]) ? { enlist: enlisted[cardId] } : {}) };
                if (!key.startsWith("perm:")) return { cardId, defender: key, ...exert };
                const w = attackableCards(view).find((x) => x.key === key)!;
                return { cardId, defender: w.defender, permanent: w.permanent, ...exert };
              }),
            })
          }
        >
          Attaquer ({planned.length})
        </button>
        <button onClick={() => void act({ type: "declareAttackers", attackers: [] })}>Pas d'attaque</button>
      </div>
    );
  }
  if (ui.mode === "block") {
    const planned = Object.entries(ui.blockPlan);
    return (
      <div className="combat-panel">
        <span className="combat-title">Blocage</span>
        <span className="hint">
          {ui.blocker
            ? `Clique sur l'attaquant que ${name(ui.blocker)} doit bloquer.`
            : "Clique sur une de tes créatures, puis sur l'attaquant à bloquer."}
        </span>
        <span className="assignments">
          {planned.map(([b, a]) => (
            <span key={b} className="assignment">
              {name(b)} bloque {name(a)}{" "}
              <button className="link small" onClick={() => ui.unblock(b)} aria-label="Retirer">
                ×
              </button>
            </span>
          ))}
        </span>
        <button
          className="primary"
          disabled={planned.length === 0}
          onClick={() =>
            void act({ type: "declareBlockers", blocks: planned.map(([cardId, attackerId]) => ({ cardId, attackerId })) })
          }
        >
          Bloquer ({planned.length})
        </button>
        <button onClick={() => void act({ type: "declareBlockers", blocks: [] })}>Pas de blocage</button>
      </div>
    );
  }
  const waiting = pendingBlockers(view);
  if (combat && waiting.length > 0) {
    return (
      <div className="combat-panel">
        <span className="combat-title">Combat</span>
        <span className="hint">En attente des bloqueurs de {waiting.map((id) => view.players[id]!.name).join(", ")}.</span>
      </div>
    );
  }
  return null;
}

/**
 * Répartition des blessures d'un attaquant bloqué par plusieurs créatures (ou piétinant), règle 510.1c :
 * à l'étape des blessures, le moteur propose une répartition, son contrôleur la modifie puis la valide.
 */
function DamageSplitPanel(props: { view: GameView }) {
  const { view } = props;
  const split = view.combat?.damageSplit;
  const pending = view.combat?.damagePending ?? [];
  const mine = split && view.turn.step === "combatDamage" && sameSide(view, view.turn.activePlayerId, view.viewerId)
    ? pending.filter((id) => split[id]).map((id) => [id, split[id]!] as const)
    : [];
  const [edits, setEdits] = useState<Record<string, { blockers: Record<string, number>; defender: number }>>({});
  const key = JSON.stringify(split ?? {});
  useEffect(() => setEdits({}), [key]);
  if (mine.length === 0) return null;
  const name = (id: string) => {
    const card = findCard(view, id);
    return card ? cardName(view, card) : "?";
  };
  return (
    <div className="combat-panel damage-split">
      <span className="combat-title">Répartition des blessures</span>
      {mine.map(([attackerId, proposed]) => {
        const cur = edits[attackerId] ?? proposed;
        const total = Object.values(cur.blockers).reduce((a, b) => a + b, 0) + cur.defender;
        const attackerCard = findCard(view, attackerId) as VisibleCardView | undefined;
        const trample = cur.defender > 0 || Boolean(attackerCard && view.cardData[attackerCard.cardId]?.keywords.includes("Trample"));
        const set = (next: { blockers: Record<string, number>; defender: number }) => setEdits((e) => ({ ...e, [attackerId]: next }));
        return (
          <span key={attackerId} className="assignment">
            {name(attackerId)} :{" "}
            {Object.entries(cur.blockers).map(([b, n]) => (
              <label key={b}>
                {name(b)}{" "}
                <input type="number" min={0} value={n} style={{ width: 48 }} onChange={(e) => set({ ...cur, blockers: { ...cur.blockers, [b]: Math.max(0, Math.floor(Number(e.target.value) || 0)) } })} />{" "}
              </label>
            ))}
            {trample && (
              <label>
                cible attaquée{" "}
                <input type="number" min={0} value={cur.defender} style={{ width: 48 }} onChange={(e) => set({ ...cur, defender: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />{" "}
              </label>
            )}
            <button onClick={() => void act({ type: "assignCombatDamage", attackerId, blockers: cur.blockers, defender: cur.defender })}>Valider ({total})</button>
          </span>
        );
      })}
    </div>
  );
}

/** Même joueur, ou coéquipiers qui jouent ensemble (tours partagés). */
function sameSide(view: GameView, a: PlayerId, b: PlayerId): boolean {
  return a === b || (view.settings.sharedTurns && view.teams.some((t) => t.includes(a) && t.includes(b)));
}

/** Le joueur (ou son équipe) a la priorité. */
function hasPriority(view: GameView, playerId: PlayerId): boolean {
  return view.priority !== null && sameSide(view, view.priority.playerId, playerId);
}

/** Rend une zone capable de recevoir une carte glissée. */
function useDrop(target: ZoneTarget, view: GameView) {
  const [over, setOver] = useState(false);
  return {
    className: over ? "drop-over" : "",
    handlers: {
      onDragOver: (e: React.DragEvent) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: React.DragEvent) => {
        setOver(false);
        const cardId = e.dataTransfer.getData(DRAG_TYPE);
        if (!cardId) return;
        e.preventDefault();
        const card = findCard(view, cardId);
        if (!card) return;
        const sameZone =
          card.zone === target.zone && (target.zone !== "battlefield" || card.controllerId === target.playerId);
        if (sameZone) return;
        if (view.settings.autoOnly) {
          // Seul jouer une carte (main, commandement) reste possible : glisser ailleurs est un déplacement manuel.
          const dropOnPlay = target.zone === "stack" || (target.zone === "battlefield" && target.playerId === view.viewerId);
          if ((card.zone === "hand" || card.zone === "command") && card.ownerId === view.viewerId && dropOnPlay) return playCard(e, view, card);
          return;
        }
        if (target.zone === "battlefield" && card.zone === "battlefield") {
          void act({ type: "changeControl", cardId, controllerId: target.playerId });
          return;
        }
        // Avec les règles : glisser une carte de sa main sur son champ de bataille ou la pile, c'est la jouer.
        const playing =
          view.settings.enforceRules !== false &&
          (card.zone === "hand" || card.zone === "command") &&
          card.ownerId === view.viewerId &&
          (target.zone === "stack" || (target.zone === "battlefield" && target.playerId === view.viewerId));
        if (playing) return playCard(e, view, card);
        void act({
          type: "moveCard",
          cardId,
          to: target.zone,
          ...(target.zone === "battlefield" ? { controllerId: target.playerId } : {}),
        });
      },
    },
  };
}

function findCard(view: GameView, id: string): CardView | undefined {
  for (const p of Object.values(view.players)) {
    for (const cards of Object.values(p.zones)) {
      const found = cards.find((c) => c.instanceId === id);
      if (found) return found;
    }
  }
  return [...view.stack, ...view.plane].find((c) => c.instanceId === id);
}

/**
 * Double-clic sur un permanent : s'il produit du mana et qu'il est dégagé, on
 * l'engage pour son mana (avec un menu s'il y a un choix) ; sinon on
 * l'engage ou le dégage simplement.
 */
function tapOrProduce(e: React.MouseEvent, view: GameView, card: CardView) {
  const id = card.instanceId!;
  if (card.zone === "command") return playCard(e, view, card);
  const options = card.tapped || card.controllerId !== view.viewerId ? [] : cardManaOptions(view, card);
  if (options.length === 1) return void act({ type: "tapForMana", cardId: id });
  if (options.length > 1) return ui.openMenu(e.clientX, e.clientY, manaItems(view, card));
  if (view.settings.autoOnly) return;
  void act({ type: "setTapped", cardIds: [id], tapped: !card.tapped });
}

/** Double-clic dans la main (ou sur son commandant) : jouer le terrain ou lancer le sort. */
/** La carte peut-elle être choisie comme cible ? (le moteur revérifie au lancement) */
function canTargetCard(view: GameView, spec: TargetSpec, card: CardView, sourceId: string): boolean {
  const id = card.instanceId;
  if (!id || id === sourceId) return false;
  const data = card.hidden ? undefined : cardData(view, card);
  const typeLine =
    card.hidden || card.faceDown ? "Creature" : ((card as VisibleCardView).layered?.typeLine ?? data?.faces?.[(card as VisibleCardView).faceIndex]?.typeLine ?? data?.typeLine ?? "");
  if (card.zone === "battlefield") {
    if (!spec.permanent) return false;
    const g = stateFromView(view);
    const instance = g.cards[id];
    const has = (k: "Shroud" | "Hexproof") => (instance ? hasKeyword(g, instance, k) : (data?.keywords ?? []).includes(k));
    if (!spec.choice && has("Shroud")) return false;
    if (!spec.choice && has("Hexproof") && !sameSide(view, card.controllerId, view.viewerId)) return false;
    return permanentMatches(
      {
        ...(instance && (spec.permanent.maxTotalPT !== undefined || spec.permanent.minPower !== undefined || spec.permanent.maxPower !== undefined || spec.permanent.minToughness !== undefined || spec.permanent.maxToughness !== undefined) ? creatureStats(g, instance) : {}),
        typeLine,
        changeling: !card.hidden && !card.faceDown && /^Changeling\b/m.test(data?.faces?.[(card as VisibleCardView).faceIndex]?.oracleText ?? data?.oracleText ?? ""),
        colors: card.hidden || card.faceDown ? [] : (data?.colors ?? []),
        controllerId: card.controllerId,
        tapped: card.tapped,
        attacking: Boolean(view.combat?.attackers[id]),
        blocking: Boolean(view.combat?.blockers[id]),
      },
      spec.permanent,
      view.viewerId,
    );
  }
  if (card.zone === "stack") {
    // Stifle, Disallow : une capacité activée ou déclenchée sur la pile.
    const ability = (card as VisibleCardView).ability;
    if (ability) return spec.triggeredAbility ? !ability.activated && card.controllerId === view.viewerId : !!spec.stackAbility && (ability.activated ? !!spec.stackAbility.activated : !!spec.stackAbility.triggered);
    return Boolean(spec.spell) && spellMatches(typeLine, spec.spell!);
  }
  if (card.zone === "hand") return Boolean(spec.hand) && card.ownerId === view.viewerId;
  if (card.zone === "graveyard") return Boolean(spec.graveyard) && isLegalTarget(stateFromView(view), spec, { kind: "card", id }, view.viewerId, sourceId);
  // Clockspinning : « target permanent or suspended card » (une carte suspendue en exil).
  // Time Reaper : « target face-up card they own in exile ».
  if (card.zone === "exile") return Boolean(spec.suspended || spec.exiledOfEvent) && isLegalTarget(stateFromView(view), spec, { kind: "card", id }, view.viewerId, sourceId);
  return false;
}

/** Toutes les cartes visibles de la partie, par identifiant (pour la fenêtre de choix). */
function visibleCards(view: GameView): Map<string, VisibleCardView> {
  const out = new Map<string, VisibleCardView>();
  const add = (c: CardView) => {
    if (!c.hidden && c.instanceId) out.set(c.instanceId, c);
  };
  for (const p of Object.values(view.players)) for (const zone of Object.values(p.zones)) zone.forEach(add);
  view.stack.forEach(add);
  return out;
}

/**
 * Fenêtre de choix commune : des cartes cachées ou hors de la table
 * (bibliothèque, main révélée, cimetière) ; on clique pour choisir, puis on valide.
 */
function CardPicker(props: {
  view: GameView;
  title: string;
  hint: string;
  options: VisibleCardView[];
  /** Joueurs choisissables en plus des cartes (prolifération) : identifiant de choix et libellé. */
  players?: { id: string; label: string }[];
  /** Cartes regardées mais non choisissables (affichées grisées à côté des options). */
  shown?: VisibleCardView[];
  /** La carte (sort ou capacité) qui pose la question, montrée en tête. */
  sourceCard?: VisibleCardView;
  min: number;
  max: number;
  onConfirm: (ids: string[]) => void;
  onCancel?: () => void;
}) {
  const { view, options, min, max } = props;
  const [picked, setPicked] = useState<string[]>([]);
  const key = [...options.map((c) => c.instanceId), ...(props.players ?? []).map((p) => p.id)].join(",");
  useEffect(() => setPicked([]), [key]);
  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : max === 1 ? [id] : p.length < max ? [...p, id] : p));
  const ok = picked.length >= min && picked.length <= max;
  return (
    <Modal title={props.title} onClose={props.onCancel ?? (() => {})} wide peek>
      {props.sourceCard ? (
        <div className="choice-source">
          <Card view={view} card={props.sourceCard} size="small" />
          <p className="hint">{props.hint}</p>
        </div>
      ) : (
        <p className="hint">{props.hint}</p>
      )}
      <div className="zone-grid">
        {options.map((c) => (
          <Card key={c.instanceId} view={view} card={c} size="medium" selected={picked.includes(c.instanceId)} onSelect={() => toggle(c.instanceId)} />
        ))}
        {(props.shown ?? [])
          .filter((c) => !options.some((o) => o.instanceId === c.instanceId))
          .map((c) => (
            <div key={c.instanceId} style={{ opacity: 0.5 }}>
              <Card view={view} card={c} size="medium" />
            </div>
          ))}
      </div>
      {(props.players ?? []).length > 0 && (
        <div className="row">
          {props.players!.map((p) => (
            <button key={p.id} className={picked.includes(p.id) ? "primary" : ""} onClick={() => toggle(p.id)}>
              {p.label}
            </button>
          ))}
        </div>
      )}
      <div className="row">
        <button className="primary" disabled={!ok} onClick={() => props.onConfirm(picked)}>
          {max === 0 ? "Continuer" : picked.length === 0 && min === 0 ? "Ne rien prendre" : "Valider"}
        </button>
        {props.onCancel && <button onClick={props.onCancel}>Annuler</button>}
      </div>
    </Modal>
  );
}

/** Un sort ou une capacité attend que je choisisse des cartes (recherche, main révélée). */
function CardChoicePanel(props: { view: GameView }) {
  const { view } = props;
  const waiting = view.stack.find((c): c is VisibleCardView => !c.hidden && Boolean(c.cardChoice));
  if (!waiting) return null;
  const choice = waiting.cardChoice!;
  const name = abilitySourceName(view, waiting);
  const chooser = choice.playerId ?? waiting.controllerId;
  if (chooser !== view.viewerId) {
    return (
      <div className="targeting-banner" role="status">
        <span>
          {view.players[chooser]?.name} choisit une carte pour <strong>{name}</strong>.
        </span>
      </div>
    );
  }
  // Oui / non : choisir l'unique option répond « oui » (Ad Nauseam : l'option est le sort lui-même, « répéter ? » ; explorer, affrontement : la carte révélée).
  if (choice.confirm) {
    const repeat = choice.options[0] === waiting.instanceId;
    return (
      <Modal title={name} onClose={() => {}} peek>
        <p className="hint">{choice.label}</p>
        <div className="row">
          <button className="primary" onClick={() => void act({ type: "chooseCards", cardId: waiting.instanceId!, cardIds: choice.options.slice(0, 1) })}>
            {repeat ? "Répéter" : "Oui"}
          </button>
          <button onClick={() => void act({ type: "chooseCards", cardId: waiting.instanceId!, cardIds: [] })}>{repeat ? "Arrêter" : "Non"}</button>
        </div>
      </Modal>
    );
  }
  const cards = visibleCards(view);
  const options = choice.options.map((id) => cards.get(id)).filter((c): c is VisibleCardView => Boolean(c));
  const shown = (choice.shown ?? []).map((id) => cards.get(id)).filter((c): c is VisibleCardView => Boolean(c));
  const respond = (ids: string[]) => void act({ type: "chooseCards", cardId: waiting.instanceId!, cardIds: ids });
  if (choice.kind === "pilesSplit") return <PilesSplitChoice view={view} title={name} hint={choice.label} cards={options} source={waiting} onConfirm={respond} />;
  if (choice.kind === "pilesPick") return <PilesPickChoice view={view} title={name} hint={choice.label} choice={choice} cards={cards} source={waiting} onPick={(i) => respond([choice.options[i]!])} />;
  if (choice.kind === "venture") return <VentureChoice view={view} title={name} hint={choice.label} choice={choice} source={waiting} playerId={chooser} onPick={(id) => respond([id])} />;
  if (choice.kind === "order") return <OrderChoice key={`${waiting.instanceId}:${choice.index}`} view={view} title={name} hint={choice.label} cards={options} source={waiting} onConfirm={respond} />;
  if (choice.kind === "vote") return <VoteChoice title={name} hint={choice.label} choice={choice} source={waiting} view={view} onVote={(id) => respond([id])} />;
  // Des permanents du champ de bataille : on les choisit en cliquant dessus, la table reste visible.
  if (options.length === choice.options.length && options.length > 0 && shown.length === 0 && options.every((c) => c.zone === "battlefield")) {
    return <BoardChoice key={`${waiting.instanceId}:${choice.index}`} view={view} title={name} hint={choice.label} options={options} min={choice.min} max={choice.max} source={waiting} onConfirm={respond} />;
  }
  // Prolifération : les joueurs qui ont des marqueurs se choisissent dans la même fenêtre.
  const players = [
    ...choice.options
      .filter((id) => id.startsWith("joueur:"))
      .map((id) => {
        const p = view.players[id.slice("joueur:".length)];
        const counters = [p && p.poison > 0 ? `${p.poison} poison` : "", ...Object.entries(p?.counters ?? {}).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${counterLabel(k)}`)].filter(Boolean);
        // Affrontement : un adversaire sans marqueur s'affiche par son seul nom.
        return { id, label: counters.length > 0 ? `${p?.name ?? "?"} (${counters.join(", ")})` : (p?.name ?? "?") };
      }),
    // Effet de texte (New Blood) : un type de créature à choisir.
    ...choice.options.filter((id) => id.startsWith("type:")).map((id) => ({ id, label: id.slice("type:".length) })),
    // Vote : une option en mots (« grace », « condemnation »).
    ...choice.options.filter((id) => id.startsWith("choix:")).map((id) => ({ id, label: id.slice("choix:".length) })),
  ];
  return (
    <CardPicker
      view={view}
      title={name}
      hint={`${choice.label}.`}
      players={players}
      options={options}
      shown={shown}
      sourceCard={waiting}
      min={choice.min}
      max={choice.max}
      onConfirm={respond}
    />
  );
}

/** Permanents à choisir sur la table : bandeau, cartes entourées, et la fenêtre de liste en secours. */
function BoardChoice(props: { view: GameView; title: string; hint: string; options: VisibleCardView[]; min: number; max: number; source: VisibleCardView; onConfirm: (ids: string[]) => void }) {
  const { view, options, min, max } = props;
  const { boardPick } = useUi();
  const [asList, setAsList] = useState(false);
  const ids = options.map((c) => c.instanceId!).join(",");
  useEffect(() => {
    if (asList) return;
    ui.startBoardPick(ids.split(","), min, max);
    return () => ui.clearBoardPick();
  }, [ids, min, max, asList]);
  if (asList) {
    return <CardPicker view={view} title={props.title} hint={`${props.hint}.`} options={options} sourceCard={props.source} min={min} max={max} onConfirm={props.onConfirm} />;
  }
  const picked = boardPick?.picked ?? [];
  const ok = picked.length >= min && picked.length <= max;
  return (
    <div className="targeting-banner" role="status">
      <span>
        <strong>{props.title}</strong> : {props.hint}. Clique sur les cartes entourées ({picked.length}/{min === max ? max : `${min}–${max}`}).
      </span>
      <button className="primary" disabled={!ok} onClick={() => props.onConfirm(picked)}>
        Valider
      </button>
      <button onClick={() => setAsList(true)}>Voir la liste</button>
    </div>
  );
}

/** 401.4 : des cartes vont ensemble au même endroit de la bibliothèque : je les range, de la plus haute (à gauche) à la plus basse. */
function OrderChoice(props: { view: GameView; title: string; hint: string; cards: VisibleCardView[]; source: VisibleCardView; onConfirm: (ids: string[]) => void }) {
  const { view, cards } = props;
  const [order, setOrder] = useState<string[]>(() => cards.map((c) => c.instanceId!));
  const byId = new Map(cards.map((c) => [c.instanceId!, c]));
  const shift = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setOrder(next);
  };
  return (
    <Modal title={props.title} onClose={() => {}} wide peek>
      <div className="choice-source">
        <Card view={view} card={props.source} size="small" />
        <p className="hint">{props.hint}.</p>
      </div>
      <div className="zone-grid">
        {order.map((id, i) => {
          const card = byId.get(id);
          if (!card) return null;
          return (
            <div key={id} className="scry-card">
              <Card view={view} card={card} size="medium" />
              <div className="scry-buttons">
                <button onClick={() => shift(i, -1)} disabled={i === 0} aria-label="Plus haut">
                  ◀
                </button>
                <button onClick={() => shift(i, 1)} disabled={i === order.length - 1} aria-label="Plus bas">
                  ▶
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="row">
        <button className="primary" onClick={() => props.onConfirm(order)}>
          Valider l'ordre
        </button>
      </div>
    </Modal>
  );
}

/** Deux tas (Fact or Fiction) : on répartit les cartes révélées entre deux colonnes. */
function PilesSplitChoice(props: { view: GameView; title: string; hint: string; cards: VisibleCardView[]; source: VisibleCardView; onConfirm: (ids: string[]) => void }) {
  const { view, cards } = props;
  const [second, setSecond] = useState<string[]>([]);
  const pile = (n: 1 | 2) => cards.filter((c) => second.includes(c.instanceId!) === (n === 2));
  const move = (id: string) => setSecond((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  return (
    <Modal title={props.title} onClose={() => {}} wide peek>
      <div className="choice-source">
        <Card view={view} card={props.source} size="small" />
        <p className="hint">{props.hint}. Clique une carte pour la passer dans l'autre tas.</p>
      </div>
      <div className="piles">
        {([1, 2] as const).map((n) => (
          <div key={n} className="pile">
            <h4>
              Tas {n} ({pile(n).length})
            </h4>
            <div className="zone-grid">
              {pile(n).map((c) => (
                <Card key={c.instanceId} view={view} card={c} size="medium" onSelect={() => move(c.instanceId!)} />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="row">
        <button className="primary" onClick={() => props.onConfirm(pile(1).map((c) => c.instanceId!))}>
          Valider le partage
        </button>
      </div>
    </Modal>
  );
}

/** Choix d'un des deux tas : les cartes de chaque tas sont visibles, un clic sur le tas répond. */
function PilesPickChoice(props: { view: GameView; title: string; hint: string; choice: NonNullable<VisibleCardView["cardChoice"]>; cards: Map<string, VisibleCardView>; source: VisibleCardView; onPick: (index: number) => void }) {
  const { view } = props;
  return (
    <Modal title={props.title} onClose={() => {}} wide peek>
      <div className="choice-source">
        <Card view={view} card={props.source} size="small" />
        <p className="hint">{props.hint}. Clique sur le tas voulu.</p>
      </div>
      <div className="piles">
        {(props.choice.piles ?? []).map((ids, i) => (
          <button key={i} className="pile pick" onClick={() => props.onPick(i)}>
            <h4>
              Tas {i + 1} ({ids.length})
            </h4>
            <div className="zone-grid">
              {ids
                .map((id) => props.cards.get(id))
                .filter((c): c is VisibleCardView => Boolean(c))
                .map((c) => (
                  <Card key={c.instanceId} view={view} card={c} size="medium" />
                ))}
            </div>
          </button>
        ))}
      </div>
    </Modal>
  );
}

/** Carte d'un donjon (309) : ses salles, la salle du marqueur d'aventure et, au choix, les salles atteignables. */
function DungeonMap(props: { name: string; here?: string; selectable?: string[]; selected?: string | null; onSelect?: (room: string) => void }) {
  const rooms = dungeonRooms(props.name);
  return (
    <div className="dungeon-map">
      {rooms.map((r) => {
        const next = props.selectable?.includes(r.name);
        return (
          <button
            key={r.name}
            disabled={!next}
            className={`dungeon-room ${props.here === r.name ? "here" : ""} ${next ? "next" : ""} ${props.selected === r.name ? "on" : ""}`}
            onClick={() => next && props.onSelect?.(r.name)}
          >
            <strong>{r.name}</strong>
            {props.here === r.name && " (marqueur ici)"}
            <small>{r.effect}</small>
            {r.leadsTo.length > 0 && <small>Mène à : {r.leadsTo.join(", ")}</small>}
          </button>
        );
      })}
    </div>
  );
}

/** Pastille de donjon d'un joueur ; un clic ouvre la carte du donjon (salles et salle courante). */
function DungeonBadge(props: { player: PlayerView }) {
  const p = props.player;
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="badge link"
        onClick={() => setOpen(true)}
        title={`${p.dungeon ? `Donjon : ${p.dungeon.name}, salle « ${p.dungeon.room} »` : "Aucun donjon en cours"}${p.completedDungeons?.length ? ` ; terminés : ${p.completedDungeons.join(", ")}` : ""}. Clique pour voir la carte.`}
      >
        donjon{p.dungeon ? ` : ${p.dungeon.room}` : ""}{p.completedDungeons?.length ? ` (${p.completedDungeons.length} terminé${p.completedDungeons.length > 1 ? "s" : ""})` : ""}
      </button>
      {open && (
        <Modal title={p.dungeon ? `${p.name} : ${p.dungeon.name}` : `Donjons de ${p.name}`} onClose={() => setOpen(false)}>
          {p.dungeon ? <DungeonMap name={p.dungeon.name} here={p.dungeon.room} /> : <p className="hint">Aucun donjon en cours.</p>}
          {p.completedDungeons?.length ? <p className="hint">Terminés : {p.completedDungeons.join(", ")}.</p> : null}
        </Modal>
      )}
    </>
  );
}

/** S'aventurer (701.49) : choix du donjon (ses salles) ou de la salle suivante (sur la carte du donjon). */
function VentureChoice(props: { view: GameView; title: string; hint: string; choice: NonNullable<VisibleCardView["cardChoice"]>; source: VisibleCardView; playerId: string; onPick: (optionId: string) => void }) {
  const { choice } = props;
  const word = (id: string) => id.slice("choix:".length);
  const current = props.view.players[props.playerId]?.dungeon;
  const [picked, setPicked] = useState<string | null>(null);
  const rooms = Boolean(current) && choice.options.every((o) => dungeonRooms(current!.name).some((r) => r.name === word(o)));
  return (
    <Modal title={props.title} onClose={() => {}} wide peek>
      <div className="choice-source">
        <Card view={props.view} card={props.source} size="small" />
        <p className="hint">{props.hint}</p>
      </div>
      {rooms ? (
        <DungeonMap name={current!.name} here={current!.room} selectable={choice.options.map(word)} selected={picked} onSelect={setPicked} />
      ) : (
        <div className="piles">
          {choice.options.map((o) => (
            <button key={o} className={`pile pick ${picked === word(o) ? "on" : ""}`} onClick={() => setPicked(word(o))}>
              <h4>{word(o)}</h4>
              <DungeonMap name={word(o)} />
            </button>
          ))}
        </div>
      )}
      <div className="row">
        <button className="primary" disabled={!picked} onClick={() => picked && props.onPick(`choix:${picked}`)}>
          {picked ? `S'aventurer : ${picked}` : "Choisis une option"}
        </button>
      </div>
    </Modal>
  );
}

/** Vote (701.38) : le décompte des votes déjà exprimés est public. */
function VoteChoice(props: { view: GameView; title: string; hint: string; choice: NonNullable<VisibleCardView["cardChoice"]>; source: VisibleCardView; onVote: (optionId: string) => void }) {
  const { choice } = props;
  const votes = choice.votes ?? [];
  const word = (id: string) => id.slice("choix:".length);
  return (
    <Modal title={props.title} onClose={() => {}} peek>
      <div className="choice-source">
        <Card view={props.view} card={props.source} size="small" />
        <p className="hint">{props.hint}</p>
      </div>
      <div className="vote-tally">
        {choice.options.map((o) => (
          <div key={o}>
            <strong>{votes.filter((v) => v.option === word(o)).length}</strong> {word(o)}
            <small> {votes.filter((v) => v.option === word(o)).map((v) => v.name).join(", ")}</small>
          </div>
        ))}
      </div>
      <div className="row">
        {choice.options.map((o) => (
          <button key={o} className="primary" onClick={() => props.onVote(o)}>
            Voter « {word(o)} »
          </button>
        ))}
      </div>
    </Modal>
  );
}

/** Pendant le choix des cibles, une cible dans un cimetière se choisit dans la fenêtre de choix. */
function GraveyardTargetPicker(props: { view: GameView }) {
  const { view } = props;
  const { targeting } = useUi();
  const spec = targeting?.specs[targeting.chosen.length];
  if (!targeting || (!spec?.graveyard && !spec?.suspended && !spec?.exiledOfEvent)) return null;
  // Une carte suspendue (en exil) se choisit aussi dans cette fenêtre, avec les permanents possibles ; Time Reaper : une carte en exil.
  const zones = spec.suspended ? ["graveyard", "exile", "battlefield"] : spec.exiledOfEvent ? ["exile"] : ["graveyard"];
  const options = [...visibleCards(view).values()].filter((c) => zones.includes(c.zone) && canTargetCard(view, spec, c, targeting.sourceId));
  return (
    <CardPicker
      view={view}
      title={targeting.sourceName}
      hint={options.length > 0 ? `Choisis une cible : ${spec.label}.` : `Aucune ${spec.label} : impossible de cibler.`}
      options={options}
      min={1}
      max={1}
      onConfirm={(ids) => ui.pickTarget({ kind: "card", id: ids[0]! })}
      onCancel={() => ui.cancelTargeting()}
    />
  );
}

/** Pendant le choix des cibles : les cartes qu'on peut cibler deviennent cliquables. */
function targetProps(view: GameView, targeting: Targeting, card: CardView): Partial<Parameters<typeof Card>[0]> {
  const id = card.instanceId;
  const spec = targeting.specs[targeting.chosen.length];
  const selected = targeting.chosen.some((t) => t.kind === "card" && t.id === id);
  if (!id || !spec || !canTargetCard(view, spec, card, targeting.sourceId)) return { selected };
  return { selected, onSelect: () => ui.pickTarget({ kind: "card", id }) };
}

/**
 * Une de mes capacités déclenchées attend ses cibles : on ouvre le choix des
 * cibles tout seul (Annuler le rouvre au prochain changement de la partie).
 */
function useTriggerTargets(view: GameView): { waitingName: string | null; reopen: () => void } {
  const waiting = view.stack.find(
    (c): c is VisibleCardView => !c.hidden && Boolean(c.ability?.needsTargets) && c.controllerId === view.viewerId,
  );
  const asking = useRef<string | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!waiting?.instanceId || asking.current === waiting.instanceId) return;
    const ability = waiting.ability!;
    // Une copie de capacité activée (Lithoform Engine, Rings of Brighthearth) attend aussi ses cibles.
    const triggerEffects = stackAbilityEffects(view.cardData[waiting.cardId], ability);
    // Modes ciblés (Titan of Industry) : les cibles des modes choisis s'ajoutent.
    const opponents = Object.values(view.players).filter((p) => p.id !== view.viewerId && !p.hasConceded).length;
    const specs = triggerEffects ? expandTargetSpecs(flattenModes(triggerEffects, waiting.modes?.chosen).targets, opponents, targetSlots(view)) : [];
    if (specs.length === 0) return;
    asking.current = waiting.instanceId;
    const id = waiting.instanceId;
    void ui.chooseTargets(`Capacité de ${abilitySourceName(view, waiting)}`, id, specs).then((targets) => {
      if (targets) void act({ type: "chooseTargets", cardId: id, targets });
    });
  }, [waiting?.instanceId, retry]);
  return {
    waitingName: waiting ? abilitySourceName(view, waiting) : null,
    reopen: () => {
      asking.current = null;
      setRetry((n) => n + 1);
    },
  };
}

/**
 * Une de mes copies de sort (« You may choose new targets for the copy ») attend :
 * garder les mêmes cibles, ou en choisir de nouvelles.
 */
function CopyTargetsBanner(props: { view: GameView }) {
  const { view } = props;
  const copy = view.stack.find((c): c is VisibleCardView => !c.hidden && Boolean(c.newTargets) && (c.retargetBy ?? c.controllerId) === view.viewerId);
  if (!copy) return null;
  const data = view.cardData[copy.cardId];
  const face = data?.faces?.[copy.faceIndex];
  const name = face?.name ?? data?.name ?? "?";
  const id = copy.instanceId;
  // Redirect, Misdirection : un sort (pas une copie) dont je change les cibles.
  const label = copy.ability ? `Capacité de ${abilitySourceName(view, copy)}` : copy.retargetBy ? name : `Copie de ${name}`;
  const keep = () => void act({ type: "chooseTargets", cardId: id, targets: copy.targets ?? [] });
  const change = async () => {
    // Deflecting Swat : une capacité (activée ou déclenchée) relit ses propres cibles.
    const effects = copy.ability ? stackAbilityEffects(data, copy.ability) : data ? parseSpellEffects(face?.oracleText ?? data.oracleText, name) : undefined;
    const specs = (effects?.targets ?? []).slice(0, copy.targets?.length ?? 0);
    const chosen = await ui.chooseTargets(label, id, specs);
    if (chosen) void act({ type: "chooseTargets", cardId: id, targets: chosen });
  };
  return (
    <div className="targeting-banner" role="status">
      <span>
        {copy.ability ? "Capacité de " : copy.retargetBy ? "Sort " : "Copie de "}
        <strong>{copy.ability ? abilitySourceName(view, copy) : name}</strong> : {copy.mustChange ? "choisis une autre cible si possible." : "tu peux lui choisir de nouvelles cibles."}
      </span>
      <button onClick={keep}>Garder les cibles</button>
      <button onClick={() => void change()}>Changer les cibles</button>
    </div>
  );
}

/** Miracle : ma première carte piochée ce tour peut être révélée (seul moi le vois). */
function MiracleBanner(props: { view: GameView }) {
  const { view } = props;
  const offer = view.players[view.viewerId]?.miracleOffer;
  const card = offer && offer.turn === view.turn.number ? view.players[view.viewerId]?.zones.hand.find((c) => c.instanceId === offer.cardId) : undefined;
  if (!offer || !card) return null;
  return (
    <div className="targeting-banner" role="status">
      <span>
        Miracle : tu peux révéler <strong>{cardName(view, card)}</strong> pour la lancer à son coût de miracle (sinon, ta prochaine action y renonce).
      </span>
      <button onClick={() => void act({ type: "revealMiracle", cardId: offer.cardId })}>Révéler</button>
    </div>
  );
}

/**
 * Une de mes capacités facultatives (« you may ») attend ma réponse : Oui ou
 * Non (avec le choix de la créature à sacrifier pour l'exploitation).
 */
function DecisionBanner(props: { view: GameView }) {
  const { view } = props;
  const deciderOf = (c: VisibleCardView) => c.ability?.decider ?? c.controllerId;
  const waiting = view.stack.find(
    (c): c is VisibleCardView => !c.hidden && Boolean(c.ability?.awaitingDecision) && deciderOf(c as VisibleCardView) === view.viewerId,
  );
  const others = view.stack.find(
    (c): c is VisibleCardView => !c.hidden && Boolean(c.ability?.awaitingDecision) && deciderOf(c as VisibleCardView) !== view.viewerId,
  );
  if (!waiting) {
    if (!others) return null;
    return (
      <div className="targeting-banner" role="status">
        <span>
          {view.players[deciderOf(others)]?.name} décide pour la capacité de <strong>{abilitySourceName(view, others)}</strong>.
        </span>
      </div>
    );
  }
  const ability = waiting.ability!;
  const sourceName = abilitySourceName(view, waiting);
  const shownText = abilityText(view, waiting);
  const trigger = stackTrigger(view.cardData[waiting.cardId], ability);
  const sacrifice = trigger?.effects.effects.find((e) => e.type === "sacrifice");
  const id = waiting.instanceId!;
  // « … unless that player pays » : on demande d'abord au payeur.
  const unless = trigger?.unless && ability.unlessPaid === undefined ? trigger.unless : undefined;
  const accept = async () => {
    if (unless?.discard && unless.discardRandom) return void act({ type: "decideOptional", cardId: id, accept: true });
    if (unless?.discard) {
      const chosen = await ui.chooseTargets(sourceName, id, [{ label: unless.discardType ? `carte de type ${unless.discardType} de ta main à défausser` : "carte de ta main à défausser", hand: true, choice: true }]);
      if (!chosen) return;
      return void act({ type: "decideOptional", cardId: id, accept: true, choice: chosen[0]!.id });
    }
    // « … unless you return / sacrifice un permanent » : le payeur choisit sur la table.
    if (unless?.permanent) {
      const chosen = await ui.chooseTargets(sourceName, id, [{ label: `${permanentLabel(unless.permanent.filter)} à ${unless.permanent.action === "sacrifice" ? "sacrifier" : "remettre dans ta main"}`, permanent: unless.permanent.filter, choice: true }]);
      if (!chosen) return;
      return void act({ type: "decideOptional", cardId: id, accept: true, choice: chosen[0]!.id });
    }
    // « … unless you exile a card from your graveyard » : le payeur choisit la carte (« the top creature card » est automatique).
    if (unless?.exileGraveyard && !unless.exileGraveyard.top) {
      const chosen = await ui.chooseTargets(sourceName, id, [{ label: "carte de ton cimetière à exiler", graveyard: { types: [], whose: "you" }, choice: true }]);
      if (!chosen) return;
      return void act({ type: "decideOptional", cardId: id, accept: true, choice: chosen[0]!.id });
    }
    if (unless) return void act({ type: "decideOptional", cardId: id, accept: true });
    if (sacrifice && sacrifice.type === "sacrifice") {
      const chosen = await ui.chooseTargets(sourceName, id, [
        { label: `${permanentLabel(sacrifice.filter)} à sacrifier`, permanent: sacrifice.filter, choice: true },
      ]);
      if (!chosen) return;
      return void act({ type: "decideOptional", cardId: id, accept: true, choice: chosen[0]!.id });
    }
    // « You may pay {X} » (Well of Lost Dreams) : X au plus égal à la quantité de l'événement.
    if (trigger?.payMana && /\{X\}/i.test(trigger.payMana)) {
      const max = ability.eventAmount ?? 0;
      const value = await ui.ask(`Valeur de X (0 à ${max})`, String(max), "number");
      if (value === null) return;
      return void act({ type: "decideOptional", cardId: id, accept: true, x: Math.max(0, Math.min(max, Math.floor(Number(value) || 0))) });
    }
    void act({ type: "decideOptional", cardId: id, accept: true });
  };
  return (
    <div className="targeting-banner" role="status">
      <span>
        <strong>{sourceName}</strong> :{" "}
        <ManaText text={unless
          ? `« ${shownText} » : payer ${[unless.mana ? `${unless.mana}${unless.xPower ? ` (X = force de ${sourceName})` : ""}` : "", unless.life ? `${unless.life} PV` : "", unless.discard ? (unless.discardRandom ? "une carte défaussée au hasard" : "une carte défaussée") : "", unless.permanent ? `${unless.permanent.action === "sacrifice" ? "sacrifier" : "remettre dans ta main"} un(e) ${permanentLabel(unless.permanent.filter)}` : "", unless.exileGraveyard ? (unless.exileGraveyard.top ? `exiler la carte ${unless.exileGraveyard.type ?? ""} du dessus de ton cimetière` : "exiler une carte de ton cimetière") : "", unless.removeCounter ? `retirer un marqueur ${unless.removeCounter}` : ""].filter(Boolean).join(", ")}${unless.perAge ? " par marqueur d'âge" : ""} pour l'empêcher ?`
          : ability.text === "Exploit" ? "exploitation, sacrifier une créature ?" : `« ${shownText} »${trigger?.payMana ? ` (payer ${trigger.payMana})` : ""}${trigger?.payLife ? ` (payer ${trigger.payLife} PV)` : ""}. Tu le fais ?`} />
      </span>
      <span className="decision-buttons">
        {trigger?.effects.effects.some((e) => e.type === "returnSelfToBattlefield" && e.faceChoice) ? (
          <>
            <button onClick={() => void act({ type: "decideOptional", cardId: id, accept: true })}>Oui, face visible</button>
            <button onClick={() => void act({ type: "decideOptional", cardId: id, accept: true, faceDown: true })}>Oui, face cachée</button>
          </>
        ) : (
          <button onClick={() => void accept()}>Oui</button>
        )}
        <button onClick={() => void act({ type: "decideOptional", cardId: id, accept: false })}>Non</button>
      </span>
    </div>
  );
}

/**
 * Regard (« Scry 2 ») : je range les cartes du dessus de ma bibliothèque,
 * au-dessus (dans l'ordre choisi) ou au-dessous ; les autres voient que j'y réfléchis.
 */
function ScryPanel(props: { view: GameView }) {
  const { view } = props;
  const scrying = view.stack.find((c): c is VisibleCardView => !c.hidden && Boolean(c.scry && !c.scry.done));
  const mine = scrying?.controllerId === view.viewerId;
  const looked = mine ? view.players[view.viewerId]!.zones.library.slice(0, scrying!.scry!.count) : [];
  const ids = looked.map((c) => c.instanceId ?? "").join(",");
  const [top, setTop] = useState<string[]>([]);
  const [bottom, setBottom] = useState<string[]>([]);
  const keepOneInit = !!scrying?.scry?.keepOne;
  useEffect(() => {
    const all = ids ? ids.split(",") : [];
    // Thassa's Oracle : au départ, la première carte au-dessus et les autres au-dessous.
    setTop(keepOneInit ? all.slice(0, 1) : all);
    setBottom(keepOneInit ? all.slice(1) : []);
  }, [ids, keepOneInit]);
  if (!scrying) return null;
  const name = cardName(view, scrying);
  if (!mine) {
    return (
      <div className="targeting-banner" role="status">
        <span>
          {view.players[scrying.controllerId]?.name} range les cartes de {scrying.scry!.surveil ? "sa surveillance" : "son regard"} (<strong>{name}</strong>).
        </span>
      </div>
    );
  }
  const byId = new Map(looked.map((c) => [c.instanceId ?? "", c]));
  // Ponder : tout revient au-dessus, dans l'ordre choisi ; mélanger ensuite si on veut.
  const topOnly = !!scrying.scry!.topOnly;
  // Surveillance : les cartes écartées vont au cimetière au lieu du dessous.
  const surveil = !!scrying.scry!.surveil;
  // Thassa's Oracle : une carte au plus reste au-dessus, les autres vont dessous dans un ordre aléatoire.
  const keepOne = !!scrying.scry!.keepOne;
  const move = (id: string, to: "top" | "bottom") => {
    setTop((t) => (to === "top" ? [...t.filter((x) => x !== id), id] : t.filter((x) => x !== id)));
    setBottom((b) => (to === "bottom" ? [...b.filter((x) => x !== id), id] : b.filter((x) => x !== id)));
  };
  const shift = (list: string[], set: (l: string[]) => void, i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j]!, next[i]!];
    set(next);
  };
  const row = (list: string[], set: (l: string[]) => void, where: "top" | "bottom") =>
    list.map((id, i) => {
      const card = byId.get(id);
      if (!card) return null;
      return (
        <div key={id} className="scry-card">
          <Card view={view} card={card} size="medium" />
          <div className="scry-buttons">
            <button onClick={() => shift(list, set, i, -1)} disabled={i === 0} aria-label="Plus haut">
              ◀
            </button>
            {!topOnly && <button disabled={keepOne && where === "bottom" && top.length >= 1} onClick={() => move(id, where === "top" ? "bottom" : "top")}>{where === "top" ? (surveil ? "Cimetière" : "Dessous") : "Dessus"}</button>}
            <button onClick={() => shift(list, set, i, 1)} disabled={i === list.length - 1} aria-label="Plus bas">
              ▶
            </button>
          </div>
        </div>
      );
    });
  return (
    <Modal title={topOnly ? `Dessus de la bibliothèque (${name})` : `${surveil ? "Surveillance" : "Regard"} ${scrying.scry!.count} (${name})`} onClose={() => {}} peek wide>
      <p className="hint">
        {topOnly
          ? "Remets les cartes au-dessus de ta bibliothèque dans l'ordre de ton choix. À gauche, la carte la plus haute."
          : keepOne
            ? "Garde au plus une carte au-dessus de ta bibliothèque ; les autres iront au-dessous dans un ordre aléatoire."
            : surveil
            ? "Garde chaque carte au-dessus de ta bibliothèque ou mets-la dans ton cimetière. À gauche, la carte la plus haute."
            : "Range chaque carte au-dessus ou au-dessous de ta bibliothèque. À gauche, la carte la plus haute."}
      </p>
      <h3>Au-dessus</h3>
      <div className="zone-grid">{top.length > 0 ? row(top, setTop, "top") : <p className="hint">Aucune carte.</p>}</div>
      {!topOnly && (
        <>
          <h3>{surveil ? "Au cimetière" : "Au-dessous"}</h3>
          <div className="zone-grid">{bottom.length > 0 ? row(bottom, setBottom, "bottom") : <p className="hint">Aucune carte.</p>}</div>
        </>
      )}
      <div className="row">
        <button className="primary" onClick={() => void act({ type: "scry", cardId: scrying.instanceId!, top, bottom })}>
          Valider
        </button>
        {scrying.scry!.mayShuffle && (
          <button onClick={() => void act({ type: "scry", cardId: scrying.instanceId!, top, bottom, shuffle: true })}>Valider et mélanger</button>
        )}
      </div>
    </Modal>
  );
}

/**
 * Règle 603.3b : plusieurs capacités déclenchées en même temps chez moi : je choisis l'ordre
 * (glisser ou flèches). La première de la liste se résout en premier, donc se met sur la pile en dernier.
 */
function TriggerOrderPanel(props: { view: GameView }) {
  const { view } = props;
  const mine = view.triggerOrder?.find((o) => o.playerId === view.viewerId);
  const key = mine?.ids.join(",") ?? "";
  const [order, setOrder] = useState<string[]>(mine?.ids ?? []);
  const [dragged, setDragged] = useState<number | null>(null);
  useEffect(() => setOrder(mine?.ids ?? []), [key]);
  const others = (view.triggerOrder ?? []).filter((o) => o.playerId !== view.viewerId);
  const banner = others.length > 0 && (
    <div className="targeting-banner" role="status">
      <span>{others.map((o) => view.players[o.playerId]?.name).join(", ")} choisit l'ordre de ses capacités déclenchées.</span>
    </div>
  );
  if (!mine) return <>{banner}</>;
  const label = (id: string) => {
    const c = view.stack.find((x) => !x.hidden && x.instanceId === id) as VisibleCardView | undefined;
    return { name: c ? abilitySourceName(view, c) : "?", text: c ? abilityText(view, c) : "" };
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length || from === to) return;
    const next = [...order];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    setOrder(next);
  };
  return (
    <>
      {banner}
      <Modal title="Ordre de tes capacités déclenchées" onClose={() => {}} peek>
        <p className="hint">
          Plusieurs de tes capacités se déclenchent en même temps. Choisis leur ordre de résolution : la première de la liste se résout en
          premier (elle est donc mise sur la pile en dernier). Glisse les lignes ou utilise les flèches.
        </p>
        <ol className="trigger-order-list">
          {order.map((id, i) => {
            const l = label(id);
            return (
              <li
                key={id}
                className={`trigger-order-item${dragged === i ? " dragging" : ""}`}
                draggable
                onDragStart={() => setDragged(i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragged !== null) move(dragged, i);
                  setDragged(null);
                }}
                onDragEnd={() => setDragged(null)}
              >
                <span className="trigger-order-rank">{i + 1}</span>
                <span className="trigger-order-text">
                  <strong>{l.name}</strong> : <ManaText text={l.text} />
                </span>
                <button type="button" aria-label="Monter" disabled={i === 0} onClick={() => move(i, i - 1)}>
                  ▲
                </button>
                <button type="button" aria-label="Descendre" disabled={i === order.length - 1} onClick={() => move(i, i + 1)}>
                  ▼
                </button>
              </li>
            );
          })}
        </ol>
        <div className="row">
          <button className="primary" onClick={() => void act({ type: "orderTriggers", ids: order })}>
            Valider
          </button>
        </div>
      </Modal>
    </>
  );
}

/** Règle 616.1 : plusieurs effets de remplacement s'appliquent au même événement : le joueur concerné choisit lequel passe en premier. */
function ReplacementChoicePanel(props: { view: GameView }) {
  const { view } = props;
  const pending = view.replacementChoice;
  if (!pending) return null;
  if (pending.playerId !== view.viewerId) {
    return (
      <div className="targeting-banner" role="status">
        <span>
          {view.players[pending.playerId]?.name} {pending.kind === "choice" ? "décide" : "choisit l'ordre des effets de remplacement"} ({pending.what}).
        </span>
      </div>
    );
  }
  return (
    <Modal title="Effets de remplacement" onClose={() => {}} peek>
      <p>
        {pending.kind === "choice" ? (
          <>
            Effet de remplacement : <strong>{pending.what}</strong>. Choisis (règle 614.12).
          </>
        ) : (
          <>
            Plusieurs effets s'appliquent : <strong>{pending.what}</strong>. Choisis celui qui s'applique en premier (règle 616.1).
          </>
        )}
      </p>
      <div className="row">
        {pending.options.map((o) => (
          <button key={o.id} className={o.id === pending.recommended ? "primary" : ""} onClick={() => void act({ type: "chooseReplacement", optionId: o.id })}>
            {o.label}
          </button>
        ))}
      </div>
    </Modal>
  );
}

/** « Add four mana in any combination of colors » : je répartis les mana entre les couleurs permises. */
function ManaChoicePanel(props: { view: GameView }) {
  const { view } = props;
  const pending = view.pendingMana;
  const [picked, setPicked] = useState<string[]>([]);
  if (!pending) return null;
  if (pending.playerId !== view.viewerId) {
    return (
      <div className="targeting-banner" role="status">
        <span>{view.players[pending.playerId]?.name} choisit les couleurs de son mana ({pending.sourceName}).</span>
      </div>
    );
  }
  const done = picked.length === pending.count;
  return (
    <Modal title={pending.sourceName} onClose={() => {}} peek>
      <p>
        Choisis la couleur de chaque mana ({picked.length}/{pending.count}) : <ManaText text={picked.map((m) => `{${m}}`).join("")} />
      </p>
      <div className="row">
        {pending.allowed.map((m) => (
          <button key={m} disabled={done} onClick={() => setPicked(pending.sameColor ? Array(pending.count).fill(m) : [...picked, m])}>
            <ManaText text={`{${m}}`} />
          </button>
        ))}
        <button onClick={() => setPicked([])} disabled={picked.length === 0}>
          Effacer
        </button>
        <button
          className="primary"
          disabled={!done}
          onClick={() => {
            void act({ type: "chooseMana", mana: picked as never });
            setPicked([]);
          }}
        >
          Valider
        </button>
      </div>
    </Modal>
  );
}

/** Règle 704.5j : je contrôle plusieurs légendes de même nom : je choisis celle que je garde. */
function LegendRulePanel(props: { view: GameView }) {
  const { view } = props;
  const pending = view.legendChoices ?? [];
  const mine = pending.find((c) => c.playerId === view.viewerId);
  if (!mine) {
    if (pending.length === 0) return null;
    return (
      <div className="targeting-banner" role="status">
        <span>{[...new Set(pending.map((c) => view.players[c.playerId]?.name))].join(", ")} choisit quelle légende garder (règle des légendes).</span>
      </div>
    );
  }
  return (
    <Modal title="Règle des légendes" onClose={() => {}} peek>
      <p>
        Tu contrôles plusieurs exemplaires de <strong>{mine.name}</strong>. Choisis celui que tu gardes : les autres vont au cimetière.
      </p>
      <div className="row">
        {mine.ids.map((id, i) => {
          const card = findCard(view, id) as VisibleCardView | undefined;
          const counters = card && !card.hidden ? Object.entries(card.counters ?? {}).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${counterLabel(k)}`).join(", ") : "";
          return (
            <button key={id} className={i === mine.ids.length - 1 ? "primary" : ""} onClick={() => void act({ type: "keepLegend", cardId: id })}>
              Garder {i === 0 ? "le plus ancien" : i === mine.ids.length - 1 ? "le plus récent" : `le n° ${i + 1}`}
              {counters ? ` (${counters})` : ""}
            </button>
          );
        })}
      </div>
    </Modal>
  );
}

/** Règles 903.9a-b : mon commandant est au cimetière, en exil, en main ou en bibliothèque : je peux le mettre en zone de commandement. */
function CommanderZonePanel(props: { view: GameView }) {
  const { view } = props;
  const pending = view.commanderChoices ?? [];
  const mine = pending.find((c) => c.ownerId === view.viewerId);
  if (!mine) {
    if (pending.length === 0) return null;
    return (
      <div className="targeting-banner" role="status">
        <span>{pending.map((c) => view.players[c.ownerId]?.name).join(", ")} choisit si son commandant va dans la zone de commandement.</span>
      </div>
    );
  }
  const where: Record<string, string> = { graveyard: "au cimetière", exile: "en exil", hand: "en main", library: "dans ta bibliothèque" };
  const card = Object.values(view.players[mine.ownerId]!.zones).flat().find((c) => c.instanceId === mine.cardId);
  const name = card && !card.hidden ? cardName(view, card) : "Ton commandant";
  const place = where[mine.zone] ?? "hors du jeu";
  return (
    <Modal title="Ton commandant" onClose={() => {}} peek>
      <p>
        <strong>{name}</strong> est {place}. Tu peux le mettre dans la zone de commandement.
      </p>
      <div className="row">
        <button className="primary" onClick={() => void act({ type: "commanderZone", cardId: mine.cardId, accept: true })}>
          Zone de commandement
        </button>
        <button onClick={() => void act({ type: "commanderZone", cardId: mine.cardId, accept: false })}>Le laisser {place}</button>
      </div>
    </Modal>
  );
}

/** Un sort ou une capacité modale attend mes modes : une case à cocher par mode. */
function ModesPanel(props: { view: GameView }) {
  const { view } = props;
  const choosing = view.stack.find((c): c is VisibleCardView => !c.hidden && Boolean(c.modes && !c.modes.chosen));
  const [picked, setPicked] = useState<number[]>([]);
  const key = choosing?.instanceId ?? "";
  useEffect(() => setPicked([]), [key]);
  if (!choosing) return null;
  const name = cardName(view, choosing);
  if (choosing.controllerId !== view.viewerId) {
    return (
      <div className="targeting-banner" role="status">
        <span>
          {view.players[choosing.controllerId]?.name} choisit les modes de <strong>{name}</strong>.
        </span>
      </div>
    );
  }
  const data = view.cardData[choosing.cardId];
  const ability = choosing.ability;
  const effects = ability
    ? stackTrigger(data, ability)?.effects
    : data
      ? parseSpellEffects(data.faces?.[choosing.faceIndex]?.oracleText ?? data.oracleText, data.faces?.[choosing.faceIndex]?.name ?? data.name)
      : undefined;
  const spec = effects?.modes;
  if (!spec) return null;
  // Akroma's Will : les deux modes si je contrôle un commandant.
  // Doomsday Confluence : « Choose X » : exactement X modes (X payé en le lançant).
  const max = spec.countX ? (choosing.xValue ?? 0) : modesMax(spec, view.players[view.viewerId]?.zones.battlefield.some((c) => !c.hidden && c.isCommander) ?? false);
  const min = spec.countX ? max : Math.max(1, spec.min);
  const ok = picked.length >= min && picked.length <= max;
  const toggle = (i: number) => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : max === 1 ? [i] : p.length < max ? [...p, i] : p));
  // Planewide Celebration : le même mode peut être choisi plusieurs fois.
  const count = (i: number) => picked.filter((x) => x === i).length;
  const add = (i: number) => setPicked((p) => (p.length < max ? [...p, i] : p));
  const remove = (i: number) => setPicked((p) => (p.includes(i) ? [...p.slice(0, p.lastIndexOf(i)), ...p.slice(p.lastIndexOf(i) + 1)] : p));
  return (
    <Modal title={`Modes de ${ability?.sourceName ?? name}`} onClose={() => {}} peek>
      <p className="hint">{min === max ? `Choisis ${min} mode${min > 1 ? "s" : ""}${spec.repeat ? " (le même mode peut être choisi plusieurs fois)" : ""}.` : `Choisis de ${min} à ${max} modes.`}</p>
      <div className="modes-list">
        {spec.list.map((mode, i) =>
          spec.repeat ? (
            <div key={i} className="mode-option">
              <button onClick={() => remove(i)} disabled={count(i) === 0}>−</button>
              <strong>{count(i)}</strong>
              <button onClick={() => add(i)} disabled={picked.length >= max}>+</button>
              <span>{mode.label}</span>
            </div>
          ) : (
            <label key={i} className="mode-option">
              <input type={max === 1 ? "radio" : "checkbox"} checked={picked.includes(i)} onChange={() => toggle(i)} />
              <span>{mode.label}</span>
            </label>
          ),
        )}
      </div>
      <div className="row">
        <button className="primary" disabled={!ok} onClick={() => void act({ type: "chooseModes", cardId: choosing.instanceId!, modes: picked })}>
          Valider
        </button>
      </div>
    </Modal>
  );
}

/** Les modes d'un sort qu'on lance, avant ses cibles (Ashling's Command). */
function ModesPrompt() {
  const { modes } = useUi();
  const [picked, setPicked] = useState<number[]>([]);
  useEffect(() => setPicked([]), [modes]);
  if (!modes) return null;
  const min = Math.max(1, modes.min);
  const ok = picked.length >= min && picked.length <= modes.max;
  const toggle = (i: number) =>
    setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : modes.max === 1 ? [i] : p.length < modes.max ? [...p, i] : p));
  // Planewide Celebration : le même mode peut être choisi plusieurs fois.
  const count = (i: number) => picked.filter((x) => x === i).length;
  const add = (i: number) => setPicked((p) => (p.length < modes.max ? [...p, i] : p));
  const remove = (i: number) => setPicked((p) => (p.includes(i) ? [...p.slice(0, p.lastIndexOf(i)), ...p.slice(p.lastIndexOf(i) + 1)] : p));
  return (
    <Modal title={modes.title} onClose={() => ui.closeModes(null)}>
      <p className="hint">{min === modes.max ? `Choisis ${min} mode${min > 1 ? "s" : ""}${modes.repeat ? " (le même mode peut être choisi plusieurs fois)" : ""}.` : `Choisis de ${min} à ${modes.max} modes.`}</p>
      <div className="modes-list">
        {modes.labels.map((label, i) =>
          modes.repeat ? (
            <div key={i} className="mode-option">
              <button onClick={() => remove(i)} disabled={count(i) === 0}>−</button>
              <strong>{count(i)}</strong>
              <button onClick={() => add(i)} disabled={picked.length >= modes.max}>+</button>
              <span>{label}</span>
            </div>
          ) : (
            <label key={i} className="mode-option">
              <input type={modes.max === 1 ? "radio" : "checkbox"} checked={picked.includes(i)} onChange={() => toggle(i)} />
              <span>{label}</span>
            </label>
          ),
        )}
      </div>
      <div className="row">
        <button onClick={() => ui.closeModes(null)}>Annuler</button>
        <button className="primary" disabled={!ok} onClick={() => ui.closeModes([...picked].sort((a, b) => a - b))}>
          Valider
        </button>
      </div>
    </Modal>
  );
}

/** Préférence : choisir soi-même les sources de mana en payant un sort ou une capacité. */
function ManualManaToggle() {
  const [on, setOn] = useState(storage.getManualMana());
  return (
    <label className="inline" title="Quand tu lances un sort, choisis les terrains et artefacts engagés (proposition automatique modifiable)">
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => {
          setOn(e.target.checked);
          storage.setManualMana(e.target.checked);
        }}
      />
      Choisir mes sources de mana
    </label>
  );
}

/** Règles 601.2g-h : le joueur choisit les sources de mana qu'il engage pour payer. */
function ManaPickPrompt() {
  const { manaPick } = useUi();
  const [picked, setPicked] = useState<Record<string, number>>({});
  useEffect(() => {
    setPicked(Object.fromEntries((manaPick?.initial ?? []).map((s) => [s.cardId, s.choice ?? 0])));
  }, [manaPick]);
  if (!manaPick) return null;
  const toggle = (cardId: string, choice: number) =>
    setPicked((p) => {
      const next = { ...p };
      if (next[cardId] === choice) delete next[cardId];
      else next[cardId] = choice;
      return next;
    });
  const produced = manaPick.sources.flatMap((s) => (picked[s.cardId] === undefined ? [] : (s.options[picked[s.cardId]!] ?? [])));
  const confirm = () => ui.closeManaPick(Object.entries(picked).map(([cardId, choice]) => ({ cardId, choice })));
  return (
    <Modal title={manaPick.title} onClose={() => ui.closeManaPick(null)}>
      <p className="hint">
        Coût : <ManaText text={manaPick.cost || "{0}"} />. Choisis les sources à engager (les réductions et taxes éventuelles sont appliquées par le moteur ; le mana en trop reste dans ta réserve).
      </p>
      <div className="modes-list">
        {manaPick.sources.map((s) => (
          <div key={s.cardId} className="row">
            <strong>{s.name}</strong>
            {s.options.map((o, i) => (
              <button key={i} className={picked[s.cardId] === i ? "primary" : ""} onClick={() => toggle(s.cardId, i)}>
                <ManaText text={o.map((m) => `{${m}}`).join("")} />
              </button>
            ))}
          </div>
        ))}
      </div>
      <p className="hint">
        Mana choisi : {produced.length > 0 ? <ManaText text={produced.map((m) => `{${m}}`).join("")} /> : "aucun"}
      </p>
      <div className="row">
        <button onClick={() => ui.closeManaPick(null)}>Annuler</button>
        <button onClick={() => ui.closeManaPick([])}>Automatique</button>
        <button className="primary" onClick={confirm}>
          Payer
        </button>
      </div>
    </Modal>
  );
}

/** Bandeau du choix des cibles, avec Annuler (ou Échap). */
function TargetingBanner() {
  const { targeting } = useUi();
  useEffect(() => {
    if (!targeting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") ui.cancelTargeting();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [targeting]);
  if (!targeting) return null;
  const index = targeting.chosen.length;
  const spec = targeting.specs[index]!;
  const where = spec.player ? (spec.permanent ? "une carte ou sur « Cibler » à côté d'un joueur" : "« Cibler » à côté d'un joueur") : spec.spell ? "un sort de la pile" : "une carte";
  return (
    <div className="targeting-banner" role="status">
      <span>
        <strong>{targeting.sourceName}</strong> : choisis{" "}
        {spec.choice ? `un(e) ${spec.label}` : spec.label === "n'importe quelle cible" ? "n'importe quelle cible" : `une cible (${spec.label})`}
        {spec.anyNumber ? `, autant de cibles que tu veux (${index} choisie${index > 1 ? "s" : ""})` : targeting.specs.length > 1 ? `, cible ${index + 1} sur ${targeting.specs.length}` : ""}. Clique sur {where}.
      </span>
      {targeting.specs.slice(index).every((s) => s.upTo) && <button onClick={() => ui.skipTargets()}>{spec.anyNumber && index > 0 ? "Terminé" : "Sans cible"}</button>}
      <button onClick={() => ui.cancelTargeting()}>Annuler</button>
    </div>
  );
}

function playCard(e: React.MouseEvent, view: GameView, card: CardView) {
  if (card.ownerId !== view.viewerId) return;
  const items = playItems(view, card);
  if (items.length === 1) return void items[0]!.onClick?.();
  if (items.length > 1) ui.openMenu(e.clientX, e.clientY, items);
}

function openCardMenu(e: React.MouseEvent, view: GameView, card: CardView) {
  const items = cardMenu(view, card);
  if (items.length > 0) ui.openMenu(e.clientX, e.clientY, items);
}

/**
 * Joue un son quand ce joueur (ou son équipe en tours partagés) reçoit la
 * priorité : seulement au passage de « non » à « oui », jamais à l'ouverture
 * de la table, et pas plus d'une fois par seconde et demie (voir sound.ts).
 * Pas de son non plus quand on la garde juste après sa propre action (lancer
 * un sort donne la priorité à celui qui l'a lancé), sauf si un autre joueur
 * l'avait entre-temps.
 */
function usePrioritySound(view: GameView) {
  const holder: "me" | "other" | null =
    view.priority === null || view.outcome.winners
      ? null
      : hasPriority(view, view.viewerId)
        ? "me"
        : "other";
  const previous = useRef<typeof holder | undefined>(undefined);
  useEffect(() => {
    const before = previous.current;
    previous.current = holder;
    if (before === undefined || before === "me" || holder !== "me") return;
    const justActed = Date.now() - session.lastActAt < 2000;
    if (before === "other" || !justActed) prioritySound.notify();
  }, [holder]);
}

/**
 * Conduit des mondes : « vous pouvez lancer cette carte ». Après la résolution, la carte reste au
 * cimetière avec une permission ; ce bandeau propose de la lancer d'un clic (mêmes choix que le menu).
 */
function CastPermissionBanner(props: { view: GameView }) {
  const { view } = props;
  const state = stateFromView(view);
  const me = view.viewerId;
  const offers = (view.players[me]?.zones.graveyard ?? []).filter((c): c is VisibleCardView => {
    if (c.hidden || !c.instanceId) return false;
    const inst = state.cards[c.instanceId];
    return !!inst?.castPermission?.alone && (inst.castPermission.caster ?? inst.ownerId) === me && exilePermissionHolds(state, inst);
  });
  if (offers.length === 0 || !hasPriority(view, me)) return null;
  return (
    <>
      {offers.map((c) => {
        const item = playItems(view, c).find((i) => !i.separator);
        return (
          <div key={c.instanceId} className="targeting-banner" role="status">
            <span>
              Tu peux lancer <strong>{cardName(view, c)}</strong> depuis ton cimetière ({state.cards[c.instanceId!]!.castPermission!.reason}) : ce sera ton seul sort du tour.
            </span>
            {item?.onClick && <button onClick={() => void item.onClick!()}>Lancer {cardName(view, c)}</button>}
          </div>
        );
      })}
    </>
  );
}

/** Règle 608.2g : cascade, suspension : la carte exilée se lance maintenant, sans payer son coût, ou pas du tout. */
function PendingCastBanner(props: { view: GameView }) {
  const { view } = props;
  const pending = view.pendingCast;
  if (!pending) return null;
  const card = Object.values(view.players).flatMap((p) => [...p.zones.exile, ...p.zones.library, ...p.zones.hand, ...p.zones.graveyard]).find((c): c is VisibleCardView => !c.hidden && c.instanceId === pending.cardId);
  if (!card) return null;
  if (pending.playerId !== view.viewerId) {
    return (
      <div className="targeting-banner" role="status">
        <span>{view.players[pending.playerId]?.name} décide s'il lance {cardName(view, card)} sans payer son coût.</span>
      </div>
    );
  }
  const item = playItems(view, card).find((i) => !i.separator);
  // 608.2g : les autres cartes à lancer pendant la même résolution (Jace, Architect of Thought −8) peuvent passer d'abord.
  const visible = Object.values(view.players).flatMap((p) => p.zones.exile).filter((c): c is VisibleCardView => !c.hidden);
  const others = (pending.castFirst ?? []).map((id) => visible.find((c) => c.instanceId === id)).filter((c): c is VisibleCardView => !!c);
  return (
    <div className="targeting-banner" role="status">
      <span>
        Tu peux lancer <strong>{cardName(view, card)}</strong> sans payer son coût, maintenant ou jamais.
      </span>
      {item?.onClick && <button className="primary" onClick={() => void item.onClick!()}>Lancer {cardName(view, card)}</button>}
      {others.map((other) => {
        const first = playItems(view, other).find((i) => !i.separator);
        return first?.onClick ? <button key={other.instanceId} onClick={() => void first.onClick!()}>Lancer d'abord {cardName(view, other)}</button> : null;
      })}
      <button onClick={() => void act({ type: "declineCast", cardId: pending.cardId })}>Ne pas la lancer</button>
    </div>
  );
}

/** Psychic Paper : en s'attachant, l'Équipement fait choisir un nom de carte de créature et un type de créature à son contrôleur. */
function NameTypeBanner(props: { view: GameView }) {
  const { view } = props;
  const pending = view.nameTypeChoice;
  if (!pending) return null;
  const card = Object.values(view.players).flatMap((p) => p.zones.battlefield).find((c): c is VisibleCardView => !c.hidden && c.instanceId === pending.cardId);
  const name = card ? cardName(view, card) : "l'Équipement";
  if (pending.playerId !== view.viewerId) {
    return (
      <div className="targeting-banner" role="status">
        <span>{view.players[pending.playerId]?.name} choisit un nom et un type de créature ({name}).</span>
      </div>
    );
  }
  const choose = async () => {
    const chosen = await ui.ask("Nom d'une carte de créature (en anglais, tel qu'imprimé)", "");
    if (!chosen?.trim()) return;
    const type = await ui.askChoice("Type de créature choisi", CREATURE_TYPES.map((t) => ({ value: t })), "Human");
    if (!type) return;
    void act({ type: "chooseNameType", cardId: pending.cardId, name: chosen.trim(), creatureType: type });
  };
  return (
    <div className="targeting-banner" role="status" data-testid="name-type-banner">
      <span>
        <strong>{name}</strong> s'attache : choisis un nom de carte de créature et un type de créature.
      </span>
      <button className="primary" onClick={() => void choose()}>Choisir le nom et le type</button>
    </div>
  );
}

export function Table() {
  const s = useSession();
  const view = s.view!;
  const me = view.viewerId;
  const [zoneViewer, setZoneViewer] = useState<ZoneTarget | null>(null);
  const [tokens, setTokens] = useState(false);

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
    <div className={`table ${targeting ? "targeting" : ""}`}>
      <div className="table-main" data-testid="table">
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
          <TurnBand view={view} />
          <PlayerArea view={view} playerId={me} onOpenZone={setZoneViewer} combat={combatUi} />
          <CenterStack view={view} />
        </div>
        <Hand view={view} />
        <CombatPanel view={view} isActive={isActive} combat={combatUi} />
        <DamageSplitPanel view={view} />
        <PhaseBar view={view} isActive={drivesTurn} />
        <Toolbar view={view} isActive={drivesTurn} onTokens={() => setTokens(true)} />
      </div>

      <aside className="sidebar">
        <Preview view={view} />
        <SharedZones view={view} />
        <Log view={view} />
        <div className="sidebar-chat">
          <Chat />
        </div>
      </aside>

      {winners && (
        <div className="outcome">
          {winners.length === 0
            ? "Tous les joueurs sont éliminés : égalité."
            : `Victoire de ${winners.map((id) => view.players[id]!.name).join(" et ")} !`}
        </div>
      )}
      {zoneViewer && <ZoneViewer view={view} target={zoneViewer} onClose={() => setZoneViewer(null)} />}
      {tokens && <TokenPicker onClose={() => setTokens(false)} />}
      <TurnClock view={view} />
      <CardZoom view={view} />
      <Overlays />
    </div>
    </StackTargetsProvider>
  );
}

/**
 * Chrono de réflexion (option de la partie) : une pastille flottante, qui ne touche pas à la mise en
 * page. Elle prévient quand il reste peu de temps ; c'est l'hôte qui décide de l'échéance.
 */
function TurnClock(props: { view: GameView }) {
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

function PlayerArea(props: {
  view: GameView;
  playerId: PlayerId;
  compact?: boolean;
  onOpenZone: (t: ZoneTarget) => void;
  combat: CombatUi;
}) {
  const { view, playerId } = props;
  const p = view.players[playerId]!;
  const isMe = playerId === view.viewerId;
  const manual = !view.settings.autoOnly;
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
  const eliminated = view.outcome.eliminated[playerId];
  const size = props.compact ? "tiny" : "small";
  const { targeting } = useUi();
  const stackTargets = useStackTargets();
  const playerTarget = targeting?.specs[targeting.chosen.length]?.player && !p.hasConceded;

  // Une Aura ou un Équipement s'affiche sur la carte hôte, même si celle-ci est
  // à un autre joueur (Pacifisme posé sur une créature adverse).
  const allBattlefield = view.turnOrder.flatMap((pid) => view.players[pid]?.zones.battlefield ?? []);
  const onBattlefield = new Set(allBattlefield.map((c) => c.instanceId).filter(Boolean));
  const battlefield = p.zones.battlefield.filter((c) => !c.attachedTo || !onBattlefield.has(c.attachedTo));
  const attachmentsOf = (id: string | null) => (id ? allBattlefield.filter((c) => c.attachedTo === id) : []);
  const creatures = battlefield.filter((c) => battlefieldRow(view, c) === "creatures");
  const others = battlefield.filter((c) => battlefieldRow(view, c) === "others");
  const lands = battlefield.filter((c) => battlefieldRow(view, c) === "lands");

  const renderCard = (c: CardView) => (
    <Card
      key={c.instanceId ?? Math.random()}
      view={view}
      card={c}
      size={size}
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

  return (
    <section
      className={`player-area ${props.compact ? "compact" : "mine"} ${active ? "active" : ""} ${eliminated ? "eliminated" : ""}`}
    >
      <header className={`player-header ${stackTargets.players.has(playerId) ? "stack-targeted" : ""}`} data-player-id={playerId}>
        <strong className="player-name">{p.name}</strong>
        {playerTarget && (
          <button className="primary small" onClick={() => ui.pickTarget({ kind: "player", id: playerId })}>
            Cibler
          </button>
        )}
        {active && <span className="badge badge-turn">son tour · {STEP_LABELS[view.turn.step]}</span>}
        {priority && <span className="badge badge-priority">priorité</span>}
        {view.turnControl?.controlledId === playerId && (
          <span className="badge badge-warn" title="Un effet comme Mindslaver : le contrôleur prend toutes les décisions de ce joueur pendant ce tour, avec ses cartes et ses ressources.">
            tour contrôlé par {view.players[view.turnControl.controllerId]?.name ?? "un joueur"}
          </span>
        )}
        <PlayerTags view={view} playerId={playerId} />
        {eliminated && <span className="badge badge-warn">éliminé ({eliminated})</span>}
        {view.monarch === playerId && !manual ? (
          <span className="badge badge-ok" title="Monarque : pioche une carte au début de son étape de fin.">
            ♛ monarque
          </span>
        ) : view.monarch === playerId ? (
          <button
            className="badge badge-ok"
            title="Monarque : pioche une carte au début de son étape de fin. Une créature qui lui inflige des blessures de combat donne le titre à son contrôleur. (Cliquer : plus de monarque)"
            onClick={() => void act({ type: "setMonarch", playerId: null })}
          >
            ♛ monarque
          </button>
        ) : (
          isMe && manual && (
            <button className="link small" title="Devenir le monarque (effet que le moteur ne gère pas)" onClick={() => void act({ type: "setMonarch", playerId })}>
              ♛
            </button>
          )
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
          onChange={manual ? (delta) => void act({ type: "adjustLife", playerId, delta }) : undefined}
        />
        <Stepper
          label="Poison"
          value={p.poison}
          onChange={manual ? (delta) => void act({ type: "adjustPoison", playerId, delta }) : undefined}
        />
        {!isMe && (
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
            onChange={manual ? (delta) => void act({ type: "adjustPlayerCounter", playerId, kind, delta }) : undefined}
          />
        ))}
        {p.assistOffer && p.assistOffer.turn === view.turn.number && (
          <span className="badge badge-ok" title="Aide (assist) : cet autre joueur paiera une part du coût générique de son prochain sort avec l'aide.">
            aide de {view.players[p.assistOffer.from]?.name} : {"{"}{p.assistOffer.amount}{"}"}
          </span>
        )}
        {!isMe && view.settings.enforceRules && (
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
        {isMe && manual && (
          <button
            className="link small"
            onClick={async () => {
              const kind = await ui.askChoice("Marqueur de joueur", PLAYER_COUNTER_KINDS.map((k) => ({ value: k, label: counterLabel(k) })), "energy");
              if (kind) void act({ type: "adjustPlayerCounter", playerId, kind, delta: 1 });
            }}
          >
            + marqueur
          </button>
        )}
      </header>

      <CommanderDamage view={view} playerId={playerId} />

      <div className="player-body">
        <div className="side-zones">
          <div
            className={`pile ${libraryDrop.className}`}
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
            <span className="pile-label">Bibliothèque {p.zones.library.length}</span>
          </div>
          {isMe && p.zones.library.some((c) => !c.hidden) && (
            <button data-testid="cartes-connues" className="link small" onClick={() => props.onOpenZone({ zone: "library", playerId })}>
              Cartes connues
            </button>
          )}
          <Pile
            view={view}
            cards={p.zones.graveyard}
            label="Cimetière"
            drop={graveDrop}
            onOpen={() => props.onOpenZone({ zone: "graveyard", playerId })}
          />
          <Pile
            view={view}
            cards={p.zones.exile}
            label="Exil"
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

        <div className={`command-zone ${commandDrop.className}`} {...commandDrop.handlers}>
          <span className="zone-label">Commandement</span>
          {p.zones.command.map((c) => (
            <div key={c.instanceId} className="command-card">
              {renderCard(c)}
              {!c.hidden && (c as VisibleCardView).isCommander && (
                <span className="tax">taxe {2 * (p.commanderCasts[c.instanceId!] ?? 0)}</span>
              )}
            </div>
          ))}
        </div>

        <div className={`battlefield ${battlefieldDrop.className}`} {...battlefieldDrop.handlers}>
          <div className="battlefield-row creatures" title="Créatures">
            {creatures.map(renderCard)}
          </div>
          <div className="battlefield-row others" title="Artefacts, enchantements, planeswalkers…">
            {others.map(renderCard)}
          </div>
          <div className="battlefield-row lands" title="Terrains">
            {lands.map(renderCard)}
          </div>
          {battlefield.length === 0 && <span className="zone-label">Champ de bataille</span>}
        </div>
      </div>
    </section>
  );
}

function PlayerTags(props: { view: GameView; playerId: PlayerId }) {
  const { view, playerId } = props;
  const tags: string[] = [];
  if (view.archenemyId === playerId) tags.push("archenemy");
  const mode = view.settings.mode;
  if (mode === "teams" || mode === "twoHeadedGiant" || mode === "archenemy") {
    const index = view.teams.findIndex((t) => t.includes(playerId));
    if (mode !== "archenemy") tags.push(`équipe ${index + 1}`);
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
  const manual = !view.settings.autoOnly;
  const shown = MANA_TYPES.filter((m) => isMe || pool[m] > 0);
  if (shown.length === 0) return null;
  return (
    <span className="mana-pool" title={isMe && manual ? "Réserve de mana : clic pour ajouter, clic droit pour dépenser" : "Réserve de mana"}>
      {shown.map((m) => (
        <button
          key={m}
          className={`mana ${pool[m] > 0 ? "has" : ""}`}
          disabled={!isMe || !manual}
          aria-label={`Mana ${MANA_LABELS[m]} : ${pool[m]}`}
          onClick={(e) => void act({ type: "adjustMana", mana: m, delta: e.shiftKey ? 5 : 1 })}
          onContextMenu={(e) => {
            e.preventDefault();
            if (pool[m] > 0) void act({ type: "adjustMana", mana: m, delta: -1 });
          }}
        >
          <img src={manaSymbolUrl(m)} alt={m} />
          {pool[m] > 0 && <span className="mana-count">{pool[m]}</span>}
        </button>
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

/** Blessures reçues de chaque commandant adverse. */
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
        return (
          <span
            key={c.instanceId}
            className={`cmd-chip ${dmg >= view.settings.commanderDamageLimit ? "lethal" : ""}`}
            title={`Blessures de ${cardName(view, c)}`}
          >
            <button
              onClick={() =>
                void act({ type: "adjustCommanderDamage", playerId, commanderId: c.instanceId, delta: -1 })
              }
            >
              −
            </button>
            {name} {dmg}
            <button
              onClick={() => void act({ type: "adjustCommanderDamage", playerId, commanderId: c.instanceId, delta: 1 })}
            >
              +
            </button>
          </span>
        );
      })}
    </div>
  );
}

function Pile(props: {
  view: GameView;
  cards: CardView[];
  label: string;
  /** Sans `drop` : on ne peut rien y déposer (zone hors phase). */
  drop?: ReturnType<typeof useDrop>;
  onOpen: () => void;
}) {
  const top = props.cards.at(-1);
  const img = top ? cardImage(props.view, top, "small") : null;
  return (
    <div
      className={`pile ${props.drop?.className ?? ""}`}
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
function OpeningHandPanel(props: { view: GameView }) {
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
              <button className="primary" onClick={() => void act({ type: "keepHand" })}>
                Garder ({handSize} {handSize > 1 ? "cartes" : "carte"})
              </button>
              <button onClick={() => void act({ type: "mulligan" })}>Mulligan</button>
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

function Hand(props: { view: GameView }) {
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
    <div className={`hand ${drop.className}`} {...drop.handlers}>
      {toBottom > 0 ? (
        <div className="mulligan-bar">
          <span>
            Mulligan : clique sur {cardsWord} à mettre au-dessous de ta bibliothèque ({chosen.length}/{toBottom}).
          </span>
          <button
            className="primary"
            disabled={chosen.length !== toBottom}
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
            disabled={chosen.length !== toDiscard}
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

/** Dernier événement public du journal (pile ou face, dé, vote), gardé quelques secondes au centre de la table. */
function useTableEvent(view: GameView): (TableEvent & { key: number }) | null {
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

/**
 * Bande centrale, entre les adversaires et soi : à qui est le tour, l'étape en
 * cours et la phase (pastilles), et qui a la priorité. Information publique :
 * rien ici ne dépend de la main d'un joueur.
 */
function TurnBand(props: { view: GameView }) {
  const { view } = props;
  const active = view.players[view.turn.activePlayerId];
  const mine = view.turn.activePlayerId === view.viewerId;
  const holder = view.priority && !view.outcome.winners ? view.players[view.priority.playerId] : undefined;
  const currentPhase = TURN_PHASES.find((p) => p.steps.includes(view.turn.step));
  const phaseIndex = TURN_PHASES.findIndex((p) => p === currentPhase);
  const event = useTableEvent(view);
  return (
    <div className={`turn-band ${mine ? "mine" : ""}`} role="status" aria-label="Étape en cours">
      <span className="turn-band-owner">
        {mine ? "Ton tour" : `Tour de ${active?.name ?? "?"}`}
        <small> · n°{view.turn.number}</small>
        {view.dayNight && (
          <small
            className="dayNight-chip"
            title={
              view.dayNight === "day"
                ? "Jour (règle 726). Au début de l'étape de relevage, il devient nuit si le joueur actif précédent n'a lancé aucun sort pendant son propre tour."
                : "Nuit (règle 726). Au début de l'étape de relevage, il devient jour si le joueur actif précédent a lancé au moins deux sorts pendant son propre tour."
            }
          >
            {" "}
            · {view.dayNight === "day" ? "☀ jour" : "☾ nuit"}
          </small>
        )}
      </span>
      <span className="turn-band-center">
        <span className="turn-band-step">{STEP_LABELS[view.turn.step]}</span>
        <span className="turn-band-dots" aria-hidden="true">
        {TURN_PHASES.map((phase, i) => (
          <span key={phase.label} className={`turn-band-dot ${i < phaseIndex ? "past" : i === phaseIndex ? "current" : ""}`} title={phase.label} />
        ))}
        </span>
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
 * Les phases et étapes du tour. Le joueur actif clique sur une étape plus loin
 * pour y aller directement (les étapes traversées ont lieu quand même).
 */
function PhaseBar(props: { view: GameView; isActive: boolean }) {
  const { view, isActive } = props;
  const current = view.turn.step;
  const order = TURN_PHASES.flatMap((p) => p.steps);
  const currentIndex = order.indexOf(current);
  const stackEmpty = view.stack.length === 0;
  const myPriority = hasPriority(view, view.viewerId);
  // Personne n'attend de réponse : le joueur actif peut avancer.
  const free = stackEmpty && view.priority === null;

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
    <div className="phase-bar" aria-label="Étapes du tour">
      {TURN_PHASES.map((phase) => (
        <div key={phase.label} className="phase">
          {phase.steps.length > 1 && <span className="phase-label">{phase.label}</span>}
          <div className="phase-steps">
            {phase.steps.map((step) => {
              const index = order.indexOf(step);
              const state = index < currentIndex ? "past" : index === currentIndex ? "current" : "future";
              // Pas de priorité pendant le dégagement : on ne peut pas s'y arrêter.
              const reachable = isActive && free && state === "future" && step !== "untap";
              return (
                <button
                  key={step}
                  className={`phase-step ${state}`}
                  disabled={!reachable}
                  title={reachable ? `Aller à : ${STEP_LABELS[step]}` : undefined}
                  onClick={() => void act({ type: "nextStep", to: step })}
                >
                  {STEP_LABELS[step]}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Les étapes du tour des autres où le joueur s'arrête pour pouvoir répondre.
 * On s'arrête à ces étapes même sans rien à jouer : les autres ne peuvent
 * rien deviner de ta main.
 */
function StopsMenu(props: { view: GameView }) {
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

function Toolbar(props: { view: GameView; isActive: boolean; onTokens: () => void }) {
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
      {view.settings.enforceRules && <StopsMenu view={view} />}
      {!view.settings.autoOnly && (
        <>
          <button onClick={() => void act({ type: "untapAll" })}>Tout dégager</button>
          <button onClick={() => void act({ type: "draw", count: 1 })}>Piocher</button>
        </>
      )}
      {/* Après les mains de départ, le mulligan ne reste que sans règles imposées (contournement). */}
      {!choosing && !view.settings.enforceRules && !view.settings.autoOnly && (
        <button
          onClick={() => {
            if (confirm("Prendre un mulligan ? Ta main repart dans la bibliothèque.")) void act({ type: "mulligan" });
          }}
        >
          Mulligan{me.mulligans > 0 ? ` (${me.mulligans})` : ""}
        </button>
      )}
      {!view.settings.autoOnly && <button onClick={props.onTokens}>Jeton…</button>}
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

function Preview(props: { view: GameView }) {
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

function SharedZones(props: { view: GameView }) {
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

/** Écart entre deux objets de la pile, réduit quand la pile grandit pour qu'elle reste à l'écran. */
function stackOffset(count: number): number {
  return count <= 6 ? 26 : Math.max(10, Math.floor(156 / (count - 1)));
}

/**
 * La pile, au centre de la table : chaque sort lancé ou capacité activée y arrive par-dessus
 * le précédent (le dernier, en haut de la pile, est au premier plan), jusqu'à sa résolution.
 */
function CenterStack(props: { view: GameView }) {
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

function Log(props: { view: GameView }) {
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

const ZONE_TITLES: Partial<Record<Zone, string>> = {
  graveyard: "Cimetière",
  exile: "Exil",
  phasedOut: "Hors phase (traités comme s'ils n'existaient pas ; ils reviennent avant le dégagement de leur contrôleur)",
  library: "Cartes connues de la bibliothèque (dessus en premier)",
};

function ZoneViewer(props: { view: GameView; target: ZoneTarget; onClose: () => void }) {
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

function TokenPicker(props: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CardData[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(1);
  const search = async () => {
    if (!window.magic) return session.toast("La recherche de jetons n'est possible que dans l'appli Windows.");
    setBusy(true);
    try {
      setResults(await window.magic.searchCards(`t:token ${query}`));
    } catch (err) {
      session.toast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Créer un jeton" onClose={props.onClose} wide>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Ex. soldier, treasure, zombie"
        />
        <label className="inline">
          Nombre
          <input
            type="number"
            min={1}
            max={50}
            value={count}
            onChange={(e) => setCount(Math.max(1, Number(e.target.value) || 1))}
          />
        </label>
        <button className="primary" type="submit" disabled={busy}>
          {busy ? "Recherche…" : "Chercher"}
        </button>
      </form>
      {results && results.length === 0 && <p className="hint">Aucun jeton trouvé.</p>}
      <div className="zone-grid">
        {results?.slice(0, 60).map((t) => (
          <button
            key={t.id}
            className="token-choice"
            onClick={() => {
              void act({ type: "createToken", card: t, count });
              props.onClose();
            }}
            title={`${t.name} — ${t.typeLine}`}
          >
            {t.image ? <img src={t.image.small} alt={t.name} /> : <span>{t.name}</span>}
          </button>
        ))}
      </div>
    </Modal>
  );
}

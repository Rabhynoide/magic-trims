import { useEffect, useRef, useState } from "react";
import { areTeammates, etatDeCombat, protegeParTalisman, choisiesPourMot, isLegalTarget, creatureStats, hasKeyword, stateFromView, permanentMatches, spellMatches, timingBlockedIds, type GameAction, type TargetSpec, type CardView, type GameView, type PlayerId, type VisibleCardView, type Zone } from "@magic-trims/core";
import { Card, DRAG_TYPE } from "../../components/Card";
import { cardData, cardManaOptions, cardName } from "../../cards";
import { prioritySound } from "../../sound";
import { cardMenu, manaItems, playItems } from "../../menus";
import { session } from "../../session";
import { ui, type Targeting } from "../../ui-store";

export const act = session.act.bind(session);

export type ZoneTarget = { zone: Zone; playerId: PlayerId };

/** Joueurs adverses encore en lice, dans l'ordre du tour. */
export function opponents(view: GameView): PlayerId[] {
  return view.turnOrder.filter(
    (id) => !sameSide(view, view.turn.activePlayerId, id) && !view.outcome.eliminated[id] && !view.players[id]!.hasConceded,
  );
}

/** Planeswalkers et batailles que le joueur actif peut attaquer (cibles `perm:<id>` du panneau d'attaque). */
export function attackableCards(view: GameView): { key: string; defender: PlayerId; permanent: string; name: string }[] {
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
export function pendingBlockers(view: GameView): PlayerId[] {
  const combat = view.combat;
  if (!combat || view.turn.step !== "declareBlockers") return [];
  const side = (id: PlayerId) => (view.settings.sharedTurns ? (view.teams.find((t) => t.includes(id)) ?? [id]) : [id]);
  const attacked = new Set(Object.values(combat.attackers).flatMap(side));
  return [...attacked].filter((id) => !combat.blocksDeclared.includes(id) && !view.players[id]!.hasConceded);
}

/** Qui déclare les bloqueurs de ce défenseur : lui, ou le joueur qu'un effet désigne (Master Warcraft, Brutal Hordechief). */
export const declarantDe = (view: GameView, defenseur: PlayerId): PlayerId => view.blocagesDelegues?.[defenseur] ?? defenseur;

/** Le défenseur dont je dois déclarer les bloqueurs maintenant : moi d'abord, sinon un joueur dont je choisis les blocages. */
export function blocageAMoi(view: GameView): PlayerId | null {
  const siens = pendingBlockers(view).filter((d) => declarantDe(view, d) === view.viewerId);
  return siens.includes(view.viewerId) ? view.viewerId : (siens[0] ?? null);
}

/** Même joueur, ou coéquipiers qui jouent ensemble (tours partagés). */
export function sameSide(view: GameView, a: PlayerId, b: PlayerId): boolean {
  return a === b || (view.settings.sharedTurns && view.teams.some((t) => t.includes(a) && t.includes(b)));
}

/** Le joueur (ou son équipe) a la priorité. */
export function hasPriority(view: GameView, playerId: PlayerId): boolean {
  return view.priority !== null && sameSide(view, view.priority.playerId, playerId);
}

/** Rend une zone capable de recevoir une carte glissée. */
export function useDrop(target: ZoneTarget, view: GameView) {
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
        // Seul jouer une carte (main, commandement) reste possible : glisser ailleurs ne fait rien.
        const dropOnPlay = target.zone === "stack" || (target.zone === "battlefield" && target.playerId === view.viewerId);
        if ((card.zone === "hand" || card.zone === "command") && card.ownerId === view.viewerId && dropOnPlay) return playCard(e, view, card);
      },
    },
  };
}

export function findCard(view: GameView, id: string): CardView | undefined {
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
export function tapOrProduce(e: React.MouseEvent, view: GameView, card: CardView) {
  const id = card.instanceId!;
  if (card.zone === "command") return playCard(e, view, card);
  const options = card.tapped || card.controllerId !== view.viewerId ? [] : cardManaOptions(view, card);
  if (options.length === 1) return void act({ type: "tapForMana", cardId: id });
  if (options.length > 1) return ui.openMenu(e.clientX, e.clientY, manaItems(view, card));
}

/** Double-clic dans la main (ou sur son commandant) : jouer le terrain ou lancer le sort. */
/** La carte peut-elle être choisie comme cible ? (le moteur revérifie au lancement) */
export function canTargetCard(view: GameView, spec: TargetSpec, card: CardView, sourceId: string): boolean {
  const id = card.instanceId;
  // 115.5 : une capacité peut cibler le permanent qui la porte ; un choix de coût, lui, l'exclut sauf mention contraire.
  if (!id || (id === sourceId && !spec.allowSource && (spec.choice || card.zone !== "battlefield"))) return false;
  const data = card.hidden ? undefined : cardData(view, card);
  const typeLine =
    card.hidden || card.faceDown ? "Creature" : ((card as VisibleCardView).layered?.typeLine ?? data?.faces?.[(card as VisibleCardView).faceIndex]?.typeLine ?? data?.typeLine ?? "");
  if (card.zone === "battlefield") {
    if (!spec.permanent) return false;
    const g = stateFromView(view);
    const instance = g.cards[id];
    if (!spec.choice && (instance ? hasKeyword(g, instance, "Shroud") : (data?.keywords ?? []).includes("Shroud"))) return false;
    if (!spec.choice && (instance ? protegeParTalisman(g, instance, g.cards[sourceId]) : (data?.keywords ?? []).includes("Hexproof")) && !sameSide(view, card.controllerId, view.viewerId)) return false;
    return permanentMatches(
      {
        ...(instance && (spec.permanent.maxTotalPT !== undefined || spec.permanent.minPower !== undefined || spec.permanent.maxPower !== undefined || spec.permanent.minToughness !== undefined || spec.permanent.maxToughness !== undefined) ? creatureStats(g, instance) : {}),
        typeLine,
        changeling: !card.hidden && !card.faceDown && /^Changeling\b/m.test(data?.faces?.[(card as VisibleCardView).faceIndex]?.oracleText ?? data?.oracleText ?? ""),
        colors: card.hidden || card.faceDown ? [] : (data?.colors ?? []),
        controllerId: card.controllerId,
        controllerAlly: areTeammates(view, card.controllerId, view.viewerId),
        tapped: card.tapped,
        ...etatDeCombat(view.combat, id),
      },
      spec.permanent,
      view.viewerId,
    );
  }
  if (card.zone === "stack") {
    // Stifle, Disallow : une capacité activée ou déclenchée sur la pile.
    const ability = (card as VisibleCardView).ability;
    if (ability) return spec.triggeredAbility ? !ability.activated && card.controllerId === view.viewerId : !!spec.stackAbility && (ability.activated ? !!spec.stackAbility.activated : !!spec.stackAbility.triggered);
    // Red Elemental Blast : la couleur du sort se lit avec les règles du moteur (colorless, multicolored… de même).
    return Boolean(spec.spell) && spellMatches(typeLine, spec.spell!) && isLegalTarget(stateFromView(view), spec, { kind: "card", id }, view.viewerId, sourceId);
  }
  if (card.zone === "hand") return Boolean(spec.hand) && card.ownerId === view.viewerId;
  if (card.zone === "graveyard") return Boolean(spec.graveyard) && isLegalTarget(stateFromView(view), spec, { kind: "card", id }, view.viewerId, sourceId);
  // Clockspinning : « target permanent or suspended card » (une carte suspendue en exil).
  // Time Reaper : « target face-up card they own in exile ».
  if (card.zone === "exile") return Boolean(spec.suspended || spec.exiledOfEvent || spec.exiledWithSource || spec.exiledOfOpponent || spec.exiledFaceUp) && isLegalTarget(stateFromView(view), spec, { kind: "card", id }, view.viewerId, sourceId);
  return false;
}

/** Toutes les cartes visibles de la partie, par identifiant (pour la fenêtre de choix). */
export function visibleCards(view: GameView): Map<string, VisibleCardView> {
  const out = new Map<string, VisibleCardView>();
  const add = (c: CardView) => {
    if (!c.hidden && c.instanceId) out.set(c.instanceId, c);
  };
  for (const p of Object.values(view.players)) for (const zone of Object.values(p.zones)) zone.forEach(add);
  view.stack.forEach(add);
  return out;
}

/** Pendant le choix des cibles : les cartes qu'on peut cibler deviennent cliquables. */
export function targetProps(view: GameView, targeting: Targeting, card: CardView): Partial<Parameters<typeof Card>[0]> {
  const id = card.instanceId;
  const spec = targeting.specs[targeting.index];
  const selected = targeting.chosen.some((t) => t.kind === "card" && t.id === id);
  // 115.3 : un même objet ne se choisit pas deux fois pour un même mot « target » (ni pour un même coût).
  const pris = choisiesPourMot(targeting.specs, targeting.index, targeting.chosen).some((t) => t.kind === "card" && t.id === id);
  if (!id || !spec || (pris && spec.distinct) || !canTargetCard(view, spec, card, targeting.sourceId)) return { selected };
  return { selected, onSelect: () => ui.pickTarget({ kind: "card", id }) };
}

/**
 * Ce qu'un joueur est pendant un choix de cible : « ciblable » (cible légale d'après le moteur : défense talismanique,
 * linceul, protection, « adversaire ciblé »… comptés), « choisi » (déjà pris pour ce choix) ou « exclu ».
 * `null` hors d'un choix.
 */
export function cibleJoueur(view: GameView, targeting: Targeting | null, playerId: PlayerId): "ciblable" | "choisi" | "exclu" | null {
  const spec = targeting?.specs[targeting.index];
  if (!targeting || !spec) return null;
  const deja = (t: { kind: string; id: string }) => t.kind === "player" && t.id === playerId;
  const choisi = targeting.chosen.some(deja);
  // 115.3 : pas deux fois le même joueur pour un même mot « target » ; 700.2 (Balor) : un joueur différent par mode.
  const pris = (spec.distinct && choisiesPourMot(targeting.specs, targeting.index, targeting.chosen).some(deja)) || (spec.differentPlayers && choisi);
  if (spec.player && !pris && isLegalTarget(stateFromView(view), spec, { kind: "player", id: playerId }, view.viewerId, targeting.sourceId)) return "ciblable";
  return choisi ? "choisi" : "exclu";
}

/**
 * Carte que le moteur refuse maintenant pour une raison de timing : l'action nue, pour lire aussitôt son refus, au lieu
 * de demander d'abord un type de créature ou des cibles pour rien. `null` si la carte peut se jouer autrement (autre
 * face, lancer « comme si elle avait le flash »).
 */
function actionRefusee(view: GameView, card: CardView): GameAction | null {
  const id = card.instanceId;
  const data = cardData(view, card);
  if (!id || !data || (data.faces?.length ?? 1) > 1 || /as though (?:it|they) had flash/i.test(data.oracleText ?? "")) return null;
  if (!timingBlockedIds(view).has(id)) return null;
  return /\bLand\b/.test(data.typeLine) ? { type: "playLand", cardId: id } : { type: "castSpell", cardId: id };
}

export function playCard(e: React.MouseEvent, view: GameView, card: CardView) {
  if (card.ownerId !== view.viewerId) return;
  const items = playItems(view, card);
  const refus = items.length === 1 ? actionRefusee(view, card) : null;
  if (refus) return void act(refus);
  if (items.length === 1) return void items[0]!.onClick?.();
  if (items.length > 1) ui.openMenu(e.clientX, e.clientY, items);
}

export function openCardMenu(e: React.MouseEvent, view: GameView, card: CardView) {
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
export function usePrioritySound(view: GameView) {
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

/** Écart entre deux objets de la pile, réduit quand la pile grandit pour qu'elle reste à l'écran. */
export function stackOffset(count: number): number {
  return count <= 6 ? 26 : Math.max(10, Math.floor(156 / (count - 1)));
}

export const ZONE_TITLES: Partial<Record<Zone, string>> = {
  hand: "Main",
  graveyard: "Cimetière",
  exile: "Exil",
  command: "Zone de commandement",
  phasedOut: "Hors phase (traités comme s'ils n'existaient pas ; ils reviennent avant le dégagement de leur contrôleur)",
  library: "Cartes connues de la bibliothèque (dessus en premier)",
};

/** Une machination en marche : elle est dans la zone de commandement, mais ce n'est pas un commandant (904.8). */
export function estMachination(view: GameView, card: CardView): boolean {
  return !card.hidden && /\bScheme\b/.test(view.cardData[(card as VisibleCardView).cardId]?.typeLine ?? "");
}

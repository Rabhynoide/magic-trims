import { DETAINED, CANT_ACTIVATE } from "./text.js";
import { playersChoosingOpeningHand } from "./modes.js";
import { manaValueOfCost } from "./triggers.js";
import { grantedTo } from "./statics.js";
import { PUBLIC_ZONES, type CardInstance } from "./types.js";
import { ActionError, type Handler } from "./reducer-types.js";
import { assertCount, cardName, deName, drawCards, handSizeDiscards, log, names, plural, zoneFrom, zoneTo } from "./reducer-divers.js";
import { assertCanHandle, discardCard, getCard, getPlayer, isVisibleToAll, moveCardTo } from "./reducer-zones.js";
import { addRevealed, emit, shuffleLibrary } from "./reducer-instances.js";
import { activePlayers } from "./reducer-verification.js";
import { passTurn } from "./reducer-tour.js";
import { payLife, tapCard, untap } from "./reducer-permanents.js";
import { setRoomDoors, unlockCost } from "./reducer-sorts.js";
import { assertSorceryTiming, cardManaOptions, tapForMana } from "./reducer-mana.js";
import { payMana } from "./reducer-pile.js";

export const actions_partie: { [T in "draw" | "mulligan" | "bottomMulligan" | "keepHand" | "forceKeep" | "discardToHandSize" | "moveTopOfLibrary" | "lookAtLibraryTop" | "revealLibraryTop" | "moveCard" | "setTapped" | "unlockDoor" | "payLifeForMana" | "tapForMana"]: Handler<T> } = {

  draw(g, actor, { count }) {
    assertCount(count);
    drawCards(g, actor, count);
  },

  mulligan(g, actor) {
    const choosing = playersChoosingOpeningHand(g).length > 0;
    if (choosing && actor.handKept !== false) throw new ActionError("Tu as déjà gardé ta main.");
    if (!choosing) throw new ActionError("Le mulligan se fait seulement en début de partie.");
    for (const id of [...actor.zones.hand]) moveCardTo(g, id, "library", "top");
    shuffleLibrary(g, actor);
    for (let i = 0; i < 7 && actor.zones.library.length > 0; i++) {
      moveCardTo(g, actor.zones.library[0]!, "hand", "top");
    }
    actor.mulligans += 1;
    const toBottom = Math.min(
      actor.zones.hand.length,
      Math.max(0, actor.mulligans - (g.settings.freeFirstMulligan ? 1 : 0)),
    );
    actor.mulliganBottom = toBottom;
    log(
      g,
      actor.id,
      toBottom > 0
        ? `${actor.name} prend un mulligan et doit mettre ${plural(toBottom, "carte")} au-dessous de sa bibliothèque.`
        : `${actor.name} prend un mulligan gratuit.`,
    );
  },

  bottomMulligan(g, actor, { cardIds }) {
    const count = actor.mulliganBottom;
    if (count === 0) throw new ActionError("Tu n'as pas de cartes à mettre au-dessous après un mulligan.");
    if (new Set(cardIds).size !== cardIds.length || cardIds.length !== count) {
      throw new ActionError(`Choisis exactement ${plural(count, "carte")} de ta main.`);
    }
    for (const id of cardIds) {
      if (!actor.zones.hand.includes(id)) throw new ActionError("Choisis des cartes de ta main.");
    }
    for (const id of cardIds) moveCardTo(g, id, "library", "bottom");
    actor.mulliganBottom = 0;
    if (actor.handKept === false) actor.handKept = true;
    log(g, actor.id, `${actor.name} garde sa main et met ${plural(count, "carte")} au-dessous de sa bibliothèque.`);
  },

  keepHand(g, actor) {
    if (actor.handKept !== false) throw new ActionError("Tu as déjà gardé ta main.");
    if (actor.mulliganBottom > 0) {
      throw new ActionError(`Choisis d'abord ${plural(actor.mulliganBottom, "carte")} à mettre au-dessous de ta bibliothèque.`);
    }
    actor.handKept = true;
    log(g, actor.id, `${actor.name} garde sa main (${plural(actor.zones.hand.length, "carte")}).`);
  },

  forceKeep(g, actor, { playerId }) {
    const target = getPlayer(g, playerId);
    if (target.handKept !== false || target.hasConceded) throw new ActionError(`${target.name} a déjà gardé sa main.`);
    // Cartes à mettre au-dessous après un mulligan : les plus chères.
    const count = target.mulliganBottom;
    if (count > 0) {
      const bottom = [...target.zones.hand]
        .sort((a, b) => manaValueOfCost(g.cardData[g.cards[b]!.cardId]?.manaCost ?? "") - manaValueOfCost(g.cardData[g.cards[a]!.cardId]?.manaCost ?? ""))
        .slice(0, count);
      for (const id of bottom) moveCardTo(g, id, "library", "bottom");
      target.mulliganBottom = 0;
    }
    target.handKept = true;
    log(
      g,
      actor.id,
      `${actor.name} fait garder sa main à ${target.name} (${plural(target.zones.hand.length, "carte")}${count > 0 ? `, ${plural(count, "carte")} au-dessous de sa bibliothèque` : ""}).`,
    );
  },

  discardToHandSize(g, actor, { cardIds }) {
    const count = handSizeDiscards(g, actor.id);
    if (count === 0) throw new ActionError("Tu n'as pas de cartes à défausser pour la taille maximale de main.");
    if (new Set(cardIds).size !== cardIds.length || cardIds.length !== count) {
      throw new ActionError(`Choisis exactement ${plural(count, "carte")} de ta main à défausser.`);
    }
    for (const id of cardIds) {
      if (!actor.zones.hand.includes(id)) throw new ActionError("Choisis des cartes de ta main.");
    }
    for (const id of cardIds) discardCard(g, id);
    log(g, actor.id, `${actor.name} défausse ${plural(count, "carte")} (taille maximale de main).`);
    // Le joueur passait son tour : une fois tout le monde à 7 cartes, le tour suivant commence.
    if (activePlayers(g).every((p) => handSizeDiscards(g, p.id) === 0)) passTurn(g, actor);
  },

  moveTopOfLibrary(g, actor, { count, to, faceDown }) {
    assertCount(count);
    const moved: CardInstance[] = [];
    for (let i = 0; i < count && actor.zones.library.length > 0; i++) {
      moved.push(moveCardTo(g, actor.zones.library[0]!, to, "top", { faceDown }));
    }
    const visible = PUBLIC_ZONES.has(to) && !faceDown;
    const names = visible ? ` : ${moved.map((c) => cardName(g, c)).join(", ")}` : "";
    log(
      g,
      actor.id,
      `${actor.name} met ${plural(moved.length, "carte")} du dessus de sa bibliothèque ${zoneTo(to)}${names}.`,
    );
  },

  lookAtLibraryTop(g, actor, { count }) {
    assertCount(count);
    for (const id of actor.zones.library.slice(0, count)) {
      addRevealed(g, g.cards[id]!, [actor.id]);
    }
    log(g, actor.id, `${actor.name} regarde les ${count} cartes du dessus de sa bibliothèque.`);
  },

  revealLibraryTop(g, actor, { count }) {
    assertCount(count);
    const ids = actor.zones.library.slice(0, count);
    for (const id of ids) addRevealed(g, g.cards[id]!, g.turnOrder);
    log(
      g,
      actor.id,
      `${actor.name} révèle le dessus de sa bibliothèque : ${ids.map((id) => cardName(g, g.cards[id]!)).join(", ")}.`,
    );
  },

  moveCard(g, actor, { cardId, to, controllerId, position, tapped, faceDown, force }) {
    const card = getCard(g, cardId);
    assertCanHandle(g, actor, card);
    if (controllerId !== undefined) getPlayer(g, controllerId);
    const from = card.zone;
    if (
      !force &&
      (from === "hand" || from === "command") &&
      (to === "battlefield" || to === "stack")
    ) {
      throw new ActionError(
        "Joue cette carte avec un double-clic : le moteur vérifie le moment et paie le coût. Pour un effet qui la met directement en jeu, passe par son menu (clic droit).",
      );
    }
    const wasVisible = isVisibleToAll(card);
    const moved = moveCardTo(g, cardId, to, position ?? "top", { controllerId, tapped, faceDown });
    const nowVisible = g.cards[moved.instanceId] ? isVisibleToAll(moved) : PUBLIC_ZONES.has(to);
    const label = wasVisible || nowVisible ? cardName(g, moved) : "une carte";
    const owner = g.players[moved.ownerId]!;
    const whose = owner.id === actor.id ? "" : ` ${deName(owner.name)}`;
    log(g, actor.id, `${actor.name} déplace ${label}${whose} ${zoneFrom(from)} ${zoneTo(to)}.`);
  },

  setTapped(g, actor, { cardIds, tapped }) {
    const names: string[] = [];
    for (const id of cardIds) {
      const card = getCard(g, id);
      assertCanHandle(g, actor, card);
      if (card.zone !== "battlefield") throw new ActionError("Seuls les permanents s'engagent.");
      if (tapped) tapCard(g, card);
      else untap(g, card, { ignoreStun: true });
      names.push(cardName(g, card));
    }
    log(g, actor.id, `${actor.name} ${tapped ? "engage" : "dégage"} ${names.join(", ")}.`);
  },

  unlockDoor(g, actor, { cardId, door }) {
    const card = getCard(g, cardId);
    if (card.zone !== "battlefield" || card.controllerId !== actor.id) throw new ActionError("Seul le contrôleur d'une Salle déverrouille ses portes.");
    const price = unlockCost(g, card, door);
    if (!price) throw new ActionError("Cette porte n'est pas une porte verrouillée d'une Salle.");
    // 709.5e : action spéciale, quand on a la priorité, pile vide, pendant une phase principale de son tour.
    assertSorceryTiming(g, actor, "déverrouiller une porte");
    if (g.stack.length > 0) throw new ActionError("Tu ne peux déverrouiller une porte que si la pile est vide.");
    const base = g.cardData[card.originalCardId ?? card.cardId]!;
    const doorName = base.faces![door]!.name;
    payMana(g, actor, price.cost, 0, -price.reduction, card.instanceId, `déverrouiller ${doorName}`);
    const unlocked: [boolean, boolean] = [...(card.unlocked ?? [false, false])] as [boolean, boolean];
    const wasFull = unlocked[0] && unlocked[1];
    unlocked[door] = true;
    setRoomDoors(g, card, unlocked);
    log(g, actor.id, `${actor.name} déverrouille ${doorName}${price.reduction > 0 ? ` (coût réduit de {${price.reduction}})` : ""}.`);
    emit(g, { type: "doorUnlocked", playerId: actor.id, cardId: card.instanceId, door, full: !wasFull && unlocked[0] && unlocked[1] });
  },

  payLifeForMana(g, actor) {
    if (actor.lifeForMana !== g.turn.number) throw new ActionError("Aucun effet ne te permet de payer des PV pour du mana ce tour.");
    // 119.4 : on ne peut payer des PV qu'en en ayant assez.
    if (actor.life < 1) throw new ActionError("Tu n'as pas assez de points de vie.");
    payLife(g, actor, 1);
    actor.manaPool.C += 1;
    log(g, actor.id, `${actor.name} paie 1 PV et ajoute {C}.`);
  },

  tapForMana(g, actor, { cardId, choice }) {
    const card = getCard(g, cardId);
    assertCanHandle(g, actor, card);
    if (card.zone !== "battlefield") throw new ActionError("Seuls les permanents produisent du mana.");
    if (card.tapped) throw new ActionError(`${cardName(g, card)} est déjà engagé.`);
    const mute = grantedTo(g, card).keywords;
    if (mute.includes(DETAINED) || mute.includes(CANT_ACTIVATE)) throw new ActionError(`${cardName(g, card)} ne peut pas activer de capacité.`);
    const options = cardManaOptions(g, card);
    if (options.length === 0) {
      throw new ActionError(`Le moteur ne sait pas quel mana produit ${cardName(g, card)} : ajoute-le à la main.`);
    }
    if (options.length > 1 && choice === undefined) throw new ActionError("Choisis le mana à produire.");
    tapForMana(g, actor, card, choice ?? 0);
  }
};


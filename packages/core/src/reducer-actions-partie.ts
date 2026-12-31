import { avecCouleurChoisie, choisitSaCouleur } from "./couleur-du-commandant.js";
import { assertManaPermis } from "./declaration.js";
import { objetInterdit } from "./interdits-objet.js";
import { DETAINED, CANT_ACTIVATE } from "./text.js";
import { areTeammates, playersChoosingOpeningHand } from "./modes.js";
import { manaValueOfCost } from "./triggers.js";
import { activationRestriction, grantedTo, staticsOfData } from "./statics.js";
import type { StaticAbility } from "./statics-types.js";
import { addCounters } from "./reducer-marqueurs.js";
import { askReplacementChoice } from "./replacement.js";
import { editCard } from "./etat-copie.js";
import type { GameState, PlayerState } from "./types.js";
import { ActionError, type Handler } from "./reducer-types.js";
import { assertCount, cardName, handSizeDiscards, log, plural } from "./reducer-divers.js";
import { assertCanHandle, discardCard, getCard, getPlayer, moveCardTo } from "./reducer-zones.js";
import { addRevealed, announceReveal, emit, shuffleLibrary } from "./reducer-instances.js";
import { activePlayers } from "./reducer-verification.js";
import { passTurn } from "./reducer-tour.js";
import { payLife } from "./reducer-permanents.js";
import { changeDoor, roomBase, unlockCost } from "./reducer-sorts.js";
import { assertSorceryTiming, cardManaOptions, tapForMana } from "./reducer-mana.js";
import { payMana } from "./reducer-pile.js";

/**
 * 103.6, 103.6a : une fois toutes les mains gardées, le premier joueur puis chaque autre joueur dans l'ordre du tour peut mettre sur le
 * champ de bataille les cartes de sa main de départ qui le permettent (Leylines). Une question par carte (oui par défaut : bots, chrono).
 */
function openingHandActions(g: Parameters<Handler<"keepHand">>[0]): void {
  if (g.openingHandActionsDone || playersChoosingOpeningHand(g).length > 0) return;
  g.openingHandActionsDone = true;
  const order = g.turnOrder.slice(g.turnOrder.indexOf(g.turn.activePlayerId)).concat(g.turnOrder.slice(0, g.turnOrder.indexOf(g.turn.activePlayerId)));
  for (const pid of order) {
    const player = g.players[pid]!;
    if (player.hasConceded) continue;
    for (const id of [...player.zones.hand]) {
      const card = g.cards[id]!;
      // Chancellor of the Annex : révéler la carte de la main de départ (103.6) crée une capacité retardée contre le premier sort de chaque adversaire.
      const reveal = staticsOfData(g.cardData[card.cardId], 0).find((st): st is Extract<StaticAbility, { kind: "openingHandReveal" }> => st.kind === "openingHandReveal");
      if (reveal) {
        const nom = cardName(g, card);
        if (askReplacementChoice(pid, `Révéler ${nom} de ta main de départ ?`, [{ id: "yes", label: "Oui, la révéler" }, { id: "no", label: "Non" }], "yes") === "yes") {
          log(g, pid, `${player.name} révèle ${nom} de sa main de départ.`);
          for (const foe of g.turnOrder.filter((p) => p !== pid && !g.players[p]!.hasConceded && !areTeammates(g, p, pid))) {
            (g.delayedTriggers ??= []).push({ text: `Whenever an opponent casts a spell, counter that spell unless that player pays ${reveal.unlessMana}.`, sourceId: id, controllerId: pid, cardId: id, step: "event", playerId: pid, onlyPlayer: foe, forever: true });
          }
        }
        continue;
      }
      const entretien = staticsOfData(g.cardData[card.cardId], 0).find((st): st is Extract<StaticAbility, { kind: "openingHandUpkeep" }> => st.kind === "openingHandUpkeep");
      if (entretien) {
        const nom = cardName(g, card);
        if (askReplacementChoice(pid, `Révéler ${nom} de ta main de départ ?`, [{ id: "yes", label: "Oui, la révéler" }, { id: "no", label: "Non" }], "yes") === "yes") {
          log(g, pid, `${player.name} révèle ${nom} de sa main de départ.`);
          // « the first upkeep » : celui du premier joueur ; « your first upkeep » : le tien.
          (g.delayedTriggers ??= []).push({ text: `At the beginning of your upkeep, ${entretien.corps}.`, sourceId: id, controllerId: pid, cardId: id, step: "upkeep", playerId: entretien.tien ? pid : g.turn.activePlayerId });
        }
        continue;
      }
      const begin = staticsOfData(g.cardData[card.cardId], 0).find((st): st is Extract<StaticAbility, { kind: "openingHandBattlefield" }> => st.kind === "openingHandBattlefield");
      if (!begin) continue;
      // Gemstone Caverns : seulement si le joueur n'est pas le premier joueur.
      if (begin.notStarting && pid === g.turn.activePlayerId) continue;
      const name = cardName(g, card);
      if (askReplacementChoice(pid, `Commencer la partie avec ${name} sur le champ de bataille ?`, [{ id: "yes", label: "Oui" }, { id: "no", label: "Non, la garder en main" }], "yes") !== "yes") continue;
      moveCardTo(g, id, "battlefield", "top");
      log(g, pid, `${player.name} commence la partie avec ${name} sur le champ de bataille.`);
      if (begin.counter) addCounters(g, g.cards[id]!, begin.counter, 1);
      // « If you do, exile a card from your hand. » (le joueur choisit la carte, en secret).
      if (begin.exileFromHand && player.zones.hand.length > 0) {
        const hand = player.zones.hand.map((hid) => ({ id: hid, label: cardName(g, g.cards[hid]!) }));
        const pick = askReplacementChoice(pid, `${name} : choisis une carte de ta main à exiler`, hand, hand[0]!.id, true);
        moveCardTo(g, pick, "exile", "top");
        log(g, pid, `${player.name} exile une carte de sa main.`);
      }
    }
  }
  // 103.8, 503.1a : la partie commence à l'entretien du premier joueur ; ses capacités « at the beginning of … upkeep » se déclenchent une fois les mains gardées.
  if (g.turn.number === 1 && g.turn.step === "upkeep") {
    g.turn.upkeeps ??= 1;
    for (const p of activePlayers(g)) emit(g, { type: "step", step: "upkeep", playerId: p.id });
  }
}

const NOMS_COULEURS: Record<string, string> = { W: "Blanc", U: "Bleu", B: "Noir", R: "Rouge", G: "Vert" };

/** 903.4b : la couleur d'un commandant (Clara Oswald) que le deck n'impose pas, choisie par son joueur avant le début de la partie. */
function choisirCouleurDuCommandant(g: GameState, actor: PlayerState): void {
  for (const id of actor.zones.command) {
    const carte = g.cards[id]!;
    const data = g.cardData[carte.cardId];
    if (!carte.isCommander || !data || !choisitSaCouleur(data)) continue;
    const couleur = askReplacementChoice(actor.id, `${data.name} : quelle couleur choisis-tu avant le début de la partie ?`, Object.entries(NOMS_COULEURS).map(([k, label]) => ({ id: k, label })), "U");
    editCard(g, id).cardId = avecCouleurChoisie(g.cardData, data, couleur);
    log(g, actor.id, `${actor.name} choisit la couleur de ${data.name} : ${NOMS_COULEURS[couleur]!.toLowerCase()}.`);
  }
}

export const actions_partie: { [T in "mulligan" | "bottomMulligan" | "keepHand" | "forceKeep" | "discardToHandSize" | "lookAtLibraryTop" | "revealLibraryTop" | "unlockDoor" | "payLifeForMana" | "tapForMana"]: Handler<T> } = {

  mulligan(g, actor) {
    const choosing = playersChoosingOpeningHand(g).length > 0;
    if (choosing && actor.handKept !== false) throw new ActionError("Tu as déjà gardé ta main.");
    if (!choosing) throw new ActionError("Le mulligan se fait seulement en début de partie.");
    choisirCouleurDuCommandant(g, actor);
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
    openingHandActions(g);
  },

  keepHand(g, actor) {
    if (actor.handKept !== false) throw new ActionError("Tu as déjà gardé ta main.");
    if (actor.mulliganBottom > 0) {
      throw new ActionError(`Choisis d'abord ${plural(actor.mulliganBottom, "carte")} à mettre au-dessous de ta bibliothèque.`);
    }
    choisirCouleurDuCommandant(g, actor);
    actor.handKept = true;
    log(g, actor.id, `${actor.name} garde sa main (${plural(actor.zones.hand.length, "carte")}).`);
    openingHandActions(g);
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
    openingHandActions(g);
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
    for (const id of cardIds) discardCard(g, id, { cost: true });
    log(g, actor.id, `${actor.name} défausse ${plural(count, "carte")} (taille maximale de main).`);
    // Le joueur passait son tour : une fois tout le monde à 7 cartes, le tour suivant commence.
    if (activePlayers(g).every((p) => handSizeDiscards(g, p.id) === 0)) passTurn(g, actor);
  },

  lookAtLibraryTop(g, actor, { count }) {
    assertCount(count);
    for (const id of actor.zones.library.slice(0, count)) {
      addRevealed(g, g.cards[id]!, [actor.id]);
    }
    log(g, actor.id, `${actor.name} regarde ${count === 1 ? "la carte" : `les ${count} cartes`} du dessus de sa bibliothèque.`);
  },

  revealLibraryTop(g, actor, { count }) {
    assertCount(count);
    const ids = actor.zones.library.slice(0, count);
    for (const id of ids) addRevealed(g, g.cards[id]!, g.turnOrder);
    announceReveal(g, actor.id, ids);
    log(
      g,
      actor.id,
      `${actor.name} révèle le dessus de sa bibliothèque : ${ids.map((id) => cardName(g, g.cards[id]!)).join(", ")}.`,
    );
  },

  unlockDoor(g, actor, { cardId, door }) {
    const card = getCard(g, cardId);
    if (card.zone !== "battlefield" || card.controllerId !== actor.id) throw new ActionError("Seul le contrôleur d'une Salle déverrouille ses portes.");
    const price = unlockCost(g, card, door);
    if (!price) throw new ActionError("Cette porte n'est pas une porte verrouillée d'une Salle.");
    // 709.5e : action spéciale, quand on a la priorité, pile vide, pendant une phase principale de son tour.
    assertSorceryTiming(g, actor, "déverrouiller une porte");
    if (g.stack.length > 0) throw new ActionError("Tu ne peux déverrouiller une porte que si la pile est vide.");
    const base = g.cardData[roomBase(g, card)!]!;
    const doorName = base.faces![door]!.name;
    payMana(g, actor, price.cost, 0, -price.reduction, card.instanceId, `déverrouiller ${doorName}`, { typeLine: base.typeLine, oracleText: "", porte: true });
    log(g, actor.id, `${actor.name} déverrouille ${doorName}${price.reduction > 0 ? ` (coût réduit de {${price.reduction}})` : ""}.`);
    changeDoor(g, card, door, true, actor.id);
  },

  payLifeForMana(g, actor) {
    if (actor.lifeForMana !== g.turn.number) throw new ActionError("Aucun effet ne te permet de payer des PV pour du mana ce tour.");
    // 119.4 : on ne peut payer des PV qu'en en ayant assez.
    if (actor.life < 1) throw new ActionError("Tu n'as pas assez de points de vie.");
    assertManaPermis(g, actor);
    payLife(g, actor, 1);
    actor.manaPool.C += 1;
    log(g, actor.id, `${actor.name} paie 1 PV et ajoute {C}.`);
  },

  tapForMana(g, actor, { cardId, choice }) {
    const card = getCard(g, cardId);
    assertCanHandle(actor, card);
    if (card.zone !== "battlefield") throw new ActionError("Seuls les permanents produisent du mana.");
    if (card.tapped) throw new ActionError(`${cardName(g, card)} est déjà engagé.`);
    assertManaPermis(g, actor);
    const mute = grantedTo(g, card).keywords;
    if (mute.includes(DETAINED) || mute.includes(CANT_ACTIVATE) || objetInterdit(mute, "activerEngager")) throw new ActionError(`${cardName(g, card)} ne peut pas activer de capacité.`);
    const locked = activationRestriction(g, actor.id, card);
    if (locked) throw new ActionError(locked);
    const options = cardManaOptions(g, card);
    if (options.length === 0) {
      throw new ActionError(`Le moteur ne sait pas quel mana produit ${cardName(g, card)} : ajoute-le à la main.`);
    }
    if (options.length > 1 && choice === undefined) throw new ActionError("Choisis le mana à produire.");
    tapForMana(g, actor, card, choice ?? 0);
  }
};

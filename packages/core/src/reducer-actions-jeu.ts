import { enSeRetournant } from "./en-se-retournant.js";
import { consumeNextReductions, miracleCostFor } from "./statics.js";
import { terrainJoue } from "./reducer-variables.js";
import { premierDuTour } from "./reducer-instances.js";
import { assertPeutAgir } from "./declaration.js";
import { objetInterdit } from "./interdits-objet.js";
import { grantedTo } from "./statics.js";
import { editCardOf } from "./etat-copie.js";
import { isActivePlayer } from "./modes.js";
import { formatMana } from "./mana.js";
import { plotCostReduction, cantPlayLands, landsFromGraveyard, castRestriction, morphInfo, faceUpCost, suspendInfo, topPlayOption, graveyardPlayOption, landPlaysAllowed, entersUntappedChoice, entersTappedForRad, chooseTypeOf, chooseOptionsOf, foretellCostFor, plotCost, costReductions, applyColoredReductions, controls } from "./statics.js";
import { type CardInstance, type CastRecord } from "./types.js";
import { ActionError, type Handler } from "./reducer-types.js";
import { offerIgnoreMostPermanents, checkChosenType, payLife, sacrificePermanent } from "./reducer-permanents.js";
import { askReplacementChoice } from "./replacement.js";
import { discardedThisTurn, hasPlainMayhem } from "./statics-cout-mot-cle.js";
import { matchesPermanent } from "./effects-match.js";
import { parsePermanentFilter } from "./effects-filters.js";
import { discardCard, getCard, moveCardTo, getCardToEdit } from "./reducer-zones.js";
import { exilePermissionHolds } from "./reducer-sorts.js";
import { assertSorceryTiming, faceTypeLine } from "./reducer-mana.js";
import { cardName, consumeOneOf, log, plural, usePlayPermission } from "./reducer-divers.js";
import { addRevealed, emit } from "./reducer-instances.js";
import { noteManaSpentCasting, payMana, spellsCastThisTurn } from "./reducer-pile.js";
import { manaEnPlusChoisi } from "./reducer-mots-cles-cout.js";
import { addCounters } from "./reducer-marqueurs.js";

export const actions_jeu: { [T in "playLand" | "foretell" | "revealMiracle" | "offerAssist" | "plot" | "suspend" | "castMorph" | "turnFaceUp"]: Handler<T> } = {


  playLand(g, actor, { cardId, face, chosenType, untap }) {
    let card = getCard(g, cardId);
    // Kethis : un terrain qu'on peut jouer depuis son cimetière ce tour-ci.
    // Conduit of Worlds : tous ses terrains du cimetière.
    const fromGraveyard =
      card.zone === "graveyard" && card.ownerId === actor.id && ((exilePermissionHolds(g, card) && card.castPermission?.lands === true) || (landsFromGraveyard(g, actor.id)) || (discardedThisTurn(g, card, actor.id) && hasPlainMayhem(g.cardData[card.cardId], face ?? 0)));
    // Gix : un terrain exilé de la bibliothèque d'un adversaire, que l'on peut jouer.
    const fromExile = card.zone === "exile" && (card.castPermission?.caster ?? card.ownerId) === actor.id && card.castPermission?.lands === true && exilePermissionHolds(g, card);
    // Bolas's Citadel : un terrain du dessus de sa bibliothèque.
    const topPlay = topPlayOption(g, card, actor.id);
    const fromTop = !!topPlay;
    // The Eighth Doctor : un terrain historique de son cimetière, une fois pendant chacun de ses tours.
    const gyPlay = (card.zone === "graveyard" && !fromGraveyard) || (card.zone === "exile" && !fromExile) ? graveyardPlayOption(g, card, actor.id, face ?? 0) : null;
    const exilDonne = card.zone === "exile" && !!gyPlay;
    /** Coram : un terrain du cimetière d'un autre joueur. */
    const dAutrui = card.zone === "graveyard" && !!gyPlay && card.ownerId !== actor.id;
    if (!fromExile && !exilDonne && !dAutrui && (card.ownerId !== actor.id || (card.zone !== "hand" && !fromGraveyard && !fromTop && !gyPlay))) throw new ActionError("Joue un terrain de ta main.");
    const faceIndex = face ?? 0;
    if (!/\bLand\b/.test(faceTypeLine(g, card, faceIndex))) throw new ActionError(`${cardName(g, card)} n'est pas un terrain.`);
    assertSorceryTiming(g, actor, "jouer un terrain");
    if (actor.landsPlayed >= landPlaysAllowed(g, actor.id)) {
      throw new ActionError(actor.landsPlayed > 1 ? `Tu as déjà joué ${actor.landsPlayed} terrains ce tour.` : "Tu as déjà joué un terrain ce tour.");
    }
    offerIgnoreMostPermanents(g, actor.id, "land");
    if (cantPlayLands(g, actor.id, card.zone, card)) throw new ActionError("Un effet t'empêche de jouer des terrains.");
    const what = chooseTypeOf(g.cardData[card.cardId], faceIndex);
    const chosen = what ? checkChosenType(what, chosenType, chooseOptionsOf(g.cardData[card.cardId], faceIndex)) : undefined;
    card = editCardOf(g, card);
    if (chosen) card.chosenType = chosen;
    if (untap) {
      const offer = entersUntappedChoice(g, actor.id, card, faceIndex);
      if (!offer && entersTappedForRad(g.cardData[card.cardId], faceIndex)) {
        // Mariposa Military Base : le choix est de jouer le terrain engagé (et de recevoir la radiation).
      } else if (!offer) throw new ActionError(`${cardName(g, card)} n'a pas de choix pour arriver dégagé.`);
      else if (!offer.possible) throw new ActionError(offer.life ? `Pas assez de points de vie pour payer ${offer.life} PV.` : `Tu n'as pas de carte ${offer.reveal} à révéler.`);
    }
    card.faceIndex = faceIndex;
    // Le terrain est joué avant d'arriver : « joue Game Trail » précède « révèle Forest : Game Trail arrive dégagé ».
    log(g, actor.id, `${actor.name} joue ${cardName(g, card)}.`);
    const oneOf = card.castPermission?.oneOf;
    if (card.castPermission?.entersTapped || (fromExile && card.castPermission?.landsTapped)) card.entersTappedOnce = true;
    const zone = card.zone;
    const played = terrainJoue(cardId, () => moveCardTo(g, cardId, "battlefield", "top", { untapChoice: untap ?? false, ...(fromExile || exilDonne || dAutrui ? { controllerId: actor.id } : {}) }));
    consumeOneOf(g, oneOf, played.instanceId);
    actor.landsPlayed += 1;
    usePlayPermission(g, actor, played, topPlay, gyPlay, exilDonne);
    emit(g, { type: "landPlayed", playerId: actor.id, cardId: played.instanceId, zone, ...(fromExile || exilDonne ? { fromExile: true } : {}) });
  },

  foretell(g, actor, { cardId }) {
    const card = getCard(g, cardId);
    if (card.zone !== "hand" || card.ownerId !== actor.id) throw new ActionError("Présage : la carte doit être dans ta main.");
    const cost = foretellCostFor(g, actor.id, g.cardData[card.cardId]);
    if (!cost) throw new ActionError("Cette carte n'a pas le présage.");
    if (!isActivePlayer(g, actor.id)) throw new ActionError("Tu ne peux présager que pendant ton tour.");
    assertPeutAgir(g, actor);
    const gratuit = premierDuTour(g, "presage", actor.id) && controls(g, actor.id, "foretellPremierGratuit");
    payMana(g, actor, gratuit ? "{0}" : "{2}", 0, 0, card.instanceId, "présager", { typeLine: "", oracleText: "", presager: true });
    const exiled = moveCardTo(g, cardId, "exile", "top", { faceDown: true });
    exiled.castPermission = { free: false, turn: g.turn.number, foretell: cost, reason: "présage" };
    log(g, actor.id, `${actor.name} présage une carte (exilée face cachée).`);
    emit(g, { type: "action", action: "presage", playerId: actor.id, cardId: exiled.instanceId });
  },

  revealMiracle(g, actor, { cardId }) {
    const offer = actor.miracleOffer;
    const card = getCardToEdit(g, cardId);
    if (!offer || offer.cardId !== cardId || offer.turn !== g.turn.number || card.zone !== "hand" || card.ownerId !== actor.id) {
      throw new ActionError("Miracle : seule la première carte piochée ce tour se révèle, au moment de la pioche.");
    }
    delete actor.miracleOffer;
    card.revealedTo = [...g.turnOrder];
    // 702.94a : le coût est celui de la capacité qui se déclenche, même si le permanent qui la donnait part entre-temps (608.2h).
    const mana = miracleCostFor(g, card);
    if (mana) card.miracleCout = { turn: g.turn.number, mana };
    log(g, actor.id, `${actor.name} révèle ${cardName(g, card)} (miracle).`);
    emit(g, { type: "miracleRevealed", cardId });
  },

  offerAssist(g, actor, { playerId, amount }) {
    const target = g.players[playerId];
    if (!target || target.id === actor.id) throw new ActionError("Aide : choisis un autre joueur.");
    if (!Number.isInteger(amount) || amount < 0 || amount > 100) throw new ActionError("Montant d'aide invalide.");
    if (amount === 0) delete target.assistOffer;
    else target.assistOffer = { from: actor.id, amount, turn: g.turn.number };
    log(g, actor.id, amount === 0 ? `${actor.name} retire son aide à ${target.name}.` : `${actor.name} propose à ${target.name} de payer jusqu'à {${amount}} de son prochain sort avec l'aide (assist).`);
  },

  plot(g, actor, { cardId }) {
    const card = getCard(g, cardId);
    if (card.zone !== "hand" || card.ownerId !== actor.id) throw new ActionError("Complot : la carte doit être dans ta main.");
    const cost = plotCost(g.cardData[card.cardId]);
    if (!cost) throw new ActionError("Cette carte n'a pas le complot.");
    // Action spéciale (116.2k) : en rythme de rituel.
    assertSorceryTiming(g, actor, "comploter");
    payMana(g, actor, cost, 0, -plotCostReduction(g, actor.id), card.instanceId, "comploter");
    const name = cardName(g, card);
    const exiled = moveCardTo(g, cardId, "exile", "top");
    exiled.castPermission = { free: true, turn: g.turn.number, plotted: true, reason: "complot" };
    log(g, actor.id, `${actor.name} complote ${name} (exilée, à lancer gratuitement lors d'un prochain tour).`);
    emit(g, { type: "action", action: "complote", playerId: actor.id, cardId: exiled.instanceId });
  },

  suspend(g, actor, { cardId, x }) {
    const card = getCard(g, cardId);
    if (card.zone !== "hand" || card.ownerId !== actor.id) throw new ActionError("Suspension : la carte doit être dans ta main.");
    const data = g.cardData[card.cardId];
    const info = suspendInfo(data, card.faceIndex);
    if (!info) throw new ActionError("Cette carte n'a pas la suspension.");
    // Action spéciale (116.2f) : au moment où l'on pourrait lancer cette carte.
    const fast = /\bInstant\b/.test(data?.typeLine ?? "") || !!data?.keywords.includes("Flash");
    if (fast) {
      assertPeutAgir(g, actor);
    } else assertSorceryTiming(g, actor, "suspendre cette carte");
    const name = cardName(g, card);
    if (info.x && (!Number.isInteger(x) || x! < 1)) throw new ActionError("Suspension : choisis X (au moins 1).");
    const temps = info.x ? x! : info.count;
    payMana(g, actor, info.cost, info.x ? temps : 0, 0, card.instanceId, "suspendre", { typeLine: data?.typeLine ?? "", oracleText: data?.oracleText ?? "" });
    const exiled = moveCardTo(g, cardId, "exile", "top");
    exiled.counters["time"] = temps;
    exiled.suspended = true;
    log(g, actor.id, `${actor.name} suspend ${name} pour ${info.cost} (${info.x ? `X = ${temps}, ` : ""}${plural(temps, "marqueur de temps", "marqueurs de temps")}).`);
  },

  castMorph(g, actor, { cardId, payWith }) {
    const card = getCard(g, cardId);
    if (card.zone !== "hand" || card.ownerId !== actor.id) throw new ActionError("Face cachée : la carte doit être dans ta main.");
    const data = g.cardData[card.cardId];
    if (!morphInfo(data, card.faceIndex)) throw new ActionError("Cette carte n'a pas de morph.");
    // Un sort de créature face cachée : à la vitesse d'un rituel (702.37c).
    assertSorceryTiming(g, actor, "lancer ce sort");
    const castThisTurn = actor.spellsCast?.turn === g.turn.number ? actor.spellsCast.count : 0;
    offerIgnoreMostPermanents(g, actor.id, "Creature");
    const restriction = castRestriction(g, actor.id, "Creature", castThisTurn);
    if (restriction) throw new ActionError(restriction);
    if (actor.noMoreSpellsTurn === g.turn.number) throw new ActionError("Tu ne peux plus lancer de sort ce tour (Conduit of Worlds).");
    // Le sort face cachée est une créature sans nom ni couleur, de valeur de mana 0 ; il coûte {3}.
    const reductions = costReductions(g, actor.id, { typeLine: "Creature", colors: [], oracleText: "", faceDown: true });
    const baisse = -(reductions.generic + applyColoredReductions("{3}", reductions.colored).generic);
    // Chorus of the Conclave : le sort face cachée est un sort de créature (708.4).
    const enPlus = manaEnPlusChoisi(g, actor, card, { typeLine: "Creature", oracleText: "", colors: [], depuis: "hand" }, "{3}", 0, baisse, "Sort face cachée");
    const payment = payMana(g, actor, `{${3 + enPlus}}`, 0, baisse, card.instanceId, "lancer une carte face cachée", { typeLine: "Creature", oracleText: "" }, payWith, enPlus > 0);
    noteManaSpentCasting(g, actor, payment.spent.length);
    const stormCount = spellsCastThisTurn(g);
    actor.spellsCast = { turn: g.turn.number, count: castThisTurn + 1 };
    actor.castNames = [...(actor.castNames ?? []), ""];
    const cast = moveCardTo(g, cardId, "stack", "top", { controllerId: actor.id });
    // « The next (creature) spell you cast this turn costs … less » : ce sort face cachée la consomme (601.2f).
    consumeNextReductions(g, actor.id, { typeLine: "Creature", colors: [], faceDown: true });
    cast.stormCount = stormCount;
    cast.castFromHand = true;
    cast.faceDown = true;
    if (enPlus > 0) cast.enterExtraCounters = [{ kind: "+1/+1", n: enPlus }];
    cast.revealedTo = [actor.id];
    const record: CastRecord = { cardId: cast.instanceId, typeLine: "Creature", colors: [], manaValue: 0, fromHand: true, hasX: false };
    const history = actor.castHistory?.turn === g.turn.number ? actor.castHistory.spells : [];
    actor.castHistory = { turn: g.turn.number, spells: [...history, record] };
    emit(g, { type: "cast", playerId: actor.id, cardId: cast.instanceId, typeLine: "Creature", spell: record });
    const paid = payment.spent.length > 0 ? formatMana(payment.spent) : "";
    log(g, actor.id, `${actor.name} lance une carte face cachée (${morphInfo(data, card.faceIndex)!.disguise ? "déguisement" : "morph"}) ${paid ? `en payant ${paid}` : "sans payer de mana"}.`);
  },

  turnFaceUp(g, actor, { cardId, payWith, choice }) {
    let card = getCard(g, cardId);
    if (card.zone !== "battlefield" || !card.faceDown || card.controllerId !== actor.id) throw new ActionError("Choisis une de tes créatures face cachée.");
    if (objetInterdit(grantedTo(g, card).keywords, "retourner")) throw new ActionError("Cette créature ne peut pas être retournée face visible.");
    // Manifestée ou masquée (701.40a, 701.58a) : une carte de créature se retourne pour son coût de mana (sinon son coût de morph, s'il en a un).
    const info = faceUpCost(g.cardData[card.cardId], card);
    if (!info) throw new ActionError("Cette créature ne peut pas être retournée face visible en payant un coût de morph.");
    // Action spéciale (116.2b) : quand on a la priorité, sans utiliser la pile.
    assertPeutAgir(g, actor);
    // Coût de morph : une carte de la main à défausser ou à révéler, des PV, du mana.
    let chosen: CardInstance | undefined;
    if (info.discard || info.reveal) {
      chosen = choice ? g.cards[choice] : undefined;
      if (!chosen || chosen.zone !== "hand" || chosen.ownerId !== actor.id) throw new ActionError(info.discard ? "Choisis une carte de ta main à défausser." : "Choisis une carte de ta main à révéler.");
      if (info.reveal && !g.cardData[chosen.cardId]?.colors.includes(info.reveal)) throw new ActionError("La carte révélée n'a pas la bonne couleur.");
      if (info.discardType && !new RegExp(`—.*\\b${info.discardType}\\b`).test(g.cardData[chosen.cardId]?.typeLine ?? "")) throw new ActionError(`La carte à défausser doit être de type ${info.discardType}.`);
    }
    // Permanents à renvoyer ou à sacrifier : choisis un à un, tous avant de rien payer.
    const given: CardInstance[] = [];
    if (info.give) {
      const filter = parsePermanentFilter(info.give.filter)!;
      for (let i = 0; i < info.give.count; i++) {
        const options = actor.zones.battlefield.map((id) => g.cards[id]!).filter((c) => !given.includes(c) && !(info.give!.autre && c.instanceId === card.instanceId) && c.controllerId === actor.id && matchesPermanent(g, c, filter, actor.id));
        if (options.length < info.give.count - i) throw new ActionError("Tu n'as pas assez de permanents pour payer ce coût.");
        const pick = options.length === info.give.count - i ? options[0]!.instanceId : askReplacementChoice(actor.id, `Retourner face visible : choisis un permanent à ${info.give.action === "return" ? "renvoyer en main" : "sacrifier"}`, options.map((c) => ({ id: c.instanceId, label: cardName(g, c) })), options[0]!.instanceId);
        given.push(g.cards[pick]!);
      }
    }
    if (info.life > 0 && info.life > actor.life) throw new ActionError(`Tu n'as pas assez de points de vie (${info.life} à payer).`);
    if (info.mana) payMana(g, actor, info.mana, 0, 0, card.instanceId, "retourner face visible", undefined, payWith);
    if (info.life > 0) payLife(g, actor, info.life);
    if (chosen && info.discard) {
      const n = cardName(g, chosen);
      discardCard(g, chosen.instanceId, { cost: true });
      log(g, actor.id, `${actor.name} défausse ${n}.`);
    } else if (chosen) {
      addRevealed(g, chosen, g.turnOrder);
      log(g, actor.id, `${actor.name} révèle ${cardName(g, chosen)}.`);
    }
    for (const c of given) {
      log(g, actor.id, `${actor.name} ${info.give!.action === "return" ? "renvoie en main" : "sacrifie"} ${cardName(g, c)}.`);
      if (info.give!.action === "return") moveCardTo(g, c.instanceId, "hand", "top");
      else sacrificePermanent(g, g.cards[c.instanceId]!, true);
    }
    card = editCardOf(g, card);
    card.faceDown = false;
    delete card.faceDownAs;
    delete card.manifested;
    card.revealedTo = [...g.turnOrder];
    // Mégamorphe : un marqueur +1/+1 de plus (702.37b).
    if (info.mega) addCounters(g, card, "+1/+1", 1);
    log(g, actor.id, `${actor.name} retourne ${cardName(g, card)} face visible pour ${info.cost}${info.mega ? " (mégamorphe : un marqueur +1/+1)" : ""}.`);
    card.retourneFaceVisible = { turn: g.turn.number, moves: card.moves ?? 0 };
    card = enSeRetournant(g, card.instanceId);
    emit(g, { type: "turnedFaceUp", cardId: card.instanceId, controllerId: card.controllerId });
  }
};

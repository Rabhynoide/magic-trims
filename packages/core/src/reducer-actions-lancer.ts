import { assertPeutAgir } from "./declaration.js";
import type { CoutDonne } from "./statics-zones-de-jeu.js";
import { spellClassMatches, controls, staticsOf } from "./statics.js";
import { RE_CHANGELIN } from "./motifs-phrases.js";
import { editCardOf, liveCard } from "./etat-copie.js";
import { counterLabel } from "./counters.js";
import { nextRandom } from "./rng.js";
import { isActivePlayer, comptesDeJoueurs } from "./modes.js";
import { formatMana, parseManaCost } from "./mana.js";
import { thresholdValue, isLegalTarget, targetSetError, specAt, cibleDuMot, rangCible, rangerCibles, rangsValides, matchesPermanent, type AdditionalCost, spellEffectsOf, flattenModes, kickerEffects, type KickState, modesAtCast, modesCost, modesDuLanceur, modesSelonCout, modesTargeted, auraTarget, permanentLabel, printedAdditionalCost, printedOptionalCost } from "./effects.js";
import { parsePermanentFilter } from "./effects-filters.js";
import { colorsOfCost, manaValueOfCost, sagaChapters } from "./triggers.js";
import { coutSupplementaireEnX } from "./effects-helpers.js";
import { blitzDonne, reductionDeBlitz, kickerDonne, typeLineHasCreatureType, prochainSortConvient, hasReadAhead, spellTypeLineFor, everyCreatureTypeSpells, typesDonnesAuxSorts, cantGainLife, flashAllowed, selfFlashCost, castWhenError, castTimingRestriction, consumeFlashGrant, castRestriction, castZoneRestriction, castOnlyFromGraveyard, kickerInfo, topPlayOption, graveyardPlayOption, evokeOptions, type EvokeCost, chooseTypeOf, chooseOptionsOf, grantedAltCosts, sortOffert, grantedSpellKeywords, casualtyPower, keywordAltCost, warpCost, warpFromGraveyard, blitzParts, blitzFromGraveyard, mutateTarget, costReductions, selfCostColored, consumeNextReductions, applyColoredReductions, optionalLifeCosts, selfCostReduction, striveExtraCost } from "./statics.js";
import { askReplacementChoice } from "./replacement.js";
import { colorsOf, creatureStats, isCreature, objectInfo, sacrificedInfo } from "./combat.js";
import { noteFait } from "./statics-conditions-tour.js";
import { staticConditionHolds } from "./statics-conditions.js";
import { type CardInstance, type CastRecord, type PlayerState } from "./types.js";
import { ActionError, type Handler } from "./reducer-types.js";
import type { MoveRecord } from "./spell-exec/context.js";
import { defausseDeCout, discardCard, getCard, moveCardTo, getCardToEdit } from "./reducer-zones.js";
import { emitTargeted, emplacementsCibles, splitSecondSpell, targetName } from "./reducer-cibles.js";
import { bestowData, checkModes, controlsCommander, exilePermissionHolds, fusedData, prototypeData, splicedData, subtypesOf } from "./reducer-sorts.js";
import { cartesMaitriseEau, cartesPreuves, exigerChoixMaitriseEau, exilerPreuves, manaEnPlusChoisi, manaGenerique } from "./reducer-mots-cles-cout.js";
import { convokeCards, counterCostReduction, exileCostReduction, delveCards, escapeCards, graveyardCastOption, improviseCards, removeCounters, addCounters } from "./reducer-marqueurs.js";
import { applyCommanderManaRiders, cardName, consumeOneOf, log, usePlayPermission } from "./reducer-divers.js";
import { assertSorceryTiming, currentTypeLine, sorceryTimingNow } from "./reducer-mana.js";
import { TYPE_FR } from "./reducer-effets.js";
import { changeLife, opponentsOf } from "./reducer-degats.js";
import { emit } from "./reducer-instances.js";
import { offerIgnoreMostPermanents, checkChosenType, lifeLocked, erreurCibleParJoueur, payLifeCost, requiredTargets, sacrificeCost, spendEnergy, tapCard } from "./reducer-permanents.js";
import { verifierCoutAlternatif, payerCoutAlternatif } from "./reducer-cout-alternatif.js";
import { ALT_KEYWORD_FR, altKeywordCosts, altKeywordError, altKeywordFromGraveyard, isAltKeyword } from "./statics-cout-mot-cle.js";
import { NOTE_AU_LANCEMENT } from "./effects-types-effets-30.js";
import type { AltPart } from "./effects-types-sorts.js";
import { altPartChoix } from "./cout-alternatif-libelles.js";
import { raccordPossible, spliceCost } from "./raccord.js";
import { noteManaSpentCasting, payMana, spellsCastThisTurn } from "./reducer-pile.js";
import { ciblesDesAutres } from "./activation-choix.js";
import { poserReflexe } from "./declencheur-reflexe.js";

export const actions_lancer: { [T in "castSpell"]: Handler<T> } = {


  castSpell(g, actor, { cardId, face, x, targets, sacrifice, tapCost, altTap, flashTap, altPay, escalateTap, conspire, replicateTap, squadCards, discardCost, extraCosts, alternative, castAlt, chapter, evoke, evokeExile, lifeOpponent, topPayLife, grantedAlt, grantedBy, chosenType, protector, modes, improvise, delve, counterCost, exileCost, convoke, graveyardCast, grantedCost, escapeExile, kicked, kickCount, kickers, gift, payOptional, bargain, offering, casualty, payWith, splice, fuse, assist }) {
    const card = getCardToEdit(g, cardId);
    // 702.61a seconde scindée : aucun sort ne peut être lancé tant qu'un sort à seconde scindée est sur la pile.
    const split = splitSecondSpell(g);
    if (split) throw new ActionError(`Seconde scindée : tant que ${split} est sur la pile, aucun sort ne peut être lancé.`);
    const fromCommand = card.zone === "command" && card.isCommander;
    // Rebond, cascade : lancée depuis l'exil, avec la permission notée sur la carte.
    // Etali : la permission peut aller à un autre joueur que le propriétaire de la carte.
    const permitted = (card.castPermission?.caster ?? card.ownerId) === actor.id;
    // Chaos (702.187b), Ninja Teen : la carte se lance depuis le cimetière pour ce mot-clé, sans autre permission.
    const altGy = (isAltKeyword(castAlt) && altKeywordFromGraveyard(g, actor.id, card, face ?? 0, castAlt)) || (castAlt === "warp" && card.zone === "graveyard" && card.ownerId === actor.id && warpFromGraveyard(g.cardData[card.cardId], face ?? 0)) || (castAlt === "blitz" && card.zone === "graveyard" && card.ownerId === actor.id && blitzFromGraveyard(g.cardData[card.cardId], face ?? 0));
    const permission = !altGy && (card.zone === "exile" || card.zone === "graveyard" || (card.zone === "hand" && card.castPermission?.fromHand) || (card.zone === "library" && card.castPermission?.fromLibrary) || (card.zone === "command" && card.castPermission?.fromCommand)) && permitted && exilePermissionHolds(g, card) ? card.castPermission : undefined;
    // Rétrospective, perturbation, échappée : lancer sa carte depuis son cimetière pour un autre coût (702.34, 702.146, 702.138).
    const gyCast = graveyardCastOption(g, card, actor, graveyardCast, permission, grantedCost);
    // Bolas's Citadel, Realmwalker : un sort du dessus de sa bibliothèque.
    const topCast = card.zone === "library" ? topPlayOption(g, card, actor.id) : null;
    // The Eighth Doctor : un sort de permanent historique de son cimetière, une fois pendant chacun de ses tours.
    const gyPlay = (card.zone === "graveyard" || card.zone === "exile") && !permission && !gyCast && !altGy ? graveyardPlayOption(g, card, actor.id, face ?? 0) : null;
    /** Le prix que demande la permission (Falco Spara, Squee, Dubious Monarch) : coûts en plus, coût alternatif, taxe. */
    const prixDonne = topCast ? topCast.prix : gyPlay;
    if ((card.ownerId !== actor.id && !permission && !gyPlay) || (card.zone !== "hand" && !fromCommand && !permission && !gyCast && !topCast && !gyPlay && !altGy)) {
      if (castAlt === "mayhem") throw new ActionError(altKeywordError(g, actor.id, card, castAlt) ?? "Chaos : cette carte n'est pas dans ton cimetière.");
      // Une autorisation notée sur la carte mais plus valable (Conduit of Worlds : valable seulement à l'étape où elle a été donnée).
      const expired = card.castPermission;
      if ((card.zone === "exile" || card.zone === "graveyard") && expired && permitted && !expired.lands && !expired.foretell && !expired.plotted && !expired.lasting && !expired.untilNextTurnEnd && !expired.until && !expired.when && !expired.whileControls && !expired.untilNextEndStep && !expired.whileOnBattlefield) {
        const when = expired.step && expired.turn === g.turn.number && g.turn.step !== expired.step ? ` : elle ne valait que pendant l'étape « ${expired.step} »` : expired.turn !== g.turn.number ? " : elle ne valait que pour le tour où elle a été donnée" : "";
        throw new ActionError(`L'autorisation de lancer ${cardName(g, card)} (${expired.reason}) n'est plus valable${when}.`);
      }
      throw new ActionError("Lance un sort de ta main ou ton commandant depuis la zone de commandement.");
    }
    if ((permission?.free || permission?.foretell || permission?.energyForMv || permission?.lifeForMv) && (evoke || alternative)) throw new ActionError("Ce sort se lance sans payer son coût : pas d'évocation ni de coût alternatif.");
    if (gyCast && (evoke || alternative)) throw new ActionError("Ce sort se lance pour son coût de cimetière : pas d'évocation ni de coût alternatif.");
    // Aminatou's Augury : un sort par type de carte non-terrain ; un sort à plusieurs types en utilise un, au choix du joueur.
    if (permission?.typeQuota) {
      const used = g.typeQuotas?.[permission.typeQuota] ?? [];
      const typeLine = currentTypeLine(g, card);
      const free = ["Artifact", "Battle", "Creature", "Enchantment", "Instant", "Kindred", "Planeswalker", "Sorcery"].filter((t) => new RegExp(`\\b${t}\\b`).test(typeLine) && !used.includes(t));
      if (free.length === 0) throw new ActionError(`Un sort de chacun des types de ${cardName(g, card)} a déjà été lancé ainsi (${permission.reason}).`);
      const pick = free.length === 1 ? free[0]! : askReplacementChoice(actor.id, `${permission.reason} : quel type de carte ce sort utilise-t-il ?`, free.map((t) => ({ id: t, label: TYPE_FR[t.toLowerCase()] ?? t })), free[0]!);
      (g.typeQuotas ??= {})[permission.typeQuota] = [...used, pick];
    }
    // Précipitation, blitz, spectacle, déferlement : un seul coût alternatif à la fois (118.9a).
    let altCost: string | undefined;
    let altParts: AltPart[] = [];
    if (castAlt) {
      // Prototype (702.160) : d'autres caractéristiques, pas un coût alternatif ; il se combine avec « sans payer son coût ».
      if ((permission && !(castAlt === "prototype" && permission.free)) || gyCast || evoke || alternative) throw new ActionError("Un seul coût alternatif à la fois (118.9a).");
      const words = { dash: "précipitation (dash)", blitz: "blitz", spectacle: "spectacle", surge: "déferlement (surge)", mutate: "mutation", prototype: "prototype", emerge: "émergence (emerge)", prowl: "rôder (prowl)", bestow: "grâce (bestow)", warp: "distorsion (warp)", impending: "imminence (impending)", ...ALT_KEYWORD_FR } as const;
      if (isAltKeyword(castAlt)) {
        const costs = altKeywordCosts(g, actor.id, card, face ?? 0, castAlt);
        const chosenCost = costs[grantedCost && costs.length > 1 ? 1 : 0];
        altCost = chosenCost?.mana;
        altParts = chosenCost?.parts ?? [];
      } else {
        altCost = keywordAltCost(g.cardData[card.cardId], face ?? 0, castAlt) ?? undefined;
        // Henzie : un blitz donné, au prix du coût de mana ; à côté d'un blitz imprimé, le joueur choisit lequel il paie (`grantedCost`).
        const donnees = g.cardData[card.cardId];
        const moitie = donnees?.faces?.[face ?? 0];
        const donne = castAlt === "blitz" && (!altCost || grantedCost) ? blitzDonne(g, actor.id, spellTypeLineFor(g, actor.id, moitie?.typeLine ?? donnees?.typeLine ?? ""), moitie?.manaCost ?? donnees?.manaCost ?? "", x ?? 0) : null;
        // Distorsion (702.185a) : « Warp—{B}, Pay 2 life » : les autres coûts se paient avec le mana.
        if (donne) altCost = donne;
        else if (castAlt === "blitz") altParts = blitzParts(g.cardData[card.cardId]?.faces?.[face ?? 0]?.oracleText ?? g.cardData[card.cardId]?.oracleText ?? "");
        if (castAlt === "warp") altParts = warpCost(g.cardData[card.cardId]?.faces?.[face ?? 0]?.oracleText ?? g.cardData[card.cardId]?.oracleText ?? "")?.parts ?? [];
      }
      if (!altCost) throw new ActionError(`${cardName(g, card)} n'a pas de coût de ${words[castAlt]}.`);
      const blocked = isAltKeyword(castAlt) ? altKeywordError(g, actor.id, card, castAlt) : null;
      if (blocked) throw new ActionError(blocked);
      // Grâce (702.103b) : lancée comme une Aura avec « Enchant creature », sans être une créature (même coût de mana).
      if (castAlt === "bestow") {
        card.originalCardId = card.cardId;
        card.cardId = bestowData(g, card.cardId);
        card.bestowed = true;
      }
      // Spectacle (702.137a) : un adversaire a perdu des points de vie ce tour.
      if (castAlt === "spectacle" && !opponentsOf(g, actor.id).some((o) => o.lifeLost?.turn === g.turn.number && o.lifeLost.amount > 0)) {
        throw new ActionError("Spectacle : aucun adversaire n'a perdu de points de vie ce tour.");
      }
      // Rôder (702.76a) : une source de ce joueur partageant un type de créature avec le sort a infligé des blessures de combat à un joueur ce tour.
      if (castAlt === "prowl") {
        const dealt = actor.combatDamageTypes?.turn === g.turn.number ? actor.combatDamageTypes.types : [];
        const own = subtypesOf(g.cardData[card.cardId]?.faces?.[face ?? 0]?.typeLine ?? g.cardData[card.cardId]?.typeLine ?? "");
        const changeling = RE_CHANGELIN.test(g.cardData[card.cardId]?.oracleText ?? "");
        if (!dealt.some((t) => t === "*" || changeling || own.includes(t))) throw new ActionError("Rôder : aucune créature d'un type commun n'a infligé de blessures de combat à un joueur ce tour.");
      }
      // Déferlement (702.117a) : tu as déjà lancé un autre sort ce tour.
      if (castAlt === "surge" && !(actor.castHistory?.turn === g.turn.number && actor.castHistory.spells.length > 0)) {
        throw new ActionError("Déferlement : tu n'as pas encore lancé d'autre sort ce tour.");
      }
    }
    // Fusion (702.102a, c) : depuis la main, les deux moitiés à la fois ; coût total, effets de la moitié gauche puis de la droite (702.102d).
    if (fuse) {
      const both = g.cardData[card.cardId]?.faces;
      if (card.zone !== "hand" || face !== undefined || !both || both.length !== 2 || !both.every((f) => /^Fuse\b/m.test(f.oracleText ?? ""))) throw new ActionError("Seule une carte scindée avec la fusion se lance fusionnée, depuis ta main.");
      card.originalCardId = card.cardId;
      card.cardId = fusedData(g, card.cardId);
    }
    const faceIndex = permission?.castFace ?? gyCast?.face ?? face ?? 0;
    if (permission?.mvMax !== undefined) {
      const f = g.cardData[card.cardId]?.faces?.[faceIndex];
      const valeur = faceIndex > 0 && f?.manaCost ? manaValueOfCost(f.manaCost) : (g.cardData[card.cardId]?.manaValue ?? 0);
      if (valeur > permission.mvMax) throw new ActionError(`${permission.reason} : seulement un sort de valeur de mana ${permission.mvMax} ou moins.`);
    }
    if (permission?.nonCreature && /\bCreature\b/.test(g.cardData[card.cardId]?.faces?.[faceIndex]?.typeLine ?? g.cardData[card.cardId]?.typeLine ?? "")) throw new ActionError(`${permission.reason} : seulement un sort qui n'est pas une créature.`);
    const data = g.cardData[card.cardId]!;
    const faceData = data.faces?.[faceIndex];
    if ((face !== undefined || permission?.castFace !== undefined) && !faceData) throw new ActionError("Cette carte n'a pas cette face.");
    // Aventure (715.3d), sort préparé (722.3c) : la permission ne vaut que pour une face ; depuis l'exil, une Aventure ne se relance pas comme Aventure.
    if (permission?.castFace !== undefined && face !== undefined && face !== permission.castFace) {
      throw new ActionError(`Depuis l'exil (${permission.reason}), seule ${data.faces?.[permission.castFace]?.name ?? cardName(g, card)} peut être lancé(e).`);
    }
    // Secret Arcade : les sorts de permanent du joueur ont les types que ses permanents leur donnent (couche 4, sur la pile).
    const typeLine = spellTypeLineFor(g, actor.id, faceData?.typeLine ?? data.typeLine);
    if (/\bLand\b/.test(typeLine)) throw new ActionError("Un terrain se joue, il ne se lance pas.");
    // Après-coup (702.127a) : cette moitié ne se lance que depuis un cimetière.
    if (card.zone !== "graveyard" && /^Aftermath\b/m.test(faceData?.oracleText ?? "")) throw new ActionError("Cette moitié (après-coup) ne se lance que depuis ton cimetière.");
    const spellInfo = { typeLine, colors: data.colors, oracleText: faceData?.oracleText ?? data.oracleText };
    // Flash du sort lui-même (Asinine Antics : « if you pay {2} more »), puis donné par un permanent ou par un effet de ce tour.
    const selfFlash = card.zone === "hand" ? selfFlashCost(g, actor.id, card, faceIndex, x ?? 0, !!payOptional) : null;
    const otherFlash = /\bInstant\b/.test(typeLine) || data.keywords.includes("Flash") || !!topCast?.avec?.some((a) => a.quoi.flash) || (flashAllowed(g, actor.id, spellInfo)) || (grantedAlt === "free" && grantedAltCosts(g, actor.id, card, typeLine).some((o) => o.flash && (!grantedBy || o.source.instanceId === grantedBy)));
    // Offrande (702.48a) : sacrifier un permanent de la qualité voulue permet de lancer le sort à vitesse d'éphémère.
    const offeringQuality = offering ? /^([A-Za-z]+) offering\b/im.exec(faceData?.oracleText ?? data.oracleText)?.[1] : undefined;
    if (offering && !offeringQuality) throw new ActionError("Cette carte n'a pas l'offrande.");
    const fast = otherFlash || selfFlash !== null || !!offeringQuality;
    const offTiming = !!selfFlash && !otherFlash && !sorceryTimingNow(g, actor);
    const selfFlashExtra = offTiming ? selfFlash!.cost : "";
    // Teferi, Mage of Zhalfir / Dosan : les sorts d'un joueur ne se lancent qu'à vitesse de rituel, ou seulement pendant son tour.
    const timingRule = !permission?.ignoreTiming && g.pendingCast?.cardId !== cardId ? castTimingRestriction(g, actor.id) : null;
    if (timingRule === "ownTurn" && !isActivePlayer(g, actor.id)) throw new ActionError("Un permanent t'empêche de lancer des sorts en dehors de ton tour.");
    if (timingRule === "sorcery") assertSorceryTiming(g, actor, "lancer ce sort");
    if (g.pendingCast?.cardId === cardId) {
      // Lancé pendant la résolution de la capacité (608.2g) : pas de priorité à avoir.
    } else if (permission?.plotted) {
      // Complot (702.170d) : pendant sa phase principale, pile vide, même pour un éphémère.
      assertSorceryTiming(g, actor, "lancer une carte complotée");
    } else if (fast || permission?.ignoreTiming || castAlt === "sneak") {
      assertPeutAgir(g, actor);
    } else {
      assertSorceryTiming(g, actor, "lancer ce sort");
    }
    // 107.3b : sans payer le coût de mana, le {X} de ce coût vaut 0 ; un X annoncé pour un coût supplémentaire (Toxic Deluge, Skeletal Scrying) reste au choix.
    // 107.3b : X vaut 0 quand le coût payé (sans payer, ou un mot-clé à coût alternatif) n'en contient pas.
    const xValue = (permission?.free || permission?.lifeForMv || permission?.energyForMv || gyPlay?.vie || (permission?.altCost && !/\{X\}/.test(permission.altCost)) || grantedAlt || (isAltKeyword(castAlt) && altCost && !/\{X\}/.test(altCost))) && /\{X\}/.test(faceData?.manaCost ?? data.manaCost) ? 0 : (x ?? 0);
    if (!Number.isInteger(xValue) || xValue < 0 || xValue > 100) throw new ActionError("Valeur de X invalide.");
    const castThisTurn = actor.spellsCast?.turn === g.turn.number ? actor.spellsCast.count : 0;
    offerIgnoreMostPermanents(g, actor.id, typeLine);
    const restriction = castRestriction(g, actor.id, typeLine, castThisTurn, faceData?.name ?? data.name, {
      typeLine,
      colors: faceData ? colorsOfCost(faceData.manaCost) : data.colors,
      manaValue: (faceData ? manaValueOfCost(faceData.manaCost) : data.manaValue) + xValue * ((faceData?.manaCost ?? data.manaCost).match(/\{X\}/g)?.length ?? 0),
      name: faceData?.name ?? data.name,
      zone: card.zone,
      oracleText: faceData?.oracleText ?? data.oracleText,
    });
    if (restriction) throw new ActionError(restriction);
    if (card.zone !== "graveyard" && castOnlyFromGraveyard(g.cardData[card.cardId], faceIndex)) throw new ActionError(`${cardName(g, card)} ne se lance que depuis ton cimetière.`);
    const zoneBan = castZoneRestriction(g, card.zone, typeLine);
    if (zoneBan) throw new ActionError(zoneBan);
    if (actor.noMoreSpellsTurn === g.turn.number) throw new ActionError("Tu ne peux plus lancer de sort ce tour (Conduit of Worlds).");
    if (permission?.alone && castThisTurn > 0) throw new ActionError("Tu as déjà lancé un sort ce tour : impossible de lancer cette carte depuis ton cimetière.");
    // Raccord (702.47) : le texte des cartes raccordées s'ajoute au sort Arcane ; elles restent dans la main.
    // Un coût autre que du mana (Veil of Secrecy : renvoyer une créature bleue) se paie avec le sort, en cartes désignées à la fin de `altPay`.
    const spliceCosts: string[] = [];
    const spliceParts: AltPart[] = [];
    if (splice && splice.length > 0) {
      if (new Set(splice).size !== splice.length) throw new ActionError("Chaque carte ne se raccorde qu'une fois (702.47b).");
      const spliced = splice.map((id) => {
        const c = getCard(g, id);
        const cost = spliceCost(g.cardData[c.cardId]);
        if (c.zone !== "hand" || c.ownerId !== actor.id || c.instanceId === card.instanceId || !cost) throw new ActionError("Raccord : choisis des cartes de ta main avec le raccord (« Splice »).");
        if (!raccordPossible(cost, typeLine)) throw new ActionError(cost.toutSort ? "Ce raccord ne se fait que sur un éphémère ou un rituel." : "Le raccord ne se fait que sur un sort Arcane.");
        spliceCosts.push(cost.mana);
        spliceParts.push(...cost.parts);
        return c;
      });
      card.originalCardId = card.cardId;
      card.cardId = splicedData(g, card.cardId, faceIndex, spliced.map((c) => c.cardId));
      log(g, actor.id, `${actor.name} révèle et raccorde ${spliced.map((c) => cardName(g, c)).join(", ")} à ${cardName(g, card)}.`);
    }
    // Cadeau (702.174a) : promis à un adversaire, comme un coût supplémentaire facultatif.
    if (gift !== undefined) {
      const text = g.cardData[card.cardId]?.faces?.[faceIndex]?.oracleText ?? g.cardData[card.cardId]?.oracleText ?? "";
      if (!/^Gift an? /m.test(text)) throw new ActionError(`${cardName(g, card)} n'a pas de cadeau à promettre.`);
      const foe = g.players[gift];
      if (!foe || foe.id === actor.id || foe.hasConceded) throw new ActionError("Le cadeau se promet à un adversaire encore en jeu.");
    }
    // Cibles des effets que le moteur sait appliquer (celles d'un cadeau seulement s'il est promis, 702.174m).
    // Kicker annoncé (601.2b) : les cibles des parties qui n'ont d'effet que s'il est payé, ou seulement s'il ne l'est pas, en dépendent (702.33g).
    const earlyKickOptions = kickerInfo(g.cardData[card.cardId], faceIndex)?.options;
    const kickState: KickState = {
      kicked: !!(kicked || kickCount || kickers?.length),
      kickCount: kickers?.length || kickCount || (kicked ? 1 : 0),
      ...(earlyKickOptions && kickers ? { kickedWith: kickers.flatMap((i) => (earlyKickOptions[i] ? [earlyKickOptions[i]!] : [])) } : {}),
    };
    // Coût supplémentaire facultatif (601.2b) : payé, il pose `extraPaid` ; « or controlled a Dragon as you cast this spell » compte aussi sans paiement.
    kickState.extraPaid = !!payOptional;
    let parsedEffects = spellEffectsOf(g, card, faceIndex, alternative ?? false, gift !== undefined, kickState);
    // Permanent (Vitu-Ghazi Inspector, Quantum Reduction) : le coût facultatif est lu sur le texte imprimé.
    const optionalCost = parsedEffects?.optionalCost ?? printedOptionalCost(g.cardData[card.cardId]?.faces?.[faceIndex]?.oracleText ?? g.cardData[card.cardId]?.oracleText ?? "");
    if (payOptional && !optionalCost) throw new ActionError(`${cardName(g, card)} n'a pas de coût supplémentaire facultatif.`);
    const alsoControls = optionalCost?.alsoControls;
    if (!payOptional && alsoControls && actor.zones.battlefield.some((id) => { const c = g.cards[id]!; return typeLineHasCreatureType(currentTypeLine(g, c), g.cardData[c.cardId]?.faces?.[c.faceIndex]?.oracleText ?? g.cardData[c.cardId]?.oracleText ?? "", alsoControls); })) {
      kickState.extraPaid = true;
      parsedEffects = spellEffectsOf(g, card, faceIndex, alternative ?? false, gift !== undefined, kickState);
    }
    // Modes avec des cibles (Ashling's Command), un coût (Spree) ou un commandant (Akroma's Will) : choisis en lançant le sort,
    // leurs cibles s'ajoutent à celles du sort. Sans choix envoyé, un sort comme Akroma's Will les choisit à la résolution.
    const withCommander = controlsCommander(g, actor.id);
    const spec = parsedEffects?.modes && modesSelonCout(modesDuLanceur(g, parsedEffects.modes, card, actor.id), !!kickState.extraPaid);
    const atCast = !!spec && (modesTargeted(parsedEffects) || spec.list.some((m) => m.cost) || !!parsedEffects?.escalate || !!spec.entwine || !!spec.allIfExtra || !!parsedEffects?.modes?.maxSi || (modesAtCast(parsedEffects) && modes !== undefined));
    const earlyModes = atCast ? checkModes(spec!, modes ?? [], withCommander, xValue, kickState.kicked) : undefined;
    const effects = parsedEffects && earlyModes ? kickerEffects(flattenModes(parsedEffects, earlyModes), kickState) : parsedEffects;
    if (alternative && !effects?.alternativeCost) throw new ActionError("Ce sort n'a pas de coût alternatif.");
    // Flawless Maneuver, Fierce Guardianship : gratuit si l'on contrôle un commandant.
    if (alternative && effects?.alternativeIf === "commander" && !controlsCommander(g, actor.id)) {
      throw new ActionError("Il faut contrôler un commandant pour lancer ce sort sans payer son coût.");
    }
    // Snuff Out : le coût alternatif en PV demande de contrôler un permanent (un Marais) et d'avoir assez de PV (119.4).
    if (alternative && effects?.alternativeIfControls && !actor.zones.battlefield.some((id) => matchesPermanent(g, g.cards[id]!, effects.alternativeIfControls!, actor.id))) {
      throw new ActionError(`Il faut contrôler un(e) ${permanentLabel({ ...effects.alternativeIfControls, controller: undefined })} pour lancer ce sort à ce coût.`);
    }
    // Legates, Patrician's Scorn : la condition du coût alternatif gratuit doit tenir au lancement.
    if (alternative && effects?.alternativeIfCond && !staticConditionHolds(g, effects.alternativeIfCond, card)) {
      throw new ActionError("La condition pour lancer ce sort sans payer son coût n'est pas remplie.");
    }
    if (alternative && effects?.alternativeIfOnBattlefield && g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield).filter((id) => matchesPermanent(g, g.cards[id]!, effects.alternativeIfOnBattlefield!.filter, actor.id)).length < effects.alternativeIfOnBattlefield.atLeast) {
      throw new ActionError(`Il faut au moins ${effects.alternativeIfOnBattlefield.atLeast} ${permanentLabel(effects.alternativeIfOnBattlefield.filter)} sur le champ de bataille pour lancer ce sort à ce coût.`);
    }
    if (alternative && effects?.alternativeLife && actor.life < effects.alternativeLife) throw new ActionError(`Tu n'as pas assez de points de vie (${effects.alternativeLife} à payer).`);
    // « Cast ~ only during combat / if you've cast another spell this turn » (Angelic Favor, Illusory Angel) : lu sur la carte, vaut aussi depuis la main.
    if (!permission?.ignoreTiming) {
      const early = castWhenError(g, actor.id, card, faceIndex);
      if (early) throw new ActionError(early);
    }
    const chosen = rangerCibles(effects ? ciblesDesAutres(g, effects.targets, targets ?? [], actor.id, card.instanceId, cardName(g, card)) : (targets ?? []));
    let totalReparti: number | undefined;
    let revelee: CardInstance["revelee"];
    // Open the Way : « X can't be greater than the number of players in the game » (601.2b).
    if (effects?.maxXAmount && xValue > thresholdValue(g, effects.maxXAmount, actor.id, card.instanceId)) throw new ActionError(`X ne peut pas dépasser ${thresholdValue(g, effects.maxXAmount, actor.id, card.instanceId)}.`);
    if (effects?.maxXPlayers && xValue > g.turnOrder.filter((id) => !g.players[id]!.hasConceded).length) throw new ActionError(`X ne peut pas dépasser le nombre de joueurs dans la partie (${g.turnOrder.filter((id) => !g.players[id]!.hasConceded).length}).`);
    if (effects && effects.targets.length > 0) {
      // « up to one target » (ou « Choose a Dwarf » sans Nain) : les dernières cibles facultatives peuvent manquer ; « any number of target » : de zéro à autant que d'objets légaux (601.2c).
      // Guff Rewrites History : « for each player » : une cible par joueur au plus (autant d'emplacements que de joueurs).
      const capacity = emplacementsCibles(g, effects.targets, actor.id).length;
      if (!(rangsValides(effects.targets, capacity, chosen) ?? (chosen.length <= capacity && chosen.length >= requiredTargets(effects.targets)))) {
        throw new ActionError(`Choisis ${effects.targets.map((t) => `une cible (${t.label})`).join(", puis ")}.`);
      }
      const parJoueur = erreurCibleParJoueur(g, effects.targets, chosen, actor.id, card.instanceId);
      if (parJoueur) throw new ActionError(parJoueur);
      // Silkguard : « each of up to X target … » : au plus X cibles pour cette spécification ; Entrancing Melody : « with mana value X » (vérifié avec ce X).
      // Reap : « up to X target …, where X is … » : la quantité est fixée en choisissant les cibles (601.2c).
      const xSpec = effects.targets.findIndex((s) => s.maxX || s.maxOf !== undefined);
      const xCibles = effects.targets[xSpec]?.maxOf !== undefined ? Math.max(0, thresholdValue(g, effects.targets[xSpec]!.maxOf!, actor.id, card.instanceId, xValue)) : xValue;
      if (effects.targets[xSpec]?.maxOf !== undefined) totalReparti = xCibles;
      const forX = chosen.filter((_, i) => cibleDuMot(effects.targets, chosen, i, xSpec)).length;
      if (xSpec >= 0 && forX > xCibles) throw new ActionError(`Au plus ${xCibles} cible${xCibles > 1 ? "s" : ""} (X = ${xCibles}).`);
      if (xSpec >= 0 && effects.targets[xSpec]!.exactX && forX !== xCibles) throw new ActionError(`Choisis exactement ${xCibles} cible${xCibles > 1 ? "s" : ""} (X = ${xCibles}).`);
      if (x !== undefined) card.xValue = xValue;
      chosen.forEach((tgt, i) => {
        const spec = specAt(effects.targets, rangCible(chosen, i))!;
        if (!isLegalTarget(g, spec, tgt, actor.id, card.instanceId)) {
          throw new ActionError(`Cible invalide : il faut ${spec.label === "n'importe quelle cible" ? "une créature, un planeswalker ou un joueur" : `un(e) ${spec.label}`}.`);
        }
      });
    }
    const duplicate = effects ? targetSetError(g, effects.targets, chosen, xValue) : null;
    if (duplicate) throw new ActionError(duplicate);
    // Une aura enchante ce qu'on choisit en la lançant (« Enchant creature you control »).
    const auraSpec = !effects ? auraTarget(typeLine, faceData?.oracleText ?? data.oracleText) : null;
    const aura = auraSpec?.permanent || auraSpec?.player || auraSpec?.graveyard ? auraSpec : null;
    if (aura && (chosen.length !== 1 || !isLegalTarget(g, aura, chosen[0]!, actor.id, card.instanceId))) {
      throw new ActionError(`Choisis ce que l'aura enchante : un(e) ${aura.label}.`);
    }
    // Mutation (702.140a) : le sort vise une créature non-Humain qui a le même propriétaire que lui.
    const mutating = castAlt === "mutate";
    if (mutating && (chosen.length !== 1 || !isLegalTarget(g, mutateTarget(), chosen[0]!, card.ownerId, card.instanceId))) {
      throw new ActionError(`Choisis la créature sur laquelle muter : une ${mutateTarget().label}.`);
    }
    // Évocation : le coût de la carte, ou celui que donne Ashling.
    let evokeCost: EvokeCost | undefined;
    if (evoke) {
      const options = evokeOptions(g, actor.id, data, faceIndex, card.zone === "hand");
      evokeCost = evoke === "granted" ? options.granted : (options.printed ?? options.granted);
      if (!evokeCost) throw new ActionError("Ce sort ne peut pas être lancé pour un coût d'évocation.");
    }
    let exiled: CardInstance | undefined;
    // Force of Vigor : coût alternatif « exile a green card from your hand », seulement hors de son tour.
    if (alternative && effects?.alternativeNotYourTurn && isActivePlayer(g, actor.id)) throw new ActionError("Ce coût alternatif ne se paie pas pendant ton tour.");
    const exileColor = evokeCost?.exileColor ?? (alternative ? effects?.alternativeExileColor : undefined);
    // Invigorate : l'adversaire qui gagne les PV, choisi par le lanceur (d'office s'il n'y en a qu'un).
    let lifeFoe: PlayerState | undefined;
    if (alternative && effects?.alternativeOpponentLife) {
      const foes = opponentsOf(g, actor.id);
      lifeFoe = lifeOpponent ? foes.find((p) => p.id === lifeOpponent) : foes.length === 1 ? foes[0] : undefined;
      if (!lifeFoe) throw new ActionError(`Choisis l'adversaire qui gagne ${effects.alternativeOpponentLife} PV.`);
      // 119.7 : un coût qui fait gagner des PV à un joueur qui ne peut pas en gagner ne peut pas être payé.
      if (cantGainLife(g, lifeFoe.id) || lifeLocked(g, lifeFoe.id)) throw new ActionError(`${lifeFoe.name} ne peut pas gagner de points de vie : ce coût alternatif ne peut pas être payé.`);
    }
    // Reverent Silence : les autres joueurs gagnent des PV ; 119.7, aucun ne doit en être empêché.
    if (alternative && effects?.alternativeOthersLife) {
      const bloque = g.turnOrder.map((id) => g.players[id]!).find((p) => p.id !== actor.id && !p.hasConceded && (cantGainLife(g, p.id) || lifeLocked(g, p.id)));
      if (bloque) throw new ActionError(`${bloque.name} ne peut pas gagner de points de vie : ce coût alternatif ne peut pas être payé.`);
    }
    if (exileColor) {
      exiled = evokeExile ? g.cards[evokeExile] : undefined;
      const colorName = { W: "blanche", U: "bleue", B: "noire", R: "rouge", G: "verte" }[exileColor] ?? exileColor;
      if (!exiled || exiled.zone !== "hand" || exiled.ownerId !== actor.id || exiled.instanceId === card.instanceId || !g.cardData[exiled.cardId]?.colors.includes(exileColor)) {
        throw new ActionError(`Choisis une carte ${colorName} de ta main à exiler.`);
      }
    }
    // Shoals : X est la valeur de mana de la carte exilée (« exile a blue card with mana value X from your hand »).
    if (alternative && effects?.alternativeExileMvX && exiled && (x ?? 0) !== (g.cardData[exiled.cardId]?.manaValue ?? 0)) {
      throw new ActionError(`X doit valoir la valeur de mana de la carte exilée (${g.cardData[exiled.cardId]?.manaValue ?? 0}).`);
    }
    // Gush, Sunscour, Snag, Fireblast… : les parties du coût alternatif composé, vérifiées avant tout paiement.
    const altPartsDue = alternative && effects?.alternativeParts ? effects.alternativeParts : altParts;
    const altCount = spliceParts.length > 0 ? altPartsDue.reduce((n, p) => n + altPartChoix(p), 0) : undefined;
    const altPaid = altPartsDue.length > 0 ? verifierCoutAlternatif(g, actor, card, altPartsDue, altPay?.slice(0, altCount), cardName(g, card)) : undefined;
    const splicePaid = spliceParts.length > 0 ? verifierCoutAlternatif(g, actor, card, spliceParts, altPay?.slice(altCount), cardName(g, card), "Raccord") : undefined;
    if (splicePaid?.flat().some((c) => altPaid?.flat().includes(c))) throw new ActionError("Raccord : une même carte ne paie pas deux coûts.");
    // Sournoiserie (702.190b), lancer de toile (Ben Reilly : « the mana value of the returned creature ») : la créature renvoyée, telle qu'elle était avant de partir.
    const returned = isAltKeyword(castAlt) ? altPaid?.[0]?.[0] : undefined;
    const returnedAttack = returned && castAlt === "sneak" && g.combat?.attackers[returned.instanceId] ? { player: g.combat.attackers[returned.instanceId]!, ...(g.combat.attackTargets?.[returned.instanceId] ? { target: g.combat.attackTargets[returned.instanceId]! } : {}) } : undefined;
    // Omniscience, One with the Multiverse, Demon of Fate's Design : un coût alternatif donné par un permanent (118.9a : un seul à la fois).
    let grant: CoutDonne | undefined;
    if (grantedAlt) {
      if (permission?.free || permission?.altCost || permission?.foretell || gyCast || evoke || alternative || castAlt || topPayLife) throw new ActionError("Un seul coût alternatif à la fois (118.9a).");
      grant = grantedAltCosts(g, actor.id, card, faceData?.typeLine ?? data.typeLine).find((o) => o.cost === (grantedAlt === "life" ? "lifeForMv" : grantedAlt) && (!grantedBy || o.source.instanceId === grantedBy));
      if (!grant) throw new ActionError(grantedAlt === "mana" || grantedAlt === "energy" ? "Aucun effet ne donne ce coût alternatif à ce sort." : grantedAlt === "free" ? "Aucun effet ne permet de lancer ce sort sans payer son coût de mana." : "Aucun effet ne permet de lancer ce sort en payant des points de vie.");
      editCardOf(g, grant.source).altGrantTurn = g.turn.number;
    }
    // Bolas's Citadel : PV égaux à la valeur de mana ; si Realmwalker permet aussi de la lancer, le joueur choisit (`topPayLife`).
    const topByLife = (!!topCast?.lifeForMv && (!topCast.mana || !!topPayLife) && !grant) || grant?.cost === "lifeForMv" || !!gyPlay?.vie;
    if (topPayLife && !topCast?.lifeForMv) throw new ActionError("Aucun effet ne permet de lancer ce sort en payant des points de vie.");
    // Nashi : « pay life equal to its mana value rather than paying its mana cost ».
    const topLife = topByLife || permission?.lifeForMv ? (data.manaValue ?? 0) : 0;
    // Amped Raptor : des {E} égaux à la valeur de mana (X = 0, 202.3e) au lieu du coût de mana.
    const permEnergy = grant?.cost === "energy" ? (grant.energy ?? 0) : permission?.energyForMv ? (data.manaValue ?? 0) : 0;
    if (permEnergy > (actor.counters.energy ?? 0)) throw new ActionError(`Tu n'as pas assez d'énergie (${permEnergy} {E} à payer).`);
    // Noctis, Prince of Lucis : des PV en plus des autres coûts (601.2f).
    const vieEnPlus = (!topCast && gyPlay?.avec?.vie ? gyPlay.avec.vie : 0) + (permission?.lifeCost ?? 0);
    if (topLife + vieEnPlus > 0 && topLife + vieEnPlus > actor.life) throw new ActionError(`Tu n'as pas assez de points de vie (${topLife + vieEnPlus} à payer).`);
    // Squee, Dubious Monarch : un seul coût alternatif à la fois (118.9a).
    if ((prixDonne?.mana || gyPlay?.vie) && (grant || altCost || evokeCost || alternative)) throw new ActionError("Un seul coût alternatif à la fois (118.9a).");
    const costText = prixDonne?.mana ? prixDonne.mana : permission?.free || permission?.energyForMv || permission?.lifeForMv || topByLife || grant?.cost === "free" || grant?.cost === "energy" ? "" : grant?.cost === "mana" ? grant.mana! : permission?.altCost ? permission.altCost : altCost ? altCost : permission?.foretell ? permission.foretell : gyCast ? gyCast.mana : evokeCost ? evokeCost.mana : alternative ? effects!.alternativeCost! : faceData?.manaCost || data.manaCost;
    const tax = (fromCommand ? 2 * (actor.commanderCasts[card.instanceId] ?? 0) : 0) + (permission?.costMore ?? 0) + (prixDonne?.taxe ?? 0) + (permission?.surcoutSansTaCreature && !chosen.some((t) => t.kind === "card" && g.cards[t.id]?.zone === "battlefield" && g.cards[t.id]!.controllerId === actor.id && isCreature(g, g.cards[t.id]!)) ? permission.surcoutSansTaCreature : 0);
    const name = cardName(g, card);
    // Kicker (702.33) : combien de fois il est payé (Multikicker : autant de fois qu'on veut, 702.33c) ; coût en mana ou autre (sacrifier, engager).
    // Plusieurs kickers distincts (702.33b) : chacun se paie au plus une fois (`kickers` : leurs rangs dans l'ordre imprimé).
    // Ashad, Rassilon : mots-clés donnés au sort par un permanent (victime, conspiration, convocation, réplique).
    const earlierSpells = actor.castHistory?.turn === g.turn.number ? actor.castHistory.spells : [];
    const spellGrants = grantedSpellKeywords(g, actor.id, typeLine, card.zone, earlierSpells, { colorless: data.colors.length === 0, manaValue: (faceData ? manaValueOfCost(faceData.manaCost) : data.manaValue) + xValue * ((faceData?.manaCost ?? data.manaCost).match(/\{X\}/g)?.length ?? 0), colors: faceData ? colorsOfCost(faceData.manaCost) : data.colors, oracleText: faceData?.oracleText ?? data.oracleText, commandant: !!card.isCommander });
    // Threefold Signal, Ian Chesterton (702.56a), Zinnia (702.175a) : réplique ou rejeton donnés.
    const kickerImprime = kickerInfo(data, faceIndex);
    const printedKicker = kickerImprime ?? kickerDonne(spellGrants, faceData?.manaCost || data.manaCost);
    const kickOptions = printedKicker?.options;
    if (kickers?.length && !kickOptions) throw new ActionError("Cette carte n'a pas plusieurs kickers.");
    if (kickOptions && (kicked || kickCount) && !kickers?.length) throw new ActionError("Choisis le ou les kickers à payer.");
    const kickedWith = kickOptions && kickers?.length ? [...new Set(kickers)].sort((a, b) => a - b) : [];
    if (kickedWith.some((i) => !Number.isInteger(i) || i < 0 || i >= kickOptions!.length)) throw new ActionError("Kicker inconnu.");
    if (kickers && kickedWith.length !== kickers.length) throw new ActionError("Chaque kicker ne se paie qu'une seule fois (702.33b).");
    const kicks = kickOptions ? kickedWith.length : (kickCount ?? (kicked ? 1 : 0));
    const kickInfo = kicks > 0 ? printedKicker : null;
    if (kicks > 0 && !kickInfo) throw new ActionError("Cette carte n'a pas de kicker.");
    if (!Number.isInteger(kicks) || kicks < 0 || kicks > 100) throw new ActionError("Nombre de kicker invalide.");
    if (kicks > 1 && !kickInfo?.multi && !kickOptions) throw new ActionError("Ce kicker ne se paie qu'une seule fois (seul le multikicker se paie plusieurs fois).");
    if (kickInfo?.minX && xValue < kickInfo.minX) throw new ActionError(`Avec le kicker, X ne peut pas valoir moins de ${kickInfo.minX}.`);
    const kickSacrifice = kickInfo?.sacrifice ? parsePermanentFilter(kickInfo.sacrifice) : null;
    const kickTap = kickInfo?.tap && !kickInfo.replicate ? parsePermanentFilter(kickInfo.tap) : null;
    if ((kickInfo?.sacrifice && !kickSacrifice) || (kickInfo?.tap && !kickInfo.replicate && !kickTap)) throw new ActionError("Ce kicker n'est pas lu par le moteur.");
    // Escouade (702.157a) : Thrill-Kill Disciple défausse une carte par paiement, Ruthless Radrat exile quatre cartes de son cimetière par paiement.
    const squadPaid: CardInstance[] = [];
    if (kickInfo?.squad && (kickInfo.discard || kickInfo.exileGraveyard)) {
      const per = kickInfo.discard ?? kickInfo.exileGraveyard!;
      const zone = kickInfo.discard ? "hand" : "graveyard";
      const ids = [...new Set(squadCards ?? [])];
      const what = kickInfo.discard ? "carte(s) de ta main à défausser" : "carte(s) de ton cimetière à exiler";
      if (ids.length !== per * kicks || (squadCards ?? []).length !== ids.length) throw new ActionError(`Escouade : choisis ${per * kicks} ${what} (${per} par paiement).`);
      for (const id of ids) {
        const c = getCard(g, id);
        if (c.zone !== zone || c.ownerId !== actor.id || c.instanceId === card.instanceId) throw new ActionError(`Escouade : il faut des ${what}.`);
        squadPaid.push(c);
      }
    } else if (squadCards?.length) throw new ActionError("Ce sort n'a pas d'escouade à payer avec des cartes.");
    // Exterminate! (« Replicate—Tap an untapped Dalek you control ») : un permanent dégagé différent engagé par paiement.
    const replicateTapped: CardInstance[] = [];
    if (kickInfo?.replicate && kickInfo.tap) {
      const filter = parsePermanentFilter(kickInfo.tap);
      const ids = replicateTap ?? [];
      if (!filter) throw new ActionError("Cette réplique n'est pas lue par le moteur.");
      if (ids.length !== kicks || new Set(ids).size !== ids.length) throw new ActionError(`Réplique : engage ${kicks} ${permanentLabel(filter)} dégagé(s) différent(s), un par paiement.`);
      for (const id of ids) {
        const c = getCard(g, id);
        if (c.zone !== "battlefield" || c.controllerId !== actor.id || c.tapped || !matchesPermanent(g, c, filter, actor.id)) throw new ActionError(`Réplique : il faut engager un(e) ${permanentLabel(filter)} dégagé(e).`);
        replicateTapped.push(c);
      }
    }
    // TARDIS : « the next spell you cast this turn has cascade ».
    const tardisCascade = actor.nextSpellCascade === g.turn.number;
    if (tardisCascade) spellGrants.push("Cascade");
    // Yidris : chaque sort lancé de sa main ce tour gagne la cascade, en plus de celles qu'il a déjà (702.85c).
    if (actor.cascadeDeLaMain === g.turn.number && card.zone === "hand") spellGrants.push("Cascade");
    const nextGrants = actor.nextSpellGrants?.turn === g.turn.number ? actor.nextSpellGrants.grants : [];
    spellGrants.push(...nextGrants);
    const gagnes = (actor.prochainSortGagne ?? []).filter((x) => prochainSortConvient(g, x, typeLine));
    spellGrants.push(...gagnes.map((x) => x.grant).filter((k) => k !== "Convoke"));
    // Insist, Overmaster : « The next creature spell you cast this turn can't be countered » : consommé par le premier sort de cette catégorie.
    const incontrable = actor.sortsIncontrables?.findIndex((x) => x.prochain && x.turn === g.turn.number && (x.classes.length === 0 || x.classes.some((c) => spellClassMatches(c, { typeLine, colors: faceData ? colorsOfCost(faceData.manaCost) : data.colors, oracleText: faceData?.oracleText ?? data.oracleText })))) ?? -1;
    if (incontrable >= 0) spellGrants.push("Can't be countered");
    // Conspiration (702.78a) : engager deux créatures dégagées que l'on contrôle qui partagent une couleur avec le sort.
    const conspired: CardInstance[] = [];
    if (conspire?.length) {
      if (!/^Conspire\b/m.test(faceData?.oracleText ?? data.oracleText) && !spellGrants.includes("Conspire")) throw new ActionError("Ce sort n'a pas la conspiration.");
      const spellColors = faceData ? colorsOfCost(faceData.manaCost) : data.colors;
      if (conspire.length !== 2 || new Set(conspire).size !== 2) throw new ActionError("Conspiration : engage deux créatures différentes.");
      for (const id of conspire) {
        const c = getCard(g, id);
        if (c.zone !== "battlefield" || c.controllerId !== actor.id || c.tapped || !isCreature(g, c) || !colorsOf(g, c).some((col) => spellColors.includes(col))) {
          throw new ActionError("Conspiration : il faut engager deux créatures dégagées que tu contrôles qui partagent une couleur avec le sort.");
        }
        conspired.push(c);
      }
    }
    // Permanent : coût supplémentaire imprimé (« As an additional cost to cast this spell, sacrifice a creature »).
    const printedCost = printedAdditionalCost(faceData?.oracleText ?? data.oracleText);
    // Émergence (702.119a) : sacrifier une créature ; le coût baisse de sa valeur de mana.
    const emergeFilter = castAlt === "emerge" ? { types: ["creature"], notTypes: [], controller: "you" as const } : undefined;
    if (emergeFilter && (effects?.sacrifice || printedCost?.sacrifice)) throw new ActionError("Émergence : un seul sacrifice est géré pour ce sort.");
    const sacrificeFilter = emergeFilter ?? (alternative ? effects?.alternativeSacrifice : undefined) ?? effects?.sacrifice ?? printedCost?.sacrifice ?? (kickSacrifice ? { ...kickSacrifice, controller: "you" as const } : undefined);
    const tapFilter = effects?.tapCost ?? printedCost?.tapCost ?? (kickTap ? { ...kickTap, controller: "you" as const } : undefined);
    // Coût supplémentaire : sacrifier un permanent (Village Rites, Kicker—Sacrifice a creature…).
    let sacrificed: CardInstance | undefined;
    if (sacrificeFilter) {
      if (!sacrifice) throw new ActionError(`Choisis un(e) ${permanentLabel(sacrificeFilter)} à sacrifier pour lancer ${name}.`);
      sacrificed = getCard(g, sacrifice);
      if (!matchesPermanent(g, sacrificed, sacrificeFilter, actor.id) || sacrificed.controllerId !== actor.id) {
        throw new ActionError(`Il faut sacrifier un(e) ${permanentLabel(sacrificeFilter)}.`);
      }
    }
    // Coût supplémentaire : engager un permanent dégagé (New Blood : « tap an untapped Vampire you control »). Ce n'est pas le symbole {T} : le mal d'invocation ne compte pas.
    let tappedForCost: CardInstance | undefined;
    if (tapFilter) {
      if (!tapCost) throw new ActionError(`Choisis un(e) ${permanentLabel(tapFilter)} dégagé(e) à engager pour lancer ${name}.`);
      tappedForCost = getCard(g, tapCost);
      if (tappedForCost.zone !== "battlefield" || tappedForCost.controllerId !== actor.id || tappedForCost.tapped || !matchesPermanent(g, tappedForCost, tapFilter, actor.id)) {
        throw new ActionError(`Il faut engager un(e) ${permanentLabel(tapFilter)} dégagé(e).`);
      }
    }
    // Tegwyll's Scouring : « by tapping three untapped creatures you control with flying » (coût supplémentaire, 601.2f), dû seulement hors vitesse de rituel.
    const flashTapped: CardInstance[] = [];
    if (offTiming && selfFlash?.engager) {
      const { filter, count } = selfFlash.engager;
      const ids = flashTap ?? [];
      const dire = `il faut engager ${count} créatures volantes dégagées`;
      if (ids.length !== count || new Set(ids).size !== count) throw new ActionError(`Pour lancer ${name} comme s'il avait le flash, ${dire}.`);
      for (const id of ids) {
        const c = getCard(g, id);
        if (c.zone !== "battlefield" || c.controllerId !== actor.id || c.tapped || !matchesPermanent(g, c, { ...filter, controller: "you" }, actor.id)) throw new ActionError(`Pour lancer ${name} comme s'il avait le flash, ${dire}.`);
        flashTapped.push(c);
      }
    }
    // Sephara : coût alternatif « pay {W} and tap four untapped creatures you control with flying » (118.9) : les créatures engagées, validées ici.
    const altTapped: CardInstance[] = [];
    if (alternative && effects?.alternativeTap) {
      const { filter, count } = effects.alternativeTap;
      const ids = altTap ?? [];
      if (ids.length !== count || new Set(ids).size !== count) throw new ActionError(`Coût alternatif de ${name} : engage ${count} permanents dégagés (${permanentLabel(filter)}).`);
      for (const id of ids) {
        const c = getCard(g, id);
        if (c.zone !== "battlefield" || c.controllerId !== actor.id || c.tapped || !matchesPermanent(g, c, filter, actor.id)) throw new ActionError(`Coût alternatif de ${name} : il faut engager un(e) ${permanentLabel(filter)} dégagé(e).`);
        altTapped.push(c);
      }
    }
    // Escalade (702.120a) : un coût supplémentaire par mode choisi au-delà du premier ; ici, engager des créatures dégagées.
    const escalateTapped: CardInstance[] = [];
    if (parsedEffects?.escalate?.tap) {
      const extra = Math.max(0, (earlyModes?.length ?? 0) - 1);
      const ids = escalateTap ?? [];
      if (ids.length !== extra || new Set(ids).size !== ids.length) throw new ActionError(`Escalade : engage ${extra} permanent(s) dégagé(s) (un par mode au-delà du premier).`);
      for (const id of ids) {
        const c = getCard(g, id);
        if (c.zone !== "battlefield" || c.controllerId !== actor.id || c.tapped || !matchesPermanent(g, c, parsedEffects.escalate.tap, actor.id)) {
          throw new ActionError(`Escalade : il faut engager un(e) ${permanentLabel(parsedEffects.escalate.tap)} dégagé(e).`);
        }
        escalateTapped.push(c);
      }
    }
    // Réductions de coût (Jet Medallion…).
    const reductions = costReductions(g, actor.id, { id: card.instanceId, typeLine, colors: data.colors, oracleText: faceData?.oracleText ?? data.oracleText, hasX: /\{X\}/.test(faceData?.manaCost ?? data.manaCost), manaValue: (faceData ? manaValueOfCost(faceData.manaCost) : data.manaValue) + xValue * ((faceData?.manaCost ?? data.manaCost).match(/\{X\}/g)?.length ?? 0), power: Number.parseInt(faceData?.power ?? data.power ?? "", 10) || 0, zone: card.zone, ownerId: card.ownerId, targets: chosen });
    // Ce que le sort change à son propre coût (The Great Henge, Blasphemous Act). Hausses et réductions valent aussi pour un coût alternatif,
    // même nul (118.9d, 601.2f) : un sort lancé sans payer son coût de mana paie la hausse de Thalia ; le total ne descend pas sous {0}.
    consumeNextReductions(g, actor.id, { typeLine, colors: data.colors });
    // Saheeli, the Gifted : l'affinité donnée au prochain sort réduit le générique de {1} par artefact contrôlé, par occurrence (702.41).
    const affinites = nextGrants.filter((x) => x === "Affinity for artifacts").length;
    const affinite = affinites === 0 ? 0 : affinites * actor.zones.battlefield.filter((id) => /\bArtifact\b/.test(currentTypeLine(g, g.cards[id]!))).length;
    const selfReduction = selfCostReduction(g, actor.id, card, faceIndex, chosen, !!bargain) + affinite;
    // Offrande (702.48b, 702.48c, 118.7) : le permanent est sacrifié en payant le coût ; son coût de mana réduit celui du sort (générique pour générique,
    // mana coloré pour le même mana puis, en excédent, pour du générique). Hybride et Phyrexien : un seul mana compté comme générique (approximation).
    let offered: CardInstance | undefined;
    const offeringColored: { color: string; toGeneric: boolean }[] = [];
    let offeringGeneric = 0;
    if (offering) {
      offered = getCard(g, offering);
      if (offered.zone !== "battlefield" || offered.controllerId !== actor.id || !new RegExp(`\\b${offeringQuality!}\\b`, "i").test(currentTypeLine(g, offered))) {
        throw new ActionError(`Offrande : il faut sacrifier un permanent « ${offeringQuality} » que tu contrôles.`);
      }
      const od = g.cardData[offered.cardId];
      const cost = offered.faceDown ? "" : od?.faces?.[offered.faceIndex]?.manaCost ?? od?.manaCost ?? "";
      for (const sym of cost.match(/\{[^}]+\}/g) ?? []) {
        const inner = sym.slice(1, -1);
        if (/^\d+$/.test(inner)) offeringGeneric += parseInt(inner, 10);
        else if (/^[WUBRGC]$/.test(inner)) offeringColored.push({ color: inner, toGeneric: true });
        else if (inner !== "X") offeringGeneric += 1;
      }
    }
    const emergeReduction = castAlt === "emerge" && sacrificed && !sacrificed.faceDown ? (g.cardData[sacrificed.cardId]?.manaValue ?? 0) : 0;
    let reduction = reductions.generic + (castAlt === "blitz" ? reductionDeBlitz(g, actor.id) : 0) + selfReduction + emergeReduction + offeringGeneric + (permission?.undaunted || gagnes.some((x) => x.grant === "Undaunted") ? comptesDeJoueurs(g, actor.id).adversaires : 0)
      + (fromCommand && controls(g, actor.id, "commanderTaxLess") ? actor.zones.battlefield.filter((id) => staticsOf(g, g.cards[id]!).some((s) => s.kind === "commanderTaxLess")).length * (actor.commanderCasts[card.instanceId] ?? 0) : 0);
    // Morophon : retire du coût le mana coloré indiqué (une fois chaque symbole).
    // Spree : le coût supplémentaire de chaque mode choisi.
    let paidCost = costText + selfFlashExtra + modesCost(parsedEffects, earlyModes) + spliceCosts.join("") + striveExtraCost(g, card, faceIndex, chosen.length);
    // Bargain (702.166) : sacrifier un artefact, un enchantement ou un jeton en coût supplémentaire facultatif.
    let bargained: CardInstance | undefined;
    if (bargain) {
      if (!/^Bargain\b/m.test(faceData?.oracleText ?? data.oracleText)) throw new ActionError("Cette carte n'a pas la capacité Bargain.");
      bargained = getCard(g, bargain);
      if (bargained.zone !== "battlefield" || bargained.controllerId !== actor.id || !(bargained.isToken || /\b(Artifact|Enchantment)\b/.test(currentTypeLine(g, bargained)))) {
        throw new ActionError("Bargain : il faut sacrifier un artefact, un enchantement ou un jeton que tu contrôles.");
      }
    }
    // Victime (casualty N, 702.153a) : sacrifier une créature de force N ou plus, en coût supplémentaire facultatif.
    let casualtyVictim: CardInstance | undefined;
    if (casualty) {
      const grantedCasualty = spellGrants.map((k) => /^Casualty (\d+)$/.exec(k)).find(Boolean);
      const n = casualtyPower(data, faceIndex) ?? (grantedCasualty ? parseInt(grantedCasualty[1]!, 10) : null);
      if (n === null) throw new ActionError("Cette carte n'a pas la victime (casualty).");
      casualtyVictim = getCard(g, casualty);
      if (casualtyVictim.zone !== "battlefield" || casualtyVictim.controllerId !== actor.id || !isCreature(g, casualtyVictim) || creatureStats(g, casualtyVictim).power < n) {
        throw new ActionError(`Victime : il faut sacrifier une créature que tu contrôles de force ${n} ou plus.`);
      }
    }
    // Kicker : coût supplémentaire facultatif, payé en même temps que le coût du sort (601.2b, 601.2f).
    if (kickInfo?.mana) paidCost += kickInfo.mana.repeat(kicks);
    for (const i of kickedWith) paidCost += kickOptions![i]!;
    // Hausses de mana coloré (Alabaster Leech…) : ajoutées au coût avant les réductions (601.2f).
    paidCost += reductions.extra;
    // Réductions colorées (Morophon, Edgewalker) : symboles de la couleur, puis hybrides, puis générique (118.7b, 118.7c), après les hausses (601.2f).
    const coloredReductions = [...reductions.colored, ...offeringColored, ...selfCostColored(g, actor.id, card, faceIndex, chosen, !!bargain)];
    if (coloredReductions.length > 0) {
      const applied = applyColoredReductions(paidCost, coloredReductions);
      paidCost = applied.cost;
      reduction += applied.generic;
    }
    // Defiler of Faith : coût supplémentaire facultatif (601.2b) de PV ; le sort coûte alors un {W} de moins (le mana coloré seulement, 118.7e/118.7f : un symbole {W}, hybride ou Phyrexian de cette couleur).
    let optionalLife = 0;
    for (const o of optionalLifeCosts(g, actor.id, { typeLine, colors: data.colors })) {
      const symbol = [`{${o.color}}`, `{${o.color}/`, `/${o.color}}`, `/${o.color}/P}`].find((sym) => paidCost.includes(sym));
      if (!symbol || actor.life - optionalLife < o.life || lifeLocked(g, actor.id)) continue;
      const answer = askReplacementChoice(actor.id, `${name} : payer ${o.life} PV pour que ce sort coûte {${o.color}} de moins (${cardName(g, g.cards[o.sourceId]!)}) ?`, [{ id: "yes", label: `Payer ${o.life} PV` }, { id: "no", label: "Ne pas payer" }], "no");
      if (answer !== "yes") continue;
      paidCost = symbol.length === 3 ? paidCost.replace(symbol, "") : paidCost.replace(new RegExp(`\\{(?:${o.color}/[A-Z0-9]+(?:/P)?|[A-Z0-9]+/${o.color}(?:/P)?|[A-Z0-9]+/${o.color}/P)\\}`), "");
      optionalLife += o.life;
    }
    // Toxic Deluge : X PV payés en coût supplémentaire (on ne peut pas payer plus de PV qu'on n'en a).
    // Terror of the Peaks : les PV demandés en plus par un effet statique (« cost an additional 3 life to cast ») se paient avec le coût (601.2f).
    const lifeX = (effects?.payLifeX ? xValue : 0) + reductions.life;
    if (effects?.payLifeX && x === undefined) throw new ActionError(`Choisis X, les PV à payer pour lancer ${name}.`);
    if (lifeX + optionalLife > 0 && lifeX + optionalLife > actor.life) throw new ActionError(reductions.life > 0 ? `Il faut payer ${reductions.life} PV de plus pour lancer ${name} : tu n'as que ${actor.life} PV.` : `Tu n'as que ${actor.life} PV : X ne peut pas dépasser ${actor.life}.`);
    // Improvise : chaque artefact engagé paie {1} du coût générique.
    // Harmonie (702.180a-b) : on peut engager une créature dégagée ; le coût total baisse d'autant de mana générique que sa force.
    let harmonizeTapped: CardInstance | undefined;
    if (gyCast?.harmonize && tapCost) {
      harmonizeTapped = getCard(g, tapCost);
      if (harmonizeTapped.zone !== "battlefield" || harmonizeTapped.controllerId !== actor.id || harmonizeTapped.tapped || !isCreature(g, harmonizeTapped)) {
        throw new ActionError("Harmonie : il faut engager une créature dégagée que tu contrôles.");
      }
      reduction += Math.max(0, creatureStats(g, harmonizeTapped).power);
    }
    // Chorus of the Conclave : le mana payé en plus s'ajoute au coût du sort (601.2b, 601.2f).
    const convocable = convokeCards(g, actor, card, (faceData?.oracleText ?? data.oracleText) + (spellGrants.includes("Convoke") ? "\nConvoke" : ""), convoke ?? [], `${paidCost}{999}`, xValue);
    const manaEnPlus = manaEnPlusChoisi(g, actor, card, { typeLine, oracleText: faceData?.oracleText ?? data.oracleText, ...(card.isCommander ? { commander: true } : {}), colors: faceData?.colors ?? data.colors, depuis: card.zone }, convocable.cost.replace(/\{999\}$/, ""), xValue, tax - reduction - (improvise ?? []).length - (delve ?? []).length - convocable.generic, name);
    if (manaEnPlus > 0) paidCost += `{${manaEnPlus}}`;
    const improvised = improviseCards(g, actor, card, (faceData?.oracleText ?? data.oracleText) + (spellGrants.includes("Improvise") ? "\nImprovise" : ""), improvise ?? [], paidCost, xValue);
    for (const c of improvised) tapCard(g, c);
    if (harmonizeTapped) {
      tapCard(g, harmonizeTapped);
      log(g, actor.id, `${actor.name} engage ${cardName(g, harmonizeTapped)} (harmonie : coût réduit de {${Math.max(0, creatureStats(g, harmonizeTapped).power)}}).`);
    }
    if (improvised.length > 0) log(g, actor.id, `${actor.name} engage ${improvised.map((c) => cardName(g, c)).join(", ")} (amélioration).`);
    // Fouille (702.66a) : chaque carte exilée de son cimetière paie {1} du coût générique.
    const delved = delveCards(g, actor, card, (faceData?.oracleText ?? data.oracleText) + (spellGrants.includes("Delve") ? "\nDelve" : ""), delve ?? [], paidCost, xValue, tax - reduction - improvised.length);
    // Coût additionnel facultatif : retirer des marqueurs +1/+1 de ses créatures ({2} de moins par marqueur).
    const cutCounters = counterCostReduction(g, actor, card, faceData?.oracleText ?? data.oracleText, counterCost ?? [], parseManaCost(paidCost).reduce((n, s) => n + (s.kind === "generic" ? s.amount : 0), 0) + tax - reduction - improvised.length - delved.length);
    // Gorex : « you may exile any number of creature cards from your graveyard. This spell costs {2} less to cast for each card exiled this way » (601.2b, 601.2f).
    const cutExile = exileCostReduction(g, actor, card, faceData?.oracleText ?? data.oracleText, exileCost ?? [], parseManaCost(paidCost).reduce((n, s) => n + (s.kind === "generic" ? s.amount : 0), 0) + tax - reduction - improvised.length - delved.length - cutCounters.reduction);
    // Convoke : chaque créature engagée paie {1} ou un mana de sa couleur.
    const convoked = convokeCards(g, actor, card, (faceData?.oracleText ?? data.oracleText) + (spellGrants.includes("Convoke") ? "\nConvoke" : ""), convoke ?? [], paidCost, xValue);
    paidCost = convoked.cost;
    if (convoked.cards.length > 0) card.convokedBy = convoked.cards.map((c) => ({ typeLine: currentTypeLine(g, c), oracleText: g.cardData[c.cardId]?.oracleText ?? "", id: c.instanceId }));
    else delete card.convokedBy;
    for (const c of convoked.cards) tapCard(g, c);
    if (convoked.cards.length > 0) log(g, actor.id, `${actor.name} engage ${convoked.cards.map((c) => cardName(g, c)).join(", ")} (convocation).`);
    // Dragon Man : on défausse une carte de sa main en plus du coût de mana (601.2b, 601.2h).
    // Quilled Greatwurm : assez de marqueurs parmi ses créatures (vérifié avant de payer quoi que ce soit, 601.2h).
    const aRetirer = gyCast?.removeCounters ?? prixDonne?.marqueurs ?? 0;
    const counterHolders = aRetirer ? actor.zones.battlefield.map((cid) => g.cards[cid]!).filter((c) => isCreature(g, c) && Object.values(c.counters).some((n) => n > 0)) : [];
    if (aRetirer && counterHolders.reduce((t, c) => t + Object.values(c.counters).reduce((a, n) => a + Math.max(0, n), 0), 0) < aRetirer) {
      throw new ActionError(`Il faut ${aRetirer} marqueur(s) parmi tes créatures pour lancer ${name}${gyCast ? " depuis le cimetière" : ""}.`);
    }
    let discardedForCost: CardInstance | undefined;
    const defaussesDuCout: MoveRecord[] = [];
    if (gyCast?.discard || printedCost?.discard) {
      const c = discardCost ? getCard(g, discardCost) : undefined;
      if (!c || c.zone !== "hand" || c.ownerId !== actor.id || c.instanceId === card.instanceId) throw new ActionError(`Choisis une carte de ta main à défausser pour lancer ${name}.`);
      if (gyCast?.discardLand && !/\bLand\b/.test(currentTypeLine(g, c))) throw new ActionError(`Retracer : choisis une carte de terrain de ta main à défausser pour lancer ${name}.`);
      discardedForCost = c;
    }
    // Coûts supplémentaires (601.2b) : exiler des cartes du cimetière, défausser, renvoyer en main, sacrifier ou engager plusieurs permanents, payer des PV, révéler (« or pay {N} » : au choix).
    const extraPlan: { cost: AdditionalCost; cards: CardInstance[] }[] = [];
    let engagesPourLeCout: number | undefined;
    let sacrificedTotal: { power: number; toughness: number; manaValue: number; count: number } | undefined;
    let extraMana = "";
    let coutReduit = 0;
    /** Maîtrise de l'eau : le mana générique qui peut se payer en engageant des permanents, et ceux engagés. */
    let eau = 0;
    let engagesEau = 0;
    const coutsEnPlus = [...(effects?.additionalCosts ?? printedCost?.additional ?? []), ...(kickInfo?.extra ?? []), ...(gyCast?.extra ?? []), ...(prixDonne?.extra ?? []), ...(payOptional && optionalCost ? [optionalCost.cost] : [])];
    if (coutSupplementaireEnX(coutsEnPlus) && x === undefined) throw new ActionError(`Choisis X pour le coût supplémentaire de ${name}.`);
    coutsEnPlus.forEach((costBrut, i) => {
      const given = extraCosts?.[i];
      if (costBrut.orMana && given?.mana) {
        extraMana += costBrut.orMana;
        return;
      }
      // « A ou B » : le joueur choisit l'option payée (601.2b) ; le mana « or pay {N} » reste celui du coût entier.
      let cost: AdditionalCost = costBrut;
      if (costBrut.kind === "choice") {
        const option = costBrut.options[given?.option ?? 0];
        if (!option) throw new ActionError(`Choisis comment payer le coût supplémentaire de ${name}.`);
        cost = { ...option, ...(costBrut.orMana ? { orMana: costBrut.orMana } : {}) };
      }
      const need = (n: number, what: string) => {
        const ids = [...new Set(given?.cards ?? [])];
        if (ids.length !== n) throw new ActionError(`Choisis ${n} ${what} pour lancer ${name}${cost.orMana ? ` (ou paie ${cost.orMana})` : ""}.`);
        return ids.map((id) => getCard(g, id));
      };
      let cards: CardInstance[] = [];
      if (cost.kind === "payMana") extraMana += cost.mana;
      switch (cost.kind) {
        case "exileGraveyard":
          cards = need(cost.count === "X" ? xValue : cost.count, "carte(s) de ton cimetière à exiler");
          for (const c of cards) {
            if (c.zone !== "graveyard" || (cost.color && !colorsOf(g, c).includes(cost.color)) || c.ownerId !== actor.id || c.instanceId === card.instanceId || (cost.types && !cost.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(currentTypeLine(g, c))))) {
              throw new ActionError(`${cardName(g, c)} ne convient pas : il faut ${cost.count} carte(s)${cost.types ? ` ${cost.types.join("/")}` : ""} de ton cimetière à exiler.`);
            }
          }
          break;
        case "discard": {
          const n = cost.count === "X" ? xValue : cost.count;
          if (cost.random) {
            const pool = actor.zones.hand.filter((id) => id !== card.instanceId).map((id) => g.cards[id]!);
            if (pool.length < n) throw new ActionError(`Tu n'as pas assez de cartes en main pour lancer ${name}.`);
            // Au hasard (déterministe : tiré avec le générateur de la partie, puis rejoué à l'identique).
            const rest = [...pool];
            for (let k = 0; k < n; k++) {
              const r = nextRandom(g.rngState);
              g.rngState = r.state;
              cards.push(rest.splice(Math.floor(r.value * rest.length), 1)[0]!);
            }
          } else {
            cards = need(n, `carte(s)${cost.land ? " de terrain" : ""} de ta main à défausser`);
            for (const c of cards) {
              if (c.zone !== "hand" || c.ownerId !== actor.id || c.instanceId === card.instanceId || (cost.land && !/\bLand\b/.test(currentTypeLine(g, c))) || (cost.cardType && !new RegExp(`\\b${cost.cardType}\\b`, "i").test(currentTypeLine(g, c))) || (cost.colors && !cost.colors.some((k) => colorsOf(g, c).includes(k)))) throw new ActionError(`${cardName(g, c)} ne peut pas être défaussée pour lancer ${name}.`);
            }
          }
          break;
        }
        case "exileHand": {
          // March of Otherworldly Light : de zéro à toutes les cartes de cette couleur de sa main.
          cards = [...new Set(given?.cards ?? [])].map((id) => getCard(g, id));
          for (const c of cards) {
            if (c.zone !== "hand" || c.ownerId !== actor.id || c.instanceId === card.instanceId || (cost.color && !colorsOf(g, c).includes(cost.color))) throw new ActionError(`${cardName(g, c)} ne peut pas être exilée pour lancer ${name}.`);
          }
          break;
        }
        case "bounce":
        case "sacrificeMany":
        case "tapMany": {
          const n = cost.count === "X" || cost.count === "any" ? xValue : cost.count ?? 1;
          if (cost.count === "any") {
            // « Sacrifice any number of creatures » : de zéro à tous (cartes distinctes).
            cards = [...new Set(given?.cards ?? [])].map((id) => getCard(g, id));
          } else cards = need(n as number, `permanent(s) (${permanentLabel(cost.filter)})`);
          for (const c of cards) {
            if (c.zone !== "battlefield" || c.controllerId !== actor.id || !matchesPermanent(g, c, cost.filter, actor.id) || (cost.kind === "tapMany" && c.tapped)) {
              throw new ActionError(`${cardName(g, c)} ne convient pas : il faut un(e) ${permanentLabel(cost.filter)}.`);
            }
          }
          break;
        }
        case "payLife":
          if (actor.life < cost.amount) throw new ActionError(`Tu n'as pas assez de points de vie pour lancer ${name}.`);
          break;
        case "exilePermanent": {
          cards = need(1, `permanent (${permanentLabel(cost.filter)}) à exiler`);
          if (cards[0]!.zone !== "battlefield" || cards[0]!.controllerId !== actor.id || !matchesPermanent(g, cards[0]!, cost.filter, actor.id)) throw new ActionError(`${cardName(g, cards[0]!)} ne convient pas : il faut un(e) ${permanentLabel(cost.filter)}.`);
          break;
        }
        case "blight": {
          cards = need(1, "créature à qui mettre les marqueurs -1/-1");
          if (cards[0]!.zone !== "battlefield" || cards[0]!.controllerId !== actor.id || !isCreature(g, cards[0]!)) throw new ActionError(`${cardName(g, cards[0]!)} ne convient pas : il faut une créature que tu contrôles (701.68a).`);
          break;
        }
        case "choice":
          break;
        case "payMana":
          // 701.67a-b : la maîtrise de l'eau, au plus le générique de cette part du coût ; engagés tout de suite, ces permanents ne produisent pas aussi du mana.
          if (cost.waterbend) {
            cards = cartesMaitriseEau(g, actor, given?.cards ?? [], manaGenerique(cost.mana, xValue));
            for (const c of cards) tapCard(g, c);
            eau += manaGenerique(cost.mana, xValue);
            engagesEau += cards.length;
          }
          break;
        case "collectEvidence":
          cards = cartesPreuves(g, actor, given?.cards ?? [], cost.count === "targetsMv" ? chosen.reduce((n, t) => n + (t.kind === "card" && g.cards[t.id]?.zone === "battlefield" ? objectInfo(g, g.cards[t.id]!).manaValue : 0), 0) : cost.count, card.instanceId);
          break;
        case "tapPower": {
          // Collaboration : des créatures dégagées que tu contrôles, de force totale au moins N.
          cards = [...new Set(given?.cards ?? [])].map((id) => getCard(g, id));
          let total = 0;
          for (const c of cards) {
            if (c.zone !== "battlefield" || c.controllerId !== actor.id || c.tapped || !isCreature(g, c)) throw new ActionError(`${cardName(g, c)} ne convient pas : il faut une créature dégagée que tu contrôles.`);
            total += Math.max(0, creatureStats(g, c).power);
          }
          if (cards.length === 0 || total < cost.power) throw new ActionError(`Collaboration ${cost.power} : il faut engager des créatures de force totale ${cost.power} ou plus (${total} choisie).`);
          break;
        }
        case "behold":
        case "beholdExile": {
          cards = need(1, `${cost.subtype}${cost.kind === "beholdExile" ? " à exiler" : ""} (permanent que tu contrôles ou carte de ta main)`);
          const c = cards[0]!;
          const fits = (c.zone === "hand" && c.ownerId === actor.id) || (c.zone === "battlefield" && c.controllerId === actor.id);
          const data = g.cardData[c.cardId];
          if (c.instanceId === card.instanceId || !fits || !typeLineHasCreatureType(currentTypeLine(g, c), data?.faces?.[c.faceIndex]?.oracleText ?? data?.oracleText ?? "", cost.subtype)) {
            throw new ActionError(`${cardName(g, c)} ne convient pas : il faut un(e) ${cost.subtype} que tu contrôles ou dans ta main.`);
          }
          break;
        }
        case "reveal": {
          cards = need(1, `carte ${cost.subtype}${cost.incolore ? " incolore" : ""} de ta main à révéler`);
          if (cards[0]!.zone !== "hand" || cards[0]!.ownerId !== actor.id || !new RegExp(`\\b${cost.subtype}\\b`).test(currentTypeLine(g, cards[0]!)) || (cost.incolore && (colorsOf(g, cards[0]!).length > 0 || cards[0]!.instanceId === card.instanceId))) throw new ActionError(`Révèle une carte ${cost.subtype}${cost.incolore ? " incolore" : ""} de ta main.`);
          break;
        }
      }
      // 601.2f : « costs {2} less to cast for each card exiled this way » (une fois pour un coût facultatif payé).
      if (cost.less) coutReduit += cost.less * ("count" in cost && cost.count === "any" ? cards.length : 1);
      extraPlan.push({ cost, cards });
    });
    paidCost += extraMana;
    // Échappée : on exile d'autres cartes de son cimetière en plus du coût de mana.
    const escaped = gyCast?.escapeN ? escapeCards(g, actor, card, escapeExile ?? [], gyCast.escapeN) : [];
    // Opposition Agent : le mana se dépense comme s'il était de n'importe quelle couleur (tout symbole coloré devient générique).
    const payableCost = permission?.anyType || prixDonne?.toutMana === "type" ? paidCost.replace(/\{[^}]*[WUBRGC][^}]*\}/g, "{1}") : permission?.anyColor || prixDonne?.toutMana === "couleur" ? paidCost.replace(/\{[^}]*[WUBRG][^}]*\}/g, "{1}") : paidCost;
    // Aide (702.132a) : un autre joueur paie une part du coût générique total (après réductions).
    let assisted = 0;
    if (assist && assist.amount > 0) {
      const helper = g.players[assist.playerId];
      const offer = actor.assistOffer;
      if (!/^Assist\b/m.test(faceData?.oracleText ?? data.oracleText)) throw new ActionError(`${name} n'a pas l'aide (assist).`);
      if (!helper || helper.id === actor.id || !offer || offer.from === actor.id || offer.from !== helper.id || offer.turn !== g.turn.number || assist.amount > offer.amount) {
        throw new ActionError("Aide : ce joueur n'a pas proposé de payer autant ce tour.");
      }
      const generic = parseManaCost(payableCost).reduce((n, s) => n + (s.kind === "generic" ? s.amount : 0), 0) + tax - reduction - improvised.length - delved.length - coutReduit - (cutCounters.reduction + cutExile.reduction) - convoked.generic + (parseManaCost(payableCost).some((s) => s.kind === "x") ? xValue : 0);
      if (assist.amount > generic) throw new ActionError(`Aide : au plus ${Math.max(0, generic)} mana générique à payer.`);
      payMana(g, helper, `{${assist.amount}}`, 0, 0, card.instanceId, `aider à lancer ${name}`);
      assisted = assist.amount;
      delete actor.assistOffer;
      log(g, helper.id, `${helper.name} aide ${actor.name} en payant {${assisted}} pour ${name}.`);
    }
    if (eau > 0) {
      const extra = tax - reduction - improvised.length - delved.length - coutReduit - (cutCounters.reduction + cutExile.reduction) - convoked.generic - assisted;
      const max = Math.max(0, Math.min(eau, manaGenerique(payableCost, xValue) + extra));
      if (engagesEau > max) throw new ActionError(`Maîtrise de l'eau : seulement ${max} mana générique à payer.`);
      if (engagesEau === 0 && !payWith?.length) exigerChoixMaitriseEau(g, actor, payableCost, xValue, extra, max);
      coutReduit += engagesEau;
    }
    const payment = payMana(g, actor, payableCost, effects?.payLifeX ? 0 : xValue, tax - reduction - improvised.length - delved.length - coutReduit - (cutCounters.reduction + cutExile.reduction) - convoked.generic - assisted, card.instanceId, `lancer ${name}`, { typeLine, oracleText: faceData?.oracleText ?? data.oracleText, ...(card.isCommander ? { commander: true } : {}), ...(permission?.snowAnyColor ? { snowAnyColor: true } : {}), ...(permission?.incoloreLibre ? { libre: "C" } : {}), colors: faceData?.colors ?? data.colors, depuis: card.zone, kicke: kicks > 0, xImprime: /\{X\}/i.test(faceData?.manaCost ?? data.manaCost), manaValue: (faceData ? manaValueOfCost(faceData.manaCost) : data.manaValue) + xValue * ((faceData?.manaCost ?? data.manaCost).match(/\{X\}/g)?.length ?? 0) }, payWith, manaEnPlus > 0);
    noteManaSpentCasting(g, actor, payment.spent.length);
    if (lifeX > 0) payLifeCost(g, actor, lifeX);
    if (optionalLife > 0) {
      payLifeCost(g, actor, optionalLife);
      log(g, actor.id, `${actor.name} paie ${optionalLife} PV : ${name} coûte moins cher.`);
    }
    for (const p of counterCost ?? []) removeCounters(g, getCard(g, p.cardId), "+1/+1", p.n);
    // Les cartes exilées sont liées à ce sort, puis au permanent (« exiled with Gorex », 607.2).
    for (const c of cutExile.cards) {
      const exiled = moveCardTo(g, c.instanceId, "exile", "top");
      if (exiled.zone === "exile") editCardOf(g, exiled).exiledWith = card.instanceId;
    }
    if (cutExile.cards.length > 0) log(g, actor.id, `${actor.name} exile ${cutExile.cards.map((c) => cardName(g, liveCard(g, c))).join(", ")} de son cimetière pour lancer ${name} à moindre coût.`);
    if (cutCounters.total > 0) log(g, actor.id, `${actor.name} retire ${cutCounters.total} marqueur(s) +1/+1 de ses créatures pour lancer ${name}.`);
    for (const c of delved) moveCardTo(g, c.instanceId, "exile", "top");
    if (delved.length > 0) log(g, actor.id, `${actor.name} exile ${delved.map((c) => cardName(g, liveCard(g, c))).join(", ")} de son cimetière (fouille).`);
    if (permEnergy > 0) {
      spendEnergy(g, actor, permEnergy);
      log(g, actor.id, `${actor.name} paie ${permEnergy} {E} (${grant ? cardName(g, grant.source) : `valeur de mana de ${name}`}) à la place du coût de mana.`);
    }
    if (vieEnPlus > 0) {
      payLifeCost(g, actor, vieEnPlus);
      log(g, actor.id, `${actor.name} paie ${vieEnPlus} PV en plus du coût de ${name}.`);
    }
    if (topLife > 0) {
      payLifeCost(g, actor, topLife);
      log(g, actor.id, `${actor.name} paie ${topLife} PV (valeur de mana de ${name}) à la place du coût de mana${grant ? ` (${cardName(g, grant.source)})` : ""}.`);
    }
    if (alternative && effects?.alternativeLife) {
      payLifeCost(g, actor, effects.alternativeLife);
      log(g, actor.id, `${actor.name} paie ${effects.alternativeLife} PV à la place du coût de mana.`);
    }
    if (tappedForCost) {
      tapCard(g, tappedForCost);
      log(g, actor.id, `${actor.name} engage ${cardName(g, tappedForCost)} pour lancer ${name}.`);
    }
    for (const { cost, cards } of extraPlan) {
      const list = cards.map((c) => cardName(g, c)).join(", ");
      switch (cost.kind) {
        case "exileGraveyard":
          for (const c of cards) {
            const exiled = moveCardTo(g, c.instanceId, "exile", "top");
            // Redemptor Dreadnought : « if a card is exiled with it » (607.2a : la carte exilée pour payer le coût facultatif est liée au permanent).
            if (!effects && cost === optionalCost?.cost && exiled.zone === "exile") editCardOf(g, exiled).exiledWith = card.instanceId;
          }
          log(g, actor.id, `${actor.name} exile ${list} de son cimetière pour lancer ${name}.`);
          break;
        case "exileHand":
          for (const c of cards) moveCardTo(g, c.instanceId, "exile", "top");
          if (cards.length > 0) log(g, actor.id, `${actor.name} exile ${list} de sa main pour lancer ${name}.`);
          break;
        case "discard":
          log(g, actor.id, `${actor.name} défausse ${list}${cost.random ? " (au hasard)" : ""} pour lancer ${name}.`);
          defaussesDuCout.push(...cards.map((c) => defausseDeCout(g, c)));
          for (const c of cards) discardCard(g, c.instanceId, { cost: true });
          if (cost.random && cards.length > 0) emit(g, { type: "action", action: "hasard", playerId: actor.id });
          break;
        case "bounce":
          for (const c of cards) moveCardTo(g, c.instanceId, "hand", "top");
          log(g, actor.id, `${actor.name} renvoie ${list} dans sa main pour lancer ${name}.`);
          break;
        case "sacrificeMany":
          if (cards.length > 0) log(g, actor.id, `${actor.name} sacrifie ${list} pour lancer ${name}.`);
          // « Any number » : les totaux de force, d'endurance et de valeur de mana, lus avant le sacrifice (Corpse Cobble).
          if (cost.count === "any") {
            const infos = cards.map((c) => sacrificedInfo(g, c));
            sacrificedTotal = { power: infos.reduce((n, i) => n + i.power, 0), toughness: infos.reduce((n, i) => n + i.toughness, 0), manaValue: infos.reduce((n, i) => n + i.manaValue, 0), count: infos.length };
          }
          for (const c of cards) sacrificeCost(g, c);
          break;
        case "tapMany":
          for (const c of cards) tapCard(g, c);
          if (cost.count === "any") engagesPourLeCout = cards.length;
          if (cards.length > 0) log(g, actor.id, `${actor.name} engage ${list} pour lancer ${name}.`);
          break;
        case "payLife":
          payLifeCost(g, actor, cost.amount);
          break;
        case "reveal":
          // « the revealed card's power / mana value » : notées telles qu'elles sont en payant le coût (608.2h).
          if (cost.incolore) {
            const { power, manaValue } = objectInfo(g, cards[0]!);
            revelee = { power, manaValue };
          }
          log(g, actor.id, `${actor.name} révèle ${list} pour lancer ${name}.`);
          break;
        case "behold": {
          // Dragon's Fire : « the power of that card or creature », telle qu'elle est en payant le coût (608.2h).
          const { power, manaValue } = objectInfo(g, cards[0]!);
          revelee = { power, manaValue };
          log(g, actor.id, `${actor.name} choisit ${list} (behold) pour lancer ${name}.`);
          break;
        }
        case "exilePermanent":
          for (const c of cards) moveCardTo(g, c.instanceId, "exile", "top");
          log(g, actor.id, `${actor.name} exile ${list} pour lancer ${name}.`);
          break;
        case "blight":
          for (const c of cards) addCounters(g, c, "-1/-1", cost.count === "X" ? xValue : cost.count);
          log(g, actor.id, `${actor.name} met ${cost.count === "X" ? xValue : cost.count} marqueur(s) -1/-1 sur ${list} pour lancer ${name}.`);
          break;
        case "choice":
          break;
        case "payMana":
          if (cards.length > 0) log(g, actor.id, `${actor.name} engage ${list} (maîtrise de l'eau) pour lancer ${name}.`);
          break;
        case "collectEvidence":
          exilerPreuves(g, actor.id, cards);
          log(g, actor.id, `${actor.name} rassemble des preuves : exile ${list} de son cimetière pour lancer ${name}.`);
          break;
        case "tapPower":
          for (const c of cards) tapCard(g, c);
          log(g, actor.id, `${actor.name} engage ${list} (collaboration) pour lancer ${name}.`);
          break;
        case "beholdExile":
          for (const c of cards) {
            const exiled = moveCardTo(g, c.instanceId, "exile", "top");
            if (exiled.zone === "exile") editCardOf(g, exiled).exiledWith = card.instanceId;
          }
          log(g, actor.id, `${actor.name} exile ${list} pour lancer ${name}.`);
          break;
      }
    }
    if (discardedForCost) {
      log(g, actor.id, `${actor.name} défausse ${cardName(g, discardedForCost)} pour lancer ${name}.`);
      defaussesDuCout.push(defausseDeCout(g, discardedForCost));
      discardCard(g, discardedForCost.instanceId, { cost: true });
    }
    // Grab the Prize, Nahiri's Wrath : « if the discarded card wasn't a land card », lu à la résolution (608.2h).
    if (defaussesDuCout.length > 0) card.defausseesEnCout = defaussesDuCout;
    else delete card.defausseesEnCout;
    // Quilled Greatwurm : le joueur choisit un à un les marqueurs retirés parmi ses créatures.
    if (aRetirer) {
      const removed: string[] = [];
      for (let i = 0; i < aRetirer; i++) {
        const options = counterHolders.flatMap((c) => Object.entries(c.counters).filter(([, n]) => n > 0).map(([kind]) => ({ id: `${c.instanceId}|${kind}`, cardId: c.instanceId, label: `${cardName(g, c)} : marqueur ${counterLabel(kind)} (${c.counters[kind]})` })));
        if (options.length === 0) break;
        const pick = options.length === 1 ? options[0]!.id : askReplacementChoice(actor.id, `${name} : marqueur à retirer (${i + 1}/${aRetirer})`, options, options[0]!.id);
        const [cid, kind] = [pick.slice(0, pick.indexOf("|")), pick.slice(pick.indexOf("|") + 1)];
        if (removeCounters(g, g.cards[cid]!, kind, 1) > 0) removed.push(`${cardName(g, g.cards[cid]!)} (${counterLabel(kind)})`);
      }
      log(g, actor.id, `${actor.name} retire ${removed.length} marqueur(s) pour lancer ${name}${gyCast ? " depuis son cimetière" : ""} : ${removed.join(", ")}.`);
    }
    for (const c of flashTapped) {
      tapCard(g, c);
      log(g, actor.id, `${actor.name} engage ${cardName(g, c)} (flash de ${name}).`);
    }
    for (const c of altTapped) {
      tapCard(g, c);
      log(g, actor.id, `${actor.name} engage ${cardName(g, c)} (coût alternatif de ${name}).`);
    }
    const returnedStats = returned ? sacrificedInfo(g, returned) : undefined;
    if (altPaid) payerCoutAlternatif(g, actor, altPartsDue, altPaid, name);
    if (splicePaid) payerCoutAlternatif(g, actor, spliceParts, splicePaid, name, "raccord");
    for (const c of escalateTapped) {
      tapCard(g, c);
      log(g, actor.id, `${actor.name} engage ${cardName(g, c)} (escalade de ${name}).`);
    }
    for (const c of replicateTapped) {
      tapCard(g, c);
      log(g, actor.id, `${actor.name} engage ${cardName(g, c)} (réplique de ${name}).`);
    }
    for (const c of conspired) {
      tapCard(g, c);
      log(g, actor.id, `${actor.name} engage ${cardName(g, c)} (conspiration de ${name}).`);
    }
    if (casualtyVictim) {
      log(g, actor.id, `${actor.name} sacrifie ${cardName(g, casualtyVictim)} (victime).`);
      sacrificeCost(g, casualtyVictim);
    }
    if (offered) {
      log(g, actor.id, `${actor.name} sacrifie ${cardName(g, offered)} (offrande de ${name}).`);
      sacrificeCost(g, offered);
    }
    if (bargained) {
      log(g, actor.id, `${actor.name} sacrifie ${cardName(g, bargained)} (Bargain).`);
      sacrificeCost(g, bargained);
    }
    // Eldritch Evolution : la créature sacrifiée telle qu'elle était (dernières informations connues).
    // Corpse Lunge, Induce Despair : la seule carte exilée ou révélée pour payer un coût supplémentaire (« the exiled card's power »).
    const costCards = extraPlan.flatMap((p) => (p.cost.kind === "payLife" ? [] : p.cards.map((c) => g.cards[c.instanceId] ?? c)));
    const costObject = sacrificed ?? (costCards.length === 1 ? costCards[0] : undefined);
    const sacrificedStats = costObject ? sacrificedInfo(g, costObject) : undefined;
    if (sacrificed) {
      const sacName = cardName(g, sacrificed);
      sacrificeCost(g, sacrificed);
      log(g, actor.id, `${actor.name} sacrifie ${sacName}.`);
    }

    if (exiled) {
      const exiledName = cardName(g, exiled);
      moveCardTo(g, exiled.instanceId, "exile", "top");
      log(g, actor.id, `${actor.name} exile ${exiledName} de sa main ${evokeCost ? "pour l'évocation" : `(coût alternatif de ${name})`}.`);
    }
    if (alternative && effects?.alternativeOthersLife) {
      for (const pid of g.turnOrder) {
        if (pid === actor.id || g.players[pid]!.hasConceded) continue;
        log(g, actor.id, `${actor.name} fait gagner ${effects.alternativeOthersLife} PV à ${g.players[pid]!.name} (coût alternatif de ${name}).`);
        changeLife(g, pid, effects.alternativeOthersLife);
      }
    }
    if (lifeFoe && effects?.alternativeOpponentLife) {
      log(g, actor.id, `${actor.name} fait gagner ${effects.alternativeOpponentLife} PV à ${lifeFoe.name} (coût alternatif de ${name}).`);
      changeLife(g, lifeFoe.id, effects.alternativeOpponentLife);
    }
    if (squadPaid.length > 0) {
      log(g, actor.id, `${actor.name} ${kickInfo?.discard ? "défausse" : "exile de son cimetière"} ${squadPaid.map((c) => cardName(g, c)).join(", ")} (escouade de ${name}).`);
      for (const c of squadPaid) {
        if (kickInfo?.discard) discardCard(g, c.instanceId, { cost: true });
        else moveCardTo(g, c.instanceId, "exile", "top");
      }
    }
    if (escaped.length > 0) {
      // Skyway Robber : « cards exiled with this creature » : celles exilées pour sa dernière échappée seulement (607.2a, 400.7).
      const liees = /^This creature escapes with ".*exiled with/m.test(data.oracleText ?? "");
      if (liees) for (const x of Object.values(g.cards)) if (x.exiledWith === cardId) delete editCardOf(g, x).exiledWith;
      for (const c of escaped) {
        const exilee = moveCardTo(g, c.instanceId, "exile", "top");
        if (liees && exilee.zone === "exile") editCardOf(g, exilee).exiledWith = cardId;
      }
      log(g, actor.id, `${actor.name} exile ${escaped.map((c) => cardName(g, liveCard(g, c))).join(", ")} de son cimetière (échappée).`);
    }
    // Conduit of Worlds : plus aucun autre sort ce tour.
    if (permission?.alone) actor.noMoreSpellsTurn = g.turn.number;
    const stormCount = spellsCastThisTurn(g);
    actor.spellsCast = { turn: g.turn.number, count: castThisTurn + 1 };
    actor.castNames = [...(actor.castNames ?? []), faceData?.name ?? data.name];
    const fromHand = card.zone === "hand";
    const fromZone = card.zone === "graveyard" || card.zone === "exile" || card.zone === "library" ? card.zone : undefined;
    const cast = moveCardTo(g, cardId, "stack", "top", { controllerId: actor.id });
    cast.stormCount = stormCount;
    if (manaEnPlus > 0) cast.enterExtraCounters = [...(cast.enterExtraCounters ?? []), { kind: "+1/+1", n: manaEnPlus }];
    if (payment.riders.length > 0) applyCommanderManaRiders(g, actor, cast, payment.riders);
    usePlayPermission(g, actor, cast, topCast, gyPlay, fromZone === "exile");
    consumeOneOf(g, permission?.oneOf, cast.instanceId);
    // Sunburst, converge (702.44a) : couleurs de mana dépensées (le mana incolore ne compte pas).
    const colorsSpent = new Set(payment.spent.filter((t) => /^[WUBRG]$/.test(t))).size;
    if (colorsSpent > 0) cast.colorsSpent = colorsSpent;
    else delete cast.colorsSpent;
    // Compléaté (702.150a) : des PV payés pour des symboles phyrexians font arriver le planeswalker avec deux marqueurs de loyauté de moins par symbole.
    if (/\bPlaneswalker\b/.test(typeLine) && /^compleated\b/im.test(faceData?.oracleText ?? data.oracleText)) {
      const printed = parseInt(faceData?.loyalty ?? data.loyalty ?? "", 10);
      if (payment.life > 0 && Number.isFinite(printed)) cast.startingLoyalty = Math.max(0, printed - payment.life);
      else delete cast.startingLoyalty;
    }
    // « if {B}{B} was spent to cast it » : le mana dépensé reste noté sur le permanent (603.4, vérifié au déclenchement).
    cast.manaSpentCast = payment.spent.filter((t) => /^[WUBRGC]$/.test(t)).join("");
    cast.snowSpentCast = payment.snowSpent.join("");
    if (Object.keys(payment.origin).length > 0) cast.originSpentCast = payment.origin;
    else delete cast.originSpentCast;
    // Zinnia : le sort garde le rejeton « gagné en le lançant », même si elle quitte ensuite le champ de bataille.
    if (!kickerImprime && kickInfo?.offspring) cast.rejetonDonne = kickInfo.mana!;
    else delete cast.rejetonDonne;
    if (delved.length > 0) cast.fouillees = delved.map((c) => c.instanceId);
    else delete cast.fouillees;
    if (fromHand) cast.castFromHand = true;
    if (fromZone === "library") cast.castFromLibrary = true;
    else delete cast.castFromLibrary;
    if (fromZone === "exile") cast.castFromExile = true;
    else delete cast.castFromExile;
    if (fromZone === "graveyard") cast.castFromGraveyard = true;
    else delete cast.castFromGraveyard;
    const castCost = faceData?.manaCost ?? data.manaCost;
    const record: CastRecord = {
      cardId: cast.instanceId,
      typeLine: typesDonnesAuxSorts(g, actor.id, typeLine),
      colors: faceData ? colorsOfCost(faceData.manaCost) : data.colors,
      manaValue: (faceData ? manaValueOfCost(faceData.manaCost) : data.manaValue) + xValue * (castCost.match(/\{X\}/g)?.length ?? 0),
      fromHand,
      hasX: /\{X\}/.test(castCost),
      ...(RE_CHANGELIN.test(faceData?.oracleText ?? data.oracleText) || (/\bCreature\b/.test(typeLine) && everyCreatureTypeSpells(g, actor.id)) ? { changeling: true } : {}),
      ...(fromZone ? { zone: fromZone } : {}),
      manaSpent: payment.spent.length + assisted,
      ...(colorsSpent > 0 ? { colorsSpent } : {}),
      ...(Object.keys(payment.origin).length > 0 ? { origines: Object.keys(payment.origin) } : {}),
    };
    const history = actor.castHistory?.turn === g.turn.number ? actor.castHistory.spells : [];
    actor.castHistory = { turn: g.turn.number, spells: [...history, record] };
    consumeFlashGrant(g, actor.id, spellInfo);
    if (offTiming && selfFlash?.sacrifice) cast.sacrificeAtCleanup = true;
    if (tardisCascade) delete actor.nextSpellCascade;
    delete actor.prochainSortEnPv;
    // Le prochain sort de cette sorte, payé ou non : l'offre ne vaut que pour lui.
    if (sortOffert(g, actor.id, typeLine, faceData?.colors ?? data.colors)) delete actor.prochainSortGratuit;
    if (nextGrants.length > 0) delete actor.nextSpellGrants;
    if (gagnes.length > 0) actor.prochainSortGagne = actor.prochainSortGagne!.filter((x) => !gagnes.includes(x));
    if (incontrable >= 0) actor.sortsIncontrables = actor.sortsIncontrables!.filter((_, i) => i !== incontrable);
    // Rain of Riches : « … that mana from a Treasure was spent to cast has cascade » : connu une fois le coût payé.
    if (record.origines) spellGrants.push(...grantedSpellKeywords(g, actor.id, typeLine, fromHand ? "hand" : (fromZone ?? "command"), earlierSpells, { colorless: record.colors.length === 0, manaValue: record.manaValue, colors: record.colors, origines: record.origines, commandant: !!card.isCommander }));
    if (spellGrants.length > 0) cast.spellGrants = spellGrants;
    else delete cast.spellGrants;
    emit(g, { type: "cast", playerId: actor.id, cardId: cast.instanceId, typeLine, spell: record });
    cast.faceIndex = faceIndex;
    // 722.3c, 601.2i : le permanent préparé perd sa désignation quand la copie de son sort est lancée.
    if (cast.prepareCopyOf) {
      const from = g.cards[cast.prepareCopyOf];
      if (from?.prepared === cast.instanceId) delete editCardOf(g, from).prepared;
      delete cast.prepareCopyOf;
    }
    if (alternative) cast.alternative = true;
    if (castAlt) {
      cast.castAlt = castAlt;
      cast.castAltTurn = g.turn.number;
    }
    if (returnedAttack) cast.sneakAttack = returnedAttack;
    if (castAlt === "warp") noteFait(g, { k: "distorsion", p: actor.id });
    // Prototype (702.160b) : sur la pile et sur le champ de bataille, coût de mana, couleur, force et endurance du prototype.
    if (castAlt === "prototype") {
      cast.originalCardId = cast.cardId;
      cast.cardId = prototypeData(g, cast.cardId);
    }
    if (evokeCost) cast.evoked = true;
    if (kicks > 0) {
      cast.kicked = true;
      cast.kickCount = kicks;
      if (kickedWith.length) cast.kickedWith = kickedWith.map((i) => kickOptions![i]!);
    }
    if (kickState.extraPaid) cast.extraPaid = true;
    if (gift !== undefined) {
      cast.giftTo = gift;
      log(g, actor.id, `${actor.name} promet un cadeau à ${g.players[gift]!.name}.`);
    }
    if (engagesPourLeCout !== undefined) cast.engagesPourLeCout = engagesPourLeCout;
    if (sacrificedStats ?? returnedStats ?? sacrificedTotal) cast.sacrificedStats = sacrificedStats && sacrificedTotal ? { ...sacrificedStats, count: sacrificedTotal.count } : (sacrificedStats ?? returnedStats ?? sacrificedTotal);
    if (bargained) cast.bargained = true;
    if (permission?.foretell) cast.foretold = true;
    if (permission?.reason === "folie") cast.castAlt = "madness";
    if (permission?.proprietairePerd) {
      const de = permission.proprietairePerd.sourceId;
      const nomSource = g.cards[de] ? cardName(g, g.cards[de]!) : permission.reason;
      poserReflexe(g, g.cards[de] ?? cast, {
        sourceId: de, sourceName: nomSource, controllerId: actor.id, eventCardId: cast.instanceId,
        eventAmount: (faceData ? manaValueOfCost(faceData.manaCost) : data.manaValue) + xValue * ((faceData?.manaCost ?? data.manaCost).match(/\{X\}/g)?.length ?? 0),
        text: "When you cast a spell this way, its owner loses life equal to its mana value.",
        effects: [{ type: "preconsLot5b", op: { op: "proprietairePerd" } }],
      });
      log(g, actor.id, `${nomSource} se déclenche.`);
    }
    if (permission?.marqueurSurSource && g.cards[permission.marqueurSurSource]?.zone === "battlefield") addCounters(g, g.cards[permission.marqueurSurSource]!, "+1/+1", 1);
    if (gyCast?.exile || permission?.exileInstead) cast.exileIfLeaves = true;
    if (revelee) cast.revelee = revelee;
    if (permission?.dessousInstead) cast.dessousSiCimetiere = true;
    if (gyCast) log(g, actor.id, `${actor.name} lance ${name} depuis son cimetière (${gyCast.reason}) pour ${gyCast.mana}${gyCast.escapeN ? ` et ${gyCast.escapeN} cartes exilées` : ""}.`);
    if (permission?.suspend) cast.suspendCast = true;
    if (permission?.gainsSiCreature && /\bCreature\b/.test(typeLine)) cast.enterGains = structuredClone(permission.gainsSiCreature);
    if (permission?.entersTapped) cast.entersTappedOnce = true;
    if (gyCast?.escapeN) cast.escaped = true;
    if (spec?.maxWithCommander !== undefined && withCommander) cast.castWithCommander = true;
    // « If you controlled a Faerie as you cast this spell » (601.2i) : la réponse est donnée maintenant, et gardée jusqu'à la résolution.
    for (const e of effects?.effects ?? []) if (e.ifCond && e.condNote?.startsWith(NOTE_AU_LANCEMENT)) (cast.condLancement ??= {})[e.condNote] = staticConditionHolds(g, e.ifCond, { ...cast, controllerId: actor.id });
    if (effects?.effects.some((e) => e.type === "preconsLot5c" && e.op.op === "piocherSelonLancement")) cast.nombreAuLancement = thresholdValue(g, { q: { greatest: "power", filter: { types: ["creature"], notTypes: [], controller: "you" } } }, actor.id, cast.instanceId);
    // 601.2d : le total à répartir (« where X is … ») est fixé avec la répartition, en lançant le sort.
    const rang = effects?.targets.findIndex((s) => s.maxOf !== undefined) ?? -1;
    if (rang >= 0 && effects!.effects.some((e) => (e.type === "damageDivided" || e.type === "countersDivided") && e.from === rang && typeof e.amount === "object")) cast.nombreAuLancement = totalReparti;
    if (earlyModes) {
      cast.modes = { chosen: earlyModes };
      // « Whenever you face a dilemma » : choisir un ou plusieurs modes d'un sort ou d'une capacité.
      if (earlyModes.length > 0) emit(g, { type: "action", action: "dilemme", playerId: actor.id, cardId: cast.instanceId });
      log(g, actor.id, `${actor.name} choisit : ${earlyModes.map((i) => `« ${parsedEffects!.modes!.list[i]!.label} »`).join(", ")}.`);
    }
    const what = chooseTypeOf(data, faceIndex);
    const chosenOne = what ? checkChosenType(what, chosenType, chooseOptionsOf(data, faceIndex)) : undefined;
    if (chosenOne) cast.chosenType = chosenOne;
    // Bataille : son contrôleur choisit l'adversaire qui la protège (règle 310.4).
    if (/\bBattle\b/.test(typeLine)) {
      const foes = opponentsOf(g, actor.id).map((p) => p.id);
      if (protector !== undefined && !foes.includes(protector)) throw new ActionError("Le protecteur d'une bataille est un de tes adversaires.");
      if (protector !== undefined) cast.protectorId = protector;
    }
    // Lecture anticipée : le chapitre de départ (1 par défaut).
    const chapters = sagaChapters(data, faceIndex);
    if (chapter !== undefined && chapters > 0 && hasReadAhead(g, actor.id, faceData?.oracleText ?? data.oracleText)) {
      if (!Number.isInteger(chapter) || chapter < 1 || chapter > chapters) throw new ActionError(`Choisis un chapitre entre 1 et ${chapters}.`);
      cast.chapter = chapter;
    }
    if (aura || mutating) cast.targets = [{ ...chosen[0]! }];
    if (effects) cast.targets = effects.targets.length > 0 ? chosen.map((t) => ({ ...t })) : [];
    // Aussi pour un permanent : « enters with X +1/+1 counters on it ».
    if (x !== undefined && (effects || xValue > 0)) cast.xValue = xValue;
    emitTargeted(g, cast);
    const paidParts = [payment.spent.length > 0 ? formatMana(payment.spent) : "", payment.life + lifeX > 0 ? `${payment.life + lifeX} PV` : ""].filter(Boolean);
    const paid = paidParts.length > 0 ? `en payant ${paidParts.join(" et ")}` : "sans payer de mana";
    // La réduction générique ne dépasse pas le générique du coût (601.2f) : rien à dire quand le coût n'en a pas.
    const genericLeft = parseManaCost(payableCost).reduce((n, s) => n + (s.kind === "generic" ? s.amount : s.kind === "x" ? xValue : 0), 0) + tax;
    const appliedReduction = Math.min(reduction, Math.max(0, genericLeft));
    const details = [
      x !== undefined ? `X = ${xValue}` : "",
      alternative ? (effects?.overload ? "surcharge" : effects?.cleave ? "pourfendre" : effects?.awaken ? "éveil" : "coût alternatif") : "",
      evokeCost ? "évocation" : "",
      grant ? `coût alternatif : ${cardName(g, grant.source)}` : "",
      isAltKeyword(castAlt) ? `${ALT_KEYWORD_FR[castAlt]} ${altCost}${altGy ? ", depuis le cimetière" : ""}` : "",
      kicks > 0 ? (kickedWith.length ? `kicker ${kickedWith.map((i) => kickOptions![i]!).join(" et ")}` : kickInfo?.squad ? `escouade${kickInfo.mana ? ` ${kickInfo.mana}` : ""} × ${kicks}` : kickInfo?.mana ? `${kickInfo.multi ? "multikicker" : "kicker"} ${kickInfo.mana}${kicks > 1 ? ` × ${kicks}` : ""}` : "kicker") : "",
      fromCommand ? "depuis la zone de commandement" : "",
      permission ? `${permission.reason}${permission.free ? ", sans payer son coût" : permission.foretell ? ` pour ${permission.foretell}` : ""}` : "",
      permission?.costMore ? `{${Math.abs(permission.costMore)}} de ${permission.costMore > 0 ? "plus" : "moins"}` : tax > 0 ? `taxe de commandant {${tax}}` : "",
      appliedReduction > 0 ? `réduction de {${appliedReduction}}` : "",
      reduction < 0 ? `surcoût de {${-reduction}}` : "",
    ]
      .filter(Boolean)
      .join(", ");
    const aimed = cast.targets && cast.targets.length > 0 ? ` sur ${cast.targets.map((t) => targetName(g, t)).join(", ")}` : "";
    log(g, actor.id, `${actor.name} lance ${cardName(g, cast)}${aimed}${details ? ` (${details})` : ""} ${paid}.`);
    // Victime (702.153a) et réplique (702.56a) : les coûts payés ; leurs capacités déclenchées « When you cast this spell » font les copies.
    if (casualtyVictim) cast.casualtyPaid = true;
    if (conspired.length > 0) cast.conspirePaid = true;
    if (kicks > 0 && printedKicker?.replicate) cast.replicatePaid = kicks;
    const copiees = extraPlan.reduce((n, p) => n + (p.cost.kind === "sacrificeMany" && p.cost.copies ? p.cards.length : 0), 0);
    if (copiees > 0) cast.replicatePaid = copiees;
  }
};


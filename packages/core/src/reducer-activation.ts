import { assertManaPermis, assertPeutAgir } from "./declaration.js";
import { statiquesActifs } from "./remplacements-actifs.js";
import { ensembleConvient, libelleEnsemble } from "./couts-ensembles.js";
import { annoncerDes } from "./reducer-divers.js";
import { lancerDes } from "./des.js";
import { poserHote } from "./hote-evenement.js";
import { objetInterdit } from "./interdits-objet.js";
import { activerInterdit } from "./statics-interdits.js";
import { editCard, editCardOf, liveCard } from "./etat-copie.js";
import { type ManaSource } from "./actions.js";
import { counterLabel } from "./counters.js";
import { CANT_CREW } from "./restrictions-combat.js";
import { DETAINED, CANT_ACTIVATE, CANT_ACTIVATE_NONMANA } from "./text.js";
import { shuffleInPlace } from "./rng.js";
import { type ActivatedAbility, coutEnX, reduceGenericCost, subtractManaCost } from "./activated.js";
import { isActivePlayer } from "./modes.js";
import { TURN_STEPS } from "./turn.js";
import { formatMana, isManaType, parseManaCost, type ManaType } from "./mana.js";
import { thresholdValue, isLegalTarget, targetSetError, cibleDuMot, specAt, rangCible, rangerCibles, rangsValides, matchesPermanent, matchesCardInHand, permanentLabel, type Target, graveyardLabel } from "./effects.js";
import { abilitiesOf, abilitiesOfCard } from "./triggers.js";
import { coutZeroPermis } from "./statics-couts-donnes.js";
import { abilityKeywordOf } from "./statics-couts.js";
import { staticsOfKind, hasCreatureType, activationRestriction, countersForbiddenOn, staticConditionHolds, momentTient, abilitiesAsThoughHaste, loyaltyActivationsAllowed, loyaltyExtraCost, loyaltyAtInstantSpeed, lostPrintedAbilities, typeLineHasCreatureType, grantedTo, crewCost, crewPower, abilityCostReduction, abilityCostReductionEach, abilityCostMods, equipCostRules, countValue } from "./statics.js";
import { textBoxOf } from "./layers.js";
import { creatureStats, hasKeyword, isCreature, sacrificedInfo } from "./combat.js";
import { type CardInstance, type CardInstanceId, type CarteDuCout, type GameState, type PlayerState } from "./types.js";
import type { MoveRecord } from "./spell-exec/context.js";
import { defausseDeCout, discardCard, getCard, millTop, moveCardTo } from "./reducer-zones.js";
import { ActionError } from "./reducer-types.js";
import { emitTargeted, emplacementsCibles, legalModes, modesMin, splitSecondSpell, targetName } from "./reducer-cibles.js";
import { askOrderByChoice, copierLePaye, cardName, log, plural } from "./reducer-divers.js";
import { COMBAT_STEPS, erreurCibleParJoueur, payLifeCost, requiredTargets, sacrificeCost, spendEnergy, tapCard, untap } from "./reducer-permanents.js";
import { cleActivation, commanderColorCount, commanderColors, controlsCommander, modalAtStack } from "./reducer-sorts.js";
import { assertSorceryTiming, currentTypeLine } from "./reducer-mana.js";
import { addRevealed, announceReveal, emit, emitUnattached, newInstance } from "./reducer-instances.js";
import { V } from "./reducer-variables.js";
import { ciblesDesAutres, filtreASacrifier } from "./activation-choix.js";
import { askReplacementChoice } from "./replacement.js";
import { payMana } from "./reducer-pile.js";
import { addCounters, avecPoseur, copiable, removeCounters, setCounter } from "./reducer-marqueurs.js";
import { applySpellEffects } from "./reducer-effets.js";
import { opponentsOf } from "./reducer-degats.js";
import { cartesMaitriseEau, cartesPreuves, creaturesAFletrir, exigerChoixMaitriseEau, exilerPreuves, fletrir, manaGenerique } from "./reducer-mots-cles-cout.js";
import { filtreCimetiereX, halve } from "./effects-match.js";
import { donneurDe } from "./donneur.js";
import { cartesLiees } from "./spell-exec/lancer-gratuit.js";
import { RE_SUFFIXE_QUE_TU_CONTROLES } from "./motifs-phrases.js";
import { statiquesEnVigueur } from "./statiques-en-vigueur.js";

/** 609.4b : le mana qui paie cette capacité comme s'il était de toute couleur (Manascape Refractor ; Grell Philosopher : le bleu, pour les capacités données ce tour). */
function manaLibre(g: GameState, card: CardInstance, ability: ActivatedAbility): { libre?: true | string } {
  const soi = staticsOfKind(g, card, "activationsToutesCouleurs").find((s) => s.kind === "activationsToutesCouleurs" && !s.tesCreatures);
  if (soi?.kind === "activationsToutesCouleurs") return { libre: soi.de ?? true };
  if (card.zone === "battlefield" && isCreature(g, card) && statiquesEnVigueur(g, card.controllerId, "activationsToutesCouleurs").some((a) => a.s.tesCreatures)) return { libre: true };
  const don = card.manaPourCapacites;
  return don?.turn === g.turn.number && don.textes.includes((ability.texteDonne ?? ability.text).trim()) ? { libre: don.couleur } : {};
}

export function activateAbility(
  g: GameState,
  actor: PlayerState,
  cardId: CardInstanceId,
  index: number,
  targets: Target[],
  sacrificeId: CardInstanceId | undefined,
  color: ManaType | undefined,
  exileIds: CardInstanceId[] = [],
  crewIds: CardInstanceId[] = [],
  moreSacrificeIds: CardInstanceId[] = [],
  discardIds: CardInstanceId[] = [],
  tapIds: CardInstanceId[] = [],
  payWith?: ManaSource[],
  xDonne?: number,
  counterPicks: { id: CardInstanceId; kind: string }[] = [],
  revealIds: CardInstanceId[] = [],
  blightId?: CardInstanceId,
): void {
  let card = getCard(g, cardId);
  const ability = card.faceDown ? undefined : abilitiesOfCard(g, card).activated[index];
  if (!ability) throw new ActionError("Capacité inconnue.");
  // 605.3b : une capacité de mana que le moteur ne sait pas exécuter ici (Exotic Orchard, Fellwar Stone, Thriving…) ne passe jamais par la pile ni par cette action :
  // elle s'engage par la voie du mana (`cardManaDetailed`).
  if (ability.mana && ability.effects.effects.length === 0) throw new ActionError(`${cardName(g, card)} : c'est une capacité de mana, elle s'engage en payant du mana (605.3b), pas en l'activant.`);
  // 702.61a seconde scindée : pas de capacité activée autre qu'une capacité de mana tant que le sort est sur la pile.
  // Une action spéciale (116.2c) n'est pas une capacité activée : ni la seconde scindée (702.61b) ni un « can't be activated » ne l'arrêtent.
  const split = ability.mana || ability.speciale ? undefined : splitSecondSpell(g);
  if (split) throw new ActionError(`Seconde scindée : tant que ${split} est sur la pile, aucune capacité autre que de mana ne peut être activée.`);
  // Au-delà des capacités imprimées : une capacité activée gagnée (couche 6), dont le texte suit la capacité sur la pile.
  const grantedActivation = index >= abilitiesOf(g.cardData[card.cardId], card.faceIndex).activated.length || lostPrintedAbilities(g, card) || textBoxOf(g, card) ? (ability.texteDonne ?? ability.text) : undefined;
  const name = cardName(g, card);
  if (ability.zone === "battlefield") {
    const auCimetiere = ability.aussiCimetiere && card.zone === "graveyard" && card.ownerId === actor.id;
    if (!auCimetiere && (card.zone !== "battlefield" || (card.controllerId !== actor.id && !ability.anyPlayer))) throw new ActionError(`Tu ne contrôles pas ${name}.`);
    if (ability.onlyOpponents && !opponentsOf(g, card.controllerId).some((p) => p.id === actor.id)) throw new ActionError(`Seuls les adversaires du contrôleur de ${name} peuvent activer cette capacité.`);
    if (ability.joueurAttaque && (g.turn.step !== "declareAttackers" || g.combat?.attackers[card.instanceId] !== actor.id || g.combat?.attackTargets?.[card.instanceId])) throw new ActionError(`Seul le joueur que ${name} attaque peut activer cette capacité, pendant l'étape de déclaration des attaquants.`);
    const locked = ability.speciale ? null : activationRestriction(g, actor.id, card, { mana: !!ability.mana, loyaute: ability.cost.loyalty !== undefined });
    if (locked) throw new ActionError(locked);
    const mute = grantedTo(g, card).keywords;
    if (!ability.speciale && (mute.includes(DETAINED) || mute.includes(CANT_ACTIVATE) || mute.includes(CANT_ACTIVATE_NONMANA))) throw new ActionError(`${name} ne peut pas activer de capacité : ses capacités activées ne peuvent pas être activées.`);
    if (ability.cost.tap && objetInterdit(mute, "activerEngager")) throw new ActionError(`${name} : ses capacités avec {T} dans leur coût ne peuvent pas être activées.`);
  } else if ((card.zone !== ability.zone && !(ability.commandZone && card.zone === "command" && card.isCommander)) || card.ownerId !== actor.id) {
    throw new ActionError(ability.zone === "hand" ? "Cette capacité s'active depuis ta main." : ability.zone === "command" ? "Cette capacité s'active depuis ta zone de commandement." : ability.zone === "exile" ? "Cette capacité ne s'active que si la carte est suspendue, en exil." : `Cette capacité s'active depuis ton cimetière.`);
  }
  if (ability.zone !== "battlefield") {
    const locked = activerInterdit(g, actor.id, { mana: !!ability.mana, loyaute: false, zone: card.zone });
    if (locked) throw new ActionError(locked);
  }
  // Moment : vitesse de rituel, ou dès qu'on a la priorité (les capacités de mana, à tout moment).
  // Overwhelming Splendor : le joueur enchanté n'active que des capacités de mana et de loyauté.
  if (!ability.mana && ability.cost.loyalty === undefined && !ability.speciale && statiquesActifs(g, undefined, "enchanteSansActivees").some((a) => a.source.attachedPlayer === actor.id)) {
    throw new ActionError("Un effet t'empêche d'activer des capacités qui ne sont ni de mana ni de loyauté.");
  }
  if (ability.ownTurn && !isActivePlayer(g, actor.id)) throw new ActionError("Cette capacité ne s'active que pendant ton tour.");
  if (ability.onlyDraw && g.turn.step !== "draw") throw new ActionError("Cette capacité ne s'active que pendant ton étape de pioche.");
  if (ability.beforeEndStep && ["end", "cleanup"].includes(g.turn.step)) throw new ActionError("Cette capacité ne s'active que pendant ton tour, avant l'étape de fin de tour.");
  if (ability.notInCombat && COMBAT_STEPS.includes(g.turn.step)) throw new ActionError("Cette capacité ne s'active pas pendant le combat.");
  if (ability.onlyCombat && !COMBAT_STEPS.includes(g.turn.step)) throw new ActionError("Cette capacité ne s'active que pendant le combat.");
  if (ability.beforeAttackers && !["untap", "upkeep", "draw", "main1", "beginCombat"].includes(g.turn.step)) {
    throw new ActionError("Cette capacité ne s'active que pendant ton tour, avant la déclaration des attaquants.");
  }
  if (ability.beforeCombatDamage && TURN_STEPS.indexOf(g.turn.step) >= TURN_STEPS.indexOf("combatDamage")) throw new ActionError("Cette capacité ne s'active qu'avant l'étape de blessures de combat.");
  if (ability.onlyUpkeep && g.turn.step !== "upkeep") throw new ActionError("Cette capacité ne s'active que pendant ton entretien.");
  if (ability.ifCommander && !controlsCommander(g, actor.id)) throw new ActionError("Il faut contrôler ton commandant pour activer cette capacité.");
  if (ability.boast && card.attackedTurn !== g.turn.number) throw new ActionError(`${name} n'a pas attaqué ce tour : sa fanfaronnade (boast) ne peut pas être activée.`);
  if (ability.ifAttached && !(card.attachedTo && g.cards[card.attachedTo]?.zone === "battlefield")) throw new ActionError(`${name} n'est attaché à aucune créature.`);
  if (ability.ifBlessing && !actor.citysBlessing) throw new ActionError("Il faut avoir la bénédiction de la cité pour activer cette capacité.");
  if (ability.maxSpeed && (actor.speed ?? 0) < 4) throw new ActionError("Vitesse maximale : il faut que ta vitesse soit de 4 pour activer cette capacité.");
  if (ability.activateIf && !staticConditionHolds(g, ability.activateIf, card)) throw new ActionError("La condition d'activation n'est pas remplie.");
  if (ability.quand && !momentTient(g, ability.quand, actor.id, card)) throw new ActionError(`Cette capacité ne s'active que ${ability.quand.label}.`);
  if (ability.ifControls) {
    const need = ability.ifControls;
    const have = actor.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, { ...need.filter, controller: "you" }, actor.id)).length;
    if (have < need.atLeast) throw new ActionError(`Il faut contrôler ${need.atLeast} ${permanentLabel({ ...need.filter, controller: undefined })} ou plus pour activer cette capacité.`);
  }
  // Lion's Eye Diamond : une capacité de mana « only as an instant » demande la priorité.
  if (!ability.mana || ability.instantOnly) {
    // Forge Anew : pendant son tour, les capacités d'équipement s'activent à vitesse d'éphémère.
    const reglesEquip = ability.equip ? equipCostRules(g, actor.id) : undefined;
    const equipAtInstant = !!reglesEquip?.instant && (reglesEquip.instantAnyTurn || isActivePlayer(g, actor.id));
    if (ability.sorcery && !equipAtInstant && !(ability.cost.loyalty !== undefined && loyaltyAtInstantSpeed(g, card))) assertSorceryTiming(g, actor, "activer cette capacité");
    else assertPeutAgir(g, actor);
  } else assertManaPermis(g, actor);
  const { cost } = ability;
  // « Sacrifice X Squirrels », « Tap X untapped Knights you control » : X est annoncé en activant (107.3a, 602.2b) ; sans annonce ni {X} dans le coût de mana, c'est le nombre d'objets choisis.
  const objetsX = cost.sacrificeX ? (sacrificeId ? 1 : 0) + moreSacrificeIds.length
    : cost.tapOthers?.countX ? tapIds.length
    : cost.exileFromGraveyard?.countX ? exileIds.length
    : cost.removeCountersAmong?.countX ? counterPicks.length
    : cost.revealCards ? revealIds.length
    : cost.discardX ? discardIds.length : 0;
  let xPaid = xDonne ?? (/\{X\}/.test(cost.mana) ? 0 : objetsX);
  // « Remove all pain counters from ~ » : tous les marqueurs, sans choix ; leur nombre est le X de la capacité (« removed this way »).
  if (cost.removeCounter?.all) xPaid = Math.max(0, card.counters[cost.removeCounter.kind] ?? 0);
  if (cost.xDe !== undefined) xPaid = cost.xDe === "exilee" ? Math.max(0, ...cartesLiees(g, card.instanceId).map((c) => g.cardData[c.cardId]?.manaValue ?? 0)) : Math.max(0, thresholdValue(g, cost.xDe, actor.id, card.instanceId));
  // Hankyu : « Remove all aim counters from Hankyu » : ceux de l'Équipement qui donne la capacité.
  const donneur = donneurDe(g, cost);
  if (cost.donneur?.marqueurs) xPaid = Math.max(0, donneur?.counters[cost.donneur.marqueurs] ?? 0);
  const loyaltyAbility = cost.loyalty !== undefined;
  const usedKey = loyaltyAbility ? -1 : index;
  const used = card.usedAbilities?.turn === g.turn.number ? card.usedAbilities.indices : [];
  if (loyaltyAbility ? used.filter((i) => i === usedKey).length >= loyaltyActivationsAllowed(g, card) : ability.oncePerTurn && used.includes(usedKey)) {
    throw new ActionError(loyaltyAbility ? `${name} a déjà activé ${loyaltyActivationsAllowed(g, card) > 1 ? "toutes ses capacités de loyauté permises" : "une capacité de loyauté"} ce tour.` : "Cette capacité s'active une seule fois par tour.");
  }
  if (ability.maxPerTurn && used.filter((i) => i === usedKey).length >= ability.maxPerTurn) throw new ActionError(`Cette capacité ne s'active pas plus de ${ability.maxPerTurn === 1 ? "une fois" : `${ability.maxPerTurn} fois`} par tour.`);
  if (cost.tap) {
    if (card.tapped) throw new ActionError(`${name} est déjà engagé.`);
    if (card.summoningSick && isCreature(g, card) && !hasKeyword(g, card, "Haste") && !abilitiesAsThoughHaste(g, card.controllerId, card.instanceId)) {
      throw new ActionError(`${name} vient d'arriver : mal d'invocation.`);
    }
  }
  if (cost.unattachSelf && !(card.attachedTo && g.cards[card.attachedTo]?.zone === "battlefield")) throw new ActionError(`${name} n'est attaché à aucune créature : on ne peut pas le détacher.`);
  if (cost.donneur) {
    const nom = donneur ? cardName(g, donneur) : "l'objet qui donne cette capacité";
    if (!donneur) throw new ActionError(`${nom} n'est plus sur le champ de bataille.`);
    // 701.21a : on ne sacrifie que ce que l'on contrôle.
    if (cost.donneur.sacrifie && donneur.controllerId !== actor.id) throw new ActionError(`Tu ne contrôles pas ${nom} : tu ne peux pas le sacrifier.`);
    if (cost.donneur.detache && donneur.attachedTo !== card.instanceId) throw new ActionError(`${nom} n'est pas attaché à ${name}.`);
    if (cost.donneur.engage && donneur.tapped) throw new ActionError(`${nom} est déjà engagé.`);
  }
  // {Q} dégage le permanent, qui doit donc être engagé, sans le mal d'invocation s'il est une créature (107.6, 302.6). Avec {T} dans le même coût (Snow Mercy), il finit engagé.
  const seDegage = !!cost.untapSelf && !cost.tap;
  if (seDegage) {
    if (!card.tapped) throw new ActionError(`${name} n'est pas engagé(e) : {Q} impossible.`);
    if (card.summoningSick && isCreature(g, card) && !hasKeyword(g, card, "Haste") && !abilitiesAsThoughHaste(g, card.controllerId, card.instanceId)) {
      throw new ActionError(`${name} vient d'arriver : mal d'invocation.`);
    }
  }
  if (cost.loyaltyX && (card.counters["loyalty"] ?? 0) < xPaid) throw new ActionError(`${name} n'a pas assez de loyauté pour retirer ${xPaid} marqueurs.`);
  if (cost.loyalty !== undefined && cost.loyalty < 0 && (card.counters["loyalty"] ?? 0) < -cost.loyalty) {
    throw new ActionError(`${name} n'a pas assez de loyauté.`);
  }
  // War Room : autant de PV que de couleurs dans l'identité de couleur de ses commandants.
  const lifeCost = cost.lifeCommanderColors ? commanderColorCount(g, actor.id) : cost.lifeHalf ? cost.life + halve(actor.life, cost.lifeHalf) : cost.lifeX ? xPaid : cost.life;
  if (lifeCost > 0 && actor.life < lifeCost) throw new ActionError(`Tu n'as pas assez de points de vie.`);
  const energyCost = cost.energyX ? xPaid : (cost.energy ?? 0);
  if (energyCost && (actor.counters.energy ?? 0) < energyCost) throw new ActionError(`Tu n'as pas assez de marqueurs d'énergie (${energyCost} requis).`);
  let sacrificed: CardInstance | undefined;
  let alsoSacrificed: CardInstance[] = [];
  if (cost.sacrifice && !(cost.sacrificeX && xPaid === 0 && !sacrificeId && moreSacrificeIds.length === 0)) {
    // Radiant Lotus : « one or more » : autant que le joueur en choisit (au moins un).
    const count = cost.sacrificeAny ? 1 + moreSacrificeIds.length : cost.sacrificeX ? xPaid : cost.sacrificeCount ?? 1;
    const label = permanentLabel(cost.sacrifice);
    if (cost.sacrificeMax && count > cost.sacrificeMax) throw new ActionError(`Choisis au plus ${cost.sacrificeMax} permanents (${label}) à sacrifier.`);
    if (!sacrificeId) throw new ActionError(count > 1 ? `Choisis ${count} permanents (${label}) à sacrifier.` : `Choisis un(e) ${label} à sacrifier.`);
    // Metalwork Colossus : plusieurs permanents, tous différents.
    const ids = [...new Set([sacrificeId, ...moreSacrificeIds])];
    if (ids.length !== count || moreSacrificeIds.length !== count - 1) throw new ActionError(`Choisis ${count} permanents différents (${label}) à sacrifier.`);
    const chosen = ids.map((id) => getCard(g, id));
    // 118 / 602.2 : sauf « another » ou « other », la source peut être l'un des permanents sacrifiés (Bolas's Citadel, Phyrexian Ghoul).
    for (const c of chosen) {
      if (c.zone !== "battlefield" || c.controllerId !== actor.id || (c.instanceId === card.instanceId && (cost.sacrificeOther || cost.sacrificeSelf || cost.exileSelf || cost.returnSelf)) || !matchesPermanent(g, c, filtreASacrifier(g, card, cost, actor.id)!, actor.id)) {
        throw new ActionError(`Il faut sacrifier ${count > 1 ? `${count} permanents (${label})` : `un(e) ${label}`} que tu contrôles.`);
      }
    }
    if (cost.sacrificeEnsemble && !ensembleConvient(g, cost.sacrificeEnsemble, chosen, actor.id)) throw new ActionError(`Choisis ${count} permanents : ${libelleEnsemble(cost.sacrificeEnsemble)}.`);
    [sacrificed, ...alsoSacrificed] = chosen;
    // « Sacrifice an artifact with mana value X » : sans {X} dans le coût de mana, X est la valeur de mana de l'objet sacrifié (Scrap Welder) ;
    // avec {X} (Bosh, Iron Golem Avatar), l'objet doit avoir cette valeur (107.3).
    if (cost.sacrifice.manaValueX === "eq") {
      const mv = g.cardData[sacrificed!.cardId]?.manaValue ?? 0;
      if (/\{X\}/.test(cost.mana) && mv !== xPaid) throw new ActionError(`Il faut sacrifier un permanent de valeur de mana ${xPaid} (X = ${xPaid}).`);
      xPaid = mv;
    }
  }
  // Kethis : les cartes du cimetière à exiler, toutes différentes et autres que la source.
  let toExile: CardInstance[] = [];
  if (cost.xMin !== undefined && xPaid < cost.xMin) throw new ActionError(`X ne peut pas être inférieur à ${cost.xMin}.`);
  if (cost.exileFromGraveyard) {
    const filter = filtreCimetiereX(cost.exileFromGraveyard.filter, xPaid);
    const count = cost.exileFromGraveyard.countX ? xPaid : cost.exileFromGraveyard.count;
    const label = graveyardLabel(filter).replace(/^carte/, "cartes").replace(/ légendaire/, " légendaires");
    const spec = { label, graveyard: filter };
    const ids = [...new Set(exileIds)];
    if (ids.length !== count || ids.length !== exileIds.length) throw new ActionError(`Choisis ${count} ${count > 1 ? label : graveyardLabel(filter)} à exiler.`);
    toExile = ids.map((id) => getCard(g, id));
    if (cost.exileFromGraveyard.memeCimetiere && new Set(toExile.map((c) => c.ownerId)).size > 1) throw new ActionError("Ces cartes doivent venir du même cimetière.");
    if (toExile.some((c) => c.instanceId === card.instanceId || !isLegalTarget(g, spec, { kind: "card", id: c.instanceId }, actor.id))) {
      throw new ActionError(`Il faut exiler ${count} ${count > 1 ? label : graveyardLabel(filter)}.`);
    }
  }
  // Seasoned Tactician, Alms : les cartes du dessus de la bibliothèque ou du cimetière, sans choix (118.3 : il faut pouvoir payer en entier).
  if (cost.exileTopLibrary) {
    if (actor.zones.library.length < cost.exileTopLibrary) throw new ActionError(`Il faut ${plural(cost.exileTopLibrary, "carte")} dans ta bibliothèque à exiler.`);
    toExile = actor.zones.library.slice(0, cost.exileTopLibrary).map((id) => getCard(g, id));
  }
  if (cost.mill && actor.zones.library.length < cost.mill) throw new ActionError(`Il faut ${plural(cost.mill, "carte")} dans ta bibliothèque à meuler.`);
  if (cost.exileTopGraveyard) {
    const { type } = cost.exileTopGraveyard;
    const dessus = actor.zones.graveyard.map((id) => getCard(g, id)).filter((c) => !type || new RegExp(`\\b${type}\\b`, "i").test(currentTypeLine(g, c))).at(-1);
    if (!dessus) throw new ActionError(`Il faut une carte${type ? " de créature" : ""} dans ton cimetière à exiler.`);
    toExile = [dessus];
  }
  // Void Attendant : « Put a card an opponent owns from exile into that player's graveyard » (coût : la carte choisie va au cimetière de son propriétaire).
  let toGraveyard: CardInstance | undefined;
  if (cost.exileToGraveyard) {
    if (exileIds.length !== 1) throw new ActionError("Choisis une carte d'un adversaire en exil à mettre dans son cimetière.");
    toGraveyard = getCard(g, exileIds[0]!);
    if (!isLegalTarget(g, { label: "carte en exil", exiledOfOpponent: true }, { kind: "card", id: toGraveyard.instanceId }, actor.id)) throw new ActionError("Il faut choisir une carte face visible d'un adversaire en exil.");
  }
  // Shelob : « Put a creature card exiled with ~ into its owner's graveyard » : une carte liée à la source (607.2a).
  if (cost.lieeAuCimetiere) {
    if (exileIds.length !== 1) throw new ActionError(`Choisis une carte exilée avec ${name} à mettre dans son cimetière.`);
    toGraveyard = getCard(g, exileIds[0]!);
    const spec = { label: "carte en exil", exiledWithSource: { faceCachee: true as const, ...(cost.lieeAuCimetiere.types.length > 0 ? { types: cost.lieeAuCimetiere.types } : {}) } };
    if (!isLegalTarget(g, spec, { kind: "card", id: toGraveyard.instanceId }, actor.id, card.instanceId)) throw new ActionError(`Il faut choisir une carte exilée avec ${name}.`);
  }
  // Fabrication (702.167a) : les matériaux, parmi ses autres permanents et les cartes de son cimetière.
  let materials: CardInstance[] = [];
  if (cost.craft) {
    const need = cost.craft;
    const ids = [...new Set(exileIds)];
    if (ids.length !== exileIds.length || ids.length < need.count || (need.exact && ids.length !== need.count)) throw new ActionError(`Fabrication : choisis ${need.label} à exiler.`);
    materials = ids.map((id) => getCard(g, id));
    for (const c of materials) {
      const where = c.zone === "battlefield" ? c.controllerId === actor.id : c.zone === "graveyard" && c.ownerId === actor.id;
      const typeLine = c.zone === "battlefield" ? currentTypeLine(g, c) : (g.cardData[c.cardId]?.faces?.[0]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? "");
      const fits = need.subtype ? new RegExp(`\\b${need.subtype}\\b`).test(typeLine.split("—")[1] ?? "") : need.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(typeLine.split("—")[0]!));
      if (c.instanceId === card.instanceId || !where || c.faceDown || !fits) throw new ActionError(`${cardName(g, c)} ne peut pas servir à fabriquer ${name} (${need.label}).`);
    }
  }
  // Trading Post : les cartes de la main à défausser pour le coût.
  let toDiscard: CardInstance[] = [];
  // « Discard your hand » (Null Brooch) : toute la main ; « Discard a card at random » (Ogre Shaman) : tirée au hasard, sans choix.
  if (cost.discardHand) toDiscard = actor.zones.hand.map((id) => getCard(g, id));
  else if (cost.discardCards && cost.discardRandom) {
    if (actor.zones.hand.length < cost.discardCards) throw new ActionError(`Il faut ${plural(cost.discardCards, "carte")} en main à défausser au hasard.`);
    const hand = [...actor.zones.hand];
    g.rngState = shuffleInPlace(hand, g.rngState);
    toDiscard = hand.slice(0, cost.discardCards).map((id) => getCard(g, id));
    emit(g, { type: "action", action: "hasard", playerId: actor.id });
  } else if (cost.discardCards) {
    const ids = [...new Set(discardIds)];
    if (ids.length !== cost.discardCards || ids.length !== discardIds.length) throw new ActionError(`Choisis ${plural(cost.discardCards, "carte")} de ta main ${cost.discardToTop ? "à mettre sur ta bibliothèque" : cost.discardToExile ? "à exiler" : "à défausser"}.`);
    toDiscard = ids.map((id) => getCard(g, id));
    if (toDiscard.some((c) => c.zone !== "hand" || c.ownerId !== actor.id)) throw new ActionError("Choisis des cartes de ta main.");
    // Fauna Shaman : « Discard a creature card ».
    if (cost.discardType && toDiscard.some((c) => !new RegExp(`\\b${cost.discardType}\\b`, "i").test(g.cardData[c.cardId]?.typeLine ?? ""))) {
      throw new ActionError(`Il faut défausser une carte ${{ creature: "créature", land: "terrain", artifact: "artefact", enchantment: "enchantement", instant: "éphémère", sorcery: "rituel", planeswalker: "planeswalker" }[cost.discardType]!}.`);
    }
    // Krovikan Sorcerer, Sanctum Spirit : « Discard a nonblack / historic card ».
    if (cost.discardFilter && toDiscard.some((c) => !matchesCardInHand(g, c, cost.discardFilter!, actor.id))) {
      throw new ActionError(`Il faut défausser une carte ${permanentLabel(cost.discardFilter).replace(RE_SUFFIXE_QUE_TU_CONTROLES, "")}.`);
    }
    if (cost.discardMvX && toDiscard.some((c) => (g.cardData[c.cardId]?.manaValue ?? 0) !== xPaid)) throw new ActionError(`Il faut défausser une carte de valeur de mana ${xPaid}.`);
    if (cost.discardEnsemble && !ensembleConvient(g, cost.discardEnsemble, toDiscard, actor.id)) throw new ActionError(`Choisis ${plural(cost.discardCards, "carte")} ${libelleEnsemble(cost.discardEnsemble)}.`);
    // Grandeur : « Discard another card named ~ ».
    if (cost.discardSameName && toDiscard.some((c) => c.instanceId === card.instanceId || cardName(g, c) !== cardName(g, card))) throw new ActionError(`Il faut défausser une autre carte nommée ${cardName(g, card)}.`);
    // Lys Alana Scarblade : « Discard an Elf card ».
    if (cost.discardSubtype && toDiscard.some((c) => !typeLineHasCreatureType(g.cardData[c.cardId]?.typeLine ?? "", g.cardData[c.cardId]?.oracleText ?? "", cost.discardSubtype!))) {
      throw new ActionError(`Il faut défausser une carte ${cost.discardSubtype}.`);
    }
  }
  // Gix : « Discard X cards » : X est le nombre de cartes défaussées.
  if (cost.discardX) {
    const ids = [...new Set(discardIds)];
    if (ids.length !== discardIds.length) throw new ActionError("Choisis des cartes différentes à défausser.");
    toDiscard = ids.map((id) => getCard(g, id));
    if (toDiscard.some((c) => c.zone !== "hand" || c.ownerId !== actor.id)) throw new ActionError("Choisis des cartes de ta main.");
  }
  if (cost.discardX && toDiscard.length !== xPaid) throw new ActionError(`Choisis ${plural(xPaid, "carte")} de ta main à défausser (X = ${xPaid}).`);
  // Martyr of Frost : « Reveal X blue cards from your hand » (701.20a : montrées à tous, elles restent en main).
  let aReveler: CardInstance[] = [];
  if (cost.revealCards) {
    const ids = [...new Set(revealIds)];
    if (ids.length !== xPaid || ids.length !== revealIds.length) throw new ActionError(`Choisis ${plural(xPaid, "carte")} de ta main à révéler (X = ${xPaid}).`);
    aReveler = ids.map((id) => getCard(g, id));
    if (aReveler.some((c) => c.zone !== "hand" || c.ownerId !== actor.id || !matchesCardInHand(g, c, cost.revealCards!.filter, actor.id))) {
      throw new ActionError(`Il faut révéler des cartes de ta main (${permanentLabel(cost.revealCards.filter)}).`);
    }
  }
  // Forensic Researcher (701.59) : « Collect evidence 3 » : des cartes de son cimetière de valeur de mana totale N ou plus.
  let preuves: CardInstance[] = [];
  if (cost.evidence) preuves = cartesPreuves(g, actor, exileIds, cost.evidence, cost.exileSelf || ability.zone === "graveyard" ? card.instanceId : undefined);
  // Sting-Slinger (701.68) : « Blight 1 » : une créature que l'on contrôle, la source comprise.
  let fletrie: CardInstance | undefined;
  if (cost.blight) {
    if (creaturesAFletrir(g, actor.id).length === 0) throw new ActionError("Tu ne contrôles aucune créature à flétrir.");
    fletrie = creaturesAFletrir(g, actor.id).find((c) => c.instanceId === blightId);
    if (!fletrie) throw new ActionError(`Choisis une créature que tu contrôles, qui reçoit ${plural(cost.blight, "marqueur -1/-1", "marqueurs -1/-1")}.`);
  }
  // Nullmage Shepherd, Voice of the Woods : des permanents dégagés qu'on contrôle, engagés pour le coût.
  let tapped: CardInstance[] = [];
  if (cost.tapOthers) {
    const { filter } = cost.tapOthers;
    const count = cost.tapOthers.countX ? xPaid : cost.tapOthers.count;
    const label = permanentLabel(filter).replace(RE_SUFFIXE_QUE_TU_CONTROLES, "").replace(/ (?:dégagé|engagé)\(e\)$/, "");
    const untapCost = !!cost.tapOthers.untap;
    const ids = [...new Set(tapIds)];
    if (ids.length !== tapIds.length || ids.length !== count) throw new ActionError(`Choisis ${count} ${label} ${untapCost ? "engagé(e)s" : "dégagé(e)s"} différents à ${untapCost ? "dégager" : "engager"}.`);
    tapped = ids.map((id) => getCard(g, id));
    for (const c of tapped) {
      if (c.zone !== "battlefield" || c.controllerId !== actor.id || !matchesPermanent(g, c, filter, actor.id)) throw new ActionError(`Il faut ${untapCost ? "dégager" : "engager"} des ${label} ${untapCost ? "engagé(e)s" : "dégagé(e)s"} que tu contrôles.`);
      if (untapCost ? !c.tapped : c.tapped) throw new ActionError(untapCost ? `${cardName(g, c)} n'est pas engagé.` : `${cardName(g, c)} est déjà engagé.`);
      if (cost.tapOthers.another && c.instanceId === card.instanceId) throw new ActionError(`Choisis un autre permanent que ${name}.`);
      if (cost.tap && c.instanceId === card.instanceId) throw new ActionError(`${name} s'engage déjà pour ce coût : choisis d'autres permanents.`);
    }
  }
  // Unerring Sling, Dread Defiler, Pyromancy : « the tapped creature's power », « the exiled card's power », « the discarded card » (le seul objet du coût, tel qu'il était).
  const costObject = [toExile, tapped, toDiscard].find((list) => list.length === 1)?.[0];
  // Équipage : d'autres créatures dégagées qu'on contrôle, de force totale au moins N (le mal d'invocation n'empêche pas de piloter).
  let crew: CardInstance[] = [];
  if (cost.crew !== undefined) {
    const ids = [...new Set(crewIds)];
    if (ids.length !== crewIds.length) throw new ActionError("Chaque créature ne pilote qu'une fois.");
    if (cost.station && ids.length !== 1) throw new ActionError("Station : engage une autre créature que tu contrôles.");
    crew = ids.map((id) => getCard(g, id));
    for (const c of crew) {
      if (c.instanceId === card.instanceId || c.zone !== "battlefield" || c.controllerId !== actor.id || !isCreature(g, c)) {
        throw new ActionError(`${cardName(g, c)} ne peut pas piloter ${name} : il faut d'autres créatures que tu contrôles.`);
      }
      if (c.tapped) throw new ActionError(`${cardName(g, c)} est déjà engagé.`);
      // Revoke Privileges : « can't … crew Vehicles » (seller une Monture reste permis, 702.171a).
      if (/^Crew\b/i.test(ability.text) && grantedTo(g, c).keywords.includes(CANT_CREW)) throw new ActionError(`${cardName(g, c)} ne peut pas piloter de véhicule.`);
    }
    const power = crew.reduce((n, c) => n + crewPower(g, c, creatureStats(g, c).power, /^Saddle\b/i.test(ability.text)), 0);
    const needed = crewCost(g, card, cost.crew);
    if (power < needed) throw new ActionError(`Équipage ${needed} : il faut engager des créatures de force totale ${needed} ou plus (ici ${power}).`);
  }
  // Tekuthal, O'aka : « Remove three counters from among other artifacts, creatures, and planeswalkers you control » : un choix par marqueur retiré.
  const removedAmong = new Map<CardInstanceId, Map<string, number>>();
  if (cost.removeCountersAmong?.min1 && xPaid < 1) throw new ActionError(`${name} : il faut retirer au moins un marqueur.`);
  if (cost.removeCountersAmong) {
    const need = cost.removeCountersAmong.countX ? { ...cost.removeCountersAmong, count: xPaid } : cost.removeCountersAmong;
    const label = permanentLabel(need.filter).replace(RE_SUFFIXE_QUE_TU_CONTROLES, "");
    const available = actor.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.controllerId === actor.id && (!need.soi || c.instanceId === card.instanceId) && !(need.other && c.instanceId === card.instanceId) && matchesPermanent(g, c, need.filter, actor.id))
      .reduce((n, c) => n + Object.entries(c.counters).filter(([k, v]) => v > 0 && (!need.kind || k === need.kind) && (!need.kinds || need.kinds.includes(k))).reduce((t, [, v]) => t + v, 0), 0);
    if (available < need.count) throw new ActionError(`Pas assez de marqueurs à retirer pour activer ${name} (${available} sur ${need.count}).`);
    if (counterPicks.length !== need.count) throw new ActionError(`Choisis ${plural(need.count, "marqueur")} à retirer (${label}${need.other ? ", autre que la source" : ""}).`);
    if (need.single && new Set(counterPicks.map((p) => p.id)).size > 1) throw new ActionError("Les marqueurs doivent être retirés d'un seul permanent.");
    for (const { id, kind } of counterPicks) {
      const c = getCard(g, id);
      if (need.soi && c.instanceId !== card.instanceId) throw new ActionError(`Il faut retirer des marqueurs de ${name}.`);
      if (c.zone !== "battlefield" || c.controllerId !== actor.id || !matchesPermanent(g, c, need.filter, actor.id) || (need.other && c.instanceId === card.instanceId)) {
        throw new ActionError(`Il faut retirer des marqueurs de ${label} que tu contrôles${need.other ? " (autres que la source)" : ""}.`);
      }
      if (need.kind && kind !== need.kind) throw new ActionError(`Il faut retirer des marqueurs ${counterLabel(need.kind)}.`);
      if (need.kinds && !need.kinds.includes(kind)) throw new ActionError(`Il faut retirer un marqueur ${need.kinds.map(counterLabel).join(" ou ")}.`);
      const per = removedAmong.get(id) ?? new Map<string, number>();
      per.set(kind, (per.get(kind) ?? 0) + 1);
      removedAmong.set(id, per);
      if ((c.counters[kind] ?? 0) < per.get(kind)!) throw new ActionError(`${cardName(g, c)} n'a pas assez de marqueurs ${counterLabel(kind)}.`);
    }
  }
  if (cost.removeCounter?.min1 && xPaid < 1) throw new ActionError(`${name} : il faut retirer au moins un marqueur ${counterLabel(cost.removeCounter.kind)}.`);
  if (cost.exileFromGraveyard?.min1 && xPaid < 1) throw new ActionError(`${name} : il faut exiler au moins une carte de ton cimetière.`);
  if (cost.removeCounter && (card.counters[cost.removeCounter.kind] ?? 0) < (cost.removeCounter.any ? xPaid : cost.removeCounter.count)) {
    throw new ActionError(`${name} n'a pas assez de marqueurs ${counterLabel(cost.removeCounter.kind)}.`);
  }
  // « Exile up to three target cards from a single graveyard » : un nombre libre de cibles, comme pour un sort (601.2c).
  // Vronos : « For each opponent, … up to one target … » : un emplacement par adversaire.
  const specs = ability.effects.targets.some((t) => t.anyNumber || t.perOpponent || t.perPlayer) ? emplacementsCibles(g, ability.effects.targets, actor.id) : ability.effects.targets;
  targets = ciblesDesAutres(g, specs, rangerCibles(targets), actor.id, card.instanceId, name);
  if (!(rangsValides(ability.effects.targets, specs.length, targets) ?? (targets.length >= requiredTargets(specs) && targets.length <= specs.length))) {
    throw new ActionError(`Choisis ${specs.map((t) => `une cible (${t.label})`).join(", puis ")}.`);
  }
  const parJoueur = erreurCibleParJoueur(g, ability.effects.targets, targets, actor.id, card.instanceId);
  if (parJoueur) throw new ActionError(parJoueur);
  targets.forEach((t, i) => {
    const spec = specAt(ability.effects.targets, rangCible(targets, i))!;
    if (!isLegalTarget(g, spec, t, actor.id, card.instanceId, xPaid)) throw new ActionError(`Cible invalide : il faut un(e) ${spec.label}.`);
  });
  const duplicate = targetSetError(g, specs, targets, xPaid);
  if (duplicate) throw new ActionError(duplicate);
  // Candelabra of Tawnos, Orcish Settlers : « X target … » / « up to X target … » : le nombre de cibles dépend du X choisi à l'activation (602.2b, 601.2b-c).
  const xSpec = ability.effects.targets.findIndex((s) => s.maxX || s.maxOf !== undefined);
  const xCibles = ability.effects.targets[xSpec]?.maxOf !== undefined ? Math.max(0, thresholdValue(g, ability.effects.targets[xSpec]!.maxOf!, actor.id, card.instanceId, xPaid)) : xPaid;
  const forX = targets.filter((_, i) => cibleDuMot(ability.effects.targets, targets, i, xSpec)).length;
  if (xSpec >= 0 && forX > xCibles) throw new ActionError(`Au plus ${xCibles} cible${xCibles > 1 ? "s" : ""} (X = ${xCibles}).`);
  if (xSpec >= 0 && ability.effects.targets[xSpec]!.exactX && forX !== xCibles) throw new ActionError(`Choisis exactement ${xCibles} cible${xCibles > 1 ? "s" : ""} (X = ${xCibles}).`);
  const anyColor = ability.effects.effects.some((e) => e.type === "manaAny" || (e.type === "manaPer" && e.mana === "any"));
  if (anyColor && (!color || !isManaType(color) || color === "C")) throw new ActionError("Choisis la couleur du mana.");
  // Opal Palace : une couleur de l'identité des commandants (903.4) ; aucune s'il n'y en a pas (903.4f).
  if (ability.effects.effects.some((e) => e.type === "manaAny" && e.identity) && color && !commanderColors(g, actor.id).includes(color)) {
    throw new ActionError("Cette couleur n'est pas dans l'identité de couleur de ton commandant.");
  }

  // Paiement : mana d'abord (sans engager la source si elle s'engage pour le coût), puis le reste.
  const sourceData = g.cardData[card.cardId];
  const asSpell = { typeLine: currentTypeLine(g, card), oracleText: sourceData?.faces?.[card.faceIndex]?.oracleText ?? sourceData?.oracleText ?? "", ability: true, texteCapacite: ability.text, ...manaLibre(g, card, ability), ...(card.chosenType ? { couleurChoisie: card.chosenType } : {}) };
  // Otawara : moins cher pour chaque permanent du filtre qu'on contrôle.
  // Tezzeret : la première capacité d'un artefact que l'on active chaque tour coûte {2} de moins.
  const abilityReduction = !ability.mana && !ability.speciale ? abilityCostReduction(g, actor.id, asSpell.typeLine) : 0;
  // Otawara, Baru, Esquire of the King : la modification du coût de la capacité elle-même ; une augmentation (Loreseeker's Stone) passe par la taxe (601.2f : avant les réductions).
  const soi = cost.reduction;
  const soiN = !soi ? 0 : soi.forceDeLaCible ? forceVisee(g, targets) : soi.cond ? (staticConditionHolds(g, soi.cond, card, targets) ? 1 : 0) : soi.perPlayerCounter ? (actor.counters[soi.perPlayerCounter] ?? 0) : soi.count ? countValue(g, soi.count, card) : soi.per ? actor.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, soi.per!, actor.id)).length : 1;
  const soiTax = soi?.more ? soi.amount * soiN : 0;
  const reducedMana = soi && !soi.more ? reduceGenericCost(cost.mana, soi.amount * soiN) : cost.mana;
  const handReduced = cost.handReduction && actor.zones.hand.length <= cost.handReduction.maxCards ? reduceGenericCost(reducedMana, cost.handReduction.amount) : reducedMana;
  const equipRules = ability.equip ? equipCostRules(g, actor.id) : undefined;
  const equipReduced = equipRules && equipRules.reduce > 0 ? reduceGenericCost(handReduced, equipRules.reduce) : handReduced;
  const firstReduced = abilityReduction > 0 ? reduceGenericCost(equipReduced, abilityReduction) : equipReduced;
  // Forensic Gadgeteer : chaque activation coûte moins, sans jamais tomber sous un mana (601.2f : seul le générique baisse).
  const eachReduction = !ability.mana && !ability.speciale ? abilityCostReductionEach(g, actor.id, asSpell.typeLine) : 0;
  // Heartstone, Zirda, Fluctuator, Suppression Field… : les hausses d'abord (taxe), puis les baisses sur le total (601.2f).
  const mods = ability.speciale ? { more: 0, less: 0, lessMinOne: 0 } : abilityCostMods(g, actor.id, card, ability, targets);
  const manaSymbols = parseManaCost(firstReduced).reduce((n, s) => n + (s.kind === "generic" ? s.amount : s.kind === "x" ? 0 : 1), 0);
  const genericBase = parseManaCost(firstReduced).reduce((n, s) => n + (s.kind === "generic" ? s.amount : 0), 0);
  const limited = Math.min(eachReduction + mods.lessMinOne, Math.max(0, manaSymbols + mods.more - 1));
  const cut = mods.less + limited;
  const cutBase = Math.min(cut, genericBase);
  const reducedAbility = cutBase > 0 ? reduceGenericCost(firstReduced, cutBase) : firstReduced;
  const activationTax = Math.max(0, soiTax + mods.more - (cut - cutBase));
  // Bruenor Battlehammer, Forge Anew : « you may pay {0} rather than pay the equip cost of the first equip ability you activate » : le joueur choisit.
  const firstEquip = !!equipRules?.firstFree && (actor.equipActivations?.turn === g.turn.number ? actor.equipActivations.count : 0) === 0 && (!equipRules.firstFreeYourTurnOnly || isActivePlayer(g, actor.id));
  const freeEquip = firstEquip && !!reducedAbility && askReplacementChoice(actor.id, `${name} : payer {0} au lieu du coût d'équipement (première capacité d'équipement ce tour) ?`, [{ id: "free", label: "Payer {0}" }, { id: "pay", label: `Payer le coût normal (${reducedAbility})` }], "free") === "free";

  // Gavi, New Perspectives, Advancing the Spirit : « you may pay {0} rather than pay the cycling / power-up cost » (118.9) : le joueur choisit ; les taxes restent dues (118.9d).
  const motCle = abilityKeywordOf(ability);
  const compte = motCle === "cycling" || motCle === "powerUp" ? motCle : undefined;
  const faites = actor.activationsMotCle?.turn === g.turn.number ? actor.activationsMotCle : { turn: g.turn.number, cycling: 0, powerUp: 0 };
  const coutZero = !!compte && !!cost.mana && coutZeroPermis(g, actor.id, compte, faites[compte]) && askReplacementChoice(actor.id, `${name} : payer {0} au lieu de ${cost.mana} ?`, [{ id: "free", label: "Payer {0}" }, { id: "pay", label: `Payer le coût normal (${cost.mana})` }], "free") === "free";

  // Power-up : une seule fois par permanent ; le coût baisse de son coût de mana s'il est arrivé ce tour.
  if (ability.powerUp && card.powerUpUsed?.includes(index)) throw new ActionError("Cette capacité power-up ne s'active qu'une seule fois.");
  if (ability.exhaust && card.powerUpUsed?.includes(index)) throw new ActionError("Cette capacité d'épuisement ne s'active qu'une seule fois.");
  if (ability.onlyOnce && card.powerUpUsed?.includes(index)) throw new ActionError("Cette capacité ne s'active qu'une seule fois.");
  if (cost.revealSecretPlayer && (!card.secretPlayer || card.secretRevealed)) throw new ActionError("Aucun joueur choisi en secret à révéler.");
  const manaCost = freeEquip || coutZero ? "" : ability.powerUp && card.enteredTurn === g.turn.number ? subtractManaCost(reducedAbility, sourceData?.faces?.[card.faceIndex]?.manaCost ?? sourceData?.manaCost ?? "") : reducedAbility;
  const hasX = /\{X\}/.test(manaCost);
  if (!Number.isInteger(xPaid) || xPaid < 0 || xPaid > 100) throw new ActionError("Valeur de X invalide.");
  // Maîtrise de l'eau (701.67a-b) : chaque artefact ou créature engagé paie {1} du générique de cette part du coût ; engagés d'abord, ils ne produisent pas aussi du mana.
  let engages: CardInstance[] = [];
  if (cost.waterbend) {
    const x = hasX ? xPaid : 0;
    const max = Math.min(manaGenerique(cost.waterbend, x), manaGenerique(manaCost, x) + activationTax);
    const exclude = cost.tap ? card.instanceId : undefined;
    engages = cartesMaitriseEau(g, actor, tapIds, max, exclude);
    if (engages.length === 0 && !payWith?.length) exigerChoixMaitriseEau(g, actor, manaCost, x, activationTax, max, exclude);
    for (const c of engages) tapCard(g, c);
  }
  V.treasureManaTapped = 0;
  const paid = manaCost || (activationTax > 0 && !freeEquip) ? payMana(g, actor, manaCost, hasX ? xPaid : 0, freeEquip ? 0 : activationTax - engages.length, cost.tap ? card.instanceId : undefined, `activer ${name}`, asSpell, payWith) : null;
  const treasureMana = V.treasureManaTapped;
  {
    // Les types de permanents dont ce joueur a activé une capacité ce tour (« the first … each turn »).
    const seen = actor.activatedTypes?.turn === g.turn.number ? actor.activatedTypes.types : [];
    const types = ["artifact", "creature", "land", "enchantment", "planeswalker"].filter((t) => new RegExp(`\\b${t}\\b`, "i").test(asSpell.typeLine));
    actor.activatedTypes = { turn: g.turn.number, types: [...new Set([...seen, ...types])] };
  }
  if (targets.some((t) => t.kind === "card" && g.cards[t.id]?.zone === "battlefield" && g.cards[t.id]!.controllerId === actor.id && isCreature(g, g.cards[t.id]!))) actor.activationSurMaCreature = g.turn.number;
  if (compte) actor.activationsMotCle = { ...faites, [compte]: faites[compte] + 1 };
  if (ability.equip) actor.equipActivations = { turn: g.turn.number, count: (actor.equipActivations?.turn === g.turn.number ? actor.equipActivations.count : 0) + 1 };
  card = editCard(g, cardId);
  if (cost.tap) tapCard(g, card);
  // Arena of Glory : la source épuisée ne se dégage pas à la prochaine étape de dégagement de son contrôleur.
  if (cost.exert) card.skipUntap = { player: actor.id, steps: (card.skipUntap?.player === actor.id ? card.skipUntap.steps : 0) + 1 };
  for (const c of crew) tapCard(g, c);
  // Speedway Fanatic : « Whenever this creature crews a Vehicle » (702.122c : engagée pour payer le coût) ; seller n'est pas piloter.
  if (/\bVehicle\b/.test(currentTypeLine(g, card))) for (const c of crew) emit(g, { type: "action", action: "pilote", playerId: actor.id, cardId: c.instanceId, autreId: card.instanceId });
  for (const c of tapped) { if (cost.tapOthers?.untap) untap(g, c); else tapCard(g, c); }
  spendEnergy(g, actor, energyCost);
  if (lifeCost > 0) payLifeCost(g, actor, lifeCost);
  if (cost.loyalty !== undefined) {
    // 606.4 / 122.6 : un coût de loyauté positif met des marqueurs ; ils passent par les remplacements (Doubling Season, Vorinclex, Monstrous Raider).
    const delta = cost.loyaltyX ? -xPaid : cost.loyalty;
    if (delta > 0 && !countersForbiddenOn(g, card)) {
      avecPoseur(actor.id, () => addCounters(g, card, "loyalty", delta), true);
      card = editCard(g, cardId);
    } else if (delta < 0) {
      // Chandra, Fire Artisan : « whenever one or more loyalty counters are removed from ~ » (606.4).
      removeCounters(g, card, "loyalty", -delta);
      card = editCard(g, cardId);
    } else setCounter(g, card, "loyalty", (card.counters["loyalty"] ?? 0) + delta);
    // Carth the Lion : un coût supplémentaire « [+1] » : des marqueurs de loyauté en plus (ils passent par les remplacements, 122.6).
    const extra = loyaltyExtraCost(g, actor.id);
    if (extra > 0 && !countersForbiddenOn(g, card)) {
      avecPoseur(actor.id, () => addCounters(g, card, "loyalty", extra), true);
      card = editCard(g, cardId);
    }
    actor.loyaltyActivated = { turn: g.turn.number, count: (actor.loyaltyActivated?.turn === g.turn.number ? actor.loyaltyActivated.count : 0) + 1 };
  }
  card.activeeCeTour = { turn: g.turn.number, moves: card.moves ?? 0 };
  if (cost.removeCounter) removeCounters(g, card, cost.removeCounter.kind, cost.removeCounter.any || cost.removeCounter.all ? xPaid : cost.removeCounter.count);
  for (const [id, per] of removedAmong) for (const [kind, n] of per) removeCounters(g, g.cards[id]!, kind, n);
  card = editCard(g, cardId);
  if (fletrie) {
    fletrir(g, actor.id, fletrie, cost.blight!);
    card = editCard(g, cardId);
  }
  if (cost.putCounter) avecPoseur(actor.id, () => addCounters(g, card, cost.putCounter!.kind, cost.putCounter!.count), true);
  if (ability.oncePerTurn || ability.maxPerTurn) card.usedAbilities = { turn: g.turn.number, indices: [...used, usedKey] };
  if (ability.effects.effects.some((e) => e.ifActivations !== undefined)) card.activationsDuTour = { turn: g.turn.number, indices: [...(card.activationsDuTour?.turn === g.turn.number ? card.activationsDuTour.indices : []), cleActivation(index, grantedActivation)] };
  if (ability.powerUp || ability.exhaust || ability.onlyOnce) card.powerUpUsed = [...(card.powerUpUsed ?? []), index];
  if (aReveler.length > 0) log(g, actor.id, `${actor.name} révèle ${aReveler.map((c) => cardName(g, c)).join(", ")} de sa main.`);
  if (cost.revealSecretPlayer && card.secretPlayer) {
    card.secretRevealed = true;
    log(g, actor.id, `${actor.name} révèle le joueur choisi en secret pour ${cardName(g, card)} : ${g.players[card.secretPlayer]!.name}.`);
  }
  const costParts = [
    paid && paid.spent.length > 0 ? formatMana(paid.spent) : "",
    cost.tap ? "en l'engageant" : "",
    lifeCost > 0 ? `${lifeCost} PV` : "",
    energyCost ? `${energyCost} marqueur${energyCost > 1 ? "s" : ""} d'énergie` : "",
    cost.removeCounter ? `en retirant ${plural(cost.removeCounter.any || cost.removeCounter.all ? xPaid : cost.removeCounter.count, `marqueur ${counterLabel(cost.removeCounter.kind)}`, `marqueurs ${counterLabel(cost.removeCounter.kind)}`)}` : "",
    removedAmong.size > 0 ? `en retirant ${[...removedAmong].map(([id, per]) => `${[...per].map(([kind, n]) => plural(n, `marqueur ${counterLabel(kind)}`, `marqueurs ${counterLabel(kind)}`)).join(" et ")} de ${cardName(g, g.cards[id]!)}`).join(", ")}` : "",
    cost.loyaltyX ? `−${xPaid} loyauté` : cost.loyalty !== undefined ? `${cost.loyalty > 0 ? "+" : ""}${cost.loyalty} loyauté` : "",
    crew.length > 0 ? `en engageant ${crew.map((c) => cardName(g, c)).join(", ")}` : "",
    engages.length > 0 ? `maîtrise de l'eau en engageant ${engages.map((c) => cardName(g, c)).join(", ")}` : "",
    fletrie ? `en mettant ${plural(cost.blight!, "marqueur -1/-1", "marqueurs -1/-1")} sur ${cardName(g, liveCard(g, fletrie))}` : "",
    tapped.length > 0 ? `en engageant ${tapped.map((c) => cardName(g, c)).join(", ")}` : "",
  ].filter(Boolean);
  const sourceName = g.cardData[card.cardId]?.faces?.[card.faceIndex]?.name ?? g.cardData[card.cardId]?.name ?? name;
  // 113.7a : la capacité existe indépendamment de sa source. Une copie (Likeness Looter devenu Selfless Savior) sacrifiée
  // pour le coût redevient la carte d'origine en quittant le champ de bataille (400.7) : la capacité sur la pile
  // se relit depuis les données de la source telle qu'elle était à l'activation, pas depuis la carte qu'elle est redevenue.
  const sourceDataId = card.cardId;
  const sourceFaceIndex = card.faceIndex;
  // Avant les coûts : une source sacrifiée oublie son choix en changeant de zone (Floating Shield).
  const chosenBySource = card.chosenType;
  const stackAbility = {
    sourceId: card.instanceId,
    sourceName,
    text: ability.text,
    index,
    faceIndex: card.faceIndex,
    sourceTransforms: card.transforms ?? 0,
    activated: true,
    // Emissary of Grudges, Stalking Leonin : le joueur révélé en payant le coût reste connu si la source part (608.2h).
    ...(cost.revealSecretPlayer && card.secretPlayer ? { joueurRevele: card.secretPlayer } : {}),
    // Verdant Command : « counter target loyalty ability » (602.5d : le coût de la capacité comporte de la loyauté).
    ...(cost.loyalty !== undefined ? { loyalty: true as const } : {}),
    // « the number of pain counters removed this way » : les marqueurs retirés en coût (X de la capacité).
    ...(cost.removeCounter?.any || cost.removeCounter?.all || cost.removeCountersAmong?.countX || cost.donneur?.marqueurs ? { removedByCost: true } : {}),
    // 608.2h : activée depuis le champ de bataille, sa source reste connue telle qu'elle était si elle part (sacrifiée pour le coût…).
    ...(card.zone === "battlefield" ? { sourceMoves: card.moves ?? 0 } : {}),
    ...(grantedActivation !== undefined ? { grantedText: grantedActivation } : {}),
    ...(cost.donneur?.detache ? { detacheDe: ability.effects.effects.flatMap((e) => (e.saufDetacheDe && hasCreatureType(g, card, e.saufDetacheDe) ? [e.saufDetacheDe] : [])) } : {}),
    ...(ability.effetDuDonneur && donneur ? { donneur: { id: donneur.instanceId, moves: donneur.moves ?? 0, nom: cardName(g, donneur), dataId: donneur.cardId, faceIndex: donneur.faceIndex } } : {}),
    ...(anyColor ? { color: color! } : {}),
    // Pyre of Heroes : la créature sacrifiée, telle qu'elle était.
    // Cleaver Skaab : ses valeurs copiables (707.2 : une copie de Clone sacrifiée reste ce qu'elle copiait ; face cachée, la 2/2 sans nom).
    ...(sacrificed ? (({ dataId, faceIndex }) => ({ eventDataId: dataId, eventFaceIndex: faceIndex }))(copiable(g, sacrificed)) : {}),
    // Demon of Fate's Design : la valeur de mana de n'importe quel permanent sacrifié ; force et endurance d'une créature.
    ...(sacrificed ? { sacrificedStats: sacrificedInfo(g, sacrificed) } : costObject ? { sacrificedStats: sacrificedInfo(g, costObject) } : {}),
    // Wonderscape Sage : « unless that land had a nonbasic land type » (types de terrain hors Plains, Island, Swamp, Mountain, Forest : 205.3i).
    ...(sacrificed && hasNonbasicLandType(currentTypeLine(g, sacrificed)) ? { sacrificedNonbasicLandType: true } : {}),
    // La source sacrifiée pour le coût : sa dernière information connue (608.2h).
    ...(cost.sacrificeSelf ? { sourceCounters: { ...card.counters }, ...(isCreature(g, card) ? { sourceStats: creatureStats(g, card) } : {}) } : {}),
    ...(crew.length > 0 ? { crewIds: crew.map((c) => c.instanceId) } : {}),
    // Ninjutsu : le joueur (et le planeswalker ou la bataille) qu'attaquait la créature renvoyée.
    ...(cost.sacrificeReturn && sacrificed && g.combat?.attackers[sacrificed.instanceId] ? { attackAs: { player: g.combat.attackers[sacrificed.instanceId]!, ...(g.combat.attackTargets?.[sacrificed.instanceId] ? { target: g.combat.attackTargets[sacrificed.instanceId]! } : {}) } } : {}),
    ...(cost.station && crew[0] ? { stationPower: Math.max(0, creatureStats(g, crew[0]).power), stationCreatureId: crew[0].instanceId } : {}),
    // Mr. House : « for each mana from Treasures spent to activate this ability ».
    ...(treasureMana > 0 ? { treasureMana } : {}),
    ...(paid && Object.keys(paid.origin).length > 0 ? { originSpent: paid.origin } : {}),
  };
  const costExiledIds: CardInstanceId[] = [];
  // Les objets donnés pour le coût, notés juste avant de bouger (608.2h).
  const coutCartes: CarteDuCout[] = [];
  const noterCout = (comment: CarteDuCout["comment"], cartes: CardInstance[]): void => {
    for (const k of cartes) coutCartes.push({ comment, id: k.instanceId, ...copiable(g, k), typeLine: currentTypeLine(g, k) });
  };
  noterCout("engagee", tapped);
  if (sacrificed && !cost.sacrificeReturn) noterCout(cost.sacrificeExile ? "exilee" : "sacrifiee", [sacrificed, ...alsoSacrificed]);
  if (sacrificed) {
    const sacNames = [sacrificed, ...alsoSacrificed].map((c) => cardName(g, c));
    for (let c of [sacrificed, ...alsoSacrificed]) {
      if (cost.sacrificeReturn) {
        moveCardTo(g, c.instanceId, "hand", "top");
      } else if (cost.sacrificeExile) {
        moveCardTo(g, c.instanceId, "exile", "top");
        c = editCardOf(g, c);
        c.exiledWith = card.instanceId;
        if (cost.sacrifice?.faceDown) costExiledIds.push(c.instanceId);
      } else sacrificeCost(g, c);
    }
    costParts.push(`en ${cost.sacrificeReturn ? "renvoyant en main" : cost.sacrificeExile ? "exilant" : "sacrifiant"} ${sacNames.join(" et ")}`);
  }
  if (cost.unattachSelf && card.attachedTo) {
    const before = card.attachedTo;
    card = editCard(g, cardId);
    delete card.attachedTo;
    emitUnattached(g, card, before);
    costParts.push("en se détachant");
  }
  if (cost.donneur && donneur) {
    const { sacrifie, detache, exile, engage, marqueurs } = cost.donneur;
    const nom = cardName(g, donneur);
    if (marqueurs) {
      removeCounters(g, donneur, marqueurs, xPaid);
      costParts.push(`en retirant ${plural(xPaid, `marqueur ${counterLabel(marqueurs)}`, `marqueurs ${counterLabel(marqueurs)}`)} de ${nom}`);
    }
    if (engage) tapCard(g, editCardOf(g, donneur));
    if (detache) {
      const equipement = editCardOf(g, donneur);
      delete equipement.attachedTo;
      emitUnattached(g, equipement, card.instanceId);
    }
    if (sacrifie) sacrificeCost(g, liveCard(g, donneur));
    if (exile) moveCardTo(g, donneur.instanceId, "exile", "top");
    if (engage || detache || sacrifie || exile) costParts.push(`en ${engage ? "engageant" : detache ? "détachant" : sacrifie ? "sacrifiant" : "exilant"} ${nom}`);
    card = editCard(g, cardId);
  }
  if (seDegage) {
    untap(g, card);
    costParts.push(`en dégageant ${name}`);
  }
  if (ability.mana && cost.exileSelf && card.zone === "hand") costParts.push("en l'exilant de sa main");
  // Les cartes défaussées ou exilées du cimetière pour le coût, qu'il s'agisse ou non d'une capacité de mana (Skirge Familiar : « Discard a card: Add {B}. »).
  let resultatDuCout: number | undefined;
  const defaussesDuCout: MoveRecord[] = [];
  const payerCartes = (): void => {
    if (cost.de) {
      const lance = lancerDes(g, actor, cost.de, 1, name);
      resultatDuCout = lance.resultats[0];
      annoncerDes(g, actor, lance.resultats, lance.naturels, cost.de);
      costParts.push(`en lançant un d${cost.de} : ${resultatDuCout}${lance.note}`);
    }
    if (cost.mill) {
      noterCout("meulee", actor.zones.library.slice(0, cost.mill).map((id) => g.cards[id]!));
      const meulees = Array.from({ length: cost.mill }, () => millTop(g, actor)).flatMap((c) => (c ? [cardName(g, c)] : []));
      costParts.push(`en meulant ${meulees.join(" et ")}`);
    }
    if (toDiscard.length > 0 && cost.discardToTop) {
      // La carte n'est ni défaussée ni montrée.
      for (const c of toDiscard) moveCardTo(g, c.instanceId, "library", "top");
      costParts.push(`en mettant ${plural(toDiscard.length, "carte")} de sa main sur sa bibliothèque`);
    } else if (toDiscard.length > 0 && cost.discardToExile) {
      costParts.push(`en exilant ${toDiscard.map((c) => cardName(g, c)).join(" et ")} de sa main`);
      noterCout("exilee", toDiscard);
      for (const c of toDiscard) moveCardTo(g, c.instanceId, "exile", "top");
    } else if (toDiscard.length > 0) {
      noterCout("defaussee", toDiscard);
      defaussesDuCout.push(...toDiscard.map((c) => defausseDeCout(g, c)));
      const names = toDiscard.map((c) => cardName(g, c));
      for (const c of toDiscard) discardCard(g, c.instanceId, { cost: true });
      costParts.push(`en défaussant ${names.join(" et ")}`);
    }
    if (preuves.length > 0) {
      costParts.push(`en rassemblant des preuves : ${preuves.map((c) => cardName(g, c)).join(", ")}`);
      exilerPreuves(g, actor.id, preuves, card.instanceId);
    }
    if (toExile.length > 0) {
      const names = toExile.map((c) => cardName(g, c));
      noterCout(cost.exileFromGraveyard?.sousBibliotheque ? "rangee" : "exilee", toExile);
      const dessous = !!cost.exileFromGraveyard?.sousBibliotheque;
      for (const id of dessous && toExile.length > 1 ? askOrderByChoice(g, actor.id, toExile.map((c) => c.instanceId), `${name} : cartes mises sous la bibliothèque`) : []) moveCardTo(g, id, "library", "bottom");
      if (dessous && toExile.length === 1) moveCardTo(g, toExile[0]!.instanceId, "library", "bottom");
      for (const c of dessous ? [] : toExile) {
        const moved = moveCardTo(g, c.instanceId, "exile", "top");
        if (moved.zone === "exile") costExiledIds.push(moved.instanceId);
        // Ludevic : les cartes exilées par le coût sont « exiled with » la source (607.2a), pour sa capacité de transformation.
        if (cost.exileFromGraveyard?.countX && moved.zone === "exile") moved.exiledWith = card.instanceId;
      }
      if (dessous) costParts.push(`en mettant ${names.join(" et ")} de son cimetière sous sa bibliothèque`);
      else costParts.push(`en exilant ${names.join(" et ")} de ${cost.exileTopLibrary ? "sa bibliothèque" : "son cimetière"}`);
    }
  };
  if (ability.mana) payerCartes();
  const how = costParts.length > 0 ? ` (${costParts.join(", ")})` : "";
  if (ability.mana || ability.speciale) {
    // Capacité de mana (605.3b) ou action spéciale (116.2c) : pas de pile.
    log(g, actor.id, ability.speciale ? `${actor.name} paie ${ability.costText} (${name}).` : `${actor.name} active ${name}${how}.`);
    const source = { ...card, controllerId: actor.id, ability: coutCartes.length > 0 ? { ...stackAbility, coutCartes } : stackAbility, ...(coutEnX(cost) || hasX || cost.removeCounter?.all ? { xValue: xPaid } : {}) } as CardInstance;
    if (cost.sacrificeSelf) sacrificeCost(g, card);
    // Elvish Spirit Guide : la carte est exilée de la main pour payer le coût.
    if (cost.exileSelf && card.zone === "hand") moveCardTo(g, card.instanceId, "exile", "top");
    // Grinning Ignus : « {R}, Return this creature to its owner's hand: Add {C}{C}{R}. »
    if (cost.returnSelf) moveCardTo(g, card.instanceId, "hand", "top");
    applySpellEffects(g, source, ability.effects.effects, [], []);
    return;
  }
  if (cost.sacrificeSelf) {
    sacrificeCost(g, card);
    costParts.push("en le sacrifiant");
  }
  if (cost.libraryBottomSelf) {
    moveCardTo(g, card.instanceId, "library", "bottom");
    costParts.push("en la mettant sous sa bibliothèque");
  }
  if (cost.returnSelf) {
    moveCardTo(g, card.instanceId, "hand", "top");
    costParts.push("en le renvoyant dans la main de son propriétaire");
  }
  if (cost.discardSelf) {
    const recyclage = /^(?:Basic land|[A-Za-z]+)?cycling\b/i.test(ability.text);
    discardCard(g, card.instanceId, { cost: true, recyclee: recyclage });
    costParts.push("en le défaussant");
    // Recyclage (702.29a) : défausser la carte est le coût ; « when you cycle this card » se déclenche (702.29d).
    if (recyclage) emit(g, { type: "cycled", playerId: actor.id, cardId: card.instanceId, x: hasX ? xPaid : 0 });
  }
  payerCartes();
  if (toGraveyard) {
    noterCout("rangee", [toGraveyard]);
    const name = cardName(g, toGraveyard);
    moveCardTo(g, toGraveyard.instanceId, "graveyard", "top");
    costParts.push(`en mettant ${name} de l'exil dans le cimetière de son propriétaire`);
  }
  if (materials.length > 0) {
    const names = materials.map((c) => cardName(g, c));
    for (const k of Object.values(g.cards)) if (k.faconne === card.instanceId) delete editCardOf(g, k).faconne;
    for (const c of materials) {
      const exilee = moveCardTo(g, c.instanceId, "exile", "top");
      if (exilee.zone === "exile" && g.cards[exilee.instanceId]) editCardOf(g, exilee).faconne = card.instanceId;
    }
    costParts.push(`en exilant ${names.join(", ")} (fabrication)`);
  }
  if (cost.revealSelf) {
    // 702.57b : la carte reste révélée dans la main jusqu'à la prochaine étape ou phase qui n'est pas un entretien (`cacherPrevisions`).
    const montree = editCardOf(g, card);
    montree.previsionCachee ??= [...montree.revealedTo];
    addRevealed(g, montree, g.turnOrder);
    announceReveal(g, actor.id, [card.instanceId]);
    costParts.push("en la révélant de sa main");
  }
  if (cost.exileSelf) {
    const fromGraveyard = card.zone === "graveyard";
    moveCardTo(g, card.instanceId, "exile", "top");
    costParts.push(fromGraveyard ? "en l'exilant de son cimetière" : "en l'exilant");
  }
  const instance = newInstance(g, sourceDataId, actor.id, "stack");
  instance.faceIndex = sourceFaceIndex;
  instance.revealedTo = [...g.turnOrder];
  instance.ability = { ...stackAbility, ...(costExiledIds.length > 0 ? { costExiledIds } : {}), ...(coutCartes.length > 0 ? { coutCartes } : {}) };
  // « If the discarded card was a land card » : les cartes défaussées pour le coût, telles qu'elles étaient en main (608.2h).
  if (resultatDuCout !== undefined || defaussesDuCout.length > 0) instance.ability = { ...instance.ability, reprise: { moves: defaussesDuCout, ...(resultatDuCout !== undefined ? { dieRoll: resultatDuCout } : {}) } };
  // Story Circle : la couleur ou le type choisi par la source reste connu si elle quitte le champ de bataille avant la résolution (113.7a).
  if (chosenBySource) instance.chosenType = chosenBySource;
  if (cost.sacrificeAny) instance.xValue = 1 + alsoSacrificed.length;
  if (hasX || cost.sacrifice?.manaValueX || coutEnX(cost) || cost.removeCounter?.all || cost.donneur?.marqueurs || cost.loyaltyX) instance.xValue = xPaid;
  instance.targets = targets.map((t) => ({ ...t }));
  if (ability.effects.hote) poserHote(g, instance, instance.ability);
  // 602.2b / 700.2 : les modes d'une capacité activée se choisissent en l'activant (Survivor's Med Kit), puis ses cibles ;
  // un mode sans cible légale ne peut pas être choisi (sans assez de modes possibles, l'activation est refusée).
  if (modalAtStack(g, instance, ability.effects)) {
    if (!ability.effects.modes!.countX && legalModes(g, instance).length < modesMin(ability.effects.modes!)) throw new ActionError(`${name} : aucun mode ne peut être choisi.`);
    instance.modes = { atStack: true };
    instance.targets = [];
  }
  g.stack.push(instance.instanceId);
  emitTargeted(g, instance);
  const aimed = instance.targets.length > 0 ? ` sur ${instance.targets.map((t) => targetName(g, t)).join(", ")}` : "";
  const how2 = costParts.length > 0 ? ` (${costParts.join(", ")})` : "";
  log(g, actor.id, `${actor.name} active ${name}${aimed}${how2} : « ${ability.text} ».`);
  // Sunken Palace : le mana dépensé pour activer la capacité la fait copier (602.2 : elle est déjà sur la pile).
  for (const r of paid?.riders ?? []) if (r.rider === "copier") copierLePaye(g, actor, instance, r);
  // Verrak (119.4 : les PV payés pour le coût, mana phyrexian compris), Ashnod the Uncaring : des permanents sacrifiés pour le coût.
  const viePayee = lifeCost + (paid?.life ?? 0);
  const sacrifie = cost.sacrificeSelf || (!!sacrificed && !cost.sacrificeReturn && !cost.sacrificeExile);
  // Rings of Brighthearth : « Whenever you activate an ability » (602.2 : la capacité est activée une fois mise sur la pile et payée).
  emit(g, { type: "activated", ...(paid && paid.spent.length > 0 ? { mana: paid.spent.filter((x) => /^[WUBRGC]$/.test(x)).length } : {}), ...(cost.tap ? { engage: true as const } : {}), ...(ability.zone === "graveyard" ? { duCimetiere: true as const } : {}), playerId: actor.id, cardId: instance.instanceId, sourceId: card.instanceId, typeLine: currentTypeLine(g, card), ...(cost.loyalty !== undefined ? { loyalty: true } : {}), ...(viePayee > 0 ? { viePayee } : {}), ...(sacrifie ? { sacrifie: true as const } : {}), ...(/\{X\}/.test(ability.costText) ? { hasX: true } : {}), ...(ability.exhaust ? { genre: "exhaust" } : ability.boast ? { genre: "boast" } : g.cardData[card.cardId]?.keywords.includes("Outlast") && /\{T\}: Put a \+1\/\+1 counter on this creature\. Activate only as a sorcery\.$/i.test(ability.text) ? { genre: "outlast" } : {}) });
}


/** Le terrain a-t-il un type de terrain non de base (Desert, Gate, Locus, Urza's… : 205.3i) ? */
/** Belt of Giant Strength : la force de la créature visée (0 si elle est absente ou négative). */
function forceVisee(g: GameState, targets: readonly Target[] | undefined): number {
  const t = targets?.find((x) => x.kind === "card");
  const c = t ? g.cards[t.id] : undefined;
  return c ? Math.max(0, creatureStats(g, c).power) : 0;
}

function hasNonbasicLandType(typeLine: string): boolean {
  if (!/\bLand\b/.test(typeLine)) return false;
  return (typeLine.split("—")[1] ?? "").trim().split(/\s+/).filter((w) => w && !/^(?:Plains|Island|Swamp|Mountain|Forest)$/.test(w)).length > 0;
}

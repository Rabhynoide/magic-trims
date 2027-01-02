import { currentTypeLine } from "./reducer-mana.js";
import { toutFletrit } from "./combat.js";
import { applyNomsEffect } from "./spell-exec/noms.js";
import { applyRemplacementsEffect } from "./spell-exec/remplacements.js";
import { applyPeutPayerEffect } from "./spell-exec/peut-payer.js";
import { infecteSansPv, loyautePerdue, nombreMeule, plafonnerPerte, pvSousZero, statiquesActifs } from "./remplacements-actifs.js";
import { applyJetonsCopiesEffect } from "./spell-exec/jetons-copies.js";
import { applyDevientCopieEffect } from "./spell-exec/devient-copie.js";
import { applyRetraitMarqueursEffect } from "./spell-exec/retrait-marqueurs.js";
import { applyChapitresEffect } from "./spell-exec/chapitres.js";
import { applyDesEtPiecesEffect } from "./spell-exec/des-et-pieces.js";
import { applyEffetsIsoles } from "./spell-exec/effets-isoles.js";
import { applyPreconsBibliotheque } from "./spell-exec/precons-bibliotheque.js";
import { applyPreconsLot2 } from "./spell-exec/precons-lot2.js";
import { applyPreconsLot3 } from "./spell-exec/precons-lot3.js";
import { applyPreconsLot4 } from "./spell-exec/precons-lot4.js";
import { applyPreconsLot5a } from "./spell-exec/precons-lot5a.js";
import { applyPreconsLot5b } from "./spell-exec/precons-lot5b.js";
import { applyPreconsLot5c } from "./spell-exec/precons-lot5c.js";
import { applyPreconsLot5d } from "./spell-exec/precons-lot5d.js";
import { applyPreconsLot5e } from "./spell-exec/precons-lot5e.js";
import { applyPreconsLot5f } from "./spell-exec/precons-lot5f.js";
import { applyManquantesO1 } from "./spell-exec/manquantes-o1.js";
import { applyManquantesS2 } from "./spell-exec/manquantes-s2.js";
import { applyManquantesO2 } from "./spell-exec/manquantes-o2.js";
import { applyManquantesS1 } from "./spell-exec/manquantes-s1.js";
import { applyCiblesFacultativesEffect } from "./spell-exec/cibles-facultatives.js";
import { applyDefausseEffect } from "./spell-exec/defausse.js";
import { applyAttaqueEffect } from "./spell-exec/attaque.js";
import { applyEphemeresEffect } from "./spell-exec/ephemeres-et-rituels.js";
import { applyLancementEffect } from "./spell-exec/lancement.js";
import { applyArriveeEffect } from "./spell-exec/arrivee.js";
import { applyBlessuresDeCombatEffect } from "./spell-exec/blessures-de-combat.js";
import { applyDeCetteFaconEffect, suiteDeRegeneration } from "./spell-exec/de-cette-facon.js";
import { applyActiveesEffect } from "./spell-exec/activees.js";
import { applyActiveesSuiteEffect } from "./spell-exec/activees-suite.js";
import { applyMortsEffect } from "./spell-exec/morts.js";
import { applySortsSuiteEffect } from "./spell-exec/sorts-suite.js";
import { applyBlocsImperatifsEffect } from "./spell-exec/blocs-imperatifs.js";
import { applyBlocsImperatifsFinEffect } from "./spell-exec/blocs-imperatifs-fin.js";
import { applyBlocsImperatifsSuiteEffect } from "./spell-exec/blocs-imperatifs-suite.js";
import { applyRaresEffect } from "./spell-exec/evenements-rares.js";
import { applyCouleursEffect } from "./spell-exec/couleurs.js";
import { applyEntretienEffect } from "./spell-exec/entretien.js";
import { applyEquipementEffect } from "./spell-exec/equipement.js";
import { applyVotesDesSallesEffect } from "./spell-exec/votes-des-salles.js";
import { editCard, editCardOf } from "./etat-copie.js";
import { noteDamageStat } from "./recap.js";
import { CANT_BE_REGENERATED } from "./text.js";
import { lifeSharers, poisonSharers, areTeammates } from "./modes.js";
import { matchesPermanent, parseToken, type Effect, type Target } from "./effects.js";
import { activeDamageRedirects, redirectApplies, staticConditionHolds, cantGainLife, playersCantGetCounters, lifeLossMultiplier, modifyDamage, staticsOf, type DamageSource, grantedTo } from "./statics.js";
import type { ReplaceWho } from "./life-draw-replace.js";
import { askReplacementChoice, resolveReplacements, type Replacement } from "./replacement.js";
import { colorsOf, creatureStats, hasUmbraArmor, hasKeyword, isCreature, motsClesDeBlessures } from "./combat.js";
import { type CardInstance, type GameState, type MotCleDeBlessures, type PlayerId, type PlayerState } from "./types.js";
import { applyRetraitEffect } from "./spell-exec/retrait.js";
import { applyDessusEffect } from "./spell-exec/dessus.js";
import { applyFouilleEffect } from "./spell-exec/fouille.js";
import { applyBibliothequeEffect } from "./spell-exec/bibliotheque.js";
import { applyLancerJouerEffect } from "./spell-exec/lancer-jouer.js";
import { applyCopiesEffect } from "./spell-exec/copies.js";
import { applyJetonsMarqueursEffect } from "./spell-exec/jetons-marqueurs.js";
import { applyTypesCreatureEffect } from "./spell-exec/types-creature.js";
import { applyEnPlusEffect } from "./spell-exec/en-plus.js";
import { applySuitesDObjetEffect } from "./spell-exec/suites-d-objet.js";
import { applyChoixTableEffect } from "./spell-exec/choix-table.js";
import { applyManaEffect } from "./spell-exec/mana.js";
import { applyBlessuresVieEffect } from "./spell-exec/blessures-vie.js";
import { applyModificationsEffect } from "./spell-exec/modifications.js";
import { applyTourCombatEffect } from "./spell-exec/tour-combat.js";
import { type EffectContext } from "./spell-exec/context.js";
import { targetName } from "./reducer-cibles.js";
import { cardName, createReplacedTokens, drawCards, log, names, plural, registerTokenData, sousTypesDuJeton } from "./reducer-divers.js";
import { noteFait } from "./statics-conditions-tour.js";
import { NAMED_TOKENS, NAMED_TOKEN_COLORS, attachmentsOf, emit, emitAttache, emitEnters, emitMilled, newInstance } from "./reducer-instances.js";
import { removeAttacker } from "./reducer-combat.js";
import { removeCounters, addCounters, addPoison, avecPoseur, marqueursArrivee, tokenCount } from "./reducer-marqueurs.js";
import { V } from "./reducer-variables.js";
import { lifeLocked, pairedPartner, tapCard } from "./reducer-permanents.js";
import { millTop, moveCardTo } from "./reducer-zones.js";
import { damageHooks } from "./statics-degats.js";

/** Un effet qui remplace les blessures par autre chose (614.1a), sans les prévenir : pas de « prévenues » au journal. */
export const isReplacedDamage = (id: string): boolean => /^(?:combatDamageToMill|damageReplace):/.test(id);

/** Un morceau de blessures après les redirections : `skip` = effets de remplacement ou de prévention déjà appliqués à l'événement (614.5). */
interface RoutedDamage {
  t: Target;
  amount: number;
  skip?: ReadonlySet<string>;
}

/**
 * 614.9 : les redirections (Heroic Sacrifice, en-Kor, Pariah, Kor Chant…) envoient tout ou partie des blessures vers un autre destinataire.
 * Chaque redirection s'applique au plus une fois par événement (614.5) ; la nouvelle destination peut à son tour être redirigée.
 * Une redirection vers ou depuis un permanent qui n'est plus sur le champ de bataille, ou plus une créature, un planeswalker ou une bataille,
 * ou vers un joueur qui a quitté la partie, ne fait rien. Renvoie les morceaux (destinataire, quantité, effets déjà appliqués).
 * 616.1 : quand une redirection et d'autres remplacements ou préventions (`modifyDamage`) s'appliquent au même destinataire, le joueur touché
 * (ou le contrôleur du permanent touché) choisit ce qui passe d'abord : une redirection, ou les autres effets (puis la redirection du reste).
 */
export function routeDamage(g: GameState, sourceName: string, from: DamageSource, t: Target, amount: number, used: ReadonlySet<string> = new Set(), skip: ReadonlySet<string> = new Set()): RoutedDamage[] {
  if (amount <= 0) return [];
  const victim = t.kind === "player" ? { player: t.id } : { card: g.cards[t.id] };
  const list = [...(g.damageRedirects ?? []).map((r, i) => ({ r, key: `turn:${i}` })), ...activeDamageRedirects(g).map((r) => ({ r, key: r.key! }))];
  const damageable = (c: CardInstance | undefined): boolean => !!c && c.zone === "battlefield" && (isCreature(g, c) || !!c.hasLoyalty || !!c.hasDefense);
  const candidates: { r: (typeof list)[number]["r"]; key: string; dest: Target }[] = [];
  for (const { r, key } of from.sansRedirection ? [] : list) {
    if (used.has(key) || !redirectApplies(g, r, from, victim)) continue;
    if (victim.card && !damageable(victim.card)) continue;
    let dest: Target | undefined;
    if (r.dest.card) dest = { kind: "card", id: r.dest.card };
    else if (r.dest.player) dest = { kind: "player", id: r.dest.player };
    else if (r.dest.sourceController) dest = { kind: "player", id: from.controllerId };
    else if (r.dest.victimController && victim.card) dest = { kind: "player", id: victim.card.controllerId };
    else if (r.dest.source) {
      const c = from.creature ?? (from.sourceId ? g.cards[from.sourceId] : undefined);
      const perm = c?.ability ? g.cards[c.ability.sourceId] : c;
      if (perm) dest = { kind: "card", id: perm.instanceId };
    }
    if (!dest || (dest.kind === t.kind && dest.id === t.id)) continue;
    if (dest.kind === "card" ? !damageable(g.cards[dest.id]) : !g.players[dest.id] || g.players[dest.id]!.hasConceded) continue;
    candidates.push({ r, key, dest });
  }
  if (candidates.length === 0) return [{ t, amount, ...(skip.size > 0 ? { skip } : {}) }];
  const affected = t.kind === "player" ? t.id : victim.card!.controllerId;
  // 616.1 : d'autres remplacements ou préventions s'appliquent ici (bouclier, prévention, doublement…) : ils peuvent passer avant la redirection.
  // 616.1f : le joueur en choisit un seul, puis le choix recommence avec ce qui s'applique encore.
  const others: { id: string; label: string }[] = [];
  modifyDamage(g, from, victim, amount, { skip, dryRun: true, options: others });
  const options = [
    ...candidates.map((c) => ({ id: c.key, label: `${c.r.sourceName} : à ${targetName(g, c.dest)}` })),
    ...others,
  ];
  const pickId =
    options.length === 1
      ? options[0]!.id
      : askReplacementChoice(affected, `Blessures de ${sourceName} à ${targetName(g, t)} : quel effet s'applique d'abord ?`, options, candidates[0]!.key);
  if (others.some((o) => o.id === pickId)) {
    // Cet effet seul s'applique au destinataire actuel, puis le reste peut encore être modifié ou redirigé.
    const applied: string[] = [];
    const left = modifyDamage(g, from, victim, amount, { skip, applied, only: pickId });
    const nextSkip = new Set([...skip, ...applied]);
    if (left <= 0) {
      if (!applied.some(isReplacedDamage)) log(g, null, `Les blessures de ${sourceName} sont prévenues.`);
      return [];
    }
    return routeDamage(g, sourceName, from, t, left, used, nextSkip).map((p) => ({ ...p, skip: new Set([...nextSkip, ...(p.skip ?? [])]) }));
  }
  const { r, key, dest } = candidates.find((c) => c.key === pickId) ?? candidates[0]!;
  const n = r.remaining !== undefined ? Math.min(r.remaining, amount) : amount;
  if (r.remaining !== undefined) r.remaining -= n;
  if (r.once) r.used = true;
  log(g, null, `${r.sourceName} : ${n < amount ? `${plural(n, "blessure")} de ${sourceName}` : `les blessures de ${sourceName}`} ${n > 1 || n === amount ? "sont infligées" : "est infligée"} à ${targetName(g, dest)} à la place.`);
  const next = new Set(used).add(key);
  return [...routeDamage(g, sourceName, from, dest, n, next, skip), ...routeDamage(g, sourceName, from, t, amount - n, next, skip)];
}


/** Otherworldly Escort, Steel Hellkite : les joueurs blessés par cette source ce tour (`combat` : par des blessures de combat). */
export function noteDamagedPlayer(g: GameState, source: CardInstance, playerId: PlayerId, combat: boolean): void {
  const prev = source.damagedPlayers?.turn === g.turn.number ? source.damagedPlayers : { turn: g.turn.number, players: [], combat: [] };
  // Inferno Trap : « you\'ve been dealt damage by two or more creatures this turn » (une entrée par créature et par joueur blessé).
  if (isCreature(g, source) && !(g.journalTour?.turn === g.turn.number && g.journalTour.faits.some((f) => f.k === "degats" && f.p === playerId && f.id === source.instanceId))) noteFait(g, { k: "degats", p: playerId, id: source.instanceId });
  source = editCardOf(g, source);
  source.damagedPlayers = { turn: g.turn.number, players: [...new Set([...prev.players, playerId])], combat: combat ? [...new Set([...prev.combat, playerId])] : prev.combat };
}


export function dealDamage(g: GameState, sourceName: string, t: Target, raw: number, from: DamageSource): number {
  if (raw <= 0) return 0;
  return routeDamage(g, sourceName, from, t, raw).reduce((n, piece) => n + dealRoutedDamage(g, sourceName, piece.t, piece.amount, from, piece.skip), 0);
}


/**
 * Les mots-clés de la source qui changent le résultat de ses blessures (120.3, 702.2b, 702.15b) : ceux du permanent, sa dernière
 * information connue s'il est parti (702.2e, 702.15c), ou ceux de l'objet dans une autre zone (702.2d, 702.15d).
 */
function motsClesDeLaSource(g: GameState, from: DamageSource): { controllerId: PlayerId; mots: MotCleDeBlessures[] } {
  if (from.lastKnown) return { controllerId: from.lastKnown.controllerId, mots: from.lastKnown.motsCles ?? [] };
  const src = from.sourceId ? g.cards[from.sourceId] : undefined;
  if (!src) return { controllerId: from.controllerId, mots: [] };
  return { controllerId: src.zone === "battlefield" ? src.controllerId : from.controllerId, mots: motsClesDeBlessures(g, src) };
}


/** Inflige les blessures, puis ce que le contact mortel et le lien de vie de la source y ajoutent, hors combat (sort, capacité, combat singulier). */
function dealRoutedDamage(g: GameState, sourceName: string, t: Target, raw: number, from: DamageSource, skip?: ReadonlySet<string>): number {
  if (raw <= 0) return 0;
  const source = motsClesDeLaSource(g, from);
  const done = infliger(g, sourceName, t, raw, from, source.mots, skip);
  if (done <= 0) return done;
  const victim = t.kind === "card" ? g.cards[t.id] : undefined;
  if (source.mots.includes("Deathtouch") && victim?.zone === "battlefield" && isCreature(g, victim)) editCardOf(g, victim).deathtouched = true;
  if (source.mots.includes("Lifelink")) {
    const cle = `${from.sourceId ?? ""}|${source.controllerId}`;
    if (V.liensDeVie) V.liensDeVie.set(cle, { playerId: source.controllerId, amount: (V.liensDeVie.get(cle)?.amount ?? 0) + done });
    else gainDuLien(g, source.controllerId, done);
  }
  return done;
}


/**
 * Les blessures qu'une même source inflige pendant `run` (un effet : plusieurs créatures et joueurs à la fois) ne font qu'un gain par
 * lien de vie ; chaque source a le sien (702.15e).
 */
export function withLiensDeVie<T>(g: GameState, run: () => T): T {
  const avant = V.liensDeVie;
  const gains: NonNullable<typeof V.liensDeVie> = new Map();
  V.liensDeVie = gains;
  try {
    const out = run();
    V.liensDeVie = null;
    for (const { playerId, amount } of gains.values()) gainDuLien(g, playerId, amount);
    return out;
  } finally {
    V.liensDeVie = avant;
  }
}


function infliger(g: GameState, sourceName: string, t: Target, raw: number, from: DamageSource, mots: MotCleDeBlessures[], skip?: ReadonlySet<string>): number {
  const target = t.kind === "player" ? { player: t.id } : { card: g.cards[t.id] };
  const applied: string[] = [];
  const amount = modifyDamage(g, from, target, raw, { ...(skip ? { skip } : {}), applied });
  if (amount <= 0) {
    // Undead Alchemist : remplacées par de la meule (déjà écrite au journal), pas prévenues.
    if (!applied.some(isReplacedDamage)) log(g, null, `Les blessures de ${sourceName} sont prévenues.`);
    return 0;
  }
  // Temple of Power : blessures non liées au combat infligées ce tour par les sources de chaque couleur que contrôle ce joueur (couleur au moment des blessures, 609.7).
  if (!from.combat && g.players[from.controllerId] && (t.kind === "player" || g.cards[t.id]?.zone === "battlefield")) {
    const c = from.creature ?? (from.sourceId ? g.cards[from.sourceId] : undefined);
    const obj = c?.ability ? g.cards[c.ability.sourceId] : c;
    const colors = from.lastKnown?.colors ?? (obj ? colorsOf(g, obj) : (from.colors ?? []));
    if (colors.length > 0) {
      const p = g.players[from.controllerId]!;
      const prev = p.noncombatDamageByColor?.turn === g.turn.number ? p.noncombatDamageByColor.byColor : {};
      const byColor = { ...prev };
      for (const col of new Set(colors)) byColor[col] = (byColor[col] ?? 0) + amount;
      p.noncombatDamageByColor = { turn: g.turn.number, byColor };
    }
  }
  // « Whenever ~ deals damage » (Mourning Thrull) : la source, son contrôleur et le destinataire.
  if (from.sourceId && g.cards[from.sourceId] && (t.kind === "player" || g.cards[t.id]?.zone === "battlefield")) {
    const src = g.cards[from.sourceId]!;
    const touche = t.kind === "card" ? g.cards[t.id] : undefined;
    const exces = touche ? Math.max(0, amount - mortelles(g, touche, hasKeyword(g, src, "Deathtouch"))) : 0;
    emit(g, { type: "damageDealt", ...(touche && isCreature(g, touche) ? { endurance: creatureStats(g, touche).toughness } : {}), ...(from.spell ? { sort: true, ...(t.kind === "card" && src.targets?.length && src.targets.every((x) => x.kind === "card" && x.id === t.id) ? { cibleSeule: true } : {}) } : {}), cardId: from.sourceId, controllerId: from.controllerId, amount, combat: from.combat, ...(exces > 0 ? { excess: exces } : {}), ...(t.kind === "player" ? { playerId: t.id } : { targetId: t.id }), ...(src.zone === "battlefield" && !src.faceDown ? { was: { dataId: src.cardId, faceIndex: src.faceIndex }, ...attachmentsOf(g, src) } : {}) });
  }
  // Infection et flétrissure (120.3) valent aussi hors combat : marqueurs poison pour un joueur, marqueurs -1/-1 pour une créature.
  let dealer = from.sourceId ? g.cards[from.sourceId] : undefined;
  if (dealer) {
    const prev = dealer.damageDealtTurn;
    const same = prev && prev.turn === g.turn.number && prev.moves === (dealer.moves ?? 0);
    dealer = editCardOf(g, dealer);
    dealer.aBlesse = dealer.moves ?? 0;
    dealer.damageDealtTurn = { turn: g.turn.number, moves: dealer.moves ?? 0, amount: (same ? prev.amount : 0) + amount };
  }
  const onBattlefield = dealer?.zone === "battlefield" && !dealer.faceDown;
  const infect = mots.includes("Infect") || (t.kind === "player" && infecteSansPv(g, t.id));
  const wither = infect || mots.includes("Wither") || toutFletrit(g);
  if (t.kind === "player") {
    if (infect) {
      const sharers = poisonSharers(g, t.id).filter((p) => !p.hasConceded);
      avecPoseur(dealer?.controllerId, () => addPoison(g, sharers, amount));
      if (onBattlefield && sharers.length > 0) emit(g, { type: "playerDamage", cardId: dealer!.instanceId, controllerId: dealer!.controllerId, playerId: t.id, amount, ...(isCreature(g, dealer!) ? {} : { horsCreature: true as const }) });
      log(g, null, `${sourceName} inflige ${plural(amount, "marqueur poison", "marqueurs poison")} à ${names(sharers)}.`);
      if (dealer) noteDamagedPlayer(g, dealer, t.id, !!from.combat);
      noteDamageStat(g, sourceName, from.controllerId, t.id, amount);
      emit(g, { type: "playerDamaged", playerId: t.id, amount });
      return amount;
    }
    if (lifeLocked(g, t.id)) {
      log(g, null, `${sourceName} inflige ${amount} blessure${amount > 1 ? "s" : ""} à ${g.players[t.id]!.name}, dont les points de vie ne peuvent pas changer.`);
      emit(g, { type: "playerDamaged", playerId: t.id, amount });
      return amount;
    }
    if (damageCausesNoLifeLoss(g, t.id)) {
      // Archon of Coronation : les blessures sont infligées (déclencheurs, monarque) mais ne font pas perdre de points de vie.
      if (onBattlefield) emit(g, { type: "playerDamage", cardId: dealer!.instanceId, controllerId: dealer!.controllerId, playerId: t.id, amount, ...(isCreature(g, dealer!) ? {} : { horsCreature: true as const }) });
      log(g, null, `${sourceName} inflige ${amount} blessure${amount > 1 ? "s" : ""} à ${g.players[t.id]!.name}, qui ne perd pas de points de vie.`);
      if (dealer) noteDamagedPlayer(g, dealer, t.id, !!from.combat);
      emit(g, { type: "playerDamaged", playerId: t.id, amount });
      return amount;
    }
    const sharers = lifeSharers(g, t.id);
    const loss = plafonnerPerte(g, g.players[t.id]!, amount * lifeLossMultiplier(g, t.id));
    for (const p of sharers) p.life -= loss;
    pvSousZero(g, g.players[t.id]!);
    if (loss > 0) emit(g, { type: "lifeLoss", playerId: t.id, amount: loss });
    if (onBattlefield) {
      emit(g, { type: "playerDamage", cardId: dealer!.instanceId, controllerId: dealer!.controllerId, playerId: t.id, amount, ...(isCreature(g, dealer!) ? {} : { horsCreature: true as const }) });
    }
    log(g, null, `${sourceName} inflige ${amount} blessure${amount > 1 ? "s" : ""} à ${names(sharers)} (${sharers[0]!.life} PV).`);
    if (dealer) noteDamagedPlayer(g, dealer, t.id, !!from.combat);
    noteDamageStat(g, sourceName, from.controllerId, t.id, amount);
    emit(g, { type: "playerDamaged", playerId: t.id, amount });
    return amount;
  }
  let card = (g.cards[t.id] && editCard(g, t.id));
  if (!card || card.zone !== "battlefield") return 0;
  // 120.4a, 120.10 : le surplus au-delà des blessures mortelles, de la loyauté ou de la défense (le plus grand si plusieurs s'appliquent).
  const seuil = mortelles(g, card, mots.includes("Deathtouch"));
  if (seuil !== Infinity) V.excessDamage += Math.max(0, amount - seuil);
  // 120.3c : les blessures retirent des marqueurs de loyauté (Chandra, Fire Artisan le voit).
  if (card.hasLoyalty) {
    removeCounters(g, card, "loyalty", loyautePerdue(g, card, amount));
    card = editCard(g, card.instanceId);
  }
  if (card.hasDefense) card.counters["défense"] = Math.max(0, (card.counters["défense"] ?? 0) - amount);
  if (isCreature(g, card)) {
    // 120.3d / 120.3e : les marqueurs -1/-1 de l'infection et de la flétrissure sont mis par le contrôleur de la source (Vorinclex, Monstrous Raider).
    if (wither) avecPoseur(dealer?.controllerId, () => addCounters(g, card, "-1/-1", amount));
    else card.damage = (card.damage ?? 0) + amount;
    if (from.sourceId && !card.damagedBy?.includes(from.sourceId)) (card.damagedBy ??= []).push(from.sourceId);
    if (!card.blesseePar?.includes(from.controllerId)) card.blesseePar = [...(card.blesseePar ?? []), from.controllerId];
    noterBlessuresRecues(g, card, from.controllerId, amount, dealer);
  }
  const partner = pairedPartner(g, card);
  emit(g, { type: "damaged", cardId: card.instanceId, sourceControllerId: from.controllerId, amount, ...(partner ? { pairedWith: partner.instanceId } : {}), first: card.lastDamagedTurn !== g.turn.number, ...(from.combat ? { combat: true } : {}), ...(!card.faceDown ? { was: { controllerId: card.controllerId, dataId: card.cardId, faceIndex: card.faceIndex } } : {}) });
  card.lastDamagedTurn = g.turn.number;
  log(g, null, `${sourceName} inflige ${amount} blessure${amount > 1 ? "s" : ""} à ${cardName(g, card)}.`);
  return amount;
}


/** 120.4a : les blessures mortelles pour ce permanent (contact mortel : 1 suffit), ce qu'il reste de sa loyauté ou de sa défense ; le plus petit si plusieurs s'appliquent. */
export function mortelles(g: GameState, card: CardInstance, contactMortel: boolean): number {
  const seuils: number[] = [];
  if (isCreature(g, card)) {
    const reste = Math.max(0, creatureStats(g, card).toughness - (card.damage ?? 0));
    seuils.push(contactMortel ? Math.min(1, reste) : reste);
  }
  if (card.hasLoyalty) seuils.push(card.counters["loyalty"] ?? 0);
  if (card.hasDefense) seuils.push(card.counters["défense"] ?? 0);
  return Math.min(...seuils);
}


/** Les blessures d'une créature (combat singulier, morsure) ; renvoie le montant infligé. */
export function creatureDamage(g: GameState, from: CardInstance, to: Target, power: number): number {
  return dealDamage(g, cardName(g, from), to, power, { controllerId: from.controllerId, spell: false, combat: false, colors: g.cardData[from.cardId]?.colors ?? [], sourceId: from.instanceId });
}


/** Lien de vie : le contrôleur de la source gagne autant de points de vie que de blessures infligées. */
function gainDuLien(g: GameState, playerId: PlayerId, amount: number): void {
  if (!g.players[playerId] || g.players[playerId]!.hasConceded) return;
  // 702.15b : un gain dû aux blessures elles-mêmes, pas à un sort ou une capacité (Rain of Gore).
  const avant = V.lienDeVie;
  V.lienDeVie = true;
  try {
    changeLife(g, playerId, amount);
  } finally {
    V.lienDeVie = avant;
  }
}


/** Donne des marqueurs poison à un joueur (et à son équipe quand les coéquipiers partagent le poison). */
export function givePoison(g: GameState, playerId: PlayerId, count: number): void {
  const sharers = poisonSharers(g, playerId).filter((p) => !p.hasConceded);
  if (count <= 0 || sharers.length === 0) return;
  if (playersCantGetCounters(g)) return;
  addPoison(g, sharers, count);
  log(g, null, `${names(sharers)} ${sharers.length > 1 ? "reçoivent" : "reçoit"} ${plural(count, "marqueur poison", "marqueurs poison")} (${sharers[0]!.poison}).`);
}


/**
 * Destruction (« destroy », blessures mortelles) : les marqueurs bouclier et la régénération la remplacent (614, 615).
 * Quand les deux sont possibles, le contrôleur choisit lequel est utilisé (616.1) : tant que le choix n'est pas posé, le marqueur
 * bouclier passe d'abord. Renvoie vrai si la destruction n'a pas lieu.
 */
export function replaceDestruction(g: GameState, card: CardInstance, noRegen = false): boolean {
  const effects: Replacement<{ destroyed: boolean }>[] = [];
  // Dr. McCoy : « … would be destroyed, instead remove all +1/+1 counters from it and all damage already dealt to it is healed ».
  for (const a of statiquesActifs(g, undefined, "destructionRemplacee")) {
    if ((a.s.autres && a.source.instanceId === card.instanceId) || !matchesPermanent(g, card, a.s.filter, a.controllerId)) continue;
    const { retire } = a.s;
    effects.push({
      id: a.id,
      label: a.nom,
      applies: (e) => e.destroyed,
      apply: () => ({ destroyed: false }),
      commit: () => {
        card = editCardOf(g, card);
        delete card.damage;
        delete card.deathtouched;
        removeCounters(g, card, retire, card.counters[retire] ?? 0);
        log(g, null, `${a.nom} : ${cardName(g, card)} n'est pas détruit(e), perd ses marqueurs ${retire} et ses blessures sont soignées.`);
      },
    });
  }
  const shields = card.counters.shield ?? 0;
  if (shields > 0) {
    effects.push({
      id: "shield",
      label: "Marqueur bouclier",
      applies: (e) => e.destroyed,
      apply: () => ({ destroyed: false }),
      commit: () => {
        card = editCardOf(g, card);
        if (shields > 1) card.counters.shield = shields - 1;
        else delete card.counters.shield;
        log(g, null, `${cardName(g, card)} perd un marqueur bouclier à la place.`);
      },
    });
  }
  if (card.regenerationShield && !noRegen && !grantedTo(g, card).keywords.includes(CANT_BE_REGENERATED)) {
    effects.push({
      id: "regeneration",
      label: "Régénération",
      applies: (e) => e.destroyed,
      apply: () => ({ destroyed: false }),
      commit: () => {
        card = editCardOf(g, card);
        delete card.regenerationShield;
        card.regeneree = { turn: g.turn.number, n: (card.regeneree?.turn === g.turn.number ? card.regeneree.n : 0) + 1 };
        delete card.damage;
        delete card.deathtouched;
        tapCard(g, card);
        if (g.combat) {
          removeAttacker(g.combat, card.instanceId);
          delete g.combat.blockers[card.instanceId];
        }
        log(g, null, `${cardName(g, card)} se régénère.`);
        const suite = card.regenerationSuite;
        delete card.regenerationSuite;
        if (suite) suiteDeRegeneration(g, card, suite);
      },
    });
  }
  // Armure d'ombre (702.89a) : « If enchanted permanent would be destroyed, instead remove all damage marked on it and destroy this Aura. »
  for (const aura of g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield.map((cid) => g.cards[cid]!)).filter((a) => a.attachedTo === card.instanceId && hasUmbraArmor(g, a))) {
    effects.push({
      id: `umbra:${aura.instanceId}`,
      label: `Armure d'ombre (${cardName(g, aura)})`,
      applies: (e) => e.destroyed,
      apply: () => ({ destroyed: false }),
      commit: () => {
        card = editCardOf(g, card);
        delete card.damage;
        delete card.deathtouched;
        log(g, null, `${cardName(g, card)} n'est pas détruit(e) : ses blessures sont retirées et ${cardName(g, aura)} est détruite à la place (armure d'ombre).`);
        if (aura.zone === "battlefield" && !hasKeyword(g, aura, "Indestructible") && !replaceDestruction(g, aura)) moveCardTo(g, aura.instanceId, "graveyard", "top");
      },
    });
  }
  if (effects.length === 0) return false;
  return !resolveReplacements({ destroyed: true }, effects, { score: (e) => (e.destroyed ? 1 : 0), chooser: { playerId: card.controllerId, what: `Destruction de ${cardName(g, card)}` } }).event.destroyed;
}


export function changeLife(g: GameState, playerId: PlayerId, delta: number): number {
  // Retourne la variation réellement appliquée (0 si rien n'a changé : PV bloqués, gain impossible).
  if (delta === 0) return 0;
  if (lifeLocked(g, playerId)) {
    log(g, null, `Les points de vie de ${g.players[playerId]!.name} ne peuvent pas changer.`);
    return 0;
  }
  if (delta > 0 && cantGainLife(g, playerId)) {
    log(g, null, `${g.players[playerId]!.name} ne peut pas gagner de points de vie.`);
    return 0;
  }
  if (delta < 0 && g.players[playerId]!.cantLoseLifeTurn === g.turn.number) {
    log(g, null, `${g.players[playerId]!.name} ne peut pas perdre de points de vie ce tour.`);
    return 0;
  }
  // 614.1a / 616 : gain de vie remplacé (Rhox Faithmender, Tainted Remedy, Sulfuric Vortex, Lich…).
  if (delta > 0) {
    const rep = lifeGainReplacement(g, playerId, delta);
    if (rep.result !== "gain") {
      const p = g.players[playerId]!;
      if (rep.result === "lose") {
        log(g, null, `${rep.via} : ${p.name} perd des PV au lieu d'en gagner.`);
        changeLife(g, playerId, -rep.amount);
      } else if (rep.result === "draw") {
        log(g, null, `${rep.via} : ${p.name} pioche au lieu de gagner des PV.`);
        drawCards(g, p, rep.amount);
      } else log(g, null, `${rep.via} : ${p.name} ne gagne aucun PV.`);
      return 0;
    }
    delta = rep.amount;
  }
  // Bloodletter of Aclazotz : la perte est doublée (remplacement).
  if (delta < 0) delta *= lifeLossMultiplier(g, playerId);
  const sharers = lifeSharers(g, playerId);
  for (const p of sharers) {
    p.life += delta;
    if (delta > 0) p.lifeGainedThisTurn = { turn: g.turn.number, amount: (p.lifeGainedThisTurn?.turn === g.turn.number ? p.lifeGainedThisTurn.amount : 0) + delta };
  }
  if (delta < 0) pvSousZero(g, g.players[playerId]!);
  emit(g, delta > 0 ? { type: "lifeGain", playerId, amount: delta } : { type: "lifeLoss", playerId, amount: -delta });
  const verb = sharers.length > 1 ? (delta > 0 ? "gagnent" : "perdent") : delta > 0 ? "gagne" : "perd";
  log(g, null, `${names(sharers)} ${verb} ${Math.abs(delta)} PV (${sharers[0]!.life}).`);
  return delta;
}


/** Le joueur `playerId` est-il concerné par un remplacement « you / an opponent / a player » contrôlé par `controllerId` ? */
export function replaceWhoMatches(g: GameState, who: ReplaceWho, controllerId: PlayerId, playerId: PlayerId): boolean {
  if (who === "you") return controllerId === playerId;
  if (who === "opponent") return controllerId !== playerId && !areTeammates(g, controllerId, playerId);
  return true;
}


type LifeGainEvent = { result: "gain" | "none" | "lose" | "draw"; amount: number; via?: string };


/** 614.1a / 616.1 : ce que devient un gain de vie de `amount` PV ; le joueur concerné choisit l'ordre (plus 1 puis double, ou l'inverse). */
function lifeGainReplacement(g: GameState, playerId: PlayerId, amount: number): LifeGainEvent {
  const effects: Replacement<LifeGainEvent>[] = [];
  for (const p of Object.values(g.players)) {
    if (p.hasConceded) continue;
    for (const id of p.zones.battlefield) {
      const source = g.cards[id]!;
      staticsOf(g, source).forEach((s, i) => {
        if (s.kind !== "lifeGainReplace" || (s.rep.parSonEffet && (V.countersActor !== playerId || V.lienDeVie)) || !replaceWhoMatches(g, s.rep.who, p.id, playerId) || (s.when && !staticConditionHolds(g, s.when, source))) return;
        const op = s.rep.op;
        const via = cardName(g, source);
        const label =
          op.kind === "plus" ? `${via} : ${op.n} PV de plus` : op.kind === "times" ? `${via} : ${op.n === 2 ? "le double" : "le triple"} de PV` : op.kind === "none" ? `${via} : aucun PV` : op.kind === "lose" ? `${via} : perte de PV à la place` : `${via} : pioche à la place`;
        effects.push({
          id: `lifeGainReplace:${id}:${i}`,
          label,
          applies: (e) => e.result === "gain",
          apply: (e) =>
            op.kind === "plus" ? { ...e, amount: e.amount + op.n } : op.kind === "times" ? { ...e, amount: e.amount * op.n } : { result: op.kind, amount: e.amount, via },
        });
      });
    }
  }
  if (effects.length === 0) return { result: "gain", amount };
  // Plus c'est petit, mieux c'est pour le joueur : gagner beaucoup, puis piocher, puis rien, puis perdre.
  const score = (e: LifeGainEvent) => (e.result === "gain" ? -e.amount : e.result === "draw" ? -e.amount / 2 : e.result === "none" ? 0 : e.amount);
  return resolveReplacements<LifeGainEvent>({ result: "gain", amount }, effects, { score, chooser: { playerId, what: `Gain de PV de ${g.players[playerId]!.name}` } }).event;
}


export function opponentsOf(g: GameState, playerId: PlayerId): PlayerState[] {
  return g.turnOrder
    .map((id) => g.players[id]!)
    .filter((p) => !p.hasConceded && p.id !== playerId && !areTeammates(g, p.id, playerId));
}


/** Jetons prédéfinis (Treasure, Food, Clue, Blood, Vibranium, Gold, Powerstone, Map, Junk, Lander, Mutagen, Shard, Heartwood) créés sous le contrôle du joueur. */
/** Overlord of the Hauntwoods : un jeton de terrain incolore nommé, avec ces types de terrain de base (305.6 : leurs capacités de mana). */
export function createLandTokens(g: GameState, owner: PlayerState, name: string, subtypes: string[], n: number, tapped: boolean, texte = ""): void {
  n = tokenCount(g, owner.id, n);
  if (n <= 0) return;
  if (createReplacedTokens(g, owner, n, tapped, { creature: false, label: `${n > 1 ? `${n} jetons` : "un jeton"} de terrain ${name}` })) return;
  const id = `token:land:${name}${texte ? `:${texte}` : ""}`;
  g.cardData[id] ??= { id, oracleId: id, name, manaCost: "", manaValue: 0, typeLine: `Token Land${subtypes.length > 0 ? ` — ${subtypes.join(" ")}` : ""}`, oracleText: texte, colors: [], colorIdentity: [], keywords: [], commanderLegality: "legal", set: "tok", collectorNumber: "0" };
  for (let i = 0; i < n; i++) {
    const instance = newInstance(g, id, owner.id, "battlefield");
    instance.isToken = true;
    instance.tapped = tapped;
    owner.zones.battlefield.push(instance.instanceId);
    emitEnters(g, instance);
  }
  log(g, null, `${owner.name} crée ${n > 1 ? `${n} jetons` : "un jeton"} de terrain ${name}${tapped ? " engagé" : ""}.`);
}


export function createNamedTokens(g: GameState, owner: PlayerState, name: string, n: number, tapped: boolean, def?: { oracleText: string; snow?: boolean; legendary?: boolean; subtype?: string; color?: string }): void {
  n = tokenCount(g, owner.id, n, { artifact: !!def || name !== "Shard", name });
  if (n <= 0) return;
  if (createReplacedTokens(g, owner, n, tapped, { creature: false, artifact: !!def || name !== "Shard", label: `${n > 1 ? `${n} jetons` : "un jeton"} ${name}` })) return;
  spawnNamedTokens(g, owner, name, n, tapped, def);
}

/**
 * Incuber N (701.53a) : un jeton Incubateur (artefact avec N marqueurs +1/+1 et « {2}: Transform this artifact. »)
 * dont la face arrière est un artefact créature Phyrexian 0/0 (111.10, jeton double face).
 */
export function createIncubators(g: GameState, owner: PlayerState, counters: number): void {
  const n = tokenCount(g, owner.id, 1, { artifact: true, name: "Incubator" });
  if (n <= 0) return;
  if (createReplacedTokens(g, owner, n, false, { creature: false, artifact: true, label: `${n > 1 ? `${n} jetons` : "un jeton"} Incubateur` })) return;
  const id = "token:Incubator";
  const front = "{2}: Transform this artifact.";
  g.cardData[id] ??= {
    id,
    oracleId: id,
    name: "Incubator",
    manaCost: "",
    manaValue: 0,
    typeLine: "Token Artifact — Incubator",
    oracleText: front,
    colors: [],
    colorIdentity: [],
    keywords: [],
    commanderLegality: "legal",
    set: "tok",
    collectorNumber: "0",
    faces: [
      { name: "Incubator", manaCost: "", typeLine: "Token Artifact — Incubator", oracleText: front },
      { name: "Phyrexian", manaCost: "", typeLine: "Token Artifact Creature — Phyrexian", oracleText: "", power: "0", toughness: "0", colors: ["B"] },
    ],
  };
  for (let i = 0; i < n; i++) {
    const instance = newInstance(g, id, owner.id, "battlefield");
    instance.isToken = true;
    owner.zones.battlefield.push(instance.instanceId);
    if (counters > 0) marqueursArrivee(g, instance, "+1/+1", counters);
    emitEnters(g, instance);
  }
  log(g, null, `${owner.name} incube ${counters} : ${n > 1 ? `${n} jetons Incubateur` : "un jeton Incubateur"}.`);
}

/** Les données d'un jeton prédéfini (111.10), enregistrées une fois ; rend leur identifiant. */
export function donneesJetonNomme(g: GameState, name: string, def?: { oracleText: string; snow?: boolean; legendary?: boolean; subtype?: string; color?: string }): string {
  const id = `token:${name}`;
  g.cardData[id] ??= {
    id,
    oracleId: id,
    name,
    manaCost: "",
    manaValue: 0,
    typeLine: def ? `Token ${def.legendary ? "Legendary " : ""}${def.snow ? "Snow " : ""}Artifact${def.subtype ? ` — ${def.subtype}` : ""}` : `Token ${name === "Shard" ? "Enchantment" : "Artifact"}${NAMED_TOKEN_COLORS[name] ? "" : ` — ${name}`}`,
    oracleText: def?.oracleText ?? NAMED_TOKENS[name] ?? "",
    colors: def ? (def.color ? [def.color] : []) : [...(NAMED_TOKEN_COLORS[name] ?? [])],
    colorIdentity: [],
    keywords: [],
    commanderLegality: "legal",
    set: "tok",
    collectorNumber: "0",
  };
  return id;
}

/** Les jetons prédéfinis eux-mêmes, une fois leur nombre fixé (doublements et remplacements déjà appliqués). */
function spawnNamedTokens(g: GameState, owner: PlayerState, name: string, n: number, tapped: boolean, def?: { oracleText: string; snow?: boolean; legendary?: boolean; subtype?: string; color?: string }): void {
  const id = donneesJetonNomme(g, name, def);
  for (let i = 0; i < n; i++) {
    const instance = newInstance(g, id, owner.id, "battlefield");
    instance.isToken = true;
    instance.tapped = tapped;
    owner.zones.battlefield.push(instance.instanceId);
    emitEnters(g, instance);
  }
  log(g, null, `${owner.name} crée ${n > 1 ? `${n} jetons` : "un jeton"} ${name}.`);
}


/**
 * Worldwalker Helm, Stridehangar Automaton : les jetons ajoutés par « those tokens plus an additional … » (614.1a), créés avec ceux de l'effet
 * (même événement : ils ne sont pas doublés une seconde fois) ; un effet qui remplace les jetons (Divine Visitation, Jinnie Fay) s'y applique aussi.
 */
export function createExtraTokens(g: GameState, owner: PlayerState, extras: { token: string; named?: boolean; n: number }[]): void {
  for (const x of extras) {
    if (x.n <= 0) continue;
    const spec = x.named ? undefined : parseToken(x.token);
    if (!x.named && !spec) continue;
    const label = `${x.n > 1 ? `${x.n} jetons` : "un jeton"} ${x.named ? x.token : spec!.subtypes.join(" ")}`;
    if (createReplacedTokens(g, owner, x.n, false, { creature: !x.named && !spec!.notCreature, artifact: x.named ? x.token !== "Shard" : !!spec!.artifact, ...(spec ? { sousTypes: sousTypesDuJeton(g, spec) } : {}), label })) continue;
    if (x.named) {
      spawnNamedTokens(g, owner, x.token, x.n, false);
      continue;
    }
    const data = registerTokenData(g, spec!);
    for (let i = 0; i < x.n; i++) {
      const instance = newInstance(g, data.id, owner.id, "battlefield");
      instance.isToken = true;
      instance.summoningSick = true;
      owner.zones.battlefield.push(instance.instanceId);
      emitEnters(g, instance);
    }
    log(g, null, `${owner.name} crée ${label} ${data.power}/${data.toughness} en plus.`);
  }
}


/** Les jetons Rôle (111.10j-r) : Aura enchantement incolore « Enchant creature ». */
const ROLE_TEXTS: Record<string, string> = {
  Cursed: "Enchant creature\nEnchanted creature has base power and toughness 1/1.",
  Monster: "Enchant creature\nEnchanted creature gets +1/+1 and has trample.",
  Royal: "Enchant creature\nEnchanted creature gets +1/+1 and has ward {1}.",
  Sorcerer: 'Enchant creature\nEnchanted creature gets +1/+1 and has "Whenever this creature attacks, scry 1."',
  Virtuous: "Enchant creature\nEnchanted creature gets +1/+1 for each enchantment you control.",
  Wicked: "Enchant creature\nEnchanted creature gets +1/+1.\nWhen this Aura is put into a graveyard from the battlefield, each opponent loses 1 life.",
  "Young Hero": 'Enchant creature\nEnchanted creature has "Whenever this creature attacks, if its toughness is 3 or less, put a +1/+1 counter on it."',
};


/** Crée un jeton Rôle sous le contrôle du joueur, attaché à `host` (les doublements de jetons s'appliquent). */
export function createRoleTokens(g: GameState, owner: PlayerState, role: string, host: CardInstance, custom?: { colors: string[]; text: string }): void {
  const n = tokenCount(g, owner.id, 1);
  if (n <= 0) return;
  // Jinnie Fay : les jetons qui remplacent le Rôle ne sont pas des Auras, ils ne s'attachent à rien.
  if (createReplacedTokens(g, owner, n, false, { creature: false, label: custom ? `un jeton Aura ${role}` : `un jeton Rôle ${role}`, valuable: true })) return;
  // The Rani : un jeton Aura nommé (« Mark of the Rani »), avec ses couleurs et son texte, qui n'est pas un Rôle.
  const id = custom ? `token:${role}` : `token:${role} Role`;
  g.cardData[id] ??= {
    id,
    oracleId: id,
    name: role,
    manaCost: "",
    manaValue: 0,
    typeLine: custom ? "Token Enchantment — Aura" : "Token Enchantment — Aura Role",
    oracleText: custom ? custom.text : (ROLE_TEXTS[role] ?? ""),
    colors: custom ? custom.colors : [],
    colorIdentity: [],
    keywords: [],
    commanderLegality: "legal",
    set: "tok",
    collectorNumber: "0",
  };
  for (let i = 0; i < n; i++) {
    const instance = newInstance(g, id, owner.id, "battlefield");
    instance.isToken = true;
    instance.attachedTo = host.instanceId;
    owner.zones.battlefield.push(instance.instanceId);
    emitAttache(g, instance);
    emitEnters(g, instance);
  }
  log(g, null, `${owner.name} crée ${n > 1 ? `${n} jetons` : "un jeton"} ${custom ? `Aura ${role}` : `Rôle ${role}`}, attaché à ${cardName(g, host)}.`);
}


/** Les familles d'effets, essayées dans l'ordre ; chacune ignore les effets qui ne sont pas les siens. */
export const EFFECT_FAMILIES: ((c: EffectContext, effect: Effect) => boolean)[] = [applyBlocsImperatifsEffect, applyBlocsImperatifsSuiteEffect, applyBlocsImperatifsFinEffect, applyLancementEffect, applyEphemeresEffect, applySortsSuiteEffect, applyArriveeEffect, applyEffetsIsoles, applyPreconsBibliotheque, applyPreconsLot2, applyPreconsLot3, applyPreconsLot4, applyPreconsLot5a, applyPreconsLot5b, applyPreconsLot5c, applyPreconsLot5d, applyPreconsLot5e, applyPreconsLot5f, applyManquantesS1, applyManquantesS2, applyManquantesO2, applyManquantesO1, applyEquipementEffect, applyCiblesFacultativesEffect, applyNomsEffect, applyDesEtPiecesEffect, applyChapitresEffect, applyTypesCreatureEffect, applyDevientCopieEffect, applyRetraitMarqueursEffect, applyEnPlusEffect, applySuitesDObjetEffect, applyVotesDesSallesEffect, applyChoixTableEffect, applyDessusEffect, applyFouilleEffect, applyRetraitEffect, applyBibliothequeEffect, applyLancerJouerEffect, applyCopiesEffect, applyJetonsCopiesEffect, applyJetonsMarqueursEffect, applyManaEffect, applyBlessuresVieEffect, applyModificationsEffect, applyTourCombatEffect, applyRemplacementsEffect, applyPeutPayerEffect, applyDefausseEffect, applyEntretienEffect, applyCouleursEffect, applyAttaqueEffect, applyActiveesEffect, applyActiveesSuiteEffect, applyMortsEffect, applyRaresEffect, applyBlessuresDeCombatEffect, applyDeCetteFaconEffect];


/** Undead Alchemist (614.1a) : le joueur meule `n` cartes à la place des blessures (701.17a), au moment de l'événement remplacé. */
damageHooks.mill = (g, playerId, n, note) => {
  const p = g.players[playerId];
  if (!p || p.hasConceded) return;
  const ids: string[] = [];
  n = nombreMeule(g, playerId, n);
  for (let k = 0; k < n && p.zones.library.length > 0; k++) {
    const id = p.zones.library[0]!;
    millTop(g, p);
    ids.push(id);
  }
  log(g, null, `${p.name} meule ${plural(ids.length, "carte")} (${note}).`);
  emitMilled(g, p.id, ids);
};


/** Archon of Coronation : « damage doesn't cause you to lose life » (éventuellement tant que ce joueur est le monarque). */
function damageCausesNoLifeLoss(g: GameState, playerId: PlayerId): boolean {
  return g.players[playerId]!.zones.battlefield.some((id) => staticsOf(g, g.cards[id]!).some((st) => st.kind === "damageNoLifeLoss" && (!st.monarch || g.monarch === playerId)));
}


/** Les blessures infligées à cette créature ce tour, combat ou non, même effacées par une régénération ou mises en marqueurs -1/-1 (120.6). */
export function noterBlessuresRecues(g: GameState, card: CardInstance, source: PlayerId, amount: number, objet?: CardInstance): void {
  const recues = card.blessuresRecues?.turn === g.turn.number ? card.blessuresRecues.par : {};
  card.blessuresRecues = { turn: g.turn.number, par: { ...recues, [source]: (recues[source] ?? 0) + amount } };
  // Shelob : la source telle qu'elle était en infligeant ces blessures (ou en quittant le champ de bataille, 608.2h).
  const types = objet && (objet.zone === "battlefield" ? currentTypeLine(g, objet) : (objet.lastKnown?.typeLine ?? currentTypeLine(g, objet)));
  if (types && !card.sourcesDeBlessures?.some((b) => b.par === source && b.types === types)) card.sourcesDeBlessures = [...(card.sourcesDeBlessures ?? []), { par: source, types }];
}


/** Le total de ces blessures ; partie, sa dernière information connue (608.2h). */
export function blessuresDuTour(g: GameState, card: CardInstance): number {
  const par = card.zone === "battlefield" ? (card.blessuresRecues?.turn === g.turn.number ? card.blessuresRecues.par : {}) : (card.lastKnown?.blessuresRecues ?? {});
  return Object.values(par).reduce((a, b) => a + b, 0);
}

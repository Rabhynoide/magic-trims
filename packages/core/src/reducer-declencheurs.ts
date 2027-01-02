import { parleDuJoueurDeLaCible } from "./joueur-evenement.js";
import { ecrireLeDonneur } from "./donneur.js";
import { lotsDAssaut } from "./evenement-assaut.js";
import { poserHote } from "./hote-evenement.js";
import { colorsOf } from "./combat.js";
import { V } from "./reducer-variables.js";
import { editCardOf } from "./etat-copie.js";
import { isActivePlayer } from "./modes.js";
import { copiable } from "./reducer-marqueurs.js";
import { matchesPermanent } from "./effects.js";
import { cleDuLot, montantDe, noterCartesVues, objetDuLot, referentsEvenement, repetitions } from "./triggers-evenements.js";
import { lastKnownMatches } from "./trigger-pieces.js";
import { declencheursEmpeches } from "./declencheurs-empeches.js";
import { siTient, statsConnues } from "./triggers-si.js";
import { joinModes, texteDeHantise } from "./text.js";
import { symbolesDuCout } from "./triggers-lancer.js";
import { abilitiesOf, triggerConditionHolds, ifStateHolds, conditionMatches, repeatedTeamStep, parsePermanentAbilities, type TriggeredAbility, type TriggerEvent } from "./triggers.js";
import { hasSuspend, isSuspended, morphInfo, kickConditionHolds, manaSpentHolds, manaSpentCondHolds, lostPrintedAbilities, isCommandObject } from "./statics.js";
import { INITIATIVE_TEXT, dungeonRooms, roomTriggerText } from "./dungeons.js";
import { withLayerScope, characteristics, layeredAbilityLines, textBoxOf } from "./layers.js";
import { type CardInstance, type CardInstanceId, type GameState, type PlayerId, type Zone } from "./types.js";
import { CIPHER_TEXT, DISGUISE_WARD, GRANTED_KEY, MADNESS_CAST, MAX_TRIGGERS_PER_ACTION, MIRACLE_CAST, SUSPEND_CAST, SUSPEND_TICK, TRIGGER_KEY, damageBatchKey, extraTriggers, emit, newInstance, priorityUnits, triggerIdentity } from "./reducer-instances.js";
import { RADIATION_TEXT, SPEED_TEXT, designationCard, log } from "./reducer-divers.js";
import { opponentsOf } from "./reducer-degats.js";
import { enResolution } from "./reducer-effets.js";
import { declarationAttendue } from "./declaration.js";
import { modalAtStack, tirerLeMode } from "./reducer-sorts.js";
import { abilityEffects, assignAbilityTargets, legalModes, assezDeModes, targetName } from "./reducer-cibles.js";

/**
 * La source d'une capacité retardée (603.7) : l'objet lui-même, ou, s'il a cessé d'exister (copie de sort, jeton : 707.10a, 111.7),
 * un objet de remplacement fait de ce qu'il était ; il n'est dans aucune zone ni dans `g.cards` (rien ne le ressuscite).
 */
function delayedSource(g: GameState, d: NonNullable<GameState["delayedTriggers"]>[number]): CardInstance | undefined {
  const live = g.cards[d.sourceId];
  if (live || !d.lostSource) return live;
  const l = d.lostSource;
  return { instanceId: d.sourceId, cardId: l.cardId, faceIndex: l.faceIndex, ownerId: l.ownerId, controllerId: l.controllerId, isToken: l.isToken, zone: "stack", tapped: false, faceDown: false, counters: {}, isCommander: false } as CardInstance;
}


/** Une capacité qui s'est déclenchée et n'est pas encore sur la pile (603.2, 603.3). */
export interface DeclencheurEnAttente {
  source: Pick<CardInstance, "instanceId">;
  /** Résolution interrompue : `moves` de la source quand la capacité s'est déclenchée (608.2h), si elle était sur le champ de bataille. */
  sourceMoves?: number;
  /** De même pour l'objet de l'événement : `moves`, force et endurance au déclenchement. */
  objet?: { id: CardInstanceId; moves: number; stats?: { power: number; toughness: number } };
  dataId: string;
  faceIndex: number;
  index: number;
  controllerId: PlayerId;
  event: TriggerEvent;
  trigger: TriggeredAbility;
  grantedText?: string;
  batch?: CardInstanceId[];
  /** Blessures de combat regroupées pour tous les joueurs (Hordewing Skaab) : les joueurs blessés. */
  players?: PlayerId[];
  /** Capacité retardée (603.7) : la carte dont elle parle. */
  delayedCardId?: CardInstanceId;
  /** Épique : le sort à copier (`sortParti` de la capacité). */
  sortCopie?: CardInstance;
  /** « that player » d'une capacité retardée (Arcane Denial). */
  delayedPlayerId?: PlayerId;
  delayedZone?: Zone;
  /** Quantité additionnée d'un lot (`cleDuLot`). */
  montant?: number;
  /** Marqueurs de plusieurs sortes mis en même temps (« one or more counters ») : le nombre de chacune. */
  sortes?: Record<string, number>;
  /** Blessures simultanées regroupées (603.2c) : la clé du regroupement. */
  damageKey?: string;
}

/** L'événement parmi ceux qu'une même résolution produit l'un après l'autre (`V.lot`). */
const lotDe = (e: TriggerEvent): number => ("lot" in e && e.lot) || 0;

export function flushTriggers(g: GameState): boolean {
  const events = g.events ?? [];
  V.lot = 0;
  delete g.events;
  if (events.length === 0 && !g.declencheursEnAttente) return false;
  noterCartesVues(g, events);
  const pending: DeclencheurEnAttente[] = [];
  const permanents = g.turnOrder
    .flatMap((id) => [
      ...g.players[id]!.zones.battlefield,
      ...g.players[id]!.zones.command.filter((c) => isCommandObject(g.cardData[g.cards[c]!.cardId]?.typeLine)),
      ...g.players[id]!.zones.exile.filter((c) => g.cards[c]!.voyage !== undefined),
    ])
    .map((id) => g.cards[id]!)
    .filter((c) => !c.faceDown);
  // Repérer les capacités déclenchées ne modifie pas la partie (sauf l'usage « once each turn », hors des couches) : une seule évaluation des couches par permanent.
  withLayerScope(g, () => {
    type Source = { card: CardInstance; dataId: string; faceIndex: number; granted?: string[]; spell?: boolean; graveyard?: boolean; suspendOnly?: boolean; lostControl?: boolean; sacrificedSelf?: boolean; soiSeul?: boolean; commandement?: boolean };
    // Les capacités d'une source : les mêmes pour tous les événements du lot, puisque rien ne change pendant le relevé.
    const capacitesDe = ({ card, dataId, faceIndex, granted, suspendOnly }: Source) => {
      // Un permanent qui a perdu ses capacités (Darksteel Mutation) n'a plus ses capacités déclenchées imprimées.
      const own = (suspendOnly || lostPrintedAbilities(g, card) || textBoxOf(g, card) ? [] : abilitiesOf(g.cardData[dataId], faceIndex).triggers).map((trigger, index) => ({ trigger, index, grantedText: undefined as string | undefined }));
      const sourceName = g.cardData[dataId]?.faces?.[faceIndex]?.name ?? g.cardData[dataId]?.name ?? "?";
      const given = (granted ?? []).flatMap((text, i) => {
        // Zhulodok : « Cascade, cascade » donné au sort : une capacité déclenchée par mot-clé.
        return parsePermanentAbilities(text, sourceName).triggers.map((trigger, j) => ({ trigger, index: GRANTED_KEY + i + j * 100, grantedText: text }));
      });
      return [...own, ...given];
    };
    // Relevées une fois pour tout le lot : des centaines d'attaquants blessent en même temps, chacun avec ses événements (#848).
    const sourcesPermanents: Source[] = permanents.map((c) => {
      const lines = layeredAbilityLines(characteristics(g, c));
      return { card: c, dataId: c.cardId, faceIndex: c.faceIndex, ...(lines.length > 0 ? { granted: lines } : {}) };
    });
    const capacitesPermanents = new Map(sourcesPermanents.map((s) => [s, capacitesDe(s)]));
    for (const event of events) {
      const sources: Source[] = [...sourcesPermanents];
      // « Quand ~ meurt » : la carte regarde en arrière, depuis le cimetière (ou disparue si c'est un jeton).
      if (event.type === "dies" || event.type === "leaves") {
        const dead = g.cards[event.cardId] ?? ({ instanceId: event.cardId, controllerId: event.controllerId } as CardInstance);
        sources.push({
          card: { ...dead, controllerId: event.controllerId },
          dataId: event.dataId,
          faceIndex: event.faceIndex,
          ...(event.granted ? { granted: event.granted } : {}),
        });
        // 603.10a : les capacités de départ regardent en arrière ; un permanent parti en même temps que celui-ci
        // voit aussi ce départ (Sally Sparrow détruite avec les autres créatures : « one or more other creatures … leave »).
        for (const other of events) {
          if (other.type !== "leaves" || other.cardId === event.cardId || sources.some((s) => s.card.instanceId === other.cardId)) continue;
          // 603.10a : seulement les départs simultanés (même effet, même passage d'actions d'état), pas ceux d'étapes successives d'une résolution.
          if (event.type === "leaves" && other.batch !== event.batch) continue;
          const gone = g.cards[other.cardId] ?? ({ instanceId: other.cardId, controllerId: other.controllerId } as CardInstance);
          if (gone.zone === "battlefield") continue;
          sources.push({ card: { ...gone, controllerId: other.controllerId }, dataId: other.dataId, faceIndex: other.faceIndex, ...(other.granted ? { granted: other.granted } : {}) });
        }
      }
      // Blessures simultanées (603.2) : la capacité se déclenche quand l'événement a lieu, même si le permanent meurt ensuite de ces blessures
      // (Mourning Thrull bloqué par plus gros, Wall of Essence) : la source (ou le permanent blessé) parti regarde en arrière.
      if ((event.type === "damageDealt" || event.type === "damaged") && event.was && g.cards[event.cardId]?.zone !== "battlefield") {
        const gone = g.cards[event.cardId] ?? ({ instanceId: event.cardId } as CardInstance);
        const controllerId = event.type === "damaged" ? event.was.controllerId : event.controllerId;
        sources.push({ card: { ...gone, zone: "battlefield", controllerId }, dataId: event.was.dataId, faceIndex: event.was.faceIndex });
      }
      // « When ~ phases out » : la capacité regarde en arrière (603.10a), le permanent n'est déjà plus en phase.
      if (event.type === "phasedOut") {
        const parti = g.cards[event.cardId];
        if (parti?.zone === "phasedOut" && !parti.faceDown) sources.push({ card: { ...parti, zone: "battlefield" }, dataId: parti.cardId, faceIndex: parti.faceIndex, soiSeul: true });
      }
      // Armadillo Cloak : l'Aura mise au cimetière avec la créature regarde aussi en arrière.
      if (event.type === "damageDealt") {
        for (const a of event.attachments ?? []) {
          if (g.cards[a.cardId]?.zone === "battlefield") continue;
          const gone = g.cards[a.cardId] ?? ({ instanceId: a.cardId } as CardInstance);
          sources.push({ card: { ...gone, zone: "battlefield", controllerId: a.controllerId }, dataId: a.dataId, faceIndex: a.faceIndex });
        }
      }
      // Déguisement (702.168a) : la créature face cachée a la garde {2} (sa seule capacité).
      for (const id of g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield)) {
        const hidden = g.cards[id]!;
        if (hidden.faceDown && (hidden.manifested === "cloak" || morphInfo(g.cardData[hidden.cardId], hidden.faceIndex)?.disguise)) sources.push({ card: hidden, dataId: hidden.cardId, faceIndex: hidden.faceIndex, granted: [DISGUISE_WARD], suspendOnly: true });
      }
      // « When you lose control of ~ » (Khârn) : la capacité regarde en arrière, contrôlée par le joueur qui a perdu le contrôle.
      if (event.type === "controlChanged" && event.previousControllerId) {
        const moved = g.cards[event.cardId];
        if (moved?.zone === "battlefield" && !moved.faceDown) sources.push({ card: { ...moved, controllerId: event.previousControllerId }, dataId: moved.cardId, faceIndex: moved.faceIndex, lostControl: true });
      }
      // Grafted Exoskeleton : l'Équipement qui a quitté le champ de bataille regarde en arrière (603.10a).
      if (event.type === "unattached" && g.cards[event.cardId]?.zone !== "battlefield") {
        const gone = g.cards[event.cardId] ?? ({ instanceId: event.cardId, controllerId: event.controllerId } as CardInstance);
        sources.push({ card: { ...gone, controllerId: event.controllerId }, dataId: event.dataId, faceIndex: event.faceIndex });
      }
      // Ordeal of Nylea : « When you sacrifice this Aura » : la source sacrifiée regarde en arrière (603.10a).
      if (event.type === "sacrificed" && g.cards[event.cardId]?.zone !== "battlefield") {
        const gone = g.cards[event.cardId] ?? ({ instanceId: event.cardId } as CardInstance);
        sources.push({ card: { ...gone, zone: "battlefield", controllerId: event.controllerId }, dataId: event.dataId, faceIndex: event.faceIndex, sacrificedSelf: true });
      }
      // Metrognome, Titanbones : « When you discard this card » ; Aloe Alchemist : « When this card becomes plotted » : la carte elle-même, où qu'elle soit.
      if ((event.type === "discarded" || (event.type === "action" && event.action === "complote")) && event.cardId) {
        const soi = g.cards[event.cardId];
        if (soi && soi.zone !== "battlefield") sources.push({ card: { ...soi, controllerId: soi.ownerId }, dataId: soi.cardId, faceIndex: soi.faceIndex, soiSeul: true });
      }
      // Recyclage : la carte recyclée regarde en arrière depuis le cimetière (« When you cycle this card »).
      if (event.type === "cycled") {
        const cycled = g.cards[event.cardId];
        if (cycled) sources.push({ card: cycled, dataId: cycled.cardId, faceIndex: cycled.faceIndex });
      }
      // Suspension (702.62a) : les cartes suspendues ont deux capacités déclenchées, qui fonctionnent depuis l'exil.
      if (event.type === "step" && event.step === "upkeep") {
        for (const id of g.turnOrder.flatMap((pid) => g.players[pid]!.zones.exile)) {
          const sus = g.cards[id]!;
          if (isSuspended(g, sus)) sources.push({ card: sus, dataId: sus.cardId, faceIndex: 0, granted: [SUSPEND_TICK], suspendOnly: true });
          // Capacités imprimées qui ne fonctionnent que suspendue (Curse of the Cabal).
          if (isSuspended(g, sus)) sources.push({ card: sus, dataId: sus.cardId, faceIndex: 0 });
        }
      }
      // Dinosaurs on a Spaceship : « Whenever a time counter is removed from this card while it's exiled » (capacité qui fonctionne en exil).
      if (event.type === "countersRemoved" && event.zone === "exile") {
        const ex = g.cards[event.cardId];
        if (ex?.zone === "exile") sources.push({ card: ex, dataId: ex.cardId, faceIndex: ex.faceIndex });
      }
      // Chandra, Fire Artisan à qui on retire toute sa loyauté : la capacité s'est déclenchée avant qu'elle parte (603.2, 704.5i).
      if (event.type === "countersRemoved" && event.zone === "battlefield") {
        const parti = g.cards[event.cardId];
        if (parti && parti.zone !== "battlefield" && parti.lastKnown) sources.push({ card: { ...parti, zone: "battlefield", controllerId: parti.lastKnown.controllerId }, dataId: parti.cardId, faceIndex: parti.faceIndex });
      }
      if (event.type === "lastTimeCounter") {
        const sus = g.cards[event.cardId];
        if (sus?.zone === "exile" && hasSuspend(g, sus)) sources.push({ card: sus, dataId: sus.cardId, faceIndex: 0, granted: [SUSPEND_CAST], suspendOnly: true });
      }
      // Salle de donjon (309.4c) : sa capacité se déclenche quand le marqueur y entre.
      if (event.type === "roomEntered") {
        const dungeon = g.cards[event.cardId];
        const owner = g.players[event.playerId];
        const room = owner?.dungeon ? dungeonRooms(owner.dungeon.name).find((r) => r.name === event.room) : undefined;
        if (dungeon && room) sources.push({ card: dungeon, dataId: dungeon.cardId, faceIndex: 0, granted: [roomTriggerText(room)], suspendOnly: true });
      }
      // Initiative (725.2) : « Whenever you take the initiative and at the beginning of your upkeep, venture into Undercity. »
      const initiative = g.initiativeCardId ? g.cards[g.initiativeCardId] : undefined;
      if (initiative && g.initiative && (event.type === "tookInitiative" || (event.type === "step" && event.step === "upkeep" && event.playerId === g.initiative && isActivePlayer(g, g.initiative)))) {
        sources.push({ card: initiative, dataId: initiative.cardId, faceIndex: 0, granted: [event.type === "tookInitiative" ? "Whenever you take the initiative, venture into Undercity." : INITIATIVE_TEXT], suspendOnly: true });
      }
      if (event.type === "initiativeHit" && initiative && g.initiative === event.holderId) {
        sources.push({ card: initiative, dataId: initiative.cardId, faceIndex: 0, granted: ["Whenever one or more creatures a player controls deal combat damage to you, that player takes the initiative."], suspendOnly: true });
      }
      // Radiation : « At the beginning of your precombat main phase, … » : désignation par joueur ayant des marqueurs rad.
      if (event.type === "step" && event.step === "main1" && (g.players[event.playerId]?.counters.rad ?? 0) > 0) {
        const rad = designationCard(g, "radiation", event.playerId);
        sources.push({ card: rad, dataId: rad.cardId, faceIndex: 0, granted: [RADIATION_TEXT], suspendOnly: true });
      }
      if (event.type === "speedTrigger") {
        const sp = designationCard(g, "speed", event.playerId);
        sources.push({ card: sp, dataId: sp.cardId, faceIndex: 0, granted: [SPEED_TEXT], suspendOnly: true });
      }
      if (event.type === "miracleRevealed") {
        const mir = g.cards[event.cardId];
        if (mir?.zone === "hand") sources.push({ card: mir, dataId: mir.cardId, faceIndex: mir.faceIndex, granted: [MIRACLE_CAST], suspendOnly: true });
      }
      if (event.type === "madnessExiled") {
        const mad = g.cards[event.cardId];
        if (mad?.zone === "exile") sources.push({ card: mad, dataId: mad.cardId, faceIndex: mad.faceIndex, granted: [MADNESS_CAST], suspendOnly: true });
      }
      // Deathmist Raptor : une capacité qui fonctionne depuis le cimetière (113.6).
      for (const id of g.turnOrder.flatMap((pid) => g.players[pid]!.zones.graveyard)) {
        const gy = g.cards[id]!;
        const text = g.cardData[gy.cardId]?.oracleText ?? "";
        // Ugin's Binding, Kozilek's Return : « you may exile this card from your graveyard. If you do, … ».
        if (/from your graveyard to (?:the battlefield|your hand)|\bexile (?:this card|~) from your graveyard|if this card is in your graveyard|is in your graveyard or on the battlefield|^recover\b/im.test(text)) sources.push({ card: gy, dataId: gy.cardId, faceIndex: 0, graveyard: true });
      }
      // Éminence (113.6b) : une capacité qui dit « if ~ is in the command zone » se déclenche aussi depuis cette zone.
      for (const id of g.turnOrder.flatMap((pid) => g.players[pid]!.zones.command)) {
        const chef = g.cards[id]!;
        if (!/\bis in the command zone\b/i.test(g.cardData[chef.cardId]?.oracleText ?? "")) continue;
        sources.push({ card: { ...chef, controllerId: chef.ownerId }, dataId: chef.cardId, faceIndex: chef.faceIndex, commandement: true });
      }
      // Worldspine Wurm : « When ~ is put into a graveyard from anywhere » : la carte elle-même, depuis le cimetière.
      if (event.type === "toGraveyard") {
        const gy = g.cards[event.cardId];
        if (gy?.zone === "graveyard" && !sources.some((s) => s.card.instanceId === gy.instanceId && s.graveyard)) sources.push({ card: gy, dataId: gy.cardId, faceIndex: 0, graveyard: true });
      }
      if (event.type === "sortResolu") {
        const sort = g.cards[event.cardId];
        if (sort?.zone === "graveyard") sources.push({ card: sort, dataId: sort.cardId, faceIndex: sort.faceIndex, graveyard: true });
      }
      // Hantise (702.55c) : les capacités qui parlent de la créature hantée se déclenchent depuis l'exil.
      if (event.type === "dies") {
        const morte = g.cards[event.cardId];
        for (const h of Object.values(g.cards)) {
          if (h.zone !== "exile" || h.hante?.id !== event.cardId || (morte?.lastKnown && morte.lastKnown.moves !== h.hante.moves)) continue;
          const texte = joinModes(g.cardData[h.cardId]?.oracleText ?? "").split("\n").map(texteDeHantise).find((t) => t !== null);
          if (texte) sources.push({ card: h, dataId: h.cardId, faceIndex: h.faceIndex, granted: [texte], suspendOnly: true });
        }
      }
      // Chiffrement (702.99) : la créature sur laquelle une carte est chiffrée a la capacité déclenchée « Whenever this creature deals combat damage to a player, … ».
      if (event.type === "combatDamage") {
        const enc = g.cards[event.cardId];
        if (enc?.zone === "battlefield" && Object.values(g.cards).some((c) => c.zone === "exile" && c.encodedOn === enc.instanceId)) {
          sources.push({ card: enc, dataId: enc.cardId, faceIndex: enc.faceIndex, granted: [CIPHER_TEXT], suspendOnly: true });
        }
      }
      // « When you cast this spell » : le sort lui-même, sur la pile.
      if (event.type === "cast") {
        const spell = g.cards[event.cardId];
        if (spell?.zone === "stack" && !spell.faceDown) sources.push({ card: spell, dataId: spell.cardId, faceIndex: spell.faceIndex, spell: true, ...(spell.spellGrants ? { granted: spell.spellGrants } : {}) });
      }
      // Les auras attachées au permanent parti regardent en arrière aussi (Kaya's Ghostform).
      if (event.type === "leaves") {
        for (const a of event.auras ?? []) {
          if (sources.some((s) => s.card.instanceId === a.cardId)) continue;
          const aura = g.cards[a.cardId] ?? ({ instanceId: a.cardId } as CardInstance);
          sources.push({ card: { ...aura, controllerId: a.controllerId }, dataId: a.dataId, faceIndex: a.faceIndex });
        }
      }
      for (const s of sources) {
        const capacites = capacitesPermanents.get(s) ?? capacitesDe(s);
        if (capacites.length === 0) continue;
        const { card, dataId, faceIndex, spell, graveyard, suspendOnly, lostControl, sacrificedSelf, soiSeul, commandement } = s;
        capacites.forEach(({ trigger, index, grantedText }) => {
          if (spell && !(trigger.condition.on === "cast" && trigger.condition.self)) return;
          if (trigger.condition.on !== "controlePris" && !!lostControl !== (trigger.condition.on === "lostControl")) return;
          if (soiSeul && !(trigger.condition.on === "evenement" && (trigger.condition.quoi.ev === "phase" || ("soi" in trigger.condition.quoi && trigger.condition.quoi.soi)))) return;
          if (sacrificedSelf && !(trigger.condition.on === "sacrificed" && trigger.condition.self)) return;
          // Une capacité « depuis le cimetière » ne fonctionne que de là, et celles du cimetière n'ont pas d'autre source.
          if (commandement && !trigger.si?.some((x) => x.de === "zone")) return;
          if (graveyard ? !trigger.fromGraveyard : !!trigger.fromGraveyard && !trigger.alsoOnBattlefield && card.zone !== "graveyard") return;
          // Boneyard Scourge : la carte qui vient de mourir n'avait pas encore sa capacité de cimetière quand elle a quitté le champ de bataille (603.10a).
          if (trigger.fromGraveyard && card.zone === "graveyard" && (event.type === "dies" || event.type === "leaves") && event.cardId === card.instanceId) return;
          if (!conditionMatches(g, trigger.condition, event, card) || repeatedTeamStep(g, trigger, event)) return;
          if (declencheursEmpeches(g, card, event, events)) return;
          if (trigger.ifUntapped && card.tapped) return;
          if (trigger.ifTapped && !card.tapped) return;
          if (trigger.onlyIf && !triggerConditionHolds(g, trigger.onlyIf, card.controllerId, "cardId" in event ? event.cardId : event.type === "unblocked" ? event.cardIds[0] : undefined, "playerId" in event ? event.playerId : undefined)) return;
          // 603.4 / 603.10a : une source partie avec l'événement est lue telle qu'elle était sur le champ de bataille.
          const lookback = card.zone !== "battlefield" && (event.type === "dies" || event.type === "leaves" || event.type === "unattached") && card.lastKnown && (card.moves ?? 0) === card.lastKnown.moves + 1 ? card.lastKnown : undefined;
          if (trigger.ifState && !ifStateHolds(g, trigger.ifState, card.controllerId, card.instanceId, "cardId" in event ? event.cardId : undefined, lookback)) return;
          // Breena : une capacité par joueur attaqué, sa condition est vérifiée pour chacun d'eux (voir « assaut » plus bas).
          const parLot = trigger.condition.on === "evenement" && trigger.condition.quoi.ev === "assaut";
          if (trigger.si && !parLot && !siTient(g, trigger.si, { sourceId: card.instanceId, controllerId: card.controllerId, event, ...("cardId" in event ? { eventCardId: event.cardId } : event.type === "unblocked" ? { eventCardId: event.cardIds[0] } : {}), ...("playerId" in event ? { eventPlayerId: event.playerId } : event.type === "tapped" ? { eventPlayerId: event.controllerId } : {}), ...(lookback ? { lastKnown: lookback } : {}) })) return;
          if (trigger.variante && pending.some((p) => p.source.instanceId === card.instanceId && p.event === event && p.trigger !== trigger && p.trigger.variante && p.trigger.text === trigger.text)) return;
          // Résurrection, persistance : marqueurs de la créature au moment où elle est morte (603.10a).
          if (trigger.ifHadCounters && ((event.type !== "dies" && event.type !== "leaves") || !Object.values(event.counters ?? {}).some((n) => n > 0))) return;
          if (trigger.ifWasAttached && (event.type !== "dies" || !(event.attachedIds ?? []).some((id) => /\b(?:Aura|Equipment)\b/.test(g.cardData[g.cards[id]?.cardId ?? ""]?.typeLine ?? "")))) return;
          if (trigger.ifHadCounterKind && ((event.type !== "dies" && event.type !== "leaves") || !((event.counters ?? {})[trigger.ifHadCounterKind]! > 0))) return;
          if (trigger.ifPowerChanged) {
            const base = event.type === "dies" ? Number((g.cardData[event.dataId]?.faces?.[event.faceIndex] ?? g.cardData[event.dataId])?.power) : NaN;
            if (event.type !== "dies" || !event.stats || Number.isNaN(base) || event.stats.power === base) return;
          }
          if (trigger.ifDiedNotSubtype && (event.type !== "dies" || (event.subtypes ?? []).includes(trigger.ifDiedNotSubtype))) return;
          if (trigger.ifNoCounters && (event.type !== "dies" || (event.counters?.[trigger.ifNoCounters] ?? 0) > 0)) return;
          if (trigger.ifControls && g.players[card.controllerId]!.zones.battlefield.filter((id) => !(trigger.ifControls!.another && id === card.instanceId) && matchesPermanent(g, g.cards[id]!, trigger.ifControls!.filter, card.controllerId)).length < trigger.ifControls.atLeast) return;
          if (!kickConditionHolds(g.cards[card.instanceId], trigger)) return;
          if (trigger.ifExtra && !g.cards[card.instanceId]?.extraPaid) return;
          if (trigger.ifCastAlt && g.cards[card.instanceId]?.castAlt !== trigger.ifCastAlt) return;
          if (trigger.ifCastFromGraveyard && !g.cards[card.instanceId]?.castFromGraveyard) return;
          if (trigger.ifManaSpent && !manaSpentHolds(g.cards[card.instanceId]?.manaSpentCast, trigger.ifManaSpent)) return;
          if (trigger.ifManaSpentCond) {
            // Un déclencheur « quand vous lancez » regarde le sort de l'événement ; « quand ~ arrive », la source.
            const spell = event.type === "cast" ? g.cards[event.cardId] : g.cards[card.instanceId];
            if (!manaSpentCondHolds(spell?.manaSpentCast, spell?.snowSpentCast, trigger.ifManaSpentCond, spell?.originSpentCast)) return;
          }
          if (trigger.ifManaNotSpent && manaSpentHolds(g.cards[card.instanceId]?.manaSpentCast, trigger.ifManaNotSpent)) return;
          if (trigger.ifEventNoMana && (event.type !== "cast" || (g.cards[event.cardId]?.manaSpentCast ?? "") !== "")) return;
          if (trigger.ifEventSnowColor) {
            const spell = event.type === "cast" ? g.cards[event.cardId] : undefined;
            const cols = spell ? colorsOf(g, spell) : [];
            if (!spell || ![...(spell.snowSpentCast ?? "")].some((m) => cols.includes(m))) return;
          }
          if (trigger.onlyChosen && card.chosenType !== trigger.onlyChosen) return;
          // Cosima exilée en voyage : seule sa capacité « exiledOnly » compte ; sur le champ de bataille, elle ne compte pas.
          // 603.10a : le permanent exilé en quittant le champ de bataille regarde en arrière (« When ~ leaves the battlefield », « is put into exile from the battlefield »).
          const leftToExile = card.zone === "exile" && event.type === "leaves" && event.cardId === card.instanceId && event.to === "exile";
          if (!suspendOnly && !soiSeul && !leftToExile && (card.zone === "exile" ? !trigger.exiledOnly : !!trigger.exiledOnly)) return;
          // « One or more … » et « only once each turn » : une seule fois pour cette action (et ce tour).
          // « One or more creatures you control deal combat damage » : une seule fois, avec toutes les créatures.
          // Frontier Warmonger : une capacité par adversaire attaqué, avec les créatures qui l'attaquent (lui ou ses planeswalkers).
          if (trigger.condition.on === "attack" && trigger.condition.perOpponentDefender && event.type === "attackDeclared") {
            const defenders = [...new Set(Object.values(event.attackers))].filter((d) => opponentsOf(g, card.controllerId).some((p) => p.id === d));
            const copies = 1 + extraTriggers(g, permanents, card, dataId, faceIndex, event, events);
            for (const d of defenders) {
              const batch = Object.entries(event.attackers).filter(([, who]) => who === d).map(([id]) => id);
              for (let i = 0; i < copies; i++) pending.push({ source: card, dataId, faceIndex, index, controllerId: card.controllerId, event, trigger, batch: [...batch], delayedPlayerId: d });
            }
            return;
          }
          // Breena, Frenzied Gorespawn : une capacité par joueur attaqué (508.3e), avec ses attaquants.
          if (trigger.condition.on === "evenement" && trigger.condition.quoi.ev === "assaut" && event.type === "attackDeclared") {
            const copies = 1 + extraTriggers(g, permanents, card, dataId, faceIndex, event, events);
            for (const lot of lotsDAssaut(g, trigger.condition.quoi, event, card)) {
              if (trigger.si && !siTient(g, trigger.si, { sourceId: card.instanceId, controllerId: card.controllerId, event, eventPlayerId: lot.joueur ?? event.playerId })) continue;
              for (let i = 0; i < copies; i++) pending.push({ source: card, dataId, faceIndex, index, controllerId: card.controllerId, event, trigger, batch: [...lot.ids], ...(lot.joueur ? { delayedPlayerId: lot.joueur } : {}), ...(grantedText ? { grantedText } : {}) });
            }
            return;
          }
          // Vrestin, Menoptra Leader : « Whenever you attack with one or more Insects, … each of them » : les attaquants qui correspondent forment le lot.
          if (trigger.condition.on === "attack" && trigger.condition.attackersWith && event.type === "attackDeclared") {
            const f = trigger.condition.attackersWith;
            const batch = Object.keys(event.attackers).filter((id) => g.cards[id]?.controllerId === card.controllerId && matchesPermanent(g, g.cards[id]!, f, card.controllerId));
            const copies = 1 + extraTriggers(g, permanents, card, dataId, faceIndex, event, events);
            for (let i = 0; i < copies; i++) pending.push({ source: card, dataId, faceIndex, index, controllerId: card.controllerId, event, trigger, batch: [...batch] });
            return;
          }
          // « Whenever a creature attacks and isn't blocked » : une capacité par attaquant non bloqué (603.2c).
          if (trigger.condition.on === "unblocked" && trigger.condition.filter && event.type === "unblocked" && event.cardIds.length > 1 && !trigger.oncePerTurn) {
            for (const id of event.cardIds) {
              const one = { ...event, cardIds: [id] };
              if (!conditionMatches(g, trigger.condition, one, card)) continue;
              const copies = 1 + extraTriggers(g, permanents, card, dataId, faceIndex, one, events);
              for (let i = 0; i < copies; i++) pending.push({ source: card, dataId, faceIndex, index, controllerId: card.controllerId, event: one, trigger, ...(grantedText ? { grantedText } : {}) });
            }
            return;
          }
          if (trigger.condition.on === "combatDamage" && trigger.condition.batched && (event.type === "combatDamage" || event.type === "playerDamage")) {
            const perController = trigger.condition.perController;
            const oncePerBatch = trigger.condition.oncePerBatch;
            // « to a player » : une capacité par joueur blessé ; « the damage dealt » : le total des blessures de ce lot (Primo, the Unbounded).
            const already = pending.filter((p) => p.source.instanceId === card.instanceId && p.index === index && (p.event.type === "combatDamage" || p.event.type === "playerDamage") && lotDe(p.event) === lotDe(event) && (perController ? p.event.controllerId === event.controllerId : oncePerBatch || p.event.playerId === event.playerId));
            if (already.length > 0) {
              for (const p of already) {
                if (!p.batch!.includes(event.cardId)) p.batch!.push(event.cardId);
                if (oncePerBatch && !p.players!.includes(event.playerId)) p.players!.push(event.playerId);
                if (p.event.type === "combatDamage" || p.event.type === "playerDamage") p.event = { ...p.event, amount: p.event.amount + event.amount };
              }
              return;
            }
            const copies = 1 + extraTriggers(g, permanents, card, dataId, faceIndex, event, events);
            for (let i = 0; i < copies; i++) pending.push({ source: card, dataId, faceIndex, index, controllerId: card.controllerId, event, trigger, batch: [event.cardId], ...(oncePerBatch ? { players: [event.playerId] } : {}) });
            return;
          }
          // « One or more … », blessures simultanées : une capacité par lot, avec ses objets et le total.
          const cle = cleDuLot(trigger.condition, event);
          if (cle !== undefined) {
            const deja = pending.filter((p) => p.source.instanceId === card.instanceId && p.index === index && p.damageKey === cle);
            if (deja.length > 0) {
              const objet = objetDuLot(event);
              for (const p of deja) {
                if (objet && !p.batch!.includes(objet)) p.batch!.push(objet);
                p.montant = p.montant! + montantDe(event, trigger.condition);
                if (event.type === "countersPut" && p.event.type === "countersPut") {
                  const sortes = p.sortes ?? { [p.event.kind]: p.event.amount };
                  p.sortes = { ...sortes, [event.kind]: (sortes[event.kind] ?? 0) + event.amount };
                }
              }
              return;
            }
          }
          // Blessures infligées en même temps (603.2c) : une seule capacité par source (ou par destinataire), avec le total des blessures.
          const damageKey = damageBatchKey(trigger.condition, event);
          if (damageKey !== undefined) {
            const already = pending.filter((p) => p.source.instanceId === card.instanceId && p.index === index && p.damageKey === damageKey);
            if (already.length > 0) {
              for (const p of already) if ("amount" in p.event && "amount" in event) p.event = { ...p.event, amount: (p.event.amount ?? 0) + (event.amount ?? 0) } as TriggerEvent;
              return;
            }
          }
          const once = trigger.oncePerTurn || ((((trigger.condition.on === "dies" || trigger.condition.on === "enters" || trigger.condition.on === "leftGraveyard" || trigger.condition.on === "leaves" || trigger.condition.on === "toGraveyard") && trigger.condition.batched) || trigger.condition.on === "massZone" || (trigger.condition.on === "lifeLoss" && trigger.condition.batched)));
          // Spirit of Resilience : « from among those cards » : toutes les cartes parties en même temps.
          // Twilight Diviner : « a copy of one of them » : toutes les créatures arrivées en même temps.
          const avecLot = once && (event.type === "leftGraveyard" || (event.type === "enters" && !!trigger.effects?.effects.some((e) => e.type === "jetonsCopies" && e.de === "lot")));
          if (avecLot) {
            const memeLot = pending.filter((p) => p.source.instanceId === card.instanceId && p.index === index);
            for (const p of memeLot) p.batch?.push(event.cardId);
            if (memeLot.length > 0) return;
          }
          if (once && pending.some((p) => p.source.instanceId === card.instanceId && p.index === index)) return;
          if (trigger.uneSeuleFois) {
            const live = g.cards[card.instanceId];
            if (live?.uneFois?.includes(index) || pending.some((p) => p.source.instanceId === card.instanceId && p.index === index)) return;
            if (live) editCardOf(g, live).uneFois = [...(live.uneFois ?? []), index];
          }
          if (trigger.oncePerTurn) {
            let live = g.cards[card.instanceId];
            const used = live?.usedAbilities?.turn === g.turn.number ? live.usedAbilities.indices : [];
            const rang = trigger.limiteAvec ?? index;
            if (used.includes(TRIGGER_KEY + rang)) return;
            if (live) live = editCardOf(g, live);
            if (live) live.usedAbilities = { turn: g.turn.number, indices: [...used, TRIGGER_KEY + rang] };
          }
          // « Whenever a time counter is removed » : une fois par marqueur retiré.
          const perCounter = trigger.condition.on === "countersRemoved" && trigger.condition.perCounter && event.type === "countersRemoved" ? event.amount : 1;
          const copies = repetitions(trigger.condition, event) * perCounter * (1 + extraTriggers(g, permanents, card, dataId, faceIndex, event, events, trigger.condition));
          for (let i = 0; i < copies; i++) pending.push({ source: card, dataId, faceIndex, index, controllerId: card.controllerId, event, trigger, ...(avecLot ? { batch: [event.cardId] } : {}), ...(grantedText ? { grantedText } : {}), ...(damageKey !== undefined ? { damageKey } : {}), ...(cle !== undefined ? { damageKey: cle, montant: montantDe(event, trigger.condition), batch: [objetDuLot(event)].filter((x): x is CardInstanceId => !!x) } : {}) });
        });
      }
    }
  });
  // Capacités déclenchées retardées (603.7) : « At the beginning of your next end step, … » (Necropotence) : elles existent sans leur source.
  if (g.delayedTriggers?.length) {
    const fired = new Set<number>();
    // Galvanic Iteration : la capacité retardée « next cast » ne dure que ce tour.
    g.delayedTriggers = g.delayedTriggers.filter((d) => (d.step !== "cast" && d.step !== "event") || (d.untilNextTurn ? !(g.turn.number > (d.turn ?? 0) && g.turn.activePlayerId === d.controllerId) : d.turn === g.turn.number) || !!d.untilTurnOf || !!d.forever);
    g.delayedTriggers = g.delayedTriggers.filter((d) => !d.ceCombat || !!g.combat);
    g.delayedTriggers = g.delayedTriggers.filter((d) => d.objetSource === undefined || (g.cards[d.sourceId]?.moves ?? 0) === d.objetSource);
    g.delayedTriggers = g.delayedTriggers.filter((d) => d.ceTour === undefined || d.ceTour === g.turn.number);
    // Final Fortune : le tour supplémentaire a fini sans étape de fin (723.1) : plus rien à attendre.
    g.delayedTriggers = g.delayedTriggers.filter((d) => !d.extraTurn || d.turn === undefined || d.turn >= g.turn.number);
    // Nuka-Nuke Launcher : « until the end of defending player's next turn » : la capacité vit jusqu'à la fin du premier tour de ce joueur après sa création.
    g.delayedTriggers = g.delayedTriggers.flatMap((d) => {
      const u = d.untilTurnOf;
      if (!u) return [d];
      const started = u.turn ?? (g.turn.number > u.after && g.turn.activePlayerId === u.playerId ? g.turn.number : undefined);
      if (started !== undefined && g.turn.number > started) return [];
      return [started === u.turn ? d : { ...d, untilTurnOf: { ...u, turn: started } }];
    });
    g.delayedTriggers.forEach((entree, i) => {
      // 400.7 : un objet qui a changé de zone depuis la création de la capacité est un nouvel objet ; elle ne le touche plus.
      const memes = (id: CardInstanceId): boolean => entree.mouvements?.[id] === undefined || !g.cards[id] || (g.cards[id]!.moves ?? 0) === entree.mouvements[id];
      const d = entree.mouvements && entree.cardIds ? { ...entree, cardIds: entree.cardIds.filter(memes) } : entree;
      const vide = !!entree.mouvements && (d.cardIds ? d.cardIds.length === 0 : !memes(d.cardId));
      // Blessed Defiance, Death Frenzy : « When that creature dies this turn » / « Whenever a creature dies this turn » (603.7c).
      if (d.step === "event") {
        const src = delayedSource(g, d);
        const trigger = parsePermanentAbilities(d.text, src ? (g.cardData[src.cardId]?.name ?? "?") : "?").triggers[0];
        if (!src || !trigger) return;
        const owner = { instanceId: d.sourceId, controllerId: d.controllerId };
        const memeObjet = (id: CardInstanceId) => (d.mouvements?.[id] ?? 0) + (id === d.cardId ? 1 : 0) === (g.cards[id]?.moves ?? 0);
        const hits = events.filter((e) => (e.type !== "cast" || !d.mouvements || Object.keys(d.mouvements).every(memeObjet)) && (!d.onlyCard || ("cardId" in e && (d.cardIds ? d.cardIds.includes(e.cardId as string) : e.cardId === d.cardId))) && (!d.onlyPlayer || ("playerId" in e && e.playerId === d.onlyPlayer)) && conditionMatches(g, trigger.condition, e, owner));
        if (hits.length === 0) return;
        if (!d.repeat) fired.add(i);
        for (const e of d.repeat ? hits : hits.slice(0, 1)) pending.push({ source: src, dataId: src.cardId, faceIndex: src.faceIndex, index: GRANTED_KEY, controllerId: d.controllerId, event: e, trigger, grantedText: d.text });
        return;
      }
      if (d.step === "cast") {
        const src = delayedSource(g, d);
        const trigger = src ? parsePermanentAbilities(d.text, g.cardData[src.cardId]?.name ?? "?").triggers[0] : undefined;
        // Dual Strike : « with mana value 4 or less » : seul un sort qui correspond consomme la capacité retardée (603.7).
        const casts = events.filter((e): e is Extract<TriggerEvent, { type: "cast" }> => e.type === "cast" && !e.copied && e.playerId === d.playerId && (!d.castTypes || d.castTypes.length === 0 || d.castTypes.some((t) => new RegExp(`\\b${t}\\b`, "i").test(e.typeLine))) && (!d.castFromHand || !!g.cards[e.cardId]?.castFromHand) && (!d.verifierCondition || !trigger || conditionMatches(g, trigger.condition, e, { instanceId: d.sourceId, controllerId: d.controllerId })));
        if (casts.length === 0) return;
        // Glimpse of Nature : « Whenever you cast … this turn » se répète jusqu'à la fin du tour ; Galvanic Iteration ne sert qu'une fois.
        if (!d.repeat) fired.add(i);
        if (!src || !trigger) return;
        for (const cast of d.repeat ? casts : casts.slice(0, 1)) pending.push({ source: src, dataId: src.cardId, faceIndex: src.faceIndex, index: GRANTED_KEY, controllerId: d.controllerId, event: cast, trigger, grantedText: d.text });
        return;
      }
      // Final Fortune : seulement l'étape de fin du tour supplémentaire créé avec elle.
      if (d.extraTurn && d.turn !== g.turn.number) return;
      // Mana Drain : « your next main phase » (première ou seconde, 505.1).
      const stepEvent = events.find((e) => e.type === "step" && (e.step === d.step || (d.step === "main" && (e.step === "main1" || e.step === "main2"))) && (d.afterTurn !== undefined ? g.turn.number > d.afterTurn : e.playerId === d.playerId));
      if (!stepEvent) return;
      if (vide) {
        fired.add(i);
        return;
      }
      const src = delayedSource(g, d);
      const trigger = src ? parsePermanentAbilities(d.text, g.cardData[src.cardId]?.name ?? "?").triggers[0] : undefined;
      // Paradigme : la capacité revient à chaque tour, tant que la carte est exilée.
      // Épique (702.50a) : elle revient à chaque entretien « for the rest of the game », où que soit la carte.
      if (!d.sortCopie && (!d.repeat || !src || src.zone !== "exile")) fired.add(i);
      if (!src || !trigger) return;
      pending.push({ source: src, dataId: src.cardId, faceIndex: src.faceIndex, index: GRANTED_KEY, controllerId: d.controllerId, event: stepEvent, trigger, grantedText: d.text, ...(d.sortCopie ? { sortCopie: d.sortCopie } : {}), delayedCardId: d.cardId, ...(d.cardIds ? { batch: [...d.cardIds] } : {}), ...(d.zone ? { delayedZone: d.zone } : {}), ...(d.eventPlayerId ? { delayedPlayerId: d.eventPlayerId } : {}) });
    });
    // Repeated Reverberation : la première capacité liée qui se déclenche retire les autres de son groupe.
    const firedGroups = new Set([...fired].map((i) => g.delayedTriggers![i]?.group).filter((x): x is string => !!x));
    g.delayedTriggers = g.delayedTriggers.filter((d, i) => !fired.has(i) && !(d.group && firedGroups.has(d.group)));
    if (g.delayedTriggers.length === 0) delete g.delayedTriggers;
  }
  // 603.3 : pendant une résolution interrompue par un choix, personne ne reçoit la priorité : ce qui s'est déclenché attend sa fin.
  // De même avant la déclaration attendue des attaquants ou des bloqueurs : la priorité vient après (508.2b, 509.2a).
  if (enResolution(g) || declarationAttendue(g)) {
    if (pending.length > 0) {
      g.declencheursEnAttente = [
        ...(g.declencheursEnAttente ?? []),
        ...pending.map((p) => {
          const src = g.cards[p.source.instanceId];
          const objet = "cardId" in p.event && p.event.cardId ? g.cards[p.event.cardId] : undefined;
          const stats = objet ? statsConnues(g, objet) : undefined;
          return { ...p, source: { instanceId: p.source.instanceId }, ...(src?.zone === "battlefield" ? { sourceMoves: src.moves ?? 0 } : {}), ...(objet ? { objet: { id: objet.instanceId, moves: objet.moves ?? 0, ...(stats ? { stats } : {}) } } : {}) };
        }),
      ];
    }
    return false;
  }
  if (g.declencheursEnAttente) {
    pending.unshift(...g.declencheursEnAttente);
    delete g.declencheursEnAttente;
  }
  if (pending.length === 0) return false;
  const order = priorityUnits(g).flat();
  pending.sort((a, b) => order.indexOf(a.controllerId) - order.indexOf(b.controllerId));
  let added = 0;
  // Ce qui est mis sur la pile ce coup-ci, par joueur, avec de quoi reconnaître deux capacités identiques.
  const putOn: { id: CardInstanceId; controllerId: PlayerId }[] = [];
  /** Aboleth Spawn : les capacités d'une créature qui se sont déclenchées parce qu'elle arrivait, et sous le contrôle de qui. */
  const arrivees: Extract<TriggerEvent, { type: "capaciteDArrivee" }>[] = [];
  let arrivante: PlayerId | undefined;
  let attaquante: PlayerId | undefined;
  const pushTrigger = (instance: CardInstance) => {
    g.stack.push(instance.instanceId);
    putOn.push({ id: instance.instanceId, controllerId: instance.controllerId });
    if (arrivante) arrivees.push({ type: "capaciteDArrivee", cardId: instance.instanceId, playerId: arrivante });
    if (attaquante) arrivees.push({ type: "capaciteDArrivee", cardId: instance.instanceId, playerId: attaquante, attaque: true });
  };
  for (const p of pending) {
    if (g.players[p.controllerId]?.hasConceded) continue;
    arrivante = p.event.type === "enters" && p.event.creature && p.event.cardId === p.source.instanceId ? p.event.controllerId : undefined;
    const attaque = (p.event.type === "attacks" && p.event.cardId === p.source.instanceId) || (p.event.type === "attackDeclared" && p.source.instanceId in p.event.attackers);
    attaquante = attaque ? g.cards[p.source.instanceId]?.controllerId : undefined;
    if (added >= MAX_TRIGGERS_PER_ACTION) {
      log(g, null, `Trop de capacités déclenchées d'un coup : les suivantes sont ignorées (à gérer à la main).`);
      break;
    }
    const trigger = p.trigger;
    const sourceName = g.cardData[p.dataId]?.faces?.[p.faceIndex]?.name ?? g.cardData[p.dataId]?.name ?? "?";
    const instance = newInstance(g, p.dataId, p.controllerId, "stack");
    instance.faceIndex = p.faceIndex;
    instance.ownerId = p.controllerId;
    instance.revealedTo = [...g.turnOrder];
    instance.ability = { sourceId: p.source.instanceId, sourceName, text: ecrireLeDonneur(trigger.text), index: p.index, faceIndex: p.faceIndex, sourceTransforms: g.cards[p.source.instanceId]?.transforms ?? 0, ...(g.cards[p.source.instanceId]?.extraPaid ? { extraPaid: true as const } : {}) };
    if (p.grantedText) instance.ability.grantedText = p.grantedText;
    const ev = p.event;
    // 608.2h : l'objet du champ de bataille dont elle vient (aussi quand il est parti avec l'événement : 603.10a).
    {
      const src = g.cards[p.source.instanceId];
      if (p.sourceMoves !== undefined) instance.ability.sourceMoves = p.sourceMoves;
      else if (src?.zone === "battlefield") instance.ability.sourceMoves = src.moves ?? 0;
      else if (src?.lastKnown && (src.moves ?? 0) === src.lastKnown.moves + 1 && (ev.type === "dies" || ev.type === "leaves" || ev.type === "sacrificed")) instance.ability.sourceMoves = src.lastKnown.moves;
    }
    if (ev.type === "dies" || ev.type === "leaves") {
      instance.ability.eventCardId = ev.cardId;
      instance.ability.eventZone = ev.type === "dies" ? "graveyard" : ev.to;
      if (ev.type === "leaves" && ev.exileLink) instance.ability.exileLink = ev.exileLink;
      // Ce qu'était la créature (Ratadrabik copie aussi un jeton ou une copie disparus).
      if (ev.type === "dies") {
        instance.ability.eventDataId = ev.dataId;
        instance.ability.eventFaceIndex = ev.faceIndex;
      }
    } else if (ev.type === "discarded" || ev.type === "toGraveyard") {
      instance.ability.eventCardId = ev.cardId;
      instance.ability.eventZone = "graveyard";
    } else if (ev.type === "schemeSetInMotion") {
      // My Laughter Echoes : « set that scheme in motion again » : la machination de l'événement.
      instance.ability.eventCardId = ev.cardId;
    } else if (ev.type === "cycled") {
      // Le X du coût de recyclage (702.29d : « X in a cycling trigger is the value paid »).
      instance.ability.eventCardId = ev.cardId;
      instance.ability.eventZone = "graveyard";
      instance.xValue = ev.x;
    } else if (ev.type === "damaged") {
      // Repercussion, Guilty Conscience : « that creature's controller » : la créature blessée est l'objet de l'événement.
      instance.ability.eventCardId = ev.cardId;
    } else if (ev.type === "attacks" || ev.type === "blocked" || ev.type === "enters" || ev.type === "combatDamage" || ev.type === "playerDamage" || ev.type === "cast") {
      instance.ability.eventCardId = ev.cardId;
      // Norin, Swift Survivalist : « Whenever a creature you control becomes blocked, you may exile it » : encore sur le champ de bataille.
      if (ev.type === "blocked") instance.ability.eventZone = "battlefield";
      // « that player » d'une attaque : le joueur attaqué (The Spear of Bashenga).
      const attacked = ev.type === "attacks" ? g.combat?.attackers[ev.cardId] : undefined;
      if (attacked) instance.ability.eventPlayerId = attacked;
      // 107.3m : la capacité d'arrivée du permanent lui-même reprend le X du sort (Verdeloth : « Kicker {X} … create X tokens »).
      if (ev.type === "enters" && ev.x !== undefined && ev.cardId === p.source.instanceId && instance.xValue === undefined) instance.xValue = ev.x;
      // Hydroid Krasis : « When you cast this spell, … half X … » : le X du sort lancé.
      if (ev.type === "cast" && ev.cardId === p.source.instanceId && instance.xValue === undefined && g.cards[ev.cardId]?.xValue !== undefined) instance.xValue = g.cards[ev.cardId]!.xValue;
      // Nev, the Practical Dean : « Whenever you cast your first spell with {X} in its mana cost, put X +1/+1 counters on Nev » : le X du sort lancé (107.3 ; 0 s'il n'a pas de X).
      else if (ev.type === "cast" && ev.cardId !== p.source.instanceId && instance.xValue === undefined) instance.xValue = g.cards[ev.cardId]?.xValue ?? 0;
    } else if (ev.type === "attackDeclared") {
      // Exalted : « that creature » est l'unique attaquant.
      const only = Object.keys(ev.attackers);
      if (only.length === 1) instance.ability.eventCardId = only[0];
    } else if (ev.type === "unattached") {
      // « that permanent » : celui dont l'Équipement s'est détaché.
      instance.ability.eventCardId = ev.hostId;
      instance.ability.eventZone = "battlefield";
    } else if (ev.type === "blockedBy") {
      // « that creature » : le bloqueur.
      instance.ability.eventCardId = ev.blockerId;
    } else if (ev.type === "targeted") {
      // Garde : « counter that spell or ability » ; conditions en pièces (« Whenever a creature becomes the target… ») : « that creature » est le permanent visé.
      // Fractured Loyalty : « that spell or ability's controller gains control of that creature » : le permanent visé, même si le sort est nommé.
      instance.ability.eventCardId = trigger.condition.filter && (!/\bthat (?:spell|ability)\b/i.test(trigger.text) || /\bcontrol of that (?:creature|permanent)\b/i.test(trigger.text)) ? ev.cardId : ev.spellId;
    } else if (ev.type === "tapped" || ev.type === "blocks") {
      // « When enchanted land becomes tapped, destroy it », « Whenever a creature you control blocks » : le permanent de l'événement.
      instance.ability.eventCardId = ev.cardId;
      // Inferno Elemental : « blocks or becomes blocked by a creature, ~ deals 3 damage to that creature » : l'attaquant bloqué.
      if (ev.type === "blocks" && trigger.condition.on === "combat" && trigger.condition.orBecomesBlockedBy) instance.ability.eventCardId = ev.attackerId;
      // 509.3b : « ~ blocks a creature » : l'attaquant de ce déclenchement-ci (elle peut en bloquer plusieurs).
      if (ev.type === "blocks") instance.ability.eventBlockedId = ev.attackerId;
      // Wall of Frost, Infernal Medusa : « Whenever ~ blocks a creature, that creature … » : l'attaquant, pas le bloqueur.
      if (ev.type === "blocks" && trigger.condition.on === "combat" && (trigger.condition.blocksOne || trigger.condition.blocksKeyword) && /, .*\bthat creature\b/i.test(trigger.text)) instance.ability.eventCardId = ev.attackerId;
      // Meglonoth : « Whenever ~ blocks a creature, … that creature's controller » : celui de la créature bloquée.
      if (ev.type === "blocks" && trigger.condition.on === "combat" && trigger.condition.blocksOne && !trigger.condition.anyCreature && /\bthat creature's controller\b/i.test(trigger.text)) instance.ability.eventPlayerId = g.cards[ev.attackerId]?.controllerId ?? instance.ability.eventPlayerId;
    } else if (ev.type === "unblocked") {
      // « Whenever ~ attacks and isn't blocked, defending player … » : le joueur attaqué ; « that creature » s'il n'y en a qu'une.
      if (ev.cardIds.length === 1) instance.ability.eventCardId = ev.cardIds[0];
    } else if (ev.type === "activated") {
      // « copy that ability » : la capacité activée sur la pile.
      instance.ability.eventCardId = ev.cardId;
    } else if (ev.type === "manifestedDread") {
      // Paranormal Analyst : « a card you put into your graveyard this way » (restée au cimetière, 400.7).
      instance.ability.eventCardId = ev.cardId;
      instance.ability.eventZone = "graveyard";
    } else if (ev.type === "sacrificed") {
      instance.ability.eventCardId = ev.cardId;
      // Tergrid : « put that card from a graveyard onto the battlefield » : la carte sacrifiée, restée au cimetière (400.7).
      instance.ability.eventZone = "graveyard";
      instance.ability.eventDataId = ev.dataId;
      instance.ability.eventFaceIndex = ev.faceIndex;
      if (ev.isToken) instance.ability.eventWasToken = true;
    }
    // Sabotage Strategist, Angelic Guardian : « those creatures », « they » d'une attaque : les attaquants déclarés (contre toi, pour « attack you »).
    // The Ur-Dragon, The Ur-Sphinx : « whenever one or more Dragons you control attack, draw that many cards » : le nombre de ces attaquants.
    const enNombre = /^whenever one or more [^,]*\battack\b[^,]*,.*\bthat (?:many|much)\b/i.test(trigger.text);
    if (ev.type === "attackDeclared" && !p.batch && trigger.condition.on === "attack" && (enNombre || /\b(?:those creatures|they|their)\b/i.test(trigger.text))) {
      const contreMoi = trigger.condition.defender === "you";
      instance.ability.batch = Object.entries(ev.attackers).filter(([id, d]) => !contreMoi || (d === instance.controllerId && !(trigger.condition.on === "attack" && trigger.condition.playerOnly && g.combat?.attackTargets?.[id]))).map(([id]) => id).filter((id) => !trigger.condition.filter || (!!g.cards[id] && matchesPermanent(g, g.cards[id]!, trigger.condition.filter, instance.controllerId)));
      if (enNombre) instance.ability.eventAmount = instance.ability.batch.length;
    }
    if (p.batch) instance.ability.batch = [...p.batch];
    if (p.sortCopie) instance.ability.sortParti = structuredClone(p.sortCopie);
    if (p.delayedCardId) {
      instance.ability.eventCardId = p.delayedCardId;
      instance.ability.eventZone = p.delayedZone ?? "exile";
    }
    if (ev.type === "dies" || ev.type === "leaves") instance.ability.eventControllerId = ev.controllerId;
    // « that creature's controller » (Burning Sands, Genesis Chamber) : le contrôleur de la créature disparue ou arrivée est « le joueur de l'événement ».
    if ((ev.type === "dies" || ev.type === "leaves" || ev.type === "enters") && instance.ability.eventPlayerId === undefined && /\b(?:(?:that|the) (?:creature|permanent|artifact|land|planeswalker)'s|its) controller\b|\bthat (?:player|opponent)\b/i.test(trigger.text) && !parleDuJoueurDeLaCible(trigger)) instance.ability.eventPlayerId = ev.controllerId;
    if ("playerId" in ev) instance.ability.eventPlayerId = ev.type === "unblocked" && trigger.condition.filter ? ev.defender : ev.playerId;
    // Najeela, Revenge of Ravens, Contaminated Bond : « its controller », « that creature's controller » d'un « Whenever a creature attacks / blocks » : le contrôleur de cette créature, pas le joueur attaqué.
    if ((ev.type === "attacks" || ev.type === "blocks") && trigger.condition.on === "combat" && trigger.condition.anyCreature && g.cards[ev.cardId] && /\b(?:its|that creature's) controller\b/i.test(trigger.text) && !/\b(?:that|defending) player\b/i.test(trigger.text)) instance.ability.eventPlayerId = g.cards[ev.cardId]!.controllerId;
    // Psychic Purge : « … an opponent controls causes you to discard this card, that player loses 5 life » : cet adversaire, pas celui qui a défaussé.
    if (ev.type === "discarded" && ev.cause && trigger.condition.on === "evenement" && trigger.condition.quoi.ev === "defausse" && trigger.condition.quoi.cause) instance.ability.eventPlayerId = ev.cause;
    if (ev.type === "attacks" && trigger.condition.on === "combat" && trigger.condition.proprietaire && g.cards[ev.cardId]) instance.ability.eventPlayerId = g.cards[ev.cardId]!.ownerId;
    // Infinite Reflection : « that creature » : celle à laquelle l'Aura était attachée en arrivant.
    if (ev.type === "enters" && trigger.condition.on === "enters" && trigger.condition.attachee) {
      const hote = g.cards[g.cards[p.source.instanceId]?.attachedTo ?? ""];
      if (hote) {
        instance.ability.eventCardId = hote.instanceId;
        instance.ability.eventHote = { moves: hote.moves ?? 0, copie: copiable(g, hote) };
      }
    }
    if (p.delayedPlayerId) instance.ability.eventPlayerId = p.delayedPlayerId;
    // Rona : « that source's controller » (la source de blessures de l'événement).
    if (ev.type === "damaged" && trigger.condition.on === "damaged" && trigger.condition.sourceController && ev.sourceControllerId) instance.ability.eventPlayerId = ev.sourceControllerId;
    // Turf War : la condition « if that player controls … » parle du joueur blessé, qui reste celui de l'événement.
    if (ev.type === "combatDamage" && trigger.condition.on === "combatDamage" && !trigger.condition.auJoueurEnchante && (trigger.condition.perController || /\b(?:its|that creature's) controller\b/i.test(trigger.text) && !trigger.si?.some((s) => "de" in s && s.de === "joueur"))) instance.ability.eventPlayerId = ev.controllerId;
    // Brainstealer Dragon : « they lose life » : le propriétaire (adverse) du permanent arrivé sous votre contrôle.
    if (ev.type === "enters" && trigger.condition.on === "enters" && trigger.condition.ownedByOpponent && g.cards[ev.cardId]) instance.ability.eventPlayerId = g.cards[ev.cardId]!.ownerId;
    if ("amount" in ev) instance.ability.eventAmount = ev.type === "damageDealt" && trigger.condition.on === "dealsDamage" && trigger.condition.excess ? (ev.excess ?? 0) : ev.amount;
    // Vexing Puzzlebox : « whenever you roll one or more dice, … equal to the result » : le total des dés de l'instruction.
    if (ev.type === "diceRolled" && ev.resultats) {
      instance.ability.eventDes = [...ev.resultats];
      if (trigger.condition.on === "diceRolled" && trigger.condition.groupe) instance.ability.eventAmount = ev.resultats.reduce((a, n) => a + n, 0);
    }
    if (ev.type === "voteFini") instance.ability.voteBy = ev.voteBy;
    if (p.players) instance.ability.eventAmount = p.players.length;
    // Voracious Cobra : « deals combat damage to a creature, destroy that creature » : la créature blessée ; sinon la source (« its controller »).
    if (ev.type === "damageDealt") instance.ability.eventCardId = trigger.condition.on === "dealsDamage" && (trigger.condition.to === "creature" || trigger.condition.recipient) && ev.targetId ? ev.targetId : ev.cardId;
    // Ghyrson Starn : « that permanent or player » : le destinataire seul (un joueur : pas de carte d'événement).
    if (ev.type === "damageDealt" && trigger.condition.on === "dealsDamage" && trigger.condition.recipient && !ev.targetId) delete instance.ability.eventCardId;
    // Unstable Mutation : « the upkeep of enchanted creature's controller, put a -1/-1 counter on that creature » : le permanent enchanté.
    if (ev.type === "step" && trigger.condition.on === "step" && trigger.condition.attachedController && g.cards[p.source.instanceId]?.attachedTo) instance.ability.eventCardId = g.cards[p.source.instanceId]!.attachedTo;
    // Voracious Bibliophile : « a spell with one or more targets, draw that many cards » : le nombre de cibles du sort.
    if (ev.type === "cast" && trigger.condition.on === "cast" && trigger.condition.targets?.any) instance.ability.eventAmount = g.cards[ev.cardId]?.targets?.length ?? 0;
    // Namor : « … with one or more blue mana symbols in its mana cost, create that many … ».
    if (ev.type === "cast" && trigger.condition.on === "cast" && trigger.condition.symbole && g.cards[ev.cardId]) instance.ability.eventAmount = symbolesDuCout(g, g.cards[ev.cardId]!, trigger.condition.symbole);
    // Sentinel Tower : les éphémères et rituels lancés ce tour avant ce sort, par tous les joueurs (aucun autre n'a pu être lancé depuis : la capacité va sur la pile avant que quiconque ait la priorité).
    if (ev.type === "cast" && /\bspells cast before that spell this turn\b/i.test(trigger.text)) instance.ability.eventAmount = g.turnOrder.reduce((n, id) => n + (g.players[id]!.castHistory?.turn === g.turn.number ? g.players[id]!.castHistory!.spells.filter((s) => s.cardId !== ev.cardId && /\b(?:Instant|Sorcery)\b/.test(s.typeLine)).length : 0), 1);
    // Vesuvan Duplimancy : « that artifact or creature » : la cible du sort.
    if (ev.type === "cast" && trigger.condition.on === "cast" && trigger.condition.singleTarget) {
      const cible = g.cards[ev.cardId]?.targets?.[0];
      if (cible?.kind === "card") instance.ability.eventCibleId = cible.id;
    }
    // Imminent Doom : « a spell with mana value equal to the number of doom counters …, deals that much damage » : la valeur de mana du sort.
    if (ev.type === "cast" && trigger.condition.on === "cast" && trigger.condition.manaValueCounters) {
      const lanceur = g.players[ev.playerId]?.castHistory;
      instance.ability.eventAmount = lanceur?.spells.find((s) => s.cardId === ev.cardId)?.manaValue ?? 0;
    }
    if ((ev.type === "dies" || ev.type === "leaves") && ev.counters) instance.ability.eventCounters = { ...ev.counters };
    // Hooded Hydra, Hangarback Walker : « for each +1/+1 counter on it », sa dernière information connue (603.10a, 608.2h).
    if ((ev.type === "dies" || ev.type === "leaves") && ev.counters && ev.cardId === p.source.instanceId) instance.ability.sourceCounters ??= { ...ev.counters };
    // Shadow Urchin : « a creature you control with one or more counters on it dies, exile that many cards » : ses marqueurs en mourant.
    if (ev.type === "dies" && trigger.condition.filter?.counters === "any" && instance.ability.eventAmount === undefined) instance.ability.eventAmount = Object.values(ev.counters ?? {}).reduce((a, n) => a + n, 0);
    if (ev.type === "dies" || ev.type === "leaves") {
      const etaits = trigger.effects.effects.flatMap((e) => (e.ifEtait ? [e.ifEtait.filtre] : []));
      if (etaits.length > 0) instance.ability.eventEtait = Object.fromEntries(etaits.map((f) => [JSON.stringify(f), lastKnownMatches(g, ev, f, p.controllerId)]));
    }
    if (ev.type === "dies" && ev.auraControllers) instance.ability.eventAuraControllers = [...ev.auraControllers];
    if (ev.type === "dies" && ev.attachedIds) instance.ability.eventAttachedIds = [...ev.attachedIds];
    if (ev.type === "countersPut") {
      instance.ability.eventCounters = p.sortes ?? { [ev.kind]: ev.amount };
      if (p.montant !== undefined) instance.ability.eventAmount = p.montant;
      instance.ability.eventCardId = ev.cardId;
    }
    if ((ev.type === "dies" || ev.type === "leaves") && ev.stats) instance.ability.eventStats = { ...ev.stats };
    if (ev.type === "leaves" && ev.ownerId) instance.ability.eventOwnerId = ev.ownerId;
    // 702.110b : « the exploited creature's toughness / power ».
    if (ev.type === "exploits" && ev.victime?.stats && instance.ability) instance.ability.sacrificedStats = ev.victime.stats;
    // Struggle for Project Purity : « attacks you with one or more creatures, … twice that many » : les attaquants du lot.
    if (trigger.condition.on === "evenement") referentsEvenement(g, trigger.condition, ev, instance.ability, p.montant ?? (trigger.condition.quoi.ev === "assaut" ? p.batch?.length : undefined));
    if (trigger.effects.hote) poserHote(g, instance, instance.ability);
    // 608.2h : l'objet de l'événement tel qu'il est maintenant, pour reconnaître à la résolution s'il a changé de zone (Andúril).
    const compare = !!trigger.ifState?.evolve || !!trigger.si?.some((s) => s.de === "plusFort");
    if (instance.ability.eventCardId && compare) {
      const stats = p.objet?.id === instance.ability.eventCardId ? p.objet.stats : statsConnues(g, g.cards[instance.ability.eventCardId]);
      if (stats) instance.ability.statsAuDeclenchement = stats;
    }
    if (instance.ability.eventCardId && (compare || trigger.effects.effects.some((e) => e.ifEventLegendary))) instance.ability.eventCardMoves = p.objet?.id === instance.ability.eventCardId ? p.objet.moves : (g.cards[instance.ability.eventCardId]?.moves ?? 0);
    // 700.2b : les modes d'une capacité déclenchée se choisissent en la mettant sur la pile (Titan of Industry : puis ses cibles).
    if (modalAtStack(g, instance, trigger.effects)) {
      instance.modes = { atStack: true };
      instance.targets = [];
      // 603.3c / 700.2b : un mode sans cible légale ne peut pas être choisi ; sans assez de modes possibles, la capacité est retirée.
      if (!assezDeModes(g, instance)) {
        delete g.cards[instance.instanceId];
        log(g, null, `La capacité de ${sourceName} n'a aucun mode possible (pas de cible légale) : elle est retirée.`);
        continue;
      }
      pushTrigger(instance);
      added++;
      log(g, null, `Capacité de ${sourceName} : « ${ecrireLeDonneur(trigger.text)} » (${g.players[p.controllerId]!.name} choisit les modes).`);
      continue;
    }
    if (p.event.type === "attackDeclared" && instance.ability && trigger.effects.targets.some((t) => t.choisieParAttaquant)) instance.ability.eventPlayerId = p.event.playerId;
    // « Choose one at random » : le mode est tiré en mettant la capacité sur la pile, parmi ceux qui ont une cible légale (700.2b) ; puis ses cibles.
    let effets = trigger.effects;
    if (effets.modes?.random && !instance.modes?.chosen) {
      const possibles = legalModes(g, instance);
      if (possibles.length > 0) {
        tirerLeMode(g, instance, effets, possibles);
        effets = abilityEffects(g, instance) ?? effets;
      }
    }
    // Cibles : choisies d'office quand il n'y a qu'un choix possible.
    if (!assignAbilityTargets(g, instance, effets.targets, effets)) {
      log(g, null, `La capacité de ${sourceName} n'a pas de cible valide.`);
      continue;
    }
    pushTrigger(instance);
    added++;
    const aimed = (instance.targets ?? []).length > 0 ? ` (cible : ${instance.targets!.map((t) => targetName(g, t)).join(", ")})` : "";
    // Cibles choisies d'office : annoncées à l'interface (flèche source → cible) même si la capacité se résout aussitôt.
    const aim = (instance.targets ?? []).length > 0 && !instance.ability!.needsTargets ? { sourceId: p.source.instanceId, targets: instance.targets!.map((t) => ({ ...t })) } : undefined;
    // Cibles à choisir : la ligne du journal est écrite au choix des cibles, pour que la cible apparaisse avec la capacité.
    if (instance.ability!.needsTargets) instance.ability!.announceOnTargets = true;
    else log(g, null, `Capacité de ${sourceName} : « ${ecrireLeDonneur(trigger.text)} »${aimed}.`, aim);
  }
  // Règle 603.3b : chaque joueur qui contrôle plusieurs capacités différentes en choisit l'ordre.
  // Des capacités identiques (même source, même capacité, mêmes cibles) ne demandent aucun choix.
  for (const controllerId of g.turnOrder) {
    const ids = putOn.filter((x) => x.controllerId === controllerId).map((x) => x.id);
    if (new Set(ids.map((id) => triggerIdentity(g.cards[id]!))).size < 2) continue;
    const resolution = [...ids].reverse();
    g.triggerOrder ??= [];
    const existing = g.triggerOrder.find((o) => o.playerId === controllerId);
    if (existing) existing.ids = [...resolution, ...existing.ids];
    else g.triggerOrder.push({ playerId: controllerId, ids: resolution });
  }
  // Dans l'ordre APNAP.
  if (g.triggerOrder) {
    const apnap = priorityUnits(g).flat();
    g.triggerOrder.sort((a, b) => apnap.indexOf(a.playerId) - apnap.indexOf(b.playerId));
  }
  for (const e of arrivees) emit(g, e);
  // Les capacités mises sur la pile ont pu viser un permanent avec la garde.
  if ((g.events as TriggerEvent[] | undefined)?.length) flushTriggers(g);
  return added > 0;
}

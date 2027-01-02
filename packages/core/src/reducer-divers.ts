import type { Effect } from "./effects.js";
import { reponseUnique } from "./lot-simultane.js";
import { battlefield } from "./statics-acces.js";
import { estABascule, estTransformable } from "./card-faces.js";
import { V } from "./reducer-variables.js";
import { executerRemplacement, sansCesPioches, statiquesActifs } from "./remplacements-actifs.js";
import { joueurDefenseur } from "./defenseur.js";
import { editCardOf } from "./etat-copie.js";
import { areTeammates, isActivePlayer, teamOf } from "./modes.js";
import { parseSpellEffects, parseToken, matchesPermanent, resolveAmount, type Amount, type TokenSpec } from "./effects.js";
import { objetInterdit } from "./interdits-objet.js";
import { grantedTo, matchesFilter, staticConditionHolds, drawsLimitedToOne, partySize, topPlayOption, graveyardPlayOption, hasNoMaxHandSize, maxHandSizeOf, staticsOf, staticsOfKind, staticsOfData, miracleCostFor, countValue } from "./statics.js";
import { DUNGEON_TEXTS, INITIATIVE_TEXT, VENTURE_DUNGEONS, dungeonRooms } from "./dungeons.js";
import { characteristicsBeforePT } from "./layers.js";
import { askReplacementChoice, resolveReplacements, type Replacement } from "./replacement.js";
import type { AvecPermission } from "./statics-types.js";
import { creatureStats, isCreature } from "./combat.js";
import { type CardData, type CardInstance, type CardInstanceId, type GameState, type LogEntry, type DrawShield, type PlayerId, type PlayerState, type Zone } from "./types.js";
import { activePlayers } from "./reducer-verification.js";
import { shuffleZone, addRevealed, announceReveal, emit, emitEnters, newInstance } from "./reducer-instances.js";
import { KEYWORD_HELP } from "./effects-support.js";
import { copiable, addCounters, copyDataWith } from "./reducer-marqueurs.js";
import { giveEmblem, millTop, moveCardTo, removeFromZone } from "./reducer-zones.js";
import { donneesJetonNomme, changeLife, opponentsOf, replaceWhoMatches } from "./reducer-degats.js";
import { TYPE_FR } from "./reducer-effets.js";
import { gameLosers, leaveGame } from "./reducer-joueurs.js";
import { ActionError } from "./reducer-types.js";
import { currentTypeLine } from "./reducer-mana.js";
import { symbolesDepenses } from "./mana.js";
import { RE_EPHEMERE_RITUEL } from "./motifs-types.js";
import { poserReflexe } from "./declencheur-reflexe.js";

/**
 * Cartes que le joueur doit encore défausser à l'étape de nettoyage pour
 * revenir à la taille maximale de main (règle 514.1). Le tour ne passe pas
 * avant. Sans « actions du tour automatiques », rien n'est imposé ; défausser
 * à la main (glisser au cimetière) compte aussi.
 */
export function handSizeDiscards(g: GameState, playerId: PlayerId): number {
  if (!g.settings.autoTurnActions || g.turn.step !== "cleanup") return 0;
  const player = activePlayers(g).find((p) => p.id === playerId);
  if (!player || player.lostReason || hasNoMaxHandSize(g, playerId)) return 0;
  return Math.max(0, player.zones.hand.length - maxHandSizeOf(g, playerId));
}


/**
 * Le premier joueur ne pioche pas à son premier tour dans une partie à deux
 * (règle 103.8a), ni l'équipe qui commence en Géant à deux têtes (103.8b).
 * En multijoueur, tout le monde pioche.
 */
export function skipsFirstDraw(g: GameState): boolean {
  if (g.turn.number !== 1) return false;
  return g.turnOrder.length === 2 || g.settings.mode === "twoHeadedGiant";
}


/**
 * Un joueur devient le monarque (règle 724). Les cartes exilées par Palace Jailer
 * reviennent quand un adversaire de celui qui les a exilées le devient.
 */
/** Le donjon en cours du joueur est-il sur sa dernière salle ? */
export function atBottomRoom(player: PlayerState): boolean {
  const d = player.dungeon;
  return !!d && (dungeonRooms(d.name).find((r) => r.name === d.room)?.leadsTo.length ?? 0) === 0;
}


/**
 * Ce que le joueur choisit en s'aventurant (701.49) : le donjon où entrer (s'il n'est dans aucun, ou s'il est sur la
 * dernière salle : le donjon est alors terminé d'abord), sinon la salle suivante.
 */
export function ventureOptions(player: PlayerState, undercity?: boolean): string[] {
  if (!player.dungeon || atBottomRoom(player)) return undercity ? ["Undercity"] : VENTURE_DUNGEONS;
  return dungeonRooms(player.dungeon.name).find((r) => r.name === player.dungeon!.room)?.leadsTo ?? [];
}


/** Retire le donjon terminé (309.7, 704.5t). */
export function completeDungeon(g: GameState, player: PlayerState): void {
  const d = player.dungeon;
  if (!d) return;
  delete g.cards[d.cardId];
  delete player.dungeon;
  (player.completedDungeons ??= []).push(d.name);
  log(g, null, `${player.name} termine le donjon ${d.name}.`);
  emit(g, { type: "dungeonCompleted", playerId: player.id, name: d.name });
}


/** S'aventurer (701.49) : entrer dans un donjon ou avancer d'une salle ; la capacité de la salle se déclenche. */
export function ventureInto(g: GameState, player: PlayerState, chosen: string | undefined, undercity?: boolean): void {
  if (player.dungeon && atBottomRoom(player)) completeDungeon(g, player);
  const options = ventureOptions(player, undercity);
  const pick = chosen && options.includes(chosen) ? chosen : options[0];
  if (!pick) return;
  if (!player.dungeon) {
    const dataId = `dungeon:${pick}`;
    g.cardData[dataId] ??= { id: dataId, oracleId: dataId, name: pick, manaCost: "", manaValue: 0, typeLine: "Dungeon", oracleText: DUNGEON_TEXTS[pick] ?? "", colors: [], colorIdentity: [], keywords: [] } as unknown as CardData;
    const card = newInstance(g, dataId, player.id, "command");
    const first = dungeonRooms(pick)[0]!;
    player.dungeon = { cardId: card.instanceId, name: pick, room: first.name };
    log(g, null, `${player.name} entre dans le donjon ${pick} : ${first.name}.`);
  } else {
    player.dungeon.room = pick;
    log(g, null, `${player.name} avance dans ${player.dungeon.name} : ${pick}.`);
  }
  emit(g, { type: "roomEntered", playerId: player.id, cardId: player.dungeon.cardId, room: player.dungeon.room });
}


export const RADIATION_TEXT = "At the beginning of your precombat main phase, you resolve radiation.";

export const SPEED_TEXT = "Whenever an opponent loses life during your turn, increase your speed by 1.";


/** Une désignation d'un joueur (« Radiation », « Vitesse ») : source de ses capacités déclenchées, créée à la demande. */
export function designationCard(g: GameState, kind: "radiation" | "speed", playerId: PlayerId): CardInstance {
  const existing = g.designationCardIds?.[`${kind}:${playerId}`];
  if (existing && g.cards[existing]) return g.cards[existing]!;
  const dataId = `designation:${kind}`;
  g.cardData[dataId] ??= { id: dataId, oracleId: dataId, name: kind === "radiation" ? "Radiation" : "Speed", manaCost: "", manaValue: 0, typeLine: "Card", oracleText: kind === "radiation" ? RADIATION_TEXT : SPEED_TEXT, colors: [], colorIdentity: [], keywords: [] } as unknown as CardData;
  const card = newInstance(g, dataId, playerId, "command");
  (g.designationCardIds ??= {})[`${kind}:${playerId}`] = card.instanceId;
  return card;
}


/** Prendre l'initiative (725.2) : ses capacités se déclenchent (« Whenever you take the initiative, venture into Undercity »). */
export function takeInitiative(g: GameState, playerId: PlayerId): void {
  g.initiative = playerId;
  if (!g.initiativeCardId || !g.cards[g.initiativeCardId]) {
    const dataId = "designation:initiative";
    g.cardData[dataId] ??= { id: dataId, oracleId: dataId, name: "The Initiative", manaCost: "", manaValue: 0, typeLine: "Card", oracleText: INITIATIVE_TEXT, colors: [], colorIdentity: [], keywords: [] } as unknown as CardData;
    g.initiativeCardId = newInstance(g, dataId, playerId, "command").instanceId;
  }
  const card = g.cards[g.initiativeCardId]!;
  card.ownerId = playerId;
  card.controllerId = playerId;
  log(g, null, `${g.players[playerId]!.name} prend l'initiative.`);
  emit(g, { type: "tookInitiative", playerId });
}


/** Le mot-clé jour/nuit d'une face (« Daybound », « Nightbound », 702.145). */
export function dayNightBound(g: GameState, card: CardInstance, faceIndex = card.faceIndex): "day" | "night" | undefined {
  const data = g.cardData[card.cardId];
  const text = data?.faces?.[faceIndex]?.oracleText ?? (faceIndex === 0 ? data?.oracleText : undefined) ?? "";
  return /^Daybound\b/m.test(text) ? "day" : /^Nightbound\b/m.test(text) ? "night" : undefined;
}


/**
 * Transforme un permanent (701.28) : seulement une carte double à transformer (sa face arrière n'a pas de coût de mana, 701.28c :
 * pas une carte modale). `dayNight` : la transformation vient du jour ou de la nuit (702.145 : seule à pouvoir transformer un
 * permanent « daybound » ou « nightbound »). Rend vrai si le permanent s'est transformé.
 */
export function transformPermanent(g: GameState, card: CardInstance, dayNight = false): boolean {
  if (card.zone !== "battlefield" || card.faceDown || !estTransformable(g.cardData[card.cardId])) return false;
  if (!dayNight && dayNightBound(g, card)) return false;
  // Immerwolf : « Non-Human Werewolves you control can't transform ».
  if (objetInterdit(grantedTo(g, card).keywords, "transformer")) return false;
  const before = cardName(g, card);
  card = editCardOf(g, card);
  card.faceIndex = card.faceIndex === 0 ? 1 : 0;
  card.transforms = (card.transforms ?? 0) + 1;
  log(g, null, `${before} se transforme en ${cardName(g, card)}.`);
  // Olag, Ludevic's Hubris : « As this creature transforms into ~, it becomes a copy of a creature card exiled with it, except … » (614.1c).
  const asCopy = staticsOfData(g.cardData[card.cardId], card.faceIndex).find((s) => s.kind === "transformCopyExiled");
  if (asCopy?.kind === "transformCopyExiled") {
    const faceName = cardName(g, card);
    const exiled = Object.values(g.cards).filter((c) => c.zone === "exile" && c.exiledWith === card.instanceId && /\bCreature\b/.test(g.cardData[c.cardId]?.faces?.[0]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? ""));
    const pickId = exiled.length <= 1 ? exiled[0]?.instanceId : askReplacementChoice(card.controllerId, `${faceName} : de quelle carte exilée devenir une copie ?`, exiled.map((c) => ({ id: c.instanceId, label: cardName(g, c) })), exiled[0]!.instanceId);
    const pick = pickId ? g.cards[pickId] : undefined;
    if (pick) {
      const except = { ...asCopy.except, ...(asCopy.except.name === "~" ? { name: faceName } : {}) };
      const copyId = copyDataWith(g, pick.cardId, 0, except);
      card.copyBaseId ??= card.cardId;
      card.cardId = copyId;
      card.faceIndex = 0;
      log(g, null, `${faceName} devient une copie de ${cardName(g, pick)} (${except.name ?? faceName}).`);
    }
    if (asCopy.counters && exiled.length > 0) addCounters(g, card, asCopy.counters, exiled.length);
  }
  // Sephiroth, Fabled SOLDIER : « Super Nova — As this creature transforms into ~, you get an emblem with "…" » (614.1c).
  for (const st of staticsOfData(g.cardData[card.cardId], card.faceIndex)) if (st.kind === "transformEmblem") giveEmblem(g, card, st.text, false);
  emit(g, { type: "transformed", cardId: card.instanceId, controllerId: card.controllerId });
  return true;
}


/** 710.4 : un permanent à bascule bascule une seule fois, pour toujours ; ses marqueurs, ses Auras, sa couleur et son coût de mana restent (710.1c). */
export function basculer(g: GameState, card: CardInstance): boolean {
  if (card.zone !== "battlefield" || card.faceIndex !== 0 || !estABascule(g.cardData[card.cardId])) return false;
  const avant = cardName(g, card);
  card = editCardOf(g, card);
  card.faceIndex = 1;
  log(g, null, `${avant} bascule et devient ${cardName(g, card)}.`);
  return true;
}

/** Le jour ou la nuit commence (726.2) : les permanents « daybound » ou « nightbound » de l'autre côté se transforment (702.145). */
export function setDayNight(g: GameState, to: "day" | "night"): void {
  if (g.dayNight === to) return;
  const was = g.dayNight;
  g.dayNight = to;
  log(g, null, to === "day" ? "Il fait jour." : "La nuit tombe.");
  for (const pid of g.turnOrder) {
    for (const id of [...g.players[pid]!.zones.battlefield]) {
      const c = g.cards[id]!;
      const bound = dayNightBound(g, c);
      if (bound && bound !== to) transformPermanent(g, c, true);
    }
  }
  if (was) emit(g, { type: "dayNightChanged", to });
}


export function setMonarch(g: GameState, playerId: PlayerId): void {
  const p = g.players[playerId];
  if (!p || p.hasConceded) return;
  if (g.monarch !== playerId) {
    g.monarch = playerId;
    log(g, null, `${p.name} devient le monarque.`);
    emit(g, { type: "becameMonarch", playerId });
  }
  for (const card of Object.values(g.cards)) {
    const jailer = card.exiledUntilMonarch;
    if (!jailer || card.zone !== "exile" || jailer === playerId || areTeammates(g, jailer, playerId)) continue;
    const back = moveCardTo(g, card.instanceId, "battlefield", "top", { controllerId: card.ownerId });
    log(g, null, `${cardName(g, back)} revient sur le champ de bataille.`);
  }
}


/** Ce que devient une pioche : `replaced` = remplacée par `then` (614.11, exécuté avant de reprendre la suite des pioches, 614.11a). */
type DrawEvent = {
  result: "draw" | "win" | "skip" | "replaced";
  thief?: PlayerId;
  via?: string;
  /** Sans l'identifiant ni le nom de la source : deux effets identiques (deux Thought Reflection) ne posent pas de question d'ordre inutile. */
  then?: { /** Dredge (702.52a) : la carte du cimetière qui revient en main après N cartes meulées. */ dredge?: { cardId: string; n: number }; draw?: number; loseLife?: number; counter?: { cardId: string; kind: string }; shield?: DrawShield; /** Abundance : révéler jusqu'à une carte de ce genre. */ reveal?: "land" | "nonland"; /** Pavel Chekov : au-dessous dans un ordre aléatoire. */ hasard?: true; /** Underrealm Lich, Eruth… : ces effets, joués par le joueur qui piocherait. */ effets?: { sourceId: string; liste: Effect[]; parControleur?: true } };
  /** L'effet qui a remplacé la pioche et le nom de sa source (rempli après la résolution). */
  rid?: string;
  sourceName?: string;
};


/**
 * Laboratory Maniac, Notion Thief, Thought Reflection, Words of Worship : ce que devient une pioche (614, 616 ; chaque carte piochée est un événement, 121.2).
 * `stolen` : les remplacements déjà appliqués dans cette chaîne de pioches (614.5 : une pioche née d'un remplacement n'est pas remplacée à nouveau par le même effet).
 */
/** Dredge N (702.52a) imprimé sur la carte (face actuelle), ou 0. */
function dredgeOf(g: GameState, card: CardInstance): number {
  const data = g.cardData[card.cardId];
  const text = data?.faces?.[card.faceIndex ?? 0]?.oracleText ?? data?.oracleText ?? "";
  const m = /^Dredge (\d+)/im.exec(text);
  return m ? parseInt(m[1]!, 10) : 0;
}

export function drawReplacement(g: GameState, player: PlayerState, stolen: Set<string>): DrawEvent {
  const effects: Replacement<DrawEvent>[] = [];
  const firstInDrawStep = g.turn.step === "draw" && g.turn.activePlayerId === player.id && !(player.drawStepDraws?.turn === g.turn.number && player.drawStepDraws.count > 0);
  const usedThisTurn = player.drawReplacedOnce?.turn === g.turn.number ? player.drawReplacedOnce.ids : [];
  const sourceNames = new Map<string, string>();
  // 614.5 : une pioche causée par un remplacement en cours n'est pas remplacée de nouveau par lui.
  if (V.piochesRemplacees) stolen = new Set([...stolen, ...V.piochesRemplacees]);
  for (const p of Object.values(g.players)) {
    if (p.hasConceded) continue;
    for (const id of p.zones.battlefield) {
      const source = g.cards[id]!;
      staticsOf(g, source).forEach((s, i) => {
        const rid = `${s.kind}:${id}:${i}`;
        if (s.kind === "drawEmptyWins" && p.id === player.id) {
          effects.push({ id: rid, label: `${cardName(g, source)} : gagner la partie`, applies: (e) => e.result === "draw" && player.zones.library.length === 0, apply: () => ({ result: "win", via: cardName(g, source) }) });
        }
        if (s.kind === "stealDraws" && p.id !== player.id && !areTeammates(g, p.id, player.id) && !firstInDrawStep && !stolen.has(rid)) {
          effects.push({ id: rid, label: `${cardName(g, source)} : ${p.name} pioche à la place`, applies: (e) => e.result === "draw", apply: () => ({ result: "skip", thief: p.id, via: rid }) });
        }
        if (s.kind === "drawReplace") {
          const r = s.rep;
          // Scion of Halaster : « Commander creatures you own have "… you would draw …" » : « you » est le contrôleur de chaque créature qui a la capacité.
          if (r.porteurs) {
            for (const porteur of player.zones.battlefield) {
              const rp = `${rid}:${porteur}`;
              if (stolen.has(rp) || (r.firstEachTurn && usedThisTurn.includes(rp)) || !matchesFilter(g, g.cards[porteur]!, r.porteurs, source)) continue;
              sourceNames.set(rp, cardName(g, source));
              effects.push({ id: rp, label: `${cardName(g, source)} : autre chose à la place de la pioche`, applies: (e) => e.result === "draw", apply: () => ({ result: "replaced", then: { effets: { sourceId: porteur, liste: r.effets ?? [] } } }), commit: () => void (player.drawReplacedOnce = { turn: g.turn.number, ids: [...usedThisTurn, rp] }) });
            }
            return;
          }
          if (stolen.has(rid) || !replaceWhoMatches(g, r.who, p.id, player.id) || (r.exceptFirst && firstInDrawStep) || (r.firstEachTurn && usedThisTurn.includes(rid))) return;
          if (r.libraryEmpty && player.zones.library.length > 0) return;
          if (r.etapeDePioche && !(g.turn.step === "draw" && isActivePlayer(g, player.id))) return;
          if (s.when && !staticConditionHolds(g, s.when, source)) return;
          const name = cardName(g, source);
          sourceNames.set(rid, name);
          const label = r.draw ? `${name} : piocher ${r.draw} cartes à la place` : r.skip ? `${name} : ne pas piocher` : r.revealKind ? `${name} : révéler jusqu'à un terrain ou un non-terrain à la place` : r.effets ? `${name} : autre chose à la place de la pioche` : `${name} : marqueur ${r.counter} à la place`;
          // Abundance : le joueur choisit d'appliquer ou non le remplacement, et le genre de carte (terrain ou non-terrain).
          let kind: "land" | "nonland" | undefined;
          if (r.revealKind) {
            const answer = askReplacementChoice(player.id, `${name} : au lieu de piocher, révéler jusqu'à quel genre de carte ?`, [{ id: "no", label: "Piocher normalement" }, { id: "land", label: "Un terrain" }, { id: "nonland", label: "Un non-terrain" }], "no");
            if (answer === "no") return;
            kind = answer as "land" | "nonland";
          }
          // Remplacement facultatif (« you may … instead ») : le joueur concerné décide de l'appliquer ou non.
          if (r.may && !r.revealKind && askReplacementChoice(player.id, `${name} : ${label.slice(name.length + 3)} ?`, [{ id: "yes", label: "Oui" }, { id: "no", label: "Non" }], r.skip && player.zones.library.length === 0 ? "yes" : "no") !== "yes") return;
          effects.push({
            id: rid,
            label,
            applies: (e) => e.result === "draw",
            apply: () =>
              r.skip && !r.counter && !r.draw
                ? { result: "skip", via: name }
                : { result: "replaced", then: { ...(r.effets ? { effets: { sourceId: id, liste: r.effets, ...(r.parControleur ? { parControleur: true } : {}) } } : {}), ...(r.hasard ? { hasard: true } : {}), ...(r.draw ? { draw: r.draw } : {}), ...(r.loseLife ? { loseLife: r.loseLife } : {}), ...(r.counter ? { counter: { cardId: id, kind: r.counter } } : {}), ...(kind ? { reveal: kind } : {}) } },
            ...(r.firstEachTurn ? { commit: () => void (player.drawReplacedOnce = { turn: g.turn.number, ids: [...usedThisTurn, rid] }) } : {}),
          });
        }
      });
    }
  }
  // Dredge (702.52a) : tant que la bibliothèque a au moins N cartes, une carte du cimetière à Dredge N peut remplacer la pioche (facultatif ; sans réponse, on pioche).
  for (const id of player.zones.graveyard) {
    const n = dredgeOf(g, g.cards[id]!);
    if (!n || player.zones.library.length < n) continue;
    const rid = `dredge:${id}`;
    if (stolen.has(rid)) continue;
    const name = cardName(g, g.cards[id]!);
    if (askReplacementChoice(player.id, `Dredge ${n} : ${name} revient en main à la place de la pioche (meuler ${n} carte${n > 1 ? "s" : ""}) ?`, [{ id: "yes", label: "Oui (dredge)" }, { id: "no", label: "Piocher normalement" }], "no") !== "yes") continue;
    sourceNames.set(rid, name);
    effects.push({ id: rid, label: `${name} : dredge ${n}`, applies: (e) => e.result === "draw", apply: () => ({ result: "replaced", then: { dredge: { cardId: id, n } } }) });
  }
  // « The next time you would draw a card this turn, … instead » (Words of Worship, Words of Wilding) : consommé par la pioche qu'il remplace.
  for (const shield of g.drawShields ?? []) {
    if (shield.playerId !== player.id) continue;
    const rid = `drawShield:${shield.id}`;
    sourceNames.set(rid, shield.sourceName);
    effects.push({
      id: rid,
      label: `${shield.sourceName} : ${shield.label}`,
      applies: (e) => e.result === "draw",
      apply: () => ({ result: "replaced", then: { shield } }),
      commit: () => void g.drawShields?.splice(g.drawShields.indexOf(shield), 1),
    });
  }
  if (effects.length === 0) return { result: "draw" };
  const rank = { win: -2, replaced: -1, draw: 0, skip: 1 };
  const out = resolveReplacements<DrawEvent>({ result: "draw" }, effects, { score: (e) => rank[e.result], chooser: { playerId: player.id, what: `Pioche de ${player.name}` } });
  const rid = out.applied.at(-1);
  return out.event.result === "replaced" && rid ? { ...out.event, rid, sourceName: sourceNames.get(rid) ?? "" } : out.event;
}


/**
 * 401.4 hors de la pile (pendant un remplacement) : le joueur range des cartes une place après l'autre, de la plus haute à la plus basse.
 * Des cartes toutes du même nom n'appellent pas de question.
 */
export function askOrderByChoice(g: GameState, playerId: PlayerId, ids: CardInstanceId[], what: string): CardInstanceId[] {
  const left = [...ids];
  const out: CardInstanceId[] = [];
  while (left.length > 1 && new Set(left.map((id) => cardName(g, g.cards[id]!))).size > 1) {
    const options = left.map((id) => ({ id, label: cardName(g, g.cards[id]!) }));
    const pick = askReplacementChoice(playerId, `${what} : choisis la carte la plus haute parmi celles qui restent (place ${out.length + 1} sur ${ids.length})`, options, left[0]!);
    out.push(pick);
    left.splice(left.indexOf(pick), 1);
  }
  return [...out, ...left];
}


/** « in a random order » (401.4 ne s'applique pas) : l'ordre est tiré au sort. */
function auHasard(g: GameState, ids: CardInstanceId[]): CardInstanceId[] {
  const out = [...ids];
  shuffleZone(g, out);
  return out;
}

/** 614.11a : le remplacement d'une pioche est exécuté entièrement avant de reprendre la suite des pioches. */
function runDrawReplacement(g: GameState, player: PlayerState, rep: DrawEvent, stolen: Set<string>): void {
  const then = { ...rep.then!, rid: rep.rid!, sourceName: rep.sourceName! };
  if (then.shield) {
    log(g, null, `${then.sourceName} : ${player.name} ne pioche pas, ${then.shield.label} à la place.`);
    const base = g.cards[then.shield.source.instanceId] ?? then.shield.source;
    const { shield } = then;
    // Words of War : les cibles choisies à l'activation, si elles sont encore là (608.2b).
    const targets = shield.targets ?? [];
    executerRemplacement(g, base, shield.controllerId, shield.effects, { playerId: player.id, targets, legal: targets.map((t) => (t.kind === "player" ? !!g.players[t.id] && !g.players[t.id]!.hasConceded : g.cards[t.id]?.zone === "battlefield")) });
    return;
  }
  if (then.effets) {
    const source = g.cards[then.effets.sourceId];
    if (!source) return;
    log(g, null, `${then.sourceName} : ${player.name} ne pioche pas, l'effet s'applique à la place.`);
    sansCesPioches([...stolen, then.rid], () => executerRemplacement(g, source, then.effets!.parControleur ? source.controllerId : player.id, then.effets!.liste, { playerId: player.id }));
    return;
  }
  if (then.dredge) {
    const c = g.cards[then.dredge.cardId];
    if (c && c.zone === "graveyard" && player.zones.library.length >= then.dredge.n) {
      for (let i = 0; i < then.dredge.n; i++) millTop(g, player);
      const back = moveCardTo(g, c.instanceId, "hand", "top");
      log(g, null, `${player.name} meule ${plural(then.dredge.n, "carte")} et reprend ${cardName(g, back)} en main (dredge ${then.dredge.n}) à la place de sa pioche.`);
    }
    return;
  }
  if (then.draw) {
    log(g, null, `${then.sourceName} : ${player.name} pioche ${plural(then.draw, "carte")} à la place.`);
    drawCards(g, player, then.draw, new Set([...stolen, then.rid]));
  }
  if (then.loseLife) changeLife(g, player.id, -then.loseLife);
  if (then.reveal) {
    // Abundance : on révèle jusqu'à une carte du genre choisi ; elle va en main (ce n'est pas une pioche), les autres au-dessous de la bibliothèque.
    // « in any order » (401.4) : le joueur range les cartes révélées, une question par place (de la plus haute à la plus basse).
    const revealed: string[] = [];
    let found: string | undefined;
    for (const id of [...player.zones.library]) {
      const c = g.cards[id]!;
      addRevealed(g, c, g.turnOrder);
      const typeLine = g.cardData[c.cardId]?.faces?.[0]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? "";
      if (/\bLand\b/.test(typeLine) === (then.reveal === "land")) {
        found = id;
        break;
      }
      revealed.push(id);
    }
    const names = revealed.map((id) => cardName(g, g.cards[id]!));
    if (found) moveCardTo(g, found, "hand", "top");
    for (const id of then.hasard ? auHasard(g, revealed) : askOrderByChoice(g, player.id, revealed, `${then.sourceName} : cartes révélées au-dessous de la bibliothèque`)) moveCardTo(g, id, "library", "bottom");
    log(g, null, `${then.sourceName} : au lieu de piocher, ${player.name} révèle ${[...names, ...(found ? [cardName(g, g.cards[found]!)] : [])].join(", ") || "aucune carte"}${found ? ` et met ${cardName(g, g.cards[found]!)} dans sa main` : ""} (${then.reveal === "land" ? "terrain" : "non-terrain"} choisi)${revealed.length > 0 ? ", les autres vont au-dessous de sa bibliothèque" : ""}.`);
  }
  if (then.counter) {
    const c = g.cards[then.counter.cardId];
    log(g, null, `${then.sourceName} : ${player.name} ne pioche pas.`);
    if (c && c.zone === "battlefield") addCounters(g, c, then.counter.kind, 1);
  }
}


export function drawCards(g: GameState, player: PlayerState, count: number, stolen: Set<string> = new Set()): void {
  // Alms Collector, Quantum Riddler : le nombre de cartes de l'instruction entière est remplacé avant la première pioche (121.2a, 614.11).
  const lots = count > 0 ? statiquesActifs(g, undefined, "lotDePioches").filter((a) => !stolen.has(a.id) && !V.piochesRemplacees?.has(a.id) && replaceWhoMatches(g, a.s.qui, a.controllerId, player.id)) : [];
  if (lots.length > 0) {
    type Lot = { n: number; chacun?: PlayerId };
    const { event, applied } = resolveReplacements<Lot>({ n: count }, lots.map((a): Replacement<Lot> => ({ id: a.id, label: `${a.nom} : ${a.s.op === "uneDePlus" ? "une carte de plus" : "une carte chacun à la place"}`, applies: (e) => e.n >= a.s.min && !e.chacun, apply: (e) => (a.s.op === "uneDePlus" ? { n: e.n + 1 } : { n: 1, chacun: a.controllerId }) })), { score: (e) => -e.n, chooser: { playerId: player.id, what: `Pioche de ${player.name}` } });
    stolen = new Set([...stolen, ...applied]);
    count = event.n;
    if (event.chacun) {
      log(g, null, `${player.name} et ${g.players[event.chacun]!.name} piochent chacun une carte à la place.`);
      drawCards(g, g.players[event.chacun]!, 1, stolen);
    }
  }
  const library = player.zones.library;
  let drawn = 0;
  let empty = false;
  for (let i = 0; i < count; i++) {
    if (player.hasConceded) break;
    // Narset, Parter of Veils : au-delà de la première carte du tour, la pioche n'a pas lieu (et ne peut donc pas être remplacée).
    if ((player.drawsThisTurn?.turn === g.turn.number ? player.drawsThisTurn.count : 0) >= 1 && drawsLimitedToOne(g, player.id)) {
      log(g, null, `${player.name} ne peut pas piocher plus d'une carte ce tour.`);
      break;
    }
    const rep = drawReplacement(g, player, stolen);
    if (rep.result === "win") {
      const losers = gameLosers(g, opponentsOf(g, player.id), player);
      if (losers.length === 0) continue;
      for (const p of losers) p.lostReason = `${player.name} gagne avec ${rep.via}`;
      logGameEnd(g, `${player.name} gagne la partie grâce à ${rep.via} !`);
      leaveGame(g, losers);
      break;
    }
    if (rep.result === "replaced") {
      runDrawReplacement(g, player, rep, stolen);
      continue;
    }
    if (rep.result === "skip" && !rep.thief) {
      log(g, null, `${rep.via} : ${player.name} passe une pioche.`);
      continue;
    }
    if (rep.result === "skip" && rep.thief) {
      log(g, null, `${player.name} ne pioche pas : ${g.players[rep.thief]!.name} pioche à sa place.`);
      drawCards(g, g.players[rep.thief]!, 1, new Set([...stolen, rep.via!]));
      continue;
    }
    if (library.length === 0) {
      empty = true;
      continue;
    }
    drawn++;
    // River Song : « You draw cards from the bottom of your library rather than the top ».
    const fromBottom = player.zones.battlefield.some((id) => staticsOfKind(g, g.cards[id]!, "drawFromBottom").length > 0);
    const drawnId = fromBottom ? library[library.length - 1]! : library[0]!;
    moveCardTo(g, drawnId, "hand", "top");
    const before = player.drawsThisTurn?.turn === g.turn.number ? player.drawsThisTurn.count : 0;
    player.drawsThisTurn = { turn: g.turn.number, count: before + 1 };
    if (!player.drawTurns?.includes(g.turn.number)) player.drawTurns = [...(player.drawTurns ?? []), g.turn.number].slice(-2);
    player.drawnThisTurn = { turn: g.turn.number, ids: [...(player.drawnThisTurn?.turn === g.turn.number ? player.drawnThisTurn.ids : []), drawnId] };
    // Orcish Bowmasters : combientième carte piochée pendant l'étape de pioche de ce tour.
    const inStep = g.turn.step === "draw" ? (player.drawStepDraws?.turn === g.turn.number ? player.drawStepDraws.count : 0) + 1 : 0;
    if (inStep > 0) player.drawStepDraws = { turn: g.turn.number, count: inStep };
    emit(g, { type: "draw", playerId: player.id, nth: before + 1, ...(inStep > 0 ? { drawStepNth: inStep } : {}) });
    if (before === 0) revelerPremiere(g, player, drawnId);
    // Miracle (702.94a) : la première carte piochée du tour peut être révélée (choix caché du joueur, action « revealMiracle »).
    if (before === 0 && miracleCostFor(g, g.cards[drawnId]!)) player.miracleOffer = { cardId: drawnId, turn: g.turn.number };
  }
  // « pioche X cartes » avec X = 0 (Zedruu sans permanent donné) : « ne pioche aucune carte » plutôt que « pioche 0 carte ».
  if (drawn > 0 || empty || count === 0) log(g, player.id, drawn === 0 ? `${player.name} ne pioche aucune carte.` : `${player.name} pioche ${plural(drawn, "carte")}.`);
  if (empty) {
    player.drewFromEmpty = true;
    log(g, player.id, `${player.name} tente de piocher dans une bibliothèque vide.`);
  }
}


export function activeNames(g: GameState): string {
  const active = g.settings.sharedTurns ? teamOf(g, g.turn.activePlayerId) : [g.turn.activePlayerId];
  return names(active.map((id) => g.players[id]!).filter((p) => !p.hasConceded));
}


/** Primitive Etchings, Keranos, Inquisitor Eisenhorn : la première carte piochée du tour est révélée ; chaque source révèle pour elle-même (« this way »). */
function revelerPremiere(g: GameState, player: PlayerState, cardId: CardInstanceId): void {
  for (const id of player.zones.battlefield) {
    const source = g.cards[id]!;
    for (const s of staticsOfKind(g, source, "revelePremiere")) {
      if (s.kind !== "revelePremiere" || (s.tonTour && !isActivePlayer(g, player.id))) continue;
      const nom = cardName(g, g.cards[cardId]!);
      if (s.facultatif && askReplacementChoice(player.id, `${cardName(g, source)} : révéler ${nom}, première carte piochée ce tour ?`, [{ id: "yes", label: "Révéler" }, { id: "no", label: "Ne pas révéler" }], "yes") !== "yes") continue;
      announceReveal(g, player.id, [cardId]);
      log(g, null, `${player.name} révèle ${nom}, première carte piochée ce tour (${cardName(g, source)}).`);
      emit(g, { type: "premiereRevelee", playerId: player.id, cardId, sourceId: id });
    }
  }
}


/** Le plan actif retourne au-dessous de la pioche de plans, et on révèle le suivant. */
/** Des dés viennent d'être lancés ensemble : un événement par dé (706.2) ; « one or more dice » ne regarde que le premier. */
export function annoncerDes(g: GameState, joueur: PlayerState, resultats: (number | undefined)[], naturels: number[] = [], faces?: number): void {
  const lus = resultats.filter((r): r is number => r !== undefined);
  if (resultats.length > 0) emit(g, { type: "action", action: "hasard", playerId: joueur.id });
  resultats.forEach((amount, rang) => {
    const n = (joueur.desDuTour?.turn === g.turn.number ? joueur.desDuTour.n : 0) + 1;
    joueur.desDuTour = { turn: g.turn.number, n };
    emit(g, { type: "diceRolled", playerId: joueur.id, ...(amount !== undefined ? { amount } : {}), rang, duTour: n, ...(lus.length > 0 ? { resultats: lus } : {}), ...(naturels[rang] !== undefined ? { naturel: naturels[rang], faces } : {}) });
  });
}

/** La carte de la pioche de plans est-elle un phénomène (312) ? */
export function estPhenomene(g: GameState, id: CardInstanceId): boolean {
  return /\bPhenomenon\b/.test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "");
}


export function planeswalk(g: GameState, actor: PlayerState): void {
  if (g.planarDeck.length + g.plane.length === 0) throw new ActionError("La pioche de plans est vide.");
  // Susan Foreman (614.1a) : au lieu de changer de plan, le joueur regarde les deux plans du dessus, en met un dessous et l'autre dessus, puis change de plan.
  const susan = actor.zones.battlefield.map((id) => g.cards[id]!).find((c) => staticsOfKind(g, c, "planeswalkLook").some((s) => s.kind === "planeswalkLook"));
  if (susan && g.planarDeck.length >= 2) {
    const [a, b] = [g.planarDeck[0]!, g.planarDeck[1]!];
    const keep = askReplacementChoice(actor.id, `${cardName(g, susan)} : quel plan mets-tu sur le dessus de la pioche de plans (l'autre va dessous) ?`, [a, b].map((id) => ({ id, label: cardName(g, g.cards[id]!) })), a, true);
    const bottom = keep === a ? b : a;
    g.planarDeck = [keep, ...g.planarDeck.filter((id) => id !== a && id !== b), bottom];
    log(g, actor.id, `${cardName(g, susan)} : ${actor.name} regarde les deux plans du dessus de la pioche de plans, en met un dessous et l'autre dessus.`);
  }
  for (const id of [...g.plane]) moveCardTo(g, id, "planarDeck", "bottom");
  // Le dessus a pu changer si la pioche ne contenait qu'un plan.
  const plane = moveCardTo(g, g.planarDeck[0]!, "plane", "top");
  // 704.6f : un phénomène ne reste pas ; sa capacité de rencontre n'est pas jouée par le moteur, on change donc de plan aussitôt.
  if (estPhenomene(g, plane.instanceId) && g.planarDeck.some((id) => !estPhenomene(g, id))) {
    log(g, actor.id, `${actor.name} rencontre le phénomène ${cardName(g, plane)}, puis change encore de plan (704.6f).`);
    planeswalk(g, actor);
    return;
  }
  log(g, actor.id, `${actor.name} se rend sur le plan ${cardName(g, plane)}.`);
}


/**
 * La « capacité de transplanation » (901.8) : « Whenever you roll the Planeswalker symbol on the planar die, planeswalk. » Elle n'a pas de
 * source et passe par la pile (901.9c) ; le plan face visible n'en donne que l'image.
 */
export function declencherTransplanation(g: GameState, actor: PlayerState): void {
  const plan = g.plane[0] ? g.cards[g.plane[0]] : undefined;
  if (!plan) return;
  const trigger = newInstance(g, plan.cardId, actor.id, "stack");
  trigger.revealedTo = [...g.turnOrder];
  trigger.ability = { sourceId: plan.instanceId, sourceName: "Transplanation", text: "Whenever you roll the Planeswalker symbol on the planar die, planeswalk.", index: -1, faceIndex: 0, reflexive: { targets: [], effects: [{ type: "changerDePlan" }], unknown: [] } };
  g.stack.push(trigger.instanceId);
  log(g, actor.id, `La capacité de transplanation se déclenche : ${actor.name} changera de plan à sa résolution.`);
}


export function names(players: PlayerState[]): string {
  const list = players.map((p) => p.name);
  return list.length <= 1 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} et ${list.at(-1)}`;
}


/** Nom public d'un permanent face cachée (708.2 : il n'a pas de nom ; seul son contrôleur connaît la face, 708.5-708.6). */
const FACE_DOWN_PERMANENT_NAME = "une créature face cachée";
/** Nom public d'un sort face cachée sur la pile (morph, déguisement : 708.4). */
const FACE_DOWN_SPELL_NAME = "un sort face cachée";

/**
 * Le nom d'une carte tel que tous les joueurs le voient (journal, libellés de choix, messages envoyés à chaque client).
 * Un permanent ou un sort face cachée n'a pas de nom (708.2) : « une créature face cachée », sauf s'il a été révélé à tous.
 */
export function cardName(g: GameState, card: CardInstance): string {
  if (card.faceDown && (card.zone === "battlefield" || card.zone === "stack") && !g.turnOrder.every((p) => card.revealedTo.includes(p))) {
    return card.zone === "stack" ? FACE_DOWN_SPELL_NAME : FACE_DOWN_PERMANENT_NAME;
  }
  return trueCardName(g, card);
}

/** Le vrai nom de la carte, même face cachée : seulement pour un texte privé (choix secret de son contrôleur) ou un calcul. */
export function trueCardName(g: GameState, card: CardInstance): string {
  const data: CardData | undefined = g.cardData[card.cardId];
  if (!data) return "une carte";
  // Un effet qui donne un nom (Witness Protection) joue dans les couches.
  if (card.zone === "battlefield" && !card.faceDown) {
    const named = characteristicsBeforePT(g, card).name;
    if (named) return named;
  }
  return data.faces?.[card.faceIndex]?.name ?? data.name;
}


export function log(g: GameState, actorId: PlayerId | null, message: string, aim?: LogEntry["aim"]): void {
  // La partie est finie (104.1) : ce qui se passe encore dans la même action (exils de 800.4a, déclencheurs, étapes) n'est plus écrit.
  if (g.log[g.log.length - 1]?.final) return;
  // Le nom public d'un objet face cachée commence par un article : « d'une », et une majuscule en tête de phrase.
  if (message.includes(" face cachée")) {
    message = message
      .replace(/\bde (une créature|un sort) face cachée/g, "d'$1 face cachée")
      .replace(/(^|[.!?]\s+)(une créature|un sort) face cachée/g, (_, head: string, what: string) => `${head}${what.charAt(0).toUpperCase()}${what.slice(1)} face cachée`);
  }
  const seq = (g.log[g.log.length - 1]?.seq ?? 0) + 1;
  g.log.push(aim ? { seq, actorId, message, aim } : { seq, actorId, message });
}


/** Annonce la fin de la partie : dernière ligne du journal (une seconde annonce, celle de `leaveGame` après une victoire alternative, est tue). */
export function logGameEnd(g: GameState, message: string): void {
  const before = g.log.length;
  log(g, null, message);
  if (g.log.length > before) g.log[g.log.length - 1]!.final = true;
}


export function assertCount(count: number): void {
  if (!Number.isInteger(count) || count < 1 || count > 200) {
    throw new ActionError("Nombre de cartes invalide.");
  }
}


/** « de Bruno », « d'Alice ». */
export function deName(name: string): string {
  return /^[aeiouyhàâéèêëîïôöûüæœ]/i.test(name) ? `d'${name}` : `de ${name}`;
}


export function plural(n: number, singular: string, pluralForm = `${singular}s`): string {
  return `${n} ${n > 1 ? pluralForm : singular}`;
}


const ZONE_NAMES: Record<Zone, { from: string; to: string }> = {
  library: { from: "de la bibliothèque", to: "dans la bibliothèque" },
  hand: { from: "de la main", to: "en main" },
  battlefield: { from: "du champ de bataille", to: "sur le champ de bataille" },
  graveyard: { from: "du cimetière", to: "au cimetière" },
  exile: { from: "de l'exil", to: "en exil" },
  command: { from: "de la zone de commandement", to: "dans la zone de commandement" },
  stack: { from: "de la pile", to: "sur la pile" },
  schemes: { from: "de la pioche de machinations", to: "dans la pioche de machinations" },
  planarDeck: { from: "de la pioche de plans", to: "dans la pioche de plans" },
  plane: { from: "du plan actif", to: "sur le plan actif" },
  phasedOut: { from: "de la zone hors phase", to: "hors phase" },
};


export function zoneFrom(zone: Zone): string {
  return ZONE_NAMES[zone].from;
}


export function zoneTo(zone: Zone): string {
  return ZONE_NAMES[zone].to;
}


/**
 * « Defending player » d'une capacité : celui qu'attaque la source, sinon celui
 * d'un autre attaquant du joueur, sinon son seul adversaire. `undefined` hors combat.
 */
export function defendingPlayerOf(g: GameState, source: CardInstance | undefined, playerId: PlayerId): PlayerId | undefined {
  const parLaSource = joueurDefenseur(g, source);
  if (parLaSource) return parLaSource;
  if (!g.combat) return undefined;
  const other = Object.entries(g.combat.attackers).find(([id]) => g.cards[id]?.controllerId === playerId)?.[1];
  if (other) return other;
  const opponents = opponentsOf(g, playerId);
  return opponents.length === 1 ? opponents[0]!.id : undefined;
}


/** Ce qu'une créature peut attaquer : `id` est le joueur ou le permanent, `joueur` celui qui le défend (508.1b). */
interface Attaquable { id: string; joueur: PlayerId; label: string }

/** Les adversaires de `playerId`, les planeswalkers qu'ils contrôlent et les batailles qu'ils protègent (508.1b, 508.4). */
export function attaquables(g: GameState, playerId: PlayerId): Attaquable[] {
  const surLeChamp = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield).map((id) => g.cards[id]!);
  const planeswalkers = surLeChamp.filter((k) => /\bPlaneswalker\b/.test(currentTypeLine(g, k)));
  const batailles = surLeChamp.filter((k) => k.protectorId && /\bBattle\b/.test(currentTypeLine(g, k)));
  return opponentsOf(g, playerId).flatMap((p) => [
    { id: p.id, joueur: p.id, label: p.name },
    ...planeswalkers.filter((k) => k.controllerId === p.id).map((k) => ({ id: k.instanceId, joueur: p.id, label: `${cardName(g, k)} (${p.name})` })),
    ...batailles.filter((k) => k.protectorId === p.id).map((k) => ({ id: k.instanceId, joueur: p.id, label: `${cardName(g, k)} (défendue par ${p.name})` })),
  ]);
}

/** Note ce qu'attaque cette créature : `attackers` désigne toujours un joueur, le permanent attaqué va dans `attackTargets`. */
export function noterAttaque(g: GameState, id: CardInstanceId, choix: Pick<Attaquable, "id" | "joueur">): void {
  if (!g.combat) return;
  g.combat.attackers[id] = choix.joueur;
  delete g.combat.attackTargets?.[id];
  if (choix.id !== choix.joueur) (g.combat.attackTargets ??= {})[id] = choix.id;
}

/**
 * Une créature arrive attaquante (508.4) sans avoir été déclarée : son contrôleur choisit le joueur, le planeswalker ou la
 * bataille qu'elle attaque, sauf ce que l'effet précise (`joueur` : « attacking that player » ; `ouPlaneswalker` : « … or a
 * planeswalker they control »). Proposé par défaut : ce qu'attaque la source (Kari Zev), sinon un autre attaquant du joueur.
 * Un seul choix possible : pas de question. Faux si elle n'attaque pas : hors combat, pas une créature (506.3a), créature
 * et bataille (506.3f), contrôleur qui n'est pas un joueur attaquant (506.3b), joueur parti (508.4a).
 */
export function arriverAttaquante(g: GameState, entree: CardInstance, sourceId?: CardInstanceId, precise: { joueur?: PlayerId; ouPlaneswalker?: boolean } = {}): boolean {
  if (!g.combat || entree.zone !== "battlefield" || !isCreature(g, entree) || !isActivePlayer(g, entree.controllerId)) return false;
  if (/\bBattle\b/.test(currentTypeLine(g, entree))) return false;
  const { attackers, attackTargets } = g.combat;
  const options = attaquables(g, entree.controllerId).filter((o) => {
    if (precise.joueur === undefined) return true;
    if (o.joueur !== precise.joueur) return false;
    return o.id === o.joueur || (!!precise.ouPlaneswalker && /\bPlaneswalker\b/.test(currentTypeLine(g, g.cards[o.id]!)));
  });
  if (options.length === 0) return false;
  const vise = (id: CardInstanceId | undefined): string | undefined => (id ? (attackTargets?.[id] ?? attackers[id]) : undefined);
  const autre = Object.keys(attackers).find((id) => g.cards[id]?.controllerId === entree.controllerId);
  const conseil = [vise(sourceId), vise(autre)].find((x) => x && options.some((o) => o.id === x)) ?? options[0]!.id;
  const pris = options.length === 1 ? options[0]!.id : askReplacementChoice(
    entree.controllerId,
    `${cardName(g, entree)} : qui attaque-t-elle ?`,
    options.map((o) => ({ id: o.id, ...(o.id !== o.joueur ? { cardId: o.id } : {}), label: o.label })),
    conseil,
  );
  noterAttaque(g, entree.instanceId, options.find((o) => o.id === pris) ?? options[0]!);
  return true;
}


/** Les jetons qu'un joueur va créer, avant les remplacements de `tokenReplacement`. */
interface TokenOriginal {
  /** Ce sont des jetons de créature (Divine Visitation ne remplace que ceux-là). */
  creature: boolean;
  /** Ce sont des jetons d'artefact (Draconic Visitor). */
  artifact?: boolean;
  /** Leurs sous-types (Fisher's Talent : « a Fish token »). */
  sousTypes?: string[];
  /** Ce qui serait créé, pour la question posée au joueur (« 2 jetons Trésor », « un jeton copie de Ours »). */
  label: string;
  /** Les jetons d'origine valent mieux qu'un 2/2 (copie, grosse créature) : option conseillée aux bots. */
  valuable?: boolean;
}

/** Les sous-types d'un jeton décrit, ou d'un jeton dont les données sont déjà connues (copie). */
export function sousTypesDuJeton(g: GameState, t: TokenSpec): string[] {
  const d = t.dataId ? g.cardData[t.dataId] : undefined;
  if (d) return sousTypesImprimes(d.faces?.[0]?.typeLine ?? d.typeLine, d.faces?.[0]?.oracleText ?? d.oracleText);
  return t.keywords.some((k) => /^changeling$/i.test(k)) ? [...t.subtypes, TOUS_TYPES] : t.subtypes;
}
/** Changelin (702.73a) : tous les types de créature. */
const TOUS_TYPES = "*";
function sousTypesImprimes(ligne: string, texte: string | undefined): string[] {
  return [...(ligne.split("—")[1] ?? "").trim().split(/\s+/).filter(Boolean), ...(/^Changeling\b/im.test(texte ?? "") ? [TOUS_TYPES] : [])];
}

/** « Chat 2/2 vert avec célérité » : un jeton décrit en français pour une question au joueur. */
function tokenLabel(t: TokenSpec): string {
  if (t.dataId) return `${t.name}${t.notCreature ? "" : ` ${t.power}/${t.toughness}`}`;
  const kw = t.keywords.map((k) => (KEYWORD_HELP[k.toLowerCase()]?.name ?? k).toLowerCase());
  return `${t.subtypes.join(" ") || "Créature"} ${t.power}/${t.toughness}${kw.length > 0 ? ` avec ${kw.join(" et ")}` : ""}`;
}

/**
 * Le jeton qui remplace ceux que ce joueur va créer (614.1a), `undefined` s'ils restent tels quels. Effets lus :
 * Divine Visitation (« that many 4/4 … Angel creature tokens … are created instead », jetons de créature seulement) et
 * Jinnie Fay, Jetmir's Second (« you may instead create that many 2/2 … Cat … or that many 3/1 … Dog … », tous les jetons, facultatif :
 * le joueur choisit, une fois par création). Chaque effet ne s'applique qu'une fois (614.5) ; plusieurs : le joueur choisit l'ordre (616.1),
 * et un effet devenu applicable s'applique ensuite (616.1f : un Trésor remplacé par un Chat devient un jeton de créature pour Divine Visitation).
 * À n'appeler que si au moins un jeton est vraiment créé (la question n'a pas lieu d'être sinon).
 */
export function tokenReplacement(g: GameState, playerId: PlayerId, original: TokenOriginal = { creature: true, label: "des jetons" }): TokenSpec | undefined {
  playerId = V.jetonsPour?.[playerId] ?? playerId;
  type TokenEvent = { token: TokenSpec | undefined };
  /** Fisher's Talent : les jetons sont-ils de ce sous-type (Changelin : tous les types de créature, 702.73a) ? */
  const estUn = (e: TokenEvent, sousType: string): boolean => {
    const types = e.token ? sousTypesDuJeton(g, e.token) : (original.sousTypes ?? []);
    return types.includes(sousType) || types.includes(TOUS_TYPES);
  };
  const isCreatureToken = (e: TokenEvent) => (e.token ? !e.token.notCreature : original.creature);
  const effects: Replacement<TokenEvent>[] = [];
  const isArtifactToken = (e: TokenEvent) => (e.token ? e.token.artifact : !!original.artifact);
  for (const { s, id, nom, source } of statiquesActifs(g, playerId, "tokenReplace", "tokenSubstitute")) {
      if (s.kind === "tokenReplace") {
        const t = parseToken(s.token);
        if (t) effects.push({ id, label: s.token, applies: s.of === "any" ? () => true : s.of === "sousType" ? (e) => estUn(e, s.sousType!) : s.of === "artifact" ? isArtifactToken : isCreatureToken, apply: () => ({ token: t }) });
      } else {
        if (s.premiere && (!V.premiersJetons || (s.premiere === "tonTour" && g.turn.activePlayerId !== playerId))) continue;
        const copies = s.copie === "hote" ? [source.attachedTo].map((x) => (x ? g.cards[x] : undefined)).filter((x): x is CardInstance => x?.zone === "battlefield") : s.copie ? battlefield(g).filter((x) => x.instanceId !== source.instanceId && isCreature(g, x)) : [];
        const specs = [...s.tokens.map((txt) => parseToken(txt)).filter((t): t is TokenSpec => !!t), ...(s.nomme ? [jetonDecrit(g, donneesJetonNomme(g, s.nomme))] : []), ...copies.map((x) => jetonDecrit(g, unifaceCopie(g, x)))];
        if (specs.length === 0) continue;
        const demander = () => askReplacementChoice(
          playerId,
          `${nom} : créer ${original.label}, ou à la place autant de jetons d'un autre genre ?`,
          [{ id: "keep", label: `Garder : ${original.label}` }, ...specs.map((t, k) => ({ id: `t${k}`, label: `À la place : ${tokenLabel(t)}` }))],
          original.valuable ? "keep" : "t0",
        );
        // Esix, Moonlit Meditation : un effet qui crée plusieurs sortes de jetons ne pose la question qu'une fois (614.5).
        const answer = s.premiere ? reponseUnique(g, `jetons:${id}`, demander) : demander();
        const k = /^t(\d+)$/.exec(answer);
        const chosen = k ? specs[Number(k[1])] : undefined;
        if (chosen) effects.push({ id, label: `${nom} : ${tokenLabel(chosen)}`, applies: () => true, apply: () => ({ token: chosen }) });
      }
  }
  if (effects.length === 0) return undefined;
  return resolveReplacements<TokenEvent>({ token: undefined }, effects, { chooser: { playerId, what: "Création de jetons" } }).event.token;
}

/** Un jeton déjà décrit dans `g.cardData` (copie, jeton prédéfini), sous la forme attendue par les remplacements de jetons. */
function jetonDecrit(g: GameState, dataId: string): TokenSpec {
  const d = g.cardData[dataId]!;
  const face = d.faces?.[0] ?? d;
  return { power: face.power ?? "", toughness: face.toughness ?? "", colors: d.colors ?? [], subtypes: [], keywords: [], artifact: /\bArtifact\b/.test(face.typeLine), ...(/\bCreature\b/.test(face.typeLine) ? {} : { notCreature: true }), name: face.name, dataId };
}

/** Les valeurs copiables de ce permanent (707.2), réduites à sa face visible quand ce n'est pas la première. */
function unifaceCopie(g: GameState, card: CardInstance): string {
  const v = copiable(g, card);
  return v.faceIndex === 0 ? v.dataId : copyDataWith(g, v.dataId, v.faceIndex, {});
}

/** Les données de carte d'un jeton décrit par `TokenSpec` (enregistrées une fois) ; `x` : la valeur de X d'un jeton X/X. */
export function registerTokenData(g: GameState, token: TokenSpec, x = 0): { id: string; name: string; power: string; toughness: string } {
  if (token.dataId) return { id: token.dataId, name: token.name!, power: token.power, toughness: token.toughness };
  const power = token.power === "X" ? String(x) : token.power;
  const toughness = token.toughness === "X" ? String(x) : token.toughness;
  const kind = token.subtypes.join(" ") || "Créature";
  const name = token.name ?? kind;
  const id = `token:${power}/${toughness}:${token.colors.join("")}:${name}:${token.keywords.join(",")}${token.abilities ? `:${token.abilities.join("|")}` : ""}:${token.artifact ? "a" : ""}${token.planeswalker ? "p" : ""}${token.enchantment ? "e" : ""}${token.land ? "L" : ""}${token.legendary ? ":l" : ""}${token.notCreature ? ":nc" : ""}`;
  g.cardData[id] ??= {
    id,
    oracleId: id,
    name,
    manaCost: "",
    manaValue: 0,
    typeLine: `${token.legendary ? "Legendary " : ""}Token ${token.artifact ? "Artifact " : ""}${token.enchantment ? "Enchantment " : ""}${token.land ? "Land " : ""}${token.planeswalker ? "Planeswalker " : ""}${token.notCreature ? "" : "Creature "}— ${kind}`,
    ...(token.planeswalker ? { loyalty: "0" } : {}),
    // « this token » désigne le jeton lui-même : le nom le remplace, que les lecteurs de capacités réduisent à « ~ ».
    // « Crew N » est une capacité activée qui se lit seule sur sa ligne (702.122).
    oracleText: [token.keywords.filter((k) => !/^crew \d+$/i.test(k)).join(", "), ...token.keywords.filter((k) => /^crew \d+$/i.test(k)), ...(token.abilities ?? []).map((t) => t.replace(/\bthis token\b/gi, name))].filter(Boolean).join("\n"),
    colors: token.colors,
    colorIdentity: token.colors,
    keywords: token.keywords,
    power,
    toughness,
    commanderLegality: "legal",
    set: "tok",
    collectorNumber: "0",
  };
  return { id, name, power, toughness };
}

/**
 * Jetons prédéfinis, de terrain ou Rôles (`createNamedTokens`…) : si un effet les remplace par d'autres jetons (Jinnie Fay), crée ceux-ci
 * (`n`, déjà multiplié par les doublements) et rend vrai ; l'appelant ne crée alors rien d'autre.
 */
export function createReplacedTokens(g: GameState, owner: PlayerState, n: number, tapped: boolean, original: TokenOriginal): boolean {
  if (n <= 0) return false;
  const token = tokenReplacement(g, owner.id, original);
  if (!token) return false;
  const data = registerTokenData(g, token);
  for (let i = 0; i < n; i++) {
    const instance = newInstance(g, data.id, owner.id, "battlefield");
    instance.isToken = true;
    instance.tapped = tapped;
    instance.summoningSick = true;
    owner.zones.battlefield.push(instance.instanceId);
    emitEnters(g, instance);
  }
  log(g, null, `${owner.name} crée ${n > 1 ? `${n} jetons` : "un jeton"} ${data.name}${data.power === "" ? "" : ` ${data.power}/${data.toughness}`} à la place.`);
  return true;
}

/** Un jeton copie (707.2) : les données du jeton qui le remplace (Jinnie Fay, Divine Visitation pour une copie de créature), sinon `undefined`. */
export function copyTokenReplacement(g: GameState, playerId: PlayerId, dataId: string): string | undefined {
  const data = g.cardData[dataId];
  const typeLine = data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "";
  const token = tokenReplacement(g, playerId, { creature: /\bCreature\b/.test(typeLine), artifact: /\bArtifact\b/.test(typeLine), sousTypes: sousTypesImprimes(typeLine, data?.faces?.[0]?.oracleText ?? data?.oracleText), label: `un jeton copie de ${data?.faces?.[0]?.name ?? data?.name ?? "la carte"}`, valuable: true });
  return token ? registerTokenData(g, token).id : undefined;
}


/** Le genre d'un jeton copie (707.2 : les valeurs copiables, exceptions comprises), pour Worldwalker Helm (« one or more artifact tokens »). */
export function copyTokenKind(g: GameState, dataId: string): { artifact: boolean; creature: boolean } {
  const data = g.cardData[dataId];
  const typeLine = data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "";
  return { artifact: /\bArtifact\b/.test(typeLine), creature: /\bCreature\b/.test(typeLine) };
}


/** Oreskos Explorer : le nombre de joueurs qui contrôlent plus de terrains que ce joueur. */
export function playersWithMoreLands(g: GameState, playerId: PlayerId, adversaires = false): number {
  const lands = (id: PlayerId) => g.players[id]!.zones.battlefield.filter((c) => /\bLand\b/.test(currentTypeLine(g, g.cards[c]!))).length;
  const mine = lands(playerId);
  return g.turnOrder.filter((id) => id !== playerId && !(adversaires && areTeammates(g, id, playerId)) && !g.players[id]!.hasConceded && lands(id) > mine).length;
}


/**
 * Un nombre évalué hors de l'exécution des effets : quand un choix du joueur ouvre la résolution (« search for up to X … », « draw X cards, then
 * discard … », « scry X »). `card` : l'objet qui se résout (sort, ou capacité avec sa source).
 */
export function drawFirstCount(g: GameState, controller: PlayerState, count: Amount, card: CardInstance): number {
  const ability = card.ability;
  const self = ability ? g.cards[ability.sourceId] : undefined;
  const source = { ...(self ?? card), controllerId: controller.id };
  const matching = (filter: Parameters<typeof matchesPermanent>[2], all: boolean) =>
    g.turnOrder
      .flatMap((id) => g.players[id]!.zones.battlefield)
      .map((id) => g.cards[id]!)
      .filter((c) => (all || c.controllerId === controller.id) && matchesPermanent(g, c, all ? filter : { ...filter, controller: "you" }, controller.id));
  const stats = (c: CardInstance, stat: "power" | "toughness") => (isCreature(g, c) ? Math.max(0, creatureStats(g, c)[stat]) : 0);
  return resolveAmount(count, card.xValue ?? 0, ability?.eventAmount ?? 0, {
    // Jaheira's Respite : « creatures attacking you » sont à l'adversaire.
    count: (filter, all) => matching(filter, all || !!filter.attackingYou || (filter.controller !== undefined && filter.controller !== "you")).length,
    hand: controller.zones.hand.length,
    quantity: (q) => {
      // Thassa's Oracle : « where X is your devotion to blue » (décompte de statique, avec la source pour son contrôleur) ; 107.1b : jamais négatif.
      if ("count" in q) return Math.max(0, countValue(g, q.count, source));
      if ("poisonDeLEvenement" in q) return ability?.eventPlayerId ? (g.players[ability.eventPlayerId]?.poison ?? 0) : 0;
      if ("playersMoreLands" in q) return playersWithMoreLands(g, controller.id, q.playersMoreLands === "opponents");
      if ("party" in q) return partySize(g, controller.id);
      if ("snowSpent" in q) return (card.snowSpentCast ?? "").length;
      if ("symbolsSpent" in q) return symbolesDepenses(card.manaSpentCast, q.symbolsSpent);
      if ("originSpent" in q) return card.originSpentCast?.[q.originSpent] ?? 0;
      if ("colorsSpent" in q) return (ability ? self : card)?.colorsSpent ?? 0;
      if ("manaSpentOnSource" in q) return ((ability ? self : undefined) ?? card).manaSpentCast?.length ?? 0;
      if ("sacrificed" in q) return Math.max(0, (ability?.sacrificedStats ?? card.sacrificedStats ?? self?.sacrificedStats)?.[q.sacrificed] ?? 0);
      if ("counters" in q) return (self?.zone !== "battlefield" && ability?.sourceCounters ? ability.sourceCounters : self?.counters)?.[q.counters] ?? 0;
      if ("greatest" in q) {
        const all = matching(q.filter, true);
        const stat = q.greatest;
        return Math.max(0, ...all.map((c) => (stat === "manaValue" ? (g.cardData[c.cardId]?.manaValue ?? 0) : stats(c, stat))));
      }
      // Spotter Thopter : « scry X, where X is its power » (608.2h : la dernière valeur connue s'il a quitté le champ de bataille).
      if ("stat" in q && (q.of === "self" || q.of === "event")) {
        const c = q.of === "self" ? self : ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        if (c?.zone === "battlefield") return stats(c, q.stat);
        return Math.max(0, (q.of === "self" || c === self ? ability?.sourceStats : ability?.eventStats)?.[q.stat] ?? 0);
      }
      return 0;
    },
  });
}


/** Une créature meurt : le tour de la dernière mort (« if a creature died this turn ») et la liste des morts de ce tour. */
export function noteDeath(g: GameState, controllerId: PlayerId, subtypes: string[], power: number, ownerId?: PlayerId, token?: boolean): void {
  g.creatureDiedTurn = g.turn.number;
  const list = g.deathsThisTurn?.turn === g.turn.number ? g.deathsThisTurn.list : [];
  g.deathsThisTurn = { turn: g.turn.number, list: [...list, { controllerId, subtypes, power, ...(ownerId && ownerId !== controllerId ? { ownerId } : {}), ...(token ? { token: true } : {}) }] };
}


/** 722.2 : la face « sort préparé » d'une carte de préparation (un permanent avec un éphémère ou un rituel incrusté, ni aventure ni présage). */
export function prepareSpellFace(data: CardData | undefined): number | null {
  const faces = data?.faces;
  if (!faces || faces.length !== 2) return null;
  if (RE_EPHEMERE_RITUEL.test(faces[0]!.typeLine) || !/^(?:Instant|Sorcery)$/.test(faces[1]!.typeLine.trim())) return null;
  return 1;
}


/** 722.3a, 722.3c : le permanent devient préparé et son contrôleur crée en exil une copie du sort préparé, qu'il peut lancer. */
export function prepare(g: GameState, card: CardInstance): boolean {
  const face = prepareSpellFace(g.cardData[card.cardId]);
  if (face === null || card.prepared || card.zone !== "battlefield") return false;
  const copy = newInstance(g, card.cardId, card.controllerId, "exile");
  copy.faceIndex = face;
  copy.isToken = true;
  copy.spellCopy = true;
  copy.prepareCopyOf = card.instanceId;
  copy.castPermission = { free: false, turn: g.turn.number, lasting: true, whileOnBattlefield: card.instanceId, castFace: face, reason: `${cardName(g, card)} préparé`, caster: card.controllerId };
  g.players[card.controllerId]!.zones.exile.push(copy.instanceId);
  card.prepared = copy.instanceId;
  log(g, null, `${cardName(g, card)} devient préparé : ${g.cardData[card.cardId]!.faces![face]!.name} peut être lancé.`);
  return true;
}


/** 722.3b : le permanent perd la désignation « préparé » ; la copie restée en exil cesse d'exister. */
export function unprepare(g: GameState, card: CardInstance): void {
  const copy = card.prepared ? g.cards[card.prepared] : undefined;
  delete card.prepared;
  if (!copy || copy.zone !== "exile") return;
  removeFromZone(g, copy);
  delete g.cards[copy.instanceId];
}


/**
 * Opal Palace, Study Hall : le mana dépensé pour lancer le commandant portait un effet.
 * « it enters with additional +1/+1 counters » : remplacement à son arrivée (614.1c) ; « When you spend this mana … scry X » :
 * capacité déclenchée, mise sur la pile au-dessus du sort (603.3). X : les lancements depuis la zone de commandement, celui-ci compris.
 */
/**
 * The Fourth Doctor, The Eighth Doctor : une permission « une fois par tour » de jouer depuis le dessus de la bibliothèque ou le cimetière
 * est consommée ; « When you do, create a Food token » (603.12, capacité réflexe mise sur la pile) ; « it gains "If this permanent would
 * leave the battlefield, exile it instead…" » (sur le sort, puis sur le permanent qu'il devient).
 */
/** Nashi : une carte du groupe « play one of those cards » vient d'être jouée : les autres cartes du groupe ne sont plus jouables. */
export function consumeOneOf(g: GameState, group: string | undefined, exceptId: CardInstanceId): void {
  if (!group) return;
  for (const c of Object.values(g.cards)) {
    if (c.instanceId !== exceptId && c.castPermission?.oneOf === group) delete editCardOf(g, c).castPermission;
  }
}

/** « If you cast a spell this way, … » : ce que la permission ajoute au sort (400.7a : le permanent qu'il devient l'a aussi). Les PV de Noctis se paient avec le coût (601.2f). */
function avecPermission(g: GameState, actor: PlayerState, sort: CardInstance, sourceId: CardInstanceId, quoi: AvecPermission): void {
  const data = g.cardData[sort.cardId];
  const typeLine = data?.faces?.[sort.faceIndex]?.typeLine ?? data?.typeLine ?? "";
  if (/\bLand\b/.test(typeLine)) return;
  const nom = g.cards[sourceId] ? cardName(g, g.cards[sourceId]!) : "";
  if (quoi.engage) sort.entersTappedOnce = true;
  if (quoi.marqueur && (quoi.marqueur !== "+1/+1" || /\bCreature\b/.test(typeLine))) sort.enterExtraCounters = [...(sort.enterExtraCounters ?? []), { kind: quoi.marqueur, n: 1 }];
  if (quoi.celerite && /\bCreature\b/.test(typeLine)) sort.enterHaste = true;
  if (quoi.capacite && new RegExp(`\\b${quoi.capacite.sousType}\\b`).test(typeLine)) {
    sort.graveyardGift = quoi.capacite.texte;
    log(g, actor.id, `${nom} : ${cardName(g, sort)} gagne une capacité.`);
  }
}

export function usePlayPermission(g: GameState, actor: PlayerState, played: CardInstance, top: ReturnType<typeof topPlayOption>, gy: ReturnType<typeof graveyardPlayOption>, exil = false): void {
  if (gy?.self && !top) return;
  if (gy?.duJoueur && !top) {
    const rang = (actor.sortsDuCimetiere ?? []).findIndex((p) => p.turn === g.turn.number && p.types.join() === gy.duJoueur!.join());
    const [prise] = rang >= 0 ? actor.sortsDuCimetiere!.splice(rang, 1) : [];
    log(g, actor.id, `${prise?.sourceName ?? "?"} : ${actor.name} lance ${cardName(g, played)} de son cimetière.`);
    return;
  }
  if (top?.avec && !top.onceSource) for (const { sourceId, quoi } of top.avec) avecPermission(g, actor, played, sourceId, quoi);
  if (!top && gy?.avec) avecPermission(g, actor, played, gy.sourceId, gy.avec);
  const sourceId = top?.onceSource ?? gy?.sourceId;
  let source = sourceId ? g.cards[sourceId] : undefined;
  if (!source) return;
  source = editCardOf(g, source);
  // Muldrotha : le type de permanent utilisé (au choix si la carte en a plusieurs) ; les autres types restent disponibles ce tour.
  if (!top && gy?.freeTypes) {
    const pick = gy.freeTypes.length === 1 ? gy.freeTypes[0]! : askReplacementChoice(actor.id, `${cardName(g, source)} : quel type de permanent ${cardName(g, played)} utilise-t-il ?`, gy.freeTypes.map((t) => ({ id: t, label: TYPE_FR[t.toLowerCase()] ?? t })), gy.freeTypes[0]!);
    const used = source.graveyardTypesUsed?.turn === g.turn.number ? source.graveyardTypesUsed.types : [];
    source.graveyardTypesUsed = { turn: g.turn.number, types: [...used, pick] };
    log(g, actor.id, `${cardName(g, source)} : ${actor.name} joue ${cardName(g, played)} de son cimetière (type ${pick}).`);
    return;
  }
  const sansLimite = !top && gy?.sansLimite;
  if (!top && gy?.sorte) source.sortesJouees = { turn: g.turn.number, sortes: [...(source.sortesJouees?.turn === g.turn.number ? source.sortesJouees.sortes : []), gy.sorte] };
  else if (!sansLimite) source.altGrantTurn = g.turn.number;
  const where = exil ? "exilée" : top ? "du dessus de sa bibliothèque" : played.ownerId !== actor.id ? `du cimetière de ${g.players[played.ownerId]!.name}` : "de son cimetière";
  log(g, actor.id, `${cardName(g, source)} : ${actor.name} joue ${cardName(g, played)} ${where}${sansLimite ? "" : " (une fois par tour)"}.`);
  if (gy?.exileIfLeaves) played.exileIfLeavesBattlefield = true;
  if (gy?.exileSpell) played.exileIfLeaves = true;
  if (gy?.gift) played.graveyardGift = gy.gift;
  if (!top && gy?.puisExiler) {
    poserReflexe(g, source, {
      sourceId: source.instanceId, sourceName: cardName(g, source), controllerId: source.controllerId, eventPlayerId: actor.id, sourceMoves: source.moves ?? 0,
      text: "When they do, exile the top card of their library.",
      effects: [{ type: "preconsLot5d", op: { op: "exilerSonDessus" } }],
    });
    log(g, source.controllerId, `${cardName(g, source)} se déclenche.`);
  }
  if (top?.whenYouDo) {
    const parsed = parseSpellEffects(top.whenYouDo, cardName(g, source));
    const trigger = newInstance(g, source.cardId, actor.id, "stack");
    trigger.faceIndex = source.faceIndex;
    trigger.ownerId = actor.id;
    trigger.revealedTo = [...g.turnOrder];
    trigger.ability = { sourceId: source.instanceId, sourceName: cardName(g, source), text: `When you do, ${top.whenYouDo.charAt(0).toLowerCase()}${top.whenYouDo.slice(1)}`, index: -1, faceIndex: source.faceIndex, reflexive: parsed };
    g.stack.push(trigger.instanceId);
    log(g, actor.id, `${cardName(g, source)} se déclenche.`);
  }
}


/** Sunken Palace : « When you spend this mana to cast a spell or activate an ability, copy that spell or ability » : déclenchée par le paiement, au-dessus de `paye`. */
export function copierLePaye(g: GameState, actor: PlayerState, paye: CardInstance, r: NonNullable<PlayerState["manaRiders"]>[number]): void {
  poserReflexe(g, g.cards[r.sourceId] ?? paye, {
    sourceId: r.sourceId, sourceName: r.sourceName, controllerId: actor.id, eventCardId: paye.instanceId,
    text: "When you spend this mana to cast a spell or activate an ability, copy that spell or ability. You may choose new targets for the copy.",
    effects: [{ type: "copySpell", newTargets: true }],
  });
  log(g, actor.id, `${r.sourceName} se déclenche.`);
}


export function applyCommanderManaRiders(g: GameState, actor: PlayerState, cast: CardInstance, riders: NonNullable<PlayerState["manaRiders"]>): void {
  const casts = actor.commanderCasts[cast.instanceId] ?? 0;
  const hasteLogged = new Set<string>();
  for (const r of riders) {
    if (r.rider === "copier") {
      copierLePaye(g, actor, cast, r);
      continue;
    }
    if (r.rider === "creatureHaste") {
      cast.enterHaste = true;
      // Plusieurs mana de la même source portent la même célérité : une seule ligne de journal par source.
      if (hasteLogged.has(r.sourceId)) continue;
      hasteLogged.add(r.sourceId);
      log(g, actor.id, `${r.sourceName} : ${cardName(g, cast)} aura la célérité jusqu'à la fin du tour à son arrivée.`);
      continue;
    }
    if (r.rider === "creatureCounter") {
      cast.enterExtraCounters = [...(cast.enterExtraCounters ?? []), { kind: "+1/+1", n: 1 }];
      log(g, actor.id, `${r.sourceName} : ${cardName(g, cast)} arrivera avec un marqueur +1/+1 de plus.`);
      continue;
    }
    if (r.rider === "commanderCounters") {
      if (casts > 0) cast.enterExtraCounters = [...(cast.enterExtraCounters ?? []), { kind: "+1/+1", n: casts }];
      log(g, actor.id, `${r.sourceName} : ${cardName(g, cast)} arrivera avec ${casts} marqueur${casts > 1 ? "s" : ""} +1/+1 de plus.`);
      continue;
    }
    const source = g.cards[r.sourceId] ?? cast;
    const trigger = newInstance(g, source.cardId, actor.id, "stack");
    trigger.faceIndex = source.faceIndex;
    trigger.ownerId = actor.id;
    trigger.revealedTo = [...g.turnOrder];
    trigger.ability = { sourceId: r.sourceId, sourceName: r.sourceName, text: "When you spend this mana to cast your commander, scry X.", index: -1, faceIndex: source.faceIndex, reflexive: { targets: [], effects: [{ type: "scry", count: casts }], unknown: [] } };
    g.stack.push(trigger.instanceId);
    log(g, actor.id, `${r.sourceName} se déclenche : ${actor.name} regarde ${casts === 1 ? "la carte" : `les ${casts} cartes`} du dessus de sa bibliothèque (regard ${casts}) à sa résolution.`);
  }
}

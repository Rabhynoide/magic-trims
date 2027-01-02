import { arriveEnsemble, reponseUnique } from "./lot-simultane.js";
import { estABascule } from "./card-faces.js";
import { remplacementsDeMarqueurs, statiquesActifs } from "./remplacements-actifs.js";
import { accorderSalles, isRoomData } from "./reducer-sorts.js";
import { editCardOf, liveCard } from "./etat-copie.js";
import { pairedPartner, playerCounterCount } from "./reducer-permanents.js";
import { classLevelText, renameSelf } from "./text.js";
import { parseToken, type AdditionalCost, type CopyExcept } from "./effects.js";
import { abilitiesOf, abilitiesOfCard, sagaChapters } from "./triggers.js";
import { flashbackCompose, graveyardCounterCost, staticConditionHolds, countersForbiddenOn, playersCantGetCounters, flashbackCost, grantedFlashbackCost, grantedRetrace, harmonizeCost, disturbCost, escapeGranted, escapeCost, staticsOf, staticsOfKind, aftermathFace } from "./statics.js";
import { KEYWORD_COUNTERS, nextTimestamp, withLayerScope } from "./layers.js";
import { resolveReplacements, type Replacement } from "./replacement.js";
import { colorsOf, isCreature } from "./combat.js";
import { type CardData, type CardInstance, type CardInstanceId, type GameState, type PlayerId, type PlayerState } from "./types.js";
import { returnFinishedSchemes } from "./reducer-machinations.js";
import { emblemExilePermissions, exileCounterPermissions, runPreventionFollowUps, startEngines } from "./reducer-joueurs.js";
import { atBottomRoom, cardName, completeDungeon, log } from "./reducer-divers.js";
import { createExtraTokens, opponentsOf } from "./reducer-degats.js";
import { giveControl, syncControl } from "./reducer-pile.js";
import { askCommanderZone, getCard, moveCardTo } from "./reducer-zones.js";
import { beneficiaireDesJetons, emit, shuffleLibrary } from "./reducer-instances.js";
import { scanStateBasedActions } from "./reducer-verification.js";
import { V } from "./reducer-variables.js";
import { poserCopiesChoisies } from "./copies-choisies.js";
import { currentTypeLine } from "./reducer-mana.js";
import { ActionError } from "./reducer-types.js";

export function checkStateBasedActionsInner(g: GameState): void {
  startEngines(g);
  emblemExilePermissions(g);
  exileCounterPermissions(g);
  // 704.5t : un donjon dont le marqueur est sur la dernière salle est terminé, une fois la capacité de cette salle partie de la pile.
  for (const p of Object.values(g.players)) {
    const d = p.dungeon;
    if (!d || !atBottomRoom(p)) continue;
    const pending = (g.events ?? []).some((e) => e.type === "roomEntered" && e.cardId === d.cardId) || g.stack.some((id) => g.cards[id]?.ability?.sourceId === d.cardId);
    if (!pending) completeDungeon(g, p);
  }
  // 704.6e (Archenemy) : une machination non « Ongoing » face visible retourne sous la pioche de machinations.
  returnFinishedSchemes(g);
  for (let guard = 0; guard < 20; guard++) {
    const before = g.log.length;
    // 704.3 : les actions d'état d'un même passage ont lieu en même temps (603.10a : départs simultanés).
    g.damageEventSeq = (g.damageEventSeq ?? 0) + 1;
    g.zoneBatch = g.damageEventSeq;
    syncControl(g);
    // 702.95e : l'appariement prend fin dès qu'une des deux créatures change de contrôleur, cesse d'être une créature ou part.
    for (const card of Object.values(g.cards)) {
      if (card.zone === "battlefield" && card.pairedWith && !pairedPartner(g, card)) delete editCardOf(g, card).pairedWith;
    }
    // Khârn the Betrayer : l'adversaire choisi pendant la prévention prend le contrôle.
    for (const card of Object.values(g.cards)) {
      if (!card.betrayedTo) continue;
      const to = card.betrayedTo;
      delete card.betrayedTo;
      if (card.zone === "battlefield" && g.players[to] && !g.players[to]!.hasConceded) giveControl(g, card, to);
    }
    // Zygon Infiltrator : la copie prend fin quand la créature copiée n'est plus engagée (ou plus sur le champ de bataille).
    for (let card of Object.values(g.cards)) {
      const w = card.copyWhileTapped;
      if (!w || card.zone !== "battlefield") continue;
      const of = g.cards[w.of];
      if (of && of.zone === "battlefield" && of.tapped) continue;
      const before = cardName(g, card);
      card = editCardOf(g, card);
      card.cardId = w.revert;
      delete card.copyWhileTapped;
      if (card.copyBaseId === card.cardId) delete card.copyBaseId;
      log(g, null, `${before} n'est plus une copie : ${cardName(g, card)}.`);
    }
    finirCopiesLiees(g);
    poserCopiesChoisies(g, (dataId, faceIndex) => copyDataWith(g, dataId, faceIndex, {}));
    // Weeping Angel : la créature dont les blessures ont été prévenues est mélangée dans la bibliothèque de son propriétaire.
    for (const card of Object.values(g.cards)) {
      if (!card.shuffleIntoLibrary) continue;
      delete card.shuffleIntoLibrary;
      if (card.zone !== "battlefield") continue;
      const owner = g.players[card.ownerId]!;
      const name = cardName(g, card);
      moveCardTo(g, card.instanceId, "library", "top");
      shuffleLibrary(g, owner);
      log(g, null, `${owner.name} mélange ${name} dans sa bibliothèque.`);
    }
    runPreventionFollowUps(g);
    // 704.3 : toutes les actions d'état applicables sont repérées sur le même état (une seule portée des couches), puis faites
    // ensemble : une créature qui meurt ne change pas ce que voient les autres vérifications du même passage (son effet
    // statique compte encore) ; ce qui devient applicable après coup l'est au passage suivant.
    accorderSalles(g);
    const sba = withLayerScope(g, () => scanStateBasedActions(g));
    if (sba.legendPending) {
      // 704.5j : le choix de la règle des légendes fait partie du passage : rien n'a lieu avant que chacun ait choisi.
      g.legendChoices = sba.legendPending;
      return;
    }
    delete g.legendChoices;
    delete g.legendKept;
    for (const run of sba.actions) run();
    // Déclencheurs d'état (603.8) : « When you have 20 or more life » (Transcendence) ; pas de nouveau déclenchement
    // tant que la capacité est encore sur la pile (ou en attente d'y être mise).
    // Seulement des événements ajoutés (rien que les couches lisent) : une seule évaluation des couches par permanent.
    // Les capacités déclenchées vues à travers les couches sont au plus les imprimées (`abilitiesWithLayers`) :
    // sans déclencheur d'état imprimé, inutile de calculer les couches du permanent, ni d'ouvrir une portée (#469).
    const watched = Object.values(g.cards).filter((card) => card.zone === "battlefield" && !card.faceDown && abilitiesOf(g.cardData[card.cardId], card.faceIndex).triggers.some((t) => t.condition.on === "stateHolds" || t.condition.on === "lifeAtLeast"));
    if (watched.length > 0) withLayerScope(g, () => {
      for (const card of watched) {
        for (const t of abilitiesOfCard(g, card).triggers) {
          if (t.condition.on === "stateHolds") {
            if (!staticConditionHolds(g, t.condition.condition, card)) continue;
          } else if (t.condition.on !== "lifeAtLeast" || (g.players[card.controllerId]?.life ?? 0) < t.condition.amount) continue;
          if ((g.events ?? []).some((e) => e.type === "lifeState" && e.cardId === card.instanceId)) continue;
          if (g.stack.some((id) => g.cards[id]!.ability?.sourceId === card.instanceId && g.cards[id]!.ability?.text === t.text)) continue;
          if (g.triggerOrder?.some((o) => o.ids.some((id) => g.cards[id]?.ability?.sourceId === card.instanceId))) continue;
          emit(g, { type: "lifeState", cardId: card.instanceId });
        }
      }
    });
    ascendCheck(g);
    // Un commandant au cimetière ou en exil retourne dans la zone de commandement (règle 903.9a).
    for (const card of Object.values(g.cards)) {
      if (card.isCommander && (card.zone === "graveyard" || card.zone === "exile") && !card.faceDown) {
        if (g.players[card.ownerId]!.hasConceded || card.commanderDeclined) continue;
        askCommanderZone(g, card);
      }
    }
    if (g.log.length === before) return;
  }
}


/** Exécute `run` avec `actor` comme joueur qui met les marqueurs (122.6 ; Vorinclex, Captain Marvel). `horsEffet` : coût ou action de tour, que « if an effect would put » (Doubling Season) ne regarde pas. */
export function avecPoseur<T>(actor: PlayerId | undefined, run: () => T, horsEffet = false): T {
  const previous = V.countersActor;
  const avant = V.horsEffet;
  if (actor) V.countersActor = actor;
  V.horsEffet = horsEffet;
  try {
    return run();
  } finally {
    V.countersActor = previous;
    V.horsEffet = avant;
  }
}

/** Les marqueurs avec lesquels `card` arrive : mis par son contrôleur (122.6a) ; ses propres effets de remplacement généraux ne valent pas pour lui (614.12). */
export function marqueursArrivee(g: GameState, card: CardInstance, kind: string, n: number): number {
  const previous = V.arrivee;
  V.arrivee = card.instanceId;
  try {
    return avecPoseur(card.controllerId, () => addCounters(g, card, kind, n));
  } finally {
    V.arrivee = previous;
  }
}

/** Émet la pose des marqueurs avec lesquels `card` vient d'arriver (122.6 : « put on » vaut aussi pour eux). */
export function emettreMarqueursArrivee(g: GameState, card: CardInstance): void {
  if (!card.marqueursArrives) return;
  const poses = card.marqueursArrives;
  delete card.marqueursArrives;
  if (card.zone !== "battlefield") return;
  poses.forEach(({ kind, amount, before }, i) => {
    const first = i === 0 && card.countersPutTurn !== g.turn.number;
    card.countersPutTurn = g.turn.number;
    emit(g, { type: "countersPut", cardId: card.instanceId, kind, amount, before, ...(first ? { first } : {}), by: card.controllerId });
  });
}

/** Met des marqueurs sur un permanent (rien si Solemnity l'interdit) ; rend le nombre de marqueurs mis. */
export function addCounters(g: GameState, card: CardInstance, kind: string, n: number): number {
  card = liveCard(g, card);
  if (!(n > 0) || !Number.isFinite(n) || countersForbiddenOn(g, card, kind)) return 0;
  // Un permanent qui arrive n'est pas encore sur le champ de bataille : les remplacements valent déjà pour lui (614.12), l'événement part une fois arrivé.
  const arrive = V.arrivee === card.instanceId && card.zone !== "battlefield";
  if (arrive || card.zone === "battlefield") n = counterCount(g, card, kind, n);
  card = editCardOf(g, card);
  const before = card.counters[kind] ?? 0;
  card.counters[kind] = before + n;
  if (KEYWORD_COUNTERS.has(kind)) card.marqueursPoses = { ...card.marqueursPoses, [kind]: nextTimestamp(g) };
  if (arrive) (card.marqueursArrives ??= []).push({ kind, amount: n, before });
  else if (card.zone === "battlefield") {
    const first = card.countersPutTurn !== g.turn.number;
    card.countersPutTurn = g.turn.number;
    emit(g, { type: "countersPut", cardId: card.instanceId, kind, amount: n, before, ...(first ? { first } : {}), ...(V.countersActor ? { by: V.countersActor } : {}) });
    // 714.2b : quel que soit l'effet qui met les marqueurs (prolifération comprise), les chapitres franchis se déclenchent.
    if (kind === "lore" && !card.faceDown && sagaChapters(g.cardData[card.cardId], card.faceIndex) > 0) emit(g, { type: "lore", cardId: card.instanceId, from: before, to: before + n });
  }
  return n;
}


/**
 * Retire des marqueurs d'un permanent ou d'une carte en exil ; rend le nombre retiré. Émet `countersRemoved` et, pour le dernier marqueur
 * de temps, `lastTimeCounter` (702.62a, 702.63a).
 */
export function removeCounters(g: GameState, card: CardInstance, kind: string, n: number): number {
  card = liveCard(g, card);
  const had = card.counters[kind] ?? 0;
  const k = Math.min(had, Math.max(0, n));
  if (k === 0) return 0;
  card = editCardOf(g, card);
  setCounter(g, card, kind, had - k);
  if (card.zone === "battlefield" || card.zone === "exile") emit(g, { type: "countersRemoved", cardId: card.instanceId, kind, amount: k, zone: card.zone });
  if (kind === "time" && had - k === 0) emit(g, { type: "lastTimeCounter", cardId: card.instanceId });
  return k;
}


/**
 * Hardened Scales, Corpsejack Menace, Doubling Season : le nombre de marqueurs réellement mis (614, 616). Quand l'ordre change
 * le résultat (Hardened Scales et un doublement), le contrôleur du permanent choisit (616.1).
 */
export function counterCount(g: GameState, card: CardInstance, kind: string, n: number): number {
  const owner = g.players[card.controllerId];
  if (!owner) return n;
  const effects: Replacement<{ n: number }>[] = [];
  const autres = statiquesActifs(g, undefined, "counterModify").filter((x) => x.s.tousJoueurs && x.controllerId !== owner.id).map((x) => x.source.instanceId);
  for (const id of [...owner.zones.battlefield, ...autres]) {
    if (id === V.arrivee && id === card.instanceId) continue;
    // 614.12 : arrivé en même temps que ce permanent, il ne change pas les marqueurs avec lesquels celui-ci arrive.
    if (V.arrivee === card.instanceId && arriveEnsemble(g, id)) continue;
    const source = g.cards[id]!;
    staticsOf(g, source).forEach((s, i) => {
      if (s.kind !== "counterModify" || (s.counter && s.counter !== kind) || (s.creature && !isCreature(g, card))) return;
      if (s.other && id === card.instanceId) return;
      if (s.effectOnly && V.horsEffet) return;
      if (s.anyTypes && !s.anyTypes.some((t) => (t === "creature" ? isCreature(g, card) : currentTypeLine(g, card).toLowerCase().includes(t)))) return;
      effects.push({
        id: `counterModify:${id}:${i}`,
        label: `${cardName(g, source)} : ${s.plusOne ? "un marqueur de plus" : "deux fois plus de marqueurs"}`,
        applies: (e) => e.n > 0,
        apply: (e) => ({ n: s.plusOne ? e.n + 1 : e.n * 2 }),
      });
    });
  }
  effects.push(...counterActorReplacements(g, V.countersActor ?? card.controllerId), ...remplacementsDeMarqueurs(g, { card }, kind));
  if (effects.length === 0) return n;
  const harmful = kind === "-1/-1";
  return resolveReplacements({ n }, effects, { score: (e) => (harmful ? e.n : -e.n), chooser: { playerId: owner.id, what: `Marqueurs ${kind} sur ${cardName(g, card)}` } }).event.n;
}


/**
 * Vorinclex, Monstrous Raider : les remplacements qui dépendent du joueur qui met les marqueurs (`actor`), où que soit la source (614.1a).
 * Sans joueur connu (marqueurs d'un joueur hors d'un effet), aucun.
 */
export function counterActorReplacements(g: GameState, actor: PlayerId | undefined): Replacement<{ n: number }>[] {
  const out: Replacement<{ n: number }>[] = [];
  if (!actor) return out;
  for (const pid of g.turnOrder) {
    const holder = g.players[pid]!;
    for (const id of holder.zones.battlefield) {
      const source = g.cards[id]!;
      staticsOf(g, source).forEach((s, i) => {
        if (s.kind !== "counterActorModify") return;
        const mine = actor === source.controllerId;
        if (s.actor === "you" ? !mine : !opponentsOf(g, source.controllerId).some((o) => o.id === actor)) return;
        out.push({
          id: `counterActorModify:${id}:${i}`,
          label: `${cardName(g, source)} : ${s.half ? "moitié moins de marqueurs (arrondi à l'inférieur)" : "deux fois plus de marqueurs"}`,
          applies: (e) => e.n > 0,
          apply: (e) => ({ n: s.half ? Math.floor(e.n / 2) : e.n * 2 }),
        });
      });
    }
  }
  return out;
}


/** Le genre des jetons qu'un effet va créer, pour les remplacements qui en dépendent (Worldwalker Helm : « one or more artifact tokens »). */
type TokenKind = { artifact: boolean; creature?: boolean; name?: string };

/** Un jeton ajouté par un remplacement « those tokens plus an additional … » (614.1a), et combien. */
type ExtraTokens = { token: string; named?: boolean; n: number };

/**
 * Parallel Lives, Anointed Procession, Doubling Season : le nombre de jetons réellement créés par ce joueur (chaque doublement s'applique une fois, 614.5).
 * Worldwalker Helm, Stridehangar Automaton (`kind` : le genre des jetons créés) : un jeton en plus, créé ici même, avec les autres (même événement) ;
 * plusieurs effets : le joueur choisit l'ordre (616.1 : doubler avant ou après l'ajout ne donne pas le même nombre de jetons).
 */
export function tokenCount(g: GameState, playerId: PlayerId, n: number, kind?: TokenKind): number {
  delete V.jetonsPour;
  if (g.jetonsDetournes?.some((d) => d.turn === g.turn.number) && n > 0) {
    const pour = beneficiaireDesJetons(g, playerId);
    V.jetonsPour = { [playerId]: pour, [pour]: pour };
    playerId = pour;
  }
  const player = g.players[playerId];
  if (!player || n <= 0) return n;
  type TokenEvent = { n: number; extras: ExtraTokens[] };
  // « The first time you would create one or more tokens each turn » (Moonlit Meditation, Esix) : lu par `tokenReplacement`, juste après.
  // Les autres jetons du même événement en font partie (« a Treasure token and a Food token »).
  const premiers = player.jetonsAuTour !== g.turn.number ? "oui" : "non";
  V.premiersJetons = reponseUnique(g, `premiersJetons:${playerId}`, () => premiers) === "oui" || premiers === "oui";
  player.jetonsAuTour = g.turn.number;
  const effects: Replacement<TokenEvent>[] = [];
  /** Un jeton ajouté est-il de ce genre ? (Les jetons prédéfinis sont des artefacts, sauf Shard.) */
  const extraIs = (x: ExtraTokens, of: string) => (of === "any" ? true : of === "creature" ? !x.named && !parseToken(x.token)?.notCreature : of === "artifact" ? (x.named ? x.token !== "Shard" : !!parseToken(x.token)?.artifact) : !!x.named && x.token === of);
  const originalIs = (of: string) => (of === "any" ? true : of === "creature" ? !!kind?.creature : of === "artifact" ? !!kind?.artifact : kind?.name === of);
  /** Rangés par nom : deux ordres qui donnent les mêmes jetons ne sont pas un choix à poser (616.1). */
  const range = (extras: ExtraTokens[]) => extras.sort((a, b) => a.token.localeCompare(b.token));
  const partout = statiquesActifs(g, undefined, "tokenDouble").filter((x) => x.s.tousJoueurs && x.controllerId !== playerId);
  for (const { s, id, nom } of [...statiquesActifs(g, playerId, "tokenDouble", "tokenExtra", "tokenUnDeChaque"), ...partout]) {
    const touches = (e: TokenEvent, of: string) => (originalIs(of) ? e.n : 0) + e.extras.reduce((a, x) => a + (extraIs(x, of) ? x.n : 0), 0);
    if (s.kind === "tokenDouble") {
      const of = s.of ?? "any";
      const fois = s.fois ?? 2;
      effects.push({ id, label: `${nom} : ${fois === 3 ? "trois" : "deux"} fois plus de jetons`, applies: (e) => !s.of || touches(e, of) > 0, apply: (e) => ({ n: originalIs(of) ? e.n * fois : e.n, extras: e.extras.map((x) => (extraIs(x, of) ? { ...x, n: x.n * fois } : x)) }) });
    } else if (s.kind === "tokenExtra") {
      const extra = s.named ? s.token : (s.token.replace(/ token\b/, "") || s.token);
      effects.push({
        id,
        label: `${nom} : un jeton ${extra} en plus`,
        applies: (e) => touches(e, s.of) > 0,
        // Chatterfang, Bilbo (`perToken`) : autant de jetons en plus que de jetons de ce genre créés à cet instant (614.5 : une seule fois par effet).
        apply: (e) => ({ n: e.n, extras: range([...e.extras, { token: s.token, ...(s.named ? { named: true } : {}), n: s.perToken ? touches(e, s.of) : 1 }]) }),
      });
    } else {
      // Academy Manufactor : chaque Clue, Food ou Treasure devient un jeton de chacun de ces genres.
      const total = (e: TokenEvent) => s.noms.reduce((a, x) => a + touches(e, x), 0);
      effects.push({
        id,
        label: `${nom} : un jeton de chaque genre`,
        applies: (e) => total(e) > 0,
        apply: (e) => {
          const chacun = total(e);
          const garde = s.noms.some(originalIs);
          return { n: garde ? chacun : e.n, extras: range([...e.extras.filter((x) => !s.noms.some((of) => extraIs(x, of))), ...s.noms.filter((x) => !(garde && originalIs(x))).map((x) => ({ token: x, named: true, n: chacun }))]) };
        },
      });
    }
  }
  // Hallowed Moonlight : un jeton de créature n'a pas été lancé, il serait exilé et cesse d'exister (111.7).
  const bannis = (e: TokenEvent): TokenEvent => {
    const a = statiquesActifs(g, undefined, "arriveeExilee").find((x) => x.s.jetons);
    if (!a || !(originalIs("creature") || e.extras.some((x) => extraIs(x, "creature")))) return e;
    log(g, null, `${a.nom} : les jetons de créature sont exilés au lieu d'arriver et cessent d'exister.`);
    return { n: originalIs("creature") ? 0 : e.n, extras: e.extras.filter((x) => !extraIs(x, "creature")) };
  };
  if (effects.length === 0) return bannis({ n, extras: [] }).n;
  const total = (e: TokenEvent) => e.n + e.extras.reduce((a, x) => a + x.n, 0);
  const event = bannis(resolveReplacements<TokenEvent>({ n, extras: [] }, effects, { score: (e) => -total(e), chooser: { playerId, what: "Création de jetons" } }).event);
  if (event.extras.length > 0) createExtraTokens(g, player, event.extras);
  return event.n;
}


/** Donne des marqueurs poison (rien si Solemnity l'interdit : « Players can't get counters »). */
export function addPoison(g: GameState, players: PlayerState[], n: number): void {
  if (n <= 0 || playersCantGetCounters(g)) return;
  for (const p of players) p.poison += playerCounterCount(g, p, "poison", n);
}


export function setCounter(g: GameState, card: CardInstance, kind: string, value: number): void {
  card = editCardOf(g, card);
  if (value > 0) card.counters[kind] = value;
  else delete card.counters[kind];
}


/**
 * Les données d'une copie modifiée (Ratadrabik : « except it's not legendary
 * and it's a 2/2 black Zombie in addition to its other colors and types »),
 * ajoutées une fois pour toutes à `g.cardData` ; rend leur identifiant.
 */
function stripPTDefinition(text: string, name: string, strip: boolean): string {
  if (!strip) return text;
  const short = name.split(",")[0]!;
  return text
    .split("\n")
    .filter((line) => !((line.startsWith(name) || line.startsWith(short) || /^~/.test(line)) && /\bpower (?:and toughness )?(?:is|are)(?: each)? equal to\b/i.test(line)))
    .join("\n");
}


/** Sous-types qui ne sont pas des types de créature (205.3g-j : artefact, enchantement, terrain) : gardés quand une copie change ses types de créature. */
const NON_CREATURE_SUBTYPE = /^(?:Attraction|Blood|Bobblehead|Clue|Contraption|Equipment|Food|Fortification|Gold|Incubator|Junk|Lander|Map|Powerstone|Treasure|Vehicle|Aura|Background|Cartouche|Case|Class|Curse|Role|Room|Rune|Saga|Shard|Shrine|Plains|Island|Swamp|Mountain|Forest|Desert|Gate|Lair|Locus|Cave|Sphere|Town|Mine|Power-Plant|Tower|Urza's)$/;

/** Une moitié de Salle seule (données à une face), pour y appliquer les exceptions d'une copie. */
function moitieDeSalle(g: GameState, dataId: string, i: number): string {
  const id = `${dataId}#moitie:${i}`;
  const base = g.cardData[dataId]!;
  const f = base.faces![i]!;
  const manaCost = f.manaCost || base.manaCost.split(" // ")[i] || "";
  g.cardData[id] ??= { ...base, id, name: f.name, typeLine: f.typeLine, oracleText: f.oracleText, manaCost, faces: undefined } as CardData;
  return id;
}

/** 709.5 : une copie de Salle garde ses deux moitiés ; les exceptions (707.9) s'appliquent à chacune. */
function copieDeSalle(base: CardData, id: string, moitie: (i: number) => CardData): CardData {
  const deux = [moitie(0), moitie(1)];
  return {
    ...deux[0]!,
    id,
    name: base.name,
    manaCost: deux.map((d) => d.manaCost).join(" // "),
    manaValue: base.manaValue,
    oracleText: deux.map((d) => d.oracleText).join("\n//\n"),
    faces: base.faces!.map((f, i) => ({ ...f, name: deux[i]!.name, typeLine: deux[i]!.typeLine, oracleText: deux[i]!.oracleText, manaCost: deux[i]!.manaCost, ...(deux[i]!.power !== undefined ? { power: deux[i]!.power, toughness: deux[i]!.toughness } : {}) })),
  } as CardData;
}

/** Les copies liées (`CardInstance.copieLiee`) dont la condition n'est plus remplie (611.2b) prennent fin. */
function finirCopiesLiees(g: GameState): void {
  for (let card of Object.values(g.cards)) {
    const l = card.copieLiee;
    if (!l || card.zone !== "battlefield") continue;
    const par = l.par ? g.cards[l.par.id] : undefined;
    const tient = l.par
      ? par?.zone === "battlefield" && (par.moves ?? 0) === l.par.moves && (!l.par.attachee || par.attachedTo === card.instanceId)
      : !(g.turn.number > l.finAuTour! || (g.turn.number === l.finAuTour && (g.turn.step === "end" || g.turn.step === "cleanup")));
    if (tient) continue;
    const avant = cardName(g, card);
    card = editCardOf(g, card);
    delete card.copieLiee;
    // Une copie plus récente la recouvre encore : c'est ce qu'elle rendra qui change.
    if (card.tempCopyRevert === l.copie) card.tempCopyRevert = l.revert;
    else if (card.copyUntilTurnOf?.revert === l.copie) card.copyUntilTurnOf = { ...card.copyUntilTurnOf, revert: l.revert };
    else if (card.cardId === l.copie) {
      card.cardId = l.revert;
      if (card.copyBaseId === card.cardId) delete card.copyBaseId;
      log(g, null, `${avant} n'est plus une copie : ${cardName(g, card)}.`);
    }
  }
}

export function copyDataWith(g: GameState, dataId: string, faceIndex: number, except: CopyExcept): string {
  const id = `${dataId}#copie:${faceIndex}:${JSON.stringify(except)}`;
  if (g.cardData[id]) return id;
  const base = g.cardData[dataId]!;
  if (isRoomData(base)) return (g.cardData[id] = copieDeSalle(base, id, (i) => g.cardData[copyDataWith(g, moitieDeSalle(g, dataId, i), 0, except)]!)), id;
  const face = base.faces?.[faceIndex];
  let typeLine = face?.typeLine ?? base.typeLine;
  if (except.nonLegendary) typeLine = typeLine.replace(/\bLegendary\s+/, "");
  if (except.legendary && !/\bLegendary\b/.test(typeLine)) typeLine = `Legendary ${typeLine}`;
  for (const sup of except.supertypes ?? []) if (!new RegExp(`\\b${sup}\\b`).test(typeLine)) typeLine = typeLine.replace(/^(Legendary )?/, `$1${sup} `);
  let [types, subs] = typeLine.split(/\s+—\s+/) as [string, string | undefined];
  // 707.9b : « it's a legendary Alien » : les sous-types sont remplacés.
  if (except.setSubtypes) subs = except.setSubtypes.join(" ");
  // 205.1a : « it's a 4/4 black Zombie » : les types de créature sont remplacés, les sous-types d'artefact, d'enchantement et de terrain restent.
  if (except.setCreatureTypes) subs = [...(subs ?? "").split(/\s+/).filter((t) => NON_CREATURE_SUBTYPE.test(t)), ...except.setCreatureTypes].join(" ");
  // 205.1a : « it's a colorless Eldrazi creature » : les types de carte sont remplacés, les supertypes restent.
  if (except.setTypes) types = [...types.split(/\s+/).filter((w) => /^(?:Legendary|Basic|Snow|World|Ongoing)$/.test(w)), ...except.setTypes].join(" ");
  for (const t of except.types ?? []) {
    if (!new RegExp(`\\b${t}\\b`).test(types)) types = /\bCreature\b/.test(types) ? types.replace(/\bCreature\b/, `${t} Creature`) : `${types} ${t}`;
  }
  const subList = (subs ?? "").split(/\s+/).filter(Boolean);
  for (const sub of except.subtypes ?? []) if (!subList.includes(sub)) subList.push(sub);
  typeLine = subList.length > 0 ? `${types} — ${subList.join(" ")}` : types;
  const oldName = face?.name ?? base.name;
  let text = stripPTDefinition(face?.oracleText ?? base.oracleText, oldName, except.power !== undefined);
  // 707.9d : une exception qui fixe les couleurs (« it's white ») ou remplace les sous-types (« it's a legendary Alien ») retire la capacité
  // caractéristique de l'original qui les définit (Devoid, « ~ is all colors », Changeling) ; pas une exception « in addition to ».
  const dropped = [
    ...(except.setColors ? [/^Devoid\b/i, /^(?:~|this \w+|.+?) is (?:all colors|colorless)\.?$/i] : []),
    ...(except.setSubtypes || except.setCreatureTypes ? [/^Changeling\b/i] : []),
    ...(except.perd ?? []).map((k) => new RegExp(`^${k}\\b`, "i")),
  ];
  if (dropped.length > 0) text = text.split("\n").filter((line) => !dropped.some((re) => re.test(line))).join("\n");
  const keptKeywords = base.keywords.filter((k) => !except.perd?.includes(k.toLowerCase()) && !(except.setColors && /^Devoid$/i.test(k)) && !((except.setSubtypes || except.setCreatureTypes) && /^Changeling$/i.test(k)));
  // 201.5 : la copie renommée parle d'elle-même sous son nouveau nom.
  // Le nom court compte aussi (« Sisay's power » pour Sisay, Weatherlight Captain, #877).
  if (except.name) text = renameSelf(text, oldName, except.name);
  // Moritte of the Frost : « if it's a creature, … has changeling » (707.9b : selon ce qu'est la copie).
  const creatureKeywords = except.ifCreature?.keywords && /\bCreature\b/.test(typeLine) ? except.ifCreature.keywords : [];
  const addedKeywords = [...(except.keywords ?? []), ...creatureKeywords];
  // Flesh Duplicate : la disparition, seulement si l'original ne l'a pas.
  const vanishing = except.vanishingIfNone && !/^Vanishing\b/m.test(text) ? [`Vanishing ${except.vanishingIfNone}`] : [];
  g.cardData[id] = {
    ...base,
    id,
    name: except.name ?? oldName,
    manaCost: except.noManaCost ? "" : (face?.manaCost ?? base.manaCost),
    ...(except.noManaCost ? { manaValue: 0 } : {}),
    typeLine,
    // 707.9d : une exception qui fixe la force et l'endurance retire la capacité caractéristique de l'original qui les définit.
    oracleText: [text, ...vanishing, ...addedKeywords.map((k) => k.replace(/^\w/, (c) => c.toUpperCase())), ...(except.abilities ?? [])].filter(Boolean).join("\n"),
    keywords: [...new Set([...keptKeywords, ...addedKeywords.map((k) => k.replace(/^\w/, (c) => c.toUpperCase()))])],
    ...(except.startingLoyalty ? { loyalty: except.startingLoyalty } : {}),
    power: except.power ?? face?.power ?? base.power,
    toughness: except.toughness ?? face?.toughness ?? base.toughness,
    colors: except.setColors ? [...except.setColors] : [...new Set([...base.colors, ...(except.colors ?? [])])],
    faces: undefined,
  } as CardData;
  return id;
}


/** Une Classe prend les données de son niveau : le texte des niveaux atteints (elle redevient elle-même hors du champ de bataille). */
export function setClassLevel(g: GameState, card: CardInstance, level: number): void {
  const baseId = card.copyBaseId ?? card.cardId;
  const base = g.cardData[baseId];
  if (!base) return;
  const id = `${baseId}#niveau:${level}`;
  g.cardData[id] ??= { ...base, id, oracleText: classLevelText(base.oracleText, level) };
  card.copyBaseId ??= card.cardId;
  card = editCardOf(g, card);
  card.cardId = id;
  card.counters["niveau"] = level;
}


/**
 * Improvise : les artefacts engagés pour payer le sort. Ils doivent être à son lanceur, dégagés, et
 * ne pas dépasser le mana générique du coût.
 */
/** Lancer depuis le cimetière : le coût et la face, ou `undefined` si ce n'est pas demandé (ou refusé avec un message). */
export function graveyardCastOption(
  g: GameState,
  card: CardInstance,
  actor: PlayerState,
  kind: "flashback" | "disturb" | "escape" | "discard" | "aftermath" | "counters" | "harmonize" | undefined,
  permission: CardInstance["castPermission"],
  grantedCost = false,
): { mana: string; reason: string; face?: number; exile: boolean; escapeN?: number; discard?: boolean; discardLand?: boolean; removeCounters?: number; harmonize?: boolean; /** Coûts d'une rétrospective autres que du mana (Dread Return, Conflagrate). */ extra?: AdditionalCost[] } | undefined {
  if (!kind || permission) return undefined;
  if (card.zone !== "graveyard" || card.ownerId !== actor.id) throw new ActionError("Cette carte n'est pas dans ton cimetière.");
  const data = g.cardData[card.cardId]!;
  const name = cardName(g, card);
  if (kind === "flashback") {
    // Snapcaster Mage : rétrospective donnée jusqu'à la fin du tour, au coût de mana de la carte (702.34a).
    const imprime = grantedCost ? null : flashbackCost(data, 0);
    const cost = imprime ?? grantedFlashbackCost(g, card);
    if (!cost) throw new ActionError(`${name} n'a pas de rétrospective (flashback).`);
    const extra = imprime ? flashbackCompose(data.faces?.[0]?.oracleText ?? data.oracleText)?.extra : undefined;
    return { mana: cost, reason: "rétrospective", exile: true, ...(extra ? { extra } : {}) };
  }
  // Après-coup (aftermath, 702.127a) : la seconde moitié se lance depuis le cimetière, puis est exilée.
  if (kind === "aftermath") {
    const face = aftermathFace(data);
    if (face === null) throw new ActionError(`${name} n'a pas d'après-coup (aftermath).`);
    return { mana: data.faces![face]!.manaCost ?? "", reason: "après-coup (aftermath)", face, exile: true };
  }
  // Harmonie (harmonize, 702.180a) : depuis le cimetière pour son coût d'harmonie ; la carte est exilée si elle quitte la pile.
  if (kind === "harmonize") {
    const cost = harmonizeCost(data, 0);
    if (!cost) throw new ActionError(`${name} n'a pas d'harmonie (harmonize).`);
    return { mana: cost, reason: "harmonie (harmonize)", exile: true, harmonize: true };
  }
  if (kind === "disturb") {
    const cost = disturbCost(data);
    if (!cost) throw new ActionError(`${name} n'a pas de perturbation (disturb).`);
    return { mana: cost, reason: "perturbation", face: 1, exile: true };
  }
  // Quilled Greatwurm : « You may cast this card from your graveyard by removing six counters from among creatures you control in addition to paying its other costs. »
  if (kind === "counters") {
    const n = graveyardCounterCost(data);
    if (!n) throw new ActionError(`${name} ne se lance pas depuis le cimetière en retirant des marqueurs.`);
    return { mana: data.faces?.[0]?.manaCost ?? data.manaCost, reason: `retrait de ${n} marqueurs`, exile: false, removeCounters: n };
  }
  // Dragon Man : « You may cast this card from your graveyard by discarding a card in addition to paying its other costs. »
  if (kind === "discard") {
    const text = data.faces?.[0]?.oracleText ?? data.oracleText;
    const mana = data.faces?.[0]?.manaCost ?? data.manaCost;
    // Saut (jump-start, 702.133a) : défausser une carte en plus ; exilée ensuite si elle devait quitter la pile.
    if (/^Jump-start\b/m.test(text) || card.jumpStartTurn === g.turn.number) return { mana, reason: "saut (jump-start)", exile: true, discard: true };
    // Retracer (retrace, 702.81a) : défausser une carte de terrain en plus.
    if (/^Retrace\b/m.test(text) || grantedRetrace(g, card)) return { mana, reason: "retracer (retrace)", exile: false, discard: true, discardLand: true };
    if (!/^You may cast this card from your graveyard by discarding a card in addition to paying its other costs\.?$/im.test(data.faces?.[0]?.oracleText ?? data.oracleText)) {
      throw new ActionError(`${name} ne se lance pas depuis le cimetière en défaussant une carte.`);
    }
    return { mana: data.faces?.[0]?.manaCost ?? data.manaCost, reason: "défausse d'une carte", exile: false, discard: true };
  }
  // Échappée imprimée (702.138a) : son propre coût ; sinon celle donnée par Underworld Breach (coût de mana de la carte).
  const printed = escapeCost(data, 0);
  if (printed) return { mana: printed.mana, reason: "échappée", exile: false, escapeN: printed.n, ...(printed.extra ? { extra: printed.extra } : {}) };
  // Desdemona : l'échappée donnée à cette carte jusqu'à la fin du tour.
  if (card.escapeGrant?.turn === g.turn.number) return { mana: card.escapeGrant.mana ?? data.faces?.[0]?.manaCost ?? data.manaCost, reason: "échappée", exile: false, escapeN: card.escapeGrant.exile };
  const typeLine = data.faces?.[0]?.typeLine ?? data.typeLine;
  const n = escapeGranted(g, actor.id, typeLine);
  if (!n || /\bLand\b/.test(typeLine)) throw new ActionError(`${name} n'a pas l'échappée (escape).`);
  return { mana: data.faces?.[0]?.manaCost ?? data.manaCost, reason: "échappée", exile: false, escapeN: n };
}


/** Échappée : les `n` autres cartes du cimetière à exiler pour le coût. */
export function escapeCards(g: GameState, actor: PlayerState, spell: CardInstance, ids: CardInstanceId[], n: number): CardInstance[] {
  const unique = [...new Set(ids)];
  if (unique.length !== n) throw new ActionError(`Échappée : choisis exactement ${n} autres cartes de ton cimetière à exiler.`);
  return unique.map((id) => {
    const c = getCard(g, id);
    if (c.zone !== "graveyard" || c.ownerId !== actor.id || c.instanceId === spell.instanceId) throw new ActionError("Échappée : il faut exiler d'autres cartes de ton cimetière.");
    return c;
  });
}


/** Convocation (702.51) : les créatures engagées paient {1} ou un mana de leur couleur ; renvoie le coût restant et le nombre de {1} payés. */
export function convokeCards(g: GameState, actor: PlayerState, spell: CardInstance, oracleText: string, ids: CardInstanceId[], cost: string, x: number): { cards: CardInstance[]; cost: string; generic: number } {
  if (ids.length === 0) return { cards: [], cost, generic: 0 };
  const name = cardName(g, spell);
  if (!/^Convoke\b/m.test(oracleText)) throw new ActionError(`${name} n'a pas Convoke.`);
  const cards = [...new Set(ids)].map((id) => getCard(g, id));
  let left = cost;
  let generic = 0;
  let genericRoom = [...cost.matchAll(/\{(\d+)\}/g)].reduce((n, m) => n + parseInt(m[1]!, 10), 0) + x * (cost.match(/\{X\}/g)?.length ?? 0);
  for (const c of cards) {
    if (c.zone !== "battlefield" || c.controllerId !== actor.id || !isCreature(g, c)) throw new ActionError("Convoke : il faut engager des créatures que tu contrôles.");
    if (c.tapped) throw new ActionError(`${cardName(g, c)} est déjà engagé.`);
    // Un symbole de sa couleur d'abord (il paie un mana de sa couleur), sinon {1}.
    const color = colorsOf(g, c).map((k) => `{${k}}`).find((sym) => left.includes(sym));
    if (color) left = left.replace(color, "");
    else if (genericRoom > 0) {
      genericRoom--;
      generic++;
    } else throw new ActionError("Convoke : plus rien à payer avec cette créature.");
  }
  return { cards, cost: left, generic };
}


export function improviseCards(g: GameState, actor: PlayerState, spell: CardInstance, oracleText: string, ids: CardInstanceId[], cost: string, x: number): CardInstance[] {
  if (ids.length === 0) return [];
  const name = cardName(g, spell);
  if (!/^Improvise\b/m.test(oracleText)) throw new ActionError(`${name} n'a pas Improvise.`);
  const unique = [...new Set(ids)];
  const cards = unique.map((id) => getCard(g, id));
  for (const c of cards) {
    if (c.zone !== "battlefield" || c.controllerId !== actor.id) throw new ActionError("Improvise : il faut engager des artefacts que tu contrôles.");
    if (!/\bArtifact\b/.test(currentTypeLine(g, c))) throw new ActionError(`${cardName(g, c)} n'est pas un artefact.`);
    if (c.tapped) throw new ActionError(`${cardName(g, c)} est déjà engagé.`);
  }
  const generic = [...cost.matchAll(/\{(\d+)\}/g)].reduce((n, m) => n + parseInt(m[1]!, 10), 0) + x * (cost.match(/\{X\}/g)?.length ?? 0);
  if (cards.length > generic) throw new ActionError(`Improvise : seulement ${generic} mana générique à payer.`);
  return cards;
}


/** Fouille (702.66a) : les cartes du cimetière exilées, chacune payant {1} du coût générique (taxes comprises). */
export function delveCards(g: GameState, actor: PlayerState, spell: CardInstance, oracleText: string, ids: CardInstanceId[], cost: string, x: number, extraGeneric: number): CardInstance[] {
  if (ids.length === 0) return [];
  const name = cardName(g, spell);
  if (!/^Delve\b/m.test(oracleText)) throw new ActionError(`${name} n'a pas la fouille.`);
  const cards = [...new Set(ids)].map((id) => getCard(g, id));
  for (const c of cards) {
    if (c.zone !== "graveyard" || c.ownerId !== actor.id || c.instanceId === spell.instanceId) throw new ActionError("Fouille : il faut exiler des cartes de ton cimetière.");
  }
  const generic = [...cost.matchAll(/\{(\d+)\}/g)].reduce((n, m) => n + parseInt(m[1]!, 10), 0) + x * (cost.match(/\{X\}/g)?.length ?? 0) + Math.max(0, extraGeneric);
  if (cards.length > generic) throw new ActionError(`Fouille : seulement ${generic} mana générique à payer.`);
  return cards;
}


/** Les valeurs copiables d'une créature face cachée (707.2, 708.2) : une créature 2/2 incolore, sans nom, sans capacités. */
function faceDownCopyData(g: GameState): string {
  const id = "#face-cachee";
  g.cardData[id] ??= { id, oracleId: id, name: "", manaCost: "", manaValue: 0, typeLine: "Creature", oracleText: "", power: "2", toughness: "2", colors: [], colorIdentity: [], keywords: [], commanderLegality: "legal", set: "", collectorNumber: "" };
  return id;
}


/**
 * Les valeurs copiables d'un permanent (707.2) : ses données, modifiées par les effets de copie seulement. Le niveau
 * d'une Classe n'en fait pas partie (la copie arrive au niveau 1), et face cachée le permanent est la créature 2/2 sans nom.
 */
export function copiable(g: GameState, card: CardInstance): { dataId: string; faceIndex: number } {
  if (card.faceDown) return { dataId: faceDownCopyData(g), faceIndex: 0 };
  // 709.5 : les deux moitiés d'une Salle sont copiables, pas ses portes déverrouillées.
  const salle = g.cardData[card.cardId]?.salle;
  if (salle) return { dataId: salle, faceIndex: 0 };
  // 202.3c, 712.8g : la copie d'un permanent assemblé (Brisela) a une valeur de mana de 0.
  if (card.cardId.startsWith("meld:")) {
    const dataId = `copie-${card.cardId}`;
    g.cardData[dataId] ??= { ...g.cardData[card.cardId]!, id: dataId, manaValue: 0 };
    return { dataId, faceIndex: 0 };
  }
  // 110.5, 710.2 : « basculé » est un état du permanent, pas une valeur copiable : la copie arrive non basculée.
  return { dataId: card.cardId.replace(/#niveau:\d+$/, ""), faceIndex: estABascule(g.cardData[card.cardId]) ? 0 : card.faceIndex };
}


/**
 * Les données d'une créature arrivée en copie d'une autre (Clone) ; avec
 * `keepOthers`, elle garde aussi ses autres capacités (Sakashima).
 */
export function enterCopyData(g: GameState, selfDataId: string, copiedId: string, copiedFace: number, keepOthers: boolean, vehicleCrew?: number): string {
  const copied = g.cardData[copiedId]!;
  if (isRoomData(copied) && !keepOthers && !vehicleCrew) return copiedId;
  const face = copied.faces?.[copiedFace];
  if (!keepOthers && !face && !vehicleCrew) return copiedId;
  const id = `${copiedId}#copie:${copiedFace}${keepOthers ? `+${selfDataId}` : ""}${vehicleCrew ? `+vehicule${vehicleCrew}` : ""}`;
  if (g.cardData[id]) return id;
  const self = g.cardData[selfDataId]!;
  const name = face?.name ?? copied.name;
  // Ses autres capacités : toutes ses lignes sauf « enter as a copy », son nom remplacé par celui de la copie.
  const others = keepOthers
    ? self.oracleText
        .split("\n")
        .filter((line) => !/enter as a copy of/i.test(line))
        .map((line) => [self.name, self.name.split(",")[0]!].reduce((t, n) => t.split(n).join(name), line))
    : [];
  g.cardData[id] = {
    ...copied,
    id,
    name,
    manaCost: face?.manaCost ?? copied.manaCost,
    // Imposter Mech : « except it's a Vehicle artifact with crew 3 and it loses all other card types ».
    typeLine: vehicleCrew ? "Artifact — Vehicle" : (face?.typeLine ?? copied.typeLine),
    oracleText: [face?.oracleText ?? copied.oracleText, ...others, ...(vehicleCrew ? [`Crew ${vehicleCrew}`] : [])].filter(Boolean).join("\n"),
    power: face?.power ?? copied.power,
    toughness: face?.toughness ?? copied.toughness,
    colors: copied.colors,
    keywords: [...new Set([...copied.keywords, ...(keepOthers ? self.keywords : [])])],
    faces: undefined,
  } as CardData;
  return id;
}


/** Ascension (702.131b) : un joueur qui contrôle un permanent avec l'ascension et dix permanents ou plus obtient la bénédiction de la cité. */
function ascendCheck(g: GameState): void {
  for (const p of Object.values(g.players)) ascendCheckFor(g, p);
}


/**
 * 702.131b : l'ascension d'un permanent est un statique (« any time you control ten or more permanents »), pas une action d'état :
 * la bénédiction s'obtient dès le dixième permanent, même en pleine résolution (Ocelot Pride : le jeton Chat créé compte
 * avant « Then if you have the city's blessing »).
 */
function ascendCheckFor(g: GameState, p: PlayerState): void {
  if (p.hasConceded) return;
  storiedCheckFor(g, p);
  if (p.citysBlessing || p.zones.battlefield.length < 10) return;
  if (p.zones.battlefield.some((id) => staticsOfKind(g, g.cards[id]!, "ascend").some((s) => s.kind === "ascend"))) grantCitysBlessing(g, p);
}


/** Storied (Le Hobbit) : trois permanents ou plus qui sont chacun un artefact, un légendaire ou une saga ; la longue histoire reste acquise pour la partie. */
function storiedCheckFor(g: GameState, p: PlayerState): void {
  if (p.enduringStory || p.zones.battlefield.length < 3) return;
  if (!p.zones.battlefield.some((id) => staticsOfKind(g, g.cards[id]!, "storied").length > 0)) return;
  if (p.zones.battlefield.filter((id) => /\b(?:Artifact|Legendary|Saga)\b/.test(currentTypeLine(g, g.cards[id]!))).length < 3) return;
  p.enduringStory = true;
  log(g, null, `${p.name} a une histoire durable.`);
}


/** « If you're the monarch / have the initiative / have completed a dungeon / have the city's blessing » (724, 725, 309.7, 702.131). */
export function hasDesignation(g: GameState, p: PlayerState, which: "monarch" | "initiative" | "completedDungeon" | "citysBlessing" | "enduringStory"): boolean {
  if (which === "monarch") return g.monarch === p.id;
  if (which === "initiative") return g.initiative === p.id;
  if (which === "enduringStory") {
    ascendCheckFor(g, p);
    return !!p.enduringStory;
  }
  if (which === "citysBlessing") {
    ascendCheckFor(g, p);
    return !!p.citysBlessing;
  }
  return (p.completedDungeons?.length ?? 0) > 0;
}


export function grantCitysBlessing(g: GameState, p: PlayerState): void {
  if (p.citysBlessing) return;
  p.citysBlessing = true;
  log(g, null, `${p.name} obtient la bénédiction de la cité.`);
}


export type StateBasedScan = {
  /** Les actions d'état repérées, à faire ensemble (704.3). */
  actions: (() => void)[];
  /** 704.5j : des joueurs doivent encore choisir la légende qu'ils gardent : le passage attend leur choix. */
  legendPending?: NonNullable<GameState["legendChoices"]>;
};


/**
 * Gorex, the Tombshell : « As an additional cost to cast this spell, you may exile any number of creature cards from your graveyard. This spell costs {2}
 * less to cast for each card exiled this way. » Valide le choix (cartes du type voulu, dans son cimetière) et renvoie la réduction générique ;
 * l'exil se fait au paiement.
 */
export function exileCostReduction(g: GameState, actor: PlayerState, spell: CardInstance, oracleText: string, ids: CardInstanceId[], generic: number): { cards: CardInstance[]; reduction: number } {
  if (ids.length === 0) return { cards: [], reduction: 0 };
  const name = cardName(g, spell);
  const m = /you may exile any number of ([a-z]+) cards from your graveyard\. This spell costs \{(\d+)\} less to cast for each card exiled this way/i.exec(oracleText);
  if (!m) throw new ActionError(`${name} n'a pas ce coût additionnel.`);
  const type = m[1]!.toLowerCase();
  const cards = [...new Set(ids)].map((id) => getCard(g, id));
  for (const c of cards) {
    if (c.zone !== "graveyard" || c.ownerId !== actor.id || c.instanceId === spell.instanceId || !new RegExp(`\\b${type}\\b`, "i").test(g.cardData[c.cardId]?.typeLine ?? "")) {
      throw new ActionError(`Coût additionnel : il faut exiler des cartes de ${type} de ton cimetière.`);
    }
  }
  const per = parseInt(m[2]!, 10);
  if (cards.length * per > Math.max(0, generic) + per - 1) throw new ActionError(`Coût additionnel : trop de cartes exilées pour le coût générique (${generic}).`);
  return { cards, reduction: cards.length * per };
}


/** « As an additional cost, you may remove any number of +1/+1 counters from among creatures you control. This spell costs {2} less for each counter removed this way. » Valide le choix et renvoie la réduction générique ; le retrait se fait au paiement. */
export function counterCostReduction(g: GameState, actor: PlayerState, spell: CardInstance, oracleText: string, picks: { cardId: CardInstanceId; n: number }[], generic: number): { total: number; reduction: number } {
  if (picks.length === 0) return { total: 0, reduction: 0 };
  const name = cardName(g, spell);
  const m = /you may remove any number of \+1\/\+1 counters from among creatures you control\. This spell costs \{(\d+)\} less to cast for each counter removed this way/i.exec(oracleText);
  if (!m) throw new ActionError(`${name} n'a pas ce coût additionnel.`);
  let total = 0;
  const seen = new Set<CardInstanceId>();
  for (const p of picks) {
    const c = getCard(g, p.cardId);
    if (seen.has(c.instanceId)) throw new ActionError("Marqueurs : une même créature ne peut être choisie qu'une fois.");
    seen.add(c.instanceId);
    if (c.zone !== "battlefield" || c.controllerId !== actor.id || !isCreature(g, c)) throw new ActionError("Marqueurs : il faut choisir des créatures que tu contrôles.");
    if (!Number.isInteger(p.n) || p.n < 1 || p.n > (c.counters["+1/+1"] ?? 0)) throw new ActionError("Marqueurs : nombre de marqueurs +1/+1 invalide.");
    total += p.n;
  }
  const per = parseInt(m[1]!, 10);
  if (total * per > Math.max(0, generic) + per - 1) throw new ActionError(`Marqueurs : trop de marqueurs retirés pour le coût générique (${generic}).`);
  return { total, reduction: total * per };
}

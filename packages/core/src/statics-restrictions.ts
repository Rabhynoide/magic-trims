import { withReadOnlyLayers } from "./layers.js";
import { areTeammates, setCannotLoseHook, isActivePlayer } from "./modes.js";
import type { CardInstance, CardInstanceId, GameState, PlayerId } from "./types.js";
import type { StaticAbility } from "./statics-types.js";
import { battlefield, commandObjectsOf, emblems, staticsOf, staticsOfKind, staticsOfData, staticsOfOrEmblem } from "./statics-acces.js";
import { type SortLance, activerInterdit, gainInterdit, lancerInterdit, terrainInterdit } from "./statics-interdits.js";
import { donneParUnAttache } from "./statics-zones-de-jeu.js";
import { controls, grantedTo } from "./statics-mots-cles.js";
import { objetInterdit } from "./interdits-objet.js";
import { staticConditionHolds } from "./statics-conditions.js";
import { spellClassMatches } from "./statics-filtres.js";
import { cardTypeLine, countValue, matchesFilter } from "./statics-comptage.js";
import { cantAfterDoing } from "./statics-divers.js";
import type { ResolutionCost } from "./effects-types-cibles.js";
import type { PermanentFilter } from "./effects-types.js";

export function handTypeLine(g: GameState, id: string): string {
  const data = g.cardData[g.cards[id]!.cardId];
  return [data?.typeLine ?? "", ...(data?.faces ?? []).map((f) => f.typeLine)].join(" // ");
}


/**
 * Taxe à payer pour chaque créature qui attaque ce joueur (Ghostly Prison, Propaganda…) : générique, symboles en plus (`mana`) et points de vie (`life`, Sivitri).
 * Avec `attacker`, seules comptent les taxes qui visent cette créature (Elephant Grass : « nonblack », Nils : « with one or more counters ») ;
 * sans, toutes les taxes comptent (le joueur est « taxé » dès qu'une créature quelconque pourrait l'être).
 */
export function attackTaxFor(g: GameState, defenderId: PlayerId, planeswalker = false, attacker?: CardInstance): { generic: number; mana: string; life: number } {
  let generic = 0;
  let mana = "";
  let life = 0;
  const mine = g.players[defenderId]!.zones.battlefield.map((id) => g.cards[id]!);
  // Summon: Yojimbo : « Until your next turn, creatures can't attack you unless … » (emblème temporaire du défenseur).
  const own = emblems(g).filter((e) => e.controllerId === defenderId);
  for (const card of [...mine, ...own]) {
    for (const s of card.zone === "command" ? staticsOfOrEmblem(g, card) : staticsOfKind(g, card, "attackTax")) {
      if (s.kind !== "attackTax") continue;
      const scope = s.scope ?? "both";
      if (planeswalker ? scope === "player" : scope === "planeswalkers") continue;
      if (s.when && !staticConditionHolds(g, s.when, card)) continue;
      if (attacker && s.filter && !matchesFilter(g, attacker, { ...s.filter, whose: "all" }, card)) continue;
      if (s.amount === "enchantments") generic += mine.filter((c) => !c.faceDown && /\bEnchantment\b/.test(typeLineOf(g, c))).length;
      else if (s.amount === "domain") generic += countValue(g, { kind: "domain" }, card);
      else if (s.amount === "counters") generic += attacker ? Object.values(attacker.counters).reduce((a, n) => a + n, 0) : 1;
      else generic += s.amount;
      mana += s.mana ?? "";
      life += s.life ?? 0;
    }
  }
  return { generic, mana, life };
}


/** Le montant total de la taxe par créature qui attaque ce joueur (0 : aucune taxe). */
export function attackTaxPerCreature(g: GameState, defenderId: PlayerId, planeswalker = false, attacker?: CardInstance): number {
  const t = attackTaxFor(g, defenderId, planeswalker, attacker);
  return t.generic + (t.mana.match(/\{/g) ?? []).length + t.life;
}


export function typeLineOf(g: GameState, card: CardInstance): string {
  const data = g.cardData[card.cardId];
  return data?.faces?.[card.faceIndex]?.typeLine ?? data?.typeLine ?? "";
}


/** Cet Équipement ou cette Aura ne peut pas être attaché(e) à ce permanent : « can't be equipped », « can't be enchanted by other Auras » (celle qui le dit reste). */
export function attacheInterdite(g: GameState, host: CardInstance, objet: CardInstance): boolean {
  const keywords = grantedTo(g, host).keywords;
  if (/\bEquipment\b/.test(typeLineOf(g, objet))) return objetInterdit(keywords, "equiper");
  if (!objetInterdit(keywords, "enchanter")) return false;
  const donneuses = battlefield(g).filter((c) => c.attachedTo === host.instanceId && staticsOf(g, c).some((s) => s.kind === "attached" && objetInterdit(s.keywords, "enchanter")));
  return donneuses.length === 0 || donneuses.some((c) => c.instanceId !== objet.instanceId);
}


/** Un effet restreint-il l'activation des capacités d'un joueur ou d'un nom de carte (`activationRestriction` a quelque chose à dire) ? */
export function activationsRestreintes(g: GameState): boolean {
  const genres: StaticAbility["kind"][] = ["interdit", "cantActivateChosenName", "opponentsCantCastOnYourTurn"];
  return !!g.interdictions?.length || [...battlefield(g), ...emblems(g)].some((c) => staticsOfOrEmblem(g, c).some((s) => genres.includes(s.kind)));
}


/** Grand Abolisher : pourquoi ce joueur ne peut pas activer les capacités de ce permanent (pendant le tour de l'adversaire qui le contrôle), ou `null`. */
export function activationRestriction(g: GameState, playerId: PlayerId, card: CardInstance, /** La capacité ; par défaut, une capacité de mana. */ cap: { mana: boolean; loyaute: boolean } = { mana: true, loyaute: false }): string | null {
  const interdit = activerInterdit(g, playerId, { ...cap, zone: card.zone });
  if (interdit) return interdit;
  const type = typeLineOf(g, card).toLowerCase();
  // Phyrexian Revoker : « Activated abilities of sources with the chosen name can't be activated. »
  const nom = g.cardData[card.cardId]?.faces?.[card.faceIndex]?.name ?? g.cardData[card.cardId]?.name;
  if (nom) {
    for (const owner of g.turnOrder) {
      for (const id of g.players[owner]!.zones.battlefield) {
        const src = g.cards[id]!;
        if (src.chosenType && src.chosenType.toLowerCase() === nom.toLowerCase() && staticsOfKind(g, src, "cantActivateChosenName").some((s) => s.kind === "cantActivateChosenName" && !(s.saufMana && cap.mana))) return `${g.cardData[src.cardId]?.name ?? "?"} : les capacités activées de ${nom} ne peuvent pas être activées.`;
      }
    }
  }
  for (const owner of g.turnOrder) {
    if (owner === playerId || g.turn.activePlayerId !== owner || areTeammates(g, owner, playerId)) continue;
    for (const id of g.players[owner]!.zones.battlefield) {
      const src = g.cards[id]!;
      for (const s of staticsOfKind(g, src, "opponentsCantCastOnYourTurn")) {
        if (s.abilitiesOf?.some((t) => new RegExp(`\\b${t}\\b`).test(type))) return `${g.cardData[src.cardId]?.name ?? "?"} : tu ne peux pas activer les capacités de ${g.cardData[card.cardId]?.name ?? "ce permanent"} pendant le tour de ${g.players[owner]!.name}.`;
      }
    }
  }
  return null;
}


/**
 * Damping Engine : le permanent qui empêche ce joueur de jouer des terrains (`what` = "land") ou de lancer un sort de cette ligne de type, ou `null`.
 * Le joueur doit contrôler strictement plus de permanents que chaque autre joueur encore en jeu ; sacrifier un permanent lève l'effet jusqu'à la fin du tour.
 */
export function mostPermanentsBan(g: GameState, playerId: PlayerId, what: "land" | string): { name: string; sacrificeToIgnore: boolean } | null {
  const me = g.players[playerId];
  if (!me || me.ignoresMostPermanentsTurn === g.turn.number) return null;
  const type = what.toLowerCase();
  for (const owner of g.turnOrder) {
    for (const id of g.players[owner]!.zones.battlefield) {
      const card = g.cards[id]!;
      for (const s of staticsOfKind(g, card, "cantWhileMostPermanents")) {
        if (s.kind !== "cantWhileMostPermanents") continue;
        if (what === "land" ? !s.land : !s.spells.some((t) => new RegExp(`\\b${t}\\b`).test(type))) continue;
        const others = g.turnOrder.filter((p) => p !== playerId && !g.players[p]!.hasConceded);
        if (others.every((p) => g.players[p]!.zones.battlefield.length < me.zones.battlefield.length)) return { name: g.cardData[card.cardId]?.name ?? "?", sacrificeToIgnore: s.sacrificeToIgnore };
      }
    }
  }
  return null;
}


/** Pourquoi ce joueur ne peut pas lancer ce sort (Steel Golem, Moderation…), ou `null`. */
export function castRestriction(g: GameState, playerId: PlayerId, typeLine: string, spellsThisTurn: number, spellName?: string, /** Le sort tel qu'il sera sur la pile (couleurs, valeur de mana, zone d'où il part). */ sort?: SortLance): string | null {
  return withReadOnlyLayers(g, () => castRestrictionIn(g, playerId, typeLine, spellsThisTurn, spellName, sort));
}

function castRestrictionIn(g: GameState, playerId: PlayerId, typeLine: string, spellsThisTurn: number, spellName?: string, sort?: SortLance): string | null {
  const type = typeLine.toLowerCase();
  const interdit = lancerInterdit(g, playerId, sort ?? { typeLine, colors: [], manaValue: 0, zone: "hand", ...(spellName ? { name: spellName } : {}) });
  if (interdit) return interdit;
  // Nevermore : « Spells with the chosen name can't be cast. »
  if (spellName) {
    for (const owner of g.turnOrder) {
      for (const id of g.players[owner]!.zones.battlefield) {
        const card = g.cards[id]!;
        if (card.chosenType && card.chosenType.toLowerCase() === spellName.toLowerCase() && staticsOfKind(g, card, "cantCastChosenName").length > 0) return `${g.cardData[card.cardId]?.name ?? "?"} : les sorts nommés « ${spellName} » ne peuvent pas être lancés.`;
      }
    }
  }
  // Know Evil, Choose Your Champion : interdiction jusqu'au prochain tour d'un joueur ; Silence : ce tour.
  const kind = /\bcreature\b/.test(type) ? "creatureSpells" : "noncreatureSpells";
  const ban = g.playerBans?.find((b) => b.playerId === playerId && b.what === kind && (b.turn === undefined || b.turn === g.turn.number));
  if (ban) return `${ban.source} t'empêche de lancer ce sort ${ban.forever ? "pour le reste de la partie" : ban.untilTurnOf ? `jusqu'au prochain tour de ${g.players[ban.untilTurnOf]?.name ?? "?"}` : "ce tour"}.`;
  // Damping Engine : « A player who controls more permanents than each other player can't … cast artifact, creature, or enchantment spells. »
  const plusDePermanents = mostPermanentsBan(g, playerId, typeLine);
  if (plusDePermanents) return `${plusDePermanents.name} : tu contrôles plus de permanents que chaque autre joueur, tu ne peux pas lancer ce sort.`;
  // Angelic Arbiter : « Each opponent who attacked with a creature this turn can't cast spells. »
  const gardien = cantAfterDoing(g, playerId, "cast");
  if (gardien) return `${gardien} : tu as attaqué ce tour, tu ne peux plus lancer de sort.`;
  // Voice of Victory, Ethersworn Canonist : les restrictions des permanents de tous les joueurs.
  const record = g.players[playerId]!.castHistory;
  const castNonartifact = record?.turn === g.turn.number && record.spells.some((r) => !/\bartifact\b/i.test(r.typeLine));
  for (const owner of g.turnOrder) {
    for (const card of commandObjectsOf(g, owner)) {
      // I Bask in Your Silent Awe : machination face visible (904.8).
      if (spellsThisTurn >= 1 && owner !== playerId && !areTeammates(g, owner, playerId) && staticsOfOrEmblem(g, card).some((s) => s.kind === "oneSpellPerTurn" && s.opponents)) return `${g.cardData[card.cardId]?.name ?? "?"} : un seul sort par tour.`;
    }
    for (const id of g.players[owner]!.zones.battlefield) {
      const card = g.cards[id]!;
      for (const s of staticsOf(g, card)) {
        const name = g.cardData[card.cardId]?.name ?? "?";
        // Phyrexian Censor : seuls les sorts qui ne sont pas de ce sous-type comptent, pour tous les joueurs.
        if (s.kind === "oneSpellPerTurn" && s.sauf) {
          const hors = (ligne: string) => !new RegExp(`\\b${s.sauf}\\b`, "i").test(ligne);
          if (hors(typeLine) && record?.turn === g.turn.number && record.spells.some((r) => hors(r.typeLine))) return `${name} : un seul sort non-${s.sauf} par tour.`;
        }
        if (s.kind === "oneSpellPerTurn" && s.opponents && spellsThisTurn >= 1 && owner !== playerId && !areTeammates(g, owner, playerId)) return `${name} : un seul sort par tour.`;
        if (s.kind === "opponentsCantCastOnYourTurn" && (!s.when || staticConditionHolds(g, s.when, card)) && owner !== playerId && g.turn.activePlayerId === owner && !areTeammates(g, owner, playerId)) return `${name} : tu ne peux pas lancer de sort pendant le tour de ${g.players[owner]!.name}.`;
        if (s.kind === "oneNonartifactSpellPerTurn" && castNonartifact && !/\bartifact\b/i.test(type)) return `${name} : tu as déjà lancé un sort non-artefact ce tour.`;
      }
    }
  }
  for (const id of g.players[playerId]!.zones.battlefield) {
    const card = g.cards[id]!;
    for (const s of staticsOf(g, card)) {
      const name = g.cardData[card.cardId]?.name ?? "?";
      if (s.kind === "cantCast" && s.types.some((t) => (t.startsWith("non") ? !type.includes(t.slice(3)) : new RegExp(`\\b${t}\\b`).test(type)))) {
        return `${name} t'empêche de lancer ce sort.`;
      }
      if (s.kind === "oneSpellPerTurn" && !s.opponents && !s.sauf && spellsThisTurn >= 1) return `${name} : un seul sort par tour.`;
    }
  }
  return null;
}


/** Les statiques `kind` de tous les permanents (Grafdigger's Cage, Soulless Jailer : elles valent pour tous les joueurs). */
function staticsOfBattlefield<K extends "noEnterFrom" | "noCastFrom">(g: GameState, kind: K): Extract<StaticAbility, { kind: K }>[] {
  const out: Extract<StaticAbility, { kind: K }>[] = [];
  for (const owner of g.turnOrder) for (const id of g.players[owner]!.zones.battlefield) for (const s of staticsOf(g, g.cards[id]!)) if (s.kind === kind) out.push(s as Extract<StaticAbility, { kind: K }>);
  return out;
}

const typeMatches = (type: string, types: string[], notTypes: string[]) => (types.length === 0 || types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(type))) && !notTypes.some((t) => new RegExp(`\\b${t}\\b`, "i").test(type));

/** Grafdigger's Cage, Weathered Runestone, Soulless Jailer : cette carte ne peut pas arriver sur le champ de bataille depuis ce cimetière / cette bibliothèque (le sort lancé ne passe pas par là : il vient de la pile). */
export function cantEnterFrom(g: GameState, card: CardInstance, from: string): boolean {
  if (from !== "graveyard" && from !== "library") return false;
  const statics = staticsOfBattlefield(g, "noEnterFrom");
  if (statics.length === 0) return false;
  const type = cardTypeLine(g, card);
  return statics.some((s) => s.zones.includes(from) && typeMatches(type, s.types.length === 0 ? ["artifact", "creature", "enchantment", "land", "planeswalker", "battle"] : s.types, s.notTypes));
}

/** « Players can't cast spells from graveyards or libraries » : raison pour laquelle ce sort ne peut pas être lancé depuis cette zone, ou `null`. */
export function castZoneRestriction(g: GameState, zone: string, typeLine: string): string | null {
  if (zone !== "graveyard" && zone !== "library" && zone !== "exile") return null;
  for (const s of staticsOfBattlefield(g, "noCastFrom")) if (s.zones.includes(zone) && typeMatches(typeLine, s.types, s.notTypes)) return "Un permanent empêche de lancer des sorts depuis cette zone.";
  return null;
}


/** Nombre de terrains que ce joueur peut jouer ce tour (1 + Aesi, Azusa… + Explore). */
export function landPlaysAllowed(g: GameState, playerId: PlayerId): number {
  const player = g.players[playerId]!;
  let n = 1;
  for (const id of player.zones.battlefield) {
    for (const s of staticsOf(g, g.cards[id]!)) if (s.kind === "extraLandPlays" && !s.everyone && (!s.when || staticConditionHolds(g, s.when, g.cards[id]!))) n += s.count;
  }
  // My Tendrils Run Deep : une machination face visible (904.8).
  for (const c of commandObjectsOf(g, playerId)) for (const s of staticsOfOrEmblem(g, c)) if (s.kind === "extraLandPlays" && !s.everyone) n += s.count;
  // Rites of Flourishing : chaque joueur, quel que soit le contrôleur.
  for (const c of Object.values(g.cards)) {
    if (c.zone !== "battlefield") continue;
    for (const s of staticsOf(g, c)) if (s.kind === "extraLandPlays" && s.everyone && (!s.when || staticConditionHolds(g, s.when, c))) n += s.count;
  }
  if (player.extraLands?.turn === g.turn.number) n += player.extraLands.count;
  return n;
}


/** Un permanent empêche-t-il ce joueur de jouer des terrains (Aggressive Mining) ? */
export function cantPlayLands(g: GameState, playerId: PlayerId, /** D'où viendrait le terrain. */ zone?: string, carte?: CardInstance): boolean {
  return terrainInterdit(g, playerId, zone, carte) || controls(g, playerId, "cantPlayLands") || mostPermanentsBan(g, playerId, "land") !== null;
}


/** Le joueur peut-il jouer des terrains depuis son cimetière (Conduit of Worlds) ? */
/** Ce sort peut-il se lancer comme s'il avait le flash grâce à un permanent (Shimmer Myr, Raff Capashen, Quick Sliver, Yeva) ? */
export function flashAllowed(g: GameState, playerId: PlayerId, spell: { typeLine: string; colors: string[]; oracleText?: string }): boolean {
  return withReadOnlyLayers(g, () => flashAllowedIn(g, playerId, spell));
}

function flashAllowedIn(g: GameState, playerId: PlayerId, spell: { typeLine: string; colors: string[]; oracleText?: string }): boolean {
  const typeLine = spell.typeLine;
  const type = typeLine.toLowerCase();
  const historic = /\b(artifact|legendary)\b|\bsaga\b/.test(type);
  for (const owner of g.turnOrder) {
    for (const id of [...g.players[owner]!.zones.battlefield, ...emblems(g).filter((e) => e.controllerId === owner).map((e) => e.instanceId)]) {
      for (const s of staticsOfOrEmblem(g, g.cards[id]!)) {
        if (s.kind !== "flashFor") continue;
        if (owner !== playerId && !s.everyone) continue;
        if (s.whileTapped && !g.cards[id]!.tapped) continue;
        if (s.finTourAdverse && !(g.turn.step === "end" && g.turn.activePlayerId !== owner && !areTeammates(g, owner, g.turn.activePlayerId))) continue;
        if (s.when && !staticConditionHolds(g, s.when, g.cards[id]!)) continue;
        if (s.afterOpponentCast && !g.turnOrder.some((id) => id !== playerId && !areTeammates(g, id, playerId) && g.players[id]!.castHistory?.turn === g.turn.number && (g.players[id]!.castHistory?.spells.length ?? 0) > 0)) continue;
        if (s.classes && !s.classes.some((c) => spellClassMatches(c, spell))) continue;
        if (s.premierDuTour) {
          const lances = g.players[playerId]!.castHistory;
          if (lances?.turn === g.turn.number && lances.spells.some((r) => s.types.every((t) => new RegExp(`\\b${t}\\b`, "i").test(r.typeLine)))) continue;
        }
        if (s.historic ? historic : s.types.every((t) => (t.startsWith("non") ? !type.includes(t.slice(3)) : new RegExp(`\\b${t}\\b`).test(type)))) return true;
      }
    }
  }
  // « You may cast creature spells this turn as though they had flash » (Winding Canyons, Complete the Circuit) : effets de ce tour.
  const grants = g.players[playerId]!.flashGrants;
  return !!grants?.some((x) => x.turn === g.turn.number && (x.classes.length === 0 || x.classes.some((c) => spellClassMatches(c, spell))));
}


/** « The next creature spell you cast this turn can be cast as though it had flash » : consomme ce don une fois le sort lancé. */
export function consumeFlashGrant(g: GameState, playerId: PlayerId, spell: { typeLine: string; colors: string[]; oracleText?: string }): void {
  const p = g.players[playerId]!;
  if (!p.flashGrants) return;
  const i = p.flashGrants.findIndex((x) => x.turn === g.turn.number && x.next && (x.classes.length === 0 || x.classes.some((c) => spellClassMatches(c, spell))));
  if (i >= 0) p.flashGrants.splice(i, 1);
  p.flashGrants = p.flashGrants.filter((x) => x.turn === g.turn.number);
}


/** Le sort lui-même se lance-t-il avec le flash depuis la main ? Rend le mana ajouté au coût (« if you pay {2} more »), ou `null` s'il ne le peut pas. */
export function selfFlashCost(g: GameState, playerId: PlayerId, card: CardInstance, faceIndex: number, x: number, extraPaid = false): { cost: string; sacrifice: boolean; engager?: { filter: PermanentFilter; count: number } } | null {
  const source = { ...card, controllerId: playerId };
  for (const s of staticsOfData(g.cardData[card.cardId], faceIndex)) {
    if (s.kind !== "selfFlash") continue;
    if (s.maxX !== undefined && x > s.maxX) continue;
    if (s.ifExtra && !extraPaid) continue;
    if (s.when && !staticConditionHolds(g, s.when, source)) continue;
    return { cost: s.extraCost ?? "", sacrifice: !!s.sacrificeOffTiming, ...(s.engager ? { engager: s.engager } : {}) };
  }
  return null;
}


/** Le moment d'un « Cast ~ only … » ou d'un « Activate only … » (étapes, tour, « you've been attacked this step », condition). */
export function momentTient(g: GameState, s: Extract<StaticAbility, { kind: "castWhen" }>, playerId: PlayerId, source: CardInstance): boolean {
  const mine = isActivePlayer(g, playerId);
  // « before attackers / blockers are declared » : seulement avant ceux de la première phase de combat du tour.
  if (s.steps?.includes("untap") && !s.steps.includes("endCombat") && (g.turn.combats ?? 0) > 1) return false;
  return (!s.steps || s.steps.includes(g.turn.step)) &&
    (s.turn === undefined || (s.turn === "you" ? mine : !mine)) &&
    (!s.attacked || Object.values(g.combat?.attackers ?? {}).includes(playerId)) &&
    (!s.when || staticConditionHolds(g, s.when, source));
}

/** « Cast ~ only during combat… » : message d'erreur (en français) si le sort ne peut pas être lancé maintenant, sinon `null`. */
export function castWhenError(g: GameState, playerId: PlayerId, card: CardInstance, faceIndex: number): string | null {
  const source = { ...card, controllerId: playerId };
  for (const s of staticsOfData(g.cardData[card.cardId], faceIndex)) {
    if (s.kind === "castWhen" && !momentTient(g, s, playerId, source)) return `Ce sort ne se lance que ${s.label}.`;
  }
  return null;
}


/** Teferi, Mage of Zhalfir / Dosan : ce joueur est-il limité à lancer des sorts à vitesse de rituel, ou seulement pendant son tour ? */
export function castTimingRestriction(g: GameState, playerId: PlayerId): "sorcery" | "ownTurn" | null {
  let found: "sorcery" | "ownTurn" | null = null;
  for (const owner of g.turnOrder) {
    const opponent = owner !== playerId && !areTeammates(g, owner, playerId);
    for (const id of g.players[owner]!.zones.battlefield) {
      for (const s of staticsOfKind(g, g.cards[id]!, "castTiming")) {
        if (s.kind !== "castTiming") continue;
        if (s.who === "opponents" && !opponent) continue;
        if (s.mode === "sorcery") return "sorcery";
        found = "ownTurn";
      }
    }
  }
  return found;
}


export function landsFromGraveyard(g: GameState, playerId: PlayerId): boolean {
  return controls(g, playerId, "landsFromGraveyard");
}


/** Trouble in Pairs : un adversaire de ce joueur l'empêche-t-il de commencer un tour supplémentaire ? (le nom du contrôleur, ou null) */
export function extraTurnSkippedBy(g: GameState, playerId: PlayerId): PlayerId | null {
  const all = g.turnOrder.find((id) => !g.players[id]!.hasConceded && controls(g, id, "allSkipExtraTurns"));
  if (all) return all;
  return g.turnOrder.find((id) => id !== playerId && !g.players[id]!.hasConceded && !areTeammates(g, id, playerId) && controls(g, id, "opponentsSkipExtraTurns")) ?? null;
}


/** Transcendence : ce joueur ne perd pas la partie pour avoir 0 point de vie ou moins. */
export function noLoseAtZeroLife(g: GameState, playerId: PlayerId): boolean {
  if (!controls(g, playerId, "noLoseAtZeroLife")) return false;
  // Pact Weapon : seulement tant qu'elle est attachée (un Équipement ne reste attaché qu'à une créature, 704.5n).
  const attache = (c: CardInstance) => staticsOfKind(g, c, "noLoseAtZeroLife").some((s) => s.kind === "noLoseAtZeroLife" && s.attache);
  const porteurs = g.players[playerId]!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => staticsOfKind(g, c, "noLoseAtZeroLife").length > 0);
  return porteurs.length === 0 || porteurs.some((c) => !attache(c) || (!!c.attachedTo && g.cards[c.attachedTo]?.zone === "battlefield"));
}


/** The Masamune : la capacité donnée à la créature équipée (603.2d). */
export const doubleLesMorts = (texte: string): boolean => /^if a creature dying causes a triggered ability of (?:this creature|~) or an emblem you own to trigger, that ability triggers an additional time\.?$/i.test(texte);

/** Cloudsteel Kirin : la capacité donnée à la créature équipée. */
export const protegeLaPartie = (texte: string): boolean => /^you can't lose the game and your opponents can't win the game\.?$/i.test(texte);

/** Angel's Grace : la règle d'un sort pour ce tour (un objet de la zone de commandement) protège la partie comme Platinum Angel. */
const parUnEmbleme = (g: GameState, playerId: PlayerId, quoi: "lose" | "opponentsCantWin"): boolean => emblems(g).some((c) => c.controllerId === playerId && staticsOfOrEmblem(g, c).some((s) => s.kind === "gameShield" && s[quoi]));

/** 104.3b : ce joueur ne peut pas perdre la partie (Platinum Angel, Herald of Eternal Dawn, ou un effet du tour : Everybody Lives!). La concession reste toujours possible (104.3a). */
export function cantLoseGame(g: GameState, playerId: PlayerId): boolean {
  const p = g.players[playerId];
  if (!p || p.hasConceded) return false;
  if (p.cantLoseGameTurn === g.turn.number) return true;
  // Abyssal Persecutor : ses adversaires ne peuvent pas perdre.
  if (battlefield(g).some((c) => c.controllerId !== playerId && !areTeammates(g, c.controllerId, playerId) && staticsOfKind(g, c, "gameShield").some((s) => s.persecuteur))) return true;
  return p.zones.battlefield.some((id) => staticsOfKind(g, g.cards[id]!, "gameShield").some((s) => s.lose)) || parUnEmbleme(g, playerId, "lose") || donneParUnAttache(g, playerId, protegeLaPartie);
}


/** 104.2b : ce joueur ne peut pas gagner la partie (un adversaire contrôle Platinum Angel, Herald of Eternal Dawn…, ou un effet du tour). */
export function cantWinGame(g: GameState, playerId: PlayerId): boolean {
  if (g.players[playerId]?.cantWinGameTurn === g.turn.number) return true;
  if (g.players[playerId]?.zones.battlefield.some((id) => staticsOfKind(g, g.cards[id]!, "gameShield").some((s) => s.persecuteur))) return true;
  return g.turnOrder.some((id) => id !== playerId && !g.players[id]!.hasConceded && !areTeammates(g, id, playerId)
    && (g.players[id]!.zones.battlefield.some((cid) => staticsOfKind(g, g.cards[cid]!, "gameShield").some((s) => s.opponentsCantWin)) || parUnEmbleme(g, id, "opponentsCantWin") || donneParUnAttache(g, id, protegeLaPartie)));
}


/** Solemnity : un permanent sur le champ de bataille empêche-t-il les joueurs de recevoir des marqueurs ? */
export function playersCantGetCounters(g: GameState): boolean {
  return g.turnOrder.some((id) => !g.players[id]!.hasConceded && controls(g, id, "playersNoCounters"));
}


/** Solemnity : des marqueurs peuvent-ils être mis sur ce permanent (artefact, créature, enchantement, terrain) ? */
export function countersForbiddenOn(g: GameState, card: CardInstance, /** La sorte de marqueur (Blightbeetle n'interdit que les +1/+1). */ sorte?: string): boolean {
  if (card.zone !== "battlefield") return false;
  // Melira's Keepers, Blossombind : « can't have counters put on it ».
  if (objetInterdit(grantedTo(g, card).keywords, "marqueurs", sorte)) return true;
  const types = cardTypeLine(g, card).split("—")[0]!;
  for (const pid of g.turnOrder) {
    for (const id of g.players[pid]!.zones.battlefield) {
      for (const s of staticsOfKind(g, g.cards[id]!, "noCountersOn")) {
        if (s.kind === "noCountersOn" && s.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(types))) return true;
      }
    }
  }
  return false;
}


/** Narset, Parter of Veils : un adversaire du joueur l'empêche-t-il de piocher plus d'une carte par tour ? */
export function drawsLimitedToOne(g: GameState, playerId: PlayerId): boolean {
  return g.turnOrder.some((id) => id !== playerId && !areTeammates(g, id, playerId) && !g.players[id]!.hasConceded && controls(g, id, "opponentsDrawOne")) || battlefield(g).some((c) => staticsOfKind(g, c, "opponentsDrawOne").some((s) => s.kind === "opponentsDrawOne" && s.tous));
}


/** Angel of Jubilation : un permanent interdit-il à tous les joueurs de payer ce genre de coût pour lancer un sort ou activer une capacité (118.3) ? */
export function costPaymentBarred(g: GameState, what: "life" | "sacrificeCreatures" | "sacrificeNonland"): boolean {
  return g.turnOrder.some((id) => !g.players[id]!.hasConceded && g.players[id]!.zones.battlefield.some((cid) => {
    const c = g.cards[cid]!;
    return !c.faceDown && staticsOfKind(g, c, "cantPayCosts").some((s) => s.kind === "cantPayCosts" && (what === "life" ? s.life : what === "sacrificeCreatures" ? s.sacrificeCreatures : !!s.sacrificeNonland));
  }));
}


/** Un adversaire du joueur l'empêche-t-il de gagner des points de vie ? */
export function cantGainLife(g: GameState, playerId: PlayerId): boolean {
  return withReadOnlyLayers(g, () => cantGainLifeIn(g, playerId));
}

function cantGainLifeIn(g: GameState, playerId: PlayerId): boolean {
  return (
    gainInterdit(g, playerId) ||
    g.turnOrder.some((id) => id !== playerId && !areTeammates(g, id, playerId) && !g.players[id]!.hasConceded && controls(g, id, "opponentsCantGainLife")) ||
    g.turnOrder.some((id) => !g.players[id]!.hasConceded && controls(g, id, "playersCantGainLife"))
  );
}


/**
 * Combien de fois la perte de vie de ce joueur est multipliée (remplacement 614.1 : Bloodletter of Aclazotz). Chaque effet
 * s'applique une fois (614.5) : deux Bloodletter donnent « deux fois deux fois ». Seule une *perte* de vie est concernée, pas le paiement de PV (119.4).
 */
export function lifeLossMultiplier(g: GameState, playerId: PlayerId): number {
  return withReadOnlyLayers(g, () => lifeLossMultiplierIn(g, playerId));
}

function lifeLossMultiplierIn(g: GameState, playerId: PlayerId): number {
  const active = g.turn.activePlayerId;
  if (active === playerId || areTeammates(g, active, playerId)) return 1;
  let n = 1;
  for (const id of g.players[active]!.zones.battlefield) {
    for (const s of staticsOf(g, g.cards[id]!)) if (s.kind === "opponentsLoseDoubleLife") n *= 2;
  }
  return n;
}


/**
 * Wyll, Blade of Frontiers, Barbarian Class (614.1a) : nombre de dés en plus quand ce joueur lance des dés ; chaque effet ignore ensuite
 * le plus faible (706.6). Appliqués l'un après l'autre (616.1), deux effets donnent deux dés de plus et les deux plus faibles ignorés.
 */
export function extraDiceFor(g: GameState, playerId: PlayerId): number {
  let n = 0;
  for (const id of g.players[playerId]?.zones.battlefield ?? []) for (const s of staticsOf(g, g.cards[id]!)) if (s.kind === "extraDie") n++;
  return n;
}


/** Les cartes de la bibliothèque de `ownerId` que ce joueur peut regarder en y cherchant ; `null` s'il ne peut pas chercher (Mindlock Orb, Shadow of Doubt). */
export function fouillable(g: GameState, searcherId: PlayerId, ownerId: PlayerId, /** Le contrôleur du sort ou de la capacité qui fait chercher (le chercheur par défaut ; `null` : pas de cause à juger, Ashiok ne s'applique pas). */ causedBy?: PlayerId | null): CardInstanceId[] | null {
  if (g.noSearchTurn === g.turn.number) return null;
  let library = g.players[ownerId]!.zones.library;
  for (const pid of g.turnOrder) {
    if (g.players[pid]!.hasConceded) continue;
    const adverse = pid !== searcherId && !areTeammates(g, pid, searcherId);
    for (const id of g.players[pid]!.zones.battlefield) {
      const c = g.cards[id]!;
      if (c.faceDown) continue;
      const ignore = g.players[searcherId]!.ignoreInterditRecherche;
      if (!(ignore?.turn === g.turn.number && ignore.sources.includes(id)) && staticsOfKind(g, c, "cantSearch").some((s) => s.kind === "cantSearch" && (adverse || s.who === "all"))) return null;
      // Ashiok, Dream Render : un sort ou une capacité d'un adversaire ne peut pas faire chercher son propre contrôleur.
      const cause = causedBy === undefined ? searcherId : causedBy;
      if (adverse && cause === searcherId && staticsOfKind(g, c, "cantSearchCaused").length > 0) return null;
      if (adverse) for (const s of staticsOfKind(g, c, "searchOnlyTop")) if (s.kind === "searchOnlyTop") library = library.slice(0, s.count);
    }
  }
  return library;
}


/** Opposition Agent : le joueur qui contrôle `searcherId` pendant sa recherche (un adversaire qui contrôle l'Agent), s'il y en a un. */
export function searchHijacker(g: GameState, searcherId: PlayerId): PlayerId | undefined {
  for (const pid of g.turnOrder) {
    if (pid === searcherId || g.players[pid]!.hasConceded || areTeammates(g, pid, searcherId)) continue;
    for (const id of g.players[pid]!.zones.battlefield) {
      const c = g.cards[id]!;
      if (!c.faceDown && staticsOfKind(g, c, "searchHijack").some((s) => s.kind === "searchHijack")) return pid;
    }
  }
  return undefined;
}

setCannotLoseHook(cantLoseGame);


/**
 * « ~ can't attack (or block) unless you pay … », « Enchanted creature can't attack unless its controller pays … » (508.1h, 509.1d) : la taxe qui pèse sur cette
 * créature (la sienne et celles de ses Auras), payée à la déclaration par son contrôleur.
 */
export function combatTaxOn(g: GameState, card: CardInstance, what: "attack" | "block", bloquees: CardInstance[] = []): { generic: number; couts: ResolutionCost[] } {
  let generic = 0;
  const couts: ResolutionCost[] = [];
  const lire = (source: CardInstance, on: "self" | "enchanted" | "all" | "bloquerHote") => {
    for (const s of staticsOfKind(g, source, "combatTax")) {
      if (s.kind !== "combatTax" || s.on !== on || !s[what]) continue;
      if (s.filter && !matchesFilter(g, card, { ...s.filter, whose: "all" }, source)) continue;
      if (s.contre && !bloquees.some((a) => matchesFilter(g, a, { ...s.contre!, whose: "all" }, source))) continue;
      if (s.cout) {
        couts.push(s.cout);
        continue;
      }
      const n = s.parCompte ? countValue(g, s.parCompte, source) : s.per === "plusCounters" ? (card.counters["+1/+1"] ?? 0) : s.per === "hand" ? (g.players[source.controllerId]?.zones.hand.length ?? 0) : 1;
      generic += s.amount * n;
    }
  };
  lire(card, "self");
  for (const other of battlefield(g)) {
    if (other.attachedTo === card.instanceId) lire(other, "enchanted");
    lire(other, "all");
    if (bloquees.some((a) => a.instanceId === other.attachedTo)) lire(other, "bloquerHote");
  }
  return { generic, couts };
}


/** Archangel of Tithes, Heat Wave : taxe de blocage (509.1d) que paie le contrôleur de ce bloqueur pour bloquer cet attaquant. */
export function blockTaxFor(g: GameState, blocker: CardInstance, attacker: CardInstance): { generic: number; mana: string; life: number } {
  let generic = 0;
  let mana = "";
  let life = 0;
  // War Cadence : la règle de ce tour est un emblème temporaire.
  for (const source of [...battlefield(g), ...emblems(g)]) {
    for (const s of source.zone === "command" ? staticsOfOrEmblem(g, source) : staticsOfKind(g, source, "blockTax")) {
      if (s.kind !== "blockTax") continue;
      if (s.yours && attacker.controllerId !== source.controllerId) continue;
      if (s.when && !staticConditionHolds(g, s.when, source)) continue;
      if (s.filter && !matchesFilter(g, blocker, { ...s.filter, whose: "all" }, source)) continue;
      generic += s.amount;
      mana += s.mana ?? "";
      life += s.life ?? 0;
    }
  }
  return { generic, mana, life };
}

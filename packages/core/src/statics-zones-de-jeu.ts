import { areTeammates, isActivePlayer } from "./modes.js";
import { permissionDeSoi, permissionPour, sortPermis, type OptionDeJeu } from "./permissions-de-jouer.js";
import type { AdditionalCost, AltPart } from "./effects-types-sorts.js";
import { NUMBER_WORDS } from "./text.js";
import type { CardData, CardInstance, CardInstanceId, GameState, PlayerId } from "./types.js";
import { battlefield, emblems, staticsOf, staticsOfKind, staticsOfData, staticsOfOrEmblem } from "./statics-acces.js";
import { grantedAbilityTexts } from "./layers.js";
import { controls } from "./statics-mots-cles.js";
import { parseStaticCondition, staticConditionHolds } from "./statics-conditions.js";
import type { AvecPermission, StaticAbility, StaticCondition } from "./statics-types.js";
import { hasCreatureType, typeLineHasCreatureType } from "./statics-couts.js";
import { cardTypeLine, plusGrandGroupeDuMemeType, typesDeCreature } from "./statics-comptage.js";
import { manaValueOfCost } from "./mana.js";
import { RE_EPHEMERE_RITUEL, RE_ARTEFACT_LEGENDAIRE_SAGA } from "./motifs-types.js";
import { statiquesEnVigueur } from "./statiques-en-vigueur.js";


/** Une aura ou un équipement permet-il à cette créature d'attaquer comme si elle avait la célérité (Instill Energy) ? */
export function canAttackAsThoughHaste(g: GameState, card: CardInstance, /** Le joueur attaqué (lui-même ou un de ses planeswalkers) ; absent : au moins un ; `null` : une bataille. */ defenseur?: PlayerId | null): boolean {
  // Frenzied Saddlebrute : toute créature, contre les adversaires de son contrôleur.
  for (const a of statiquesEnVigueur(g, undefined, "attackAsHaste")) {
    if (!a.s.contreTesAdversaires || defenseur === null) continue;
    const vises = defenseur ? [defenseur] : g.turnOrder.filter((id) => !g.players[id]!.hasConceded && id !== card.controllerId && !areTeammates(g, id, card.controllerId));
    if (vises.some((id) => id !== a.controllerId && !areTeammates(g, id, a.controllerId))) return true;
  }
  for (const other of Object.values(g.cards)) {
    if (other.zone !== "battlefield" || other.attachedTo !== card.instanceId) continue;
    if (staticsOfKind(g, other, "attackAsHaste").some((s) => s.kind === "attackAsHaste" && !s.contreTesAdversaires)) return true;
  }
  return false;
}


/** Oracle of Mul Daya : la carte du dessus de la bibliothèque de ce joueur est révélée à tous. */
export function playsTopRevealed(g: GameState, playerId: PlayerId): boolean {
  return controls(g, playerId, "topRevealed") || g.turnOrder.some((id) => g.players[id]!.zones.battlefield.some((c) => staticsOfKind(g, g.cards[c]!, "topRevealed").some((s) => s.kind === "topRevealed" && !!s.tous)));
}


/** Le joueur peut-il regarder la carte du dessus de sa bibliothèque à tout moment (Realmwalker, Bolas's Citadel) ? */
export function looksAtTop(g: GameState, playerId: PlayerId): boolean {
  return controls(g, playerId, "lookTop") || g.players[playerId]?.playTopTurn?.turn === g.turn.number || regardeLeDessus(g, playerId);
}

/** Glowcap Lantern : une créature de ce joueur a reçu « You may look at the top card of your library any time » d'un permanent attaché (613.1f). */
function regardeLeDessus(g: GameState, playerId: PlayerId): boolean {
  return donneParUnAttache(g, playerId, (t) => /^you may look at the top card of your library any time\.?$/i.test(t));
}

/** Combien de fois ce permanent a reçu ce texte d'une Aura ou d'un Équipement (613.1f). */
export function donnesParLesAttaches(g: GameState, carte: CardInstance, dit: (texte: string) => boolean): number {
  if (!battlefield(g).some((o) => o.attachedTo === carte.instanceId && staticsOfKind(g, o, "attached").some((s) => s.grantText?.some(dit)))) return 0;
  return grantedAbilityTexts(g, carte).filter(dit).length;
}

/** Un permanent de ce joueur a-t-il reçu ce texte d'une Aura ou d'un Équipement (613.1f) ? */
export function donneParUnAttache(g: GameState, playerId: PlayerId, dit: (texte: string) => boolean): boolean {
  return battlefield(g).some((o) => {
    if (!o.attachedTo || g.cards[o.attachedTo]?.controllerId !== playerId) return false;
    // Le texte du permanent attaché d'abord (rapide), puis ce que la créature a vraiment reçu (couche 6).
    return staticsOfKind(g, o, "attached").some((s) => s.grantText?.some(dit)) && grantedAbilityTexts(g, g.cards[o.attachedTo]!).some(dit);
  });
}


/**
 * La carte du dessus de la bibliothèque peut-elle être jouée par ce joueur (Bolas's Citadel, Realmwalker) ? `lifeForMv` : le sort
 * se paie en PV égaux à sa valeur de mana. Quand deux effets conviennent, celui qui se paie en mana est préféré (approximation : le
 * joueur ne peut pas choisir de payer en PV avec Realmwalker en jeu).
 */
export function topPlayOption(g: GameState, card: CardInstance, playerId: PlayerId): { lifeForMv: boolean; mana: boolean; /** « If you cast a spell this way, … » (Elsha, Galea, Thundermane Dragon, Mikey & Don) : les permanents dont la permission ajoute quelque chose au sort. */ avec?: { sourceId: CardInstanceId; quoi: AvecPermission }[]; /** The Fourth Doctor : seule une permission « une fois par tour » s'applique : ce permanent la consomme. */ onceSource?: CardInstanceId; whenYouDo?: string; /** Falco Spara, Into the Pit : la permission demande un prix en plus. */ prix?: OptionDeJeu } | null {
  // `lifeForMv` : un effet permet de la lancer en payant des PV (Bolas's Citadel) ; `mana` : un effet permet de la lancer
  // en payant son coût (Realmwalker). Quand les deux s'appliquent, le joueur choisit lequel suivre (601.3).
  if (card.zone !== "library" || card.ownerId !== playerId || g.players[playerId]?.zones.library[0] !== card.instanceId) return null;
  const data = g.cardData[card.cardId];
  const typeLine = data?.faces?.[card.faceIndex]?.typeLine ?? data?.typeLine ?? "";
  const oracle = data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "";
  const land = /\bLand\b/.test(typeLine);
  let lifeForMv = false;
  let mana = false;
  let unlimited = false;
  let once: { id: CardInstanceId; text?: string } | undefined;
  const avec: { sourceId: CardInstanceId; quoi: AvecPermission }[] = [];
  for (const id of g.players[playerId]!.zones.battlefield) {
    const source = g.cards[id]!;
    for (const s of staticsOfKind(g, source, "playFromTop")) {
      if (s.kind !== "playFromTop") continue;
      if (land && !s.lands) continue;
      if (!land && s.noSpells) continue;
      if (!land && s.spellTypes && !s.spellTypes.some((t) => (t === "noncreature" ? !/\bCreature\b/.test(typeLine) : t === "colorless" ? (data?.colors.length ?? 0) === 0 : new RegExp(`\\b${t}\\b`, "i").test(typeLine)))) continue;
      if (s.maxPower !== undefined && !land && !(/^\d+$/.test(String(data?.faces?.[card.faceIndex]?.power ?? data?.power ?? "")) && Number(data?.faces?.[card.faceIndex]?.power ?? data?.power) <= s.maxPower)) continue;
      if (s.when && !staticConditionHolds(g, s.when, source)) continue;
      if (s.minPower !== undefined && !land && !(imprimee(data, card.faceIndex, "power") >= s.minPower)) continue;
      if (s.sousTypes && !land && !s.sousTypes.some((t) => aLeSousType(typeLine, oracle, t))) continue;
      if (s.spellSubtype && !land && !typeLineHasCreatureType(typeLine, oracle, s.spellSubtype)) continue;
      if (s.chosenType && (land || !source.chosenType || !/\bCreature\b/.test(typeLine) || !typeLineHasCreatureType(typeLine, oracle, source.chosenType))) continue;
      if (s.historic && !HISTORIC.test(typeLine)) continue;
      if (s.once) {
        if ((s.once === "yourTurn" && !isActivePlayer(g, playerId)) || source.altGrantTurn === g.turn.number) continue;
        if (!once) once = { id: source.instanceId, ...(s.whenYouDo ? { text: s.whenYouDo } : {}) };
        continue;
      }
      unlimited = true;
      if (s.avec && !land) avec.push({ sourceId: source.instanceId, quoi: s.avec });
      // Un terrain se joue sans coût : seul compte le fait qu'un effet le permette.
      if (s.lifeForMv && !land) lifeForMv = true;
      else mana = true;
    }
  }
  // Gwenom : « until end of turn, you may play cards from the top of your library » (effet de ce tour, sans source sur le champ de bataille).
  const temporaire = g.players[playerId]!.playTopTurn;
  if (temporaire?.turn === g.turn.number) {
    if (temporaire.lifeForMv && !land) lifeForMv = true;
    else mana = true;
    unlimited = true;
  }
  // Permissions lues en morceaux (Glarb, Errant and Giada ; Falco Spara, Into the Pit : un prix en plus).
  const autre = unlimited && mana ? null : permissionPour(g, card, playerId, card.faceIndex, "dessus");
  if (autre && !autre.extra && !autre.marqueurs && autre.sansLimite) return { lifeForMv, mana: true, ...(avec.length > 0 ? { avec } : {}) };
  if (autre && !unlimited && !once) return { lifeForMv: false, mana: true, ...(autre.sansLimite ? {} : { onceSource: autre.sourceId }), prix: autre };
  // Une permission « une fois par tour » ne sert que si aucune autre ne s'applique (le joueur garde ainsi son usage du tour).
  if (!unlimited && once) return { lifeForMv: false, mana: true, onceSource: once.id, ...(once.text ? { whenYouDo: once.text } : {}) };
  return lifeForMv || mana ? { lifeForMv, mana, ...(avec.length > 0 ? { avec } : {}) } : null;
}


const HISTORIC = RE_ARTEFACT_LEGENDAIRE_SAGA;


/** Force ou endurance imprimée d'une carte hors du champ de bataille (`*` compte pour 0, 208.2a) ; `NaN` si elle n'en a pas. */
function imprimee(data: CardData | undefined, faceIndex: number, quoi: "power" | "toughness"): number {
  const v = data?.faces?.[faceIndex]?.[quoi] ?? data?.[quoi];
  return v === undefined ? NaN : parseInt(String(v), 10) || 0;
}

/** Aura, Équipement : lus sur la ligne de type ; un type de créature compte aussi pour un changelin (702.73a). */
const aLeSousType = (typeLine: string, oracle: string, t: string): boolean => (/^(?:Aura|Equipment|Vehicle|Saga)$/.test(t) ? new RegExp(`\\b${t}\\b`).test(typeLine) : typeLineHasCreatureType(typeLine, oracle, t));

/** Haakon, Stromgald Scourge : la carte ne se lance que depuis le cimetière (101.2). */
export function castOnlyFromGraveyard(data: CardData | undefined, faceIndex = 0): boolean {
  return /^You may cast this card from your graveyard, but not from anywhere else\.?$/m.test(data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "");
}


/** « You may cast this card from your graveyard as long as … » : la condition (Marang River Prowler, Lightwheel Enhancements), ou `null`. */
export function conditionDepuisCimetiere(oracle: string): StaticCondition | null {
  const m = /^You may cast this card from your graveyard as long as (.+?)\.?$/m.exec(oracle);
  return m ? parseStaticCondition(m[1]!) : null;
}

/**
 * The Eighth Doctor : la carte du cimetière peut-elle être jouée (terrain historique) ou lancée (sort de permanent historique) grâce à un
 * permanent du joueur, une fois pendant chacun de ses tours ? Rend ce permanent (qui consomme son usage du tour) et si la carte gagne
 * « exile it instead » en arrivant.
 */
export function graveyardPlayOption(g: GameState, card: CardInstance, playerId: PlayerId, faceIndex = 0): (Omit<OptionDeJeu, "exileIfLeaves"> & { exileIfLeaves: boolean; /** Serra Paragon : la capacité donnée au permanent joué ainsi. */ gift?: string; /** Muldrotha : les types de permanent encore libres pour cette carte (un seul sera utilisé, au choix du joueur). */ freeTypes?: string[] }) | null {
  if (card.zone === "exile") return permissionDeSoi(g, card, playerId, faceIndex) ?? permissionPour(g, card, playerId, faceIndex, "exilAvec");
  if (card.zone !== "graveyard") return null;
  // Coram : une carte du cimetière d'un autre joueur, seulement si la permission le dit.
  if (card.ownerId !== playerId) return permissionPour(g, card, playerId, faceIndex, "cimetiere");
  const data = g.cardData[card.cardId];
  // Haakon : « You may cast this card from your graveyard, but not from anywhere else. » (l'interdiction ailleurs : `castOnlyFromGraveyard`).
  if (castOnlyFromGraveyard(data, faceIndex)) return { sourceId: card.instanceId, exileIfLeaves: false, self: true };
  // The Indomitable : « You may cast this card from your graveyard as long as you control three or more tapped Pirates and/or Vehicles. » (permission de la carte elle-même, sans limite par tour).
  const own = /^You may cast this card from your graveyard as long as you control (\w+) or more tapped (\w+?)s?(?: and\/or (\w+?)s?)?\.?$/im.exec(data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "");
  if (own) {
    const need = NUMBER_WORDS[own[1]!.toLowerCase()] ?? parseInt(own[1]!, 10);
    const kinds = [own[2]!, own[3]].filter((k): k is string => !!k);
    const n = g.players[playerId]!.zones.battlefield.filter((id) => {
      const c = g.cards[id]!;
      return c.tapped && kinds.some((k) => hasCreatureType(g, c, k) || new RegExp(`\\b${k}\\b`).test(cardTypeLine(g, c)));
    }).length;
    if (need && n >= need) return { sourceId: card.instanceId, exileIfLeaves: false, self: true };
  }
  // Gravecrawler : « You may cast this card from your graveyard as long as you control a Zombie. » (un permanent de ce sous-type ou de ce type).
  const ownKind = /^You may cast this card from your graveyard as long as you control an? ([A-Z][a-z]+)\.?$/m.exec(data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "");
  if (ownKind && g.players[playerId]!.zones.battlefield.some((id) => {
    const c = g.cards[id]!;
    return hasCreatureType(g, c, ownKind[1]!) || new RegExp(`\\b${ownKind[1]!}\\b`).test(cardTypeLine(g, c));
  })) return { sourceId: card.instanceId, exileIfLeaves: false, self: true };
  const soi = permissionDeSoi(g, card, playerId, faceIndex);
  if (soi) return soi;
  const tantQue = conditionDepuisCimetiere(data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "");
  if (tantQue && staticConditionHolds(g, tantQue, { ...card, controllerId: playerId })) return { sourceId: card.instanceId, exileIfLeaves: false, self: true };
  const typeLine = data?.faces?.[faceIndex]?.typeLine ?? data?.typeLine ?? "";
  // Forgotten Cellar, Yawgmoth's Will : permission du joueur pour tout le tour (sans limite de nombre ; terrains seulement si l'effet le dit).
  const turnWide = g.players[playerId]!.graveyardCastTurn;
  if (turnWide?.turn === g.turn.number && (turnWide.lands || !/\bLand\b/.test(typeLine))) return { sourceId: card.instanceId, exileIfLeaves: false, self: true };
  // Une permission qui ajoute une contrainte (arrive engagé, marqueur « finality », PV) ne sert que si aucune autre ne convient.
  let contrainte: ReturnType<typeof graveyardPlayOption> = null;
  // Les emblèmes et les règles de ce tour (Wrenn and Realmbreaker ; Liliana, Untouched by Death) donnent la même permission qu'un permanent (114.4).
  const siens = emblems(g).filter((e) => e.controllerId === playerId);
  for (const source of [...g.players[playerId]!.zones.battlefield.map((id) => g.cards[id]!), ...siens]) {
    for (const s of source.zone === "command" ? staticsOfOrEmblem(g, source) : staticsOfKind(g, source, "playFromGraveyard")) {
      if (s.kind !== "playFromGraveyard") continue;
      if (s.perType) {
        // Muldrotha : un terrain (type « Land ») et un sort de permanent de chaque autre type, une fois chacun par tour ; une carte à plusieurs types n'en utilise qu'un.
        if (!isActivePlayer(g, playerId) || RE_EPHEMERE_RITUEL.test(typeLine)) continue;
        const used = source.graveyardTypesUsed?.turn === g.turn.number ? source.graveyardTypesUsed.types : [];
        const kinds = /\bLand\b/.test(typeLine) ? ["Land"] : ["Artifact", "Battle", "Creature", "Enchantment", "Planeswalker"].filter((t) => new RegExp(`\\b${t}\\b`).test(typeLine));
        const freeTypes = kinds.filter((t) => !used.includes(t));
        if (freeTypes.length === 0) continue;
        return { sourceId: source.instanceId, exileIfLeaves: false, freeTypes };
      }
      if (s.once !== "always" && ((s.once === "yourTurn" && !isActivePlayer(g, playerId)) || source.altGrantTurn === g.turn.number)) continue;
      if (s.tonTour && !isActivePlayer(g, playerId)) continue;
      if (s.maxForceOuEndurance !== undefined && !(imprimee(data, faceIndex, "power") <= s.maxForceOuEndurance || imprimee(data, faceIndex, "toughness") <= s.maxForceOuEndurance)) continue;
      if (s.milledThisTurn && (/\bLand\b/.test(typeLine) || (card.graveyardCause?.kind !== "mill" || card.graveyardCause.turn !== g.turn.number))) continue;
      if (s.maxManaValue !== undefined && ((/\bLand\b/.test(typeLine) && !s.orLand) || (!/\bLand\b/.test(typeLine) && (data?.manaValue ?? 0) > s.maxManaValue))) continue;
      if (s.historic && !HISTORIC.test(typeLine)) continue;
      if (s.permanentOnly && RE_EPHEMERE_RITUEL.test(typeLine)) continue;
      // Gisa and Geralf : seulement les sorts de ces types (jamais un terrain) et de ce sous-type.
      if (s.spellTypes && (/\bLand\b/.test(typeLine) || !s.spellTypes[s.spellTypesAny ? "some" : "every"]((t) => new RegExp(`\\b${t}\\b`, "i").test(typeLine)))) continue;
      if (s.spellSubtype && !typeLineHasCreatureType(typeLine, data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "", s.spellSubtype)) continue;
      const option = { sourceId: source.instanceId, exileIfLeaves: s.exileIfLeaves, ...(s.once === "always" ? { sansLimite: true as const } : {}), ...(s.avec ? { avec: s.avec } : {}), ...(s.exileSpell ? { exileSpell: true } : {}), ...(s.gift ? { gift: s.gift } : {}) };
      if (!s.avec) return option;
      if (!contrainte || (!contrainte.sansLimite && option.sansLimite)) contrainte = option;
    }
  }
  const lue = permissionPour(g, card, playerId, faceIndex, "cimetiere");
  const meilleure = lue && (!contrainte || (!contrainte.sansLimite && lue.sansLimite)) ? lue : contrainte;
  if (meilleure) return meilleure;
  // Chainer : la permission du joueur, pour un seul sort ; elle ne sert que si aucune autre ne convient.
  const joueur = /\bLand\b/.test(typeLine) ? undefined : g.players[playerId]!.sortsDuCimetiere?.find((p) => p.turn === g.turn.number && p.types.every((t) => new RegExp(`\\b${t}\\b`, "i").test(typeLine)));
  return joueur ? { sourceId: card.instanceId, exileIfLeaves: false, duJoueur: joueur.types } : null;
}


/** Les coûts supplémentaires que demande la permission de jouer cette carte hors de la main, à choisir avec ceux du sort (601.2b). */
export function coutsDeLaPermission(g: GameState, card: CardInstance, playerId: PlayerId, faceIndex = 0): AdditionalCost[] {
  if (card.zone === "library") return topPlayOption(g, card, playerId)?.prix?.extra ?? [];
  return card.zone === "graveyard" || card.zone === "exile" ? (graveyardPlayOption(g, card, playerId, faceIndex)?.extra ?? []) : [];
}

/** Thousand-Year Elixir, Tyvar : les capacités activées de ses créatures ignorent le mal d'invocation (pas pour attaquer). */
export function abilitiesAsThoughHaste(g: GameState, playerId: PlayerId, cardId?: string): boolean {
  if (!controls(g, playerId, "abilitiesAsHaste")) return false;
  // Dynaheir : « other creatures you control » : pas la source elle-même.
  const siens = g.players[playerId]!.zones.battlefield.flatMap((id) => staticsOfKind(g, g.cards[id]!, "abilitiesAsHaste").map((s) => ({ id, s })));
  return siens.length === 0 || siens.some(({ id, s }) => !(s.kind === "abilitiesAsHaste" && s.autres && id === cardId));
}


/** Skemfar Shadowsage : le plus grand nombre de créatures du joueur qui ont un type de créature en commun. */
export function greatestCommonTypeCount(g: GameState, playerId: PlayerId): number {
  const creatures = (g.players[playerId]?.zones.battlefield ?? []).map((id) => g.cards[id]!).filter((c) => !c.faceDown && /\bCreature\b/.test(cardTypeLine(g, c)));
  return plusGrandGroupeDuMemeType(creatures.map((c) => typesDeCreature(g, c)));
}


/** Le type le plus fréquent parmi les créatures d'un joueur (le choix par défaut). */
export function mostCommonCreatureType(g: GameState, playerId: PlayerId): string {
  const counts = new Map<string, number>();
  for (const c of Object.values(g.cards)) {
    if (c.ownerId !== playerId || c.ability) continue;
    const typeLine = g.cardData[c.cardId]?.typeLine ?? "";
    if (!/\bCreature\b/.test(typeLine)) continue;
    for (const t of (typeLine.split("—")[1] ?? "").trim().split(/\s+/).filter(Boolean)) counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Elemental";
}


/**
 * Coûts alternatifs de mot-clé (« Dash {2}{B} », « Blitz {2}{R}{R} », « Spectacle {R} », « Surge {1}{R} ») :
 * le coût de mana à payer à la place du coût de mana du sort (702.109, 702.152, 702.137, 702.117).
 */
export function keywordAltCost(data: CardData | undefined, faceIndex: number, kind: "dash" | "blitz" | "spectacle" | "surge" | "mutate" | "prototype" | "emerge" | "prowl" | "bestow" | "warp" | "impending"): string | null {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  if (kind === "prototype") return prototypeInfo(data)?.cost ?? null;
  // Imminence (702.176a) : « Impending 4—{1}{G}{G} ».
  if (kind === "impending") return impendingInfo(data, faceIndex)?.cost ?? null;
  if (kind === "warp") return warpCost(text)?.mana ?? null;
  const word = { dash: "Dash", blitz: "Blitz", spectacle: "Spectacle", surge: "Surge", mutate: "Mutate", emerge: "Emerge", prowl: "Prowl", bestow: "Bestow", warp: "Warp" }[kind];
  if (kind === "blitz" && blitzParts(text).length > 0) return /^Blitz\s*[—–-]\s*((?:\{[^}]+\})+)/m.exec(text)![1]!;
  return new RegExp(`^${word}\\s*((?:\\{[^}]+\\})+)(?:\\s*\\(.*\\))?$`, "m").exec(text)?.[1] ?? null;
}


/**
 * Distorsion (702.185a) : « Warp {1}{R} » ou « Warp—{B}, Pay 2 life. » (Timeline Culler) : le mana et les autres coûts (PV…), payés avec lui ;
 * `null` si le texte ne se lit pas entièrement.
 */
export function warpCost(text: string): { mana: string; parts: AltPart[] } | null {
  const m = /^Warp\s*[—–-]?\s*((?:\{[^}]+\})+)((?:,\s*[^(\n]+?)*)\.?\s*(?:\(.*\))?$/m.exec(text);
  if (!m) return null;
  const parts: AltPart[] = [];
  for (const brut of m[2]!.split(/,\s*/).filter(Boolean)) {
    // Seul « Pay N life » est lu ici (pas de `lireMorceau` : il importerait `effects-support` en cycle).
    const pv = /^Pay (\d+) life\.?$/i.exec(brut);
    if (pv) parts.push({ kind: "life", amount: parseInt(pv[1]!, 10) });
    else return null;
  }
  return { mana: m[1]!, parts };
}


/**
 * Henzie : le blitz que ses permanents donnent à un sort de créature de ce joueur (702.152a) : son coût est le coût de mana du sort. `x` : le X annoncé (202.3e).
 */
export function blitzDonne(g: GameState, playerId: PlayerId, typeLine: string, coutDeMana: string, x = 0): string | null {
  if (!coutDeMana || !/\bCreature\b/.test(typeLine)) return null;
  const valeur = manaValueOfCost(coutDeMana) + x * (coutDeMana.match(/\{X\}/g)?.length ?? 0);
  return statiquesDuJoueur(g, playerId, "donneBlitz").some((s) => s.kind === "donneBlitz" && valeur >= s.minMv) ? coutDeMana : null;
}

/** Henzie : ce que les coûts de blitz de ce joueur coûtent en moins (par lancement d'un de ses commandants depuis la zone de commandement). */
export function reductionDeBlitz(g: GameState, playerId: PlayerId): number {
  const fois = Object.values(g.players[playerId]?.commanderCasts ?? {}).reduce((n, c) => n + c, 0);
  return statiquesDuJoueur(g, playerId, "blitzMoinsCher").reduce((n, s) => n + (s.kind === "blitzMoinsCher" ? s.montant * fois : 0), 0);
}

const statiquesDuJoueur = (g: GameState, playerId: PlayerId, genre: StaticAbility["kind"]): StaticAbility[] =>
  (g.players[playerId]?.zones.battlefield ?? []).flatMap((id) => (g.cards[id] ? staticsOfKind(g, g.cards[id]!, genre) : []));

/** Timeline Culler : « You may cast this card from your graveyard using its warp ability. » (702.185a ne vaut que depuis la main). */
export function warpFromGraveyard(data: CardData | undefined, faceIndex = 0): boolean {
  return /^You may cast this card from your graveyard using its warp ability\.?$/im.test(data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "");
}


/** Imminence (702.176a) : « Impending N—[coût] » : le nombre de marqueurs de temps et le coût, ou `null`. */
export function impendingInfo(data: CardData | undefined, faceIndex = 0): { count: number; cost: string } | null {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  const m = /^Impending (\d+)\s*[—–-]\s*((?:\{[^}]+\})+)/m.exec(text);
  return m ? { count: parseInt(m[1]!, 10), cost: m[2]! } : null;
}


/** Quilled Greatwurm : le nombre de marqueurs à retirer parmi ses créatures pour lancer la carte depuis le cimetière, ou `null`. */
export function graveyardCounterCost(data: CardData | undefined): number | null {
  const m = /^You may cast this card from your graveyard by removing (\w+) counters from among creatures you control in addition to paying its other costs\.?$/im.exec(data?.faces?.[0]?.oracleText ?? data?.oracleText ?? "");
  return m ? (NUMBER_WORDS[m[1]!.toLowerCase()] ?? (parseInt(m[1]!, 10) || null)) : null;
}


/** La cible d'un sort qui mute (702.140a) : vue du propriétaire du sort. */
export function mutateTarget(): import("./effects-types.js").TargetSpec {
  return { label: "créature non-Humain que tu possèdes", permanent: { types: ["creature"], notTypes: [], owner: "you", notSubtype: "Human" } };
}


/** Le coût de folie (« Madness {1}{R} », 702.35), ou `null`. */
export function madnessCost(data: CardData | undefined, faceIndex = 0): string | null {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  return /^Madness(?: |\s*[—–-]\s*)((?:\{[^}]+\})+)/m.exec(text)?.[1] ?? null;
}

/** La folie de cette carte, imprimée ou donnée par un permanent de son propriétaire (Falkenrath Gorger), avec les PV à payer. */
export function madnessCostFor(g: GameState, card: CardInstance): { mana: string; life?: number } | null {
  const data = g.cardData[card.cardId];
  const face = data?.faces?.[card.faceIndex] ?? data;
  const imprime = madnessCost(data, card.faceIndex);
  if (imprime) {
    const vie = /^Madness\s*[—–-]\s*(?:\{[^}]+\})+, Pay (\d+) life/m.exec(face?.oracleText ?? "");
    return { mana: imprime, ...(vie ? { life: parseInt(vie[1]!, 10) } : {}) };
  }
  const typeLine = face?.typeLine ?? "";
  const cout = face?.manaCost ?? "";
  if (!cout || !/\bCreature\b/.test(typeLine)) return null;
  const donnee = (g.players[card.ownerId]?.zones.battlefield ?? []).some((id) => staticsOf(g, g.cards[id]!).some((s) => s.kind === "madnessGrant" && typeLineHasCreatureType(typeLine, face?.oracleText ?? "", s.subtype)));
  return donnee ? { mana: cout } : null;
}

/** Blitz (702.152a) à coût composé (Sabin : « Blitz—{2}{R}{R}, Discard a card ») : la défausse se paie avec le mana. */
export function blitzParts(text: string): import("./effects-types-sorts.js").AltPart[] {
  return /^Blitz\s*[—–-]\s*(?:\{[^}]+\})+, Discard a card/m.test(text) ? [{ kind: "discard", count: 1 }] : [];
}

/** Sabin : « You may cast this card from your graveyard using its blitz ability. » */
export function blitzFromGraveyard(data: CardData | undefined, faceIndex = 0): boolean {
  return /^You may cast this card from your graveyard using its blitz ability/m.test(data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "");
}


/** Le coût de présage (« Foretell {5}{B}{B} »), ou `null`. */
/** Prototype (702.160a) : « Prototype {2}{R} — 3/2 » : autre coût de mana, couleur et taille. */
export function prototypeInfo(data: CardData | undefined): { cost: string; power: string; toughness: string } | null {
  const m = /^Prototype ((?:\{[^}]+\})+)\s*[—–-]\s*(\d+)\/(\d+)/m.exec(data?.oracleText ?? "");
  return m ? { cost: m[1]!, power: m[2]!, toughness: m[3]! } : null;
}


/** Après-coup (702.127) : l'index de la moitié qui a « Aftermath », ou `null`. */
export function aftermathFace(data: CardData | undefined): number | null {
  const i = data?.faces?.findIndex((f) => /^Aftermath\b/m.test(f.oracleText ?? "")) ?? -1;
  return i >= 0 ? i : null;
}


/** Miracle (702.94a) : « Miracle {1}{W} ». */
export function miracleCost(data: CardData | undefined): string | null {
  const m = /^Miracle ((?:\{[^}]+\})+)/m.exec(data?.oracleText ?? "");
  return m ? m[1]! : null;
}


/**
 * Le coût de miracle d'une carte en main : le sien (702.94a), sinon celui que lui donne un permanent de son propriétaire
 * (Aminatou, Veil Piercer : son coût de mana réduit de {4}, seul le générique baisse).
 */
export function miracleCostFor(g: GameState, card: CardInstance): string | null {
  const data = g.cardData[card.cardId];
  const own = miracleCost(data);
  const typeLine = data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "";
  // Molecule Man : « Nonland cards in your hand have miracle {0} » (une carte qui a déjà le miracle garde le coût le moins cher des deux : {0}).
  const siens = (g.players[card.ownerId]?.zones.battlefield ?? []).flatMap((id) => staticsOfKind(g, g.cards[id]!, "grantMiracle"));
  const fixe = siens.find((st) => st.mana && (st.type === "nonland" ? !/\bLand\b/.test(typeLine) : new RegExp(`\\b${st.type}\\b`, "i").test(typeLine)));
  if (fixe?.mana) return fixe.mana;
  if (own) return own;
  const cost = data?.faces?.[0]?.manaCost ?? data?.manaCost ?? "";
  for (const id of g.players[card.ownerId]?.zones.battlefield ?? []) {
    for (const st of staticsOf(g, g.cards[id]!)) {
      if (st.kind !== "grantMiracle") continue;
      const ok = st.type === "nonland" ? !/\bLand\b/.test(typeLine) : new RegExp(`\\b${st.type}\\b`, "i").test(typeLine);
      if (!ok) continue;
      let left = st.reduce;
      const reduced = cost.replace(/\{(\d+)\}/g, (_, n: string) => {
        const keep = Math.max(0, parseInt(n, 10) - left);
        left -= parseInt(n, 10) - keep;
        return keep > 0 ? `{${keep}}` : "";
      });
      return reduced || "{0}";
    }
  }
  return null;
}


/** Un coût alternatif donné à un sort par un permanent (118.9) ; `mana` et `energy` : ce qu'il faut payer. */
export interface CoutDonne { source: CardInstance; cost: "free" | "lifeForMv" | "mana" | "energy"; mana?: string; energy?: number; /** Aluren : lancé à ce coût, le sort l'est comme avec le flash. */ flash?: true }

/** Ce sort est-il « the next red or green creature spell you cast this turn » (`prochainSortGratuit`) ? */
export function sortOffert(g: GameState, playerId: PlayerId, typeLine: string, colors: string[]): boolean {
  const offert = g.players[playerId]?.prochainSortGratuit;
  return offert?.turn === g.turn.number && new RegExp(`\\b${offert.type}\\b`, "i").test(typeLine) && offert.colors.some((c) => colors.includes(c));
}

/**
 * Les coûts alternatifs que les permanents d'un joueur donnent à un sort qu'il lance (118.9) : sans payer son coût de mana
 * (Omniscience), ou en payant des PV égaux à sa valeur de mana (Demon of Fate's Design). « Once during each of your turns » :
 * seulement pendant son tour, une fois par tour et par permanent (`altGrantTurn`).
 */
export function grantedAltCosts(g: GameState, playerId: PlayerId, card: CardInstance, typeLine: string): CoutDonne[] {
  const zone = card.zone === "hand" ? "hand" : card.zone === "library" && g.players[playerId]?.zones.library[0] === card.instanceId ? "top" : card.zone;
  const out: CoutDonne[] = [];
  const mv = g.cardData[card.cardId]?.manaValue ?? 0;
  // Marshland Bloodcaster : « the next spell you cast this turn » : la permission vient d'une capacité, pas d'un permanent présent.
  const prochain = g.players[playerId]?.prochainSortEnPv;
  if (prochain?.turn === g.turn.number && g.cards[prochain.sourceId]) out.push({ source: g.cards[prochain.sourceId]!, cost: "lifeForMv" });
  // World War Hulk : le prochain sort de créature rouge ou vert, sans payer son coût de mana.
  const offert = g.players[playerId]?.prochainSortGratuit;
  if (offert && g.cards[offert.sourceId] && sortOffert(g, playerId, typeLine, g.cardData[card.cardId]?.colors ?? [])) out.push({ source: g.cards[offert.sourceId]!, cost: "free" });
  const main = g.players[playerId]?.mainGratuite;
  if (zone === "hand" && main?.turn === g.turn.number && g.cards[main.sourceId] && !/\bLand\b/.test(typeLine)) out.push({ source: g.cards[main.sourceId]!, cost: "free" });
  // Tamiyo, Field Researcher : l'emblème « You may cast spells from your hand without paying their mana costs ».
  for (const source of [...battlefield(g), ...emblems(g)]) {
    for (const st of staticsOfOrEmblem(g, source)) {
      if (st.kind !== "castAltGrant" || (source.controllerId !== playerId && !st.chacun)) continue;
      if (st.sorts && (/\bLand\b/.test(typeLine) || !st.sorts.some((s) => sortPermis(g, s, card, Math.max(0, g.cardData[card.cardId]?.faces?.findIndex((f) => f.typeLine === typeLine) ?? 0), source)))) continue;
      if (st.zones !== "any" && !(st.zones as string[]).includes(zone)) continue;
      if (st.spellTypes && !st.spellTypes.some((t) => new RegExp(`\\b${t}\\b`, "i").test(typeLine))) continue;
      if (st.spellSubtype && !new RegExp(`\\b${st.spellSubtype}\\b`).test(typeLine.split("—")[1] ?? "")) continue;
      if (st.colorless && (g.cardData[card.cardId]?.colors.length ?? 0) > 0) continue;
      if (st.oncePerTurn && ((!st.anyTurn && !isActivePlayer(g, playerId)) || source.altGrantTurn === g.turn.number)) continue;
      if (st.maxMvCounters !== undefined && (g.cardData[card.cardId]?.manaValue ?? 0) > (source.counters[st.maxMvCounters] ?? 0)) continue;
      out.push({ source, cost: st.cost, ...(st.flash ? { flash: true as const } : {}), ...(st.cost === "mana" ? { mana: st.mana ?? `{${mv}}` } : {}), ...(st.energy ? { energy: st.energy } : {}) });
    }
  }
  return out;
}


/** Complot (702.170a) : « Plot {1}{R} ». */
export function plotCost(data: CardData | undefined): string | null {
  const m = /^Plot ((?:\{[^}]+\})+)/m.exec(data?.oracleText ?? "");
  return m ? m[1]! : null;
}


export function foretellCost(data: CardData | undefined): string | null {
  const m = /^Foretell ((?:\{[^}]+\})+)/m.exec(data?.oracleText ?? "");
  return m ? m[1]! : null;
}


/**
 * Le coût de présage d'une carte de la main de `playerId` : le sien, sinon celui que donne un permanent qu'il contrôle
 * (Bohn : une carte non-terrain sans présage, son coût de mana moins le générique indiqué, 601.2f).
 */
export function foretellCostFor(g: GameState, playerId: PlayerId, data: CardData | undefined): string | null {
  const printed = foretellCost(data);
  if (printed || !data || /\bLand\b/.test(data.faces?.[0]?.typeLine ?? data.typeLine)) return printed;
  for (const c of g.players[playerId]?.zones.battlefield.map((id) => g.cards[id]!) ?? []) {
    const s = staticsOfKind(g, c, "grantForetell").find((x) => x.kind === "grantForetell");
    if (!s || s.kind !== "grantForetell") continue;
    let left = s.reduction;
    const cost = (data.faces?.[0]?.manaCost ?? data.manaCost).replace(/\{(\d+)\}/g, (_, n: string) => {
      const keep = Math.max(0, parseInt(n, 10) - left);
      left -= parseInt(n, 10) - keep;
      return keep > 0 ? `{${keep}}` : "";
    });
    return cost || "{0}";
  }
  return null;
}


/** Caller of the Hunt : « As an additional cost to cast this spell, choose a creature type. » : choisi seulement en lançant la carte (601.2b). */
export function typeChoisiEnCout(data: CardData | undefined, faceIndex = 0): boolean {
  return /^As an additional cost to cast this spell, choose a creature type\./m.test(data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "");
}


/** Ce que la carte fait choisir en arrivant (« As ~ enters, choose a creature type »). */
export function chooseTypeOf(data: CardData | undefined, faceIndex = 0): "creature" | "card" | "color" | "option" | "name" | null {
  // Un rituel ou un éphémère qui commence par « Choose a creature type. » (Haunting Voyage) : choisi en le lançant.
  const face = data?.faces?.[faceIndex];
  if (data && RE_EPHEMERE_RITUEL.test(face?.typeLine ?? data.typeLine) && /(?:^|\n)Choose a creature type\./.test(face?.oracleText ?? data.oracleText)) return "creature";
  if (typeChoisiEnCout(data, faceIndex)) return "creature";
  const s = staticsOfData(data, faceIndex).find((x) => x.kind === "chooseType");
  return s && s.kind === "chooseType" ? s.what : null;
}


/** Nombre de joueurs à choisir en arrivant (« As ~ enters, choose two players »), ou 0. */
export function choosePlayersOf(data: CardData | undefined, faceIndex = 0): number {
  const s = staticsOfData(data, faceIndex).find((x) => x.kind === "choosePlayers" && !x.onSet);
  return s && s.kind === "choosePlayers" ? s.count : 0;
}


/** Les choix nommés proposés en arrivant (« choose Mirran or Phyrexian »), ou `null`. */
/** Thriving Bluff : « choose a color other than red » : les couleurs permises (lettres WUBRG). */
export function chooseOptionsOf(data: CardData | undefined, faceIndex = 0): string[] | null {
  const s = staticsOfData(data, faceIndex).find((x) => x.kind === "chooseType" && (x.what === "option" || (x.what === "color" && x.options)));
  return s && s.kind === "chooseType" ? (s.options ?? null) : null;
}

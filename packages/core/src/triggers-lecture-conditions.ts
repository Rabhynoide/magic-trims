import { singularSubtypeName } from "./effects-filters.js";
import { parsePermanentFilterText } from "./effects.js";
import { NUMBER_WORDS } from "./text.js";
import { isCreatureSubtype, parseStaticCondition } from "./statics.js";
import { lireEvenement } from "./triggers-evenements.js";
import { parseConditionPieces, splitDuring } from "./trigger-pieces.js";
import type { Zone } from "./types.js";
import { type TriggerCondition, type Whose } from "./triggers-types.js";
import { parseCastFilter } from "./triggers-lancer.js";
import { RE_LA_TENTATION_DE_LANNEAU, RE_SORTIE_DU_CHAMP_DE_BATAILLE } from "./motifs-phrases.js";

export function whose(text: string): Whose | null {
  const t = text.toLowerCase();
  if (t === "you" || t === "your") return "you";
  // Archenemy : « At the beginning of your opponents' end step » = le tour (partagé) de l'équipe adverse (904.6).
  if (t === "an opponent" || t === "each opponent's" || t === "your opponents'") return "opponent";
  if (t === "a player" || t === "each" || t === "each player's") return "any";
  return null;
}


/** Lit la condition d'une capacité déclenchée (sans « When »/« Whenever »/« At »). */
export function parseTriggerCondition(text: string): TriggerCondition | null {
  let t = text.trim();
  // Wedding Ring : « an opponent who controls an artifact named ~ draws a card during their turn ».
  const named = /^an opponent who controls an? (?:artifact|permanent|creature|enchantment) named ~ (draws a card|gains life) during their turn$/i.exec(t);
  if (named) {
    const base = parseTriggerCondition(`an opponent ${named[1]}`);
    if (base && (base.on === "draw" || base.on === "lifeGain")) return { ...base, controlsSameName: true, theirTurn: true };
    return null;
  }
  let m: RegExpExecArray | null;
  // Aetherworks Marvel : « a permanent you control is put into a graveyard » : un permanent ne peut y aller que depuis le champ de bataille.
  if ((m = /^((?:an?|another) .+? you control) is put into a graveyard$/i.exec(t))) return parseTriggerCondition(`${m[1]} is put into a graveyard from the battlefield`);
  // Triarch Praetorian, Canoptek Tomb Sentinel, River Kelpie : « enters from a graveyard » (le permanent arrive depuis un cimetière, 400.6).
  // Flayer of the Hatebound : « this creature or another creature enters from your graveyard » (la carte venait du cimetière de son propriétaire : le contrôleur de la source).
  // Faldorn, Dread Wolf Herald : « a land you control enters from exile » (la carte arrive depuis l'exil, 400.6).
  // "Name Sticker" Goblin : « enters from anywhere other than a graveyard or exile ».
  if ((m = /^(.+?) enters(?: the battlefield)? from anywhere other than a graveyard( or exile)?$/i.exec(t))) {
    const base = parseTriggerCondition(`${m[1]} enters`);
    return base?.on === "enters" ? { ...base, pasDepuis: ["graveyard", ...(m[2] ? ["exile" as const] : [])] } : null;
  }
  // The Lost and the Damned : « a land you control enters from anywhere other than your hand ».
  if ((m = /^(.+?) enters(?: the battlefield)? from anywhere other than your hand$/i.exec(t))) {
    const base = parseTriggerCondition(`${m[1]} enters`);
    return base?.on === "enters" ? { ...base, pasDeLaMain: true } : null;
  }
  if ((m = /^(.+?) enters(?: the battlefield)? from exile$/i.exec(t))) {
    const base = parseTriggerCondition(`${m[1]} enters`);
    return base?.on === "enters" ? { ...base, fromExile: true } : null;
  }
  if ((m = /^(.+?) enters(?: the battlefield)? from (a|your) graveyard$/i.exec(t))) {
    const orSelf = /^~ or (another .+)$/i.exec(m[1]!);
    const base = parseTriggerCondition(`${m[1]} enters`) ?? (orSelf ? parseTriggerCondition(`${orSelf[1]} enters`) : null);
    if (base?.on === "enters") return { ...base, ...(orSelf && !base.orSelf ? { orSelf: true } : {}), fromGraveyard: true, ...(m[2]!.toLowerCase() === "your" ? { fromYourGraveyard: true } : {}) };
    return null;
  }
  // Kaya the Inexorable (capacité donnée) : « When ~ dies or is put into exile » (sans « from the battlefield » : la capacité n'existe que sur le champ de bataille, 700.4).
  if (/^~ (?:dies|is put into a graveyard from the battlefield) or is put into exile$/i.test(t)) return parseTriggerCondition("~ dies or is put into exile from the battlefield");
  // God-Eternal Oketra, Psychomancer, Shard of the Void Dragon : « X dies or is put into exile from the battlefield », « X is put into a graveyard from the battlefield or is put into exile from the battlefield » (700.4 : quitte le champ de bataille pour le cimetière ou l'exil).
  if ((m = /^(.+?) (?:dies|is put into a graveyard from the battlefield) or is put into exile from the battlefield$/i.exec(t))) {
    const base = parseTriggerCondition(`${m[1]} leaves the battlefield`);
    if (base?.on === "leaves") return { ...base, to: ["graveyard", "exile"] };
    return null;
  }
  // Urza's Sylex : « When ~ is put into exile from the battlefield » (700.4 : quitte le champ de bataille pour l'exil).
  if ((m = /^(.+?) (?:is|are) put into exile from the battlefield$/i.exec(t))) {
    const base = parseTriggerCondition(`${m[1]} leaves the battlefield`);
    if (base?.on === "leaves") return { ...base, to: ["exile"] };
    return null;
  }
  // Reyhan, Last of the Abzan : « a creature you control dies or is put into the command zone » (903.9b : un commandant qui irait en main ou
  // en bibliothèque depuis le champ de bataille va en zone de commandement ; 903.9a : celui qui meurt meurt d'abord, puis change de zone).
  if ((m = /^(.+?) dies or is put into the command zone$/i.exec(t))) {
    const base = parseTriggerCondition(`${m[1]} leaves the battlefield`);
    if (base?.on === "leaves") return { ...base, to: ["graveyard", "command"] };
    return null;
  }
  // Prince of Thralls : « a permanent an opponent controls is put into a graveyard » (même raison : depuis le champ de bataille).
  if ((m = /^((?:an?|another) (?:(?:nontoken|token|nonland|noncreature) )?(?:permanent|creature|artifact|enchantment|land|planeswalker) (?:you control|an opponent controls|you don't control)) is put into a graveyard$/i.exec(t))) return parseTriggerCondition(`${m[1]} is put into a graveyard from the battlefield`);
  // Patron of the Nezumi : « a permanent is put into an opponent's graveyard » : un permanent ne peut y aller que depuis le champ de bataille.
  if ((m = /^((?:an?|another) (?:nontoken |token )?(?:permanent|creature|artifact|enchantment|land|planeswalker)) is put into an opponent's graveyard$/i.exec(t))) return parseTriggerCondition(`${m[1]} is put into an opponent's graveyard from the battlefield`);
  // Boneyard Scourge : « a Dragon you control dies while ~ is in your graveyard » : la capacité fonctionne depuis le cimetière (`fromGraveyard`, posé par « return this card from your graveyard »).
  if ((m = /^(.+?) while ~ is in your graveyard$/i.exec(t))) return parseTriggerCondition(m[1]!);
  // Kindred Discovery : « a creature you control of the chosen type enters / attacks ».
  if ((m = /^(.+?) of the chosen type (enters(?: the battlefield)?|attacks)$/i.exec(t)) && !/^an? spell\b/i.test(m[1]!)) {
    const base = parseTriggerCondition(`${m[1]} ${m[2]}`);
    if (base?.on === "enters") return { ...base, chosenType: true };
    if (base?.on === "combat" && base.yours) return { ...base, yours: { ...base.yours, chosenType: true } };
    return null;
  }
  // Vengeful Ancestor : « a goaded creature attacks » (701.15).
  if (/^a goaded creature attacks$/i.test(t)) return { on: "combat", attacks: true, blocks: false, anyCreature: true, filter: { types: ["creature"], notTypes: [], status: "goaded" } };
  // Tome of Legends : « your commander attacks » (un de vos commandants, 903.3).
  if (/^your commander attacks$/i.test(t)) return { on: "combat", attacks: true, blocks: false, anyCreature: true, yours: { commander: true } };
  // « a Hero you control attacks » (She-Hulk, Kindred Discovery) : une créature à vous, d'un sous-type éventuel.
  if ((m = /^an? (creature|[A-Z][a-z]+) you control attacks$/.exec(t))) {
    return { on: "combat", attacks: true, blocks: false, anyCreature: true, yours: m[1] === "creature" ? {} : { subtype: m[1]! } };
  }
  if (/^a creature you control that's enchanted or equipped attacks$/i.test(t)) return { on: "combat", attacks: true, blocks: false, anyCreature: true, yours: { attachedState: true } };
  if (/^~ enters(?: the battlefield)?$/i.test(t)) {
    return { on: "enters", self: true, another: false, creature: false, whose: "you" };
  }
  // Infinite Reflection : « When this Aura enters attached to a creature ».
  const enCombat = /^(.+ enters) during combat$/i.exec(t);
  if (enCombat) {
    const c = parseTriggerCondition(enCombat[1]!);
    return c?.on === "enters" ? { ...c, pendantCombat: true } : null;
  }
  if (/^~ enters attached to a creature$/i.test(t)) return { on: "enters", self: true, another: false, creature: false, whose: "you", attachee: true };
  // Curse of the Restless Dead : « a land enchanted player controls enters » (Aura sur un joueur).
  if ((m = /^an? (creature|land|artifact|enchantment|permanent) enchanted player controls enters(?: the battlefield)?$/i.exec(t))) {
    const kind = m[1]!.toLowerCase();
    return { on: "enters", self: false, another: false, creature: kind === "creature", ...(kind === "land" ? { land: true } : {}), ...(kind === "artifact" || kind === "enchantment" ? { types: [kind] } : {}), whose: "any", enchantedPlayer: true };
  }
  if ((m = /^(an?|another|~ or another) ((?:(?:nontoken|token|legendary|artifact|enchantment|face-down) )*)(creature|permanent|land|artifact|enchantment|planeswalker|[A-Z][a-z]+)( token)?( you control| an opponent controls)?(?: with power (\d+) or greater)? enters(?: the battlefield)?( tapped)?(?: under your control)?$/.exec(t))) {
    const controls = (m[5] ?? "").trim().toLowerCase();
    const kind = m[3]!;
    const landType = /^(Plains|Island|Swamp|Mountain|Forest)$/.test(kind) ? kind : undefined;
    const subtype = /^[A-Z]/.test(kind) && !landType ? kind : undefined;
    const adj = (m[2] ?? "").trim().split(/\s+/).filter(Boolean);
    const types = [...adj.filter((a) => a === "artifact" || a === "enchantment"), ...(["artifact", "enchantment", "planeswalker"].includes(kind) ? [kind] : [])];
    const token = adj.includes("token") || !!m[4];
    if (token && adj.includes("nontoken")) return null;
    if (kind === "Equipment") {
      return { on: "enters", self: false, another: !/^an?$/.test(m[1]!), creature: false, equipment: true, ...(adj.includes("nontoken") ? { nontoken: true } : {}), ...(m[1] === "~ or another" ? { orSelf: true } : {}), whose: controls === "you control" ? "you" : controls ? "opponent" : "any" };
    }
    return {
      on: "enters",
      self: false,
      another: !/^an?$/.test(m[1]!),
      // Hazezon : « a Desert you control » n'est pas une créature.
      creature: kind === "creature" || (!!subtype && isCreatureSubtype(subtype)),
      ...(kind === "land" || landType ? { land: true } : {}),
      ...(landType ? { landType } : {}),
      ...(subtype ? { subtype } : {}),
      ...(m[6] ? { minPower: parseInt(m[6], 10) } : {}),
      ...(m[1] === "~ or another" ? { orSelf: true } : {}),
      ...(adj.includes("legendary") ? { legendary: true } : {}),
      ...(adj.includes("nontoken") ? { nontoken: true } : {}),
      ...(adj.includes("face-down") ? { faceDown: true } : {}),
      ...(token ? { token: true } : {}),
      ...(m[7] ? { tapped: true } : {}),
      ...(types.length > 0 ? { types } : {}),
      whose: controls === "you control" || /under your control/i.test(t) ? "you" : controls ? "opponent" : "any",
    };
  }
  // Brainstealer Dragon : « a nonland permanent an opponent owns enters the battlefield under your control ».
  if ((m = /^an? (nonland )?(creature|permanent|artifact|enchantment) an opponent owns enters(?: the battlefield)? under your control$/i.exec(t))) {
    const kind = m[2]!.toLowerCase();
    return { on: "enters", self: false, another: false, creature: kind === "creature", whose: "you", ownedByOpponent: true, ...(m[1] ? { nonland: true } : {}), ...(kind === "artifact" || kind === "enchantment" ? { types: [kind] } : {}) };
  }
  // Era of Innovation : « an artifact or Artificer you control enters ».
  if ((m = /^an? (artifact|enchantment) or ([A-Z][a-z]+)( you control| an opponent controls)? enters(?: the battlefield)?$/.exec(t))) {
    const controls = (m[3] ?? "").trim();
    return { on: "enters", self: false, another: false, creature: false, types: [m[1]!], orSubtype: m[2]!, whose: controls === "you control" ? "you" : controls ? "opponent" : "any" };
  }
  // « one or more artifacts you control enter » (Ingenious Smith) : la forme au singulier, une fois par action.
  if ((m = /^one or more ((?:other |nontoken |token |legendary |artifact |enchantment )*)(creatures|artifacts|enchantments|lands|permanents|planeswalkers|[A-Z][a-z]+s)( you control| your opponents control)? enter(?: the battlefield)?$/.exec(t))) {
    const adj = m[1]!.trim();
    const words = adj.split(/\s+/).filter(Boolean);
    const other = words[0] === "other";
    const rest = (other ? words.slice(1) : words).join(" ");
    const plural = m[2]!;
    const irregular: Record<string, string> = { Elves: "Elf", Dwarves: "Dwarf", Wolves: "Wolf", Werewolves: "Werewolf" };
    const noun = irregular[plural] ?? (/(x|ch|sh)es$/.test(plural) ? plural.slice(0, -2) : plural.slice(0, -1));
    const phrase = `${rest ? `${rest} ` : ""}${noun}`;
    const article = other ? "another" : /^[aeiou]/i.test(phrase) ? "an" : "a";
    const controls = m[3] ? (m[3].trim() === "you control" ? " you control" : " an opponent controls") : "";
    const single = parseTriggerCondition(`${article} ${phrase}${controls} enters`);
    if (single?.on === "enters") return { ...single, batched: true };
    return null;
  }
  if (/^~ dies$/i.test(t)) return { on: "dies", self: true, others: false, whose: "you" };
  // Kardur, Doomscourge : « an attacking creature dies » (la créature attaquait, dernière information connue).
  if (/^an attacking creature dies$/i.test(t)) return { on: "dies", self: true, others: true, whose: "any", attacking: true };
  // Hellish Rebuke : « When this permanent deals damage to the player who cast ~ » (le joueur est nommé dans la capacité donnée).
  if ((m = /^~ deals damage to player «([^»]*)»$/i.exec(t))) return { on: "combatDamage", self: true, creature: "any", player: "any", anyDamage: true, joueurNomme: m[1]! };
  // Baeloth Barrityl : « a goaded attacking or blocking creature dies » ; « an attacking or blocking creature dies ».
  if ((m = /^an? (goaded )?(attacking or blocking )?creature dies$/i.exec(t)) && (m[1] || m[2])) return { on: "dies", self: true, others: true, whose: "any", ...(m[1] ? { provoquee: true as const } : {}), ...(m[2] ? { auCombat: true as const } : {}) };
  if ((m = /^one or more other creatures( you control| an opponent controls)? die$/i.exec(t))) {
    const controls = (m[1] ?? "").trim().toLowerCase();
    return { on: "dies", self: false, others: true, whose: controls === "you control" ? "you" : controls ? "opponent" : "any", batched: true };
  }
  // Prowess of the Fair : « another nontoken Elf is put into your graveyard from the battlefield » (mourir, côté propriétaire).
  if ((m = /^(another|an?) ((?:(?:nontoken|legendary) )*)(creature|[A-Z][a-z]+) is put into your graveyard from the battlefield$/.exec(t))) {
    const adj = (m[2] ?? "").trim().split(/\s+/);
    return {
      on: "dies",
      self: m[1] !== "another",
      others: true,
      whose: "you",
      ...(m[3] !== "creature" ? { subtype: m[3]! } : {}),
      ...(adj.includes("legendary") ? { legendary: true } : {}),
      ...(adj.includes("nontoken") ? { nontoken: true } : {}),
    };
  }
  // Skemfar Avenger : « another nontoken Elf or Berserker you control dies ».
  if ((m = /^(another|an?) ((?:(?:nontoken|legendary) )*)([A-Z][a-z]+) or ([A-Z][a-z]+)( you control| an opponent controls)? dies$/.exec(t))) {
    const controls = (m[5] ?? "").trim().toLowerCase();
    const adj = (m[2] ?? "").trim().split(/\s+/);
    return {
      on: "dies",
      self: false,
      others: true,
      whose: controls === "you control" ? "you" : controls ? "opponent" : "any",
      subtypes: [m[3]!, m[4]!],
      ...(adj.includes("legendary") ? { legendary: true } : {}),
      ...(adj.includes("nontoken") ? { nontoken: true } : {}),
    };
  }
  if ((m = /^(~ or another|another|an?) ((?:(?:nontoken|legendary) )*)(creature|[A-Z][a-z]+)( you control| an opponent controls)? dies$/.exec(t))) {
    const controls = (m[4] ?? "").trim().toLowerCase();
    const who: Whose = controls === "you control" ? "you" : controls ? "opponent" : "any";
    const adj = (m[2] ?? "").trim().split(/\s+/);
    return {
      on: "dies",
      self: m[1]!.startsWith("~"),
      others: true,
      whose: who,
      ...(m[3] !== "creature" ? { subtype: m[3]! } : {}),
      ...(adj.includes("legendary") ? { legendary: true } : {}),
      ...(adj.includes("nontoken") ? { nontoken: true } : {}),
    };
  }
  // Luminous Broodmoth : « a creature you control without flying dies » (mots-clés de la dernière information connue).
  if ((m = /^(?:a|another) creature( you control| an opponent controls)? (with|without) (flying|reach|trample|haste|vigilance|menace|deathtouch|lifelink|first strike|double strike|defender|hexproof|indestructible) dies$/i.exec(t))) {
    const controls = (m[1] ?? "").trim().toLowerCase();
    return { on: "dies", self: false, others: true, whose: controls === "you control" ? "you" : controls ? "opponent" : "any", keyword: { keywords: [m[3]!.toLowerCase()], ...(m[2]!.toLowerCase() === "without" ? { without: true } : {}) } };
  }
  if ((m = /^a face-down creature( you control| an opponent controls)? dies$/i.exec(t))) return { on: "dies", self: false, others: true, whose: !m[1] ? "any" : /you/i.test(m[1]) ? "you" : "opponent", faceDown: true };
  // Thieving Amalgam : « a creature you control but don't own dies » (contrôlée, mais d'un autre propriétaire, 108.3).
  if ((m = /^a creature you control but don't own dies$/i.exec(t))) return { on: "dies", self: false, others: true, whose: "you", notOwned: true };
  if ((m = /^(you|an opponent|a player) draws? a card$/i.exec(t))) return { on: "draw", whose: whose(m[1]!)! };
  if ((m = /^(an opponent|a player) draws? a card except the first one they draw in each of their draw steps$/i.exec(t))) {
    return { on: "draw", whose: whose(m[1]!)!, exceptFirstInDrawStep: true };
  }
  if ((m = /^(you|an opponent|a player) draws? (?:your|their|his or her) (first|second|third) card each turn$/i.exec(t))) {
    return { on: "draw", whose: whose(m[1]!)!, nth: ["first", "second", "third"].indexOf(m[2]!.toLowerCase()) + 1 };
  }
  if ((m = /^(you|an opponent|a player) gains? life( for the first time each turn)?$/i.exec(t))) return { on: "lifeGain", whose: whose(m[1]!)!, ...(m[2] ? { nth: 1 } : {}) };
  // Ob Nixilis, Captive Kingpin : « one or more opponents each lose exactly 1 life » (603.2c : une seule capacité pour tous les adversaires qui perdent la vie en même temps).
  if ((m = /^one or more opponents each lose exactly (\d+) life$/i.exec(t))) return { on: "lifeLoss", whose: "opponent", exactAmount: parseInt(m[1]!, 10), batched: true };
  // Valgavoth, Harrower of Souls : « an opponent loses life for the first time during each of their turns » (la première perte de ce joueur pendant son propre tour).
  if ((m = /^(an opponent|a player) loses? life for the first time during each of their turns$/i.exec(t))) return { on: "lifeLoss", whose: whose(m[1]!)!, nth: 1, theirTurn: true };
  if ((m = /^(you|an opponent|a player) loses? life( for the first time each turn)?$/i.exec(t))) return { on: "lifeLoss", whose: whose(m[1]!)!, ...(m[2] ? { nth: 1 } : {}) };
  // Liliana's Caress, Necropotence : « Whenever an opponent discards a card ».
  if ((m = /^you reveal an? ((?:(?:basic )?(?:non)?(?:land|creature|artifact|enchantment|instant|sorcery))(?: or (?:instant|sorcery|creature|artifact|enchantment|land))?) card this way$/i.exec(t))) return { on: "premiereRevelee", mots: m[1]!.toLowerCase().split(" or ").map((x) => x.split(" ")) };
  if ((m = /^(you|an opponent|a player) discards? a card$/i.exec(t))) return { on: "discarded", whose: whose(m[1]!)! };
  // « you discard a land card » (Green Goblin) : la carte défaussée a ce type.
  if ((m = /^(you|an opponent|a player) discards? an? ((?:non)?(?:land|creature|artifact|enchantment|instant|sorcery)(?:, (?:non)?(?:land|creature|artifact|enchantment|instant|sorcery))*) card$/i.exec(t))) return { on: "discarded", whose: whose(m[1]!)!, cardType: m[2]!.toLowerCase() };
  // Recyclage (702.29) : recycler, c'est défausser ; « cycle or discard a card » ne se déclenche qu'une fois par recyclage, sur la défausse.
  if ((m = /^you cycle or discard (a|another) card$/i.exec(t))) return { on: "discarded", whose: "you", ...(m[1]!.toLowerCase() === "another" ? { notSelf: true } : {}) };
  if (/^you cycle another card$/i.test(t)) return { on: "cycled", whose: "you", self: false, notSelf: true };
  if (/^~ becomes monstrous$/i.test(t)) return { on: "monstrous" };
  if (/^~ becomes renowned$/i.test(t)) return { on: "renowned" };
  if (/^~ evolves$/i.test(t)) return { on: "evolves" };
  // Recyclage (702.29d) : « When you cycle this card », « Whenever you cycle a card ».
  // Patrolling Peacemaker : « Whenever an opponent commits a crime » ; « Whenever you commit a crime » (700.13).
  if ((m = /^(you|an opponent|a player) commits? a crime$/i.exec(t))) return { on: "crime", whose: m[1]!.toLowerCase() === "you" ? "you" : m[1]!.toLowerCase() === "a player" ? "any" : "opponent" };
  if ((m = /^a creature (you control|an opponent controls) connives$/i.exec(t))) return { on: "connived", whose: m[1]!.toLowerCase() === "you control" ? "you" : "opponent" };
  if ((m = /^(you|a player|an opponent) discovers?$/i.exec(t))) return { on: "discovered", whose: whose(m[1]!)! };
  if ((m = /^a creature (you control|an opponent controls) explores(?: a (non)?land card)?$/i.exec(t))) return { on: "explored", whose: m[1]!.toLowerCase() === "you control" ? "you" : "opponent", ...(/ card$/i.test(t) ? { terrain: !m[2] } : {}) };
  // Kotis (réécrit par `reecrireLigneRare`).
  if ((m = /^(.+? enter) depuis un cimetiere$/i.exec(t))) {
    const base = parseTriggerCondition(m[1]!);
    return base?.on === "enters" ? { ...base, duCimetiereOuLancee: true } : null;
  }
  if ((m = /^(you|a player|an opponent) manifests? dread$/i.exec(t))) return { on: "manifestedDread", whose: whose(m[1]!)! };
  if ((m = /^(you|a player|an opponent) collects? evidence$/i.exec(t))) return { on: "evidenceCollected", whose: whose(m[1]!)! };
  if ((m = /^(you|a player|an opponent) investigates?$/i.exec(t))) return { on: "investigated", whose: whose(m[1]!)! };
  if (RE_LA_TENTATION_DE_LANNEAU.test(t)) return { on: "ringTempted", whose: "you" };
  if (/^you venture into this room$/i.test(t)) return { on: "roomEntered" };
  // Growing Dread : « you turn a permanent face up » = un permanent que vous contrôlez est retourné face visible.
  if (/^you turn a permanent face up$/i.test(t)) return { on: "turnedFaceUp", whose: "you" };
  if (/^you take the initiative$/i.test(t)) return { on: "tookInitiative", whose: "you" };
  if ((m = /^(you|a player|an opponent) (?:become|becomes) the monarch$/i.exec(t))) return { on: "becameMonarch", whose: whose(m[1]!)! };
  if (/^an opponent loses life during your turn$/i.test(t)) return { on: "speedTrigger" };
  if (/^one or more creatures a player controls deal combat damage to you$/i.test(t)) return { on: "initiativeHit" };
  if (/^you complete a dungeon$/i.test(t)) return { on: "dungeonCompleted", whose: "you" };
  if (/^you choose a creature as your ring-bearer$/i.test(t)) return { on: "ringTempted", whose: "you", chosen: true };
  // Wyll, Barbarian Class : « Whenever you roll one or more dice » ; « Whenever you roll a die » (un seul dé est lancé à la fois par le moteur).
  if (/^you roll a die$/i.test(t)) return { on: "diceRolled", whose: "you" };
  if ((m = /^you roll an? (\d+)$/i.exec(t))) return { on: "diceRolled", whose: "you", min: parseInt(m[1]!, 10), max: parseInt(m[1]!, 10) };
  if ((m = /^you roll a natural (\d+)$/i.exec(t))) return { on: "diceRolled", whose: "you", naturel: parseInt(m[1]!, 10) };
  if (/^you roll a die's highest natural result$/i.test(t)) return { on: "diceRolled", whose: "you", naturel: "max" };
  if (/^you roll one or more dice$/i.test(t)) return { on: "diceRolled", whose: "you", groupe: true };
  if ((m = /^you roll your (second|third|fourth) die each turn$/i.exec(t))) return { on: "diceRolled", whose: "you", rangDuTour: { second: 2, third: 3, fourth: 4 }[m[1]!.toLowerCase()]! };
  if (/^players finish voting$/i.test(t)) return { on: "voteFini" };
  if ((m = /^you roll an? (\d+) or higher$/i.exec(t))) return { on: "diceRolled", whose: "you", min: parseInt(m[1]!, 10) };
  if ((m = /^(you|a player|an opponent) (win|lose)s? a coin flip$/i.exec(t))) return { on: "coinFlip", whose: whose(m[1]!)!, won: m[2]!.toLowerCase() === "win" };
  if ((m = /^(you|a player|an opponent) flips? a coin$/i.exec(t))) return { on: "coinFlip", whose: whose(m[1]!)! };
  if (/^one or more creatures block$/i.test(t)) return { on: "blockersDeclared" };
  if ((m = /^you (clash(?: and win)?|win a clash)$/i.exec(t))) return { on: "clashed", whose: "you", ...(/win/i.test(m[1]!) ? { won: true } : {}) };
  if ((m = /^(you|a player|an opponent) surveils?( for the first time each turn)?$/i.exec(t))) return { on: "surveilled", whose: whose(m[1]!)!, ...(m[2] ? { first: true } : {}) };
  if ((m = /^(you|a player|an opponent) proliferates?$/i.exec(t))) return { on: "proliferated", whose: whose(m[1]!)! };
  if ((m = /^(you|a player|an opponent) scr(?:y|ies)( or surveils?)?$/i.exec(t))) return { on: "scried", whose: whose(m[1]!)!, ...(m[2] ? { orSurveil: true } : {}) };
  // River Song : « an opponent scries, surveils, or searches their library » (un déclenchement par action).
  if ((m = /^(you|a player|an opponent) scr(?:y|ies), surveils?, or searche?s? (?:their|your) library$/i.exec(t))) return { on: "scried", whose: whose(m[1]!)!, orSurveil: true, orSearch: true };
  if (/^an ability of (?:equipped|enchanted) creature is activated$/i.test(t)) return { on: "activated", whose: "any", attachedHost: true };
  // Avalanche of Sector 7 : « an opponent activates an ability of an artifact they control » ; Wizened Mentor : « … of a permanent that isn't a mana ability » (un événement d'activation n'existe que pour les capacités qui ne sont pas de mana, 605.5a).
  if ((m = /^(you|a player|an opponent) activates? an ability( of an artifact(?: (?:they|you) control)?)?( of a permanent that isn't a mana ability)?$/i.exec(t))) return { on: "activated", whose: whose(m[1]!)!, ...(m[2] ? { artifact: true } : {}) };
  // Dynaheir (605.5a : une capacité de mana ne passe pas par la pile, donc pas par cet événement).
  if ((m = /^(you|a player|an opponent) activates? an ability that isn't a mana ability by spending (\w+) or more mana to activate it$/i.exec(t)) && NUMBER_WORDS[m[2]!.toLowerCase()]) return { on: "activated", whose: whose(m[1]!)!, minMana: NUMBER_WORDS[m[2]!.toLowerCase()]! };
  if ((m = /^(you|a player|an opponent) activates? an ability that targets only ~$/i.exec(t))) return { on: "activated", whose: whose(m[1]!)!, targetsOnlySelf: true };
  if ((m = /^(you|a player|an opponent) activates? an ability with \{X\} in its activation cost$/i.exec(t))) return { on: "activated", whose: whose(m[1]!)!, hasX: true };
  // Jaya's Phoenix, Repeated Reverberation : « you activate a loyalty ability » ; Leori : « you activate an ability of a Jace planeswalker ».
  // Rowan's Talent : « you activate a loyalty ability of enchanted planeswalker ».
  if ((m = /^(you|a player|an opponent) activates? a loyalty ability of enchanted planeswalker$/i.exec(t))) return { on: "activated", whose: whose(m[1]!)!, loyalty: true, attachedHost: true };
  if ((m = /^(you|a player|an opponent) activates? a loyalty ability$/i.exec(t))) return { on: "activated", whose: whose(m[1]!)!, loyalty: true };
  if ((m = /^(you|a player|an opponent) activates? an ability of an? ([A-Z][a-z'-]+) planeswalker$/.exec(t.charAt(0).toLowerCase() + t.slice(1)))) return { on: "activated", whose: whose(m[1]!)!, planeswalkerType: m[2]! };
  // Archenemy (701.32) : « When you set this scheme in motion » (« this scheme » devient « ~ », 314.7).
  if (/^you set ~ in motion$/i.test(t)) return { on: "schemeSetInMotion" };
  if (/^you set a non-ongoing scheme in motion$/i.test(t)) return { on: "schemeSetInMotion", nonOngoing: true };
  if (/^a creature put onto the battlefield with ~ dies$/i.test(t)) return { on: "dies", self: false, others: true, whose: "any", putWithSource: true };
  if ((m = /^(you|a player|an opponent) cycles? (~|this card|a card)$/i.exec(t))) return { on: "cycled", whose: whose(m[1]!)!, self: !/^a card$/i.test(m[2]!) };
  if (/^damage is dealt to one of the chosen players$/i.test(t)) return { on: "playerDamaged", chosen: true };
  if (/^damage that would be dealt to you is prevented$/i.test(t)) return { on: "youPrevented" };
  if ((m = /^the chosen player (is attacked)?(?: or )?(becomes the target of a spell or ability)?$/i.exec(t)) && (m[1] || m[2])) return { on: "chosenPlayer", ...(m[1] ? { attacked: true } : {}), ...(m[2] ? { targeted: true } : {}) };
  if (/^enchanted player is attacked$/i.test(t)) return { on: "enchantedPlayerAttacked" };
  if (/^you're dealt damage$/i.test(t)) return { on: "youDealt" };
  // Bloodchief Ascension : « a card is put into an opponent's graveyard from anywhere ».
  // Skola Grovedancer : « a land card is put into your graveyard from anywhere » ; Measure of Wickedness : « another card ».
  if ((m = /^(a|another|an? (?:land|creature|artifact|enchantment|instant|sorcery|planeswalker)) card is put into (your|an opponent's|a player's|a) graveyard from anywhere( other than the battlefield)?$/i.exec(t))) {
    const head = m[1]!.toLowerCase();
    const type = /^an? (\w+)$/.exec(head)?.[1];
    return { on: "toGraveyard", whose: m[2]!.toLowerCase() === "your" ? "you" : m[2]!.toLowerCase() === "a player's" || m[2]!.toLowerCase() === "a" ? "any" : "opponent", ...(type && type !== "a" ? { cardType: type } : {}), ...(head === "another" ? { notSelf: true } : {}), ...(m[3] ? { notFromBattlefield: true } : {}) };
  }
  // Yuma, Proud Protector : « a Desert card is put into your graveyard from anywhere » ; Disa the Restless : « a Lhurgoyf permanent card … from anywhere other than the battlefield » ; Desert Warfare : « … from your hand or library ».
  if ((m = /^an? ([A-Z][a-z]+)(?: permanent)? card is put into (your|an opponent's|a player's) graveyard from (anywhere|anywhere other than the battlefield|your hand or library)$/.exec(t))) {
    const w = m[2]!.toLowerCase();
    const from = m[3]!.toLowerCase();
    return { on: "toGraveyard", whose: w === "your" ? "you" : w === "a player's" ? "any" : "opponent", cardSubtype: m[1]!, ...(from === "anywhere other than the battlefield" ? { notFromBattlefield: true } : {}), ...(from === "your hand or library" ? { fromHandOrLibrary: true } : {}) };
  }
  // Undead Alchemist : « a creature card is put into an opponent's graveyard from their library » (meule ou autre, une fois par carte).
  if ((m = /^(a|an? (?:land|creature|artifact|enchantment|instant|sorcery|planeswalker)) card is put into (your|an opponent's|a player's) graveyard from (?:their|your|its owner's) library$/i.exec(t))) {
    const type = /^an? (\w+)$/i.exec(m[1]!)?.[1]?.toLowerCase();
    const w = m[2]!.toLowerCase();
    return { on: "toGraveyard", whose: w === "your" ? "you" : w === "a player's" ? "any" : "opponent", ...(type ? { cardType: type } : {}), fromLibrary: true };
  }
  // Dennick, Pious Apparition : « one or more creature cards are put into graveyards from anywhere » (avec « triggers only once each turn » : une fois par tour suffit).
  // Sefris of the Hidden Ways : « one or more creature cards are put into your graveyard from anywhere ».
  if ((m = /^one or more (land|creature|artifact|enchantment|instant|sorcery|planeswalker) cards are put into (graveyards|your graveyard|an opponent's graveyard) from anywhere$/i.exec(t))) return { on: "toGraveyard", whose: /^your/i.test(m[2]!) ? "you" : /^an opp/i.test(m[2]!) ? "opponent" : "any", cardType: m[1]!.toLowerCase(), batched: true };
  // Glowing One : « a player mills a nonland card » (une fois par carte) ; The Wise Mothman, Mirelurk Queen : « one or more nonland cards are milled ».
  if ((m = /^(you|an opponent|a player) mills? an? (nonland )?card$/i.exec(t))) return { on: "milled", whose: whose(m[1]!)!, each: true, ...(m[2] ? { nonland: true } : {}) };
  if ((m = /^one or more (nonland )?cards are milled$/i.exec(t))) return { on: "milled", whose: "any", ...(m[1] ? { nonland: true } : {}) };
  if (/^~ is put into a graveyard from anywhere$/i.test(t)) return { on: "toGraveyard", whose: "any", selfOnly: true };
  if ((m = /^a card is put into (your|an opponent's|a player's) graveyard from anywhere$/i.exec(t))) {
    return { on: "toGraveyard", whose: m[1]!.toLowerCase() === "your" ? "you" : m[1]!.toLowerCase() === "a player's" ? "any" : "opponent" };
  }
  if ((m = /^(you|an opponent|a player) plays? a land$/i.exec(t))) return { on: "landPlayed", whose: whose(m[1]!)! };
  // City of Traitors : « When you play another land » (le terrain qui vient d'être joué n'est pas la source).
  if ((m = /^(you|an opponent|a player) plays? another land$/i.exec(t))) return { on: "landPlayed", whose: whose(m[1]!)!, notSelf: true };
  // Prosper, Tome-Bound, Klaw : « you play a land from exile » (moitié terrain de « you play a card from exile », synonyme `jouer-depuis-l-exil`).
  if ((m = /^(you|an opponent|a player) plays? a land from exile$/i.exec(t))) return { on: "landPlayed", whose: whose(m[1]!)!, fromExile: true };
  if (/^you cast ~$/i.test(t)) return { on: "cast", whose: "you", types: [], notTypes: [], self: true };
  if (/^you cast ~ from anywhere other than exile$/i.test(t)) return { on: "cast", whose: "you", types: [], notTypes: [], self: true, notFromExile: true };
  // Banish into Fable : « When you cast this spell from your hand ».
  if (/^you cast ~ from your hand$/i.test(t)) return { on: "cast", whose: "you", types: [], notTypes: [], self: true, from: "hand" };
  // Ancestral Communion : « When you cast this spell while you control your commander ».
  if (/^you cast ~ while you control your commander$/i.test(t)) return { on: "cast", whose: "you", types: [], notTypes: [], self: true, whileCommander: true };
  // Magecraft (Archmage Emeritus…) : « you cast or copy an instant or sorcery spell ».
  if ((m = /^(you|an opponent|a player) (?:cast or copy|casts or copies) (.+)$/i.exec(t))) {
    const filter = parseCastFilter(m[2]!);
    if (filter) return { on: "cast", whose: whose(m[1]!)!, orCopy: true, ...filter };
  }
  // Kalamax, The Twelfth Doctor, Parnesse : « you copy an instant spell », « you copy a spell ».
  if ((m = /^(you|an opponent|a player) (?:copy|copies) (.+)$/i.exec(t))) {
    const filter = parseCastFilter(m[2]!);
    if (filter && filter.nth === undefined) return { on: "cast", whose: whose(m[1]!)!, copie: true, ...filter };
  }
  if ((m = /^(you|an opponent|a player) casts? (.+)$/i.exec(t))) {
    const filter = parseCastFilter(m[2]!);
    if (filter) return { on: "cast", whose: whose(m[1]!)!, ...filter };
  }
  if ((m = /^(you|an opponent|a player) plays? a legendary land$/i.exec(t))) return { on: "landPlayed", whose: whose(m[1]!)!, legendary: true };
  // Unsettled Mariner : « you or a permanent you control becomes the target of a spell or ability an opponent controls » (une fois par objet ciblé).
  if ((m = /^you or (an?|another) (permanent|creature|artifact|land|enchantment) you control becomes the target of a spell or ability an opponent controls$/i.exec(t))) {
    // Reidane : « another permanent » : pas la source.
    const filter = parsePermanentFilterText(`${m[2]!} you control`);
    if (filter) return { on: "targeted", by: "opponent", orYou: true, filter, ...(m[1]!.toLowerCase() === "another" ? { another: true } : {}) };
  }
  // Black Bolt : « ~ becomes the target of a spell or ability an opponent controls ».
  // Agrus Kos, Eternal Soldier : « ~ becomes the target of an ability that targets only it ».
  if (/^~ becomes the target of an ability that targets only (?:it|~)$/i.test(t)) return { on: "targeted", by: "any", filter: { types: [], notTypes: [] }, subject: "self", capaciteSeule: true };
  if (/^~ becomes the target of a spell or ability an opponent controls$/i.test(t)) return { on: "targeted" };
  if (/^~ becomes blocked(?: by one or more creatures)?$/i.test(t)) return { on: "becomesBlocked" };
  if ((m = /^an? (creature|[A-Z][a-z]+) you control becomes blocked$/.exec(t))) return { on: "becomesBlocked", whose: "you", ...(m[1] !== "creature" ? { subtype: m[1]! } : {}) };
  if (/^equipped creature becomes blocked by a creature$/i.test(t)) return { on: "becomesBlockedBy", attached: true };
  if (/^~ becomes blocked by an? (?:creature|[a-z]+ creature)$/i.test(t) && /by a creature$/i.test(t)) return { on: "becomesBlockedBy" };
  // Shelob, Child of Ungoliant : la source des blessures telle qu'elle était en les infligeant (« you controlled »).
  if ((m = /^another creature dealt damage this turn by an? ([A-Z][a-z]+) you controlled dies$/.exec(t))) return { on: "dies", self: false, others: true, whose: "any", blesseeParTon: m[1]! };
  // Rot Wolf : « a creature dealt damage by ~ this turn dies ».
  if (/^a creature dealt damage by ~ this turn dies$/i.test(t)) return { on: "dies", self: false, others: true, whose: "any", damagedBySelf: true };
  if (/^~ blocks or becomes blocked$/i.test(t)) return { on: "combat", attacks: false, blocks: true, orBecomesBlocked: true };
  if (/^~ blocks or becomes blocked by an? creature$/i.test(t)) return { on: "combat", attacks: false, blocks: true, orBecomesBlockedBy: true };
  // Exalted (702.83) : « a creature you control attacks alone ».
  if (/^a creature you control attacks alone$/i.test(t)) return { on: "attack", whose: "you", alone: true };
  // Flanking (702.25) : « ~ becomes blocked by a creature without flanking ».
  if ((m = /^~ becomes blocked by a creature without (flanking)$/i.exec(t))) return { on: "becomesBlockedBy", withoutKeyword: m[1]!.toLowerCase() };
  if (/^~ attacks alone$/i.test(t)) return { on: "combat", attacks: true, blocks: false, alone: true };
  // Voltaic Whip : « Whenever equipped creature attacks alone » (capacité donnée « Whenever this creature attacks alone »).
  if (/^equipped creature attacks alone$/i.test(t)) return { on: "combat", attacks: true, blocks: false, attached: true, alone: true };
  // Battalion (Boros Elite…) : « ~ and at least two other creatures attack ».
  if ((m = /^~ and at least (one|two|three|four|five) other creatures attack$/i.exec(t))) {
    return { on: "combat", attacks: true, blocks: false, withOthers: NUMBER_WORDS[m[1]!.toLowerCase()]! };
  }
  // Lairwatch Giant : « ~ blocks two or more creatures » (509.3e).
  if ((m = /^~ blocks (two|three|four|five) or more creatures$/i.exec(t))) return { on: "combat", attacks: false, blocks: true, blocksMin: NUMBER_WORDS[m[1]!.toLowerCase()]! };
  // « ~ blocks a creature with flying » (Welkin Tern…).
  if ((m = /^~ blocks an? (?:creature|(flying|first strike|trample|haste|menace|vigilance|deathtouch|lifelink|reach|shadow|fear|intimidate|horsemanship) creature)(?: with (flying|first strike|trample|haste|menace|vigilance|deathtouch|lifelink|reach|shadow|fear|intimidate|horsemanship))?$/i.exec(t))) {
    const kw = (m[1] ?? m[2])?.toLowerCase();
    return { on: "combat", attacks: false, blocks: true, ...(kw ? { blocksKeyword: kw } : { blocksOne: true as const }) };
  }
  if (/^~ attacks for the first time each turn$/i.test(t)) return { on: "combat", attacks: true, blocks: false, first: true };
  if ((m = /^~ (attacks|blocks|attacks or blocks)$/i.exec(t))) {
    const what = m[1]!.toLowerCase();
    return { on: "combat", attacks: what.includes("attacks"), blocks: what.includes("blocks") };
  }
  if (/^~ exploits a creature$/i.test(t)) return { on: "exploits" };
  if (/^a creature you control exploits a creature$/i.test(t)) return { on: "exploits", yours: true };
  // Épuiser (701.43) : « You may exert ~ as it attacks. When you do, … » (réécrit), « Whenever you exert a creature ».
  if (/^~ is exerted$/i.test(t)) return { on: "exerted", self: true };
  if (/^you exert a creature$/i.test(t)) return { on: "exerted", whose: "you" };
  // Monarque : « Whenever ~ attacks the monarch » (capacité donnée par Okoye), « equipped creature attacks the monarch » (The Spear of Bashenga).
  if ((m = /^(~|equipped creature) attacks the monarch$/i.exec(t))) {
    return { on: "combat", attacks: true, blocks: false, defender: "monarch", ...(m[1] === "~" ? {} : { anyCreature: true, attached: true }) };
  }
  // Namor : « ~ attacks a player who has more life than you ».
  if (/^~ attacks a player who has more life than you$/i.test(t)) return { on: "combat", attacks: true, blocks: false, defender: "moreLife" };
  // Détrôner (702.105a).
  if (/^~ attacks the player with the most life or tied for most life$/i.test(t)) return { on: "combat", attacks: true, blocks: false, defender: "mostLife" };
  if (/^~ attacks while saddled$/i.test(t)) return { on: "combat", attacks: true, blocks: false, saddled: true };
  if (/^~ attacks with another creature with greater power$/i.test(t)) return { on: "combat", attacks: true, blocks: false, withGreaterPower: true };
  if (/^a creature attacks one of your opponents$/i.test(t)) return { on: "combat", attacks: true, blocks: false, anyCreature: true, defender: "opponent" };
  if (/^your commander enters(?: the battlefield)?$/i.test(t)) return { on: "enters", self: false, another: false, creature: false, whose: "you", commander: true };
  if (/^~ becomes untapped$/i.test(t)) return { on: "untapped" };
  if (/^~ becomes untapped during your untap step$/i.test(t)) return { on: "untapped", untapStep: true };
  if (/^the last time counter is removed from ~$/i.test(t)) return { on: "timeCounter" };
  if (/^the haunted creature dies$/i.test(t)) return { on: "hanteeMeurt" };
  if (/^you discard ~ this way$/i.test(t)) return { on: "madness" };
  if (/^you reveal ~ this way$/i.test(t)) return { on: "miracle" };
  if (/^~ transforms(?: into ~)?$/i.test(t)) return { on: "transformed" };
  if (/^day becomes night or night becomes day$/i.test(t)) return { on: "dayNight" };
  if (/^~ mutates$/i.test(t)) return { on: "mutated" };
  if (/^~ is turned face up$/i.test(t)) return { on: "turnedFaceUp", whose: "you", self: true };
  if ((m = /^a permanent (you control|an opponent controls) is turned face up$/i.exec(t))) return { on: "turnedFaceUp", whose: /^you/i.test(m[1]!) ? "you" : "opponent" };
  if ((m = /^(another|~ or another) (permanent|creature) (you control|an opponent controls) is turned face up$/i.exec(t))) {
    return { on: "turnedFaceUp", whose: /^you/i.test(m[3]!) ? "you" : "opponent", another: true, ...(m[1]!.startsWith("~") ? { orSelf: true } : {}), ...(m[2]!.toLowerCase() === "creature" ? { creature: true } : {}) };
  }
  if ((m = /^you have (\d+) or more life$/i.exec(t))) return { on: "lifeAtLeast", amount: parseInt(m[1]!, 10) };
  // Garruk Relentless : « When Garruk has two or fewer loyalty counters on him » (déclencheur d'état, 603.8).
  if ((m = /^~ has (\w+ or (?:fewer|more)) ([^ ]+) counters on (?:him|her|it)$/i.exec(t))) {
    const cond = parseStaticCondition(`it has ${m[1]!} ${m[2]!} counters on it`);
    if (cond && cond.kind === "selfCounters") return { on: "stateHolds", condition: cond };
  }
  // Merchant Ship, Drop of Honey : « you control no Islands », « there are no creatures on the battlefield » (déclencheur d'état, 603.8).
  // Endrek Sahr, Master Breeder : « When you control seven or more Thrulls, sacrifice ~ ».
  if (/^(?:you control (?:no |\w+ or more )|there are no )/i.test(t)) {
    const cond = parseStaticCondition(t);
    if (cond && cond.kind === "count") return { on: "stateHolds", condition: cond };
  }
  if (/^~ becomes tapped$/i.test(t)) return { on: "tapped", whose: "any", types: [], self: true };
  if (/^you tap ~ for mana$/i.test(t)) return { on: "tapped", whose: "any", types: [], self: true, forMana: true };
  if ((m = /^an? (artifact|creature|land|permanent) (you control|an opponent controls)?\s*becomes tapped$/i.exec(t))) {
    return { on: "tapped", whose: m[2] ? (/^you/i.test(m[2]) ? "you" : "opponent") : "any", types: m[1]!.toLowerCase() === "permanent" ? [] : [m[1]!.toLowerCase()] };
  }
  if ((m = /^~ becomes level (\d+)$/i.exec(t))) return { on: "classLevel", level: parseInt(m[1]!, 10) };
  if ((m = /^~ becomes crewed( for the first time each turn)?$/i.exec(t))) return { on: "crewed", ...(m[1] ? { first: true } : {}) };
  if (/^a creature attacks you(?: or a planeswalker you control)?$/i.test(t)) return { on: "combat", attacks: true, blocks: false, anyCreature: true, defender: "you" };
  if ((m = /^a creature with (flying|trample|menace|haste|first strike|deathtouch) attacks you(?: or a planeswalker you control)?$/i.exec(t))) {
    return { on: "combat", attacks: true, blocks: false, anyCreature: true, defender: "you", keyword: m[1]!.toLowerCase() };
  }
  // MacCready, Lamplight Mayor : « a creature with power 4 or greater attacks you » (une créature filtrée qui attaque ce joueur).
  if ((m = /^an? (.+?) attacks you(?: or a planeswalker you control)?$/i.exec(t)) && !/\b(?:opponent|player)\b/i.test(m[1]!)) {
    const f = parsePermanentFilterText(m[1]!);
    if (f && f.types.length === 1 && f.types[0] === "creature" && !f.controller) return { on: "combat", attacks: true, blocks: false, anyCreature: true, defender: "you", filter: f };
  }
  if (/^equipped creature attacks$/i.test(t)) return { on: "combat", attacks: true, blocks: false, attached: true };
  // Razorfield Ripper : « this creature or equipped creature attacks » (« it » : la créature qui attaque).
  if (/^~ or equipped creature attacks$/i.test(t)) return { on: "combat", attacks: true, blocks: false, attached: true, orSelf: true };
  if (/^you attack$/i.test(t)) return { on: "attack", whose: "you" };
  // Loot Dispute : « Whenever you attack the player who has the initiative » (725).
  if (/^you attack the player who has the initiative$/i.test(t)) return { on: "attack", whose: "you", defender: "initiative" };
  if (/^one or more creatures attack one of your opponents or a planeswalker they control$/i.test(t)) return { on: "attack", whose: "any", perOpponentDefender: true };
  // Nature Shields Its Own : « four or more creatures attack you » (le joueur lui-même, pas ses planeswalkers).
  if ((m = /^(two|three|four|five) or more creatures attack you$/i.exec(t))) return { on: "attack", whose: "any", defender: "you", playerOnly: true, min: NUMBER_WORDS[m[1]!.toLowerCase()]! };
  if (/^you attack a player$/i.test(t)) return { on: "attackPlayer", whose: "you" };
  // Demonic Covenant : « one or more Demons you control attack a player » (une fois par joueur attaqué, 508.3e).
  if ((m = /^one or more (.+?) you control attack a player$/i.exec(t))) {
    const f = parsePermanentFilterText(`${m[1]!} you control`);
    if (f) return { on: "attackPlayer", whose: "you", attackersWith: f };
  }
  if (/^you attack a player with one or more equipped creatures$/i.test(t)) return { on: "attackPlayer", whose: "you", equipped: true };
  if ((m = /^(an opponent|a player|you) searche?s? (?:their|your) library$/i.exec(t))) return { on: "searchedLibrary", whose: m[1]!.toLowerCase() === "an opponent" ? "opponent" : m[1]!.toLowerCase() === "you" ? "you" : "any" };
  if (/^you fully unlock a room$/i.test(t)) return { on: "fullyUnlocked", whose: "you" };
  if ((m = /^you unlock (?:this door|door ([01]))$/i.exec(t))) return { on: "unlockDoor", ...(m[1] ? { door: Number(m[1]) as 0 | 1 } : {}) };
  // Inniaz, the Gale Force : « three or more creatures you control with flying attack ».
  if ((m = /^(two|three|four|five) or more creatures you control(?: (with [a-z ]+))? attack$/i.exec(t))) {
    const f = parsePermanentFilterText(`creature${m[2] ? ` ${m[2]}` : ""}`);
    if (f) return { on: "attack", whose: "you", min: NUMBER_WORDS[m[1]!.toLowerCase()]!, attackersWith: f };
  }
  if (/^one or more vehicles you control attack$/i.test(t)) return { on: "attack", whose: "you", vehicles: true };
  // Akki Battle Squad : « Whenever one or more modified creatures you control attack ».
  if (/^one or more modified creatures you control attack$/i.test(t)) return { on: "attack", whose: "you", modified: true };
  if (/^you attack with your commander$/i.test(t)) return { on: "attack", whose: "you", commander: true };
  // Ainok Strike Leader : « Whenever you attack with this creature and/or your commander » : l'un ou l'autre fait partie des attaquants (un seul déclenchement).
  if (/^you attack with (?:this creature|~) and\/or your commander$/i.test(t)) return { on: "attack", whose: "you", commander: true, orSelf: true };
  if ((m = /^you attack with one or more (.+)$/i.exec(t)) && !/commander/i.test(m[1]!)) {
    const f = parsePermanentFilterText(m[1]!);
    if (f) return { on: "attack", whose: "you", attackersWith: f };
  }
  if (/^an opponent attacks one or more planeswalkers you control$/i.test(t)) return { on: "attack", whose: "opponent", yourPlaneswalkers: true };
  // Norn's Decree : « a player attacks » (le joueur attaquant est le joueur de l'événement).
  if ((m = /^(an opponent|a player) attacks$/i.exec(t))) return { on: "attack", whose: whose(m[1]!)! };
  // Cunning Rhetoric : « an opponent attacks you and/or one or more planeswalkers you control » (le joueur défenseur est vous, 506.2 : un planeswalker attaqué compte).
  if ((m = /^(an opponent|a player) attacks you(?: and\/or one or more planeswalkers you control)?$/i.exec(t))) return { on: "attack", whose: whose(m[1]!)!, defender: "you" };
  if ((m = /^(an opponent|a player) attacks you(?: and\/or planeswalkers you control)? with (two|three|four|five) or more creatures$/i.exec(t))) {
    return { on: "attack", whose: whose(m[1]!)!, defender: "you", min: NUMBER_WORDS[m[2]!.toLowerCase()]! };
  }
  if ((m = /^one or more creatures (an opponent controls|you control) attack you and aren't blocked$/i.exec(t)) && /opponent/i.test(m[1]!)) {
    return { on: "unblocked", whose: "opponent" };
  }
  if (/^a player other than ~'s owner controls it$/i.test(t)) return { on: "controlledByNonOwner" };
  if (/^you lose control of ~$/i.test(t)) return { on: "lostControl" };
  if (/^you gain control of ~ from another player$/i.test(t)) return { on: "controleGagne" };
  if ((m = /^an opponent gains control of an? (.+?) from you$/i.exec(t))) {
    const filtre = parsePermanentFilterText(m[1]!);
    return filtre && !filtre.controller ? { on: "controlePris", filtre } : null;
  }
  if (/^~ exiles a card this way$/i.test(t)) return { on: "replacedExile" };
  if ((m = /^(a player|an opponent) loses the game$/i.exec(t))) return { on: "playerLost", whose: whose(m[1]!)! };
  // Ordeal of Nylea : « When you sacrifice this Aura » (la source elle-même).
  if (/^you sacrifice ~$/i.test(t)) return { on: "sacrificed", whose: "you", nontoken: false, self: true };
  // Mirkwood Bats : « Whenever you create a token » : un jeton arrive sous ton contrôle (tout jeton arrive en étant créé, 111.1).
  if ((m = /^you create (?:an?|one or more) (creature )?tokens?$/i.exec(t))) return { on: "enters", self: false, another: false, creature: !!m[1], token: true, whose: "you" };
  if (/^you sacrifice an? tokens?$/i.test(t)) return { on: "sacrificed", whose: "you", nontoken: false, token: true };
  if ((m = /^you sacrifice an? (nontoken )?(\w+)(?: or (?:an? )?([A-Z]\w+))?$/i.exec(t))) {
    const what = m[2]!.toLowerCase();
    return { on: "sacrificed", whose: "you", nontoken: !!m[1], ...(what === "permanent" ? {} : { subtype: m[2]! }), ...(m[3] ? { orSubtype: m[3] } : {}) };
  }
  if ((m = /^one or more ([a-z]+|\+1\/\+1) counters are removed from ~$/i.exec(t))) return { on: "countersRemoved", kind: m[1]!.toLowerCase() };
  // Watcher of Hours : « Whenever you remove a time counter from this card while it's exiled » (le propriétaire retire les marqueurs : suspendre, 702.62a).
  if ((m = /^(?:an? ([a-z]+|\+1\/\+1) counter is removed from ~|you remove an? ([a-z]+) counter from ~)( while it's exiled)?$/i.exec(t))) return { on: "countersRemoved", kind: (m[1] ?? m[2])!.toLowerCase(), perCounter: true, ...(m[3] ? { exiled: true } : {}) };
  if ((m = /^one or more (other )?permanents phase out$/i.exec(t))) return { on: "massZone", what: "phasedOut", others: !!m[1] };
  if ((m = /^one or more (other )?cards are put into exile from anywhere$/i.exec(t))) return { on: "massZone", what: "exiled", others: !!m[1] };
  // Laelia, the Blade Reforged : « one or more cards are put into exile from your library and/or your graveyard ».
  if ((m = /^one or more cards are put into exile from your (library|graveyard)(?: and\/or your (library|graveyard))?$/i.exec(t))) {
    return { on: "massZone", what: "exiled", others: false, fromZones: [m[1]!.toLowerCase() as "library" | "graveyard", ...(m[2] ? [m[2].toLowerCase() as "library" | "graveyard"] : [])], ownedByYou: true };
  }
  if (/^~ is dealt damage$/i.test(t)) return { on: "damaged" };
  // Rona, Herald of Invasion : « a source deals damage to ~ » (« that source's controller » : le contrôleur de la source, `eventPlayerId`).
  if (/^a source deals damage to ~$/i.test(t)) return { on: "damaged", sourceController: true };
  // Wrathful Raptors : « a Dinosaur you control is dealt damage » (tout permanent à vous qui répond au filtre, ~ compris).
  if ((m = /^an? (.+? you control) is dealt damage$/i.exec(t)) && parsePermanentFilterText(m[1]!)) return { on: "damaged", permanent: parsePermanentFilterText(m[1]!)! };
  // Donna Noble (âme liée) : « ~ or a creature it's paired with is dealt damage ».
  if (/^~ or a creature it's paired with is dealt damage$/i.test(t)) return { on: "damaged", orPaired: true };
  // Wall of Essence : « ~ is dealt combat damage » ; Frozen Solid, Fiendlash : « enchanted / equipped creature is dealt damage ».
  if ((m = /^(~|enchanted creature|equipped creature) is dealt (combat |noncombat )?damage$/i.exec(t))) {
    return { on: "damaged", ...(m[1] !== "~" ? { attached: true } : {}), ...(m[2] ? (/^non/i.test(m[2]) ? { noncombat: true } : { combat: true }) : {}) };
  }
  if ((m = /^~ is dealt (\d+) or more damage$/i.exec(t))) return { on: "damaged", minAmount: parseInt(m[1]!, 10) };
  if (/^~ is dealt damage for the first time each turn$/i.test(t)) return { on: "damaged", first: true };
  // Midnight Clock : « the twelfth hour counter ».
  if ((m = /^the (second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth) (\+1\/\+1|-1\/-1|[a-z]+) counter is put on ~$/i.exec(t))) {
    return { on: "countersPut", kind: m[2]!.toLowerCase(), nth: ["", "", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth"].indexOf(m[1]!.toLowerCase()) };
  }
  // Fathom Mage : « Whenever a +1/+1 counter is put on this creature » (chaque pose de marqueurs de ce genre).
  if ((m = /^an? (\+1\/\+1|-1\/-1|[a-z]+) counter is put on ~$/i.exec(t))) return { on: "countersPut", kind: m[1]!.toLowerCase() };
  if ((m = /^one or more counters are put on ~( for the first time each turn)?$/i.exec(t))) return { on: "countersPut", kind: "*", ...(m[1] ? { firstEachTurn: true } : {}) };
  if ((m = /^one or more (\+1\/\+1|-1\/-1|[a-z]+) counters are put on ~( for the first time each turn)?$/i.exec(t))) return { on: "countersPut", kind: m[1]!.toLowerCase(), ...(m[2] ? { firstEachTurn: true } : {}) };
  if ((m = /^you put one or more (\+1\/\+1|-1\/-1) counters on a creature( you control)?$/i.exec(t))) return { on: "countersPut", kind: m[1]!, byYouOnAny: true, ...(m[2] ? { yours: true } : {}) };
  if ((m = /^you put one or more ([a-z]+) counters on a permanent you control$/i.exec(t))) return { on: "countersPut", kind: m[1]!.toLowerCase(), byYouOnPermanent: true, yours: true };
  // Rikku, Resourceful Guardian : « you put one or more counters on a creature » (n'importe quelle créature, la source comprise).
  if (/^you put one or more counters on a creature$/i.test(t)) return { on: "countersPut", kind: "*", byYouOnAny: true };
  if (/^you put one or more counters on another creature$/i.test(t)) return { on: "countersPut", kind: "*", byYouOnOther: true };
  // I Am Untouchable : « When combat damage is dealt to you » : une fois par étape de blessures de combat (510.2), quelles que soient les créatures.
  if (/^combat damage is dealt to you$/i.test(t)) return { on: "combatDamage", self: false, creature: "any", player: "you", batched: true };
  // Tamiyo, Upriser Crowned : « one or more creatures deal combat damage to you while you're the monarch » (monarque au moment des blessures, avant qu'il ne change, 724.2).
  if (/^one or more creatures deal combat damage to you while you're the monarch$/i.test(t)) return { on: "combatDamage", self: false, creature: "any", player: "you", batched: true, whileMonarch: true };
  // Nelly Borca : « one or more creatures an opponent controls deal combat damage to one or more of your opponents » : une fois par contrôleur (603.2c).
  if (/^one or more creatures an opponent controls deal combat damage to one or more of your opponents$/i.test(t)) {
    return { on: "combatDamage", self: false, creature: "opponent", player: "opponent", batched: true, perController: true };
  }
  // Norn's Decree : « one or more creatures an opponent controls deal combat damage to you » : une capacité par adversaire (« that opponent » = le joueur de l'événement).
  if (/^one or more creatures an opponent controls deal combat damage to you$/i.test(t)) {
    return { on: "combatDamage", self: false, creature: "opponent", player: "you", batched: true, perController: true };
  }
  // Malcolm, Ramirez DePietro, Francisco : « one or more Pirates you control deal (combat) damage to a player / your opponents » : une capacité par joueur blessé.
  if ((m = /^one or more (nontoken )?([A-Z][a-z]+)s you control deal (combat )?damage to (a player|your opponents|an opponent)$/.exec(t))) {
    return {
      on: "combatDamage", self: false, creature: "you", player: m[4] === "a player" ? "any" : "opponent", batched: true, subtype: singularSubtypeName(`${m[2]!}s`),
      ...(!m[3] ? { anyDamage: true } : {}), ...(m[1] ? { nontoken: true } : {}),
    };
  }
  // Hordewing Skaab : « one or more Zombies you control deal combat damage to one or more of your opponents » : une seule capacité pour le lot, `eventAmount` = adversaires blessés.
  if ((m = /^one or more ([A-Z][a-z]+)s you control deal combat damage to one or more of your opponents$/.exec(t))) {
    return { on: "combatDamage", self: false, creature: "you", player: "opponent", batched: true, subtype: singularSubtypeName(`${m[1]!}s`), oncePerBatch: true };
  }
  // Forth Eorlingas! : « … deal combat damage to one or more players » : une seule capacité pour tout le lot (603.2c).
  if ((m = /^one or more creatures you control(?: with base power (\d+))? deal combat damage to (a player|one or more players)$/i.exec(t))) {
    return { on: "combatDamage", self: false, creature: "you", player: "any", batched: true, ...(m[1] ? { basePower: parseInt(m[1], 10) } : {}), ...(m[2]!.toLowerCase() === "a player" ? {} : { oncePerBatch: true }) };
  }
  // Kutzil, Malamet Exemplar : « one or more creatures you control each with power greater than its base power deal combat damage to a player ».
  if (/^one or more creatures you control each with power greater than (?:its|their) base power deals? combat damage to a player$/i.test(t)) {
    return { on: "combatDamage", self: false, creature: "you", player: "any", batched: true, powerAboveBase: true };
  }
  // The Beast, Deathless Prince : « a creature deals combat damage to its owner ».
  if (/^a creature deals combat damage to enchanted player$/i.test(t)) return { on: "combatDamage", self: false, creature: "any", player: "any", auJoueurEnchante: true };
  if (/^a creature deals combat damage to its owner$/i.test(t)) return { on: "combatDamage", self: false, creature: "any", player: "any", toOwner: true };
  // The Rani : « a goaded creature deals combat damage to one of your opponents ».
  if ((m = /^a goaded creature deals combat damage to (a player|an opponent|one of your opponents)$/i.exec(t))) {
    return { on: "combatDamage", self: false, creature: "any", player: m[1] === "a player" ? "any" : "opponent", goaded: true };
  }
  // Jocasta : « your commander deals combat damage to a player ».
  if ((m = /^your commander deals combat damage to (a player|an opponent|one of your opponents)$/i.exec(t))) {
    return { on: "combatDamage", self: false, creature: "you", player: m[1] === "a player" ? "any" : "opponent", commander: true };
  }
  // Cosima (Omenkeel) : « a Vehicle you control deals combat damage to a player ».
  if ((m = /^a Vehicle you control deals combat damage to (a player|an opponent|one of your opponents)$/.exec(t))) {
    return { on: "combatDamage", self: false, creature: "you", player: m[1] === "a player" ? "any" : "opponent", types: ["vehicle"] };
  }
  // Mikaeus, the Unhallowed : « a Human deals damage to you » (type de créature de la source).
  if ((m = /^an? ([A-Z][a-z]+)( you control| an opponent controls)? deals? (combat )?damage to (a player|you|an opponent|one of your opponents)$/.exec(t)) && !["Vehicle", "Creature"].includes(m[1]!)) {
    const controls = (m[2] ?? "").trim();
    return {
      on: "combatDamage", self: false, creature: controls === "you control" ? "you" : controls ? "opponent" : "any",
      player: m[4] === "a player" ? "any" : m[4] === "you" ? "you" : "opponent", subtype: m[1]!, ...(!m[3] ? { anyDamage: true } : {}),
    };
  }
  // « ~ », « equipped creature », « a nontoken creature you control », « an artifact creature you control », « a creature token you control »…
  if ((m = /^(~|equipped creature|enchanted creature|an? ((?:(?:nontoken|token|legendary|artifact|modified) )*)creature( token)?( you control| an opponent controls)?(?: with (deathtouch|flying|trample|lifelink|infect|menace|first strike|double strike|haste|vigilance|reach))?) deals? (combat )?damage to (a player|an opponent|one of your opponents|you)$/.exec(t))) {
    const who = m[1]!.replace(/ with [a-z ]+$/, "");
    const to = m[7]!.toLowerCase();
    const adj = (m[2] ?? "").trim().split(/\s+/);
    const token = adj.includes("token") || !!m[3];
    if (token && adj.includes("nontoken")) return null;
    return {
      on: "combatDamage",
      self: who === "~",
      creature: who.endsWith("you control") ? "you" : who.endsWith("opponent controls") ? "opponent" : "any",
      player: to === "a player" ? "any" : to === "you" ? "you" : "opponent",
      ...(/^(?:equipped|enchanted) /.test(who) ? { attached: true } : {}),
      ...(!m[6] ? { anyDamage: true } : {}),
      ...(m[5] ? { keyword: m[5].toLowerCase() } : {}),
      ...(token ? { token: true } : {}),
      ...(adj.includes("nontoken") ? { nontoken: true } : {}),
      ...(adj.includes("legendary") ? { legendary: true } : {}),
      ...(adj.includes("artifact") ? { types: ["artifact"] } : {}),
      ...(adj.includes("modified") ? { modified: true } : {}),
    };
  }
  // The Red Terror : « a red source you control deals damage to one or more permanents and/or players » ;
  // Ghyrson Starn : « another source you control deals exactly 1 damage to a permanent or player » (un déclenchement par destinataire).
  if ((m = /^(a|another) (?:(white|blue|black|red|green) )?source you control deals (?:exactly (\d+) )?damage to (one or more permanents and\/or players|a permanent or player)$/i.exec(t))) {
    const colors: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
    return {
      on: "dealsDamage",
      by: "yours",
      ...(m[1]!.toLowerCase() === "another" ? { another: true } : {}),
      ...(m[2] ? { color: colors[m[2].toLowerCase()]! } : {}),
      ...(m[3] ? { exactly: parseInt(m[3], 10) } : {}),
      ...(/^a permanent/i.test(m[4]!) ? { recipient: true } : {}),
    };
  }
  // Taii Wakeen : « a source you control deals noncombat damage to a creature equal to that creature's toughness ».
  if (/^a source you control deals noncombat damage to a creature equal to that creature's toughness$/i.test(t)) return { on: "dealsDamage", by: "yours", noncombat: true, to: "creature", egalesALEndurance: true };
  // Blessures infligées par une source, quel que soit le destinataire (ou vers une créature, un joueur ou un planeswalker…) : une fois par source (603.2c).
  if ((m = /^(~|equipped creature|enchanted creature|a source you control|a noncreature source you control) deals (combat |noncombat )?damage(?: to (a creature|a player or planeswalker|a player or battle|an opponent))?$/i.exec(t))) {
    const who = m[1]!.toLowerCase();
    const kind = (m[2] ?? "").trim().toLowerCase();
    const to = (m[3] ?? "").toLowerCase();
    // « a source you control deals damage to an opponent » sans « noncombat » : déjà lu par les blessures à un joueur pour une créature ; ici toutes les sources.
    return {
      on: "dealsDamage",
      by: who === "~" ? "self" : who.endsWith("creature") ? "attached" : "yours",
      ...(who.startsWith("a noncreature") ? { noncreature: true } : {}),
      ...(kind === "combat" ? { combat: true } : kind === "noncombat" ? { noncombat: true } : {}),
      ...(to === "a creature" ? { to: "creature" as const } : to === "an opponent" ? { to: "opponent" as const } : to === "a player or planeswalker" ? { to: "playerOrPlaneswalker" as const } : to === "a player or battle" ? { to: "playerOrBattle" as const } : {}),
    };
  }
  // Quilled Greatwurm : « a creature you control deals combat damage during your turn » (à n'importe quel destinataire, une fois par créature, 603.2c).
  if ((m = /^a creature you control deals (combat )?damage( during your turn)?$/i.exec(t))) {
    return { on: "dealsDamage", by: "yours", creature: true, ...(m[1] ? { combat: true } : {}), ...(m[2] ? { yourTurn: true } : {}) };
  }
  // Tamiyo, Field Researcher (capacité retardée, filtrée sur ses créatures visées) : « a creature deals combat damage » (une fois par créature, 603.2c).
  // Hunter's Insight : « that creature deals combat damage to a player or planeswalker » (capacité retardée liée à la créature choisie).
  if ((m = /^a creature deals (combat )?damage(?: to (a player or planeswalker))?$/i.exec(t))) return { on: "dealsDamage", by: "any", creature: true, ...(m[1] ? { combat: true } : {}), ...(m[2] ? { to: "playerOrPlaneswalker" as const } : {}) };
  // Chandra's Spitfire : « an opponent is dealt noncombat damage » (une fois par adversaire blessé).
  if ((m = /^an opponent is dealt (combat |noncombat )?damage$/i.exec(t))) {
    const kind = (m[1] ?? "").trim().toLowerCase();
    return { on: "dealsDamage", by: "any", to: "opponent", ...(kind === "combat" ? { combat: true } : kind === "noncombat" ? { noncombat: true } : {}) };
  }
  // Desecrated Tomb : « one or more creature cards leave your graveyard » ; Murktide Regent : « an instant or sorcery card leaves your graveyard ».
  if ((m = /^(one or more|an?) (?:((?:artifact|creature|enchantment|instant|sorcery|land|planeswalker|battle|kindred)(?:(?:,| and\/or| or|, and\/or|, or) (?:artifact|creature|enchantment|instant|sorcery|land|planeswalker|battle|kindred))*) )?cards? leaves? your graveyard$/i.exec(t))) {
    const types = m[2] ? m[2].toLowerCase().split(/,? (?:and\/or|or) |, /) : [];
    return { on: "leftGraveyard", batched: m[1]!.toLowerCase() === "one or more", ...(types.length > 0 ? { types } : {}) };
  }
  if ((m = /^you expend (\d+)$/i.exec(t))) return { on: "expend", n: parseInt(m[1]!, 10) };
  if (RE_SORTIE_DU_CHAMP_DE_BATAILLE.test(t)) return { on: "leaves" };
  if (/^your commander leaves the battlefield$/i.test(t)) return { on: "leaves", commander: true };
  if (/^a creature other than ~ is exiled from the battlefield$/i.test(t)) return { on: "leaves", to: ["exile"], others: true };
  if ((m = /^a creature with an? ([a-z+\/0-9-]+) counter on it (dies|is put into exile|dies or is put into exile)$/i.exec(t))) {
    const what = m[2]!.toLowerCase();
    const to: Zone[] = [...(what.includes("dies") ? (["graveyard"] as Zone[]) : []), ...(what.includes("exile") ? (["exile"] as Zone[]) : [])];
    return { on: "leaves", to, others: true, counter: m[1]!.toLowerCase() };
  }
  // Earthbend (701.66a) : « When that land dies or is put into exile » (capacité retardée, lue comme « a creature dies or is put into exile »).
  if ((m = /^a creature (dies|is put into exile|dies or is put into exile)$/i.exec(t))) {
    const what = m[1]!.toLowerCase();
    const to: Zone[] = [...(what.includes("dies") ? (["graveyard"] as Zone[]) : []), ...(what.includes("exile") ? (["exile"] as Zone[]) : [])];
    if (to.length === 2) return { on: "leaves", to, others: true };
  }
  if (/^~ becomes unattached from a permanent$/i.test(t)) return { on: "unattached" };
  // Rancor : « When this Aura is put into a graveyard from the battlefield ».
  if (/^~ is put into a graveyard from the battlefield$/i.test(t)) return { on: "leaves", to: ["graveyard"] };
  if ((m = /^(?:enchanted (?:permanent|creature)|equipped creature) (dies|is put into exile|dies or is put into exile|leaves the battlefield)$/i.exec(t))) {
    const what = m[1]!.toLowerCase();
    const to: Zone[] = what.startsWith("leaves") ? [] : [...(what.includes("dies") ? (["graveyard"] as Zone[]) : []), ...(what.includes("exile") ? (["exile"] as Zone[]) : [])];
    return { on: "leaves", enchanted: true, ...(to.length > 0 ? { to } : {}) };
  }
  // Sphinx of the Second Sun : « At the beginning of each of your postcombat main phases » (chaque phase principale après un combat).
  if ((m = /^the beginning of (?:each of )?(your|each player's|each opponent's) postcombat main phases?$/i.exec(t))) return { on: "step", step: "main2", whose: whose(m[1]!)! };
  if (/^the beginning of each postcombat main phase$/i.test(t)) return { on: "step", step: "main2", whose: "any" };
  if (/^the beginning of each of enchanted player's postcombat main phases$/i.test(t)) return { on: "step", step: "main2", whose: "any", enchanted: true };
  // Reluctant Role Model : « At the beginning of your second main phase » (la seconde phase principale = la phase principale d'après combat, 505.1).
  if ((m = /^the beginning of (your|each player's|each opponent's) (?:second|postcombat) main phase$/i.exec(t))) return { on: "step", step: "main2", whose: whose(m[1]!)! };
  if ((m = /^the beginning of (your|each|each player's|each opponent's) (?:first|precombat) main phase$/i.exec(t))) {
    return { on: "step", step: "main1", whose: whose(m[1]!)! };
  }
  // Kitt Kanto : « that player » est le joueur actif.
  if (/^the beginning of combat on each player's turn$/i.test(t)) return { on: "step", step: "beginCombat", whose: "any" };
  if (/^the beginning of combat on your turn$/i.test(t)) return { on: "step", step: "beginCombat", whose: "you" };
  // Champions of Minas Tirith : « At the beginning of combat on each opponent's turn » (« that opponent » : le joueur actif).
  if (/^the beginning of combat on each opponent's turn$/i.test(t)) return { on: "step", step: "beginCombat", whose: "opponent" };
  if (/^the beginning of each combat$/i.test(t)) return { on: "step", step: "beginCombat", whose: "any" };
  // Kytheon, Hero of Akros : « At end of combat, … » (l'étape de fin de combat de chaque tour, 511).
  if (/^end of combat$/i.test(t)) return { on: "step", step: "endCombat", whose: "any" };
  // Rose, Cutthroat Raider : « At end of combat on your turn, … ».
  if (/^(?:the )?end of combat on your turn$/i.test(t)) return { on: "step", step: "endCombat", whose: "you" };
  if (/^the beginning of enchanted player's first upkeep each turn$/i.test(t)) return { on: "step", step: "upkeep", whose: "any", enchanted: true, first: true };
  if (/^the beginning of combat on enchanted (?:player|opponent)'s turn$/i.test(t)) return { on: "step", step: "beginCombat", whose: "any", enchanted: true };
  if (/^the beginning of enchanted player's upkeep$/i.test(t)) return { on: "step", step: "upkeep", whose: "any", enchanted: true };
  // Unstable Mutation, Cursed Land : « the upkeep of enchanted creature's controller ».
  if (/^the beginning of the upkeep of enchanted (?:creature|land|enchantment|artifact|permanent)'s controller$/i.test(t)) return { on: "step", step: "upkeep", whose: "any", attachedController: true };
  // Archivist of Gondor : « At the beginning of the monarch's end step » (724.2).
  if (/^the beginning of the monarch's end step$/i.test(t)) return { on: "step", step: "end", whose: "any", monarch: true };
  // Putrefax : « At the beginning of the end step » (celui de chaque tour).
  // Waylay, Thawing Glaciers : texte des capacités retardées « at the beginning of the next cleanup step » (514.3a).
  if (/^the beginning of the cleanup step$/i.test(t)) return { on: "step", step: "cleanup", whose: "any" };
  if (/^the beginning of the end step$/i.test(t)) return { on: "step", step: "end", whose: "any" };
  if ((m = /^the beginning of (your|each|each player's|each opponent's|your opponents') (upkeep|draw step|end step)$/i.exec(t))) {
    const step = m[2]!.toLowerCase().startsWith("upkeep") ? "upkeep" : m[2]!.toLowerCase().startsWith("draw") ? "draw" : "end";
    return { on: "step", step, whose: whose(m[1]!)! };
  }
  // Conditions en pièces (dernier recours, sans changer une lecture existante) : le moment en fin de phrase, puis sujet × verbe.
  const during = splitDuring(t);
  if (during) {
    const base = parseTriggerCondition(during.base);
    return base && !base.during ? { ...base, during: during.during } : null;
  }
  // Nihiloor : « you attack with a creature an opponent owns » : une fois par créature déclarée attaquante (508.3c).
  if ((m = /^you attack with an? (creature an opponent owns)$/i.exec(t))) {
    const filter = parsePermanentFilterText(m[1]!);
    return filter && { on: "combat", attacks: true, blocks: false, anyCreature: true, filter: { ...filter, controller: "you" }, proprietaire: true };
  }
  return parseConditionPieces(t) ?? lireEvenement(t, parseTriggerCondition);
}


/**
 * Une ou plusieurs conditions : « you play a legendary land or cast a legendary
 * spell » (Shanid) donne deux déclencheurs au même effet.
 */
export function parseTriggerConditions(text: string): TriggerCondition[] | null {
  const single = parseTriggerCondition(text);
  if (single) return [single];
  // Orcish Bowmasters : « ~ enters and whenever an opponent draws a card except … ».
  const entersAnd = /^~ enters and whenever (.+)$/i.exec(text.trim());
  if (entersAnd) {
    const a = parseTriggerCondition("~ enters");
    const b = parseTriggerConditions(entersAnd[1]!);
    if (a && b) return [a, ...b];
  }
  // Curse of Shaken Faith : « enchanted player casts a spell other than the first spell they cast each turn or copies a spell ».
  const copie = /^(enchanted player) (casts .+) or (copies a spell)$/i.exec(text.trim());
  if (copie) {
    const a = parseTriggerCondition(`${copie[1]!} ${copie[2]!}`);
    const b = parseTriggerCondition(`${copie[1]!} ${copie[3]!}`);
    if (a && b) return [a, b];
  }
  // Recycle, Juju Bubble : « you play a card » : jouer un terrain ou lancer un sort (701.14a).
  const jouer = /^(you|an opponent|a player) plays? a card$/i.exec(text.trim());
  if (jouer) {
    const a = parseTriggerCondition(`${jouer[1]} plays a land`);
    const b = parseTriggerCondition(`${jouer[1]} casts a spell`);
    if (a && b) return [a, b];
  }
  // Rendmaw : « you play a card with two or more card types ».
  const jouerTypes = /^you play a card with two or more card types$/i.test(text.trim());
  if (jouerTypes) {
    const [a, b] = parseTriggerConditions("you play a card") ?? [];
    if (a?.on === "landPlayed" && b?.on === "cast") return [{ ...a, minTypes: 2 }, { ...b, minTypes: 2 }];
  }
  // Wax-Wane Witness : « you gain or lose life during your turn ».
  const vie = /^(you|an opponent|a player) gains? or loses? life(.*)$/i.exec(text.trim());
  if (vie) {
    const a = parseTriggerCondition(`${vie[1]} gains life${vie[2]}`);
    const b = parseTriggerCondition(`${vie[1]} loses life${vie[2]}`);
    if (a && b) return [a, b];
  }
  // Kindred Discovery : « a creature you control of the chosen type enters or attacks ».
  const entersOrAttacks = /^(.+) enters or attacks$/i.exec(text.trim());
  if (entersOrAttacks) {
    const a = parseTriggerCondition(`${entersOrAttacks[1]} enters`);
    const b = parseTriggerCondition(`${entersOrAttacks[1]} attacks`);
    if (a && b) return [a, b];
  }
  // Tectonic Giant : « ~ attacks or becomes the target of a spell an opponent controls » : deux événements, une même capacité.
  const attacksOrTargeted = /^(.+?) attacks or (becomes the target of .+)$/i.exec(text.trim());
  if (attacksOrTargeted) {
    const a = parseTriggerCondition(`${attacksOrTargeted[1]} attacks`);
    const b = parseTriggerCondition(`${attacksOrTargeted[1]} ${attacksOrTargeted[2]}`);
    if (a && b) return [a, b];
  }
  // Mirkwood Bats : « you create or sacrifice a token » : deux événements, une même capacité.
  const createOrSacrifice = /^you create or sacrifice an? (creature )?token$/i.exec(text.trim());
  if (createOrSacrifice) {
    const a = parseTriggerCondition(`you create a ${createOrSacrifice[1] ?? ""}token`);
    const b = parseTriggerCondition("you sacrifice a token");
    if (a && b) return [a, b];
  }
  // Warped Tusker : « you cast or cycle ~ ».
  if (/^you cast or cycle ~$/i.test(text.trim())) {
    const a = parseTriggerCondition("you cast ~");
    const b = parseTriggerCondition("you cycle ~");
    if (a && b) return [a, b];
  }
  // Staff of the Mind Magus : « you cast a blue spell or an Island you control enters ».
  const castOrEnters = /^(you cast .+?) or (an? .+ enters(?: from exile)?)$/i.exec(text.trim());
  if (castOrEnters) {
    const a = parseTriggerCondition(castOrEnters[1]!);
    const b = parseTriggerCondition(castOrEnters[2]!);
    if (a && b) return [a, b];
  }
  // Shrine of Boundless Growth : « the beginning of your upkeep and whenever you cast a green spell » ;
  // Necklace of Girion : « you cast a green spell and whenever a Forest you control enters » : deux déclencheurs au même effet.
  const twice = /^(.+?) and (?:whenever|when|at) (.+)$/i.exec(text.trim());
  if (twice) {
    const a = parseTriggerCondition(twice[1]!);
    const b = parseTriggerCondition(twice[2]!);
    if (a && b) return [a, b];
  }
  // Trouble in Pairs : « an opponent attacks you with two or more creatures, draws their second card each turn, or casts their second spell each turn » :
  // un même sujet, plusieurs verbes ; un déclencheur par verbe (événements distincts).
  const verbs = /^(you|an opponent|a player) ((?:attacks|draws|casts|gains|loses|sacrifices|discards|plays) [^,]+?), ((?:attacks|draws|casts|gains|loses|sacrifices|discards|plays) [^,]+?),? or ((?:attacks|draws|casts|gains|loses|sacrifices|discards|plays) .+)$/i.exec(text.trim());
  if (verbs) {
    const parts = [verbs[2]!, verbs[3]!, verbs[4]!].map((v) => parseTriggerCondition(`${verbs[1]} ${v}`));
    if (parts.every((c): c is TriggerCondition => !!c)) return parts;
  }
  // Campsite Cuisine : « ~ or a legendary creature you control enters » ; Syr Carah : « ~ or an instant or sorcery spell you control deals damage to a player » ;
  // Death Tyrant : « an attacking creature you control or a blocking creature an opponent controls dies » : deux sujets, un même verbe (une fois par événement, même si les deux conviennent).
  const sujets = /^((?:~|an?|another|equipped|enchanted) ?.*?) or ((?:an?|another) .+?) (enters|dies|attacks|becomes the target of .+|deals .+|is put into .+)$/i.exec(text.trim());
  if (sujets) {
    const a = parseTriggerCondition(`${sujets[1]} ${sujets[3]}`);
    const b = parseTriggerCondition(`${sujets[2]} ${sujets[3]}`);
    // One with the Kami : « enchanted creature or another modified creature you control dies » : une autre que la créature enchantée.
    if (a && b) return [a, /^(?:enchanted|equipped) /i.test(sujets[1]!) && /^another /i.test(sujets[2]!) ? { ...b, saufAttachee: true } : b];
  }
  const both = /^(you|an opponent|a player) (plays? an? (?:legendary )?land) or (casts? .+)$/i.exec(text.trim());
  if (both) {
    const a = parseTriggerCondition(`${both[1]} ${both[2]}`);
    const b = parseTriggerCondition(`${both[1]} ${both[3]}`);
    if (a && b) return [a, b];
  }
  return null;
}

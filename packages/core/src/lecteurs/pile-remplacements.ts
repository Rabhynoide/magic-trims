/**
 * Animation ciblée, sorts sur la pile, remplacements du tour
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : « becomes a N/N », copier ou changer les cibles d'un sort, exil au lieu du cimetière, remplacements « this turn », gagner la partie.
 * Effets produits : `animate`, `copySaddler`, `changeTargets`, `copyStackSpell`, `copyForEachOtherTarget`, `pumpTarget`, `grantTrigger`, `exileUntilTotalMv`, `castAmongExiled`, `castCopyEventCard`, `exileIfDies`, `damageModifyTurn`, `drawShield`, `enterControlTurn`, `graveyardReplaceTurn`, `exileGraveyardCard`, `winIf`, `exiledWithToBottom`.
 */
import { parseDamageModify } from "../damage-modify.js";
import { parsePermanentFilter, permanentLabel } from "../effects-filters.js";
import type { Effect } from "../effects-types.js";
import { graveyardLabel, parseGraveyardTarget } from "../effects-types-filtres.js";
import { parseSpellEffects } from "../effects.js";
import { parseCount, parseGraveyardReplace, parseStaticLine, parseXValue } from "../statics.js";
import { keywordList, NUMBER_WORDS } from "../text.js";
import { COLOR_WORDS, parseSpellClass } from "../statics-filtres.js";
import type { CountSpec } from "../statics-types.js";
import type { Lecture } from "./contexte.js";
import { DRAW_SHIELD_SAFE, drawShieldLabel, stackObjectSpec } from "./outils.js";

/** Animation ciblée, sorts sur la pile, remplacements du tour : « becomes a N/N », copier ou changer les cibles d'un sort, exil au lieu du cimetière, remplacements « this turn », gagner la partie. */
export function lirePileRemplacements(c: Lecture): boolean {
  const { cardName, result, target, sentences, followUps } = c;
  const { s } = c;
  const { sentence } = c;
  let m: RegExpExecArray | null;
  // The Curse of Fenric : « Target nontoken creature becomes a 6/6 legendary Horror creature named Fenric and loses all abilities. » (pour toujours, 611.2).
  if ((m = /^target (.+?) becomes an? (\d+)\/(\d+) (legendary )?([A-Z][a-z]+) creature named ([A-Z][\w' -]*) and loses all abilities$/.exec(s.charAt(0).toLowerCase() + s.slice(1))) && parsePermanentFilter(m[1]!)?.types.includes("creature")) {
    const filter = parsePermanentFilter(m[1]!)!;
    const t = target({ label: permanentLabel(filter), permanent: filter });
    result.effects.push({ type: "animate", target: t, power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10), subtypes: [m[5]!], keywords: [], duration: "forever", setTypes: true, loseAbilities: true, name: m[6]!, ...(m[4] ? { legendary: true } : {}) });
    return true;
  }
  // Hunted by The Family : « Target creature becomes a 1/1 white Human creature and loses all abilities » (sans durée : pour toujours, 611.2).
  if ((m = /^target creature becomes an? (\d+)\/(\d+) (white|blue|black|red|green) ([A-Z][a-z]+) creature and loses all abilities$/.exec(s.charAt(0).toLowerCase() + s.slice(1)))) {
    const letters: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
    const t = target({ label: "créature", permanent: { types: ["creature"], notTypes: [] } });
    result.effects.push({ type: "animate", target: t, power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10), colors: [letters[m[3]!]!], subtypes: [m[4]!], keywords: [], duration: "forever", setTypes: true, loseAbilities: true });
    return true;
  }
  // Calamity, Galloping Inferno : « choose a nonlegendary creature that saddled it this turn and create a tapped and attacking token that's a copy of it.
  // Sacrifice that token at the beginning of the next end step. Repeat this process once. »
  if (/^choose a nonlegendary creature that saddled (?:it|~) this turn and create a tapped and attacking token that's a copy of it$/i.test(s) && /^sacrifice that token at the beginning of the next end step\.?$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) {
    const repeat = /^repeat this process once\.?$/i.test(sentences[sentences.indexOf(sentence) + 2]?.trim() ?? "");
    result.effects.push({ type: "copySaddler", times: repeat ? 2 : 1 });
    followUps.push(/^sacrifice that token at the beginning of the next end step$/i);
    if (repeat) followUps.push(/^repeat this process once$/i);
    return true;
  }
  // Wyll's Reversal : « Choose target spell or ability with one or more targets » ; Radiant Performer : « … that targets only a single permanent or player ».
  if ((m = /^choose target (.+? (?:spell|ability)) (with one or more targets|that targets only a single permanent or player)$/i.exec(s)) && stackObjectSpec(m[1]!)) {
    const spec = stackObjectSpec(m[1]!)!;
    target({ ...spec, ...(/^with/i.test(m[2]!) ? { withTargets: true } : { onlyPermanentOrPlayer: true }) });
    return true;
  }
  // Wyll's Reversal : « You may choose new targets for that spell or ability » (la cible de la phrase « Choose target … », 115.7).
  if (/^you may choose new targets for that spell or ability$/i.test(s) && result.targets.at(-1)?.stackAbility) {
    result.effects.push({ type: "changeTargets", target: result.targets.length - 1 });
    return true;
  }
  // Wyll's Reversal : « Then copy it. You may choose new targets for the copy. » (l'objet dont les cibles viennent de changer).
  if (/^(?:then )?copy it$/i.test(s) && result.effects.at(-1)?.type === "changeTargets") {
    result.effects.push({ type: "copyStackSpell", target: (result.effects.at(-1) as Extract<Effect, { type: "changeTargets" }>).target, times: 1 });
    return true;
  }
  // Radiant Performer : « Copy that spell or ability for each other permanent or player the spell or ability could target.
  // Each copy targets a different one of those permanents and players. »
  if (/^copy that spell or ability for each other permanent or player the spell or ability could target$/i.test(s) && result.targets.at(-1)?.onlyPermanentOrPlayer) {
    result.effects.push({ type: "copyForEachOtherTarget", target: result.targets.length - 1 });
    followUps.push(/^each copy targets a different one of those permanents and players$/i);
    return true;
  }
  // Cryptek : « Choose another target artifact creature you control. » (la source exclue).
  if ((m = /^choose (another )?target (.+?)( other than (?:this creature|~))?$/i.exec(s))) {
    const filter = parsePermanentFilter(m[2]!);
    if (filter) {
      target({ label: permanentLabel(filter), permanent: filter, ...(m[1] || m[3] ? { another: true } : {}) });
      return true;
    }
  }
  // Subterfuge : « target creature gains flying and "Whenever this creature deals combat damage…" until end of turn ».
  if ((m = /^target creature gains ([a-z ]+?) and "((?:When|Whenever) .+?)\.?" until end of turn\.?$/i.exec(sentence.trim()))) {
    const t = target({ label: "créature", permanent: { types: ["creature"], notTypes: [] } });
    result.effects.push({ type: "pumpTarget", target: t, power: 0, toughness: 0, keywords: keywordList(m[1]!) }, { type: "grantTrigger", target: t, text: `${m[2]!}.` });
    return true;
  }
  // Legolas's Quick Reflexes : « Untap target creature. It gains reach, hexproof, and "Whenever … becomes tapped, …" until end of turn » (la cible précédente).
  if ((m = /^(?:it|that creature) gains ([a-z ,]+?),? and "((?:When|Whenever) .+?)\.?" until end of turn\.?$/i.exec(sentence.trim())) && result.targets.length > 0 && result.targets.at(-1)!.permanent?.types.includes("creature")) {
    const t = result.targets.length - 1;
    result.effects.push({ type: "pumpTarget", target: t, power: 0, toughness: 0, keywords: keywordList(m[1]!.replace(/,$/, "")) }, { type: "grantTrigger", target: t, text: `${m[2]!}.` });
    return true;
  }
  // Improvisation Capstone.
  if ((m = /^exile cards from the top of your library until you exile cards with total mana value (\d+) or greater$/i.exec(s))) {
    result.effects.push({ type: "exileUntilTotalMv", mv: parseInt(m[1]!, 10) });
    return true;
  }
  // When Will You Learn? : « each opponent exiles the top card of their library. You may cast any number of spells from among cards exiled this way … ».
  if (/^you may cast any number of spells from among (?:the )?cards exiled this way without paying their mana costs$/i.test(s) && result.effects.at(-1)?.type === "exileTop") {
    result.effects.push({ type: "castAmongExiled" });
    return true;
  }
  if (/^you may cast any number of spells from among them without paying their mana costs$/i.test(s) && result.effects.at(-1)?.type === "exileUntilTotalMv") {
    result.effects.push({ type: "castAmongExiled" });
    return true;
  }
  // Villainous Wealth : « Target opponent exiles the top X cards of their library. You may cast any number of spells with mana value X or less from among them without paying their mana costs. »
  if (/^you may cast any number of spells with mana value X or less from among them without paying their mana costs$/i.test(s) && result.effects.at(-1)?.type === "exileTop" && (result.effects.at(-1) as Extract<Effect, { type: "exileTop" }>).count === "X") {
    result.effects.push({ type: "castAmongExiled", maxMvX: true });
    return true;
  }
  // Mind's Dilation : « that player exiles the top card of their library. If it's a nonland card, you may cast it without paying its mana cost. » (un terrain n'est pas proposé).
  if (/^if it's a nonland card, you may cast it without paying its mana cost$/i.test(s) && result.effects.at(-1)?.type === "exileTop") {
    result.effects.push({ type: "castAmongExiled" });
    return true;
  }
  // Paradigme : « Then exile this spell. After you first resolve a spell with this name, you may cast a copy of it from exile … » (texte de rappel retiré).
  if (/^paradigm$/i.test(s)) {
    result.paradigm = true;
    result.exileSelf = true;
    return true;
  }
  if (/^epic$/i.test(s)) {
    result.effects.push({ type: "epique" });
    return true;
  }
  if (/^(?:you may )?cast a copy of that card without paying its mana cost$/i.test(s) && result.effects.length === 0) {
    result.effects.push({ type: "castCopyEventCard" });
    return true;
  }
  // Dissipate : « If that spell is countered this way, exile it instead of putting it into its owner's graveyard. » ; Hinder : « …put it on top of its owner's library instead of into that player's graveyard. »
  if ((m = /^if that spell is countered this way, (exile it instead of putting it into its owner's graveyard|put it (?:on top of its owner's library|into its owner's library on top) instead of (?:putting it )?into (?:its owner's|that player's) graveyard)$/i.exec(s))) {
    const last = result.effects.at(-1);
    if (last?.type === "counter") {
      last.instead = /^exile/i.test(m[1]!) ? "exile" : "libraryTop";
      return true;
    }
  }
  // Fiery Temper-like, Kolaghan's Command-like : « If that creature would die this turn, exile it instead. » (la cible de l'effet précédent, 614.1a).
  if (/^if (?:that|target) (?:creature|creature or planeswalker|permanent|planeswalker) would die this turn, exile it instead$|^if a (?:creature|permanent) dealt damage (?:this way|by ~) would die this turn, exile it instead$/i.test(s)) {
    const last = result.effects.at(-1);
    // Anger of the Gods, Underworld Fires : chaque créature blessée par les blessures de groupe qui précèdent.
    if (last?.type === "damageGroup" && /dealt damage/i.test(s)) {
      last.exileIfDies = true;
      return true;
    }
    // « dealt damage this way » : chaque cible blessée par les effets qui précèdent (Serpentine Spike, Torch the Tower).
    if (/dealt damage/i.test(s)) {
      const hurt = [...new Set(result.effects.flatMap((e) => (e.type === "damage" && typeof e.target === "number" ? [e.target] : [])))];
      if (hurt.length > 0) {
        for (const target of hurt) result.effects.push({ type: "exileIfDies", target, ifDealt: true });
        return true;
      }
    }
    // « that creature » : la cible du plus récent effet ciblé (Narset's Rebuke : « Add {U}{R}{W} » entre les deux).
    // Mawloc : « it fights up to one target creature an opponent controls » : la créature combattue (`b`).
    const aimed = [...result.effects].reverse().find((e) => ("target" in e && typeof e.target === "number") || e.type === "fightSelf" || e.type === "fight");
    const aimedTarget = aimed?.type === "fightSelf" || aimed?.type === "fight" ? aimed.b : aimed && "target" in aimed && typeof aimed.target === "number" ? aimed.target : undefined;
    if (!/dealt damage/i.test(s) && aimedTarget !== undefined) {
      result.effects.push({ type: "exileIfDies", target: aimedTarget });
      return true;
    }
  }
  // Hardened Berserker, Peerless Samurai : « The next spell you cast this turn costs {1} less to cast » ; Kaza, Roil Chaser, Maelstrom Muse : « The next instant or sorcery spell you cast
  // this turn costs {X} less to cast, where X is the number of Wizards you control / this creature's power as this ability resolves » (601.2f : la réduction s'applique au prochain sort qui correspond).
  if ((m = /^the next (?:(.+?) )?spell you cast this turn costs \{(\d+|X)\} less to cast(?:, where X is (.+?)(?: as this ability resolves)?)?$/i.exec(s))) {
    const filter = m[1] ? parseSpellClass(m[1]) : { colors: [], types: [], notTypes: [] };
    const x = m[2] !== "X" ? undefined : /^(?:this creature|~)'s power$/i.test(m[3] ?? "") ? ({ kind: "power", filter: { types: [], whose: "all", self: true }, total: true } satisfies CountSpec) : m[3] ? (parseXValue(m[3]) ?? parseCount(m[3])) : null;
    if (filter && x !== null && !filter.legendary && !filter.colorless && !filter.multicolored) {
      result.effects.push({ type: "costReductionTurn", reduction: { amount: m[2] === "X" ? 1 : parseInt(m[2]!, 10), colors: filter.colors, types: [...filter.types, ...(filter.subtypes ?? []).map((t) => t.toLowerCase())], notTypes: filter.notTypes, ...(x ? { x } : {}), ...(filter.faceDown ? { faceDown: true } : {}), next: true } });
      return true;
    }
  }
  // Rowan, Scion of War, Will, Scion of Peace : « Spells you cast this turn that are black and/or red cost {X} less to cast, where X is the amount of life you lost this turn. »
  if ((m = /^spells you cast this turn that are (white|blue|black|red|green)(?: and\/or (white|blue|black|red|green))? cost \{X\} less to cast, where X is (.+)$/i.exec(s))) {
    const x = parseXValue(m[3]!) ?? parseCount(m[3]!);
    if (x) {
      const colors = [m[1]!, m[2]].filter((w): w is string => !!w).map((w) => COLOR_WORDS[w.toLowerCase()]!);
      result.effects.push({ type: "costReductionTurn", reduction: { amount: 1, colors, types: [], notTypes: [], x } });
      return true;
    }
  }
  // Ballad of the Black Flag : « Historic spells you cast this turn cost {2} less to cast » (artefacts, légendaires, sagas : 700.6).
  if ((m = /^historic spells you cast this turn cost \{(\d+)\} less to cast$/i.exec(s))) {
    result.effects.push({ type: "costReductionTurn", reduction: { amount: parseInt(m[1]!, 10), colors: [], types: ["artifact", "legendary", "saga"], notTypes: [] } });
    return true;
  }
  // The Pieces Are Coming Together : « Artifact spells you cast this turn cost {2} less to cast » : la réduction du statique, pour ce tour seulement.
  {
    const turn = /^(.+? spells|spells) you cast this turn cost \{(\d+)\} less to cast$/i.exec(s);
    const st = turn ? parseStaticLine(`${turn[1]!} you cast cost {${turn[2]!}} less to cast.`) : null;
    if (st && !Array.isArray(st) && st.kind === "costReduction") {
      const { kind: _k, amount, colors, types, notTypes, ...others } = st;
      if (Object.keys(others).length === 0) {
        result.effects.push({ type: "costReductionTurn", reduction: { amount, colors, types, notTypes } });
        return true;
      }
    }
  }
  // Approach My Molten Realm : « Until your next turn, if a source would deal damage, it deals double that damage instead » (611.2b, 614.1a).
  {
    const until = /^until your next turn, (if .+)$/i.exec(s);
    const dm = until ? parseDamageModify(until[1]!) : null;
    if (dm && !dm.turn && !dm.mod.source.self && !dm.mod.source.attached && !dm.mod.to?.card?.self && !dm.mod.to?.card?.attached && dm.mod.to?.player !== "enchanted") {
      result.effects.push({ type: "damageModifyTurn", mod: dm.mod, duration: "untilYourNextTurn" });
      return true;
    }
  }
  // 614.1a jusqu'à la fin du tour : « If a source you control would deal damage this turn, it deals double that damage instead » (Insult, Goblin Goliath, The Flame of Keld III).
  {
    const dm = /^if /i.test(s) ? parseDamageModify(s) : null;
    if (dm?.turn && !dm.mod.source.self && !dm.mod.source.attached && !dm.mod.to?.card?.self && !dm.mod.to?.card?.attached && dm.mod.to?.player !== "enchanted") {
      result.effects.push({ type: "damageModifyTurn", mod: dm.mod });
      return true;
    }
  }
  // 614.11 « The next time you would draw a card this turn, you gain 5 life / create a 2/2 green Bear creature token instead » (Words of
  // Worship, Words of Wilding) : seulement des effets sans cible ni choix (exécutés pendant la pioche, 614.11a).
  if ((m = /^the next time you would draw a card this turn, (?:instead (.+)|(.+) instead)$/i.exec(s))) {
    const inner = parseSpellEffects(`${m[1] ?? m[2]}.`, cardName);
    if (inner.unknown.length === 0 && inner.targets.length === 0 && inner.effects.length > 0 && inner.effects.every((e) => DRAW_SHIELD_SAFE.has(e.type))) {
      result.effects.push({ type: "drawShield", effects: inner.effects, label: drawShieldLabel(inner.effects) });
      return true;
    }
  }
  // Gather Specimens : remplacement d'arrivée jusqu'à la fin du tour, appliqué par `entryReplacement` (616.1b).
  if (/^if a creature would enter the battlefield under an opponent's control this turn, it enters under your control instead$/i.test(s)) {
    result.effects.push({ type: "enterControlTurn" });
    return true;
  }
  // « If a creature an opponent controls would die this turn, exile it instead » (Malicious Eclipse) ; Nexus of Fate : « If ~ would be put
  // into a graveyard from anywhere, reveal ~ and shuffle it into its owner's library instead » (remplacement de soi-même lu par `moveCardTo`).
  {
    const gr = /^if /i.test(s) ? parseGraveyardReplace(s) : null;
    if (gr?.turn && !gr.rep.self && !gr.rep.damagedBy) {
      result.effects.push({ type: "graveyardReplaceTurn", rep: gr.rep });
      return true;
    }
    if (gr && !gr.turn && gr.rep.self && gr.rep.anywhere) return true;
  }
  // Hour of Eternity : « Exile X target creature cards from your graveyard. » : exactement X cibles distinctes, choisies au lancement (601.2c).
  if ((m = /^exile X target (.+?) cards from your graveyard$/i.exec(s))) {
    const filter = parseGraveyardTarget(`target ${m[1]!} card from your graveyard`);
    if (filter) {
      const t = target({ label: graveyardLabel(filter), graveyard: filter, anyNumber: true, distinct: true, maxX: true, exactX: true });
      result.effects.push({ type: "exileGraveyardCard", target: t, all: true });
      return true;
    }
  }
  // Power Pack : « exile target instant or sorcery card from your graveyard chosen at random ».
  if ((m = /^exile target (instant or sorcery|instant|sorcery) card from your graveyard chosen at random$/i.exec(s))) {
    const types = m[1]!.toLowerCase().split(" or ");
    const t = target({ label: `carte ${types.map((x) => (x === "instant" ? "d'éphémère" : "de rituel")).join(" ou ")} de ton cimetière (au hasard)`, graveyard: { types, whose: "you" }, random: true });
    result.effects.push({ type: "exileGraveyardCard", target: t });
    return true;
  }
  // Gallifrey Stands : « Then if you control thirteen or more Doctors, you win the game. » (la condition « if you control … » est lue plus haut, `ifControls`).
  if (/^you win the game$/i.test(s) && c.pendingIf && c.pendingIf.from === result.effects.length) {
    result.effects.push({ type: "winIf", always: true });
    return true;
  }
  // Trial of a Time Lord : « If guilty gets more votes, the owner of each card exiled with this Saga puts that card on the bottom of their library. » (après le vote, `ifVote`).
  if (/^the owner of each card exiled with (?:~|this saga|this enchantment|this artifact|this creature) puts that card on the bottom of their library$/i.test(s)) {
    result.effects.push({ type: "exiledWithToBottom" });
    return true;
  }
  // River Song's Diary : « Whenever a player casts an instant or sorcery spell from their hand, exile it instead of putting it into a graveyard as it resolves. »
  // Feather, the Redeemed : « If you do, return it to your hand at the beginning of the next end step. » : la capacité retardée naît quand la carte est exilée ainsi.
  if (/^exile (?:it|that spell|that card) instead of putting it into (?:a|its owner's|their|your) graveyard as it resolves$/i.test(s)) {
    const RETOUR = /^if you do, return it to your hand at the beginning of the next end step$/i;
    const revient = RETOUR.test((c.sentences[c.sentences.indexOf(c.sentence) + 1] ?? "").replace(/\.$/, ""));
    if (revient) c.followUps.push(RETOUR);
    result.effects.push({ type: "exileEventSpellOnResolve", ...(revient ? { revient: true as const } : {}) });
    return true;
  }
  // Champion of the Path : « return the exiled card to its owner's hand » (carte exilée en payant le coût, `beholdExile`).
  if (/^(?:return the exiled cards? to (?:its|their) owners?'s? hands?|put the exiled card into your hand)$/i.test(s)) {
    result.effects.push({ type: "returnExiledToHand" });
    return true;
  }
  // Stitcher Geralf : « Exile up to two creature cards put into graveyards this way. » (jusqu'à N cartes de l'effet précédent, au choix du lanceur).
  if ((m = /^exile up to (one|two|three|four|\d+) ((?:(?:creature|artifact|enchantment|land|planeswalker|instant|sorcery) )?)cards? put into (?:a |their |your |all )?graveyards? this way$/i.exec(s)) && result.effects.length > 0) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
    result.effects.push({ type: "exileFromThisWay", count: n, types: m[2]!.trim() ? [m[2]!.trim().toLowerCase()] : [] });
    return true;
  }
  // Gorex : « choose a card at random exiled with Gorex and put that card into its owner's hand ».
  if (/^choose a card at random exiled with (?:~|this creature|it) and put that card into its owner's hand$/i.test(s)) {
    result.effects.push({ type: "returnExiledToHand", random: true });
    return true;
  }
  // Prowling Geistcatcher : « return each card exiled with it to the battlefield under your control ».
  if (/^return each card exiled with (?:~|it|this creature) to the battlefield under your control$/i.test(s)) {
    result.effects.push({ type: "returnExiledToBattlefield" });
    return true;
  }
  return false;
}

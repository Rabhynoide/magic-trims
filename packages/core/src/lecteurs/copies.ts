/**
 * Copies de sorts, de capacités et de permanents
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : copier un sort ou une capacité (nouvelles cibles), copies retardées, jetons copies et leurs suites (célérité, sacrifice en fin de tour).
 * Effets produits : `untapSelf`, `copyTriggered`, `rampage`, `counterSelf`, `becomeRenowned`, `moveCounterToEvent`, `lifeForMana`, `doubleEventX`, `copyEventAbility`, `delayedCopyTriggers`, `copyStackSpell`, `copyAllOnStack`, `tokenCopyOfChosenEach`, `delayedCopyCast`, `copySpell`, `copyEventCard`, `copyExiledForOthers`, `handToBottomDraw`, `copyEach`, `copySelf`, `copyEquipped`.
 */
import { parseSpellEffects } from "../effects.js";
import { amount, parsePermanentFilter } from "../effects-filters.js";
import { parseCopyExcept } from "../effects-helpers.js";
import type { CopyExcept, Effect } from "../effects-types.js";
import { knownKeyword } from "../effects-support.js";
import { keywordList, NUM } from "../text.js";
import { parseSpellFilter, spellLabel } from "../effects-match.js";
import type { Lecture } from "./contexte.js";
import { copieAuPronom } from "./copies-sorts.js";
import { lireSuiteJetonsCopies } from "./jetons-copies.js";
import { rangExil } from "./permission-exil.js";
import { stackObjectSpec } from "./outils.js";
import { RE_SACRIFIER_AU_PROCHAIN_ENTRETIEN_FIN } from "../motifs-phrases.js";

/** « You may choose new targets for the copy / copies » : phrase de suite d'une copie retardée (avec ou sans point final). */
const NOUVELLES_CIBLES_COPIE = /^you may choose (?:a )?new targets? for the copy$/i;
const NOUVELLES_CIBLES_COPIES = /^you may choose new targets for the copies$/i;
/** Suite d'une copie sur la pile : « … new targets for the / each copy / copies ». */
const NOUVELLES_CIBLES_SUITE = /^you may choose (?:a )?new targets? for (?:the|each) cop(?:y|ies)$/i;
const avecPoint = (re: RegExp): RegExp => new RegExp(`${re.source.slice(0, -1)}\\.?$`, "i");
const NOUVELLES_CIBLES_COPIE_POINT = avecPoint(NOUVELLES_CIBLES_COPIE);
const NOUVELLES_CIBLES_COPIES_POINT = avecPoint(NOUVELLES_CIBLES_COPIES);

/** Copies de sorts, de capacités et de permanents : copier un sort ou une capacité (nouvelles cibles), copies retardées, jetons copies et leurs suites (célérité, sacrifice en fin de tour). */
export function lireCopies(c: Lecture): boolean {
  const { result, target, sentences, followUps } = c;
  const { s } = c;
  const { sentence, prev } = c;
  let m: RegExpExecArray | null;
  if (lireSuiteJetonsCopies(c)) return true;
  // Coveted Jewel : « … gains control of ~. Untap it. »
  // Westvale Abbey : « Transform this land, then untap it. » (le même objet, 712.18).
  if (/^untap (?:it|~)$/i.test(s) && ((prev?.type === "gainControl" && prev.permanent === "self") || prev?.type === "transformSelf")) {
    result.effects.push({ type: "untapSelf" });
    return true;
  }
  // « When you cast this spell, copy it [for each time you've cast your commander from the command zone this game]. »
  // Mister Fantastic : « Copy target triggered ability you control twice. »
  if ((m = /^copy target triggered ability you control( twice| three times)?$/i.exec(s))) {
    const times = /twice/i.test(m[1] ?? "") ? 2 : /three/i.test(m[1] ?? "") ? 3 : 1;
    result.effects.push({ type: "copyTriggered", target: target({ label: "capacité déclenchée que tu contrôles", triggeredAbility: true }), times });
    return true;
  }
  // Rampage N (702.23a).
  if ((m = /^(?:~|it) gets \+(\d+)\/\+\1 until end of turn for each creature blocking it beyond the first$/i.exec(s))) {
    result.effects.push({ type: "rampage", n: parseInt(m[1]!, 10) });
    return true;
  }
  // Renommée (702.112a) : « put N +1/+1 counters on it and it becomes renowned ».
  if ((m = /^put (a|an|one|two|three|four|five|\d+) \+1\/\+1 counters? on (?:it|~) and (?:it|~) becomes renowned$/i.exec(s))) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };
    result.effects.push({ type: "counterSelf", kind: "+1/+1", count: words[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10) }, { type: "becomeRenowned" });
    return true;
  }
  // Greffe (702.58a).
  // Gatewatch Beacon : « move a loyalty counter from this artifact onto that planeswalker ».
  if ((m = /^move an? (\+1\/\+1|loyalty|[a-z]+) counter from ~ onto (?:that creature|that planeswalker|that permanent|it)$/i.exec(s))) {
    result.effects.push({ type: "moveCounterToEvent", kind: m[1]!.toLowerCase() });
    return true;
  }
  // Channel : « Until end of turn, any time you could activate a mana ability, you may pay 1 life. If you do, add {C}. »
  if (/^until end of turn, any time you could activate a mana ability, you may pay 1 life$/i.test(s) && /^if you do, add \{C\}\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    result.effects.push({ type: "lifeForMana" });
    followUps.push(/^if you do, add \{C\}$/i);
    return true;
  }
  if (/^double the value of X$/i.test(s)) {
    result.effects.push({ type: "doubleEventX" });
    return true;
  }
  if ((m = /^copy that ability( twice)?$/i.exec(s))) {
    result.effects.push({ type: "copyEventAbility", ...(m[1] ? { times: 2 } : {}) });
    return true;
  }
  // Jaya's Phoenix : « copy the next loyalty ability you activate this turn when you activate it ».
  if (/^copy the next loyalty ability you activate this turn when you activate it$/i.test(s)) {
    const fresh = NOUVELLES_CIBLES_COPIE_POINT.test(sentences[sentences.indexOf(sentence) + 1] ?? "");
    result.effects.push({ type: "delayedCopyTriggers", texts: [`Whenever you activate a loyalty ability, copy that ability.${fresh ? " You may choose new targets for the copy." : ""}`] });
    if (fresh) followUps.push(NOUVELLES_CIBLES_COPIE);
    return true;
  }
  // Repeated Reverberation : « When you next cast an instant spell, cast a sorcery spell, or activate a loyalty ability this turn, copy that spell or ability twice. »
  if (/^when you next cast an instant spell, cast a sorcery spell, or activate a loyalty ability this turn, copy that spell or ability twice$/i.test(s)) {
    const fresh = NOUVELLES_CIBLES_COPIES_POINT.test(sentences[sentences.indexOf(sentence) + 1] ?? "");
    const tail = fresh ? " You may choose new targets for the copies." : "";
    result.effects.push({ type: "delayedCopyTriggers", texts: [`Whenever you cast an instant or sorcery spell, copy that spell twice.${tail}`, `Whenever you activate a loyalty ability, copy that ability twice.${tail}`] });
    if (fresh) followUps.push(NOUVELLES_CIBLES_COPIES);
    return true;
  }
  // Magus Lucea Kane : « When you next cast a spell with {X} in its mana cost or activate an ability with {X} in its activation cost this turn, copy that spell or ability. » (603.7, 707.10)
  if ((m = /^when you next cast a spell with \{X\} in its mana cost( or activate an ability with \{X\} in its activation cost)? this turn, copy that (spell or ability|spell)( twice)?$/i.exec(s)) && !!m[1] === (m[2] === "spell or ability")) {
    const twice = !!m[3];
    const fresh = (twice ? NOUVELLES_CIBLES_COPIES_POINT : NOUVELLES_CIBLES_COPIE_POINT).test(sentences[sentences.indexOf(sentence) + 1] ?? "");
    const tail = fresh ? (twice ? " You may choose new targets for the copies." : " You may choose new targets for the copy.") : "";
    const times = twice ? " twice" : "";
    result.effects.push({
      type: "delayedCopyTriggers",
      texts: [`Whenever you cast a spell with {X} in its mana cost, copy that spell${times}.${tail}`, ...(m[1] ? [`Whenever you activate an ability with {X} in its activation cost, copy that ability${times}.${tail}`] : [])],
      label: m[1] ? "le prochain sort ou la prochaine capacité à {X}" : "le prochain sort à {X}",
    });
    if (fresh) followUps.push(twice ? NOUVELLES_CIBLES_COPIES : NOUVELLES_CIBLES_COPIE);
    return true;
  }
  // Leori : « choose a planeswalker type. Until end of turn, whenever you activate an ability of a planeswalker of that type, copy that ability. »
  if (/^choose a planeswalker type$/i.test(s) && /^until end of turn, whenever you activate an ability of a planeswalker of that type, copy that ability\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    const fresh = NOUVELLES_CIBLES_COPIES_POINT.test(sentences[sentences.indexOf(sentence) + 2] ?? "");
    result.effects.push({ type: "delayedCopyTriggers", texts: [`Whenever you activate an ability of a {TYPE} planeswalker, copy that ability.${fresh ? " You may choose new targets for the copies." : ""}`], repeat: true, chooseType: true });
    followUps.push(/^until end of turn, whenever you activate an ability of a planeswalker of that type, copy that ability$/i);
    if (fresh) followUps.push(NOUVELLES_CIBLES_COPIES);
    return true;
  }
  // Return the Favor : « Copy target instant spell, sorcery spell, activated ability, or triggered ability. » (707.10)
  if ((m = /^copy target (.+? (?:spell|ability)(?:,? (?:or )?.+? (?:spell|ability))+)$/i.exec(s)) && stackObjectSpec(m[1]!)?.stackAbility) {
    result.effects.push({ type: "copyStackSpell", target: target(stackObjectSpec(m[1]!)!), times: 1 });
    return true;
  }
  // Lithoform Engine : « Copy target activated or triggered ability you control. » (707.10)
  if ((m = /^copy target (activated or triggered|activated|triggered) ability( you control)?( twice)?$/i.exec(s))) {
    const kinds = m[1]!.toLowerCase();
    const label = `capacité ${kinds === "activated" ? "activée" : kinds === "triggered" ? "déclenchée" : "activée ou déclenchée"}${m[2] ? " que tu contrôles" : ""}`;
    result.effects.push({ type: "copyTriggered", target: target({ label, stackAbility: { activated: kinds !== "triggered", triggered: kinds !== "activated", ...(m[2] ? { youControl: true } : {}) } }), times: m[3] ? 2 : 1 });
    return true;
  }
  // Twincast, Reverberate, Lithoform Engine : « Copy target instant or sorcery spell [you control] [twice]. »
  if ((m = /^copy target (?:(.+?) )?spell( you control)?( twice)?$/i.exec(s))) {
    const spell = m[1] ? parseSpellFilter(m[1]) : { types: [], notTypes: [] };
    if (spell) {
      if (m[2]) spell.youControl = true;
      result.effects.push({ type: "copyStackSpell", target: target({ label: `${spellLabel(spell)}${m[2] ? " que tu contrôles" : ""}`, spell }), times: m[3] ? 2 : 1 });
      return true;
    }
  }
  // Benthic Anomaly : « for each opponent, choose a creature that player controls. Create a token that's a copy of one of those creatures, except its power is
  // equal to the total power of those creatures, its toughness is equal to the total toughness of those creatures, and it's a colorless Eldrazi creature. »
  if ((m = /^for each opponent, choose an? (.+?) that player controls$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    const next = (sentences[sentences.indexOf(sentence) + 1] ?? "").replace(/\.$/, "");
    const copy = /^create a token that's a copy of one of those (?:creatures|permanents)(?:, except (its power is equal to the total power of those creatures, its toughness is equal to the total toughness of those creatures,? and )?(.+))?$/i.exec(next);
    const except = copy?.[2] ? parseCopyExcept(copy[2]) : undefined;
    if (copy && except !== null && (!copy[1] || copy[2])) {
      result.effects.push({ type: "tokenCopyOfChosenEach", filter: { ...parsePermanentFilter(m[1]!)!, controller: "opponent" }, ...(copy[1] ? { totalPT: true } : {}), ...(except ? { except } : {}) });
      followUps.push(/^create a token that's a copy of one of those /i);
      return true;
    }
  }
  // Ulalek, Fused Atrocity : « copy all spells you control, then copy all other activated and triggered abilities you control ».
  if ((m = /^copy all spells you control(, then copy all other activated and triggered abilities you control)?$/i.exec(s))) {
    result.effects.push({ type: "copyAllOnStack", abilities: !!m[1] });
    return true;
  }
  if (/^(?:then )?copy all other activated and triggered abilities you control$/i.test(s) && prev?.type === "copyAllOnStack") {
    prev.abilities = true;
    return true;
  }
  if (NOUVELLES_CIBLES_SUITE.test(s) && (prev?.type === "copyTriggered" || prev?.type === "copyStackSpell" || prev?.type === "copyEventAbility" || prev?.type === "copyAllOnStack")) {
    prev.newTargets = true;
    return true;
  }
  // Narset's Reversal : « Copy target instant or sorcery spell, then return it to its owner's hand. » : « it » est le sort ciblé, encore sur la pile.
  if (/^(?:then )?return it to its owner's hand$/i.test(s) && prev?.type === "copyStackSpell") {
    result.effects.push({ type: "spellToZone", target: prev.target, to: "hand" });
    return true;
  }
  // « You may choose new targets for the copy » : les cibles se choisissent en créant la copie (707.10c), avant le renvoi du sort d'origine.
  const avant = result.effects.at(-2);
  if (NOUVELLES_CIBLES_SUITE.test(s) && prev?.type === "spellToZone" && avant?.type === "copyStackSpell" && prev.target === avant.target) {
    avant.newTargets = true;
    return true;
  }
  // Galvanic Iteration : « When you next cast an instant or sorcery spell this turn, copy that spell. »
  // Dual Strike, Gadwick's First Duel : « … spell with mana value 4 or less … » ; Twinferno : « When you cast your next … » ; Complete the Circuit : « copy that spell twice » ;
  // Jeong Jeong : « When you next cast a Lesson spell this turn, copy it » ; Flamehold Grappler, Sea Gate Stormcaller : « copy the next spell you cast this turn when you cast it ».
  const COPIE_PROCHAIN = /^(?:when you (?:next cast an?|cast your next) (instant or sorcery|[a-z]+|[A-Z][a-z]+) spell(?: with mana value (\d+) or less)? this turn, copy (?:that spell|it)( twice)?(, and you may choose new targets for the cop(?:y|ies)| and you may choose new targets for the cop(?:y|ies))?|copy the next (instant or sorcery |)spell(?: with mana value (\d+) or less)? you cast this turn when you cast it)$/i;
  if ((m = COPIE_PROCHAIN.exec(s))) {
    const type = (m[1] ?? m[5] ?? "").trim();
    const types = type ? type.toLowerCase() === "instant or sorcery" ? ["instant", "sorcery"] : [type.toLowerCase() === "instant" || type.toLowerCase() === "sorcery" || /^(?:creature|artifact|enchantment|planeswalker|land)$/i.test(type) ? type.toLowerCase() : type.charAt(0).toUpperCase() + type.slice(1).toLowerCase()] : [];
    const mv = m[2] ?? m[6];
    // Sea Gate Stormcaller : « If this creature was kicked, copy that spell twice instead. » (le nombre de copies dépend du kicker de la source).
    const kickee = /^if (?:this creature|~|it) was kicked, copy that spell twice instead$/i;
    const siKick = kickee.test(sentences[sentences.indexOf(sentence) + 1] ?? "");
    if (siKick) followUps.push(kickee);
    result.effects.push({ type: "delayedCopyCast", types, ...(mv ? { maxMv: parseInt(mv, 10) } : {}), ...(m[3] ? { times: 2 } : {}), ...(m[4] ? { newTargets: true } : {}), ...(siKick ? { timesKicked: 2 } : {}) });
    return true;
  }
  if (NOUVELLES_CIBLES_SUITE.test(s) && prev?.type === "delayedCopyCast") {
    prev.newTargets = true;
    return true;
  }
  // Repeated Reverberation (capacité retardée) : « copy that spell twice ».
  if (/^copy that spell twice$/i.test(s)) {
    result.effects.push({ type: "copySpell", times: 2 });
    return true;
  }
  // Cosmic Crucible : « Do this only once each turn. »
  if (/^do this only once each turn$/i.test(s) && prev?.type === "copySpell") {
    prev.once = true;
    return true;
  }
  // « Exile target instant or sorcery card from your graveyard. Copy it. You may cast the copy … » : la carte exilée, pas le sort (`permission-exil.ts`).
  if (/^copy (?:it|that card)(?: \w+ times| twice)?$/i.test(s) && rangExil(c) >= 0 && /^(?:then )?you may cast the cop(?:y|ies)\b/i.test(c.sentences[c.index + 1] ?? "")) return false;
  if ((m = /^copy (?:it|~|this spell|that spell)( for each time you've cast your commander from the command zone this game| for each spell cast before it this turn)?(?:, except (.+))?$/i.exec(s))) {
    const except = m[2] ? parseCopyExcept(copieAuPronom(m[2])) : undefined;
    if (except !== null) {
      result.effects.push({ type: "copySpell", ...(m[1] ? (/commander/.test(m[1]) ? { perCommanderCast: true } : { perSpellCast: true }) : {}), ...(except ? { except } : {}) });
      return true;
    }
  }
  // Krark, the Thumbless : « copy that spell, and you may choose new targets for the copy ».
  if (/^copy that spell, and you may choose new targets for the copy$/i.test(s)) {
    result.effects.push({ type: "copySpell", newTargets: true });
    return true;
  }
  if (NOUVELLES_CIBLES_SUITE.test(s) && prev?.type === "copySpell") {
    prev.newTargets = true;
    return true;
  }
  // Nalfeshnee : « If it's a permanent spell, the copy gains haste and "At the beginning of the end step, sacrifice this permanent." »
  // (400.7a : ce qu'un effet donne à un sort de permanent sur la pile reste au permanent qu'il devient).
  if ((m = /^if it's a permanent spell, the copy gains ([a-z ,]+?)(?:,? and "([^"]+?)\.?")?$/i.exec(s)) && prev?.type === "copySpell" && keywordList(m[1]!).every(knownKeyword)) {
    prev.permanentGains = { keywords: keywordList(m[1]!), ...(m[2] ? { abilities: [`${m[2]}.`] } : {}) };
    return true;
  }
  // Ashling : « create a token that's a copy of it. The token gains haste until end of turn.
  // At the beginning of your next end step, sacrifice it unless you pay {W}{U}{B}{R}{G}. »
  // The Scarab God : « Exile target creature card from a graveyard. Create a token that's a copy of it, except it's a 4/4 black Zombie. »
  // (« it » : la carte ciblée que la phrase d'avant vient d'exiler, pas la carte d'un événement.)
  // The Apprentice's Folly : « Choose target nontoken creature …. Create a token that's a copy of it » : la créature choisie par la phrase d'avant.
  const exiled = prev?.type === "exileGraveyardCard" ? prev.target : undefined;
  // Anikthea : « Exile up to one target … card from your graveyard. Create a token that's a copy of that card » : la carte exilée ainsi, aucune sans cible
  // (608.2b) ; Mordor on the March : la carte choisie à la résolution ; Nemesis Trap : la créature ciblée qui vient de partir (608.2h).
  const copieDeLObjet = (o: { except?: CopyExcept } = {}): Effect =>
    exiled !== undefined
      ? { type: "copyEventCard", ...o, target: exiled }
      : prev?.type === "graveyardCards" && prev.to === "exile"
        ? { type: "copyEventCard", eachExiled: true, ...o }
        : prev?.type === "graveyardPick" && prev.to === "exile"
          ? { type: "jetonsCopies", de: "exiled", ...o }
          : prev?.type === "exile" && typeof prev.target === "number"
            ? { type: "jetonsCopies", de: "cible", target: prev.target, ...o }
            : { type: "copyEventCard", ...o };
  if (!prev && result.targets.length === 1 && c.index > 0 && /^choose target /i.test(c.sentences[c.index - 1] ?? "") && (m = /^(create a token that's a copy of) it((?:, except .+)?)$/i.exec(s))) {
    const lu = parseSpellEffects(`Cr${m[1]!.slice(2)} target creature${m[2]!}.`, c.cardName);
    if (lu.unknown.length === 0 && lu.targets.length === 1) {
      result.effects.push(...lu.effects);
      return true;
    }
  }
  // Ardyn, the Usurper : « exile up to one target creature card from a graveyard. If you exiled a card this way, create a token that's a copy
  // of that card, except it's a 5/5 black Demon. » : la copie seulement si la carte ciblée est bien partie en exil (`exiledOnly`).
  if ((m = /^if you exiled a card this way, create a token that's a copy of (?:it|that card)(?:, except (.+))?$/i.exec(s)) && exiled !== undefined && !(prev as { all?: boolean }).all) {
    const except = m[1] ? parseCopyExcept(m[1]) : {};
    if (except) {
      result.effects.push({ type: "copyEventCard", ...(m[1] ? { except } : {}), target: exiled, exiledOnly: true });
      return true;
    }
  }
  // Abyssal Harvester : « Create a token that's a copy of it, except it's a Nightmare in addition to its other types. Then exile all other
  // Nightmare tokens you control. » : « other » = autres que le jeton qui vient d'être créé.
  if ((m = /^(?:then )?exile all other (.+)$/i.exec(s)) && prev?.type === "copyEventCard") {
    const filter = parsePermanentFilter(m[1]!);
    if (filter) {
      result.effects.push({ type: "exileAll", filter, exceptLastObjects: true });
      return true;
    }
  }
  // Springheart Nantuko : « you may pay {1}{G} if ~ is attached to a creature you control. If you do, create a token that's a copy of that creature » (la créature à laquelle la source est attachée).
  if (/^create a token that's a copy of that creature$/i.test(s) && result.effects.some((e) => e.type === "mayPayMana" && !!e.ifAttached)) {
    result.effects.push({ type: "copyEquipped", nonLegendary: false });
    return true;
  }
  if (/^create a token that's a copy of it$/i.test(s)) {
    result.effects.push(copieDeLObjet());
    return true;
  }
  // Ratadrabik : « create a token that's a copy of that creature, except it's not legendary and it's a 2/2 black Zombie… ».
  // (God-Pharaoh's Gift : « that card » exilée par « you may exile … from your graveyard. If you do » : lu par `jetons-copies.ts`.)
  if (!(prev?.type === "mayPayCost" && prev.cost.exileFromGraveyard) && (m = /^create a token that's a copy of (?:it|that creature|that card)(?:, except (.+))?$/i.exec(s))) {
    const except = m[1] ? parseCopyExcept(m[1]) : {};
    if (except) {
      result.effects.push(copieDeLObjet(m[1] ? { except } : {}));
      return true;
    }
  }
  // Hour of Eternity : « For each card exiled this way, create a token that's a copy of that card, except it's a 4/4 black Zombie. »
  if ((m = /^for each card exiled this way, create a token that's a copy of that card(?:, except (.+))?$/i.exec(s)) && prev?.type === "exileGraveyardCard" && prev.all) {
    const except = m[1] ? parseCopyExcept(m[1]) : {};
    if (except) {
      result.effects.push({ type: "copyEventCard", eachExiled: true, ...(m[1] ? { except } : {}) });
      return true;
    }
  }
  // Cleaver Skaab : « Create two tokens that are copies of the sacrificed creature. » (valeurs copiables de la créature sacrifiée pour le coût, 707.2).
  if ((m = new RegExp(`^create (a|${NUM}) tokens? that(?:'s| are) (?:a )?cop(?:y|ies) of the sacrificed (?:creature|permanent|artifact)$`, "i").exec(s)) && (m[1]!.toLowerCase() === "a" || typeof amount(m[1]!) === "number")) {
    const n = m[1]!.toLowerCase() === "a" ? 1 : (amount(m[1]!) as number);
    result.effects.push({ type: "copyEventCard", ...(n !== 1 ? { count: n } : {}) });
    return true;
  }
  if (/^each player other than its controller creates a token that's a copy of it$/i.test(s) && prev?.type === "exile") {
    result.effects.push({ type: "copyExiledForOthers" });
    return true;
  }
  // Scroll Rack : « Exile any number of cards from your hand face down. Put that many cards from the top of your library into your hand. Then look at the exiled cards and put them on top of your library in any order. »
  if (
    /^exile any number of cards from your hand face down$/i.test(s) &&
    /^put that many cards from the top of your library into your hand\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "") &&
    /^then look at the exiled cards and put them on top of your library in any order\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "")
  ) {
    result.effects.push({ type: "handSwapTop" });
    followUps.push(/^put that many cards from the top of your library into your hand$/i, /^then look at the exiled cards and put them on top of your library in any order$/i);
    return true;
  }
  // Valakut Awakening : « Put any number of cards from your hand on the bottom of your library, then draw that many cards plus one. »
  if ((m = new RegExp(`^put any number of cards from your hand on the bottom of your library, then draw that many cards plus ${NUM}$`, "i").exec(s))) {
    result.effects.push({ type: "handToBottomDraw", plus: amount(m[1]!) as number });
    return true;
  }
  // Rhys the Redeemed : « For each creature token you control, create a token that's a copy of that creature. »
  // Ocelot Pride : « for each token you control that entered this turn, create a token that's a copy of it ».
  if ((m = /^for each (.+?), create a token that's a copy of (?:that (creature|permanent|artifact|enchantment|land|token)|it)$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    result.effects.push({ type: "copyEach", filter: parsePermanentFilter(m[1]!)! });
    return true;
  }
  // Renewed Solidarity : « for each token you control of the chosen type that entered this turn, … » : le type choisi par la source (ou par le sort).
  if ((m = /^for each (.+? you control) of the chosen type( that entered this turn)?, create a token that's a copy of (?:that (?:creature|permanent|token)|it)$/i.exec(s)) && parsePermanentFilter(`${m[1]!}${m[2] ?? ""}`)) {
    result.effects.push({ type: "copyEach", filter: { ...parsePermanentFilter(`${m[1]!}${m[2] ?? ""}`)!, chosenType: "is" } });
    return true;
  }
  // Clone Legion : « For each creature target player controls, create a token that's a copy of that creature. »
  if ((m = /^for each (.+?) target (player|opponent) controls, create a token that's a copy of (?:that (?:creature|permanent|artifact|enchantment|land|token)|it)$/i.exec(s)) && parsePermanentFilter(`${m[1]!} you control`)) {
    result.effects.push({ type: "copyEach", filter: parsePermanentFilter(`${m[1]!} you control`)!, of: target(/opponent/i.test(m[2]!) ? { label: "adversaire", player: true, opponent: true } : { label: "joueur", player: true }) });
    return true;
  }
  // Council of Reeds : « create a token that's a copy of ~ ».
  if ((m = /^create a token that's a copy of ~(?:, except (.+))?$/i.exec(s))) {
    const except = m[1] ? parseCopyExcept(m[1]) : {};
    if (except) {
      result.effects.push({ type: "copySelf", ...(m[1] ? { except } : {}) });
      return true;
    }
  }
  if ((m = /^create a token that's a copy of equipped creature(, except the token isn't legendary)?$/i.exec(s))) {
    result.effects.push({ type: "copyEquipped", nonLegendary: !!m[1] });
    return true;
  }
  // Sokenzan : « Create two 1/1 colorless Spirit creature tokens. They gain haste until end of turn. »
  if (/^(?:they|it|(?:the|those|that) tokens?) gains? haste until end of turn$/i.test(s) && prev?.type === "token" && !prev.gainsHaste) {
    prev.gainsHaste = {};
    return true;
  }
  // Desert Warfare : « create … tokens. They gain haste. » (sans durée : pour toujours, 611.2a).
  if (/^(?:they|it|(?:the|those|that) tokens?) gains? haste$/i.test(s) && prev?.type === "token" && !prev.gainsHaste) {
    prev.gainsHaste = { duration: "forever" };
    return true;
  }
  // Mirror March : « For each flip you won, create a token that's a copy of that creature. »
  if (/^for each flip you won, create a token that's a copy of (?:it|that creature)$/i.test(s) && prev?.type === "flipUntilLose") {
    result.effects.push({ type: "copyEventCard", perFlipWon: true });
    return true;
  }
  if ((m = /^at the beginning of your next end step, sacrifice it unless you pay ((?:\{[^}]+\})+)$/i.exec(s)) && prev?.type === "copyEventCard") {
    prev.endStepUnless = m[1]!;
    return true;
  }
  // Cadric, Soul Kindler : « Sacrifice it at the beginning of the next end step. »
  if (RE_SACRIFIER_AU_PROCHAIN_ENTRETIEN_FIN.test(s) && prev?.type === "copyEventCard" && !prev.endStepUnless) {
    prev.sacrificeAtEnd = true;
    return true;
  }
  return false;
}

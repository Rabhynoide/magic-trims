/**
 * Restrictions de mana, suites sur la cible précédente, votes secrets, bonus X
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : « Spend this mana only … », « untap it / those creatures », « it gets … », conseils et votes secrets, « gets +X/+X ».
 * Effets produits : `namedRevealUntil`, `exileUntilKeepOrPair`, `mana`, `manaPer`, `manaRider`, `untapAll`, `untapTarget`, `untapSelf`, `pumpTarget`, `pumpBatch`, `counterBatch`, `vote`, `voteCreatureOutcome`, `voteDamage`, `draw`, `reflexive`.
 */
import { amount, COUNTER_KIND_WORDS, escapeRe, parsePermanentFilter, permanentLabel } from "../effects-filters.js";
import { KEYWORD_HELP, knownKeyword } from "../effects-support.js";
import type { Effect } from "../effects-types.js";
import { countOf, negate, quantityOf } from "../effects-variable.js";
import { parseSpellEffects } from "../effects.js";
import { CANT_ATTACK, CANT_BE_REGENERATED, CANT_BLOCK, keywordList, NUM } from "../text.js";
import type { Lecture } from "./contexte.js";
import { RE_EXILER_DESSUS_BIBLIOTHEQUE } from "../motifs-phrases.js";

/** Restrictions de mana, suites sur la cible précédente, votes secrets, bonus X : « Spend this mana only … », « untap it / those creatures », « it gets … », conseils et votes secrets, « gets +X/+X ». */
export function lireManaSuites(c: Lecture): boolean {
  const { result, target, sentences, followUps } = c;
  let { s } = c;
  const { sentence } = c;
  let m: RegExpExecArray | null;
  {
    const at = sentences.indexOf(sentence);
    const next = (k: number) => (sentences[at + k] ?? "").replace(/\.$/, "");
    // Linvala, Shield of Sea Gate : « Choose hexproof or indestructible. Creatures you control gain that ability until end of turn. »
    if ((m = /^choose ([a-z ]+?) or ([a-z ]+)$/i.exec(s)) && KEYWORD_HELP[m[1]!.toLowerCase()] && KEYWORD_HELP[m[2]!.toLowerCase()]) {
      const grant = /^(creatures you control|each creature you control|all creatures you control) gains? that ability until end of turn$/i.exec(next(1));
      const filter = grant ? parsePermanentFilter("creature you control") : null;
      if (grant && filter) {
        result.effects.push({ type: "grantAll", filter, keywords: [], chooseKeyword: [m[1]!.toLowerCase(), m[2]!.toLowerCase()] });
        followUps.push(new RegExp(`^${escapeRe(next(1))}$`, "i"));
        return true;
      }
    }
    // Demonic Consultation : « Choose a card name. Exile the top six cards of your library, then reveal cards from the top of your library
    // until you reveal a card with the chosen name. Put that card into your hand and exile all other cards revealed this way. »
    if (
      /^choose a card name$/i.test(s) &&
      (m = new RegExp(`^exile the top ${NUM} cards of your library$`, "i").exec(next(1))) &&
      typeof amount(m[1]!) === "number" &&
      /^reveal cards from the top of your library until you reveal a card with the chosen name$/i.test(next(2)) &&
      /^put that card into your hand and exile all other cards revealed this way$/i.test(next(3))
    ) {
      result.effects.push({ type: "namedRevealUntil", exileFirst: amount(m[1]!) as number });
      followUps.push(new RegExp(`^${escapeRe(next(1))}$`, "i"), /^reveal cards from the top of your library until you reveal a card with the chosen name$/i, /^put that card into your hand and exile all other cards revealed this way$/i);
      return true;
    }
    // Tainted Pact : « Exile the top card of your library. You may put that card into your hand unless it has the same name as another card
    // exiled this way. Repeat this process until you put a card into your hand or you exile two cards with the same name, whichever comes first. »
    if (
      RE_EXILER_DESSUS_BIBLIOTHEQUE.test(s) &&
      /^you may put that card into your hand unless it has the same name as another card exiled this way$/i.test(next(1)) &&
      /^repeat this process until you put a card into your hand or you exile two cards with the same name, whichever comes first$/i.test(next(2))
    ) {
      result.effects.push({ type: "exileUntilKeepOrPair" });
      followUps.push(/^you may put that card into your hand unless it has the same name as another card exiled this way$/i, /^repeat this process until you put a card into your hand or you exile two cards with the same name, whichever comes first$/i);
      return true;
    }
  }
  // Doubling Cube : « Double the amount of each type of unspent mana you have. »
  if (/^double the amount of each type of unspent mana you have$/i.test(s)) {
    result.effects.push({ type: "doubleMana" });
    return true;
  }
  // Castle Garenbrig : « Spend this mana only to cast creature spells or activate abilities of creatures. »
  if ((m = /^spend this mana only to cast (creature|artifact|enchantment|instant|sorcery|planeswalker) spells or activate abilities of \1s$/i.exec(s)) && result.effects.at(-1)?.type === "mana") {
    (result.effects.at(-1) as Extract<Effect, { type: "mana" }>).restrict = { subtype: m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase(), abilities: true };
    return true;
  }
  // Energy Tap : « Tap target untapped creature you control. If you do, add an amount of {C} equal to that creature's mana value. »
  if ((m = /^(?:if you do, )?add an amount of \{([WUBRGC])\} equal to (that (?:creature|permanent)'s mana value|its mana value)$/i.exec(s)) && result.targets.length > 0) {
    const amt = quantityOf(m[2]!, result.targets.length - 1);
    if (amt) {
      result.effects.push({ type: "manaPer", mana: m[1]!.toUpperCase(), amount: amt });
      return true;
    }
  }
  // Elementalist's Palette : « Spend this mana only on costs that contain {X}. » (sort ou capacité dont le coût contient {X}).
  if (/^spend this mana only on costs that contain \{X\}$/i.test(s) && result.effects.at(-1)?.type === "manaPer") {
    (result.effects.at(-1) as Extract<Effect, { type: "manaPer" }>).xOnly = true;
    return true;
  }
  // Opal Palace : « If you spend this mana to cast your commander, it enters with a number of additional +1/+1 counters on it equal to
  // the number of times it's been cast from the command zone this game. » ; Study Hall : « When you spend this mana to cast your commander,
  // scry X, where X is the number of times it's been cast from the command zone this game. »
  if (result.effects.at(-1)?.type === "manaAny" || result.effects.at(-1)?.type === "manaRider") {
    const tail = "the number of times it's been cast from the command zone this game";
    if (new RegExp(`^if you spend this mana to cast your commander, it enters with a number of additional \\+1/\\+1 counters on it equal to ${tail}$`, "i").test(s)) {
      result.effects.push({ type: "manaRider", rider: "commanderCounters" });
      return true;
    }
    if (new RegExp(`^when you spend this mana to cast your commander, scry X, where X is ${tail}$`, "i").test(s)) {
      result.effects.push({ type: "manaRider", rider: "commanderScry" });
      return true;
    }
  }
  // Arena of Glory : « If any of that mana is spent on a creature spell, it gains haste until end of turn. »
  if (/^if any of that mana is spent on a creature spell, it gains haste until end of turn$/i.test(s) && result.effects.at(-1)?.type === "mana") {
    result.effects.push({ type: "manaRider", rider: "creatureHaste" });
    return true;
  }
  // Sunken Palace.
  if (/^when you spend this mana to cast a spell or activate an ability, copy that spell or ability$/i.test(s) && result.effects.at(-1)?.type === "mana") {
    result.effects.push({ type: "manaRider", rider: "copier" });
    return true;
  }
  if (/^you may choose new targets for the copy$/i.test(s) && ((e) => e?.type === "manaRider" && e.rider === "copier")(result.effects.at(-1))) return true;
  // Boreal Outrider : « that creature enters with an additional +1/+1 counter on it » (le sort lancé de l'événement).
  // Yuna, Grand Summoner : « that creature enters with two additional +1/+1 counters on it ».
  if ((m = new RegExp(`^that creature enters with ${NUM} additional (\\+1/\\+1) counters? on it$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
    result.effects.push({ type: "eventSpellEntersCounter", kind: m[2]!, count: amount(m[1]!) as number });
    return true;
  }
  // Brigid : « Add X {G} or X {W}, where X is … » : une seule des deux couleurs, choisie à la résolution.
  if ((m = /^add X \{([WUBRG])\} or X \{([WUBRG])\}, where X is (.+)$/i.exec(s))) {
    const n = quantityOf(m[3]!, -1);
    if (n !== null) {
      result.effects.push({ type: "manaCombo", count: n, allowed: [m[1]!.toUpperCase(), m[2]!.toUpperCase()], sameColor: true });
      return true;
    }
  }
  // Wildgrowth Archaic, Communal Brewing : « that creature enters with X additional +1/+1 counters on it, where X is … » (« spent to cast it » : ce sort).
  if ((m = /^that creature enters with X additional (\+1\/\+1) counters on it, where X is (.+)$/i.exec(s))) {
    const n = quantityOf(m[2]!.replace(/\bspent to cast it$/i, "spent to cast that spell"), -1);
    if (n !== null) {
      result.effects.push({ type: "eventSpellEntersCounter", kind: m[1]!, count: n });
      return true;
    }
  }
  // Biophagus : « Add one mana of any color. If this mana is spent to cast a creature spell, that creature enters with an additional +1/+1 counter on it. »
  if (/^if (?:this|that) mana is spent (?:to cast|on) a creature spell, (?:that creature|it) enters with an additional \+1\/\+1 counter on it$/i.test(s) && (result.effects.at(-1)?.type === "manaAny" || result.effects.at(-1)?.type === "mana")) {
    result.effects.push({ type: "manaRider", rider: "creatureCounter" });
    return true;
  }
  // Karn, Legacy Reforged : « This mana can't be spent to cast nonartifact spells. » (les sorts de ce type et toute capacité).
  if ((m = /^this mana can't be spent to cast (?:an? )?non(\w+) spells?$/i.exec(s)) && result.effects.at(-1)?.type === "manaPer") {
    (result.effects.at(-1) as Extract<Effect, { type: "manaPer" }>).onlySpellType = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase();
    return true;
  }
  // Immortus : « Spend this mana only to cast noncreature spells. » (la mana de l'effet précédent).
  if ((m = /^spend this mana only to cast (?:an? )?(\w+) spells?$/i.exec(s))) {
    const last = result.effects.at(-1);
    if (last?.type === "manaPer" || last?.type === "manaCombo") {
      last.restrict = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase();
      return true;
    }
  }
  // Jaya Ballard : « Add {R}{R}{R}. Spend this mana only to cast instant or sorcery spells. » (mana fixe réservé à deux types de sort).
  if (/^spend this mana only to cast (?:an? )?instant or sorcery spells?$/i.test(s)) {
    const last = result.effects.at(-1);
    if (last?.type === "mana" && !last.restrict) {
      last.restrict = { subtype: "Instant or Sorcery", abilities: false };
      return true;
    }
  }
  // Ashling, Rimebound : « Add two mana of any one color. Spend this mana only to cast spells with mana value 4 or greater. » (la couleur est choisie à la résolution).
  if ((m = /^spend this mana only to cast spells with mana value (\d+) or greater$/i.exec(s)) && result.effects.at(-1)?.type === "manaAny") {
    const last = result.effects.pop() as Extract<Effect, { type: "manaAny" }>;
    if (typeof last.count !== "number" || last.identity) {
      result.effects.push(last);
      result.unknown.push(sentence);
      return true;
    }
    result.effects.push({ type: "manaCombo", count: last.count, allowed: ["W", "U", "B", "R", "G"], sameColor: true, restrictMinMv: parseInt(m[1]!, 10) });
    return true;
  }
  // Jeskai Ascendancy, Valley Floodcaller : « … get +1/+1 until end of turn. Untap those creatures. » / « Untap them. »
  if (/^untap (?:those creatures|them)$/i.test(s)) {
    const last = result.effects.at(-1);
    if (last?.type === "grantAll") {
      last.untap = true;
      return true;
    }
    // The Fifth Doctor : « put a +1/+1 counter on each creature you control that didn't attack or enter this turn. Untap those creatures. » (le même filtre, qui tient encore).
    if (last?.type === "counterAll" && last.player === undefined && !last.other) {
      result.effects.push({ type: "untapAll", filter: last.filter });
      return true;
    }
  }
  // Sleep : « … during that player's next untap step ». Cone of Cold : « Tap all creatures your opponents control. Those creatures don't untap during their controllers' next untap steps. » (les mêmes créatures : le filtre de l'effet précédent).
  if (/^those creatures don't untap during (?:their controllers'|that player's) next untap steps?$/i.test(s) && result.effects.at(-1)?.type === "tapAll") {
    result.effects.push({ type: "noUntap", on: { filter: (result.effects.at(-1) as Extract<Effect, { type: "tapAll" }>).filter } });
    return true;
  }
  // Najeela, Karlach, Hellkite Charger : « Untap all attacking creatures. They gain first strike until end of turn. » : les mêmes créatures (le filtre de l'effet précédent).
  if ((m = /^(?:they|those creatures) gain (.+?) until end of turn$/i.exec(s)) && result.effects.at(-1)?.type === "untapAll" && keywordList(m[1]!).length > 0 && keywordList(m[1]!).every(knownKeyword)) {
    result.effects.push({ type: "grantAll", filter: (result.effects.at(-1) as Extract<Effect, { type: "untapAll" }>).filter, keywords: keywordList(m[1]!) });
    return true;
  }
  // « Target creature gets +3/+3 until end of turn. Untap that creature. » (Seedcradle Witch), « … Untap it. » : le même objet.
  if (/^untap (?:that creature|it)$/i.test(s)) {
    const last = result.effects.at(-1);
    if (last?.type === "pumpTarget") {
      result.effects.push({ type: "untapTarget", target: last.target });
      return true;
    }
    if (last?.type === "pumpSelf") {
      result.effects.push({ type: "untapSelf" });
      return true;
    }
  }
  // Bloodthirster, Genji Glove, Finest Hour : « untap it / that creature » en première phrase (ou première proposition de la première phrase :
  // Quintessential Katana, « untap it and you gain 2 life ») = la créature de l'événement (la source elle-même pour « whenever ~ … »).
  if (/^untap (?:it|that creature)$/i.test(s) && result.effects.length === 0 && result.targets.length === 0 && (sentences.indexOf(sentence) === 0 || (c.group?.index === 1 && c.index === 1))) {
    result.effects.push({ type: "untapSelf", event: true });
    return true;
  }
  // Sudden Spinnerets, Gift of the Viper, Crypsis : « … Untap it. » ; Colossal Heroics, Triton Tactics : « … Untap those creatures. » : les cibles de l'effet précédent
  // (sauf prise de contrôle, lue par son lecteur : `takeControl.untap`) (une cible de permanent ; pour « those creatures », toutes celles des derniers effets, ou la cible « n'importe quel nombre » `each`).
  if ((m = /^untap (that creature|it|those creatures|them)$/i.exec(s)) && !/^takeControl|^gainControl|^fight|^bite|^attach/.test(result.effects.at(-1)?.type ?? "")) {
    const plural = /^(?:those|them)/i.test(m[1]!);
    const tail: { target: number; each?: boolean }[] = [];
    for (let i = result.effects.length - 1; i >= 0; i--) {
      const e = result.effects[i] as { type: string; target?: number; each?: boolean };
      if (typeof e.target !== "number" || !result.targets[e.target]?.permanent) break;
      tail.push({ target: e.target, ...(e.each ? { each: true } : {}) });
      if (!plural) break;
    }
    if (tail.length > 0 && (plural || result.targets[tail[0]!.target]?.permanent)) {
      const seen = new Set<number>();
      for (const t of tail.reverse()) {
        if (seen.has(t.target)) continue;
        seen.add(t.target);
        result.effects.push({ type: "untapTarget", target: t.target, ...(t.each ? { each: true } : {}) });
      }
      return true;
    }
  }
  // Dream Trawler, Iron-Shield Elf : « This creature gains hexproof until end of turn. Tap it. » : le même objet.
  if (/^tap (?:that creature|it)$/i.test(s)) {
    const last = result.effects.at(-1);
    if (last?.type === "pumpSelf") {
      result.effects.push({ type: "tapSelf" });
      return true;
    }
    if (last?.type === "pumpTarget") {
      result.effects.push({ type: "tap", target: last.target });
      return true;
    }
  }
  // Engulfing Flames : « ~ deals X damage to target creature. It can't be regenerated this turn. » : la dernière cible.
  if (/^(?:it|that creature) can't be regenerated this turn$/i.test(s) && result.targets.at(-1)?.permanent) {
    result.effects.push({ type: "pumpTarget", target: result.targets.length - 1, power: 0, toughness: 0, keywords: [CANT_BE_REGENERATED] });
    return true;
  }
  // Mugging, Wrap in Flames : « ~ deals 2 damage to target creature. That creature can't block this turn. » / « Those creatures can't block this turn. » : les cibles de permanent déjà lues.
  if ((m = /^(it|that creature|they|those creatures) can't (attack|block|attack or block) this turn$/i.exec(s)) && result.targets.some((t) => t.permanent)) {
    const plural = /^(?:they|those)/i.test(m[1]!);
    const kws = /^attack or block$/i.test(m[2]!) ? [CANT_ATTACK, CANT_BLOCK] : /^attack$/i.test(m[2]!) ? [CANT_ATTACK] : [CANT_BLOCK];
    const idx = result.targets.map((t, i) => (t.permanent ? i : -1)).filter((i) => i >= 0);
    for (const i of plural ? idx : [idx.at(-1)!]) result.effects.push({ type: "pumpTarget", target: i, power: 0, toughness: 0, keywords: kws });
    return true;
  }
  // Frontier Warmonger : « those creatures gain menace until end of turn » en tête de l'effet : les créatures de l'événement (déclencheur « one or more creatures attack … »).
  if ((m = /^those creatures gain ([a-z ,]+?) until end of turn$/i.exec(s)) && result.effects.length === 0 && result.targets.length === 0 && keywordList(m[1]!).every(knownKeyword)) {
    result.effects.push({ type: "pumpBatch", power: 0, toughness: 0, keywords: keywordList(m[1]!) });
    return true;
  }
  // Tamiyo, Upriser Crowned : « tap those creatures and put a stun counter on each of them » (les créatures du lot).
  if ((m = new RegExp(`^tap those creatures and put ${NUM} (${COUNTER_KIND_WORDS}) counters? on each of them$`, "i").exec(s)) && result.effects.length === 0 && result.targets.length === 0 && typeof amount(m[1]!) === "number") {
    result.effects.push({ type: "counterBatch", kind: m[2]!.toLowerCase(), count: amount(m[1]!) as number, tap: true });
    return true;
  }
  // Vrestin, Menoptra Leader : « put a +1/+1 counter on each of them » en tête de l'effet d'un déclencheur à lot (« you attack with one or more Insects »).
  if ((m = new RegExp(`^put ${NUM} (${COUNTER_KIND_WORDS}) counters? on each of them$`, "i").exec(s)) && result.effects.length === 0 && result.targets.length === 0 && typeof amount(m[1]!) === "number") {
    result.effects.push({ type: "counterBatch", kind: m[2]!.toLowerCase(), count: amount(m[1]!) as number });
    return true;
  }
  // Synchronized Strike, Fancy Footwork : « Untap up to two target creatures. They each get +2/+2 until end of turn. » (les cibles qui viennent d'être dégagées).
  if ((m = /^(?:they each|those creatures each|they|those creatures) gets? ([+-]\d+)\/([+-]\d+) until end of turn$/i.exec(s)) && result.effects.at(-1)?.type === "untapTarget") {
    const untapped: number[] = [];
    for (let i = result.effects.length - 1; i >= 0; i--) {
      const e = result.effects[i]!;
      if (e.type !== "untapTarget") break;
      untapped.unshift(e.target);
    }
    for (const t of untapped) result.effects.push({ type: "pumpTarget", target: t, power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10), keywords: [] });
    return true;
  }
  // Savage Offensive, Dauntless Unity : « … They / Those creatures get +1/+1 until end of turn. » : les mêmes créatures que l'effet précédent.
  if ((m = /^(?:they|those creatures) get ([+-]\d+)\/([+-]\d+) until end of turn$/i.exec(s))) {
    const last = result.effects.at(-1);
    if (last?.type === "grantAll" && last.duration !== "untilYourNextTurn") {
      result.effects.push({ ...last, power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10), keywords: [] });
      return true;
    }
  }
  // Tribute to Urborg : « That creature gets an additional -1/-1 until end of turn for each instant and sorcery card in your graveyard. » : la cible, pas la source.
  if ((m = /^that creature gets ([+-])1\/([+-])1 until end of turn for each (.+)$/i.exec(s)) && m[1] === m[2] && result.targets.at(-1)?.permanent) {
    const q = quantityOf(`the number of ${m[3]!}`, result.targets.length - 1);
    const signed = q !== null && typeof q !== "number" ? (m[1] === "-" ? negate(q) : q) : null;
    if (signed !== null) {
      result.effects.push({ type: "pumpTarget", target: result.targets.length - 1, power: 0, toughness: 0, keywords: [], x: { amount: signed, power: true, toughness: true } });
      return true;
    }
  }
  // « Creatures you control get +1/+0 until end of turn. They gain haste until end of turn. » : mots-clés ajoutés à l'effet précédent (mêmes objets, même durée).
  if ((m = /^(they|those creatures|it|that creature) (?:also )?gains? ([a-z ,]+?) until end of turn$/i.exec(s))) {
    const last = result.effects.at(-1);
    const plural = /^(?:they|those creatures)$/i.test(m[1]!);
    const kws = keywordList(m[2]!);
    // « If it's a Goblin, it gains haste » : une condition posée par cette phrase ne porte que sur ses propres effets ; les mots-clés
    // vont dans un effet à part (mêmes objets), jamais dans l'effet précédent, qui, lui, n'est pas conditionnel.
    if (last && phraseConditionnee(c) && kws.length > 0 && kws.every((k) => KEYWORD_HELP[k])) {
      if (!plural && last.type === "pumpTarget" && !last.each) result.effects.push({ type: "pumpTarget", target: last.target, power: 0, toughness: 0, keywords: kws });
      else if (!plural && last.type === "pumpSelf") result.effects.push({ type: "pumpSelf", power: 0, toughness: 0, keywords: kws });
      else if (plural && last.type === "grantAll" && last.duration !== "untilYourNextTurn") result.effects.push({ ...last, power: 0, toughness: 0, keywords: kws, xFrom: undefined });
      else return false;
      return true;
    }
    // Run the Play : « Put a +1/+1 counter on each of up to X target creatures. Those creatures gain flying until end of turn. » (les mêmes cibles).
    if (last?.type === "counterTarget" && last.each && plural && kws.length > 0 && kws.every(knownKeyword)) {
      result.effects.push({ type: "pumpTarget", target: last.target, power: 0, toughness: 0, keywords: kws, each: true });
      return true;
    }
    if (last && kws.length > 0 && kws.every(knownKeyword) && ((plural && last.type === "grantAll" && last.duration !== "untilYourNextTurn") || (!plural && (last.type === "pumpTarget" || last.type === "pumpSelf") && !("untilNextTurn" in last && last.untilNextTurn) && !("each" in last && last.each)))) {
      // Sous kicker, la suite est un effet à part : fondue dans le précédent, elle aurait lieu même sans kicker (702.33d).
      if (c.pendingKicked !== null && (last.type === "grantAll" || last.type === "pumpTarget")) result.effects.push({ ...last, power: 0, toughness: 0, ...("x" in last ? { x: undefined } : {}), keywords: kws });
      else last.keywords = [...(last.keywords ?? []), ...kws];
      return true;
    }
  }
  // Métal (« Metalcraft — If you control three or more artifacts, … ») : la condition est lue juste après.
  s = c.s = s.replace(/^metalcraft — (?=if you control )/i, "");
  // Vote : « Will of the council — Starting with you, … », « Council's dilemma — … » (mots de capacité, sans effet de jeu).
  s = c.s = s.replace(/^(?:will of the council|council's dilemma) — (?=starting with you, )/i, "");
  if (/^if no creature got votes, each player draws a card$/i.test(s) && result.effects.at(-1)?.type === "vote") {
    if (/^otherwise, destroy each creature with the most votes or tied for most votes\.?$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) {
      result.effects.push({ type: "voteCreatureOutcome" });
      followUps.push(/^otherwise, destroy each creature with the most votes or tied for most votes$/i);
      return true;
    }
  }
  // Prisoner's Dilemma : « Each opponent secretly chooses silence or snitch, then the choices are revealed. »
  if ((m = /^each opponent secretly chooses ([a-z]+) or ([a-z]+)$/i.exec(s))) {
    result.effects.push({ type: "vote", options: [m[1]!.toLowerCase(), m[2]!.toLowerCase()], secret: true, voters: "opponents" });
    return true;
  }
  if (/^(?:those votes|the choices) are revealed$/i.test(s) && result.effects.at(-1)?.type === "vote") return true;
  if ((m = /^for each vote an opponent received, ~ deals (\d+) damage to that player( and each creature that player controls)?$/i.exec(s)) && result.effects.some((e) => e.type === "vote")) {
    result.effects.push({ type: "voteDamage", perVote: { amount: parseInt(m[1]!, 10), creatures: !!m[2] } });
    return true;
  }
  if (/^for each vote you received, draw a card$/i.test(s) && result.effects.some((e) => e.type === "vote")) {
    result.effects.push({ type: "draw", who: "you", count: { q: { votes: "@you" } } });
    return true;
  }
  if ((m = /^if each opponent chose ([a-z]+), ~ deals (\d+) damage to each of them$/i.exec(s)) && result.effects.some((e) => e.type === "vote")) {
    const prev = result.effects.at(-1);
    if (prev?.type === "voteDamage") prev.unanimous = { ...(prev.unanimous ?? {}), [m[1]!.toLowerCase()]: parseInt(m[2]!, 10) };
    else result.effects.push({ type: "voteDamage", unanimous: { [m[1]!.toLowerCase()]: parseInt(m[2]!, 10) } });
    return true;
  }
  if ((m = /^otherwise, ~ deals (\d+) damage to each opponent who chose ([a-z]+)$/i.exec(s)) && result.effects.at(-1)?.type === "voteDamage") {
    (result.effects.at(-1) as Extract<Effect, { type: "voteDamage" }>).otherwise = { option: m[2]!.toLowerCase(), amount: parseInt(m[1]!, 10) };
    return true;
  }
  // Shuri : « draw a card if you control three or more artifacts » (« Then if you control … » : relu sans « Then » par le découpage en propositions).
  if ((m = /^(draw (?:a|an|one|two|three) cards?) if you control (\w+ or more .+)$/i.exec(s))) s = c.s = `If you control ${m[2]!}, ${m[1]!}`;
  // The One Ring : « you gain protection from everything until your next turn » (même effet que la forme « Until your next turn, … »).
  if ((m = /^(you gain protection from everything) until your next turn$/i.exec(s))) s = c.s = `Until your next turn, ${m[1]!}`;
  // Gideon, Battle-Forged : « Until your next turn, target creature gains indestructible. » : l'ordre habituel.
  if ((m = /^until (end of turn|your next turn), ((?:another |up to one )?target [a-z ]+?) gains ([a-z ]+?)$/i.exec(s)) && keywordList(m[3]!).every(knownKeyword)) s = c.s = `${m[2]!} gains ${m[3]!} until ${m[1]!}`;
  // Storm : « until end of turn, another target attacking creature gains flying and gets +X/+0 » : l'ordre habituel.
  if ((m = /^until end of turn, ((?:another |up to one )?target .+?) gains ([a-z ]+?) and gets ([+-]\w+\/[+-]\w+)(, where X is .+)?$/i.exec(s))) {
    s = c.s = `${m[1]!} gets ${m[3]!} and gains ${m[2]!} until end of turn${m[4] ?? ""}`;
  }
  // Berserk : « Target creature gains trample and gets +X/+0 until end of turn, where X is its power. » (X lu à la résolution).
  if ((m = /^target (.+?) gains ([a-z ]+?) and gets \+X\/\+(0|X) until end of turn, where X is its power$/i.exec(s)) && parsePermanentFilter(m[1]!) && keywordList(m[2]!).every(knownKeyword)) {
    const filter = parsePermanentFilter(m[1]!)!;
    const t = target({ label: permanentLabel(filter), permanent: filter });
    result.effects.push({ type: "pumpTarget", target: t, power: 0, toughness: 0, keywords: keywordList(m[2]!), x: { amount: { q: { stat: "power", of: t } }, power: true, toughness: m[3] === "X" } });
    return true;
  }
  c.pumpSelfX = null;
  // Vile Deacon, Dross Scorpion : « ~ gets +1/+0 until end of turn for each creature you control », « it gets +X/+X until end of turn, where X is the number of Clerics on the battlefield ».
  if ((m = /^(?:~|it) gets ([+-])(\d+|X)\/([+-])(\d+|X) until end of turn(?: for each (.+)|, where X is (.+))$/i.exec(s))) {
    // « for each » : « +1/+0 », « +2/+2 » (Rabid Elephant) : un seul multiplicateur, et le même signe, pour les deux valeurs non nulles.
    const per = m[5] ? [m[2]!, m[4]!].filter((v) => v !== "0") : [];
    const step = per.length > 0 && per.every((v) => v === per[0]) && /^\d+$/.test(per[0]!) && (per.length < 2 || m[1] === m[3]) ? parseInt(per[0]!, 10) : 0;
    const pX = /x/i.test(m[2]!) || (!!m[5] && m[2] !== "0");
    const tX = /x/i.test(m[4]!) || (!!m[5] && m[4] !== "0");
    // Rampage N (702.23a) garde sa lecture dédiée (plus bas).
    const rampage = !!m[5] && /^creatures? blocking it beyond the first$/i.test(m[5]) && m[1] === "+" && m[3] === "+" && m[2] === m[4];
    const counted = m[5] && step > 0 && !rampage ? countOf(m[5]) : null;
    const q = m[5] ? (counted && typeof counted === "object" ? (step > 1 ? { ...counted, times: (counted.times ?? 1) * step } : counted) : null) : quantityOf(m[6]!, -1);
    if (q && typeof q === "object" && (pX || tX) && (m[5] || /x/i.test(m[2]! + m[4]!))) {
      const neg = (pX ? m[1]! : m[3]!) === "-";
      const signed = neg ? negate(q) : q;
      if (signed) {
        c.pumpSelfX = { amount: signed, power: pX, toughness: tX };
        s = c.s = `~ gets ${m[1]!}${pX ? 0 : m[2]!}/${m[3]!}${tX ? 0 : m[4]!} until end of turn`;
      }
    }
  }
  // Defile : « Target creature gets -1/-1 until end of turn for each Swamp you control » (= -X/-X, X : le nombre de Marais).
  if ((m = /^(.+ gets )([+-])1\/([+-])1 until end of turn for each (.+)$/i.exec(s)) && m[2] === m[3] && !/\bblocking it\b/i.test(m[4]!)) {
    s = c.s = `${m[1]!}${m[2]!}X/${m[2]!}X until end of turn, where X is the number of ${m[4]!}`;
  }
  // Xenagos, Perrie : « another target creature you control gains haste and gets +X/+X until end of turn, where X is that creature's power » : l'ordre habituel.
  if ((m = /^((?:another |up to one )?target .+?) gains ([a-z ,]+?) and gets ([+-]\w+\/[+-]\w+) until end of turn, where X is (.+)$/i.exec(s))) {
    s = c.s = `${m[1]!} gets ${m[3]!} and gains ${m[2]!} until end of turn, where X is ${m[4]!}`;
  }
  // Bast : « target attacking creature gets +X/+X until end of turn, where X is the number of creatures you control ».
  // Lys Alana Scarblade : « target creature gets -X/-X until end of turn, where X is the number of Elves you control ».
  c.pumpX = null;
  if ((m = /^((?:another |up to one )?target .+? gets )([+-])(X|\d+)\/([+-])(X|\d+)(.* until end of turn), where X is (.+)$/i.exec(s)) && (/x/i.test(m[3]!) || /x/i.test(m[5]!))) {
    const pX = /x/i.test(m[3]!);
    const tX = /x/i.test(m[5]!);
    const signs = [pX ? m[2]! : null, tX ? m[4]! : null].filter((v): v is string => v !== null);
    // Xenagos, Fatal Frenzy : « its power », « that creature's power » : la créature ciblée par cette phrase, qui sera la prochaine cible.
    const sienne = /^(?:its|that creature's) (?:power|toughness)$/i.test(m[7]!);
    const q = signs.every((v) => v === signs[0]) ? quantityOf(m[7]!, sienne ? result.targets.length : result.targets.length - 1) : null;
    const signed = q !== null && typeof q !== "number" ? (signs[0] === "-" ? negate(q) : q) : null;
    if (signed !== null) {
      c.pumpX = { amount: signed, power: pX, toughness: tX };
      s = c.s = `${m[1]!}${m[2]!}${pX ? 0 : m[3]!}/${m[4]!}${tX ? 0 : m[5]!}${m[6]!}`;
    }
  }
  // Narset of the Ancient Way : « When you discard a nonland card this way, ~ deals damage equal to that card's mana value to … » (603.12).
  // Evie Frye : « When you discard a creature card this way, … ».
  if ((m = /^when you discard an? ((?:non\w+ )*|(?:creature|land|artifact|enchantment|instant|sorcery) )card this way, (.+)$/i.exec(s)) && (result.effects.at(-1)?.type === "discardChoose" || (result.effects.at(-1)?.type === "draw" && result.effects.at(-2)?.type === "discardChoose"))) {
    // Fiery Encore : « Discard a card, then draw a card. When you discard … » : la pioche est faite avant la capacité réflexe (603.12).
    const text = m[2]!.replace(/\b(?:that card's|its) mana value\b/i, "the discarded card's mana value");
    const body = parseSpellEffects(text.charAt(0).toUpperCase() + text.slice(1), "~");
    const notTypes = [...m[1]!.matchAll(/non(\w+)/gi)].map((x) => x[1]!.toLowerCase());
    result.effects.push({ type: "reflexive", effects: { targets: body.targets, effects: body.effects, ...(body.modes ? { modes: body.modes } : {}), unknown: [] }, ifDiscarded: { notTypes, ...(notTypes.length === 0 && m[1]!.trim() ? { type: m[1]!.trim().toLowerCase() } : {}) } });
    result.unknown.push(...body.unknown);
    return true;
  }
  return false;
}

/** La phrase en cours porte une condition en attente (kicker, « if … ») : elle commence exactement aux effets à venir. */
function phraseConditionnee(c: Lecture): boolean {
  const n = c.result.effects.length;
  return Object.entries(c).some(([k, v]) => k.startsWith("pending") && (v === n || (!!v && typeof v === "object" && "from" in v && v.from === n)));
}

/**
 * Coûts supplémentaires, phrases déclenchées, mana, pioche, destruction et bonus ciblés
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : phrases de déclencheur et de quantité variable, coûts supplémentaires, puis le début de la chaîne générale : mana, pioche, détruire / exiler une cible, bonus ciblés, mettre depuis la main.
 * Effets produits : `fromGraveyard`, `tap`, `noUntap`, `destroy`, `chooseRandomPermanent`, `takeControl`, `destroyAll`, `grantAll`, `draw`, `life`, `mana`, `exile`, `returnAllExiledWith`, `returnExiledWith`, `pumpTarget`, `handToTop`, `shuffleEventCard`, `putFromHand`, `eachDealsDamage`, `castFromHandFree`, `phaseOutProliferated`, `extraLand`, `delayedAtEnd`.
 */
import { amount, parsePermanentFilter, permanentLabel, playerTarget } from "../effects-filters.js";
import { coutAuChoix, parseAdditionalCost, parseOptionalCost, reductionParCarte } from "../effects-helpers.js";
import { knownKeyword } from "../effects-support.js";
import { parseTriggerSentence } from "../effects-trigger.js";
import type { Amount, Effect, PermanentFilter, TargetSpec, Who } from "../effects-types.js";
import { parseVariableSentence, quantityOf } from "../effects-variable.js";
import { CANT_BE_BLOCKED, keywordList, NUMBER_WORDS, NUM } from "../text.js";
import type { Lecture } from "./contexte.js";
import { putHandFilter } from "./outils.js";

/** Coûts supplémentaires, phrases déclenchées, mana, pioche, destruction et bonus ciblés : phrases de déclencheur et de quantité variable, coûts supplémentaires, puis le début de la chaîne générale : mana, pioche, détruire / exiler une cible, bonus ciblés, mettre depuis la main. */
export function lireCoutsCibles(c: Lecture): boolean {
  const { result, target, sentences, followUps } = c;
  const { s } = c;
  const { sentence } = c;
  let m: RegExpExecArray | null;
  // Winter Soldier : « If a Hero enters this way, it enters with an additional +1/+1 counter on it » complète la phrase précédente.
  const extra = /^if an? ([a-z]+) enters this way, it enters with an additional (\+1\/\+1|-1\/-1) counter on it$/i.exec(s);
  if (extra && result.effects.at(-1)?.type === "fromGraveyard") {
    (result.effects.at(-1) as Extract<Effect, { type: "fromGraveyard" }>).extraCounter = { subtype: extra[1]!.charAt(0).toUpperCase() + extra[1]!.slice(1).toLowerCase(), kind: extra[2]! };
    return true;
  }
  // Snow Day : « Tap up to two target creatures. Those creatures don't untap during their controller's next untap step. » : chaque cible engagée juste avant.
  const those = /^(?:those (?:creatures|permanents|lands)|they) don't untap during (?:their controllers'|their controller's) next untap steps?$/i.test(s);
  if (those) {
    const taps = [];
    for (let i = result.effects.length - 1; i >= 0 && result.effects[i]!.type === "tap"; i--) taps.unshift(result.effects[i] as Extract<Effect, { type: "tap" }>);
    if (taps.length > 0) {
      result.effects.push(...taps.map((t) => ({ type: "noUntap" as const, on: { target: t.target } })));
      return true;
    }
  }
  const triggered = parseTriggerSentence(s, target, () => result.targets.length - 1);
  if (triggered) {
    if (c.pumpSelfX && triggered[0]?.type === "pumpSelf") triggered[0] = { ...triggered[0], x: c.pumpSelfX };
    result.effects.push(...triggered);
    return true;
  }
  // Ukkima : « it deals damage equal to its power to target player and you gain life equal to its power » : « its » n'est pas le joueur ciblé (la créature de l'événement).
  const lastNotPlayer = () => {
    const i = result.targets.length - 1;
    return i >= 0 && result.targets[i]!.player && !result.targets[i]!.permanent && /\bequal to (?:its|that creature's) (?:power|toughness)\b/i.test(s) ? -1 : i;
  };
  const variable = parseVariableSentence(s, target, lastNotPlayer);
  if (variable) {
    result.effects.push(...variable);
    return true;
  }
  // Toxic Deluge : « As an additional cost to cast this spell, pay X life. »
  if (/^as an additional cost to cast ~, discard a card$/i.test(s)) {
    result.discardCost = true;
    return true;
  }
  if (/^as an additional cost to cast ~, pay X life$/i.test(s)) {
    result.payLifeX = true;
    return true;
  }
  // Plumb the Forbidden : « you may sacrifice one or more creatures. When you do, copy this spell for each creature sacrificed this way. »
  // (le déclenchement et les copies : `triggers-permanents.ts`, qui lit la même ligne).
  if (/^as an additional cost to cast ~, you may sacrifice one or more creatures$/i.test(s)) {
    (result.additionalCosts ??= []).push({ kind: "sacrificeMany", count: "any", filter: { types: ["creature"], notTypes: [], controller: "you" }, copies: true });
    return true;
  }
  if (/^when you do, copy ~ for each creature sacrificed this way$/i.test(s) && result.additionalCosts?.some((x) => x.kind === "sacrificeMany" && x.copies)) return true;
  // Coût supplémentaire facultatif (601.2b) : « As an additional cost to cast this spell, you may blight 1 » ; Collaboration : « Teamwork 3 ».
  if ((m = /^as an additional cost to cast ~, you may (.+)$/i.exec(s)) || (m = /^(teamwork \d+)$/i.exec(s))) {
    const auChoix = parseAdditionalCost(m[1]!);
    if (auChoix && coutAuChoix(auChoix)) {
      (result.additionalCosts ??= []).push(auChoix);
      return true;
    }
    const optional = parseOptionalCost(m[1]!);
    if (optional && !result.optionalCost) {
      result.optionalCost = optional;
      return true;
    }
  }
  // March of Otherworldly Light, Awaken the Blood Avatar : « ~ costs {2} less to cast for each card exiled this way » : portée par le coût « any number » qui précède (601.2f).
  {
    const parCarte = reductionParCarte(s);
    const cout = result.additionalCosts?.at(-1);
    if (parCarte !== null && cout && coutAuChoix(cout)) {
      cout.less = parCarte;
      return true;
    }
  }
  // Coûts supplémentaires : « exile a creature card from your graveyard », « discard two cards », « sacrifice a creature or pay {2} », « reveal a Dinosaur card from your hand or pay {1} »…
  if ((m = /^as an additional cost to cast ~, (.+)$/i.exec(s))) {
    const cost = parseAdditionalCost(m[1]!);
    if (cost) {
      (result.additionalCosts ??= []).push(cost);
      return true;
    }
    // Ruthless Disposal : « discard a card and sacrifice a creature » : deux coûts, payés tous les deux (601.2b).
    const deux = /^(discard .+?) and (sacrifice .+)$/i.exec(m[1]!)?.slice(1).map((x) => parseAdditionalCost(x, true));
    if (deux?.every((x) => x && !x.orMana && x.kind !== "choice")) {
      (result.additionalCosts ??= []).push(...(deux as NonNullable<typeof cost>[]));
      return true;
    }
  }
  // Rampaging Yao Guai : « destroy any number of target artifacts and/or enchantments with total mana value X or less ».
  if ((m = /^destroy any number of target (.+?) with total mana value X or less$/i.exec(s)) && parsePermanentFilter(m[1]!.replace(/ and\/or /g, " or ").replace(/s\b/g, ""))) {
    const filter = parsePermanentFilter(m[1]!.replace(/ and\/or /g, " or ").replace(/s\b/g, ""))!;
    result.effects.push({ type: "destroy", target: target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true, totalMvAtMostX: true }), fromIndex: true });
    return true;
  }
  // Windgrace's Judgment : « For any number of opponents, destroy target nonland permanent that player controls. » (au plus une cible par adversaire, chacune facultative).
  if ((m = /^for any number of opponents, destroy target (.+?) that player controls$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    const filter: PermanentFilter = { ...parsePermanentFilter(m[1]!)!, controller: "opponent" };
    result.effects.push({ type: "destroy", target: target({ label: permanentLabel(filter), permanent: filter, upTo: true, perOpponent: true }), fromIndex: true });
    return true;
  }
  // Consign to Dust : « Destroy any number of target artifacts and/or enchantments. » (115.1 : de zéro à autant de cibles qu'on veut, 601.2c).
  if ((m = /^destroy any number of (other )?target (.+)$/i.exec(s)) && parsePermanentFilter(m[2]!.replace(/ and\/or /g, " or ").replace(/s\b/g, ""))) {
    const filter = parsePermanentFilter(m[2]!.replace(/ and\/or /g, " or ").replace(/s\b/g, ""))!;
    result.effects.push({ type: "destroy", target: target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true, ...(m[1] ? { another: true } : {}) }), fromIndex: true });
    return true;
  }
  // Pest Infestation : « Destroy up to X target artifacts and/or enchantments » (de 0 à X cibles) ; Immoral Bargain : « Destroy X target nonland permanents » (exactement X cibles).
  // X est choisi au lancement, puis le nombre de cibles (601.2b, 601.2c) ; chaque cible encore légale est détruite (608.2b).
  if ((m = /^destroy (up to )?X target (.+)$/i.exec(s)) && parsePermanentFilter(m[2]!.replace(/ and\/or /g, " or ").replace(/s\b/g, ""))) {
    const filter = parsePermanentFilter(m[2]!.replace(/ and\/or /g, " or ").replace(/s\b/g, ""))!;
    result.effects.push({ type: "destroy", target: target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true, maxX: true, ...(m[1] ? {} : { exactX: true }) }), fromIndex: true });
    return true;
  }
  // V.A.T.S. : « Choose any number of target creatures with equal toughness. Destroy the chosen creatures. »
  if ((m = /^choose any number of target (.+?)s with equal toughness$/i.exec(s)) && parsePermanentFilter(m[1]!)?.types.includes("creature")) {
    const filter = parsePermanentFilter(m[1]!)!;
    const i = target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, sameToughness: true });
    if (/^destroy the chosen (?:creatures|permanents)\.?$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) {
      result.effects.push({ type: "destroy", target: i, fromIndex: true });
      followUps.push(/^destroy the chosen (?:creatures|permanents)$/i);
    } else result.unknown.push(sentence);
    return true;
  }
  // The Nipton Lottery : « Choose a creature at random. You gain control of that creature until end of turn. … Then destroy all
  // other creatures. » (700.2-like : tirage parmi les permanents ; « that creature » et « all other » renvoient au permanent tiré).
  if ((m = /^choose an? (.+?) at random$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    result.effects.push({ type: "chooseRandomPermanent", filter: parsePermanentFilter(m[1]!)! });
    return true;
  }
  if ((m = /^(?:you )?gain control of that (creature|permanent)( until end of turn)?$/i.exec(s)) && result.effects.some((e) => e.type === "chooseRandomPermanent")) {
    result.effects.push({ type: "takeControl", chosen: true, ...(m[2] ? {} : { duration: "forever" as const }) });
    return true;
  }
  // Priest of Forgotten Gods : « Any number of target players each lose 2 life and sacrifice a creature of their choice. » (115.1 : de zéro à tous les joueurs, chacun choisit sa créature, 101.4).
  if ((m = /^any number of target players each lose (\d+) life and sacrifice a creature of their choice$/i.exec(s))) {
    const who = { targetsFrom: target({ label: "joueur", player: true, anyNumber: true }) };
    result.effects.push({ type: "life", who, amount: -parseInt(m[1]!, 10) }, { type: "sacrificeMany", who, count: 1, filter: { types: ["creature"], notTypes: [], controller: "you" } });
    return true;
  }
  // Wheel and Deal : « Any number of target opponents each discard their hands, then draw seven cards. » (115.1 ; ce sont ces adversaires qui défaussent puis piochent)
  if ((m = new RegExp(`^any number of target opponents each discard their hands?, then draw ${NUM} cards?$`, "i").exec(s))) {
    const who = { targetsFrom: target({ label: "adversaire", player: true, opponent: true, anyNumber: true }) };
    result.effects.push({ type: "discardHand", who }, { type: "draw", who, count: amount(m[1]!) });
    return true;
  }
  // Fell the Mighty : « Destroy all creatures with power greater than target creature's power. »
  if ((m = /^destroy all (creatures) with power greater than target (creature)'s power$/i.exec(s))) {
    const f = parsePermanentFilter(m[2]!)!;
    result.effects.push({ type: "destroyAll", filter: parsePermanentFilter(m[1]!)!, powerGreaterThanTarget: target({ label: permanentLabel(f), permanent: f }) });
    return true;
  }
  if ((m = /^(?:then )?destroy all other (.+)$/i.exec(s)) && result.effects.some((e) => e.type === "chooseRandomPermanent") && parsePermanentFilter(m[1]!)) {
    result.effects.push({ type: "destroyAll", filter: parsePermanentFilter(m[1]!)!, exceptChosen: true });
    return true;
  }
  // Martial Coup : « If X is 5 or more, destroy all other creatures. » (les jetons créés par le sort survivent)
  if ((m = /^if X is (\d+) or more, destroy all other (creatures)$/i.exec(s))) {
    result.effects.push({ type: "destroyAll", filter: parsePermanentFilter(m[2]!)!, exceptCreated: true, ifXAtLeast: parseInt(m[1]!, 10) });
    return true;
  }
  // Overwhelming Stampede : « Until end of turn, creatures you control gain trample and get +X/+X, where X is the greatest power among creatures you control. »
  // Craterhoof Behemoth : « creatures you control gain trample and get +X/+X until end of turn, where X is the number of creatures you control. »
  if ((m = /^(?:until end of turn, )?(creatures you control) gain ([a-z ]+?) and get \+X\/\+X(?: until end of turn)?, where X is (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    const q = quantityOf(m[3]!, -1);
    if (filter && q) {
      result.effects.push({ type: "grantAll", filter, keywords: keywordList(m[2]!), power: "X", toughness: "X", xFrom: q });
      return true;
    }
  }
  // Nuclear Fallout : « Each creature gets twice -X/-X until end of turn. » (deux fois le X payé.)
  if ((m = /^(?:all|each) (.+?) gets? twice ([+-])X\/([+-])X until end of turn$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter && filter.types.includes("creature")) {
      result.effects.push({ type: "grantAll", filter, keywords: [], power: m[2] === "-" ? "-X" : "X", toughness: m[3] === "-" ? "-X" : "X", xFrom: { q: { xPaid: true }, times: 2 } });
      return true;
    }
  }
  // Phyresis Outbreak : « Then each creature your opponents control gets -1/-1 until end of turn for each poison counter its controller has. »
  // (la normalisation « for each » l'a réécrit en « -X/-X …, where X is the number of poison counter its controller has »).
  if ((m = /^(?:then )?(?:all|each) (.+?) gets? ([+-])X\/([+-])X until end of turn, where X is the number of poison counters? its controller has$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter && filter.types.includes("creature")) {
      result.effects.push({ type: "grantAll", filter, keywords: [], power: m[2] === "-" ? -1 : 1, toughness: m[3] === "-" ? -1 : 1, perControllerPoison: true });
      return true;
    }
  }
  // « All creatures get -X/-X until end of turn. »
  if ((m = /^all (.+?) get ([+-](?:\d+|X))\/([+-](?:\d+|X)) until end of turn$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    const pt = (v: string): number | "X" | "-X" => (/x$/i.test(v) ? (v.startsWith("-") ? "-X" : "X") : parseInt(v, 10));
    if (filter && filter.types.includes("creature")) {
      result.effects.push({ type: "grantAll", filter, keywords: [], power: pt(m[2]!), toughness: pt(m[3]!) });
      return true;
    }
  }
  if ((m = new RegExp(`^(you |target player )?draws? ${NUM} cards? and (?:you )?loses? ${NUM} life$`, "i").exec(s))) {
    // « You draw two cards and you lose 2 life. », « Target player draws X cards and loses X life. »
    const targeted = /target/i.test(m[1] ?? "");
    if (targeted !== /draws/i.test(s)) {
      result.unknown.push(sentence);
      return true;
    }
    const who = targeted ? { target: target({ label: "joueur", player: true }) } : ("you" as const);
    const lose = amount(m[3]!);
    result.effects.push({ type: "draw", who, count: amount(m[2]!) });
    result.effects.push({ type: "life", who, amount: lose === "X" ? "-X" : -(lose as number) });
    return true;
  }
  if ((m = /^add (two|three|four|five|six|seven|eight|nine|ten) (\{[WUBRGC]\})$/i.exec(s))) {
    // Castle Garenbrig : « Add six {G}. »
    result.effects.push({ type: "mana", mana: Array(NUMBER_WORDS[m[1]!.toLowerCase()]!).fill(m[2]!.toUpperCase().charAt(1)) });
    return true;
  }
  if ((m = /^add ((?:\{[WUBRGC]\})+)$/i.exec(s))) {
    result.effects.push({ type: "mana", mana: [...m[1]!.toUpperCase().matchAll(/\{([WUBRGC])\}/g)].map((x) => x[1]!) });
    return true;
  }
  if ((m = /^add ((?:\{[WUBRGC]\})+) and you gain (\d+) life$/i.exec(s))) {
    // Colossal Plow : « add {W}{W}{W} and you gain 3 life ».
    result.effects.push({ type: "mana", mana: [...m[1]!.toUpperCase().matchAll(/\{([WUBRGC])\}/g)].map((x) => x[1]!) });
    result.effects.push({ type: "life", who: "you", amount: parseInt(m[2]!, 10) });
    return true;
  }
  if (/^until end of turn, you don't lose this mana as steps and phases end$/i.test(s)) {
    const last = [...result.effects].reverse().find((e) => e.type === "mana" || e.type === "manaAny" || e.type === "manaCombo" || e.type === "manaPer");
    if (!last || (last.type !== "mana" && last.type !== "manaAny" && last.type !== "manaCombo" && last.type !== "manaPer")) result.unknown.push(sentence);
    else last.persist = true;
    return true;
  }
  // Firebending (702.xxx) : « Add {R}{R}. This mana lasts until end of combat. » : le mana reste dans la réserve pendant les étapes de combat.
  if (/^this mana lasts until end of combat$/i.test(s)) {
    const last = [...result.effects].reverse().find((e) => e.type === "mana" || e.type === "manaPer");
    if (!last || (last.type !== "mana" && last.type !== "manaPer")) result.unknown.push(sentence);
    else last.persistCombat = true;
    return true;
  }
  if ((m = new RegExp(`^(?:you )?draw ${NUM} cards?$`, "i").exec(s))) {
    result.effects.push({ type: "draw", who: "you", count: amount(m[1]!) });
    return true;
  }
  if ((m = new RegExp(`^you and (target opponent|target player|the controller of those creatures|that player) each draw (${NUM.slice(1, -1)}|that many) cards?$`, "i").exec(s))) {
    // Loran of the Third Path : « You and target opponent each draw a card » ; Nelly Borca : « you and the controller of those creatures » ;
    // Sergeant John Benton : « you and that player each draw that many cards » (les blessures de l'événement).
    const other: Who = /^target/i.test(m[1]!) ? { target: target(playerTarget(m[1]!)) } : "event";
    const n: Amount = /^that many$/i.test(m[2]!) ? "event" : amount(m[2]!);
    result.effects.push({ type: "draw", who: "you", count: n }, { type: "draw", who: other, count: n });
    return true;
  }
  if ((m = new RegExp(`^two target players each draw ${NUM} cards?$`, "i").exec(s))) {
    // Huddle Up : deux joueurs ciblés différents (115.3) piochent chacun.
    for (let i = 0; i < 2; i++) result.effects.push({ type: "draw", who: { target: target({ label: `joueur (${i + 1}/2)`, player: true }) }, count: amount(m[1]!) });
    return true;
  }
  if (/^exile up to two target cards from a single graveyard$/i.test(s)) {
    // Unlicensed Hearse : deux cartes au plus, gardées « avec » la source (elles servent à sa force et son endurance).
    for (let i = 0; i < 2; i++) {
      const t = target({ label: "carte d'un cimetière", graveyard: { types: [], whose: "any" }, upTo: true });
      result.effects.push({ type: "exile", target: t, withSource: true });
    }
    return true;
  }
  // Hull Breach : « Destroy target artifact and target enchantment. » ; All Shall Smolder in My Wake : « Destroy up to one
  // target artifact, up to one target enchantment, and up to one target nonbasic land. » (cibles distinctes, une par élément).
  if ((m = /^(destroy|exile) ((?:up to one )?target .+?(?:,? and |, )(?:up to one )?target .+)$/i.exec(s))) {
    // Into the Earthen Maw : « …, and all cards from up to one target opponent's graveyard » (un joueur ciblé de plus, son cimetière exilé).
    const yard = m[1]!.toLowerCase() === "exile" ? /,? and all cards from (up to one )?target (opponent|player)'s graveyard$/i.exec(m[2]!) : null;
    if (yard) m[2] = m[2]!.slice(0, yard.index);
    const parts = m[2]!.split(/,? and (?=(?:up to one )?target )|, (?=(?:up to one )?target )/i).map((p) => /^(up to one )?target (.+)$/i.exec(p.trim()));
    const filters = parts.map((p) => (p ? parsePermanentFilter(p[2]!) : null));
    if (parts.length >= 2 && filters.every((f) => f)) {
      parts.forEach((p, i) => {
        const filter = filters[i]!;
        const t = target({ label: permanentLabel(filter), permanent: filter, ...(p![1] ? { upTo: true } : {}) });
        result.effects.push(m![1]!.toLowerCase() === "destroy" ? { type: "destroy", target: t } : { type: "exile", target: t });
      });
      if (yard) {
        const opp = yard[2]!.toLowerCase() === "opponent";
        const t = target({ label: opp ? "adversaire" : "joueur", player: true, ...(opp ? { opponent: true } : {}), ...(yard[1] ? { upTo: true } : {}) });
        result.effects.push({ type: "exileGraveyard", who: { target: t } });
      }
      return true;
    }
  }
  if ((m = /^(destroy|exile) (up to one )?(other |another )?target (.+)$/i.exec(s))) {
    // Palace Jailer : « exile target creature an opponent controls until an opponent becomes the monarch ».
    const untilMonarch = /^exile/i.test(m[1]!) && / until an opponent becomes the monarch$/i.test(m[4]!);
    // Mysterious Limousine : « exile up to one other target creature until ~ leaves the battlefield ».
    const untilLeaves = /^exile/i.test(m[1]!) && / until ~ leaves the battlefield$/i.test(m[4]!);
    // The Spear of Bashenga : « destroy target tapped nonland permanent that player controls » (le joueur attaqué).
    // Magus of the Abyss : « destroy target nonartifact creature that player controls of their choice » : ce joueur choisit la cible (601.2c, `chosenByEvent`).
    const deSonChoix = / that (?:player|opponent) controls of their choice$/i.test(m[4]!);
    if (deSonChoix) m[4] = m[4]!.replace(/ of their choice$/i, "");
    const eventPlayer = / that (?:player|opponent) controls$/i.test(m[4]!);
    const filter = parsePermanentFilter(m[4]!.replace(/ until an opponent becomes the monarch$/i, "").replace(/ until ~ leaves the battlefield$/i, "").replace(/ that (?:player|opponent) controls$/i, ""));
    if (!filter) {
      result.unknown.push(sentence);
      return true;
    }
    const t = target({ label: permanentLabel(filter), permanent: filter, ...(m[2] ? { upTo: true } : {}), ...(m[3] ? { another: true } : {}), ...(eventPlayer ? { eventPlayer: true } : {}), ...(deSonChoix ? { chosenByEvent: true } : {}) });
    result.effects.push(m[1]!.toLowerCase() === "destroy" ? { type: "destroy", target: t } : { type: "exile", target: t, ...(untilMonarch ? { untilMonarch: true } : {}), ...(untilLeaves ? { untilLeaves: true } : {}) });
    return true;
  }
  if (
    (m = /^(?:return all cards|put each (permanent )?card) exiled with (?:~|it) (?:to|onto) the battlefield under (?:their owners' control|the control of that card's owner|its owner's control)$/i.exec(s)) ||
    // Journey to Nowhere, Slithery Stalker (607.2a, 610.3 : la carte exilée par l'autre capacité de la source revient quand elle quitte le champ de bataille).
    (m = /^return the exiled cards? to the battlefield under (?:its|their) owners?'?s?'? control$/i.exec(s)) ||
    // Parallax Wave : chaque joueur remet les cartes dont il est propriétaire (sous son contrôle, donc celui du propriétaire).
    (m = /^each player returns to the battlefield all cards they own exiled with (?:~|it)$/i.exec(s))
  ) {
    // Admonition Angel, Trove Warden.
    result.effects.push({ type: "returnAllExiledWith", ...(m[1] ? { permanentsOnly: true } : {}) });
    return true;
  }
  if (/^if a creature is put into exile this way, return each other card exiled with ~ to the battlefield under its owner's control$/i.test(s)) {
    // Mysterious Limousine : les autres cartes exilées par cette source reviennent si une créature vient d'être exilée.
    result.effects.push({ type: "returnExiledWith" });
    return true;
  }
  if ((m = new RegExp(`^up to ${NUM} target (.+?) each get ([+-]\\d+)/([+-]\\d+)(?: and gain (.+?))? until end of turn$`, "i").exec(s)) &&
    typeof amount(m[1]!) === "number" &&
    parsePermanentFilter(m[2]!.replace(/s$/i, ""))?.types.includes("creature") &&
    keywordList(m[5] ?? "").every(knownKeyword)) {
    const filter = parsePermanentFilter(m[2]!.replace(/s$/i, ""))!;
    for (let i = 0; i < (amount(m[1]!) as number); i++) {
      const t = target({ label: permanentLabel(filter), permanent: filter, upTo: true, distinct: true });
      result.effects.push({ type: "pumpTarget", target: t, power: parseInt(m[3]!, 10), toughness: parseInt(m[4]!, 10), keywords: m[5] ? keywordList(m[5]) : [] });
    }
    return true;
  }
  if ((m = new RegExp(`^up to ${NUM} target (.+?) (?:each )?gains? (.+?) until end of turn$`, "i").exec(s)) &&
    typeof amount(m[1]!) === "number" &&
    parsePermanentFilter(m[2]!) &&
    keywordList(m[3]!).length > 0 &&
    keywordList(m[3]!).every(knownKeyword)) {
    // Invisible Force Field : « Up to four target permanents you control gain indestructible until end of turn. » (autant de cibles facultatives, toutes différentes).
    const filter = parsePermanentFilter(m[2]!.replace(/^(permanent|creature|artifact|enchantment|land)s\b/i, "$1"))!;
    for (let i = 0; i < (amount(m[1]!) as number); i++) {
      const t = target({ label: permanentLabel(filter), permanent: filter, upTo: true, distinct: true });
      result.effects.push({ type: "pumpTarget", target: t, power: 0, toughness: 0, keywords: keywordList(m[3]!) });
    }
    return true;
  }
  // Giver of Runes : « Another target creature you control gains protection from colorless or from the color of your choice until end of turn. »
  if (/^another target creature you control gains protection from colorless or from the color of your choice until end of turn$/i.test(s)) {
    const filter = { types: ["creature"], notTypes: [], controller: "you" as const };
    const t = target({ label: permanentLabel(filter), permanent: filter, another: true });
    result.effects.push({ type: "pumpTarget", target: t, power: 0, toughness: 0, keywords: [], protectionChoice: true });
    return true;
  }
  if ((m = /^(up to one |another )?target (.+?) (?:gets ([+-]\d+)\/([+-]\d+)(?: and gains (.+?))?|gains (.+?)) (until (?:end of turn|your next turn)|for as long as you control ~)$/i.exec(s)) &&
    keywordList(m[5] ?? m[6] ?? "").every(knownKeyword) &&
    // Un bonus de force ne va qu'à une créature ; des mots-clés seuls, à tout permanent (Tamiyo's Safekeeping).
    (m[3] ? parsePermanentFilter(m[2]!)?.types.includes("creature") : !!parsePermanentFilter(m[2]!))) {
    const filter = parsePermanentFilter(m[2]!)!;
    const t = target({ label: permanentLabel(filter), permanent: filter, ...(/up to/i.test(m[1] ?? "") ? { upTo: true } : {}), ...(/another/i.test(m[1] ?? "") ? { another: true } : {}) });
    result.effects.push({
      type: "pumpTarget",
      target: t,
      power: m[3] ? parseInt(m[3], 10) : 0,
      toughness: m[4] ? parseInt(m[4], 10) : 0,
      keywords: m[5] ?? m[6] ? keywordList(m[5] ?? m[6]!) : [],
      ...(/next turn/i.test(m[7]!) ? { duration: "untilYourNextTurn" as const } : {}),
      // Thancred Waters : « … gains indestructible for as long as you control ~ » (611.2b) : tant que la source reste sous le contrôle du lanceur.
      ...(/^for as long/i.test(m[7]!) ? { duration: "whileControlSource" as const } : {}),
      ...(c.pumpX ? { x: c.pumpX } : {}),
    });
    return true;
  }
  if ((m = /^(up to one |another )?target (.+?) (?:gets ([+-]\d+)\/([+-]\d+) and )?can't be blocked this turn$/i.exec(s)) &&
    parsePermanentFilter(m[2]!)?.types.includes("creature")) {
    // « Target creature can't be blocked this turn », « Target creature with power 2 or less gets +1/+0 and can't be blocked this turn ».
    const filter = parsePermanentFilter(m[2]!)!;
    const t = target({ label: permanentLabel(filter), permanent: filter, ...(/up to/i.test(m[1] ?? "") ? { upTo: true } : {}), ...(/another/i.test(m[1] ?? "") ? { another: true } : {}) });
    result.effects.push({ type: "pumpTarget", target: t, power: m[3] ? parseInt(m[3], 10) : 0, toughness: m[4] ? parseInt(m[4], 10) : 0, keywords: [CANT_BE_BLOCKED], ...(c.pumpX ? { x: c.pumpX } : {}) });
    return true;
  }
  // Trygon Prime : « … put a +1/+1 counter on up to one other target attacking creature. That creature can't be blocked this turn. » (la dernière cible).
  if (/^(?:that creature|it) can't be blocked this turn$/i.test(s) && result.targets.length > 0 && result.targets.at(-1)!.permanent?.types.includes("creature") && result.effects.length > 0) {
    result.effects.push({ type: "pumpTarget", target: result.targets.length - 1, power: 0, toughness: 0, keywords: [CANT_BE_BLOCKED] });
    return true;
  }
  if ((m = new RegExp(`^you gain ${NUM} life and draw ${NUM} cards?$`, "i").exec(s))) {
    result.effects.push({ type: "life", who: "you", amount: amount(m[1]!) }, { type: "draw", who: "you", count: amount(m[2]!) });
    return true;
  }
  if ((m = new RegExp(`^put ${NUM} cards? from your hand on top of your library(?: in any order)?$`, "i").exec(s))) {
    // « Draw three cards, then put two cards… » : la pioche se fait avant le choix.
    const prev = result.effects.at(-1);
    if (prev?.type === "draw" && prev.who === "you" && typeof prev.count === "number") {
      result.effects.pop();
      result.effects.push({ type: "handToTop", count: amount(m[1]!) as number, drawFirst: prev.count });
    } else result.effects.push({ type: "handToTop", count: amount(m[1]!) as number });
    return true;
  }
  if (/^shuffle it into its owner's library$/i.test(s)) {
    result.effects.push({ type: "shuffleEventCard" });
    return true;
  }
  // Storm Fleet Negotiator : « Parley — each player reveals the top card of their library. For each nonland card revealed this way, you create a Map token. Then each player draws a card. »
  if (/^(?:parley — )?each player reveals the top card of their library$/i.test(s) && /^for each nonland card revealed this way, you create a Map token$/i.test((sentences[sentences.indexOf(sentence) + 1] ?? "").replace(/\.$/, "")) && /^then each player draws a card$/i.test((sentences[sentences.indexOf(sentence) + 2] ?? "").replace(/\.$/, ""))) {
    result.effects.push({ type: "parleyMaps" });
    followUps.push(/^for each nonland card revealed this way, you create a Map token$/i, /^then each player draws a card$/i);
    return true;
  }
  // Zara, Renegade Recruiter : regarder la main du joueur attaqué, y prendre une créature qui arrive engagée et attaquante, renvoyée en main à la prochaine étape de fin.
  if (/^look at defending player's hand$/i.test(s) && /^you may put a creature card from it onto the battlefield under your control tapped and attacking that player or a planeswalker they control$/i.test((sentences[sentences.indexOf(sentence) + 1] ?? "").replace(/\.$/, ""))) return true;
  if (/^you may put a creature card from it onto the battlefield under your control tapped and attacking that player or a planeswalker they control$/i.test(s) && /^return that creature to its owner's hand at the beginning of the next end step$/i.test((sentences[sentences.indexOf(sentence) + 1] ?? "").replace(/\.$/, ""))) {
    result.effects.push({ type: "putFromHand", haste: false, sacrificeAtEnd: false, attacking: true, fromDefenderHand: true, returnAtEnd: true });
    followUps.push(/^return that creature to its owner's hand at the beginning of the next end step$/i);
    return true;
  }
  if ((m = new RegExp(`^put up to ${NUM} (?:(\\w+) )?creature cards from your hand onto the battlefield$`, "i").exec(s)) && typeof amount(m[1]!) === "number" && (amount(m[1]!) as number) >= 2) {
    // Tooth and Nail : « Put up to two creature cards from your hand onto the battlefield. »
    result.effects.push({ type: "putFromHand", haste: false, sacrificeAtEnd: false, upTo: amount(m[1]!) as number, ...(m[2] ? { subtype: m[2].charAt(0).toUpperCase() + m[2].slice(1).toLowerCase() } : {}) });
    return true;
  }
  if ((m = /^(?:you may )?put (an?|any number of) (?:((?!(?:non)?(?:white|blue|black|red|green|artifact|land|legendary|basic|token)\b|(?:multi|mono)colored\b|colorless\b)\w+) )?creature cards? (with lesser power )?from your hand onto the battlefield( tapped and attacking)?$/i.exec(s))) {
    // Soulstoke (« an Elemental creature card »), Last March (« any number of creature cards »), Shadowfax (« with lesser power … tapped and attacking »).
    const any = /^any/i.test(m[1]!);
    const prev = result.effects.at(-1);
    // Last March : « Draw cards equal to …, then put any number … » : la pioche se fait avant le choix.
    const drawFirst = any && prev?.type === "draw" && prev.who === "you" ? prev.count : undefined;
    if (drawFirst !== undefined) result.effects.pop();
    result.effects.push({
      type: "putFromHand",
      ...(m[2] ? { subtype: m[2].charAt(0).toUpperCase() + m[2].slice(1).toLowerCase() } : {}),
      ...(drawFirst !== undefined ? { drawFirst } : {}),
      haste: false,
      sacrificeAtEnd: false,
      ...(any ? { any: true } : {}),
      ...(m[3] ? { lesserPower: true } : {}),
      ...(m[4] ? { attacking: true } : {}),
    });
    return true;
  }
  if ((m = new RegExp(`^each (.+? you control) deals ${NUM} damage to that creature$`, "i").exec(s)) && parsePermanentFilter(m[1]!) && typeof amount(m[2]!) === "number" && result.targets.length === 0) {
    // Sarkhan the Masterless : chaque Dragon blesse la créature qui attaque.
    result.effects.push({ type: "eachDealsDamage", filter: parsePermanentFilter(m[1]!)!, amount: amount(m[2]!) as number, to: "eventCreature" });
    return true;
  }
  if ((m = new RegExp(`^each (.+? you control) deals ${NUM} damage to (that opponent|that player|target opponent|target player)$`, "i").exec(s)) && parsePermanentFilter(m[1]!) && typeof amount(m[2]!) === "number") {
    // Missy : chaque créature inflige ses propres blessures (contact mortel, lien de vie, 120.3).
    const filter = parsePermanentFilter(m[1]!)!;
    result.effects.push({ type: "eachDealsDamage", filter, amount: amount(m[2]!) as number, to: /^that/i.test(m[3]!) ? "event" : target(playerTarget(m[3]!) as TargetSpec) });
    return true;
  }
  // Mad Wizard's Lair : « Draw three cards and reveal them. You may cast one of them without paying its mana cost. » (608.2g).
  if ((m = new RegExp(`^draw ${NUM} cards and reveal them$`, "i").exec(s)) && typeof amount(m[1]!) === "number" && /^you may cast one of them without paying its mana cost\.?$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) {
    result.effects.push({ type: "castFromHandFree", drawFirst: amount(m[1]!) as number, drawnOnly: true });
    followUps.push(/^you may cast one of them without paying its mana cost$/i);
    return true;
  }
  // Geode Golem : « you may cast your commander from the command zone without paying its mana cost ».
  if (/^(?:you may )?cast your commander from the command zone without paying its mana cost$/i.test(s)) {
    result.effects.push({ type: "castCommanderFree" });
    return true;
  }
  // Great Intelligence's Plan : n'importe quel sort de sa main (choix scélérat) ; Maelstrom Archangel (déclenchée : « you may » retiré, le choix reste) ;
  // Surtland Elementalist : « an instant or sorcery spell ».
  if ((m = /^(?:you may )?cast an? (?:((?:instant|sorcery|creature|artifact|enchantment|planeswalker)(?:,? or (?:instant|sorcery|creature|artifact|enchantment|planeswalker))*) )?spell from your hand without paying its mana cost$/i.exec(s))) {
    // I Am Duskmourn : « If you do, abandon this scheme. » : la suite n'a lieu que si le sort est lancé (`ifCast`).
    const next = /^if you do, (.+?)\.?$/i.exec(c.sentences[c.sentences.indexOf(c.sentence) + 1]?.trim() ?? "");
    const rest = next ? c.readAlone(next[1]!) : null;
    const ifCast = rest && rest.targets.length === 0 && rest.effects.length > 0 ? rest.effects : undefined;
    if (ifCast) c.followUps.push(/^if you do, .+$/i);
    result.effects.push({ type: "castFromHandFree", ...(m[1] ? { types: m[1].toLowerCase().split(/,? or /) } : {}), ...(ifCast ? { ifCast } : {}) });
    return true;
  }
  // Power Without Equal : « you may cast up to three spells from your hand without paying their mana costs ».
  if ((m = /^you may cast up to (two|three|four|five) spells from your hand without paying their mana costs$/i.exec(s))) {
    result.effects.push({ type: "castFromHandFree", count: amount(m[1]!) as number });
    return true;
  }
  if ((m = /^you may cast a spell with mana value (\w+) or less from your hand without paying its mana cost$/i.exec(s)) && typeof amount(m[1]!) === "number" && !Number.isNaN(amount(m[1]!))) {
    // Rishkar's Expertise : la pioche se fait avant le choix (les cartes piochées peuvent être lancées).
    const prev = result.effects.at(-1);
    const drawFirst = prev?.type === "draw" && prev.who === "you" ? prev.count : undefined;
    if (drawFirst !== undefined) result.effects.pop();
    result.effects.push({ type: "castFromHandFree", maxMv: amount(m[1]!) as number, ...(drawFirst !== undefined ? { drawFirst } : {}) });
    return true;
  }
  if (/^choose any number of permanents you control that had a counter put on them this way$/i.test(s) &&
    result.effects.at(-1)?.type === "proliferate" &&
    /^those permanents phase out\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    result.effects.push({ type: "phaseOutProliferated" });
    followUps.push(/^those permanents phase out$/i);
    return true;
  }
  if (/^(?:that|its) (?:creature|permanent)'s controller gains life equal to its power$/i.test(s) && result.targets.length > 0) {
    // Captain Marvel, Shooting Star : « Exile up to one target creature. That creature's controller gains life equal to its power. »
    const t = result.targets.length - 1;
    result.effects.push({ type: "life", who: { controllerOf: t }, amount: { q: { stat: "power", of: t } } });
    return true;
  }
  if (/^you gain life equal to its power$/i.test(s) && result.targets.length === 0) {
    // Captain Marvel, Shooting Star : « Whenever a creature other than ~ is exiled from the battlefield, you gain life equal to its power. »
    result.effects.push({ type: "life", who: "you", amount: { q: { stat: "power", of: "event" } } });
    return true;
  }
  if ((m = /^if X is (\d+) or more, you may cast an? ([A-Z][a-z]+) spell from your hand without paying its mana cost$/i.exec(s))) {
    // West Coast Expansion : la pioche de X cartes se fait avant le choix.
    const prev = result.effects.at(-1);
    const drawFirst = prev?.type === "draw" && prev.who === "you" ? prev.count : undefined;
    if (drawFirst !== undefined) result.effects.pop();
    result.effects.push({ type: "castFromHandFree", subtype: m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1).toLowerCase(), ifX: parseInt(m[1]!, 10), ...(drawFirst !== undefined ? { drawFirst } : {}) });
    return true;
  }
  if (/^you may put a land card from your hand onto the battlefield$/i.test(s)) {
    // Growth Spiral : la pioche se fait avant le choix du terrain.
    const prev = result.effects.at(-1);
    const drawFirst = prev?.type === "draw" && prev.who === "you" && typeof prev.count === "number" ? prev.count : undefined;
    if (drawFirst !== undefined) result.effects.pop();
    result.effects.push({ type: "putFromHand", land: true, ...(drawFirst !== undefined ? { drawFirst } : {}), haste: false, sacrificeAtEnd: false });
    return true;
  }
  if ((m = /^(?:you may )?put an? (.+?) card with mana value X or less from your hand onto the battlefield( tapped and attacking| tapped)?, where X is ~'s power$/i.exec(s)) && putHandFilter(m[1]!)) {
    // Paladin Elizabeth Taggerdy : « … a creature card with mana value X or less … tapped and attacking, where X is ~'s power » (force de la source au moment du choix).
    const prev = result.effects.at(-1);
    const drawFirst = prev?.type === "draw" && prev.who === "you" && typeof prev.count === "number" ? prev.count : undefined;
    if (drawFirst !== undefined) result.effects.pop();
    result.effects.push({
      type: "putFromHand",
      filter: putHandFilter(m[1]!)!,
      maxMvSelfPower: true,
      ...(/attacking/i.test(m[2] ?? "") ? { attacking: true } : m[2] ? { tapped: true } : {}),
      ...(drawFirst !== undefined ? { drawFirst } : {}),
      haste: false,
      sacrificeAtEnd: false,
    });
    return true;
  }
  // Ugin, the Spirit Dragon −10 : « put up to seven permanent cards from your hand onto the battlefield » (au plus N cartes du filtre).
  if ((m = new RegExp(`^put up to ${NUM} (.+?) cards from your hand onto the battlefield$`, "i").exec(s)) && typeof amount(m[1]!) === "number" && putHandFilter(m[2]!)) {
    // « draw seven cards, then put… » : la pioche se fait avant le choix (les cartes piochées peuvent être posées).
    const prev = result.effects.at(-1);
    const drawFirst = prev?.type === "draw" && prev.who === "you" && typeof prev.count === "number" ? prev.count : undefined;
    if (drawFirst !== undefined) result.effects.pop();
    result.effects.push({ type: "putFromHand", filter: putHandFilter(m[2]!)!, upTo: amount(m[1]!) as number, ...(drawFirst !== undefined ? { drawFirst } : {}), haste: false, sacrificeAtEnd: false });
    return true;
  }
  // Wrenn and Seven 0 : « Put any number of land cards from your hand onto the battlefield tapped. » (autant de cartes du filtre qu'on veut).
  if ((m = /^(?:you may )?put any number of (.+?) cards from your hand onto the battlefield( tapped)?$/i.exec(s)) && putHandFilter(m[1]!)) {
    result.effects.push({ type: "putFromHand", filter: putHandFilter(m[1]!)!, any: true, ...(m[2] ? { tapped: true } : {}), haste: false, sacrificeAtEnd: false });
    return true;
  }
  // Kaalia of the Vast : « you may put an Angel, Demon, or Dragon creature card from your hand onto the battlefield tapped and attacking that opponent ».
  if ((m = /^(?:you may )?put an? (.+?) card from your hand onto the battlefield tapped and attacking (that opponent|that player)$/i.exec(s)) && putHandFilter(m[1]!)) {
    result.effects.push({ type: "putFromHand", filter: putHandFilter(m[1]!)!, attacking: true, sameDefender: true, haste: false, sacrificeAtEnd: false });
    return true;
  }
  if ((m = /^(?:you may )?put an? (.+?) card(?: (with .+?))? from your hand onto the battlefield( tapped)?$/i.exec(s)) &&
    (putHandFilter(m[1]!, m[2]) ?? null)) {
    // Elvish Pioneer, Curzon Dax, Goblin Lackey : une carte de la main filtrée (terrain de base, créature de valeur de mana ≤ 3, « Goblin permanent »…), facultative.
    // Jefferies Tube : « Draw a card. You may put a land card… » : la pioche se fait avant le choix (comme Growth Spiral).
    const prev = result.effects.at(-1);
    const drawFirst = prev?.type === "draw" && prev.who === "you" && typeof prev.count === "number" ? prev.count : undefined;
    if (drawFirst !== undefined) result.effects.pop();
    result.effects.push({
      type: "putFromHand",
      filter: putHandFilter(m[1]!, m[2])!,
      ...(m[3] ? { tapped: true } : {}),
      ...(drawFirst !== undefined ? { drawFirst } : {}),
      haste: false,
      sacrificeAtEnd: false,
    });
    return true;
  }
  // The First Tyrannic War : « If its mana cost contains {X}, it enters with a number of +1/+1 counters on it equal to the number of lands you control. »
  if ((m = /^if its mana cost contains \{X\}, it enters with a number of (\+1\/\+1|-1\/-1) counters on it equal to (.+)$/i.exec(s)) && result.effects.at(-1)?.type === "putFromHand") {
    const q = quantityOf(m[2]!, -1);
    if (q) {
      (result.effects.at(-1) as Extract<Effect, { type: "putFromHand" }>).counters = { kind: m[1]!, count: q, ifManaCostX: true };
      return true;
    }
  }
  if ((m = /^you may play (?:(an|one|two|three) additional lands?|up to (two|three) additional lands) this turn$/i.exec(s))) {
    const w = (m[1] ?? m[2])!.toLowerCase();
    result.effects.push({ type: "extraLand", count: w === "an" ? 1 : (NUMBER_WORDS[w] ?? 1) });
    return true;
  }
  if (/^that (?:creature|artifact|permanent) gains haste(?: until end of turn)?$/i.test(s) && result.effects.at(-1)?.type === "putFromHand") {
    (result.effects.at(-1) as Extract<Effect, { type: "putFromHand" }>).haste = true;
    return true;
  }
  if (/^at the beginning of the next end step, sacrifice that token unless you pay an amount of \{E\} equal to its mana value$/i.test(s) && ["copyTarget", "token"].includes(result.effects.at(-1)?.type ?? "") || (/^at the beginning of the next end step, sacrifice that token unless you pay an amount of \{E\} equal to its mana value$/i.test(s) && result.effects.at(-1)?.type === "playerCounters" && ["copyTarget", "token"].includes(result.effects.at(-2)?.type ?? ""))) {
    // Satya : « You get {E}{E}. At the beginning of the next end step, sacrifice that token unless you pay … » (le jeton créé plus haut).
    result.effects.push({ type: "delayedAtEnd", action: "sacrifice", unless: { payer: "you", energy: "manaValue" } });
    return true;
  }
  if (/^(?:sacrifice (?:it|that (?:creature|artifact|permanent)) at the beginning of the next end step|at the beginning of the next end step, sacrifice (?:it|that (?:creature|artifact|permanent)))$/i.test(s) && result.effects.at(-1)?.type === "putFromHand") {
    (result.effects.at(-1) as Extract<Effect, { type: "putFromHand" }>).sacrificeAtEnd = true;
    return true;
  }
  return false;
}

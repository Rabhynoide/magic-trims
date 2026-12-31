/**
 * Combat, exil, mise hors phase, contrôle, renvoi en main
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : morsure et combat, blocage forcé, exil multiple, mise hors phase, prise de contrôle, destruction et renvoi de groupes ou de cibles.
 * Effets produits : `bite`, `fight`, `pumpTarget`, `forceBlock`, `fightSelf`, `monarchIfDies`, `goad`, `exileTargets`, `blinkSelf`, `exileSelfPermanent`, `manaPer`, `playerUntilNextTurn`, `phaseOutAll`, `phaseOut`, `phaseOutSelf`, `selfNotCreatureTurn`, `takeControl`, `pumpEvent`, `allToLibrary`, `bounceAll`, `bounceOwnChoose`, `bounce`, `counterSelf`.
 */
import { amount, CARD_TYPES, COLORS, COUNTER_KIND_WORDS, parsePermanentFilter, permanentLabel, playerTarget, singularSubtypeName } from "../effects-filters.js";
import { counterKind, damageTarget, parseToken } from "../effects-helpers.js";
import { KEYWORD_HELP, knownKeyword } from "../effects-support.js";
import type { Effect, PermanentFilter } from "../effects-types.js";
import { countOf } from "../effects-variable.js";
import { ALL_MUST_BLOCK, blockMoreKeyword, BLOCKS_EACH_ATTACKER, CANT_BE_BLOCKED_BY_COLOR_OF_CHOICE, HEXPROOF_COLOR_OF_CHOICE, NUMBER_WORDS, BLOCKS_EACH_COMBAT, CANT_BLOCK, keywordList, MUST_BE_BLOCKED, NUM } from "../text.js";
import type { PlayerBan } from "../types.js";
import type { Lecture } from "./contexte.js";
import { RE_JUSQU_A_TON_PROCHAIN_TOUR } from "../motifs-phrases.js";
import { parseSpellEffects } from "../effects.js";

/** Combat, exil, mise hors phase, contrôle, renvoi en main : morsure et combat, blocage forcé, exil multiple, mise hors phase, prise de contrôle, destruction et renvoi de groupes ou de cibles. */
export function lireCombatControle(c: Lecture): boolean {
  // Explosion of Riches : « Whenever a card is drawn this way, ~ deals 5 damage to target opponent chosen at random from among your opponents. »
  {
    const tire = /^whenever a card is drawn this way, (.+ target opponent) chosen at random(?: from among your opponents)?$/i.exec(c.s);
    if (tire) {
      const lu = c.readAlone(tire[1]!);
      if (lu && lu.targets.length === 1) {
        c.result.effects.push({ type: "reflexive", parCartePiochee: true, effects: { effects: lu.effects, targets: [{ ...lu.targets[0]!, random: true }], unknown: [] } });
        return true;
      }
    }
  }
  if (/^each player draws cards equal to the amount of damage dealt to ~ this turn by sources they controlled$/i.test(c.s)) {
    c.result.effects.push({ type: "drawPerDamage" });
    return true;
  }
  // Grothama, All-Devouring : la créature qui a la capacité se bat avec celui qui la donne (marque `‹id|nom›`, `donneur.ts`).
  {
    const donne = /^(you may )?have (?:it|~) fight ‹(?:([^|›]*)\|[^›]*)?›$/i.exec(c.s) ?? /^()(?:it|~) fights ‹(?:([^|›]*)\|[^›]*)?›$/i.exec(c.s);
    if (donne) {
      c.result.effects.push({ type: "fightGiver", donneur: donne[2] ?? "", ...(donne[1] ? { may: true } : {}) });
      return true;
    }
  }
  // Time Bends to My Will : « Take an extra turn after this one. Skip the untap step of that turn. » ;
  // All in Good Time : « … Schemes can't be set in motion that turn. » (701.32) : règles propres au tour supplémentaire créé juste avant.
  {
    const last = c.result.effects.at(-1);
    if (last?.type === "extraTurn" && !last.count) {
      if (/^skip the untap step of that turn$/i.test(c.s)) {
        last.skipUntap = true;
        return true;
      }
      if (/^schemes can't be set in motion that turn$/i.test(c.s)) {
        last.noSchemes = true;
        return true;
      }
      // Final Fortune, Warrior's Oath : « At the beginning of that turn's end step, you lose the game. »
      const fin = /^at the beginning of that turn's end step, (.+)$/i.exec(c.s);
      if (fin && last.endStep === undefined) {
        const corps = parseSpellEffects(`${fin[1]!.charAt(0).toUpperCase()}${fin[1]!.slice(1)}.`, c.cardName);
        if (corps.unknown.length === 0 && corps.targets.length === 0 && corps.effects.length > 0) {
          last.endStep = fin[1]!;
          return true;
        }
      }
    }
  }
  // Tevesh Szat, Doom of Fools −10 : « Put all commanders from the command zone onto the battlefield under your control. »
  if (/^put all commanders from the command zone onto the battlefield under your control$/i.test(c.s)) {
    c.result.effects.push({ type: "commandersFromCommandZone" });
    return true;
  }
  // Tide of War : « each blocking creature is sacrificed by its controller », « each blocked creature is sacrificed by its controller ».
  if ((c.s.match(/^each (blocking|blocked) creature is sacrificed by its controller$/i))) {
    c.result.effects.push({ type: "sacrificeBlockCreatures", which: /blocking/i.test(c.s) ? "blocking" : "blocked" });
    return true;
  }
  // Desecration Demon : « Any opponent may sacrifice a creature of their choice. If a player does, tap this creature and put a +1/+1 counter on it. »
  {
    const dd = /^any opponent may sacrifice (an? .+?) of their choice$/i.exec(c.s);
    const next = /^if a player does, tap (?:~|this creature) and put an? (\+1\/\+1) counter on (?:it|~)\.?$/i.exec(c.sentences[c.sentences.indexOf(c.sentence) + 1] ?? "");
    const filter = dd ? parsePermanentFilter(dd[1]!.replace(/^an? /i, "")) : null;
    if (dd && next && filter) {
      c.result.effects.push({ type: "opponentsMaySacrifice", filter, tapSelf: true, counterOnSelf: next[1]! });
      c.followUps.push(/^if a player does, tap (?:~|this creature) and put an? \+1\/\+1 counter on (?:it|~)$/i);
      return true;
    }
  }
  // My Forces Are Innumerable : « they may sacrifice two creatures of their choice. If they do, abandon this scheme. »
  {
    const may = /^(?:they|that player) may sacrifice (a|an|one|two|three) (.+?) of their choice$/i.exec(c.s);
    const nextText = (c.sentences[c.sentences.indexOf(c.sentence) + 1] ?? "").trim().replace(/\.$/, "");
    const next = /^if (?:they|the player|that player) (?:do|does), (.+)$/i.exec(nextText);
    const count = may ? amount(may[1]!.replace(/^an?$/i, "one")) : NaN;
    const filter = may && typeof count === "number" ? parsePermanentFilter(count > 1 ? may[2]!.replace(/s$/i, "") : may[2]!) : null;
    const rest = next && filter ? c.readAlone(next[1]!) : null;
    if (filter && rest && rest.targets.length === 0 && rest.effects.length > 0) {
      c.result.effects.push({ type: "playersMaySacrifice", who: "event", filter, count: count as number });
      for (const e of rest.effects) c.result.effects.push({ ...e, ifPaid: true });
      c.followUps.push(new RegExp(`^${nextText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"));
      return true;
    }
  }
  // Rakdos, Patron of Chaos : « target opponent may sacrifice two nonland, nontoken permanents of their choice. If they don't, you draw two cards. » :
  // le joueur ciblé choisit à la résolution (`playersMaySacrifice`) ; la suite n'a lieu que s'il n'a pas sacrifié (`ifPaid: false`).
  {
    const may = /^target opponent may sacrifice (a|an|one|two|three) (.+?) of their choice$/i.exec(c.s);
    const nextText = (c.sentences[c.sentences.indexOf(c.sentence) + 1] ?? "").trim().replace(/\.$/, "");
    const next = /^if they (?:don't|do not), (.+)$/i.exec(nextText);
    const count = may ? amount(may[1]!.replace(/^an?$/i, "one")) : NaN;
    const filter = may && typeof count === "number" ? parsePermanentFilter(count > 1 ? may[2]!.replace(/s$/i, "") : may[2]!) : null;
    const rest = next && filter ? c.readAlone(next[1]!) : null;
    if (filter && rest && rest.targets.length === 0 && rest.effects.length > 0) {
      const t = c.target(playerTarget("target opponent"));
      c.result.effects.push({ type: "playersMaySacrifice", who: { target: t }, filter, count: count as number });
      for (const e of rest.effects) c.result.effects.push({ ...e, ifPaid: false });
      c.followUps.push(new RegExp(`^${nextText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"));
      return true;
    }
  }
  // Faith's Shield : « you and each permanent you control gain protection from the color of your choice until end of turn » : un seul choix de couleur
  // pour le joueur et ses permanents (`andYou`).
  const protegeTout = /^you and (?:each|all) (permanents?) you control gains? (protection from the color of your choice until end of turn)$/i.exec(c.s);
  if (protegeTout) {
    const lu = parseSpellEffects(`Permanents you control gain ${protegeTout[2]!}.`, c.cardName);
    const e = lu.effects[0];
    if (lu.unknown.length === 0 && lu.effects.length === 1 && e?.type === "grantAll") {
      c.result.effects.push({ ...e, andYou: true });
      return true;
    }
  }
  // Bow to My Command : « they may tap any number of untapped creatures they control with total power 8 or greater. If they do, abandon this scheme. »
  {
    const may = /^(?:they|that player) may tap any number of untapped creatures they control with total power (\d+) or greater$/i.exec(c.s);
    const nextText = (c.sentences[c.sentences.indexOf(c.sentence) + 1] ?? "").trim().replace(/\.$/, "");
    const next = /^if (?:they|the player|that player) (?:do|does), (.+)$/i.exec(nextText);
    const rest = may && next ? c.readAlone(next[1]!) : null;
    if (may && rest && rest.targets.length === 0) {
      c.result.effects.push({ type: "playersMayTapPower", who: "event", power: parseInt(may[1]!, 10) });
      for (const e of rest.effects) c.result.effects.push({ ...e, ifPaid: true });
      c.followUps.push(new RegExp(`^${nextText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"));
      return true;
    }
  }
  // Know Evil : « until your next turn, up to one target opponent can't attack with creatures, up to one …, and up to one target opponent can't cast noncreature spells. »
  {
    const body = RE_JUSQU_A_TON_PROCHAIN_TOUR.exec(c.s)?.[1];
    const parts = body?.split(/, and |, | and /).map((p) => /^up to one target opponent can't (attack with creatures|cast creature spells|cast noncreature spells)$/i.exec(p));
    const nextText = (c.sentences[c.sentences.indexOf(c.sentence) + 1] ?? "").trim();
    if (parts?.length && parts.every(Boolean) && (parts.length === 1 || /^you can't choose any player as a target more than once\.?$/i.test(nextText))) {
      const whats = parts.map((p): PlayerBan => (/attack/i.test(p![1]!) ? "attack" : /noncreature/i.test(p![1]!) ? "noncreatureSpells" : "creatureSpells"));
      const label = { attack: "n'attaquera pas", creatureSpells: "pas de sort de créature", noncreatureSpells: "pas de sort non-créature" };
      const targets = whats.map((w) => c.target({ label: `adversaire (${label[w]})`, player: true, opponent: true, upTo: true, distinct: true }));
      c.result.effects.push({ type: "banPlayers", targets, whats });
      c.followUps.push(/^you can't choose any player as a target more than once$/i);
      return true;
    }
  }
  // Choose Your Champion : « target opponent chooses a player. Until your next turn, only you and the chosen player can cast spells and attack with creatures. »
  if (/^target opponent chooses a player$/i.test(c.s) && /^until your next turn, only you and the chosen player can cast spells and attack with creatures\.?$/i.test((c.sentences[c.sentences.indexOf(c.sentence) + 1] ?? "").trim())) {
    c.result.effects.push({ type: "chooseChampion", target: c.target(playerTarget("target opponent")) });
    c.followUps.push(/^until your next turn, only you and the chosen player can cast spells and attack with creatures$/i);
    return true;
  }
  // Imprison This Insolent Wretch : « choose an opponent » seul (le joueur est relu par les autres capacités de la carte, 607.2d).
  if (/^choose an opponent$/i.test(c.s) && c.sentences.length === 1 && c.result.effects.length === 0) {
    c.result.effects.push({ type: "chooseOpponentForSource" });
    return true;
  }
  // Coin of Fate : « An opponent chooses one of the exiled cards. You put that card on the bottom of your library and return the other to the battlefield tapped. »
  if (/^an opponent chooses one of the exiled cards$/i.test(c.s) && /^you put that card on the bottom of your library and return the other to the battlefield tapped\.?$/i.test(c.sentences[c.sentences.indexOf(c.sentence) + 1] ?? "")) {
    c.result.effects.push({ type: "opponentSplitsCostExiled" });
    c.followUps.push(/^you put that card on the bottom of your library and return the other to the battlefield tapped$/i);
    return true;
  }
  // Champions of Minas Tirith : « If they don't, they can't attack you this combat » (le joueur de l'événement ; ses créatures, le joueur seul).
  if (/^(?:they|that player|that opponent) can't attack you this combat$/i.test(c.s)) {
    c.result.effects.push({ type: "eventPlayerCantAttackYouThisCombat" });
    return true;
  }
  const { cardName, result, target, sentences, lastFightable, followUps } = c;
  const { s } = c;
  const { sentence } = c;
  let m: RegExpExecArray | null;
  // Band Together : « Up to two target creatures you control each deal damage equal to their power to another target creature. » : une morsure par créature
  // (« one or two » est lu « up to two », la première obligatoire). Une seule victime : l'une après l'autre ou ensemble, le résultat est le même.
  if ((m = /^(up to )?(two|three) target (creatures you control) each deal damage equal to their power to (another )?(target .+)$/i.exec(s)) && damageTarget(m[5]!)) {
    const fa = parsePermanentFilter("creature you control")!;
    const mordantes = Array.from({ length: /two/i.test(m[2]!) ? 2 : 3 }, () => target({ label: permanentLabel(fa), permanent: fa, distinct: true, ...(m![1] ? { upTo: true } : {}) }));
    const b = target({ ...damageTarget(m[5]!)!, ...(m[4] ? { distinct: true, otherThanPrevious: true } : {}) });
    result.effects.push(...mordantes.map((a) => ({ type: "bite" as const, a, b })));
    return true;
  }
  // Backlash : « Tap target untapped creature. That creature deals damage equal to its power to its controller. » (la créature est encore là : pas lu après une destruction ou un exil).
  if (/^(?:it|that creature) deals damage equal to its power to its controller$/i.test(s) && lastFightable() >= 0 && result.effects.every((e) => ["tap", "counterTarget", "pumpTarget", "untapTarget"].includes(e.type))) {
    result.effects.push({ type: "biteController", a: lastFightable() });
    return true;
  }
  // Mutiny, Breaking of the Fellowship : « target creature an opponent controls deals … » ; Bionic Blow, Venom Blast : « … to up to one other target creature ».
  if ((m = /^(target (.+? (?:you|an opponent) controls?|.+? you don't control)|it) deals damage equal to (twice |three times )?its power to (another |other )?(target .+|up to one (?:another |other )?target .+|any (?:other )?target)$/i.exec(s)) &&
    (m[1]!.toLowerCase() === "it" || parsePermanentFilter(m[2]!)) &&
    damageTarget(m[5]!) &&
    (m[1]!.toLowerCase() !== "it" || lastFightable() >= 0)) {
    // Rabid Bite, Nature's Way, Ram Through : la créature inflige des blessures égales à sa force, sans riposte.
    // Flesh // Blood (« any target »), Punishing Punch (« twice its power »), Fall of the Hammer (« another target creature »).
    // Special Move : « any other target » : n'importe quelle cible autre que la créature qui inflige les blessures (115.3).
    const anyOther = /^any other target$/i.test(m[5]!);
    const bSpec = damageTarget(anyOther ? "any target" : m[5]!)!;
    if (anyOther || /^up to one (?:another|other) /i.test(m[5]!)) m[4] = "another ";
    let a: number;
    if (m[1]!.toLowerCase() === "it") a = lastFightable();
    else {
      const fa = parsePermanentFilter(m[2]!)!;
      a = target({ label: permanentLabel(fa), permanent: fa, ...(m[4] ? { distinct: true } : {}) });
    }
    const times = m[3] ? (/twice/i.test(m[3]) ? 2 : 3) : undefined;
    result.effects.push({ type: "bite", a, b: target({ ...bSpec, ...(m[4] ? { distinct: true, otherThanPrevious: true } : {}) }), ...(times ? { times } : {}) });
    return true;
  }
  // Special Move : « Target creature you control deals damage equal to its power to any other target. Then sacrifice it. » (la créature qui a mordu).
  if (/^(?:then )?sacrifice it$/i.test(s) && result.effects.at(-1)?.type === "bite") {
    result.effects.push({ type: "sacrificeTarget", target: (result.effects.at(-1) as Extract<Effect, { type: "bite" }>).a });
    return true;
  }
  // Chandra's Ignition : « Target creature you control deals damage equal to its power to each other creature and each opponent. »
  if ((m = /^target (.+? you control) deals damage equal to its power to (each other creature|each opponent|each other creature and each opponent)$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    const fa = parsePermanentFilter(m[1]!)!;
    const a = target({ label: permanentLabel(fa), permanent: fa });
    result.effects.push({ type: "biteAll", source: a, ...(/opponent/i.test(m[2]!) ? { opponents: true } : {}), ...(!/creature/i.test(m[2]!) ? { noCreatures: true } : {}) });
    return true;
  }
  if (/^if the creature you control has trample, excess damage is dealt to that creature's controller instead$/i.test(s) && result.effects.at(-1)?.type === "bite") {
    (result.effects.at(-1) as Extract<Effect, { type: "bite" }>).trampleExcess = true;
    return true;
  }
  if ((m = /^(another )?target ([^,]+? you control) fights (up to one (?:other )?)?target (creature(?: .+)?)$/i.exec(s)) && parsePermanentFilter(m[2]!) && parsePermanentFilter(m[4]!) && (m[4] !== "creature" || /other/i.test(m[3] ?? ""))) {
    // Smell Fear : « Target creature you control fights up to one target creature you don't control. »
    // Tovolar's Huntmaster : « Another target Wolf or Werewolf you control fights target creature you don't control. »
    m = [m[0], m[2], m[3], m[4], m[1]] as unknown as RegExpExecArray;
    const fa = parsePermanentFilter(m[1]!)!;
    const fb = parsePermanentFilter(m[3]!)!;
    // The Super Hero Civil War : « … fights up to one other target creature » (deux objets différents, 115.3).
    const autre = /other/i.test(m[2] ?? "") ? { distinct: true } : {};
    const a = target({ label: permanentLabel(fa), permanent: fa, ...(m[4] ? { another: true } : {}), ...autre });
    result.effects.push({ type: "fight", a, b: target({ label: permanentLabel(fb), permanent: fb, ...(m[2] ? { upTo: true } : {}), ...autre }) });
    return true;
  }
  // T'Pring : « Choose another target creature you control and target creature an opponent controls. You may have the chosen creatures fight each other. »
  if ((m = /^choose (another )?target ([^,]+? you control) and target (creature .+)$/i.exec(s)) && /^you may have the chosen creatures fight each other\.?$/i.test(c.sentences[c.sentences.indexOf(c.sentence) + 1]?.trim() ?? "") && parsePermanentFilter(m[2]!) && parsePermanentFilter(m[3]!)) {
    const fa = parsePermanentFilter(m[2]!)!;
    const fb = parsePermanentFilter(m[3]!)!;
    const a = target({ label: permanentLabel(fa), permanent: fa, ...(m[1] ? { another: true } : {}) });
    result.effects.push({ type: "fight", a, b: target({ label: permanentLabel(fb), permanent: fb }), may: true });
    c.followUps.push(/^you may have the chosen creatures fight each other$/i);
    return true;
  }
  if ((m = /^target (.+?) fights another target (.+)$/i.exec(s)) && parsePermanentFilter(m[1]!) && parsePermanentFilter(m[2]!)?.types.includes("creature")) {
    // The Curse of Fenric : « Target Mutant fights another target creature named Fenric. » (deux objets différents, 115.3).
    const fa = parsePermanentFilter(m[1]!)!;
    const fb = parsePermanentFilter(m[2]!)!;
    const a = target({ label: permanentLabel(fa), permanent: fa, distinct: true });
    result.effects.push({ type: "fight", a, b: target({ label: permanentLabel(fb), permanent: fb, distinct: true }) });
    return true;
  }
  if ((m = /^(?:target (.+?) (must be blocked) this turn if able|all creatures able to block target (.+?) this turn do so|target (.+?) (blocks) this turn if able)$/i.exec(s)) &&
    parsePermanentFilter(m[1] ?? m[3] ?? m[4]!)?.types.includes("creature")) {
    // Irresistible Prey : « Target creature must be blocked this turn if able » ; « All creatures able to block target creature this turn do so ».
    const filter = parsePermanentFilter(m[1] ?? m[3] ?? m[4]!)!;
    const t = target({ label: permanentLabel(filter), permanent: filter });
    const keyword = m[2] ? MUST_BE_BLOCKED : m[3] ? ALL_MUST_BLOCK : BLOCKS_EACH_COMBAT;
    result.effects.push({ type: "pumpTarget", target: t, power: 0, toughness: 0, keywords: [keyword] });
    return true;
  }
  // Fighter Class : « Whenever a creature you control attacks, up to one target creature blocks it this combat if able. » (« it » : l'attaquante).
  if (/^up to one target creature blocks it this combat if able$/i.test(s)) {
    const f = parsePermanentFilter("creature")!;
    result.effects.push({ type: "forceBlock", target: target({ label: permanentLabel(f), permanent: f, upTo: true }), attackerIsEvent: true, ceCombat: true });
    return true;
  }
  // Provocation (702.39a) : « you may have target creature defending player controls untap and block this creature this combat if able ».
  // Le « may » est le choix de la cible (cible facultative : aucune = on n'utilise pas la capacité).
  if ((m = /^(?:you may )?have target (creature defending player controls) untap and block ~ this combat if able$/i.exec(s))) {
    const f = parsePermanentFilter(m[1]!)!;
    const t = target({ label: permanentLabel(f), permanent: f, upTo: true });
    result.effects.push({ type: "untapTarget", target: t }, { type: "forceBlock", target: t, ceCombat: true });
    return true;
  }
  const visee = result.targets.at(-1)?.permanent?.types.includes("creature") ? result.targets.length - 1 : -1;
  // Blaze of Glory : « It blocks each attacking creature this turn if able » (une exigence par attaquant, 509.1c).
  if (visee >= 0 && /^(?:it|that creature) blocks each attacking creature this turn if able$/i.test(s)) {
    result.effects.push({ type: "pumpTarget", target: visee, power: 0, toughness: 0, keywords: [BLOCKS_EACH_ATTACKER] });
    return true;
  }
  // Act of Heroism : « Untap target creature. It gets +2/+2 until end of turn and can block an additional creature this turn » (509.1a).
  if (visee >= 0 && (m = /^it gets ([+-]\d+)\/([+-]\d+) until end of turn and (can block .+) this turn$/i.exec(s))) {
    const k = blockMoreKeyword(m[3]!);
    if (k) {
      result.effects.push({ type: "pumpTarget", target: visee, power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10), keywords: [k] });
      return true;
    }
  }
  if ((m = /^target (creature) blocks ~ this turn if able$/i.exec(s))) {
    // Tangle Angler : une exigence de blocage (509.1c).
    const f = parsePermanentFilter(m[1]!)!;
    result.effects.push({ type: "forceBlock", target: target({ label: permanentLabel(f), permanent: f }) });
    return true;
  }
  if ((m = /^~ fights (another |up to one (?:other )?)?target (creature.*)$/i.exec(s)) && parsePermanentFilter(m[2]!)) {
    // Brash Taunter : « This creature fights another target creature » (la source de la capacité, 701.12).
    const filter = parsePermanentFilter(m[2]!)!;
    result.effects.push({ type: "fightSelf", b: target({ label: permanentLabel(filter), permanent: filter, ...(/other/i.test(m[1] ?? "") ? { another: true } : {}), ...(/^up/i.test(m[1] ?? "") ? { upTo: true } : {}) }) });
    return true;
  }
  // Cartouche of Strength : « When this Aura enters, you may have enchanted creature fight target creature an opponent controls. »
  if ((m = /^(?:have (?:enchanted|equipped) creature fight|(?:enchanted|equipped) creature fights) (up to one )?target (creature.*)$/i.exec(s)) && parsePermanentFilter(m[2]!)) {
    const filter = parsePermanentFilter(m[2]!)!;
    result.effects.push({ type: "fightSelf", attached: true, b: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}) }) });
    return true;
  }
  // Frontier Siege : « Whenever a creature you control with flying enters, you may have it fight target creature you don't control » :
  // « it » en tête de la première phrase d'un déclencheur = la créature de l'événement.
  if ((m = /^(?:(?:you may )?have it fight|it fights) (up to one )?target (creature.*)$/i.exec(s)) && result.effects.length === 0 && result.targets.length === 0 && c.index === 0 && parsePermanentFilter(m[2]!)) {
    const filter = parsePermanentFilter(m[2]!)!;
    result.effects.push({ type: "fightSelf", event: true, b: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}) }) });
    return true;
  }
  if ((m = /^(?:then )?it fights (up to one )?target (creature.*)$/i.exec(s)) && lastFightable() < 0 && result.effects.at(-1)?.type === "counterSelf" && parsePermanentFilter(m[2]!)) {
    // Ace, Fearless Rebel : « put a +1/+1 counter on ~, then it fights up to one target creature defending player controls » (« it » : la source).
    const filter = parsePermanentFilter(m[2]!)!;
    result.effects.push({ type: "fightSelf", b: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}) }) });
    return true;
  }
  if ((m = /^(?:then )?it fights (up to one )?target (creature.*)$/i.exec(s)) && lastFightable() >= 0 && parsePermanentFilter(m[2]!)) {
    // Primal Might : « Then it fights up to one target creature you don't control. » (cible facultative).
    const filter = parsePermanentFilter(m[2]!)!;
    const a = lastFightable();
    result.effects.push({ type: "fight", a, b: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}) }) });
    return true;
  }
  if ((m = /^when the creature an opponent controls dies this turn,( if you control your commander,)? you become the monarch$/i.exec(s)) && result.effects.at(-1)?.type === "fight") {
    result.effects.push({ type: "monarchIfDies", target: (result.effects.at(-1) as Extract<Effect, { type: "fight" }>).b, ifCommander: !!m[1] });
    return true;
  }
  // Taunt from the Rampart : « Goad all creatures your opponents control. Until your next turn, those creatures can't block. » : les créatures
  // incitées, fixées à la résolution (611.2c) comme celles de « goad all ».
  const prevGoad = result.effects.at(-1);
  // Kros : « tap that creature and goad it » : la créature de l'événement.
  const engageEtProvoque = /^tap that creature and goad it$/i.test(s) && result.targets.length === 0;
  if (engageEtProvoque) result.effects.push({ type: "tapEvent" });
  if (engageEtProvoque || (/^goad it$/i.test(s) && prevGoad?.type === "tapEvent")) {
    result.effects.push({ type: "goad", targets: [], each: { types: ["creature"], notTypes: [], objets: ["event"] } });
    return true;
  }
  if ((m = /^(?:until your next turn, those creatures can't block|those creatures can't block (this turn|until your next turn))$/i.exec(s)) && prevGoad?.type === "goad" && prevGoad.each && prevGoad.targets.length === 0) {
    result.effects.push({ type: "grantAll", filter: prevGoad.each, keywords: [CANT_BLOCK], power: 0, toughness: 0, ...(/this turn/i.test(m[1] ?? "") ? {} : { duration: "untilYourNextTurn" as const }) });
    return true;
  }
  // Kang, Suspicious Captain : « Choose target creature an opponent controls. ~ and that creature are goaded for as long as you control ~. » (la cible vient de la phrase précédente ; 611.2b : durée liée à la source).
  if (/^~ and that creature are goaded for as long as you control ~$/i.test(s) && result.targets.length > 0) {
    result.effects.push({ type: "goad", targets: [result.targets.length - 1], withSelf: true, whileYouControlSource: true });
    return true;
  }
  if ((m = /^for each opponent, goad up to one target (.+?) that (?:player|opponent) controls$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    // Sontaran General : une cible par adversaire ; « Those creatures can't block this turn » : les mêmes cibles.
    const filter: PermanentFilter = { ...parsePermanentFilter(m[1]!)!, controller: "opponent" };
    const first = target({ label: permanentLabel(filter), permanent: filter, upTo: true, perOpponent: true });
    result.effects.push({ type: "goad", targets: [first], fromIndex: true });
    if (/^those creatures can't block this turn\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
      result.effects.push({ type: "pumpTarget", target: first, power: 0, toughness: 0, keywords: [CANT_BLOCK], each: true });
      followUps.push(/^those creatures can't block this turn$/i);
    }
    return true;
  }
  // Battle at the Helvault : « for each player, exile … until this Saga leaves the battlefield » (une cible par joueur, le lanceur compris).
  if ((m = /^for each (opponent|player), (exile|destroy) (?:up to one (?:other )?)?target (.+?) that player controls( with mana value \d+ or (?:greater|less))?( until (?:~|this saga) leaves the battlefield)?$/i.exec(s)) && parsePermanentFilter(m[3]! + (m[4] ?? "")) && !(m[5] && /destroy/i.test(m[2]!))) {
    const perPlayer = /player/i.test(m[1]!);
    // Chaos Is My Plaything : « for each opponent, exile target permanent that player controls » : une cible obligatoire par adversaire qui en a une (601.2c).
    const required = !/^for each \w+, \w+ up to one /i.test(s);
    // Vault 13: Dweller's Journey : « up to one other target … » (pas la source).
    const autre = / up to one other target /i.test(s);
    m = [m[0], m[2], m[3], m[4], m[5]] as unknown as RegExpExecArray;
    // King Solomon's Frogs ; Grasp of Fate (« … until ~ leaves the battlefield ») ; The Parting of the Ways (« destroy up to one target artifact »).
    const destroy = /destroy/i.test(m[1]!);
    const draw = !destroy && /^for each permanent exiled this way, its controller draws a card\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "");
    const parsed = parsePermanentFilter(m[2]! + (m[3] ?? ""))!;
    const filter: PermanentFilter = perPlayer ? parsed : { ...parsed, controller: "opponent" };
    result.effects.push({ type: "exileTargets", first: target({ label: permanentLabel(filter), permanent: filter, upTo: true, ...(perPlayer ? { perPlayer: true } : { perOpponent: true }), ...(required ? { eachRequired: true } : {}), ...(autre ? { another: true } : {}) }), draw, ...(destroy ? { destroy: true } : {}), ...(m[4] ? { untilLeaves: true } : {}) });
    if (draw) followUps.push(/^for each permanent exiled this way, its controller draws a card$/i);
    return true;
  }
  // Blatant Thievery : « For each opponent, gain control of target permanent that player controls » (une cible obligatoire par adversaire qui en a une, sans durée : 611.2a) ;
  // The Horus Heresy : « … up to one target … for as long as this Saga remains on the battlefield ».
  if ((m = /^for each opponent, gain control of (up to one )?target (.+?) that player controls$/i.exec(s)) && parsePermanentFilter(m[2]!)) {
    const filter: PermanentFilter = { ...parsePermanentFilter(m[2]!)!, controller: "opponent" };
    result.effects.push({ type: "takeControl", target: target({ label: permanentLabel(filter), permanent: filter, perOpponent: true, ...(m[1] ? { upTo: true } : { upTo: true, eachRequired: true }) }), fromIndex: true, duration: "forever" });
    return true;
  }
  // Hideous Taskmaster : « for each opponent, gain control of up to one target creature that player controls until end of turn » (une cible par adversaire).
  if ((m = /^for each opponent, gain control of up to one target (.+?) that player controls until end of turn$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    const filter: PermanentFilter = { ...parsePermanentFilter(m[1]!)!, controller: "opponent" };
    result.effects.push({ type: "takeControl", target: target({ label: permanentLabel(filter), permanent: filter, upTo: true, perOpponent: true }), fromIndex: true });
    return true;
  }
  // Candelabra of Tawnos : « {X}, {T}: Untap X target lands. » (exactement X cibles distinctes, choisies à l'activation).
  if ((m = /^untap X target (.+)$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    const filter = parsePermanentFilter(m[1]!.replace(/s$/, ""))!;
    result.effects.push({ type: "untapTarget", target: target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true, maxX: true, exactX: true }), each: true });
    return true;
  }
  // Angel of Serenity : « exile up to three other target creatures from the battlefield and/or creature cards from graveyards » : chaque cible est
  // une créature du champ de bataille ou une carte de créature d'un cimetière (115.1, 601.2c) ; les cartes exilées restent liées à la source (607.2a).
  if ((m = new RegExp(`^(?:you may )?exile up to ${NUM} (other )?target (creature)s from the battlefield and/or creature cards from graveyards$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
    const filter = parsePermanentFilter(m[3]!);
    if (filter) {
      for (let i = 0; i < (amount(m[1]!) as number); i++) {
        const t = target({ label: "créature ou carte de créature d'un cimetière", permanent: filter, graveyard: { types: ["creature"], whose: "any" }, upTo: true, distinct: true, ...(m[2] ? { another: true } : {}) });
        result.effects.push({ type: "exile", target: t });
      }
      return true;
    }
  }
  if ((m = /^exile X target (.+)$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    // Curse of the Swine : « Exile X target creatures. For each creature exiled this way, its controller creates a 2/2 green Boar creature token. »
    const filter = parsePermanentFilter(m[1]!)!;
    const first = target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true, maxX: true, exactX: true });
    const next = /^for each (?:creature|permanent) exiled this way, its controller creates (.+?)\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? "");
    const token = next ? parseToken(next[1]!.replace(/^an? /i, "")) : null;
    result.effects.push({ type: "exileTargets", first, draw: false, ...(token ? { tokenForController: token } : {}) });
    if (token) followUps.push(/^for each (?:creature|permanent) exiled this way, its controller creates /i);
    return true;
  }
  if (/^exile (?:~|her|him), then return (?:her|him) to the battlefield transformed under (?:her|his|its) owner's control$/i.test(s)) {
    // Liliana, Heretical Healer, Jace, Vryn's Prodigy : la source s'exile et revient transformée (712.14a), un nouvel objet.
    result.effects.push({ type: "blinkSelf", transformed: true });
    return true;
  }
  if (/^exile ~$/i.test(s) && /^return it to the battlefield under its owner's control\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    // Kimoyo Beads : la source s'exile puis revient (un nouvel objet).
    result.effects.push({ type: "blinkSelf" });
    followUps.push(/^return it to the battlefield under its owner's control$/i);
    return true;
  }
  // The Foretold Soldier : « Whenever this creature deals damage, exile it face down. It becomes foretold. »
  if (/^exile (?:~|it) face down$/i.test(s) && /^it becomes foretold$/i.test((c.sentences[c.sentences.indexOf(c.sentence) + 1] ?? "").trim().replace(/\.$/, ""))) {
    result.effects.push({ type: "exileSelfForetold" });
    c.followUps.push(/^it becomes foretold$/i);
    return true;
  }
  if (/^exile ~$/i.test(s)) {
    result.exileSelf = true;
    // Sur une capacité de permanent (corps lu avec le nom « ~ »), la source quitte le champ de bataille ; un sort est exilé par `exileSelf` en se résolvant.
    if (cardName === "~") result.effects.push({ type: "exileSelfPermanent" });
    return true;
  }
  if ((m = new RegExp(`^exile ~ with ${NUM} (${COUNTER_KIND_WORDS}) counters? on it$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
    result.exileSelf = true;
    result.exileSelfCounters = { kind: counterKind(m[2]!), n: amount(m[1]!) as number };
    return true;
  }
  if (/^choose a color$/i.test(s) &&
    // Three Tree City : « add an amount of mana of that color equal to the number of creatures you control of the chosen type ».
    (m = /^add (?:one mana of that color for each|an amount of mana of that color equal to the number of) (.+?)\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? "")) &&
    countOf(m[1]!)) {
    result.effects.push({ type: "manaPer", mana: "any", amount: countOf(m[1]!)! });
    followUps.push(/^add (?:one mana of that color for each|an amount of mana of that color equal to the number of) /i);
    return true;
  }
  // Bigger on the Inside : « Target player adds two mana of any one color. The next spell they cast this turn has cascade. »
  if ((m = /^target player adds (one|two|three|four|five) mana of any one color$/i.exec(s))) {
    const player = target({ label: "joueur", player: true });
    result.effects.push({ type: "manaCombo", count: NUMBER_WORDS[m[1]!.toLowerCase()]!, allowed: ["W", "U", "B", "R", "G"], sameColor: true, player });
    return true;
  }
  if (/^the next spell they cast this turn has cascade$/i.test(s) && result.effects.at(-1)?.type === "manaCombo" && (result.effects.at(-1) as Extract<Effect, { type: "manaCombo" }>).player !== undefined) {
    result.effects.push({ type: "nextSpellCascade", player: (result.effects.at(-1) as Extract<Effect, { type: "manaCombo" }>).player! });
    return true;
  }
  // Radiant Lotus : « Choose a color. Target player adds three mana of the chosen color for each artifact sacrificed this way. » (X = nombre sacrifié pour le coût).
  if (/^choose a color$/i.test(s) &&
    (m = /^target player adds (one|two|three|four|five) mana of the chosen color for each (?:\w+ )?(?:artifact|creature|permanent|land)s? sacrificed this way\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? ""))) {
    const player = target({ label: "joueur", player: true });
    result.effects.push({ type: "manaPer", mana: "any", amount: { q: { xPaid: true }, times: NUMBER_WORDS[m[1]!.toLowerCase()]! }, player });
    followUps.push(/^target player adds \w+ mana of the chosen color for each /i);
    return true;
  }
  if (/^choose a color$/i.test(s) &&
    /^add an amount of mana of that color equal to your devotion to that color\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    result.effects.push({ type: "manaPer", mana: "any", amount: { q: { devotionToChosen: true } } });
    followUps.push(/^add an amount of mana of that color equal to your devotion to that color$/i);
    return true;
  }
  // Brave the Elements : « Choose a color. White creatures you control gain protection from the chosen color until end of turn. » : la couleur est choisie
  // une seule fois à la résolution (608.2d), comme « the color of your choice ».
  if (/^choose a color$/i.test(s) && (m = /^(.+? gains? protection from )the chosen color( until end of turn)\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? ""))) {
    const sub = parseSpellEffects(`${m[1]!}the color of your choice${m[2]!}.`, cardName);
    if (sub.unknown.length === 0 && sub.effects.length > 0) {
      const base = result.targets.length;
      for (const t of sub.targets) result.targets.push(t);
      for (const e of sub.effects) result.effects.push(base > 0 && "target" in e && typeof e.target === "number" ? { ...e, target: e.target + base } : e);
      followUps.push(/^.+? gains? protection from the chosen color until end of turn$/i);
      return true;
    }
  }
  // Tail Swipe, Blizzard Brawl : « Choose target creature you control and target creature you don't control. If …, the creature you control gets …. Then those creatures fight each other. »
  if (/^choose target creature you control and target creature (?:you don't control|an opponent controls)$/i.test(s) && result.targets.length === 0 && sentences.some((x) => /^(?:then )?those creatures fight each other\.?$/i.test(x.trim()))) {
    for (const nom of ["creature you control", / you don't control$/i.test(s) ? "creature you don't control" : "creature an opponent controls"]) {
      const filter = parsePermanentFilter(nom)!;
      target({ label: permanentLabel(filter), permanent: filter });
    }
    return true;
  }
  const lesDeux = result.targets.length === 2 && result.targets[0]!.permanent?.controller === "you" && !!result.targets[1]!.permanent;
  if (lesDeux && /^(?:then )?those creatures fight each other$/i.test(s)) {
    result.effects.push({ type: "fight", a: 0, b: 1 });
    return true;
  }
  // (Outmuscle aussi : « Adamant — …, the creature you control gains indestructible … » : la première cible.)
  if (lesDeux && /^the creature you control (?:gets|gains) /i.test(s)) {
    const lu = parseSpellEffects(`Target creature you control ${s.replace(/^the creature you control /i, "")}.`, cardName);
    if (lu.unknown.length === 0 && lu.targets.length === 1 && lu.effects.length > 0) {
      result.effects.push(...lu.effects);
      return true;
    }
  }
  // Skrelv, Defector Mite : « Choose a color. Another target creature you control gains toxic 1 and hexproof from that color until end of turn.
  // It can't be blocked by creatures of that color this turn. » : une seule couleur, choisie à la résolution (608.2d).
  const nextSentences = sentences.slice(sentences.indexOf(sentence) + 1);
  if (/^choose a color$/i.test(s) && (m = /^(another target creature you control) gains toxic (\d+) and hexproof from that color until end of turn\.?$/i.exec(nextSentences[0] ?? "")) && /^it can't be blocked by creatures of that color this turn\.?$/i.test(nextSentences[1] ?? "")) {
    const filter = parsePermanentFilter("creature you control");
    if (filter) {
      const i = target({ label: permanentLabel(filter), permanent: filter, another: true });
      result.effects.push({ type: "pumpTarget", target: i, power: 0, toughness: 0, keywords: [`toxic ${m[2]!}`, HEXPROOF_COLOR_OF_CHOICE, CANT_BE_BLOCKED_BY_COLOR_OF_CHOICE] });
      followUps.push(/^another target creature you control gains toxic \d+ and hexproof from that color until end of turn$/i, /^it can't be blocked by creatures of that color this turn$/i);
      return true;
    }
  }
  // The Black Gate : « Choose a player with the most life or tied for most life. Target creature can't be blocked by creatures that player controls this turn. »
  if (/^choose a player with the most life or tied for most life$/i.test(s) && (m = /^target (.+?) can't be blocked by creatures that player controls this turn\.?$/i.exec(nextSentences[0] ?? ""))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter) {
      result.effects.push({ type: "unblockableByMostLife", target: target({ label: permanentLabel(filter), permanent: filter }) });
      followUps.push(/^target .+? can't be blocked by creatures that player controls this turn$/i);
      return true;
    }
  }
  // Flare of Fortitude : « Until end of turn, your life total can't change, and permanents you control gain hexproof and indestructible. »
  if ((m = /^until end of turn, your life total can't change, and (.+)$/i.exec(s))) {
    const rest = parseSpellEffects(`${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)} until end of turn.`, cardName);
    if (rest.unknown.length === 0 && rest.targets.length === 0 && rest.effects.length > 0) {
      result.effects.push({ type: "lifeLockTurn" }, ...rest.effects);
      return true;
    }
  }
  if ((m = RE_JUSQU_A_TON_PROCHAIN_TOUR.exec(s)) && m[1]!.split(/,? and |, /).every((p) => /^(your life total can't change|you gain protection from (?:everything|each opponent))$/i.test(p.trim()))) {
    result.effects.push({
      type: "playerUntilNextTurn",
      lifeCantChange: /life total can't change/i.test(m[1]!),
      protection: /protection from everything/i.test(m[1]!),
      ...(/protection from each opponent/i.test(m[1]!) ? { protectionFromOpponents: true } : {}),
    });
    return true;
  }
  // Cone of Cold : « Until your next turn, creatures your opponents control enter tapped. »
  if (/^until your next turn, creatures your opponents control enter tapped$/i.test(s)) {
    result.effects.push({ type: "playerUntilNextTurn", lifeCantChange: false, protection: false, opponentsCreaturesEnterTapped: true });
    return true;
  }
  if ((m = /^(?:all|each) (.+?) phases? out$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    if (!filter) {
      result.unknown.push(sentence);
      return true;
    }
    result.effects.push({ type: "phaseOutAll", filter });
    return true;
  }
  // March of Swirling Mist : « Up to X target creatures phase out. »
  if ((m = /^up to X (?:other )?target (.+?)s phase out$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    const filter = parsePermanentFilter(m[1]!)!;
    result.effects.push({ type: "phaseOut", target: target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true, maxX: true }), fromIndex: true });
    return true;
  }
  // Guardian of Faith : « any number of other target creatures you control phase out » (pas la source).
  if ((m = /^any number of (?:other )?target (.+?) phase out$/i.exec(s))) {
    // Clever Concealment : « Any number of target nonland permanents you control phase out. » (choisies en lançant le sort, 601.2c).
    const filter = parsePermanentFilter(m[1]!.replace(/^(permanent|creature|artifact|enchantment)s\b/i, "$1").replace(/^(nonland permanent)s\b/i, "$1"));
    if (!filter) {
      result.unknown.push(sentence);
      return true;
    }
    result.effects.push({ type: "phaseOut", target: target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true, ...(/^any number of other /i.test(s) ? { another: true } : {}) }), fromIndex: true });
    return true;
  }
  // U.S.S. Defiant, Mirror Migrant : « it and up to one target creature you control phase out » (702.26 : la source puis la cible, dans le même effet).
  if ((m = /^(?:it|~) and (up to one )?target (.+?) phase out$/i.exec(s)) && parsePermanentFilter(m[2]!)) {
    const filter = parsePermanentFilter(m[2]!)!;
    result.effects.push({ type: "phaseOutSelf" }, { type: "phaseOut", target: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}) }) });
    return true;
  }
  if (/^~ phases out$/i.test(s)) {
    result.effects.push({ type: "phaseOutSelf" });
    return true;
  }
  if (/^~ isn't a creature until end of turn$/i.test(s)) {
    // Weeping Angel : « this creature isn't a creature until end of turn » (couche 4, perd le type et ses sous-types de créature).
    result.effects.push({ type: "selfNotCreatureTurn" });
    return true;
  }
  if ((m = /^(up to one )?((?:an)?other )?target (.+?) phases out$/i.exec(s))) {
    const filter = parsePermanentFilter(m[3]!);
    if (!filter) {
      result.unknown.push(sentence);
      return true;
    }
    result.effects.push({ type: "phaseOut", target: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}), ...(m[2] ? { another: true } : {}) }) });
    return true;
  }
  if ((m = /^gain control of (target|all) (.+?)( until end of turn| for as long as you control ~)?$/i.exec(s)) && parsePermanentFilter(m[2]!)) {
    const filter = parsePermanentFilter(m[2]!)!;
    result.effects.push({
      type: "takeControl",
      ...(m[1]!.toLowerCase() === "target" ? { target: target({ label: permanentLabel(filter), permanent: filter }) } : { filter }),
      ...(m[3] && /end of turn/i.test(m[3]) ? {} : m[3] ? { duration: "whileControlSource" as const } : { duration: "forever" as const }),
    });
    return true;
  }
  // Frenzied Fugue : « gain control of enchanted permanent until end of turn » (le permanent auquel l'Aura est attachée, à la résolution).
  if (/^gain control of enchanted (?:permanent|creature|artifact|land) until end of turn$/i.test(s)) {
    result.effects.push({ type: "takeControl", attached: true });
    return true;
  }
  if ((m = /^untap target (.+?) and gain control of it until end of turn$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    // Word of Seizing, Threaten.
    const filter = parsePermanentFilter(m[1]!)!;
    result.effects.push({ type: "takeControl", target: target({ label: permanentLabel(filter), permanent: filter }), untap: true });
    return true;
  }
  if (/^untap (?:them|it|that creature|that permanent|those permanents|those creatures)$/i.test(s) && result.effects.at(-1)?.type === "takeControl") {
    (result.effects.at(-1) as Extract<Effect, { type: "takeControl" }>).untap = true;
    return true;
  }
  if (/^each of them attacks its owner this turn if able$/i.test(s) && result.effects.at(-1)?.type === "takeControl") {
    (result.effects.at(-1) as Extract<Effect, { type: "takeControl" }>).attackOwner = true;
    return true;
  }
  if (/^(?:they|it|that creature) gains? haste until end of turn$/i.test(s) && result.effects.at(-1)?.type === "takeControl") {
    (result.effects.at(-1) as Extract<Effect, { type: "takeControl" }>).haste = true;
    return true;
  }
  // Hideous Taskmaster : « They gain trample, haste, and annihilator 1 until end of turn. » après une prise de contrôle.
  if ((m = /^(?:they|it|that creature|those creatures) gains? (.+?) until end of turn$/i.exec(s)) && result.effects.at(-1)?.type === "takeControl") {
    const kws = keywordList(m[1]!);
    if (kws.length > 0 && kws.every((k) => KEYWORD_HELP[k] || /^annihilator \d+$/.test(k))) {
      (result.effects.at(-1) as Extract<Effect, { type: "takeControl" }>).keywords = kws;
      return true;
    }
  }
  // Hunter's Axe : « it gains your choice of trample or deathtouch until end of turn » (choix du contrôleur à la résolution).
  if ((m = /^(?:it|that creature) gains your choice of ([a-z ]+?) or ([a-z ]+?) until end of turn$/i.exec(s)) && result.targets.length === 0 && KEYWORD_HELP[m[1]!.toLowerCase()] && KEYWORD_HELP[m[2]!.toLowerCase()]) {
    result.effects.push({ type: "pumpEvent", power: 0, toughness: 0, keywords: [], chooseKeyword: [m[1]!.toLowerCase(), m[2]!.toLowerCase()] });
    return true;
  }
  if ((m = /^(?:it|that creature|that [A-Z][a-z]+) gains (.+?) until end of turn$/i.exec(s)) &&
    result.targets.length === 0 &&
    keywordList(m[1]!).length > 0 &&
    keywordList(m[1]!).every(knownKeyword)) {
    result.effects.push({ type: "pumpEvent", power: 0, toughness: 0, keywords: keywordList(m[1]!) });
    return true;
  }
  // Ajani Vengeant : « Destroy all lands target player controls. »
  if ((m = /^destroy all (.+?) (target (?:player|opponent)) controls$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    result.effects.push({ type: "destroyAll", filter: parsePermanentFilter(m[1]!)!, player: target(playerTarget(m[2]!)) });
    return true;
  }
  if ((m = /^(destroy|exile) (?:all|each) (?!card that's an? .+ from your graveyard$)(.+)$/i.exec(s))) {
    // Nevinyrral's Disk : « all artifacts, creatures, and enchantments » (liste de types à virgules).
    const filter = parsePermanentFilter(m[2]!.replace(/^(\w+) and (\w+)$/, "$1 or $2").replace(/^((?:\w+, )+)and (\w+)$/, "$1or $2"));
    if (!filter) {
      result.unknown.push(sentence);
      return true;
    }
    result.effects.push({ type: m[1]!.toLowerCase() === "destroy" ? "destroyAll" : "exileAll", filter });
    return true;
  }
  if ((m = /^put (?:each|all) (.+?) (target (?:player|opponent)) controls( with .+?)? on (?:the )?(top|bottom) of (?:its|their) owners?'s? librar(?:y|ies)$/i.exec(s))) {
    // Every Last Vestige Shall Rot : « Put each nonland permanent target player controls with mana value X or less on the bottom of its owner's library. »
    const filter = parsePermanentFilter(`${m[1]!}${m[3] ?? ""}`);
    if (filter && !filter.controller) {
      result.effects.push({ type: "allToLibrary", filter, position: m[4]!.toLowerCase() as "top" | "bottom", player: target(playerTarget(m[2]!)) });
      return true;
    }
  }
  if ((m = /^put (?:each|all) (.+?) on (?:the )?(top|bottom) of (?:its|their) owners?'s? librar(?:y|ies)$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    // Terminus : « Put all creatures on the bottom of their owners' libraries. »
    result.effects.push({ type: "allToLibrary", filter: parsePermanentFilter(m[1]!)!, position: m[2]!.toLowerCase() as "top" | "bottom" });
    return true;
  }
  // Whelming Wave, Slinn Voda : « Return all creatures to their owners' hands except for Krakens, Leviathans, Octopuses, and Serpents. » ;
  // Cyclone Summoner : « return all permanents … except for Giants, Wizards, and lands » (types de carte ou sous-types exclus).
  if ((m = /^return all (.+?) to their owners' hands except for (.+)$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    const base = parsePermanentFilter(m[1]!)!;
    const notTypes = [...base.notTypes];
    const notSubtypes: string[] = [];
    for (const w of m[2]!.split(/,\s*(?:and )?|\s+and\s+/)) {
      const t = w.toLowerCase().replace(/s$/, "");
      if (CARD_TYPES.includes(t)) notTypes.push(t);
      else if (/^[A-Z][a-z]+$/.test(w)) notSubtypes.push(singularSubtypeName(w));
      else {
        result.unknown.push(sentence);
        return true;
      }
    }
    result.effects.push({ type: "bounceAll", filter: { ...base, notTypes, ...(notSubtypes.length ? { notSubtypes } : {}) } });
    return true;
  }
  // Hubris, Orzhov Charm, Word of Undoing : la cible et les Auras attachées à elle (filtrées : « you control », « white … you own »).
  if ((m = /^return (another )?target (.+?) and (?:all|each) ((?:white|blue|black|red|green) )?auras?( you control| you own)? attached to it to their owners' hands$/i.exec(s)) && parsePermanentFilter(m[2]!)) {
    const filter = parsePermanentFilter(m[2]!)!;
    const auras: PermanentFilter = { types: ["enchantment"], notTypes: [], subtype: "Aura", ...(m[4] === " you control" ? { controller: "you" as const } : m[4] === " you own" ? { owner: "you" as const } : {}), ...(m[3] ? { colors: [COLORS[m[3].trim().toLowerCase()]!] } : {}) };
    result.effects.push({ type: "bounceWithAuras", target: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { another: true as const } : {}) }), auras });
    return true;
  }
  // River's Rebuke : « Return all nonland permanents target player controls to their owner's hand. »
  if ((m = /^return all (.+?) (target (?:player|opponent)) controls to their owners' hands$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    result.effects.push({ type: "bounceAll", filter: parsePermanentFilter(m[1]!)!, player: target(playerTarget(m[2]!)) });
    return true;
  }
  // Echoing Truth : « Return target nonland permanent and all other permanents with the same name as that permanent to their owners' hands. »
  // Mists of Lórien : « … and each other nonland permanent with the same mana value as that permanent … ».
  if ((m = /^return target (.+?) and (?:all|each) other (.+?) with the same (name|mana value) as that permanent to their owners' hands$/i.exec(s)) && parsePermanentFilter(m[1]!) && parsePermanentFilter(m[2]!)) {
    const filter = parsePermanentFilter(m[1]!)!;
    result.effects.push({ type: "bounceWithSame", target: target({ label: permanentLabel(filter), permanent: filter }), same: m[3]!.toLowerCase() === "name" ? "name" : "manaValue", filter: parsePermanentFilter(m[2]!)! });
    return true;
  }
  // Wizard Mentor, Snow Hound : « Return this creature and target creature you control to their owners' hands. » (la source et la cible).
  if ((m = /^return ~ and target (.+?) to their owners' hands$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    const filter = parsePermanentFilter(m[1]!)!;
    result.effects.push({ type: "bounce", target: target({ label: permanentLabel(filter), permanent: filter, another: true }) }, { type: "returnSelf", anyZone: true });
    return true;
  }
  // Peel from Reality : « Return target creature you control and target creature you don't control to their owners' hands. » (deux cibles).
  if ((m = /^return target (.+?) and target (.+?) to their owners' hands$/i.exec(s)) && parsePermanentFilter(m[1]!) && parsePermanentFilter(m[2]!)) {
    for (const f of [m[1]!, m[2]!]) {
      const filter = parsePermanentFilter(f)!;
      result.effects.push({ type: "bounce", target: target({ label: permanentLabel(filter), permanent: filter }) });
    }
    return true;
  }
  // Fatehold Charm, Venser : « Return target spell or creature / permanent to its owner's hand. » (un sort sur la pile ou un permanent : la cible dit la zone).
  if ((m = /^return target spell or (.+?) to its owner's hand$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    const filter = parsePermanentFilter(m[1]!)!;
    // Le reste du filtre (contrôleur, valeur de mana : Press the Enemy, Divide by Zero) vaut aussi pour le sort : pas encore lu.
    if (Object.keys(filter).some((k) => k !== "types" && k !== "notTypes")) {
      result.unknown.push(sentence);
      return true;
    }
    result.effects.push({ type: "bounce", target: target({ label: `sort ou ${permanentLabel(filter)}`, permanent: filter, spell: { types: [], notTypes: [] } }) });
    return true;
  }
  // Engulf the Shore, Noetic Scales : « Return to their owners' hands all creatures with toughness … » (l'ordre des mots change, pas le sens).
  if ((m = /^return to (its|their) owners?'s? hands? ((?:each|all) .+)$/i.exec(s)) && !/\bthat player controls\b/i.test(s)) {
    const filter = parsePermanentFilter(m[2]!.replace(/^(?:each|all) (?:other )?/i, ""));
    if (!filter) {
      result.unknown.push(sentence);
      return true;
    }
    result.effects.push({ type: "bounceAll", filter, ...(/^(?:each|all) other /i.test(m[2]!) ? { exceptSelf: true } : {}) });
    return true;
  }
  if ((m = /^return (?:each|all) (other )?(.+?) to (?:its|their) owners?'s? hands?$/i.exec(s))) {
    // Aethersquall Ancient : « Return all other creatures to their owners' hands » (pas la source).
    const filter = parsePermanentFilter(m[2]!);
    if (!filter) {
      result.unknown.push(sentence);
      return true;
    }
    result.effects.push({ type: "bounceAll", filter, ...(m[1] ? { exceptSelf: true } : {}) });
    return true;
  }
  // Kefnet the Mindful : « Draw a card, then you may return a land you control to its owner's hand. » (facultatif : aucun choix possible = rien).
  if ((m = /^(?:then )?(you may )?return an? (.+?) you control to its owner's hand$/i.exec(s)) && parsePermanentFilter(m[2]!)) {
    result.effects.push({ type: "bounceOwnChoose", filter: { ...parsePermanentFilter(m[2]!)!, controller: "you" }, ...(m[1] ? { optional: true } : {}) });
    return true;
  }
  // Sink into Takenuma, Charge Across the Araba : « Sweep — Return any number of Swamps you control to their owner's hand. » (choisis à la résolution, de zéro à tous).
  if ((m = /^(?:sweep — )?return any number of (.+?) you control to their owners?'s? hands?$/i.exec(s))) {
    const filter = parsePermanentFilter(/^plains$/i.test(m[1]!) ? "Plains" : m[1]!.replace(/s$/, ""));
    if (filter) {
      result.effects.push({ type: "bounceOwnChoose", filter: { ...filter, controller: "you" }, anyNumber: true });
      return true;
    }
  }
  // Yarok's Wavecrasher : « return another creature you control to its owner's hand » ; Dust Elemental : « return three creatures you control to their owners' hands » ;
  // Kazandu Stomper : « return up to two lands you control … » (choisis à la résolution, pas ciblés).
  if ((m = /^(?:then )?(you may )?return (another|(?:up to )?(?:two|three|four|five)) (.+?) you control to (?:its owner's hand|their owners' hands)$/i.exec(s))) {
    const word = m[2]!.toLowerCase();
    const n = word === "another" ? 1 : { two: 2, three: 3, four: 4, five: 5 }[word.replace(/^up to /, "")]!;
    const filter = parsePermanentFilter(n > 1 ? m[3]!.replace(/s$/, "") : m[3]!);
    if (filter) {
      result.effects.push({ type: "bounceOwnChoose", filter: { ...filter, controller: "you" }, ...(m[1] ? { optional: true } : {}), ...(n > 1 ? { count: n } : {}), ...(/^up to/.test(word) ? { upTo: true } : {}), ...(word === "another" ? { other: true } : {}) });
      return true;
    }
  }
  if ((m = /^for each opponent, return up to one target (.+?) that player controls to its owner's hand$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    // Vronos, Masked Inquisitor −2 : une cible par adversaire.
    const filter: PermanentFilter = { ...parsePermanentFilter(m[1]!)!, controller: "opponent" };
    result.effects.push({ type: "bounce", target: target({ label: permanentLabel(filter), permanent: filter, upTo: true, perOpponent: true }), fromIndex: true });
    return true;
  }
  if ((m = /^return up to one (other )?target (.+?) to its owner's hand$/i.exec(s)) && parsePermanentFilter(m[2]!.replace(/ or /g, " or "))) {
    // Rescue : « return up to one other target artifact or creature you control to its owner's hand ».
    const filter = parsePermanentFilter(m[2]!)!;
    result.effects.push({ type: "bounce", target: target({ label: permanentLabel(filter), permanent: filter, upTo: true, ...(m[1] ? { another: true } : {}) }) });
    return true;
  }
  if ((m = /^if it was an? (artifact|creature|land|enchantment) ?, put an? (\+1\/\+1|-1\/-1) counter on ~$/i.exec(s)) && result.effects.at(-1)?.type === "bounce") {
    result.effects.push({ type: "counterSelf", kind: m[2]!, count: 1, ifTargetType: { target: (result.effects.at(-1) as Extract<Effect, { type: "bounce" }>).target, type: m[1]!.toLowerCase() } });
    return true;
  }
  // Deputy of Acquittals : « return another target creature you control to its owner's hand » (pas la source).
  if ((m = /^return another target (.+?) to its owner's hand$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    const filter = parsePermanentFilter(m[1]!)!;
    result.effects.push({ type: "bounce", target: target({ label: permanentLabel(filter), permanent: filter, another: true }) });
    return true;
  }
  // Not of This World… : « Return target permanent you own to your hand. » (le permanent est à toi : c'est la main de son propriétaire).
  if ((m = /^return target (.+? you own) (?:from the battlefield )?to your hand$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    const filter = parsePermanentFilter(m[1]!)!;
    result.effects.push({ type: "bounce", target: target({ label: permanentLabel(filter), permanent: filter }) });
    return true;
  }
  // Mistblade Shinobi : « return target creature that player controls to its owner's hand » (le joueur de l'événement, ici le joueur blessé).
  if ((m = /^return target (.+?) that player controls to its owner's hand$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    const filter = parsePermanentFilter(m[1]!)!;
    result.effects.push({ type: "bounce", target: target({ label: permanentLabel(filter), permanent: filter, eventPlayer: true }) });
    return true;
  }
  if ((m = /^return target (.+?) to its owner's hand$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    if (!filter) {
      result.unknown.push(sentence);
      return true;
    }
    result.effects.push({ type: "bounce", target: target({ label: permanentLabel(filter), permanent: filter }) });
    return true;
  }
  return false;
}

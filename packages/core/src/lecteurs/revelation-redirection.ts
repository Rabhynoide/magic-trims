import { NUM } from "../text.js";
/**
 * Main révélée, choix de cartes, redirections de blessures
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : « reveals their hand », « you choose a card from it », échange de texte, coût supplémentaire « tap an untapped … », redirection vers une créature, choix du méchant ciblé.
 * Effets produits : `revealHand`, `becomeCopyExiledWith`, `exileRevealedEach`, `playHideaway`, `castFromHandFree`, `chooseDiscard`, `exchangeText`, `replaceCreatureType`, `redirectDamageTo`, `grantTrigger`, `copyThisSpell`, `exile`, `suspect`, `villainousChoice`.
 */
import { amount, CARD_TYPE_LIST, escapeRe, parsePermanentFilter, permanentLabel, playerTarget } from "../effects-filters.js";
import type { Effect, PermanentFilter, Who } from "../effects-types.js";
import type { ResolutionCost } from "../effects-types-cibles.js";
import { parseSpellEffects } from "../effects.js";
import { parseStaticCondition } from "../statics.js";
import type { Lecture } from "./contexte.js";
import { putHandFilter } from "./outils.js";

/** Main révélée, choix de cartes, redirections de blessures : « reveals their hand », « you choose a card from it », échange de texte, coût supplémentaire « tap an untapped … », redirection vers une créature, choix du méchant ciblé. */
export function lireRevelationRedirection(c: Lecture): boolean {
  const { cardName, result, target, sentences, followUps } = c;
  const { s } = c;
  const { sentence } = c;
  let m: RegExpExecArray | null;
  if ((m = /^(target opponent|target player|each opponent) reveals (?:their|his or her) hand$/i.exec(s))) {
    const who: Who = /each/i.test(m[1]!) ? "opponents" : { target: target(playerTarget(m[1]!)) };
    result.effects.push({ type: "revealHand", who });
    return true;
  }
  // Seers (Ghitu Chronicler…), Siege : « Reveal any number of red cards in your hand. » : le lanceur choisit les cartes révélées ; leur nombre est lu par « cards revealed this way ».
  if ((m = /^reveal any number of ((?:[a-z]+ |[A-Z][a-z]+ )?(?:and\/or )?[A-Za-z ,\/]*?) cards? (?:in|from) your hand$/i.exec(s))) {
    const mot = m[1]!.trim();
    // Une couleur (« red ») se lit comme « red permanent », un sous-type (« Dragon ») comme une carte de ce sous-type, une liste de types telle quelle.
    const filter = /^[a-z]+$/.test(mot) ? parsePermanentFilter(`${mot} permanent`) : putHandFilter(/^[A-Z][a-z]+$/.test(mot) ? `${mot} permanent` : mot);
    if (filter) {
      result.effects.push({ type: "revealHandChoose", filter });
      return true;
    }
  }
  // Magnetic Mountain, Mudslide, Dream Tides, Thelon's Curse : « that player may choose any number of tapped … creatures they control and pay {N} for each creature chosen this way. If the player does, untap those creatures. »
  if ((m = /^that player may choose any number of tapped (.+?) they control and pay ((?:\{[^}]+\})+) for each creature chosen this way$/i.exec(s)) && /^if the player does, untap those creatures\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter) {
      result.effects.push({ type: "untapPaying", filter, cost: m[2]! });
      followUps.push(/^if the player does, untap those creatures$/i);
      return true;
    }
  }
  // Telepathic Spies, Ingenious Thief : « look at target opponent's hand » (regarder, pas révéler : seul le lanceur voit la main).
  if ((m = /^look at (target opponent|target player)'s hand$/i.exec(s))) {
    result.effects.push({ type: "revealHand", who: { target: target(playerTarget(m[1]!)) }, look: true });
    return true;
  }
  if ((m = /^choose an? (creature|artifact) card exiled with ~ with mana value X$/i.exec(s)) && /^~ becomes a copy of that card\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    result.effects.push({ type: "becomeCopyExiledWith", types: [m[1]!.toLowerCase()], mvX: true });
    followUps.push(/^~ becomes a copy of that card$/i);
    return true;
  }
  if ((m = /^for each opponent, exile an? (creature|artifact|enchantment|land|planeswalker|nonland) card they revealed this way until ~ leaves the battlefield$/i.exec(s)) && result.effects.at(-1)?.type === "revealHand") {
    result.effects.push({ type: "exileRevealedEach", types: [m[1]!.toLowerCase()] });
    return true;
  }
  // Dauthi Voidwalker : « Choose an exiled card an opponent owns with a void counter on it. You may play it this turn without paying its mana cost. »
  if ((m = /^choose an exiled card an opponent owns with an? ([a-z]+) counter on it$/i.exec(s)) && /^you may play it this turn without paying its mana cost\.?$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) {
    result.effects.push({ type: "playChosenExiledFree", counter: m[1]!.toLowerCase() });
    followUps.push(/^you may play it this turn without paying its mana cost$/i);
    return true;
  }
  // Hideaway : « You may play the exiled card without paying its mana cost (if …). »
  if ((m = /^you may play the exiled card without paying its mana cost(?: if (.+))?$/i.exec(s))) {
    const cond = m[1] ? parseStaticCondition(m[1]) : undefined;
    if (!m[1] || cond) {
      result.effects.push({ type: "playHideaway", ...(cond ? { ifCond: cond } : {}) });
      return true;
    }
  }
  // Dazzling Sphinx, Chaos Wand, Stolen Goods : « [that player] exiles cards from the top of their library until they exile an instant or sorcery card [a nonland card]. You may cast that card
  // without paying its mana cost. Then … puts the exiled cards that weren't cast this way on the bottom … in a random order. » (`exileUntil`).
  if ((m = /^(that player|target opponent|target player) exiles cards from the top of their library until they exile an? (instant or sorcery|nonland) card$/i.exec(s))) {
    const at = sentences.indexOf(sentence);
    const castFree = /^you may cast that card without paying its mana cost\.?$/i.test(sentences[at + 1]?.trim() ?? "");
    const bottomRest = castFree && /^then (?:that player )?puts? the exiled cards that weren't cast this way on the bottom of (?:their|that) library in a random order\.?$/i.test(sentences[at + 2]?.trim() ?? "");
    if (castFree === bottomRest) {
      const who: Who = /^that/i.test(m[1]!) ? "event" : { target: target(playerTarget(m[1]!)) };
      result.effects.push({ type: "exileUntil", who, types: /^nonland/i.test(m[2]!) ? [] : ["instant", "sorcery"], ...(castFree ? { castFree: true, bottomRest: true } : {}) });
      if (castFree) followUps.push(/^you may cast that card without paying its mana cost$/i, /^then (?:that player )?puts? the exiled cards that weren't cast this way on the bottom of (?:their|that) library in a random order$/i);
      return true;
    }
  }
  // Extract Brain : « Target opponent chooses X cards from their hand. Look at those cards. You may cast a spell from among them without paying its mana cost. »
  if ((m = /^(target opponent|target player) chooses X cards from their hand$/i.exec(s)) && /^look at those cards\.?$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "") && /^you may cast a spell from among them without paying its mana cost\.?$/i.test(sentences[sentences.indexOf(sentence) + 2]?.trim() ?? "")) {
    const who: Who = { target: target(playerTarget(m[1]!)) };
    result.effects.push({ type: "opponentChoosesHand", who, count: "X" }, { type: "castFromHandFree", revealedOf: who, fromChosen: true });
    followUps.push(/^look at those cards$/i, /^you may cast a spell from among them without paying its mana cost$/i);
    return true;
  }
  // Silent-Blade Oni : « look at that player's hand. You may cast a spell from among those cards without paying its mana cost. » (main vue du seul lanceur).
  if (/^look at that player's hand$/i.test(s) && /^you may cast a spell from among those cards without paying its mana cost\.?$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) {
    result.effects.push({ type: "castFromHandFree", revealedOf: "event", lookOnly: true });
    followUps.push(/^you may cast a spell from among those cards without paying its mana cost$/i);
    return true;
  }
  // Mindclaw Shaman : « You may cast an instant or sorcery spell from among those cards without paying its mana cost. » (la main qui vient d'être révélée).
  if ((m = new RegExp(`^you may cast an? ${CARD_TYPE_LIST} spell from among those cards without paying its mana cost$`, "i").exec(s)) && result.effects.at(-1)?.type === "revealHand") {
    const reveal = result.effects.at(-1) as { type: "revealHand"; who: Who };
    result.effects.push({ type: "castFromHandFree", revealedOf: reveal.who, types: m[1]!.toLowerCase().split(/,? or |, /) });
    return true;
  }
  // Every Hope Shall Vanish : « Choose a nonland card from each of those hands. Those players discard those cards. » (après « each opponent reveals their hand »).
  if ((m = /^(?:you )?choose an? ((?:nonland|creature|planeswalker|artifact|enchantment|instant|sorcery|land)(?: or (?:creature|planeswalker|artifact|enchantment|instant|sorcery|land))* )?card from (?:it|each of those hands)$/i.exec(s))) {
    const reveal = [...result.effects].reverse().find((e) => e.type === "revealHand");
    if (reveal && reveal.type === "revealHand" && (/^you /i.test(s) || /each of those hands$/i.test(s))) {
      result.effects.push({ type: "chooseDiscard", who: reveal.who, types: (m[1] ?? "").trim().toLowerCase().split(/ or /).filter(Boolean) });
      return true;
    }
  }
  // Duress, Inquisition of Kozilek, Lay Bare the Heart : « You choose a noncreature, nonland card from it », « a nonland card from it with mana value 3 or less ».
  if ((m = /^you choose an? (?:(.+?) )?card from it(?: with mana value (\d+) or (less|greater))?$/i.exec(s)) && (m[1] || m[2]) && result.effects.some((e) => e.type === "revealHand")) {
    const reveal = [...result.effects].reverse().find((e) => e.type === "revealHand");
    const base = m[1] ? (/\bpermanent$/i.test(m[1]) ? parsePermanentFilter(m[1]) : parsePermanentFilter(m[1])) : { types: [], notTypes: [] };
    if (reveal && reveal.type === "revealHand" && base) {
      const filter: PermanentFilter = { ...base, ...(/\bpermanent$/i.test(m[1] ?? "") ? { notTypes: [...new Set([...base.notTypes, "instant", "sorcery"])] } : {}) };
      if (m[2]) filter[m[3]!.toLowerCase() === "less" ? "maxManaValue" : "minManaValue"] = parseInt(m[2], 10);
      result.effects.push({ type: "chooseDiscard", who: reveal.who, types: [], filter });
      return true;
    }
  }
  // Tidehollow Sculler, Brain Maggot, Kitesail Freebooter : « target opponent reveals their hand and you choose a nonland card from it ».
  // Cracked Skull, Severance Priest : « You may choose a nonland card from it » (le choix est facultatif). Nimble Larcenist : « … card from it and exile that card ».
  const specChoix = (x: string): { types: string[]; filter?: PermanentFilter } | null => {
    if (/^non\w+(?:, non\w+)*$/i.test(x)) {
      const filter = parsePermanentFilter(x);
      return filter ? { types: [], filter } : null;
    }
    return /^(?:(?:artifact|creature|planeswalker|enchantment|instant|sorcery|land)(?:, or |, | or )?)+$/i.test(x) ? { types: x.toLowerCase().split(/, or |, | or /) } : null;
  };
  if ((m = /^(target opponent|target player) reveals (?:their|his or her) hand and you choose an? (.+?) card from it$/i.exec(s)) && specChoix(m[2]!)) {
    const who: Who = { target: target(playerTarget(m[1]!)) };
    result.effects.push({ type: "revealHand", who }, { type: "chooseDiscard", who, ...specChoix(m[2]!)! });
    return true;
  }
  if ((m = /^you (may )?choose an? (.+?) card from it( and exile that card)?$/i.exec(s)) && (m[1] || m[3]) && specChoix(m[2]!) && result.effects.some((e) => e.type === "revealHand")) {
    const reveal = [...result.effects].reverse().find((e) => e.type === "revealHand");
    if (reveal && reveal.type === "revealHand") {
      result.effects.push({ type: "chooseDiscard", who: reveal.who, ...specChoix(m[2]!)!, ...(m[1] ? { optional: true } : {}), ...(m[3] ? { exile: true } : {}) });
      return true;
    }
  }
  // Elite Spellbinder : « Look at target opponent's hand. You may exile a nonland card from it. »
  if ((m = /^you may exile an? (.+?) card from it$/i.exec(s)) && specChoix(m[1]!)) {
    const main = result.effects.at(-1);
    if (main?.type === "revealHand") {
      result.effects.push({ type: "chooseDiscard", who: main.who, ...specChoix(m[1]!)!, optional: true, exile: true });
      return true;
    }
  }
  // Memory Leak, Never Happened : « You choose a nonland card from that player's graveyard or hand and exile it. » ; Agonizing Remorse : « You choose a nonland card from it or a card from their graveyard. » (puis « Exile that card. »).
  if ((m = /^you choose an? (.+?) card from (?:that player's graveyard or hand and exile it|it or a card from their graveyard)$/i.exec(s)) && specChoix(m[1]!) && result.effects.some((e) => e.type === "revealHand")) {
    const reveal = [...result.effects].reverse().find((e) => e.type === "revealHand");
    if (reveal && reveal.type === "revealHand") {
      const memeFiltre = /graveyard or hand/i.test(s);
      result.effects.push({ type: "chooseDiscard", who: reveal.who, ...specChoix(m[1]!)!, orGraveyard: memeFiltre ? "same" : "any", ...(memeFiltre ? { exile: true } : {}) });
      return true;
    }
  }
  if (/^(?:that player discards that card|those players discard those cards)$/i.test(s) && result.effects.at(-1)?.type === "chooseDiscard") return true;
  // Night Terrors, Cruelclaw's Heist : « You choose a nonland card from it. Exile that card. » : exilée depuis la main, pas défaussée.
  if ((m = /^(?:if you do, )?exile that card( until ~ leaves the battlefield)?$/i.exec(s)) && result.effects.at(-1)?.type === "chooseDiscard") {
    const e = result.effects.at(-1) as Extract<Effect, { type: "chooseDiscard" }>;
    e.exile = true;
    if (m[1]) e.untilLeaves = true;
    return true;
  }
  // Exchange of Words : deux créatures choisies, puis leurs zones de texte échangées tant que la source reste sur le champ de bataille.
  if ((m = /^choose two target (.+)$/i.exec(s))) {
    // Run Away Together : « Choose two target creatures controlled by different players. »
    const noms = m[1]!.replace(/ controlled by different players$/i, "");
    const filter = parsePermanentFilter(noms);
    if (filter) {
      const spec = { label: `${permanentLabel(filter)}${noms !== m[1] ? " (contrôleurs différents)" : ""}`, permanent: filter, distinct: true, ...(noms !== m[1] ? { differentControllers: true } : {}) };
      c.chosenGroup = [target({ ...spec }), target({ ...spec })];
      return true;
    }
  }
  if (/^for as long as ~ remains on the battlefield, exchange the text boxes of those creatures$/i.test(s) && result.targets.length >= 2) {
    result.effects.push({ type: "exchangeText", a: result.targets.length - 2, b: result.targets.length - 1 });
    return true;
  }
  // New Blood : « Change the text of that creature by replacing all instances of one creature type with Vampire. »
  if ((m = /^change the text of that creature by replacing all instances of one creature type with ([A-Z][A-Za-z']+)$/i.exec(s))) {
    const take = result.effects.at(-1);
    if (take?.type === "takeControl" && take.target !== undefined) {
      result.effects.push({ type: "replaceCreatureType", target: take.target, to: m[1]! });
      return true;
    }
  }
  const tapped = /^as an additional cost to cast ~, tap an untapped (.+)$/i.exec(s);
  const tapFilter = tapped && parsePermanentFilter(tapped[1]!);
  if (tapFilter) {
    result.tapCost = { ...tapFilter, controller: "you" };
    return true;
  }
  // Heroic Sacrifice : la créature choisie reçoit à la place les blessures destinées à son contrôleur et à ses créatures ; si elle meurt ce tour, ses marqueurs passent à une autre créature.
  if (
    (m = /^choose target (creature you control)$/i.exec(s)) &&
    /^until end of turn, all damage that would be dealt to you and creatures you control is dealt to the chosen creature instead\s*\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
  ) {
    const filter = parsePermanentFilter(m[1]!)!;
    const t = target({ label: permanentLabel(filter), permanent: filter });
    result.effects.push({ type: "redirectDamageTo", target: t });
    followUps.push(/^until end of turn, all damage that would be dealt to you and creatures you control is dealt to the chosen creature instead\s*$/i);
    if (/^when that creature dies this turn, put its counters on up to one target creature you control and draw a card\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "")) {
      result.effects.push({ type: "grantTrigger", target: t, text: "When ~ dies, put its counters on up to one target creature you control and draw a card." });
      followUps.push(/^when that creature dies this turn, put its counters on up to one target creature you control and draw a card$/i);
    }
    return true;
  }
  // Chain of Vapor, Chain Lightning, Chain of Smog : « [Then] that permanent's controller may <coût>. If the player does, they may copy this spell and may choose a new target
  // for that copy. », ou « … may copy this spell … » sans coût : le joueur ciblé ou le contrôleur de la cible (dernière information connue, 608.2h).
  if ((m = /^(?:then )?(?:that player or that permanent's controller|that (?:permanent|creature)'s controller|that player) may (.+)$/i.exec(s)) && result.targets.length > 0) {
    const COPIE = /^(?:they may )?copy ~ and may choose (?:a new target|new targets) for (?:that|the) copy$/i;
    const who = { controllerOf: result.targets.length - 1 };
    const suivante = sentences[sentences.indexOf(sentence) + 1]?.trim().replace(/\.$/, "") ?? "";
    if (COPIE.test(m[1]!)) {
      result.effects.push({ type: "copyThisSpell", who, newTargets: true });
      return true;
    }
    const mana = /^pay ((?:\{(?:\d+|[WUBRGC])\})+)$/i.exec(m[1]!)?.[1];
    const cost: ResolutionCost | null = mana ? { text: mana, mana }
      : /^sacrifice a land of their choice$/i.test(m[1]!) ? { text: "sacrifier un terrain", sacrifice: { filter: { types: ["land"], notTypes: [], controller: "you" }, count: 1 } }
      : /^discard a card$/i.test(m[1]!) ? { text: "défausser une carte", discard: { count: 1 } } : null;
    const suite = /^if the player does, (.+)$/i.exec(suivante);
    if (cost && suite && COPIE.test(suite[1]!)) {
      result.effects.push({ type: "mayPayCost", cost, who }, { type: "copyThisSpell", who, newTargets: true, ifPaid: true });
      followUps.push(/^if the player does, they may copy ~ and may choose a new target for that copy$/i);
      return true;
    }
  }
  // Sevinne's Reclamation : « If this spell was cast from a graveyard, you may copy this spell and may choose a new target for the copy. »
  if ((m = /^(if ~ was cast from a graveyard, )(you may )?copy ~(?: and (?:you )?may choose (?:a )?new targets? for the copy)?$/i.exec(s))) {
    result.effects.push({ type: "copyThisSpell", ...(m[1] ? { ifCastFromGraveyard: true } : {}), ...(m[2] ? { optional: true } : {}), ...(/new targets?/i.test(s) ? { newTargets: true } : {}) });
    return true;
  }
  // Stalking Leonin : « Exile target creature that's attacking you if it's controlled by the chosen player. »
  if ((m = /^exile (target creature that's attacking you) if it's controlled by the chosen player$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!.replace(/^target /i, ""));
    if (filter) {
      result.effects.push({ type: "exile", target: target({ label: permanentLabel(filter), permanent: filter }), ifSecretPlayer: true });
      return true;
    }
  }
  // Hot Pursuit : « Suspect target creature … As long as this enchantment remains on the battlefield, that creature is also goaded. »
  if (/^as long as ~ remains on the battlefield, that creature is also goaded$/i.test(s) && result.effects.at(-1)?.type === "suspect") {
    (result.effects.at(-1) as Extract<Effect, { type: "suspect" }>).goadWhileSource = true;
    return true;
  }
  // Gideon's Sacrifice : « Choose a creature or planeswalker you control. All damage that would be dealt this turn to you and permanents you control
  // is dealt to the chosen permanent instead. » (choix sans ciblage).
  const gideonNext = /^all damage that would be dealt this turn to you and permanents you control is dealt to the chosen permanent instead\s*\.?$/i;
  if ((m = /^choose an? (creature or planeswalker you control)$/i.exec(s)) && gideonNext.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter) {
      const t = target({ label: permanentLabel(filter), permanent: filter, choice: true });
      result.effects.push({ type: "redirectDamageTo", target: t, permanents: true });
      followUps.push(/^all damage that would be dealt this turn to you and permanents you control is dealt to the chosen permanent instead\s*$/i);
      return true;
    }
  }
  // Hunted by The Family : « Choose up to four target creatures you don't control. » (les cibles servent aux phrases suivantes).
  if ((m = new RegExp(`^choose up to ${NUM} target (.+)$`, "i").exec(s)) && typeof amount(m[1]!) === "number" && (amount(m[1]!) as number) >= 2 && (amount(m[1]!) as number) <= 5) {
    const filter = parsePermanentFilter(m[2]!);
    if (filter) {
      const first = result.targets.length;
      for (let i = 0; i < (amount(m[1]!) as number); i++) target({ label: permanentLabel(filter), permanent: filter, upTo: true, distinct: true });
      c.chosenGroup = Array.from({ length: (amount(m[1]!) as number) }, (_, i) => first + i);
      return true;
    }
  }
  let mx2: RegExpExecArray | null;
  // Archenemy (Feed the Machine, Surrender Your Thoughts, The Fate of the Flammable…) : « Target opponent chooses self or others. If that player
  // chooses self, A. If the player chooses others, B. » : l'adversaire ciblé choisit une branche ; « each of your other opponents » = les adversaires
  // sauf lui (`opponentsExcept`). Même brique que Combustible Gearhulk (choix à deux options, pas un choix scélérat).
  {
    const at = sentences.indexOf(sentence);
    const selfS = /^if (?:that|the) player chooses self, (.+?)\.?$/i.exec(sentences[at + 1]?.trim() ?? "");
    const othersS = /^if (?:that|the) player chooses others, (.+?)\.?$/i.exec(sentences[at + 2]?.trim() ?? "");
    if (/^target opponent chooses self or others$/i.test(s) && selfS && othersS) {
      const read = (t: string) => {
        const r = parseSpellEffects(`${t.charAt(0).toUpperCase()}${t.slice(1)}.`, cardName);
        return r.unknown.length === 0 ? r : null;
      };
      const self = read(selfS[1]!.replace(/\b(?:that|the) player\b/gi, "target opponent"));
      const others = read(othersS[1]!.replace(/\beach of your other opponents\b/gi, "each opponent"));
      if (self && others && self.targets.length === 1 && self.targets[0]!.player && self.targets[0]!.opponent && others.targets.length === 0) {
        const t = target({ label: "adversaire", player: true, opponent: true });
        const index = result.effects.length;
        const remapSelf = (e: Effect): Effect => JSON.parse(JSON.stringify(e), (k, v) => ((k === "target" || k === "ofPlayer") && v === 0 ? t : v));
        const remapOthers = (e: Effect): Effect => JSON.parse(JSON.stringify(e), (k, v) => ((k === "who" || k === "players") && v === "opponents" ? { opponentsExcept: t } : v));
        result.effects.push({ type: "villainousChoice", facing: { target: t }, labels: [selfS[1]!, othersS[1]!], notVillainous: true, selfOrOthers: true });
        for (const e of self.effects) result.effects.push({ ...remapSelf(e), villain: { index, option: 0 } });
        for (const e of others.effects) result.effects.push({ ...remapOthers(e), villain: { index, option: 1 } });
        followUps.push(/^if (?:that|the) player chooses self, /i, /^if (?:that|the) player chooses others, /i);
        return true;
      }
    }
  }
  // Combustible Gearhulk : « Target opponent may have you draw three cards. If the player doesn't, you mill three cards, then ~ deals damage
  // to that player equal to the total mana value of those cards. » : l'adversaire choisit l'une des deux branches (pas un choix scélérat).
  if ((m = /^(?:then )?target opponent may have you (.+)$/i.exec(s)) && (mx2 = /^if (?:the player|that player|they) (?:doesn't|don't), (.+?)\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? ""))) {
    const read = (t: string) => {
      const r = parseSpellEffects(`${t.charAt(0).toUpperCase()}${t.slice(1)}.`.replace(/^You (draw|mill|create|gain)\b/, (_, v: string) => v.charAt(0).toUpperCase() + v.slice(1)), cardName);
      return r.unknown.length === 0 && r.targets.length === 0 ? r.effects : null;
    };
    const yes = read(m[1]!);
    // « …, then ~ deals damage to that player … » : la suite (coupée en phrase) appartient à la même branche.
    const more = sentences[sentences.indexOf(sentence) + 2] ?? "";
    const tail = /\b(?:that player|those cards)\b/i.test(more) ? more.replace(/\.$/, "") : "";
    const noText = `${mx2[1]!}${tail ? `. ${tail}` : ""}`.replace(/\bthat player\b/gi, "~TARGET~").replace(/^(.*\bmill\b.*)\bthe total mana value of those cards\b/i, "$1the total mana value of the cards milled this way");
    const no = (() => {
      const r = parseSpellEffects(`${noText.charAt(0).toUpperCase()}${noText.slice(1)}.`.replace(/~TARGET~/g, "target opponent"), cardName);
      return r.unknown.length === 0 && r.targets.length <= 1 && r.targets.every((t) => t.player && t.opponent) ? r.effects : null;
    })();
    if (yes && no) {
      const t = target({ label: "adversaire", player: true, opponent: true });
      const index = result.effects.length;
      const remap = (e: Effect): Effect => JSON.parse(JSON.stringify(e), (k, v) => (k === "target" && v === 0 ? t : v));
      result.effects.push({ type: "villainousChoice", facing: { target: t }, labels: [`you ${m[1]!}`, `${mx2[1]!}${tail ? `, then ${tail}` : ""}`], notVillainous: true });
      for (const e of yes) result.effects.push({ ...e, villain: { index, option: 0 } });
      for (const e of no) result.effects.push({ ...remap(e), villain: { index, option: 1 } });
      followUps.push(new RegExp(`^${escapeRe(mx2[0].replace(/\.$/, ""))}$`, "i"));
      if (tail) followUps.push(new RegExp(`^${escapeRe(tail)}$`, "i"));
      return true;
    }
  }
  // « For each of them, that creature's controller faces a villainous choice — That creature becomes …, or you create a token that's a copy of it. » :
  // un choix par cible, fait par son contrôleur ; « that creature » / « it » = cette cible.
  if ((m = /^for each of them, that creature's controller faces a villainous choice — (.+)$/i.exec(s)) && c.chosenGroup.length > 0) {
    const asTarget = m[1]!.replace(/\bthat creature\b/gi, "target creature").replace(/\bcopy of it\b/gi, "copy of target creature");
    const cuts = [...asTarget.matchAll(/, or /gi)].map((x) => x.index!);
    const read = (t: string) => {
      const r = parseSpellEffects(`${t.charAt(0).toUpperCase()}${t.slice(1).replace(/^you create\b/i, "create")}.`, cardName);
      return r.unknown.length === 0 && r.targets.length === 1 && r.effects.length > 0 ? r.effects : null;
    };
    const split = cuts.map((at) => [read(asTarget.slice(0, at)), read(asTarget.slice(at + 5).replace(/^you create\b/i, "create"))] as const).find(([a, b]) => a && b);
    if (split) {
      const labels: [string, string] = [m[1]!.slice(0, cuts[0]), m[1]!.slice(cuts[0]! + 5)];
      const remap = (e: Effect, t: number): Effect => JSON.parse(JSON.stringify(e), (k, v) => (k === "target" && v === 0 ? t : v));
      for (const t of c.chosenGroup) {
        const index = result.effects.length;
        result.effects.push({ type: "villainousChoice", facing: { controllerOf: t }, labels });
        for (const [k, opt] of split.entries()) for (const e of opt!) result.effects.push({ ...remap(e, t), villain: { index, option: k } });
      }
      return true;
    }
  }
  return false;
}

/**
 * Fusion, attacher, suspension, révéler jusqu'à, devenir une copie
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : fusion, attacher ou détacher, marqueurs temps et suspension, « reveal cards until … », « becomes a copy of … », contrer tous les autres sorts.
 * Effets produits : `meld`, `attach`, `unattachSelf`, `attachAllEquipment`, `timeCountersExiled`, `sacrificeSelf`, `exileEventSpell`, `exileFromHandTime`, `revealUntil`, `othersBecomeCopy`, `secretNumberGuess`, `enterFromExileShuffleTurn`, `becomeCopy`, `counterAllSpells`.
 */
import { escapeRe, parsePermanentFilter, permanentLabel, playerTarget } from "../effects-filters.js";
import { parseCopyExcept } from "../effects-helpers.js";
import { graveyardLabel, parseGraveyardTarget } from "../effects-types.js";
import { parseSpellEffects } from "../effects.js";
import { NUMBER_WORDS } from "../text.js";
import type { Lecture } from "./contexte.js";
import { RE_METTRE_CETTE_CARTE_SUR_LE_CHAMP } from "../motifs-phrases.js";
import { parseStaticCondition } from "../statics.js";

/** Le reste des cartes révélées par « reveal cards … until … » (groupe 1 : la destination). */
const RE_RESTE_REVELE = "(?:the rest|all other cards revealed this way) (on the bottom of your library in a random order|into your graveyard)";

/** Fusion, attacher, suspension, révéler jusqu'à, devenir une copie : fusion, attacher ou détacher, marqueurs temps et suspension, « reveal cards until … », « becomes a copy of … », contrer tous les autres sorts. */
export function lireSuspensionRevelation(c: Lecture): boolean {
  const { cardName, result, target, sentences, followUps } = c;
  const { s } = c;
  const { sentence, prev } = c;
  let m: RegExpExecArray | null;
  // Fusion (701.42) : « If you both own and control ~ and a creature named Bruna, the Fading Light, exile them, then meld them into Brisela, Voice of Nightmares. »
  if ((m = /^if you both own and control ~ and (?:a|an) (creature|land|artifact) named (.+?), exile them, then meld them into (.+?)(?:\. it enters tapped and attacking)?$/i.exec(s))) {
    result.effects.push({ type: "meld", partner: m[2]!, partnerType: m[1]!.toLowerCase(), into: m[3]! });
    return true;
  }
  // Reconfigurer (702.151a) : « Attach this permanent to another target creature you control. » / « Unattach this permanent. »
  // Sidequest: Play Blitzball : « transform ~, then attach it to a creature you control » (créature choisie à la résolution, 608.2d).
  if (/^attach ~ to a creature you control$/i.test(s) || (/^(?:then )?attach it to a creature you control$/i.test(s) && result.effects.at(-1)?.type === "transformSelf")) {
    result.effects.push({ type: "attachFoundToChosen", soi: true });
    return true;
  }
  // Detainment Spell : « Attach this Aura to target creature » ; Kjeldoran Pride : « … other than enchanted creature ».
  if ((m = /^attach (?:~|this aura) to target ((?:creature|land|permanent|artifact)(?: you control)?(?: other than enchanted creature)?)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter) {
      result.effects.push({ type: "attach", target: target({ label: permanentLabel(filter), permanent: filter }) });
      return true;
    }
  }
  if (/^attach ~ to another target creature you control$/i.test(s)) {
    const filter = { types: ["creature"], notTypes: [], controller: "you" as const };
    result.effects.push({ type: "attach", target: target({ label: "autre créature que vous contrôlez", permanent: filter, another: true }) });
    return true;
  }
  // Thieving Skydiver : « attach it to ~ » (l'Équipement visé juste avant, sous condition « If that artifact is an Equipment »).
  if (/^attach it to ~$/i.test(s) && c.pendingTargetIs?.cond.cardType === "equipment") {
    result.effects.push({ type: "attachTargetToSelf", target: c.pendingTargetIs.cond.target });
    return true;
  }
  // Brass Squire : « Attach target Equipment you control to target creature you control. » ; Kazuul's Toll Collector : « … to this creature ».
  if (/^attach target equipment you control to (?:~|this creature)$/i.test(s)) {
    const e = target({ label: "Équipement que vous contrôlez", permanent: { types: ["artifact"], notTypes: [], controller: "you", subtype: "Equipment" } });
    result.effects.push({ type: "attachTargetToSelf", target: e });
    return true;
  }
  // Cloud, Ex-SOLDIER : « When Cloud enters, attach up to one target Equipment you control to it. »
  // Shagrat, Amy Rose : « attach up to one target Equipment to it / her » (de n'importe quel joueur ; son contrôleur ne change pas, 301.5d).
  const attache = /^attach up to one target equipment( you control)? to (?:~|it|him|her|this creature)$/i.exec(s);
  if (attache) {
    const e = target({ label: attache[1] ? "Équipement que vous contrôlez" : "Équipement", permanent: { types: ["artifact"], notTypes: [], ...(attache[1] ? { controller: "you" as const } : {}), subtype: "Equipment" }, upTo: true });
    result.effects.push({ type: "attachTargetToSelf", target: e });
    return true;
  }
  if (/^attach target equipment you control to target creature you control$/i.test(s)) {
    const e = target({ label: "Équipement que vous contrôlez", permanent: { types: ["artifact"], notTypes: [], controller: "you", subtype: "Equipment" } });
    const to = target({ label: "créature que vous contrôlez", permanent: { types: ["creature"], notTypes: [], controller: "you" } });
    result.effects.push({ type: "attachTargetTo", target: e, to });
    return true;
  }
  // Ardenn, Intrepid Archaeologist.
  if (/^(?:you may )?attach any number of auras and equipment you control to target permanent or player$/i.test(s)) {
    const to = target({ label: "permanent ou joueur", permanent: { types: [], notTypes: [] }, player: true });
    result.effects.push({ type: "attachAnyNumber", to });
    return true;
  }
  // Tiana, Ship's Caretaker…, « At the beginning of combat on your turn, you may attach any number of Equipment you control to target creature you control. », « … Auras and Equipment you control to it ».
  if ((m = /^(?:you may )?attach any number of (auras and equipment|equipment|auras) you control to (target creature you control|it|~)$/i.exec(s)) && (m[2]!.startsWith("target") || (c.index === 0 && result.targets.length === 0))) {
    const kinds = /^auras and/i.test(m[1]!) ? undefined : [/^aura/i.test(m[1]!) ? ("Aura" as const) : ("Equipment" as const)];
    if (m[2]!.startsWith("target")) {
      const to = target({ label: "créature que vous contrôlez", permanent: { types: ["creature"], notTypes: [], controller: "you" } });
      result.effects.push({ type: "attachAnyNumber", to, ...(kinds ? { kinds } : {}) });
    } else result.effects.push({ type: "attachAnyNumber", toSelf: true, ...(kinds ? { kinds } : {}) });
    return true;
  }
  // Akiri, Fearless Voyager.
  if (/^(?:you may )?unattach an equipment from a creature you control$/i.test(s)) {
    result.effects.push({ type: "unattachChosenEquipment" });
    return true;
  }
  if (/^if you do, tap that creature and it gains indestructible until end of turn$/i.test(s) && prev?.type === "unattachChosenEquipment") return true;
  if (/^unattach ~$/i.test(s)) {
    result.effects.push({ type: "unattachSelf" });
    return true;
  }
  if (/^attach any number of equipment you control to it$/i.test(s) && result.targets.length > 0 && result.targets[result.targets.length - 1]!.choice) {
    result.effects.push({ type: "attachAllEquipment", target: result.targets.length - 1 });
    return true;
  }
  // Artificer Class : « Reveal cards from the top of your library until you reveal an artifact card. »
  // Ecstatic Beauty, The Parting of the Ways : des marqueurs de temps sur les cartes exilées par l'effet précédent.
  if ((m = /^put (\w+) time counters on each of those cards that has suspend$/i.exec(s)) && (prev?.type === "exileTop" || (prev?.type === "playExiledThisTurn" && result.effects.at(-2)?.type === "exileTop"))) {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
    if (Number.isFinite(n)) {
      result.effects.push({ type: "timeCountersExiled", count: n, onlySuspend: true });
      return true;
    }
  }
  if (/^for each nonland card exiled this way, put a number of time counters on that card equal to its mana value$/i.test(s) && prev?.type === "exileTop") {
    result.effects.push({ type: "timeCountersExiled", count: "mv", nonland: true });
    return true;
  }
  if (/^if it doesn't have suspend, it gains suspend$/i.test(s) && (prev?.type === "timeCountersExiled" || prev?.type === "exileFromHandTime")) {
    prev.gainSuspend = true;
    return true;
  }
  // Aether Storm, Lethal Vapors : « Destroy ~. » (la source de la capacité).
  if (/^destroy ~$/i.test(s)) {
    result.effects.push({ type: "destroySelf" });
    return true;
  }
  // RMS Titanic : « sacrifice it and create that many Treasure tokens » (« it » : la source, aucune cible ni effet avant).
  if ((m = /^sacrifice it and (.+)$/i.exec(s)) && result.targets.length === 0 && result.effects.length === 0) {
    const rest = parseSpellEffects(m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1), cardName);
    if (rest.unknown.length === 0 && rest.targets.length === 0 && rest.effects.length > 0) {
      result.effects.push({ type: "sacrificeSelf" }, ...rest.effects);
      return true;
    }
  }
  // Rory Williams (capacité de lancement) : « exile it with three time counters on it. It gains suspend. »
  if ((m = /^exile it with (\w+) time counters on it$/i.exec(s)) && result.targets.length === 0 && result.effects.length === 0 && cardName === "~") {
    const n = NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
    if (Number.isFinite(n)) {
      result.effects.push({ type: "exileEventSpell", timeCounters: n });
      return true;
    }
  }
  // Taigam, Master Opportunist : « copy it, then exile the spell you cast with four time counters on it. If it doesn't have suspend, it gains suspend. »
  if ((m = /^(?:then )?exile the spell you cast with (\w+) time counters on it$/i.exec(s)) && Number.isFinite(NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10))) {
    result.effects.push({ type: "exileEventSpell", timeCounters: NUMBER_WORDS[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10) });
    return true;
  }
  if (/^(?:it|if it doesn't have suspend, it) gains suspend$/i.test(s) && prev?.type === "exileEventSpell") {
    prev.gainSuspend = true;
    return true;
  }
  // The Wedding of River Song, The Eleventh Doctor : exiler une carte de sa main avec autant de marqueurs de temps que sa valeur de mana.
  if ((m = /^(?:then )?(?:you may )?exile an? (nonland )?card from your hand with a number of time counters on it equal to its mana value$/i.exec(s))) {
    result.effects.push({ type: "exileFromHandTime", who: "you", ...(m[1] ? { nonland: true } : {}) });
    return true;
  }
  if (/^then target opponent does the same$/i.test(s) && prev?.type === "exileFromHandTime" && prev.who === "you") {
    result.effects.push({ ...prev, who: { target: target(playerTarget("opponent")) } });
    return true;
  }
  if (/^cards exiled this way that don't have suspend gain suspend$/i.test(s) && prev?.type === "exileFromHandTime") {
    for (const e of result.effects) if (e.type === "exileFromHandTime") e.gainSuspend = true;
    return true;
  }
  // No Secret Is Hidden from Me : « Exile cards from the top of your library until you exile a nonland card. You may cast that card without
  // paying its mana cost. Then if you control six or more lands, repeat this process once. » (les cartes non lancées restent exilées).
  if (/^exile cards from the top of your library until you exile a nonland card$/i.test(s)) {
    const at = sentences.indexOf(sentence);
    const cast = /^you may cast that card without paying its mana cost\.?$/i.test(sentences[at + 1]?.trim() ?? "");
    const again = /^then if (.+), repeat this process once\.?$/i.exec(sentences[at + 2]?.trim() ?? "");
    const repeatIf = again ? parseStaticCondition(again[1]!) : undefined;
    if (cast && repeatIf) {
      result.effects.push({ type: "exileUntil", who: "you", types: [], castFree: true, repeatIf });
      followUps.push(/^you may cast that card without paying its mana cost$/i, /^then if .+, repeat this process once$/i);
      return true;
    }
  }
  // The Tenth Doctor : « Exile cards from the top of your library until you exile a nonland card » (les autres restent exilées) ;
  // Sibylline Soothsayer : « … until you reveal a nonland card with mana value 3 or greater » ; The Day of the Doctor : « … a legendary card ».
  if ((m = /^(?:(they|that player) )?(reveal|exile)s? cards from the top of (your|their) library until (?:you|they) (?:reveal|exile) an? (non)?((?:artifact|creature|land|enchantment|planeswalker|instant|sorcery|legendary)(?: or (?:artifact|creature|land|enchantment|planeswalker|instant|sorcery))?) card(?: with mana value (\d+) or greater)?$/i.exec(s)) && !m[1] === (m[3]!.toLowerCase() === "your") && !(m[4] && / or /i.test(m[5]!))) {
    const exile = m[2]!.toLowerCase() === "exile";
    // Esika, God of the Tree : « until you reveal a creature or planeswalker card » (l'un ou l'autre type).
    result.effects.push({ type: "revealUntil", types: m[5]!.toLowerCase().split(" or "), ...(m[4] ? { not: true } : {}), to: exile ? "exile" : "hand", ...(exile ? { restExile: true } : {}), ...(m[6] ? { minMv: parseInt(m[6], 10) } : {}), ...(m[1] ? { libraryOf: "event" as const } : {}) });
    return true;
  }
  // Nissa, Resurgent Animist : « reveal cards from the top of your library until you reveal an Elf or Elemental card » (l'un ou l'autre sous-type).
  if ((m = /^reveal cards from the top of your library until you reveal an? ([A-Z][a-z]+(?: or [A-Z][a-z]+)+) card$/.exec(s.charAt(0).toLowerCase() + s.slice(1))) && !/^(?:Artifact|Creature|Land|Enchantment|Planeswalker|Instant|Sorcery|Legendary|Battle)\b/.test(m[1]!)) {
    result.effects.push({ type: "revealUntil", types: [], anyOf: { subtypes: m[1]!.split(" or ") }, to: "hand" });
    return true;
  }
  // Time Lord Regeneration : « … until you reveal a Time Lord creature card » ; Gallifrey Council… : « a Doctor card » ;
  // An Unearthly Child : « … until you reveal a Doctor card, a card with doctor's companion, or a Vehicle card ».
  if ((m = /^reveal cards from the top of your library until you reveal (an? (?:Time Lord|[A-Z][a-z]+)(?: (?:creature|artifact|enchantment))? card(?:(?:,| or|, or) an? (?:card with [a-z' ]+?|(?:Time Lord|[A-Z][a-z]+) card))*)$/.exec(s.charAt(0).toLowerCase() + s.slice(1)))) {
    const parts = m[1]!.split(/, or |, | or /).map((p) => p.replace(/^an? /, "").trim());
    const subtypes: string[] = [];
    let keyword: string | undefined;
    let types: string[] = [];
    let ok = true;
    for (const p of parts) {
      let pm: RegExpExecArray | null;
      if ((pm = /^card with ([a-z' ]+)$/.exec(p))) keyword = pm[1]!;
      else if ((pm = /^(Time Lord|[A-Z][a-z]+)(?: (creature|artifact|enchantment))? card$/.exec(p)) && !/^(Artifact|Creature|Land|Enchantment|Planeswalker|Instant|Sorcery|Legendary|Battle)$/.test(pm[1]!)) {
        subtypes.push(pm[1]!);
        if (pm[2]) types = [pm[2]];
      } else ok = false;
    }
    if (ok && subtypes.length > 0) {
      const union = parts.length > 1;
      result.effects.push(union ? { type: "revealUntil", types: [], anyOf: { subtypes, ...(keyword ? { keyword } : {}) }, to: "hand" } : { type: "revealUntil", types, subtype: subtypes[0]!, to: "hand" });
      return true;
    }
  }
  // Plargg, Dean of Chaos : « Reveal cards from the top of your library until you reveal a nonlegendary, nonland card with mana value 3 or less.
  // You may cast that card without paying its mana cost. Put all revealed cards not cast this way on the bottom of your library in a random order. »
  if ((m = /^reveal cards from the top of your library until you reveal an? ((?:non[a-z]+, )*non[a-z]+) card with mana value (\d+) or less$/i.exec(s)) && /^you may cast that card without paying its mana cost\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "") && /^put all revealed cards not cast this way on the bottom of your library in a random order\.?$/i.test(sentences[sentences.indexOf(sentence) + 2] ?? "")) {
    result.effects.push({ type: "revealUntil", types: [], notTypes: m[1]!.split(/,\s*/).map((w) => w.slice(3).toLowerCase()), maxMv: parseInt(m[2]!, 10), to: "cast" });
    followUps.push(/^you may cast that card without paying its mana cost$/i, /^put all revealed cards not cast this way on the bottom of your library in a random order$/i);
    return true;
  }
  if (prev?.type === "revealUntil" && (m = /^(?:put (\w+) time counters on it|exile that card with (\w+) time counters on it)$/i.exec(s))) {
    const n = NUMBER_WORDS[(m[1] ?? m[2])!.toLowerCase()] ?? parseInt((m[1] ?? m[2])!, 10);
    if (Number.isFinite(n) && (m[2] || prev.to === "exile")) {
      prev.to = "exile";
      prev.timeCounters = n;
      return true;
    }
  }
  if (prev?.type === "revealUntil" && prev.to === "exile" && /^if it doesn't have suspend, it gains suspend$/i.test(s)) {
    prev.gainSuspend = true;
    return true;
  }
  if (prev?.type === "revealUntil" && /^put the rest of (?:the revealed cards|those exiled cards) on the bottom of your library in a random order$/i.test(s)) {
    delete prev.restExile;
    return true;
  }
  // « Put the rest on the bottom of your library in a random order. » / « Put all other cards revealed this way into your graveyard. » (phrase à part).
  if (prev?.type === "revealUntil" && (m = new RegExp(`^(?:then )?put ${RE_RESTE_REVELE}$`, "i").exec(s))) {
    delete prev.restExile;
    if (/graveyard/i.test(m[1]!)) prev.restGraveyard = true;
    return true;
  }
  if (prev?.type === "revealUntil" && prev.to === "exile" && /^you may play that card for as long as (?:~|this saga) remains on the battlefield$/i.test(s)) {
    prev.playWhileSource = true;
    return true;
  }
  // Aspiring Champion : « Put that card onto the battlefield, then shuffle the rest into your library. »
  if (RE_METTRE_CETTE_CARTE_SUR_LE_CHAMP.test(s) && prev?.type === "revealUntil" && /^shuffle the rest into your library\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    prev.to = "battlefield";
    prev.shuffleRest = true;
    followUps.push(/^shuffle the rest into your library$/i);
    return true;
  }
  // Wild Magic Surge : « Its controller reveals cards from the top of their library until they reveal a permanent card that shares a card type with that permanent.
  // They put that card onto the battlefield and the rest on the bottom of their library in a random order. »
  if (
    /^its controller reveals cards from the top of their library until they reveal a permanent card that shares a card type with that permanent$/i.test(s) &&
    /^they put that card onto the battlefield and the rest on the bottom of their library in a random order\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "") &&
    (prev?.type === "destroy" || prev?.type === "exile")
  ) {
    result.effects.push({ type: "revealUntil", types: [], to: "battlefield", sharesTypeWith: prev.target, libraryOf: { controllerOf: prev.target } });
    followUps.push(/^they put that card onto the battlefield and the rest on the bottom of their library in a random order$/i);
    return true;
  }
  // Suite de « reveal cards … until … » : où va la carte trouvée (« tapped », « tapped and attacking », 508.4), puis le reste
  // (« the rest on the bottom … », « the rest into your graveyard », « all other cards revealed this way into your graveyard »).
  // Songbirds' Blessing : « You may put that card onto the battlefield. If you don't, put it into your hand. » (choix du joueur).
  if (prev?.type === "revealUntil" && !prev.count && (m = new RegExp(`^(you may )?put (?:that card|it) (into your hand|onto the battlefield|into your graveyard)( tapped)?( and attacking)?(?:,? (?:and|then) (?:put )?${RE_RESTE_REVELE})?$`, "i").exec(s))) {
    const mayElse = m[1] ? /^if you don't, put it into your hand\.?$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "") : false;
    if (!m[1] || (mayElse && /battlefield/i.test(m[2]!))) {
      prev.to = /hand/i.test(m[2]!) ? "hand" : /graveyard/i.test(m[2]!) ? "graveyard" : "battlefield";
      if (m[3]) prev.tapped = true;
      if (m[4]) prev.attacking = true;
      if (mayElse) {
        prev.optional = true;
        followUps.push(/^if you don't, put it into your hand$/i);
      }
      if (m[5] && /graveyard/i.test(m[5])) {
        delete prev.restExile;
        prev.restGraveyard = true;
      }
      return true;
    }
  }
  // Curse of Unbinding : « Put that card onto the battlefield under your control. That player puts the rest of the revealed cards into their graveyard. »
  if (prev?.type === "revealUntil" && /^put that card onto the battlefield under your control$/i.test(s)) {
    prev.to = "battlefield";
    prev.takeControl = true;
    return true;
  }
  if (prev?.type === "revealUntil" && /^(?:that player|they) puts? the rest of the revealed cards into their graveyard$/i.test(s)) {
    delete prev.restExile;
    prev.restGraveyard = true;
    return true;
  }
  // Brudiclad, Telchor Engineer : « Then you may choose a token you control. If you do, each other token you control becomes a copy of that token. »
  let mb: RegExpExecArray | null;
  if ((m = /^(?:then )?you may choose an? (.+?)$/i.exec(s)) && (mb = /^if you do, each other (.+?) becomes a copy of that (\w+)\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? ""))) {
    const chosen = parsePermanentFilter(m[1]!);
    const others = parsePermanentFilter(mb[1]!);
    if (chosen && others) {
      result.effects.push({ type: "othersBecomeCopy", target: -1, chosen, others, duration: "forever" });
      followUps.push(new RegExp(`^${escapeRe(mb[0].replace(/\.$/, ""))}$`, "i"));
      return true;
    }
  }
  if ((m = /^each other creature becomes a copy of that creature until end of turn(?:, except (.+))?$/i.exec(s)) && result.targets.length > 0 && result.targets.at(-1)!.permanent) {
    const except = m[1] ? parseCopyExcept(m[1]) : undefined;
    if (except !== null) {
      result.effects.push({ type: "othersBecomeCopy", target: result.targets.length - 1, ...(except ? { except } : {}) });
      return true;
    }
  }
  // The Toymaker's Trap : nombre secret, deviné par un adversaire.
  if ((m = /^secretly choose a number between 1 and (\d+) that hasn't been chosen$/i.exec(s))) {
    const rest = sentences.slice(sentences.indexOf(sentence) + 1, sentences.indexOf(sentence) + 5).map((x) => x.trim()).join(" ");
    if (/^If you do, an opponent guesses which number you chose,? (?:then )?you reveal the number you chose\. If they guessed wrong, they lose life equal to the number they guessed and you draw a card\. If they guessed right, sacrifice (?:~|this enchantment)\.?$/i.test(rest)) {
      result.effects.push({ type: "secretNumberGuess", max: parseInt(m[1]!, 10) });
      followUps.push(/^if you do, an opponent guesses which number you chose/i, /^(?:then )?you reveal the number you chose$/i, /^if they guessed wrong, they lose life equal to the number they guessed and you draw a card$/i, /^if they guessed right, sacrifice /i);
      return true;
    }
  }
  // Don't Blink : remplacement jusqu'à la fin du tour (614.1a).
  if (/^until end of turn, if one or more creatures would enter from exile or after being cast from exile, their owners shuffle them into their libraries instead$/i.test(s)) {
    result.effects.push({ type: "enterFromExileShuffleTurn" });
    return true;
  }
  // Zygon Infiltrator : « This creature becomes a copy of that creature for as long as that creature remains tapped. »
  if (/^~ becomes a copy of (?:that creature|it) for as long as (?:that creature|it) remains tapped$/i.test(s) && result.targets.at(-1)?.permanent) {
    result.effects.push({ type: "becomeCopy", target: result.targets.length - 1, whileTapped: true });
    return true;
  }
  // Likeness Looter : « This creature becomes a copy of target creature card in your graveyard with mana value X, except it has flying and this ability. »
  // (707.2 : les valeurs copiables de la carte, prises dans le cimetière ; la copie dure tant que la source reste sur le champ de bataille.)
  // Shifting Woodland : « This land becomes a copy of target permanent card in your graveyard until end of turn. » (la copie cesse au nettoyage, 514.2).
  if ((m = /^(until end of turn, )?~ becomes a copy of (target .+? card)( with mana value X)? (?:in|from) your graveyard( with mana value X)?( until end of turn)?(?:, except (.+))?$/i.exec(s))) {
    const filter = parseGraveyardTarget(`${m[2]!}${m[3] ?? m[4] ?? ""} in your graveyard`);
    const except = m[6] ? parseCopyExcept(m[6]) : undefined;
    if (filter && except !== null) {
      const t = target({ label: graveyardLabel(filter), graveyard: filter });
      result.effects.push({ type: "becomeCopy", target: t, ...(except ? { except } : {}), ...(!m[1] && !m[5] ? { duration: "forever" as const } : {}) });
      return true;
    }
  }
  // Dimir Doppelganger, Kimahri : « ~ becomes a copy of that card / that creature, except it has this ability » : la cible choisie plus tôt dans le texte (carte exilée ou créature).
  // Unstable Shapeshifter, Cemetery Puca, Sarkhan, Lazav : sans cible plus tôt, « that creature / that card / it » est l'objet de l'événement qui a déclenché la capacité.
  // Kimahri, Deepfathom Echo : « Then you may have ~ become … » (choix du joueur à la résolution) ; Tilonalli's Skinshifter : « it becomes … » (la source, sans cible avant).
  const SUJET_COPIE = "(?:then )?(?<tete>until end of turn, |until your next turn, )?(?<may>you may have )?(?<sujet>~|it) (?:becomes?|become) a copy of ";
  if ((m = new RegExp(`^${SUJET_COPIE}(?:that (?:creature|card|permanent)|it)(?<fin> until end of turn| until your next turn)?(?:, except (?<except>.+))?$`, "i").exec(s)) && (m.groups!.sujet === "~" || result.targets.length === 0)) {
    const { tete, may, fin, except: ex } = m.groups!;
    const prochain = /next/i.test(`${tete ?? ""}${fin ?? ""}`);
    const except = ex ? parseCopyExcept(ex) : undefined;
    const precedente = result.targets.at(-1);
    if (except !== null && (!precedente || precedente.permanent || precedente.graveyard) && (m.groups!.sujet === "~" || !precedente)) {
      result.effects.push({ type: "becomeCopy", ...(precedente ? { target: result.targets.length - 1 } : { deEvenement: true }), ...(may ? { optional: true as const } : {}), ...(except ? { except } : {}), ...(!tete && !fin ? { duration: "forever" as const } : prochain ? { duration: "untilYourNextTurn" as const } : {}) });
      return true;
    }
  }
  // Mirage Mirror : « ~ becomes a copy of target artifact, creature, enchantment, or land until end of turn. »
  // Mindlink Mech : « until end of turn, ~ becomes a copy of target nonlegendary creature that crewed it this turn, except it's 4/3, … ».
  // Aurora Shifter : « this creature becomes a copy of another target creature you control, except it has this ability and "…" ».
  // Volrath, the Shapestealer, Crystalline Resonance : « until your next turn » (611.2b).
  // Muddle, Hulkling, Irma : « up to one (other) target creature you control » (la copie n'a pas lieu sans cible).
  if ((m = new RegExp(`^${SUJET_COPIE}(?<haut>up to one )?(?:(?<autre>another|other) )?target (?<filtre>.+?)(?<crewed> that crewed it this turn)?(?<fin> until end of turn| until your next turn)?(?:, except (?<except>.+))?$`, "i").exec(s)) && (m.groups!.sujet === "~" || result.targets.length === 0)) {
    const { tete, may, fin, except: ex, haut, autre, filtre, crewed } = m.groups!;
    const prochain = /next/i.test(`${tete ?? ""}${fin ?? ""}`);
    const filter = parsePermanentFilter(filtre!);
    const except = ex ? parseCopyExcept(ex) : undefined;
    if (filter && except !== null) {
      const t = target({ label: permanentLabel(filter), permanent: filter, ...(crewed ? { crewedIt: true } : {}), ...(autre ? { another: true } : {}), ...(haut ? { upTo: true } : {}) });
      result.effects.push({ type: "becomeCopy", target: t, ...(may ? { optional: true as const } : {}), ...(except ? { except } : {}), ...(!tete && !fin ? { duration: "forever" as const } : prochain ? { duration: "untilYourNextTurn" as const } : {}) });
      return true;
    }
  }
  // Saheeli, Sublime Artificer : « Target artifact you control becomes a copy of another target artifact or creature you control until end of turn, except … »
  // Shapesharer : « Target Shapeshifter becomes a copy of target creature until your next turn. »
  if ((m = /^target (.+?) becomes a copy of target (.+?) until your next turn$/i.exec(s)) && parsePermanentFilter(m[1]!) && parsePermanentFilter(m[2]!)) {
    const a = parsePermanentFilter(m[1]!)!;
    const b = parsePermanentFilter(m[2]!)!;
    const who = target({ label: permanentLabel(a), permanent: a });
    result.effects.push({ type: "becomeCopy", target: target({ label: permanentLabel(b), permanent: b }), who, duration: "untilYourNextTurn" });
    return true;
  }
  if ((m = /^target (.+?) becomes a copy of another target (.+?) until end of turn(?:, except (.+))?$/i.exec(s)) && parsePermanentFilter(m[1]!) && parsePermanentFilter(m[2]!)) {
    const except = m[3] ? parseCopyExcept(m[3]) : undefined;
    if (except !== null) {
      const a = parsePermanentFilter(m[1]!)!;
      const b = parsePermanentFilter(m[2]!)!;
      const who = target({ label: permanentLabel(a), permanent: a, distinct: true });
      const t = target({ label: permanentLabel(b), permanent: b, distinct: true });
      result.effects.push({ type: "becomeCopy", target: t, who, ...(except ? { except } : {}) });
      return true;
    }
  }
  // Reverse the Polarity : « Counter all other spells. »
  if (/^counter all other spells$/i.test(s)) {
    result.effects.push({ type: "counterAllSpells" });
    return true;
  }
  return false;
}

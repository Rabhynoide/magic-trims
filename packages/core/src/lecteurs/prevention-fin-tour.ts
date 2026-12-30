/**
 * Bibliothèque, prévention, effets retardés de fin de tour, choix de chaque joueur
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : mettre dans la bibliothèque, prévention des blessures, réanimation temporaire, « at the beginning of the next end step », interdictions d'attaque, sacrifices au choix de chaque joueur.
 * Effets produits : `permanentToLibrary`, `groupToLibraryChoice`, `shuffleIntoLibrary`, `approach`, `redirectDamage`, `preventDamage`, `sacrificeSharedReturn`, `returnSelfToBattlefield`, `delayedAtEnd`, `exileTargets`, `eachPutCounter`, `drawUpTo`, `banAttackThisWay`, `cantAttackYouWhileCounter`, `attackerDoesSame`, `sacrificeKeep`, `forceAttackSelf`, `extraLoyaltyEach`, `searchEachExile`, `keepOnePerPlayer`, `counterSelf`.
 */
import { counterLabel } from "../counters.js";
import { quantityOf } from "../effects-variable.js";
import { parseDamageRedirect, type RedirectBy, type RedirectDest, type RedirectVictims } from "../damage-redirect.js";
import { amount, parsePermanentFilter, permanentLabel, playerTarget } from "../effects-filters.js";
import { counterKind, damageTarget } from "../effects-helpers.js";
import { type Effect, graveyardLabel, parseGraveyardTarget } from "../effects-types.js";
import { NUMBER_WORDS, NUM } from "../text.js";
import { parseSpellEffects } from "../effects.js";
import type { Lecture } from "./contexte.js";
import { parseKeepGroups } from "./outils.js";
import { RE_SACRIFIER_AU_PROCHAIN_ENTRETIEN_FIN } from "../motifs-phrases.js";

/** Bibliothèque, prévention, effets retardés de fin de tour, choix de chaque joueur : mettre dans la bibliothèque, prévention des blessures, réanimation temporaire, « at the beginning of the next end step », interdictions d'attaque, sacrifices au choix de chaque joueur. */
export function lirePreventionFinTour(c: Lecture): boolean {
  const { result, target, preventRecipient, preventSource, parsePrevention, parsePreventionByTarget, sentences, followUps } = c;
  let { s } = c;
  const { sentence, prev } = c;
  let m: RegExpExecArray | null;
  // Bumi, Unleashed : « After this phase, there is an additional combat phase. Only land creatures can attack during that combat phase. »
  if ((m = /^only ((?:[a-z]+ )+)creatures can attack during that combat phase$/i.exec(s))) {
    const last = result.effects.at(-1);
    const types = m[1]!.trim().split(/\s+/).map((t) => t.toLowerCase());
    if (last?.type === "extraPhases" && last.phases.includes("combat") && types.every((t) => ["land", "artifact", "enchantment", "legendary", "nonland"].includes(t) && !t.startsWith("non"))) {
      last.onlyAttackers = types;
      return true;
    }
  }
  // Illusionist's Gambit : « Remove all attacking creatures from combat and untap them. … Each of those creatures attacks that combat if able. They can't attack you or planeswalkers you control that combat. »
  if ((m = /^remove all (attacking .+?) from combat( and untap them)?$/i.exec(s))) {
    const groupe = parsePermanentFilter(m[1]!);
    if (groupe) {
      result.effects.push({ type: "removeFromCombat", groupe, ...(m[2] ? { degage: true as const } : {}) });
      return true;
    }
  }
  {
    const last = result.effects.at(-1);
    if (last?.type === "extraPhases" && last.phases.includes("combat") && result.effects.some((e) => e.type === "removeFromCombat" && e.groupe)) {
      if (!last.obligees && /^each of those creatures attacks that combat if able$/i.test(s)) {
        last.obligees = {};
        return true;
      }
      if (last.obligees && /^they can't attack you or planeswalkers you control that combat$/i.test(s)) {
        last.obligees.epargne = true;
        return true;
      }
    }
  }
  // Last Night Together : « Only the chosen creatures can attack during that combat phase. » (le groupe d'un « Choose two target creatures »).
  if (/^only the chosen creatures can attack during that combat phase$/i.test(s) && c.chosenGroup.length > 1 && c.chosenGroup.at(-1) === result.targets.length - 1) {
    const last = result.effects.at(-1);
    if (last?.type === "extraPhases" && last.phases.includes("combat")) {
      last.onlyTargetsFrom = c.chosenGroup[0]!;
      return true;
    }
  }
  // Selective Obliteration : « Each player chooses a color. Then exile each permanent unless it's colorless or it's only the color its controller chose. »
  if (/^each player chooses a color$/i.test(s) && /^then exile each permanent unless it's colorless or it's only the color its controller chose$/i.test((sentences[sentences.indexOf(sentence) + 1] ?? "").replace(/\.$/, ""))) {
    result.effects.push({ type: "chooseColorExileOthers" });
    followUps.push(/^then exile each permanent unless it's colorless or it's only the color its controller chose$/i);
    return true;
  }
  // All Is Dust : « Each player sacrifices all permanents they control that are one or more colors. » ; « Sacrifice all creatures you control. »
  if ((m = /^(?:(each player|each opponent) sacrifices?|sacrifice) all (.+?) (?:they|you) control((?: that (?:are|is|'s) .+)?)$/i.exec(s)) && !c.keepAll && !c.keepOne) {
    const filter = parsePermanentFilter(`${m[2]!} you control${m[3] ?? ""}`);
    if (filter) {
      result.effects.push({ type: "sacrificeAll", who: /^each player/i.test(m[1] ?? "") ? "all" : /^each opponent/i.test(m[1] ?? "") ? "opponents" : "you", filter });
      return true;
    }
  }
  // Talon Gates of Madara : « Put ~ from your hand onto the battlefield. »
  if (/^put (?:~|this card) onto the battlefield from the command zone$/i.test(s)) {
    result.effects.push({ type: "putSelfFromHand", from: "command" });
    return true;
  }
  if (/^put (?:~|this card) from your hand onto the battlefield$/i.test(s)) {
    result.effects.push({ type: "putSelfFromHand" });
    return true;
  }
  // Condemn : « Put target attacking creature on the bottom of its owner's library. » ; Griptide : « Put target creature on top of its owner's library. »
  if ((m = /^put (up to one )?target (.+?) on (?:the )?(top|bottom) of its owner's library$/i.exec(s))) {
    const filter = parsePermanentFilter(m[2]!);
    if (filter) {
      result.effects.push({ type: "permanentToLibrary", target: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}) }), position: m[3]!.toLowerCase() as "top" | "bottom" });
      return true;
    }
  }
  // Aetherspouts : « For each attacking creature, its owner puts it on their choice of the top or bottom of their library. »
  if (/^its owner puts it on their choice of the top or bottom of their library$/i.test(s) && result.targets.at(-1)?.permanent) {
    result.effects.push({ type: "groupToLibraryChoice", target: result.targets.length - 1 });
    return true;
  }
  if ((m = /^for each (.+?), its owner puts it on their choice of the top or bottom of their library$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter) {
      result.effects.push({ type: "groupToLibraryChoice", filter });
      return true;
    }
  }
  // Comet, Stellar Pup : « [+2] » / « [−1] » (la loyauté change comme pour une capacité de loyauté), « [+1], and you may activate ~'s loyalty ability two more times this turn ».
  if ((m = /^\[([+−-])(\d+)\](?:,? and you may activate ~'s loyalty ability (a|an|one|two|three) more times? this turn)?$/i.exec(s))) {
    result.effects.push({ type: "counterSelf", kind: "loyalty", count: (m[1] === "+" ? 1 : -1) * parseInt(m[2]!, 10) });
    if (m[3]) result.effects.push({ type: "extraLoyaltySelf", count: { a: 1, an: 1, one: 1, two: 2, three: 3 }[m[3].toLowerCase() as "a"] });
    return true;
  }
  // Comet, Stellar Pup : « ~ deals damage equal to the number of loyalty counters on him to a creature or player » (le lanceur choisit à la résolution).
  if (/^~ deals damage equal to the number of loyalty counters on (?:him|her|it|~) to a creature or player$/i.test(s)) {
    result.effects.push({ type: "selfCounterDamageChoice", kind: "loyalty" });
    return true;
  }
  // Commit : « Put target spell or nonland permanent into its owner's library second from the top. » (un sort sur la pile ou un permanent : la cible dit la zone).
  if ((m = /^put target spell or (.+?) into its owner's library (second|third|fourth|fifth) from the top$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    const filter = parsePermanentFilter(m[1]!)!;
    if (Object.keys(filter).some((k) => k !== "types" && k !== "notTypes")) {
      result.unknown.push(sentence);
      return true;
    }
    const rank = { second: 2, third: 3, fourth: 4, fifth: 5 }[m[2]!.toLowerCase() as "second"];
    result.effects.push({ type: "permanentToLibrary", target: target({ label: `sort ou ${permanentLabel(filter)}`, permanent: filter, spell: { types: [], notTypes: [] } }), position: rank - 1 });
    return true;
  }
  // Teferi, Hero of Dominaria −3 : « Put target nonland permanent into its owner's library third from the top. »
  if ((m = /^put (up to one )?target (.+?) into its owner's library (second|third|fourth|fifth) from the top$/i.exec(s))) {
    const filter = parsePermanentFilter(m[2]!);
    if (filter) {
      const rank = { second: 2, third: 3, fourth: 4, fifth: 5 }[m[3]!.toLowerCase() as "second"];
      result.effects.push({ type: "permanentToLibrary", target: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}) }), position: rank - 1 });
      return true;
    }
  }
  // Quarry Colossus, Underdark Rift : « Put target creature into its owner's library just beneath the top X cards of that library, where X is … ».
  if ((m = /^put target (.+?) into its owner's library just beneath the top X cards of that library, where X is (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    const sous = quantityOf(m[2]!, -1);
    if (filter && sous !== null) {
      result.effects.push({ type: "permanentToLibrary", target: target({ label: permanentLabel(filter), permanent: filter }), position: { sous } });
      return true;
    }
  }
  // Chaos Warp.
  // Ominous Cemetery : « Target creature's owner shuffles it into their library. » ; « Shuffle target creature into its owner's library. »
  if ((m = /^(?:the owner of target (.+?) shuffles it into their library|target (.+?)'s owner shuffles it into their library|shuffle target (.+?) into its owner's library)$/i.exec(s))) {
    m[1] = m[1] ?? m[2] ?? m[3]!;
    const filter = parsePermanentFilter(m[1]!);
    if (filter) {
      result.effects.push({ type: "shuffleIntoLibrary", target: target({ label: permanentLabel(filter), permanent: filter }) });
      return true;
    }
  }
  // Deglamer, Unravel the Aether : « Choose target artifact or enchantment. Its owner shuffles it into their library. »
  if (/^its owner shuffles it into their library$/i.test(s) && !/\bthen \w+s\b/i.test(sentence) && result.effects.length === 0 && result.targets.length === 1 && result.targets[0]!.permanent) {
    result.effects.push({ type: "shuffleIntoLibrary", target: 0 });
    return true;
  }
  if (/^reveals the top card of their library$/i.test(s) && prev?.type === "shuffleIntoLibrary" && !prev.revealPermanent) {
    c.revealing = prev;
    return true;
  }
  if (/^if it's a permanent card, they put it onto the battlefield$/i.test(s) && c.revealing) {
    c.revealing.revealPermanent = true;
    c.revealing = null;
    return true;
  }
  // Approach of the Second Sun.
  if (/^if ~ was cast from your hand and you've cast another spell named ~ this game, you win the game$/i.test(s)) {
    c.approach = true;
    return true;
  }
  if (c.approach && (m = new RegExp(`^otherwise, put ~ into its owner's library seventh from the top and you gain ${NUM} life$`, "i").exec(s))) {
    result.effects.push({ type: "approach", position: 7, life: amount(m[1]!) as number });
    c.approach = false;
    return true;
  }
  // The Eternal Wanderer : « Return that card to the battlefield under its owner's control at the beginning of that player's next end step. »
  if (/^return that card to the battlefield under its owner's control at the beginning of that player's next end step$/i.test(s) && prev?.type === "exile" && !prev.returnAtEnd) {
    prev.returnAtEnd = true;
    return true;
  }
  // 611.2a, 615 : « Until your next turn, prevent all damage that would be dealt to and dealt by target permanent an opponent controls » (Dovin, Hand of Control) :
  // la même lecture que « … this turn », la prévention dure jusqu'au début du prochain tour du contrôleur (800.4m s'il quitte la partie).
  if (!c.untilNextTurnPrevention && ((m = /^until your next turn, (prevent .+)$/i.exec(s)) || (m = /^(prevent .+?) until your next turn$/i.exec(s))) && !/\bthis turn\b/i.test(m[1]!)) {
    const effects = result.effects.length;
    const targets = result.targets.length;
    const sub: Lecture = { ...c, s: `${m[1]!} this turn`, untilNextTurnPrevention: true };
    if (lirePreventionFinTour(sub) && result.effects.length === effects + 1 && result.effects[effects]!.type === "preventDamage") {
      (result.effects[effects] as Extract<Effect, { type: "preventDamage" }>).duration = "untilYourNextTurn";
      return true;
    }
    result.effects.length = effects;
    result.targets.length = targets;
  }
  // Gatta and Luzzu (615.1a, 615.5) : « choose target creature you control. If damage would be dealt to that creature this turn, prevent that damage and put that many
  // +1/+1 counters on it » : la cible de la phrase d'avant est protégée jusqu'à la fin du tour, et reçoit autant de marqueurs que de blessures prévenues.
  if ((m = /^if damage would be dealt to (?:that creature|it) this turn, prevent that damage and put that many (\S+) counters on (?:it|that creature)$/i.exec(s)) && result.targets.length > 0 && result.targets.at(-1)!.permanent?.types.includes("creature")) {
    const at = result.targets.length - 1;
    result.effects.push({ type: "preventDamage", to: { target: at }, then: [{ type: "counterTarget", target: at, kind: m[1]!.toLowerCase(), count: 1, x: "event" }] });
    return true;
  }
  // Prévention jusqu'à la fin du tour (615) : « Prevent all combat damage that would be dealt this turn. », « Prevent the next 1 damage that would be dealt to any target this turn. »,
  // « Prevent all damage that would be dealt to creatures you control this turn. », « Prevent all combat damage that would be dealt to and dealt by target creature this turn. »
  // Gideon Jura : « Prevent all damage that would be dealt to him this turn » (le pronom désigne la source qui vient de s'animer).
  if (/^prevent all damage that would be dealt to (?:him|her) this turn$/i.test(s) && prev?.type === "animate" && prev.self) s = c.s = "Prevent all damage that would be dealt to ~ this turn";
  // Surge of Salvation : « Prevent all damage that black and/or red sources would deal to creatures you control this turn » : même lecture que « that would be dealt to … by … ».
  if ((m = /^prevent all (combat |noncombat )?damage that (.+? sources) would deal(?: to (.+?))? this turn$/i.exec(s))) s = c.s = `Prevent all ${m[1] ?? ""}damage that would be dealt${m[3] ? ` to ${m[3]}` : ""} by ${m[2]} this turn`;
  // Luminesce : « Prevent all damage that black sources and red sources would deal this turn. »
  if ((m = /^prevent all damage that would be dealt( to .+?)? by (white|blue|black|red|green) sources and (white|blue|black|red|green) sources this turn$/i.exec(s))) s = c.s = `Prevent all damage that would be dealt${m[1] ?? ""} by ${m[2]} and/or ${m[3]} sources this turn`;
  // Refraction Trap : « Prevent the next 3 damage that a source of your choice would deal to you and/or permanents you control this turn. »
  if ((m = new RegExp(`^prevent the next ${NUM} damage that (an? .*?(?:source|creature) of your choice) would deal to (.+?) this turn$`, "i").exec(s))) s = c.s = `Prevent the next ${m[1]!} damage that would be dealt to ${m[3]!} by ${m[2]!} this turn`;
  if ((m = new RegExp(`^prevent (all|the next ${NUM}) (combat |noncombat )?damage that would be dealt(.*)$`, "i").exec(s)) || (m = new RegExp(`^prevent all (combat |noncombat )?damage (target .+?) would deal this turn$`, "i").exec(s))) {
    const direct = /^prevent all (?:combat |noncombat )?damage target/i.test(s);
    const parsed = direct ? parsePreventionByTarget(m[2]!, m[1]) : parsePrevention(m[1]!, m[2], m[3], m[4]!);
    if (parsed) {
      result.effects.push(parsed);
      return true;
    }
  }
  // Prismatic Strands : « Prevent all damage that sources of the color of your choice would deal this turn. »
  if ((m = /^prevent all (combat |noncombat )?damage that sources of the color of your choice would deal(?: to (.+?))? this turn$/i.exec(s))) {
    const to = m[2] ? preventRecipient(m[2]) : undefined;
    if (!m[2] || (to && !to.spec)) {
      result.effects.push({ type: "preventDamage", ...(/^combat/i.test(m[1] ?? "") ? { combat: true } : {}), ...(/^noncombat/i.test(m[1] ?? "") ? { noncombat: true } : {}), by: { colorOfChoice: true }, ...(to ? { to: to.to } : {}) });
      return true;
    }
  }
  // Embolden, Remedy, Angel of Salvation : « Prevent the next N damage that would be dealt this turn to any number of targets, divided as you choose. »
  if ((m = new RegExp(`^prevent the next ${NUM} damage that would be dealt (?:this turn to any number of targets|to any number of targets this turn), divided as you choose$`, "i").exec(s))) {
    const n = amount(m[1]!);
    if (typeof n === "number" && n >= 1 && n <= 10) {
      const spec = damageTarget("any target");
      if (spec) {
        const from = result.targets.length;
        // Un emplacement facultatif par blessure prévenue (comme « divided as you choose among up to N targets ») : le même objet peut en prendre plusieurs.
        for (let i = 0; i < n; i++) target({ ...spec, upTo: true, repeatable: true });
        result.effects.push({ type: "preventDivided", from, amount: n });
        return true;
      }
    }
  }
  // Serra's Hymn : « …, divided as you choose, where X is the number of verse counters on ~ » (X = marqueurs de la source, dernière information connue si elle est sacrifiée).
  if ((m = /^prevent the next X damage that would be dealt (?:this turn to any number of targets|to any number of targets this turn), divided as you choose, where X is (.+)$/i.exec(s))) {
    const n = quantityOf(m[1]!, -1);
    const spec = damageTarget("any target");
    if (n && spec) {
      const from = target({ ...spec, anyNumber: true, repeatable: true });
      result.effects.push({ type: "preventDivided", from, amount: n });
      return true;
    }
  }
  // 614.9 : redirection jusqu'à la fin du tour (en-Kor, Kor Chant, Mirror Strike, Beacon of Destiny, Harm's Way, Saving Grace…).
  if (/\bdamage\b.*\binstead$/i.test(s)) {
    const rd = parseDamageRedirect(s, { filter: parsePermanentFilter, target: damageTarget });
    if (rd?.turn) {
      const ids = rd.targets.map((spec) => target(spec));
      const remap = <T extends RedirectVictims | RedirectBy | RedirectDest | undefined>(o: T): T => (o && o.target !== undefined ? { ...o, target: ids[o.target]! } : o);
      const { to, by, dest, ...rest } = rd.spec;
      result.effects.push({ type: "redirectDamage", spec: { ...rest, ...(to ? { to: remap(to) } : {}), ...(by ? { by: remap(by) } : {}), dest: remap(dest) } });
      return true;
    }
  }
  // Impulsive Maneuvers : « the next time that creature would deal combat damage this turn, it deals double that damage instead » / « …, prevent
  // that damage » : « that creature » est la créature de l'événement (sans cible lue avant), une seule fois (615.8, 614.1a).
  if ((m = /^the next time that creature would deal (combat )?damage this turn, (it deals double that damage instead|prevent that damage)$/i.exec(s)) && result.targets.length === 0 && result.unknown.length === 0) {
    if (/^prevent/i.test(m[2]!)) result.effects.push({ type: "preventDamage", ...(m[1] ? { combat: true } : {}), once: true, by: { event: true } });
    else result.effects.push({ type: "damageModifyTurn", mod: { source: {}, ...(m[1] ? { combat: true } : {}), op: { kind: "multiply", factor: 2 } }, byEvent: true, once: true });
    return true;
  }
  // 615.8 : « The next time a source of your choice would deal damage to you this turn, prevent that damage. » (Circle of Protection: Red),
  // « The next time target creature would deal damage this turn, prevent that damage. » (Awe Strike) ; 609.7 : « Prevent all damage a source of your choice would deal [to you] this turn. »
  if ((m = /^the next time (.+?) would deal (combat )?damage(?: to (.+?))? this turn, prevent that damage$/i.exec(s)) || (m = /^prevent all (combat )?damage (an? .+? of your choice) would deal(?: to (.+?))? this turn$/i.exec(s))) {
    const once = /^the next time/i.test(s);
    const [srcText, kind, toText] = once ? [m[1]!, m[2], m[3]] : [m[2]!, m[1], m[3]];
    const src = preventSource(srcText.replace(/^this creature$/i, "~"));
    const to = toText ? preventRecipient(toText) : undefined;
    if (src && (!toText || to) && !(src.spec && to?.spec)) {
      const eff: Extract<Effect, { type: "preventDamage" }> = { type: "preventDamage", ...(kind ? { combat: true } : {}), ...(once ? { once: true } : {}), by: src.by, ...(to ? { to: to.to } : {}) };
      const spec = src.spec ?? to?.spec;
      if (spec) {
        const idx = target(spec);
        if (eff.by?.target === -1) eff.by = { ...eff.by, target: idx };
        if (eff.to?.target === -1) eff.to = { ...eff.to, target: idx };
      }
      result.effects.push(eff);
      return true;
    }
  }
  // Spirit-Sister's Call : la carte visée revient si l'on sacrifie un permanent qui partage un type de carte avec elle.
  if (
    (m = /^choose target (.+? card) in your graveyard$/i.exec(s)) &&
    parseGraveyardTarget(`target ${m[1]!} from your graveyard`) &&
    /^you may sacrifice a permanent that shares a card type with the chosen card\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")
  ) {
    const then = /^if you do, return the chosen card from your graveyard to the battlefield( and it gains "if (?:this permanent|~|it) would leave the battlefield, exile it instead of putting it anywhere else\.?")?\.?$/i.exec(sentences[sentences.indexOf(sentence) + 2] ?? "");
    if (then) {
      const filter = parseGraveyardTarget(`target ${m[1]!} from your graveyard`)!;
      result.effects.push({ type: "sacrificeSharedReturn", target: target({ label: graveyardLabel(filter), graveyard: filter }), exileIfLeaves: !!then[1] });
      followUps.push(/^you may sacrifice a permanent that shares a card type with the chosen card$/i, /^if you do, return the chosen card from your graveyard to the battlefield.*$/i);
      return true;
    }
  }
  // Meren, Bortuk : « Choose target creature card in your graveyard. If that card's mana value is less than or equal to Q, return it to the battlefield. Otherwise, put it into your hand. »
  // Thunderkin Awakener : « choose target … card in your graveyard with …. Return that card to the battlefield tapped and attacking. »
  if ((m = /^choose target (.+? card) in your graveyard( with [^.]+)?$/i.exec(s)) && result.targets.length === 0) {
    const filtre = parseGraveyardTarget(`target ${m[1]!}${m[2] ?? ""} from your graveyard`);
    const i = sentences.indexOf(sentence);
    const suite = (sentences[i + 1] ?? "").replace(/\.$/, "");
    const seuil = /^if (?:that card|it)'s mana value is less than or equal to (.+?), return (?:it|that card) to the battlefield$/i.exec(suite)?.[1] ?? /^return (?:it|that card) to the battlefield if its mana value is less than or equal to (.+)$/i.exec(suite)?.[1];
    const max = seuil && /^otherwise, put (?:it|that card) into your hand\.?$/i.test(sentences[i + 2] ?? "") ? quantityOf(seuil, -1) : null;
    const simple = /^return (?:it|that card) to the battlefield( tapped)?( and attacking)?$/i.exec(suite);
    if (filtre && (max || simple)) {
      result.effects.push({ type: "fromGraveyard", target: target({ label: graveyardLabel(filtre), graveyard: filtre }), to: "battlefield", ...(max ? { siValeurMax: max } : {}), ...(simple?.[1] ? { tapped: true } : {}), ...(simple?.[2] ? { attacking: true } : {}) });
      followUps.push(...(max ? [/^(?:if (?:that card|it)'s mana value is|return (?:it|that card) to the battlefield if) .+$/i, /^otherwise, put (?:it|that card) into your hand$/i] : [/^return (?:it|that card) to the battlefield(?: tapped)?(?: and attacking)?$/i]));
      return true;
    }
  }
  // Unearth (702.84a), réanimation temporaire : « It gains haste. », « If it would leave the battlefield, exile it instead of putting it anywhere else. »
  const reanimated = prev && (prev.type === "returnSelfToBattlefield" || (prev.type === "fromGraveyard" && prev.to === "battlefield")) ? prev : null;
  if (reanimated && /^it gains haste$/i.test(s)) {
    reanimated.haste = true;
    return true;
  }
  // Nahiri, the Harbinger : la carte cherchée et mise sur le champ de bataille (puis mélange) « gains haste ».
  if (/^it gains haste$/i.test(s)) {
    const found = result.effects.filter((e) => e.type !== "shuffle").at(-1);
    if (found?.type === "search" && found.to === "battlefield") {
      found.haste = true;
      return true;
    }
  }
  if (/^if it would leave the battlefield, exile it instead of putting it anywhere else$/i.test(s) && (reanimated || result.effects.at(-2)?.type === "returnSelfToBattlefield" || result.effects.at(-2)?.type === "fromGraveyard")) {
    const r = reanimated ?? (result.effects.at(-2) as Extract<Effect, { type: "returnSelfToBattlefield" | "fromGraveyard" }>);
    r.exileIfLeaves = true;
    return true;
  }
  // Capacité retardée sur les objets de l'effet précédent (603.7) : « Exile them at the beginning of the next end step »,
  // « Return that card to the battlefield under its owner's control at the beginning of the next end step » (Flickerwisp, Chandra).
  // Vanish into Memory : « At the beginning of your next upkeep, return that card to the battlefield under its owner's control. » (durée en tête).
  if ((m = /^(?:(at the beginning of (?:the next end step|your next upkeep)), )?(return|exile|sacrifice) (it|them|that card|those cards|that token|those tokens|the tokens?|that creature|those creatures|each of them)( to the battlefield( tapped)?(?: under (?:its|their) owner(?:'s|s') control)?| to (?:its|their) owner's hand| to your hand)?(?: (at the beginning of (?:the next end step|your next upkeep)))?$/i.exec(s)) && !!m[1] !== !!m[6]) {
    const atUpkeep = /upkeep/i.test(m[6] ?? m[1] ?? "");
    const verb = m[2]!.toLowerCase();
    const destination = m[4]?.toLowerCase() ?? "";
    const action = verb === "return" ? (/^ to the battlefield/.test(destination) ? "returnBattlefield" : /^ to (?:(?:its|their) owner's|your) hand$/.test(destination) ? "returnHand" : null) : destination ? null : (verb as "exile" | "sacrifice");
    const from = verb === "return" ? ["exile", "exileTargets", "exileChosenOwn"] : ["token", "copyTarget", "copyEventCard", "copySelf", "copyEach", "copyEquipped", "jetonsCopies", "returnSelfToBattlefield", "fromGraveyard"];
    // Nahiri, the Harbinger : « Return it to your hand at the beginning of the next end step » (la carte cherchée, mise sur le champ de bataille).
    const found = result.effects.filter((e) => e.type !== "shuffle").at(-1);
    if (action === "returnHand" && found?.type === "search" && found.to === "battlefield") {
      result.effects.push({ type: "delayedAtEnd", action });
      return true;
    }
    // Vanish into Memory : « You draw cards equal to that creature's power » entre l'exil et le retour (la pioche ne touche pas aux objets notés).
    const origin = action === "returnBattlefield" && prev?.type === "draw" ? result.effects.at(-2) : prev;
    if (action && origin && from.includes(origin.type)) {
      // « If you do, discard cards equal to that creature's toughness » : l'endurance une fois revenue (rulings de la carte).
      const discard = action === "returnBattlefield" && /^if you do, discard cards equal to that creature's toughness\.?$/i.test(c.sentences[c.sentences.indexOf(sentence) + 1] ?? "");
      result.effects.push({ type: "delayedAtEnd", action, ...(m[5] ? { tapped: true } : {}), ...(atUpkeep ? { atUpkeep: true } : {}), ...(discard ? { discardToughness: true } : {}) });
      if (discard) c.followUps.push(/^if you do, discard cards equal to that creature's toughness$/i);
      return true;
    }
  }
  // Glimpse the Impossible : « At the beginning of the next end step, if any of those cards remain exiled, put them into your graveyard, then create … for each card put into your graveyard this way. »
  if ((m = /^at the beginning of the next end step, if any of those cards remain exiled, put them into your graveyard(?:, then (create .+ for each card put into your graveyard this way))?$/i.exec(s)) && (prev?.type === "exileTop" || prev?.type === "playExiledThisTurn")) {
    result.effects.push({ type: "delayedAtEnd", action: "toGraveyard", of: "exiledThisWay", ...(m[1] ? { then: m[1] } : {}) });
    return true;
  }
  // … puis la suite coupée par la lecture : « create … for each card put into your graveyard this way. Those tokens have "…" ».
  if (prev?.type === "delayedAtEnd" && prev.action === "toGraveyard") {
    if (!prev.then && /^create .+ for each card put into your graveyard this way$/i.test(s)) {
      prev.then = s;
      return true;
    }
    if (prev.then && !prev.thenGrant && (m = /^those tokens have "([^"]+?)\.?"$/i.exec(s))) {
      prev.thenGrant = m[1]!;
      return true;
    }
  }
  // Semester's End : « Each of them enters with an additional +1/+1 counter on it if it's a creature and an additional loyalty counter on it if it's a planeswalker. »
  if (/^each of them enters with an additional \+1\/\+1 counter on it if it's a creature and an additional loyalty counter on it if it's a planeswalker$/i.test(s) && prev?.type === "delayedAtEnd" && prev.action === "returnBattlefield") {
    prev.extraCounters = true;
    return true;
  }
  // Brago, King Eternal : « Exile any number of target nonland permanents you control, then return those cards to the battlefield under their owner's control. »
  if (/^return those cards to the battlefield under their owner's control$/i.test(s) && prev?.type === "exileTargets" && !prev.draw && !prev.untilLeaves && !prev.destroy) {
    prev.thenReturn = true;
    return true;
  }
  // Semester's End : « Exile any number of target creatures and/or planeswalkers you control. »
  if ((m = /^exile any number of (other )?target (.+?)$/i.exec(s)) && parsePermanentFilter(m[2]!)) {
    const filter = parsePermanentFilter(m[2]!)!;
    result.effects.push({ type: "exileTargets", first: target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true, ...(m[1] ? { another: true } : {}) }), draw: false });
    return true;
  }
  // Vronos, Masked Inquisitor : « Up to two other target planeswalkers you control phase out at the beginning of the next end step. »
  if ((m = /^up to (two|three|four) (other )?target (.+?) phase out at the beginning of the next end step$/i.exec(s)) && parsePermanentFilter(m[3]!.replace(/s( you control)?$/i, "$1"))) {
    const filter = parsePermanentFilter(m[3]!.replace(/s( you control)?$/i, "$1"))!;
    const first = target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, max: NUMBER_WORDS[m[1]!.toLowerCase()]!, distinct: true, ...(m[2] ? { another: true } : {}) });
    result.effects.push({ type: "delayedAtEnd", action: "phaseOut", of: { targetsFrom: first } });
    return true;
  }
  // « It gains haste. Sacrifice it at the beginning of the next end step. » : « it » est le jeton créé juste avant (la pompe n'a pas d'objets propres).
  if (RE_SACRIFIER_AU_PROCHAIN_ENTRETIEN_FIN.test(s) && prev?.type === "pumpTarget" && ["token", "copyTarget", "returnSelfToBattlefield", "fromGraveyard"].includes(result.effects.at(-2)?.type ?? "")) {
    result.effects.push({ type: "delayedAtEnd", action: "sacrifice" });
    return true;
  }
  // Deathknell Kami : « ~ gets +1/+1 until end of turn. Sacrifice it at the beginning of the next end step. » (la source).
  if (RE_SACRIFIER_AU_PROCHAIN_ENTRETIEN_FIN.test(s) && prev?.type === "pumpSelf") {
    result.effects.push({ type: "delayedAtEnd", action: "sacrifice", of: "self" });
    return true;
  }
  // Slave of Bolas, Krovikan Elementalist : « Gain control of target creature. It gains haste. Sacrifice it at the beginning of the next end step. » (la cible).
  if (RE_SACRIFIER_AU_PROCHAIN_ENTRETIEN_FIN.test(s) && prev?.type === "pumpTarget") {
    const ctl = result.effects.at(-2);
    const target = ctl?.type === "takeControl" && ctl.target !== undefined ? ctl.target : prev.target;
    result.effects.push({ type: "delayedAtEnd", action: "sacrifice", of: { target } });
    return true;
  }
  // Agitator Ant, Orzhov Advokist : « each player may put two +1/+1 counters on a creature they control » ; Promise of Loyalty : « … and sacrifices the rest ».
  if ((m = new RegExp(`^(each player|each opponent) (may put|puts) ${NUM} ([a-z+/0-9-]+) counters? on a creature they control( and sacrifices the rest)?$`, "i").exec(s))) {
    const n = amount(m[3]!);
    if (typeof n === "number") {
      result.effects.push({ type: "eachPutCounter", who: /player/i.test(m[1]!) ? "all" : "opponents", kind: m[4]!.toLowerCase(), count: n, optional: /may/i.test(m[2]!), ...(m[5] ? { sacrificeRest: true } : {}) });
      return true;
    }
  }
  // The Second Doctor : « each player may draw a card. Each opponent who does can't attack you or permanents you control during their next turn. »
  // Approximation : l'interdiction dure jusqu'au prochain tour du contrôleur (le prochain tour de l'adversaire vient avant, sauf tour supplémentaire).
  // Edric, Spymaster of Trest : « its controller may draw a card » (le contrôleur de la créature qui a infligé les blessures, joueur de l'événement).
  if (/^its controller may draw a card$/i.test(s)) {
    result.effects.push({ type: "drawUpTo", who: "event", max: 1 });
    return true;
  }
  // Plague of Vermin : « Starting with you, each player may pay any amount of life. Repeat this process until no one pays life. Each player creates a 1/1 black Rat
  // creature token for each 1 life they paid this way. » : trois phrases, lues ensemble par un seul effet (`payLifeRounds`, tours de table jusqu'à ce que personne ne paie).
  if (/^starting with you, each player may pay any amount of life$/i.test(s)) {
    result.effects.push({ type: "payLifeRounds", token: { name: "", power: 0, toughness: 0, colors: [], types: [] } as never });
    return true;
  }
  if (/^repeat this process until no one pays life$/i.test(s) && result.effects.at(-1)?.type === "payLifeRounds") return true;
  if ((m = /^each player creates (an? .+? token) for each 1 life they paid this way$/i.exec(s)) && result.effects.at(-1)?.type === "payLifeRounds") {
    const made = parseSpellEffects(`Create ${m[1]!}.`, "~");
    const tok = made.unknown.length === 0 && made.effects.length === 1 ? made.effects[0]! : undefined;
    if (tok?.type === "token") {
      (result.effects.at(-1) as Extract<Effect, { type: "payLifeRounds" }>).token = tok.token;
      return true;
    }
  }
  if (/^each player may draw a card$/i.test(s)) {
    result.effects.push({ type: "drawUpTo", who: "all", max: 1 });
    return true;
  }
  if (/^each opponent who does can't attack you or permanents you control during their next turn$/i.test(s) && result.effects.at(-1)?.type === "drawUpTo") {
    result.effects.push({ type: "banAttackThisWay", fromDrew: true });
    return true;
  }
  if (/^if a player does, creatures that player controls can't attack you or planeswalkers you control until your next turn$/i.test(s) && result.effects.some((e) => e.type === "eachPutCounter")) {
    result.effects.push({ type: "banAttackThisWay" });
    return true;
  }
  // Immortal Obligation : « For as long as that creature has a duty counter on it, it is goaded, can't attack you or a permanent you control, and can't block creatures you control. »
  if ((m = /^for as long as that creature has an? ([a-z]+) counter on it, it is goaded, can't attack you or (?:a permanent|planeswalkers) you control, and can't block creatures you control$/i.exec(s)) && result.effects.some((e) => e.type === "fromGraveyard" && e.counters)) {
    result.effects.push({ type: "cantAttackYouWhileCounter", kind: m[1]!.toLowerCase(), goaded: true, cantBlockYours: true });
    return true;
  }
  if ((m = /^each of those creatures can't attack you or planeswalkers you control for as long as it has an? ([a-z]+) counter on it$/i.exec(s)) && result.effects.some((e) => e.type === "eachPutCounter")) {
    result.effects.push({ type: "cantAttackYouWhileCounter", kind: m[1]!.toLowerCase() });
    return true;
  }
  // Curse of Opulence, Curse of Verbosity : « Each opponent attacking that player does the same. »
  if (/^each opponent attacking that player does the same$/i.test(s) && result.effects.length > 0 && result.targets.length === 0 && !result.effects.some((e) => e.type === "attackerDoesSame")) {
    result.effects.push({ type: "attackerDoesSame", effects: structuredClone(result.effects) });
    return true;
  }
  // Liliana, Dreadhorde General −9 : « Each opponent chooses a permanent they control of each permanent type and sacrifices the rest. » : un
  // permanent par type de permanent (110.4 : artefact, bataille, créature, enchantement, terrain, planeswalker ; un même permanent peut compter pour plusieurs types).
  if ((m = /^(each player|each opponent|that player) chooses a permanent they control of each permanent type and sacrifices the rest$/i.exec(s))) {
    s = c.s = `${m[1]!} chooses an artifact, a battle, a creature, an enchantment, a land, and a planeswalker from among the permanents they control, then sacrifices the rest`;
  }
  // World Queller : « You may choose a card type. If you do, each player sacrifices a permanent of their choice of that type. »
  if ((m = /^(you may )?choose a card type$/i.exec(s)) && /^(?:if you do, )?each (player|opponent) sacrifices a permanent of their choice of that type$/i.test((sentences[sentences.indexOf(sentence) + 1] ?? "").replace(/\.$/, ""))) {
    const who = /each opponent/i.test(sentences[sentences.indexOf(sentence) + 1]!) ? "opponents" : "all";
    result.effects.push({ type: "sacrificeChosenType", who, optional: !!m[1] });
    followUps.push(/^(?:if you do, )?each (?:player|opponent) sacrifices a permanent of their choice of that type$/i);
    return true;
  }
  // Divine Reckoning : « Each player chooses a creature they control. Destroy the rest. » (la phrase suivante est lue avec celle-ci).
  if (/^each player chooses .+ they control$/i.test(s) && /^destroy the rest$/i.test((sentences[sentences.indexOf(sentence) + 1] ?? "").replace(/\.$/, ""))) {
    followUps.push(/^destroy the rest$/i);
    s = c.s = `${s}, then destroys the rest`;
  }
  // Cataclysm, Cataclysmic Gearhulk, Planetary Annihilation, Covetous Elegy : « each player chooses … they control, then sacrifices the rest ».
  if ((m = /^(each player|each opponent|that player) chooses (?:from among the (nonland permanents|permanents) they control )?(.+?)(?: from among the (nonland permanents|permanents) they control| they control)?,? then (sacrifices|destroys) the rest$/i.exec(s))) {
    const keep = parseKeepGroups(m[3]!, m[2] ?? m[4]);
    if (keep) {
      result.effects.push({ type: "sacrificeKeep", who: /^each player/i.test(m[1]!) ? "all" : /^each opponent/i.test(m[1]!) ? "opponents" : "event", ...keep, ...(/^destroys$/i.test(m[5]!) ? { destroy: true } : {}) });
      return true;
    }
  }
  // Urza's Sylex : « Each player chooses six lands they control. Destroy all other permanents. » (le reste est détruit, pas sacrifié).
  if ((m = /^each player chooses (.+?) they control$/i.exec(s)) && /^destroy all other permanents\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    const keep = parseKeepGroups(m[1]!, "permanents");
    if (keep) {
      result.effects.push({ type: "sacrificeKeep", who: "all", ...keep, destroy: true });
      followUps.push(/^destroy all other permanents$/i);
      return true;
    }
  }
  // Consuming Tide : « Each player chooses a nonland permanent they control. Return all nonland permanents not chosen this way to their owners' hands. »
  const nonChoisis = /^return all (nonland permanents|permanents) not chosen this way to their owners' hands\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? "");
  if (nonChoisis && (m = /^each player chooses (.+?) they control$/i.exec(s))) {
    const keep = parseKeepGroups(m[1]!, nonChoisis[1]!);
    if (keep) {
      result.effects.push({ type: "sacrificeKeep", who: "all", ...keep, bounce: true });
      followUps.push(/^return all (?:nonland )?permanents not chosen this way to their owners' hands$/i);
      return true;
    }
  }
  // Ravener : « target creature attacks target opponent this turn if able ».
  if ((m = /^target (creature(?: an opponent controls| you control)?) attacks (target (?:opponent|player)) this turn if able$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    const filter = parsePermanentFilter(m[1]!)!;
    const creature = target({ label: permanentLabel(filter), permanent: filter });
    result.effects.push({ type: "forceAttackPlayer", creature, player: target(playerTarget(m[2]!)) });
    return true;
  }
  if ((m = /^during (target opponent|target player)'s next turn, creatures that player controls attack ~ if able$/i.exec(s))) {
    result.effects.push({ type: "forceAttackSelf", target: target(playerTarget(m[1]!)) });
    return true;
  }
  if ((m = /^(up to one )?target (creature(?: an opponent controls)?) attacks ~ during its controller's next turn if able$/i.exec(s))) {
    const filter = parsePermanentFilter(m[2]!);
    if (filter) {
      result.effects.push({ type: "forceAttackSelf", creature: true, target: target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { upTo: true } : {}) }) });
      return true;
    }
  }
  if (/^for each planeswalker you control, you may activate one of its loyalty abilities once this turn as though none of its loyalty abilities have been activated this turn$/i.test(s)) {
    result.effects.push({ type: "extraLoyaltyEach" });
    return true;
  }
  // Jace, Architect of Thought −8.
  if ((m = /^for each player, search that player's library for an? (nonland|creature|artifact|instant|sorcery|enchantment|planeswalker) card and exile it(, then that player shuffles)?$/i.exec(s))) {
    result.effects.push({ type: "searchEachExile", types: [m[1]!.toLowerCase()] });
    if (!m[2]) followUps.push(/^(?:then )?that player shuffles$/i);
    return true;
  }
  if (/^you may cast those cards without paying their mana costs$/i.test(s) && result.effects.at(-1)?.type === "searchEachExile") {
    (result.effects.at(-1) as Extract<Effect, { type: "searchEachExile" }>).castFree = true;
    return true;
  }
  if (/^for each player, choose a creature that player controls$/i.test(s)) {
    c.keepOne = true;
    return true;
  }
  // Tragic Arrogance : un artefact, une créature, un enchantement et un planeswalker par joueur, choisis par le lanceur ; les autres permanents non-terrain sont sacrifiés.
  if (/^for each player, you choose from among the permanents that player controls an artifact, a creature, an enchantment, and a planeswalker$/i.test(s)) {
    c.keepAll = true;
    return true;
  }
  if (c.keepAll && /^then each player sacrifices all other nonland permanents they control$/i.test(s)) {
    result.effects.push({ type: "keepOnePerPlayer", types: ["artifact", "creature", "enchantment", "planeswalker"], allNonland: true });
    c.keepAll = false;
    return true;
  }
  if (c.keepOne && /^each player sacrifices all creatures they control not chosen this way$/i.test(s)) {
    result.effects.push({ type: "keepOnePerPlayer" });
    c.keepOne = false;
    return true;
  }
  // Bronze Bombshell : « If the player does, ~ deals 7 damage to the player. »
  if ((m = /^if the player does, ~ deals (\d+) damage to the player$/i.exec(s)) && prev?.type === "sacrificeSelf" && !prev.thenDamage) {
    prev.thenDamage = parseInt(m[1]!, 10);
    return true;
  }
  // Jinxed Choker : « Put a charge counter on ~ or remove one from it. »
  if ((m = /^put an? (\w+) counter on ~ or remove one from it$/i.exec(s)) && result.effects.length === 0 && !result.modes) {
    const kind = counterKind(m[1]!);
    result.modes = {
      min: 1,
      max: 1,
      atResolution: true,
      list: [
        { label: `Ajouter un marqueur ${counterLabel(kind)}`, effects: [{ type: "counterSelf", kind, count: 1 }] },
        { label: `Retirer un marqueur ${counterLabel(kind)}`, effects: [{ type: "counterSelf", kind, count: -1 }] },
      ],
    };
    return true;
  }
  return false;
}

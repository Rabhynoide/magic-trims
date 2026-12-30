/**
 * Déclencheurs retardés et lancer depuis une autre zone
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : « when/whenever … this turn », « at the beginning of your next … », lancer depuis le cimetière ou l'exil, capacités déclenchées accordées.
 * Effets produits : `delayedTrigger`, `reanimateAttach`, `sacrificeReanimated`, `delayedManaNextMain`, `delayedNextUpkeep`, `delayedCastExiled`, `exileGraveyardCard`, `castFromGraveyardTurn`, `castGraveyardFree`, `castThatExiledFree`, `castEventCardFree`, `grantTriggerSelf`, `castTriggerThisTurn`, `grantTrigger`, `pumpTarget`, `exiledToBottom`, `donateSelfGoaded`, `grantTriggerAll`, `guessHandCard`, `draw`.
 */
import { manaOptionsDetailed } from "../mana.js";
import { amount, parsePermanentFilter, permanentLabel, playerTarget } from "../effects-filters.js";
import { type Effect, graveyardLabel, parseGraveyardTarget } from "../effects-types.js";
import { parseSpellEffects } from "../effects.js";
import { keywordList, selfToTilde, NUM } from "../text.js";
import { parsePermanentAbilities } from "../triggers.js";
import { grantedTextsRead } from "../triggers-acces.js";
import type { Lecture } from "./contexte.js";

/**
 * 603.7a : les phrases qui suivent « Whenever … this turn, A. » et parlent des objets de A (« Sacrifice them at the beginning of the next end step », Dalkovan Encampment ;
 * « It gains trample … », The Last Ronin) appartiennent à la capacité retardée, pas à la résolution qui la crée. Renvoie ces phrases (précédées d'un blanc), marquées comme lues, ou "".
 */
function suiteDuCorps(c: Lecture, tete: string, corps: string, ciblesPermises = false): string {
  const reste = c.sentences.slice(c.sentences.indexOf(c.sentence) + 1);
  const n = reste.findIndex((p) => !/\b(?:it|its|them|they|(?:that|those) (?:creatures?|tokens?|cards?|permanents?)|this way)\b/i.test(p));
  const phrases = reste.slice(0, n < 0 ? reste.length : n).map((p) => p.trim().replace(/\.$/, ""));
  for (let k = phrases.length; k > 0; k--) {
    const prises = phrases.slice(0, k);
    const suite = prises.map((p) => ` ${p.charAt(0).toUpperCase()}${p.slice(1)}.`).join("");
    const lu = parsePermanentAbilities(`${tete}, ${corps}.${suite}`, c.cardName);
    if (lu.triggers.length !== 1 || lu.unknown.length > 0 || lu.triggers[0]!.effects.unknown.length > 0 || (!ciblesPermises && lu.triggers[0]!.effects.targets.length > 0)) continue;
    c.followUps.push(...prises.map((p) => new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i")));
    return suite;
  }
  return "";
}

/** Déclencheurs retardés et lancer depuis une autre zone : « when/whenever … this turn », « at the beginning of your next … », lancer depuis le cimetière ou l'exil, capacités déclenchées accordées. */
export function lireRetardesLancer(c: Lecture): boolean {
  const { cardName, result, target, sentences, followUps } = c;
  const { s } = c;
  const { sentence } = c;
  let m: RegExpExecArray | null;
  // The Sea Devils : « Until end of turn, whenever a Salamander deals combat damage to a player, it deals that much damage to target creature that player controls. »
  // (capacité déclenchée retardée valable ce tour, 603.7c ; ses cibles sont choisies quand elle se déclenche).
  if ((m = /^until end of turn, (whenever .+?), (.+)$/i.exec(s)) && !/\b(?:~|he|she|you activate|a player taps)\b/i.test(m[1]!)) {
    // My Wings Enfold All : « … copy it. You may choose new targets for the copy. » : la phrase suivante appartient à la capacité retardée (707.10c).
    const newTargets = /^copy (?:it|that spell)$/i.test(m[2]!) && /^you may choose new targets for the copy\.?$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "");
    // Waltz of Rage : « … exile the top card of your library. You may play it until the end of your next turn. » : la permission aussi (la carte exilée par la capacité).
    const suivante = sentences[sentences.indexOf(sentence) + 1]?.trim().replace(/\.$/, "") ?? "";
    const jouer = /^exile the top card of your library$/i.test(m[2]!) && /^you may play (?:it|that card) (?:until the end of your next turn|this turn|until end of turn)$/i.test(suivante) ? suivante : "";
    const text = `${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)}, ${m[2]!}.${newTargets ? " You may choose new targets for the copy." : jouer ? ` ${jouer}.` : suiteDuCorps(c, `${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)}`, m[2]!, true)}`;
    const ability = parsePermanentAbilities(text, cardName);
    if (ability.triggers.length === 1 && ability.unknown.length === 0 && ability.triggers[0]!.effects.unknown.length === 0) {
      if (newTargets) followUps.push(/^you may choose new targets for the copy$/i);
      if (jouer) followUps.push(/^you may play (?:it|that card) (?:until the end of your next turn|this turn|until end of turn)$/i);
      result.effects.push({ type: "delayedTrigger", text, once: false });
      return true;
    }
  }
  // Kang Dynasty : « For each opponent, tap up to one target creature that player controls. Goad those creatures. Until your next turn, whenever any of those
  // creatures deals combat damage to a player, draw a card. » (une cible par adversaire, 601.2c ; les mêmes créatures pour la provocation et la capacité retardée, 603.7c).
  if ((m = /^for each opponent, tap up to one target (.+?) that (?:player|opponent) controls$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    const filter = { ...parsePermanentFilter(m[1]!)!, controller: "opponent" as const };
    const first = target({ label: permanentLabel(filter), permanent: filter, upTo: true, perOpponent: true });
    result.effects.push({ type: "tap", target: first, each: true });
    const i = sentences.indexOf(sentence);
    if (/^goad (?:those creatures|them)\.?$/i.test(sentences[i + 1] ?? "")) {
      result.effects.push({ type: "goad", targets: [first], fromIndex: true });
      followUps.push(/^goad (?:those creatures|them)$/i);
      const later = /^until your next turn, whenever (?:any|either|one) of those creatures (deals combat damage(?: to a player)?), (.+?)\.?$/i.exec(sentences[i + 2] ?? "");
      const text = later ? `Whenever a creature ${later[1]!}, ${later[2]!}.` : "";
      const ability = later ? parsePermanentAbilities(text, cardName) : null;
      if (ability && ability.triggers.length === 1 && ability.unknown.length === 0 && ability.triggers[0]!.effects.unknown.length === 0 && ability.triggers[0]!.effects.targets.length === 0) {
        result.effects.push({ type: "delayedTrigger", text, once: false, targetsFrom: first, duration: "untilYourNextTurn" });
        followUps.push(/^until your next turn, whenever (?:any|either|one) of those creatures deals combat damage(?: to a player)?, .+$/i);
      }
    }
    return true;
  }
  // Tamiyo, Field Researcher : « Choose up to two target creatures. Until your next turn, whenever either of those creatures deals combat damage, you draw a card. »
  // (les cibles de la phrase « Choose … » précédente ; la capacité retardée dure jusqu'au prochain tour du lanceur).
  if ((m = /^until your next turn, whenever (?:either|any|one) of those (?:creatures|permanents) (deals combat damage), (.+)$/i.exec(s)) && c.chosenGroup?.length) {
    const text = `Whenever a creature ${m[1]!}, ${m[2]!}.`;
    const ability = parsePermanentAbilities(text, cardName);
    if (ability.triggers.length === 1 && ability.unknown.length === 0 && ability.triggers[0]!.effects.unknown.length === 0 && ability.triggers[0]!.effects.targets.length === 0) {
      result.effects.push({ type: "delayedTrigger", text, once: false, targets: [...c.chosenGroup], duration: "untilYourNextTurn" });
      return true;
    }
  }
  // Nuka-Nuke Launcher : « until the end of defending player's next turn, that player gets two rad counters whenever they cast a spell » (capacité retardée jusqu'à la fin du prochain tour de ce joueur, 603.7).
  if ((m = /^until the end of defending player's next turn, that player (gets .+?) whenever they cast a spell$/i.exec(s))) {
    const text = `Whenever a player casts a spell, that player ${m[1]!}.`;
    const ability = parsePermanentAbilities(text, cardName);
    if (ability.triggers.length === 1 && ability.unknown.length === 0 && ability.triggers[0]!.effects.unknown.length === 0) {
      result.effects.push({ type: "delayedTrigger", text, once: false, untilTurnOf: "defending" });
      return true;
    }
  }
  // Adarkar Valkyrie : « When target creature other than this creature dies this turn, return that card to the battlefield under your control. »
  // (603.7c : la cible est choisie à l'activation, la capacité retardée ne vaut que pour elle et ce tour).
  if ((m = /^when (another )?target (.+?)( other than (?:this creature|~))? dies this turn, (.+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[2]!);
    const text = `Whenever a creature dies, ${m[4]!}.`;
    const ability = parsePermanentAbilities(text, cardName);
    if (filter?.types.includes("creature") && ability.triggers.length === 1 && ability.unknown.length === 0 && ability.triggers[0]!.effects.unknown.length === 0 && ability.triggers[0]!.effects.targets.length === 0) {
      const t = target({ label: permanentLabel(filter), permanent: filter, ...(m[1] || m[3] ? { another: true } : {}) });
      result.effects.push({ type: "delayedTrigger", text, once: true, target: t });
      return true;
    }
  }
  // Hunter's Insight : « Choose target creature you control. Whenever that creature deals combat damage to a player or planeswalker this turn, draw that many cards. »
  // (603.7c : la créature visée par la phrase précédente ; une fois par blessure, tout le tour).
  if ((m = /^(Whenever) that creature (deals combat damage to a player or planeswalker) this turn, (.+)$/i.exec(s)) && result.targets.length > 0 && result.targets.at(-1)!.permanent) {
    const text = `Whenever a creature ${m[2]!}, ${m[3]!}.`;
    const ability = parsePermanentAbilities(text, cardName);
    if (ability.triggers.length === 1 && ability.unknown.length === 0 && ability.triggers[0]!.effects.unknown.length === 0 && ability.triggers[0]!.effects.targets.length === 0) {
      result.effects.push({ type: "delayedTrigger", text, once: false, target: result.targets.length - 1 });
      return true;
    }
  }
  // Long River Lurker, Maeve, Kjeldoran Guard, Paladin of Prahv : « Whenever that creature (ou « target creature ») deals damage / attacks … / leaves the battlefield this turn, … ».
  if ((m = /^(When|Whenever) (that creature|the targeted creature|(another )?target ([^,]*?)) (deals (?:combat )?damage(?: to a player)?|attacks(?: one of your opponents)?|leaves the battlefield|becomes blocked) this turn, (.+)$/i.exec(s)) && (m[4] || result.targets.at(-1)?.permanent) && !/\bwas kicked\b/i.test(m[6]!)) {
    const suite = sentences[sentences.indexOf(sentence) + 1]?.trim().replace(/\.$/, "") ?? "";
    const lie = /\byou may\b/i.test(m[6]!) && /^if you do, /i.test(suite);
    const text = `${m[1]!} a creature ${m[5]!}, ${m[6]!}.${lie ? ` ${suite}.` : ""}`;
    const ability = parsePermanentAbilities(text, cardName);
    const filter = m[4] ? parsePermanentFilter(m[4]) : undefined;
    if (filter !== null && (!filter || filter.types.includes("creature")) && ability.triggers.length === 1 && ability.unknown.length === 0 && ability.triggers[0]!.effects.unknown.length === 0 && ability.triggers[0]!.effects.targets.length === 0) {
      const t = filter ? target({ label: permanentLabel(filter), permanent: filter, ...(m[3] ? { another: true } : {}) }) : result.targets.length - 1;
      result.effects.push({ type: "delayedTrigger", text, once: m[1]!.toLowerCase() === "when", target: t });
      if (lie) followUps.push(/^if you do, /i);
      return true;
    }
  }
  // Capacités retardées jusqu'à la fin du tour (603.7c) : « When that creature dies this turn, … » (la créature ciblée), « Whenever a creature dies this turn, … ».
  if ((m = /^(When|Whenever) (that creature|an? (?:[\w-]+ )*creature(?: you control| an opponent controls)?) dies this turn, (.+)$/i.exec(s))) {
    const that = /^that creature$/i.test(m[2]!);
    const targetIndex = result.targets.length - 1;
    const spec = result.targets[targetIndex];
    const tete = `Whenever ${that ? "a creature" : m[2]!.replace(/^A/, "a")} dies`;
    const suite = !that || spec?.permanent ? suiteDuCorps(c, tete, m[3]!) : "";
    const text = `${tete}, ${m[3]!}.${suite}`;
    const ability = parsePermanentAbilities(text, cardName);
    if ((!that || spec?.permanent) && ability.triggers.length === 1 && ability.unknown.length === 0 && ability.triggers[0]!.effects.unknown.length === 0 && ability.triggers[0]!.condition.on === "dies") {
      result.effects.push({ type: "delayedTrigger", text, once: m[1]!.toLowerCase() === "when", ...(that ? { target: targetIndex } : {}) });
      return true;
    }
  }
  // Ghired's Belligerence, Skeletonize : « Whenever a creature dealt damage this way dies this turn, … » ; T'Pring : « a creature that fought this way » (603.7c : les objets touchés plus tôt dans la résolution).
  if ((m = /^(When|Whenever) (a creature(?: you control)?) (dealt damage|that fought) this way dies this turn, (.+)$/i.exec(s))) {
    const text = `Whenever ${m[2]!} dies, ${m[4]!}.`;
    const ability = parsePermanentAbilities(text, cardName);
    if (ability.triggers.length === 1 && ability.unknown.length === 0 && ability.triggers[0]!.effects.unknown.length === 0) {
      result.effects.push({ type: "delayedTrigger", text, once: m[1]!.toLowerCase() === "when", objets: /^dealt/i.test(m[3]!) ? "blesses" : "battus" });
      return true;
    }
  }
  // Reincarnation : « return a creature card from its owner's graveyard to the battlefield under the control of that creature's owner » (corps de la capacité retardée ; carte choisie à la résolution).
  if (/^return a creature card from its owner's graveyard to the battlefield under the control of that creature's owner$/i.test(s)) {
    result.effects.push({ type: "reanimerDuProprietaire", types: ["creature"] });
    return true;
  }
  // Great Train Heist : « Choose target opponent. Whenever a creature you control deals combat damage to that player this turn, create a tapped Treasure token. »
  if (/^choose target opponent$/i.test(s)) {
    const next = (sentences[sentences.indexOf(sentence) + 1] ?? "").trim();
    const dm = /^(Whenever) (a creature you control) deals combat damage to that player this turn, (.+?)\.?$/i.exec(next);
    if (dm) {
      const text = `Whenever ${dm[2]!} deals combat damage to a player, ${dm[3]!}.`;
      const ability = parsePermanentAbilities(text, cardName);
      if (ability.triggers.length === 1 && ability.unknown.length === 0 && ability.triggers[0]!.effects.unknown.length === 0 && ability.triggers[0]!.effects.targets.length === 0) {
        const t = target(playerTarget("target opponent"));
        result.effects.push({ type: "delayedTrigger", text, once: false, targetPlayer: t });
        followUps.push(/^whenever a creature you control deals combat damage to that player this turn, .+$/i);
        return true;
      }
    }
  }
  // 603.7c, forme générale : « Whenever a creature you control deals combat damage to a player this turn, time travel » (The Girl in the Fireplace) ; « Whenever you cast a noncreature spell this turn, … » (Good King Mog XII).
  if ((m = /^(When|Whenever) ((?:an?|one or more|you cast an? (?!(?:creature|artifact|enchantment|instant|sorcery|planeswalker) spell this turn)) ?[^,]+?) this turn, (.+)$/i.exec(s)) && !/\b(?:that|those|it|its)\b/i.test(m[2]!)) {
    const tete = `${m[1]!} ${m[2]!}`;
    const suite = suiteDuCorps(c, tete, m[3]!);
    const text = `${tete}, ${m[3]!}.${suite}`;
    const ability = parsePermanentAbilities(text, cardName);
    if (ability.triggers.length === 1 && ability.unknown.length === 0 && ability.triggers[0]!.effects.unknown.length === 0 && ability.triggers[0]!.effects.targets.length === 0) {
      result.effects.push({ type: "delayedTrigger", text, once: m[1]!.toLowerCase() === "when" });
      return true;
    }
  }
  // Animate Dead : « it loses "enchant creature card in a graveyard" and gains "enchant creature put onto the battlefield with ~."
  // Return enchanted creature card to the battlefield under your control and attach ~ to it. »
  // Necromancy : « it becomes an Aura with "enchant creature put onto the battlefield with ~." Put target creature card from a graveyard
  // onto the battlefield under your control and attach ~ to it. »
  {
    // (la phrase citée garde son point : les deux phrases arrivent ensemble, ou séparées selon le découpage)
    const joined = /^it (loses "enchant creature card in a graveyard" and gains|becomes an Aura with) "enchant creature put onto the battlefield with ~\.?"\.?(?: (.+))?$/i.exec(s);
    const restText = joined ? (joined[2] ?? sentences[sentences.indexOf(sentence) + 1] ?? "").replace(/^"\s*/, "").replace(/\.$/, "") : "";
    const becomeAura = !!joined && /^becomes/i.test(joined[1]!);
    let mm: RegExpExecArray | null;
    // Dance of the Dead : « Put enchanted creature card onto the battlefield tapped under your control and attach ~ to it. »
    const reanimated = joined && !becomeAura ? /^(?:return|put) enchanted creature card (?:to|onto) the battlefield( tapped)? under your control and attach ~ to it$/i.exec(restText) : null;
    if (joined && reanimated) {
      result.effects.push({ type: "reanimateAttach", ...(reanimated[1] ? { tapped: true } : {}) });
      if (!joined[2]) followUps.push(/^"?\s*(?:return|put) enchanted creature card (?:to|onto) the battlefield(?: tapped)? under your control and attach ~ to it$/i);
      return true;
    }
    const gy = joined && becomeAura && (mm = /^put (target .+? card from a graveyard) onto the battlefield under your control and attach ~ to it$/i.exec(restText)) ? parseGraveyardTarget(mm[1]!) : null;
    if (gy) {
      const t = target({ label: graveyardLabel(gy), graveyard: gy });
      result.effects.push({ type: "reanimateAttach", target: t, becomeAura: true });
      if (!joined![2]) followUps.push(/^"?\s*put target .+? card from a graveyard onto the battlefield under your control and attach ~ to it$/i);
      return true;
    }
  }
  if (/^the controller of the creature put onto the battlefield with ~ sacrifices it$/i.test(s)) {
    result.effects.push({ type: "sacrificeReanimated" });
    return true;
  }
  // Mana Drain : « At the beginning of your next main phase, add an amount of {C} equal to that spell's mana value. » (capacité retardée, 603.7 ;
  // la valeur de mana du sort ciblé est lue au début de la résolution, X compris, 202.3e).
  if ((m = /^at the beginning of your next main phase, add an amount of \{([WUBRGC])\} equal to that spell's mana value$/i.exec(s)) && result.targets.at(-1)?.spell) {
    result.effects.push({ type: "delayedManaNextMain", mana: m[1]!.toUpperCase(), amount: { q: { manaValueOf: result.targets.length - 1 } } });
    return true;
  }
  // Conduit of Storms : « Add {R} at the beginning of your next main phase this turn. »
  if ((m = /^add ((?:\{[WUBRGC]\})+) at the beginning of your next main phase this turn$/i.exec(s))) {
    const symboles = m[1]!.toUpperCase().match(/[WUBRGC]/g)!;
    if (new Set(symboles).size === 1) {
      result.effects.push({ type: "delayedManaNextMain", mana: symboles[0]!, amount: symboles.length, ceTour: true });
      return true;
    }
  }
  // Plasm Capture : « At the beginning of your next first main phase, add X mana in any combination of colors, where X is that spell's mana value. »
  if (/^at the beginning of your next first main phase, add X mana in any combination of colors, where X is that spell's mana value$/i.test(s) && result.targets.at(-1)?.spell) {
    result.effects.push({ type: "delayedManaNextMain", mana: "C", anyColors: true, amount: { q: { manaValueOf: result.targets.length - 1 } } });
    return true;
  }
  // Archangel Avacyn : « transform ~ at the beginning of the next upkeep » (capacité retardée, 603.7 : au prochain entretien, quel qu'en soit le joueur actif).
  if (/^transform ~ at the beginning of the next upkeep$/i.test(s)) {
    result.effects.push({ type: "delayedNextUpkeep", who: "you", body: "transform ~" });
    return true;
  }
  // Arcane Denial : « Its controller may draw up to two cards at the beginning of the next turn's upkeep. » / « You draw a card at the beginning of … ».
  // Heal, Gravebind : « Draw a card at the beginning of the next turn's upkeep. » (sans sujet : le lanceur).
  if ((m = /^(?:(its controller|you) )?((?:may )?draw.+|.+) at the beginning of the next turn's upkeep$/i.exec(s)) && (m[1] ? /^you$/i.test(m[1]) || result.targets.length > 0 : /^draw\b/i.test(m[2]!))) {
    const you = !m[1] || /^you$/i.test(m[1]!);
    // « may draw up to N » : « up to » laisse déjà le choix de 0 carte.
    const body = `${you ? "you" : "that player"} ${m[2]!.replace(/^D/, "d").replace(/^may draw up to /i, you ? "draw up to " : "draws up to ")}`;
    const ability = parsePermanentAbilities(`At the beginning of your upkeep, ${body}.`, cardName);
    if (ability.triggers.length === 1 && ability.unknown.length === 0 && ability.triggers[0]!.effects.unknown.length === 0) {
      result.effects.push({ type: "delayedNextUpkeep", who: you ? "you" : { controllerOf: result.targets.length - 1 }, body });
      return true;
    }
  }
  // Pactes : « At the beginning of your next upkeep, pay {2}{U}{U}. If you don't, you lose the game. » (603.7 : capacité retardée,
  // au prochain entretien du lanceur ; « If you don't » = « unless you pay »).
  if ((m = /^at the beginning of your next upkeep, pay ((?:\{[^}]+\})+)$/i.exec(s)) && /^if you don't, you lose the game\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    result.effects.push({ type: "delayedNextUpkeep", who: "you", body: `you lose the game unless you pay ${m[1]!}`, yours: true });
    return true;
  }
  if (/^if you don't, you lose the game$/i.test(s) && result.effects.at(-1)?.type === "delayedNextUpkeep" && (result.effects.at(-1) as Extract<Effect, { type: "delayedNextUpkeep" }>).yours) return true;
  // « At the beginning of your next upkeep, discard three cards at random. » : un corps qui se lit seul, comme une capacité d'entretien.
  if ((m = /^at the beginning of your next upkeep, (.+)$/i.exec(s)) && !/\b(?:that|those|it|its|them|they|this)\b/i.test(m[1]!)) {
    const ability = parsePermanentAbilities(`At the beginning of your upkeep, ${m[1]!}.`, cardName);
    if (ability.triggers.length === 1 && ability.unknown.length === 0 && ability.triggers[0]!.effects.unknown.length === 0 && ability.triggers[0]!.effects.targets.length === 0) {
      result.effects.push({ type: "delayedNextUpkeep", who: "you", body: m[1]!, yours: true });
      return true;
    }
  }
  // Teferi, Hero of Dominaria +1 : « At the beginning of the next end step, untap up to two lands. » : un corps qui se lit seul (sans « that / it »), 603.7.
  if ((m = /^at the beginning of the next end step, (.+)$/i.exec(s)) && !/\b(?:that|those|it|its|them|they|this)\b/i.test(m[1]!)) {
    const ability = parsePermanentAbilities(`At the beginning of the end step, ${m[1]!}.`, cardName);
    if (ability.triggers.length === 1 && ability.unknown.length === 0 && ability.triggers[0]!.effects.unknown.length === 0 && ability.triggers[0]!.effects.targets.length === 0) {
      result.effects.push({ type: "delayedNextEnd", body: m[1]! });
      return true;
    }
  }
  // Rukh Egg, Transluminant : « Create a … token with flying at the beginning of the next end step » : le moment à la fin de la phrase.
  if ((m = /^(create [^"]+ tokens?\b[^"]*) at the beginning of the next end step$/i.exec(s)) && !/\b(?:that|those|it|its|them|they|this)\b/i.test(m[1]!)) {
    const ability = parsePermanentAbilities(`At the beginning of the end step, ${m[1]!}.`, cardName);
    if (ability.triggers.length === 1 && ability.unknown.length === 0 && ability.triggers[0]!.effects.unknown.length === 0 && ability.triggers[0]!.effects.targets.length === 0) {
      result.effects.push({ type: "delayedNextEnd", body: m[1]!.charAt(0).toLowerCase() + m[1]!.slice(1) });
      return true;
    }
  }
  // Breathkeeper Seraph (don d'âme liée) : « When this creature dies, you may return it to the battlefield under its owner's control at the
  // beginning of your next upkeep. » : une capacité retardée (603.7) ; le « may » se décide à sa résolution, la carte doit être encore au cimetière.
  if ((m = /^(you may )?return (?:it|~) to the battlefield under its owner's control at the beginning of your next upkeep$/i.exec(s))) {
    result.effects.push({ type: "delayedNextUpkeep", who: "you", body: `${m[1] ? "you may " : ""}return ~ from your graveyard to the battlefield`, yours: true });
    return true;
  }
  if (/^at the beginning of your next upkeep, you may cast that card without paying its mana cost$/i.test(s) && result.effects.at(-1)?.type === "exileGraveyardCard") {
    result.effects.push({ type: "delayedCastExiled", target: (result.effects.at(-1) as Extract<Effect, { type: "exileGraveyardCard" }>).target });
    return true;
  }
  // Jace, Telepath Unbound : « You may cast target instant or sorcery card from your graveyard this turn. »
  if ((m = /^you may cast (target .+? card) from your graveyard this turn$/i.exec(s)) && parseGraveyardTarget(`${m[1]!} from your graveyard`)) {
    const filter = parseGraveyardTarget(`${m[1]!} from your graveyard`)!;
    result.effects.push({ type: "castFromGraveyardTurn", target: target({ label: graveyardLabel(filter), graveyard: filter }) });
    return true;
  }
  // Diluvian Primordial : « for each opponent, you may cast up to one target instant or sorcery card from that player's graveyard without paying its mana cost ».
  if ((m = /^for each opponent, you may cast up to one target (.+? card) from that player's graveyard without paying its mana cost$/i.exec(s)) && parseGraveyardTarget(`target ${m[1]!} from an opponent's graveyard`)) {
    const filter = parseGraveyardTarget(`target ${m[1]!} from an opponent's graveyard`)!;
    result.effects.push({ type: "castGraveyardFree", target: target({ label: graveyardLabel(filter), graveyard: filter, upTo: true, perOpponent: true }), each: true });
    return true;
  }
  // Wrexial, the Risen Deep : « you may cast target instant or sorcery card from that player's graveyard without paying its mana cost » (le joueur blessé).
  if ((m = /^(?:you may )?cast target (.+? card) from that player's graveyard without paying its mana cost$/i.exec(s)) && parseGraveyardTarget(`target ${m[1]!} from a graveyard`)) {
    const filter = parseGraveyardTarget(`target ${m[1]!} from a graveyard`)!;
    result.effects.push({ type: "castGraveyardFree", target: target({ label: `${graveyardLabel(filter)} (du joueur blessé)`, graveyard: filter, eventPlayer: true }) });
    return true;
  }
  // Torrential Gearhulk : « You may cast target instant card from your graveyard without paying its mana cost. » (lancé pendant la résolution).
  if ((m = /^(?:you may )?cast (target .+) without paying its mana cost$/i.exec(s)) && parseGraveyardTarget(m[1]!)) {
    const filter = parseGraveyardTarget(m[1]!)!;
    if (!filter.types.includes("land") || filter.types.length > 1) {
      result.effects.push({ type: "castGraveyardFree", target: target({ label: graveyardLabel(filter), graveyard: filter }) });
      return true;
    }
  }
  // Malcolm, Alluring Scoundrel : « you may cast the discarded card without paying its mana cost » (la carte défaussée par la phrase précédente).
  if (/^you may cast the discarded card without paying its mana cost$/i.test(s) && result.effects.some((e) => e.type === "discardChoose")) {
    result.effects.push({ type: "castLastFree", from: "discarded" });
    return true;
  }
  // Rona, Herald of Invasion : « that source's controller exiles a card from their hand at random. If it's a land card, you may put it onto the battlefield under your control. Otherwise, you may cast it without paying its mana cost. »
  if (/^that source's controller exiles a card from their hand at random$/i.test(s)) {
    result.effects.push({ type: "exileHandRandom", who: "event" });
    return true;
  }
  if (
    /^if it's a land card, you may put it onto the battlefield under your control$/i.test(s) &&
    result.effects.at(-1)?.type === "exileHandRandom" &&
    /^otherwise, you may cast it without paying its mana cost$/i.test((sentences[sentences.indexOf(sentence) + 1] ?? "").trim().replace(/\.$/, ""))
  ) {
    result.effects.push({ type: "castLastFree", from: "exiled", landToBattlefield: true });
    followUps.push(/^otherwise, you may cast it without paying its mana cost$/i);
    return true;
  }
  if (/^if (?:that spell|an? (?:instant or sorcery )?spell cast this way) would be put into (?:your|a|their|its owner.s) graveyard, exile it instead$/i.test(s)) {
    const last = result.effects.at(-1);
    if (last?.type === "castGraveyardFree" && /instant or sorcery/i.test(s)) last.exilSiSort = true;
    else if (/instant or sorcery/i.test(s)) return false;
    if (last?.type === "delayedCastExiled" || last?.type === "castEventCardFree" || last?.type === "castGraveyardFree" || last?.type === "castFromGraveyardTurn" || (last?.type === "playExiledThisTurn" && last.castOnly)) {
      last.exileInstead = true;
      return true;
    }
  }
  // Chandra, Torch of Defiance : « Exile the top card of your library. You may cast that card. If you don't, Chandra deals 2 damage to each opponent. »
  // Lancée pendant la résolution (608.2g, en payant ses coûts) ; la phrase suivante s'applique si le joueur y renonce.
  if (/^you may cast that card$/i.test(s) && result.effects.at(-1)?.type === "exileTop" && /^if you don't, (.+)$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim().replace(/\.$/, "") ?? "")) {
    const rest = /^if you don't, (.+)$/i.exec(sentences[sentences.indexOf(sentence) + 1]!.trim().replace(/\.$/, ""))![1]!;
    const alt = parseSpellEffects(`${rest.charAt(0).toUpperCase()}${rest.slice(1)}.`, "~");
    if (alt.unknown.length === 0 && alt.targets.length === 0 && alt.effects.length > 0) {
      result.effects.push({ type: "castThatExiledFree", paying: true, ifNotCast: alt.effects });
      followUps.push(/^if you don't, .+$/i);
      return true;
    }
  }
  if (/^(?:you may )?cast that card without paying its mana cost$/i.test(s) && result.effects.at(-1)?.type === "revealUntil" && (result.effects.at(-1) as { to?: string }).to === "exile") {
    result.effects.push({ type: "castThatExiledFree" });
    return true;
  }
  // Amped Raptor : « You may cast that card by paying an amount of {E} equal to its mana value rather than paying its mana cost. » (coût alternatif, 118.9).
  if (/^(?:you may )?cast that card by paying an amount of \{E\} equal to its mana value rather than paying its mana cost$/i.test(s) && result.effects.at(-1)?.type === "revealUntil" && (result.effects.at(-1) as { to?: string }).to === "exile") {
    result.effects.push({ type: "castThatExiledFree", energyForMv: true });
    return true;
  }
  // Bismuth Mindrender : « You may cast that card by paying life equal to the spell's mana value rather than paying its mana cost. » (après « exiles cards … until … nonland card »).
  if (/^(?:you may )?cast that card by paying life equal to (?:the spell's|its) mana value rather than paying its mana cost$/i.test(s) && (result.effects.at(-1)?.type === "exileUntil" || (result.effects.at(-1)?.type === "revealUntil" && (result.effects.at(-1) as { to?: string }).to === "exile"))) {
    result.effects.push({ type: "castThatExiledFree", lifeForMv: true });
    return true;
  }
  if (/^(?:you may )?cast that card without paying its mana cost$/i.test(s) && result.effects.length === 0) {
    result.effects.push({ type: "castEventCardFree" });
    return true;
  }
  // Human Torch : « until end of turn, whenever he deals combat damage to an opponent, he deals that much damage to each other opponent ».
  if (/^until end of turn, whenever (?:he|she|it|~) deals combat damage to an opponent, (?:he|she|it|~) deals that much damage to each other opponent$/i.test(s)) {
    result.effects.push({ type: "grantTriggerSelf", text: "Whenever ~ deals combat damage to an opponent, ~ deals that much damage to each other opponent." });
    return true;
  }
  // Glimpse of Nature : « Whenever you cast a creature spell this turn, draw a card. »
  if ((m = /^whenever you cast an? (creature|artifact|enchantment|instant|sorcery|planeswalker) spell this turn, (.+)$/i.exec(s))) {
    const body = parseSpellEffects(m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1), "~");
    if (body.unknown.length === 0 && body.targets.length === 0 && body.effects.length > 0) {
      result.effects.push({ type: "castTriggerThisTurn", types: [m[1]!.toLowerCase()], text: `Whenever you cast ${/^[aeiou]/i.test(m[1]!) ? "an" : "a"} ${m[1]!.toLowerCase()} spell, ${m[2]!}.` });
      return true;
    }
  }
  // Narset Transcendent : « When you next cast an instant or sorcery spell from your hand this turn, it gains rebound. » (603.7 : capacité retardée, une seule fois ; plusieurs types, depuis la main).
  if ((m = /^when you next cast an? ((?:creature|artifact|enchantment|instant|sorcery|planeswalker)(?: or (?:creature|artifact|enchantment|instant|sorcery|planeswalker))*) spell (from your hand )?this turn, (it gains rebound)$/i.exec(s))) {
    const types = m[1]!.toLowerCase().split(" or ");
    const text = `Whenever you cast ${/^[aeiou]/i.test(types[0]!) ? "an" : "a"} ${types.join(" or ")} spell${m[2] ? " from your hand" : ""}, ${m[3]!}.`;
    if (parsePermanentAbilities(text, "~").triggers.length === 1) {
      result.effects.push({ type: "castTriggerThisTurn", once: true, types, ...(m[2] ? { fromHand: true } : {}), text });
      return true;
    }
  }
  // Yuna, Grand Summoner : « When you next cast a creature spell this turn, that creature enters with two additional +1/+1 counters on it. » (603.7 : capacité retardée, une seule fois).
  if ((m = /^when you next cast an? (creature|artifact|enchantment|instant|sorcery|planeswalker) spell this turn, (.+)$/i.exec(s))) {
    const body = parseSpellEffects(m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1), "~");
    if (body.unknown.length === 0 && body.targets.length === 0 && body.effects.length > 0) {
      result.effects.push({ type: "castTriggerThisTurn", once: true, types: [m[1]!.toLowerCase()], text: `Whenever you cast ${/^[aeiou]/i.test(m[1]!) ? "an" : "a"} ${m[1]!.toLowerCase()} spell, ${m[2]!}.` });
      return true;
    }
  }
  // Okoye : « Whenever that creature attacks the monarch this turn, it gains double strike and trample until end of turn. »
  if ((m = /^whenever that creature attacks the monarch this turn, (?:it|that creature) (.+)$/i.exec(s)) && result.targets.length > 0) {
    result.effects.push({ type: "grantTrigger", target: result.targets.length - 1, text: `Whenever ~ attacks the monarch, ~ ${m[1]!}.` });
    return true;
  }
  // Strength of Will, Supernatural Stamina : « Until end of turn, target creature [you control] gets +2/+0 and gains deathtouch and "When ~ dies, return it to the battlefield…" »
  // (bonus numérique et mots-clés facultatifs, puis une capacité déclenchée donnée entre guillemets, ou seulement des mots-clés).
  if ((m = /^until end of turn, target creature( you control)?(?: with power (\d+) or greater)? (.+?)(?: and)?(?: "((?:When|Whenever) [^"]+?)\.?")?\.?$/i.exec(sentence.trim())) && (m[4] || /^gets /i.test(m[2]!))) {
    const mod = /^(?:gets ([+-]\d+)\/([+-]\d+))?(?:,? and |, )?(?:gains (.+))?$/i.exec(m[3]!.replace(/(?: and)? gains$/i, "").trim());
    const kws = mod?.[3] ? keywordList(mod[3]) : [];
    const plainKeywords = kws.every((k) => /^[a-z]+(?: strike)?$/.test(k) && !/^(?:all|the|its|your)$/.test(k));
    if (mod && (mod[1] || kws.length > 0 || m[4]) && plainKeywords) {
      const t = target({ label: m[2] ? `créature de force ${m[2]} ou plus` : "créature", permanent: { types: ["creature"], notTypes: [], ...(m[1] ? { controller: "you" as const } : {}), ...(m[2] ? { minPower: parseInt(m[2], 10) } : {}) } });
      result.effects.push({ type: "pumpTarget", target: t, power: mod[1] ? parseInt(mod[1], 10) : 0, toughness: mod[2] ? parseInt(mod[2], 10) : 0, keywords: kws });
      if (m[4]) result.effects.push({ type: "grantTrigger", target: t, text: `${m[4]}.` });
      return true;
    }
  }
  // The Darkness Crystal : « Put target creature card exiled with ~ onto the battlefield tapped under your control with two additional +1/+1 counters on it. »
  if ((m = new RegExp(`^put target (creature |artifact |enchantment |permanent )?card( with mana value X)? exiled with (?:~|this [a-z]+) onto the battlefield( tapped)? under your control(?: with ${NUM} additional \\+1/\\+1 counters? on it)?$`, "i").exec(s)) && (!m[4] || typeof amount(m[4]) === "number")) {
    const kind = m[1]?.trim().toLowerCase();
    const types = kind === "permanent" ? ["creature", "artifact", "enchantment", "land", "planeswalker", "battle"] : kind ? [kind] : undefined;
    const t = target({ label: kind === "creature" ? "carte de créature exilée avec cette source" : "carte exilée avec cette source", exiledWithSource: { ...(types ? { types } : {}), ...(m[2] ? { manaValueX: true } : {}) } });
    const n = m[4] ? (/^an?$/i.test(m[4]) ? 1 : (amount(m[4]) as number)) : 0;
    result.effects.push({ type: "fromGraveyard", target: t, to: "battlefield", fromExile: true, yourControl: true, ...(m[3] ? { tapped: true } : {}), ...(n > 0 ? { counters: { kind: "+1/+1", n } } : {}) });
    return true;
  }
  // Bronzebeak Foragers : « put target card with mana value X exiled with this creature into its owner's graveyard ».
  if ((m = /^put target card( with mana value X)? exiled with (?:~|this [a-z]+|it) into its owner's graveyard$/i.exec(s))) {
    result.effects.push({ type: "exiledToGraveyard", target: target({ label: "carte exilée avec cette créature", exiledWithSource: { ...(m[1] ? { manaValueX: true } : {}) } }) });
    return true;
  }
  // Karn, the Great Creator −2 : « You may reveal an artifact card you own from outside the game or choose a face-up artifact card you own in exile.
  // Put that card into your hand. » (sans réserve en Commander, seule la carte en exil est proposée ; choix à la résolution, pas une cible).
  if ((m = /^you may reveal an? (artifact|creature|enchantment|land|planeswalker|instant|sorcery) card you own from outside the game or choose a face-up (\w+) card you own in exile$/i.exec(s)) && m[1]!.toLowerCase() === m[2]!.toLowerCase() && /^put that card into your hand\.?$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) {
    result.effects.push({ type: "ownExiledToHand", types: [m[1]!.toLowerCase()] });
    followUps.push(/^put that card into your hand$/i);
    return true;
  }
  // Time Reaper : « put target face-up card they own in exile on the bottom of their library. If you do, you gain 3 life. »
  if (/^put target face-up card (?:they|that player) owns? in exile on the bottom of (?:their|its owner's) library$/i.test(s)) {
    const gain = /^if you do, you gain (\d+) life\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "");
    result.effects.push({ type: "exiledToBottom", target: target({ label: "carte face visible en exil de ce joueur", exiledOfEvent: true }), ...(gain ? { gainLife: parseInt(gain[1]!, 10) } : {}) });
    if (gain) followUps.push(/^if you do, you gain \d+ life$/i);
    return true;
  }
  // Vislor Turlough : « You may have an opponent gain control of it. If you do, it's goaded for as long as they control it. » (701.15 :
  // provoquée par son ancien contrôleur tant que l'adversaire choisi la contrôle).
  if (/^(?:you may )?have an opponent gain control of (?:it|~)$/i.test(s) && /^if you do, (?:it's|~ is) goaded for as long as they control (?:it|~)\.?$/i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) {
    result.effects.push({ type: "donateSelfGoaded" });
    followUps.push(/^if you do, (?:it's|~ is) goaded for as long as they control /i);
    return true;
  }
  // Lavaclaw Reaches : « Until end of turn, ~ becomes a 2/2 black and red Elemental creature with "{X}: This creature gets +X/+0 until end of turn."
  // It's still a land. » : l'animation, puis la capacité entre guillemets donnée jusqu'à la fin du tour (couche 6).
  if ((m = /^(until end of turn, ~ becomes an? .+? creature) with "([^"]+?)\.?"\s*(it's still a land\.?)?$/i.exec(sentence.trim()))) {
    const base = parseSpellEffects(`${m[1]!}.${m[3] ? " It's still a land." : ""}`, cardName);
    const text = `${m[2]!.replace(/(^|: )~/g, "$1This creature").replace(/~/g, "this creature")}.`;
    const granted = parsePermanentAbilities(text, cardName);
    const one = granted.unknown.length === 0 && granted.statics.length === 0 && granted.triggers.length + granted.activated.length === 1 && [...granted.triggers, ...granted.activated].every((a) => a.effects.unknown.length === 0);
    if (one && base.unknown.length === 0 && base.targets.length === 0 && base.effects.length === 1 && base.effects[0]!.type === "animate") {
      result.effects.push(base.effects[0]!, { type: "grantTriggerSelf", text });
      return true;
    }
  }
  // Urza's Saga : « This Saga gains "{T}: Add {C}." » / « This Saga gains "{2}, {T}: Create a 0/0 … Construct … token …" » (capacité activée ou de mana donnée, sans durée : 611.2a).
  if ((m = /^~ gains "(\{[^"]+?)\.?"\.?$/i.exec(sentence.trim()))) {
    // Les citations imbriquées du texte Oracle sont entre apostrophes (« with 'This token gets +1/+1 …' ») : le moteur lit des guillemets.
    const inner = m[1]!.replace(/ with '([^']+)'$/, ' with "$1"');
    const text = /[.'"]$/.test(inner) ? inner : `${inner}.`;
    if (grantedTextsRead([text], sentence, cardName)) {
      result.effects.push({ type: "grantTriggerSelf", text, duration: "forever" });
      return true;
    }
  }
  // Summon: Primal Odin : « This creature gains "Whenever this creature deals combat damage to a player, that player loses the game." » (sans durée).
  if ((m = /^~ gains "((?:When(?:ever)?|At) .+?)\.?"\.?$/i.exec(sentence.trim()))) {
    const granted = parsePermanentAbilities(`${m[1]!}.`, cardName);
    if (granted.triggers.length === 1 && granted.unknown.length === 0 && granted.triggers[0]!.effects.unknown.length === 0) {
      result.effects.push({ type: "grantTriggerSelf", text: `${m[1]!}.`, duration: "forever" });
      return true;
    }
  }
  // Predators' Hour : « Until end of turn, creatures you control gain menace and "Whenever this creature deals combat damage …" » (mots-clés, puis la capacité).
  if ((m = /^until end of turn, (.+? you control) gain (?:([a-z ,]+?) and )?"(When(?:ever)? .+?)\.?"\.?$/i.exec(sentence.trim()) ?? /^(.+? you control) gain (?:([a-z ,]+?) and )?"(When(?:ever)? .+?)\.?" until end of turn\.?$/i.exec(sentence.trim()))) {
    const filter = parsePermanentFilter(m[1]!);
    const text = selfToTilde(`${m[3]!}.`, cardName);
    const granted = parsePermanentAbilities(text, cardName);
    const keywords = m[2] ? keywordList(m[2]) : [];
    const kwOk = keywords.every((k) => /^(?:menace|flying|trample|haste|deathtouch|lifelink|vigilance|first strike|double strike|hexproof|indestructible|reach)$/.test(k));
    if (filter && kwOk && granted.triggers.length === 1 && granted.unknown.length === 0 && granted.triggers[0]!.effects.unknown.length === 0) {
      if (keywords.length > 0) result.effects.push({ type: "grantAll", filter, keywords });
      result.effects.push({ type: "grantTriggerAll", filter, text });
      return true;
    }
  }
  // Divergent Growth : « Until end of turn, lands you control gain "{T}: Add one mana of any color." » (groupe fixé à la résolution, 611.2c).
  if ((m = /^until end of turn, (.+? you control) gain "(\{T\}: Add [^"]+?)\.?"\.?$/i.exec(sentence.trim()) ?? /^(.+? you control) gain "(\{T\}: Add [^"]+?)\.?" until end of turn\.?$/i.exec(sentence.trim()))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter && manaOptionsDetailed("", `${m[2]!}.`).length > 0) {
      result.effects.push({ type: "grantTriggerAll", filter, text: `${m[2]!}.` });
      return true;
    }
  }
  // Time Lord Regeneration : « Until end of turn, target Time Lord you control gains "When ~ dies, …" » (filtre quelconque, durée avant ou après).
  if ((m = /^until end of turn, (that creature|target [^"]+?) gains "(When(?:ever)? .+?)\.?"\.?$/i.exec(sentence.trim()) ?? /^(target [^"]+?) gains "(When(?:ever)? .+?)\.?" until end of turn\.?$/i.exec(sentence.trim()))) {
    const tf = /^target (.+)$/i.exec(m[1]!);
    const filter = tf ? (/^creature$/i.test(tf[1]!) ? { types: ["creature"], notTypes: [] } : parsePermanentFilter(tf[1]!)) : undefined;
    const t = tf ? (filter ? target({ label: permanentLabel(filter), permanent: filter }) : -1) : result.targets.length - 1;
    if (t >= 0) {
      result.effects.push({ type: "grantTrigger", target: t, text: `${m[2]!}.` });
      return true;
    }
  }
  // Kaya the Inexorable : « Put a ghostform counter on up to one target nontoken creature. It gains "When this creature dies or is put into exile, …" » (sans durée : pour toujours, 611.2a).
  if ((m = /^(?:it|that creature) gains "(When(?:ever)? .+?)\.?"$/i.exec(sentence.trim())) && result.targets.length > 0 && result.targets.at(-1)!.permanent && result.effects.at(-1)?.type !== "devientEnPlus" && (result.effects.at(-1) as { target?: number } | undefined)?.target === result.targets.length - 1) {
    const granted = parsePermanentAbilities(`${m[1]!}.`, "~");
    if (granted.triggers.length === 1 && granted.unknown.length === 0 && granted.triggers[0]!.effects.unknown.length === 0) {
      result.effects.push({ type: "grantTrigger", target: result.targets.length - 1, text: `${m[1]!}.`, forever: true });
      return true;
    }
  }
  // Descendants' Path : révélation du dessus, lancer gratuit s'il partage un type de créature avec une créature que l'on contrôle, sinon (ou si on ne la lance pas) dessous.
  if (/^reveal the top card of your library$/i.test(s)) {
    const i = sentences.indexOf(sentence);
    if (/^if it's a creature card that shares a creature type with a creature you control, you may cast it without paying its mana cost\.?$/i.test(sentences[i + 1]?.trim() ?? "") &&
      /^if you don't cast it, put it on the bottom of your library\.?$/i.test(sentences[i + 2]?.trim() ?? "")) {
      result.effects.push({ type: "revealTopCastSharingType" });
      followUps.push(/^if it's a creature card that shares a creature type with a creature you control, you may cast it without paying its mana cost$/i, /^if you don't cast it, put it on the bottom of your library$/i);
      return true;
    }
  }
  // The Seventh Doctor : « choose a card in your hand. Defending player guesses whether that card's mana value is greater than the number of
  // artifacts you control. If they guessed wrong, you may cast it without paying its mana cost. If you don't cast a spell this way, investigate. »
  if (/^choose a card in your hand$/i.test(s)) {
    const i = sentences.indexOf(sentence);
    const guess = /^defending player guesses whether that card's mana value is greater than the number of (.+?)\.?$/i.exec(sentences[i + 1]?.trim() ?? "");
    const wrong = /^if they guessed wrong, you may cast it without paying its mana cost\.?$/i.test(sentences[i + 2]?.trim() ?? "");
    const els = /^if you don't cast a spell this way, (.+?)\.?$/i.exec(sentences[i + 3]?.trim() ?? "");
    const filter = guess ? parsePermanentFilter(guess[1]!) : null;
    const rest = els ? parseSpellEffects(`${els[1]!.charAt(0).toUpperCase()}${els[1]!.slice(1)}.`, cardName) : null;
    if (filter && wrong && rest && rest.unknown.length === 0 && rest.targets.length === 0 && rest.effects.length > 0) {
      result.effects.push({ type: "guessHandCard", count: filter, ifNotCast: rest.effects });
      followUps.push(/^defending player guesses whether that card's mana value is greater than the number of .+$/i, /^if they guessed wrong, you may cast it without paying its mana cost$/i, /^if you don't cast a spell this way, .+$/i);
      return true;
    }
  }
  // Damia, Sage of Stone ; Kozilek, the Great Distortion : « if you have fewer than seven cards in hand, draw cards equal to the difference ».
  if ((m = new RegExp(`^if you have fewer than ${NUM} cards in hand, draw cards equal to the difference$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
    result.effects.push({ type: "draw", who: "you", count: { q: { handBelow: amount(m[1]!) as number } } });
    return true;
  }
  // Sandstone Oracle : « choose an opponent. If that player has more cards in hand than you, draw cards equal to the difference. »
  if (/^choose an opponent$/i.test(s) && /^if that player has more cards in hand than you, draw cards equal to the difference\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    const t = target({ label: "adversaire", player: true, opponent: true, choice: true });
    result.effects.push({ type: "draw", who: "you", count: { q: { handDifference: t } } });
    followUps.push(/^if that player has more cards in hand than you, draw cards equal to the difference$/i);
    return true;
  }
  if ((m = new RegExp(`^an opponent draws ${NUM} cards?$`, "i").exec(s))) {
    const who = { target: target({ label: "adversaire qui pioche", player: true, opponent: true, choice: true }) };
    result.effects.push({ type: "draw", who, count: amount(m[1]!) });
    return true;
  }
  return false;
}

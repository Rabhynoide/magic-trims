/**
 * Force et endurance, animation
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : inverser force et endurance, « becomes a N/N … creature », force et endurance de base, prolifération multiple, marqueurs déplacés ou retirés.
 * Effets produits : `switchPT`, `grantAll`, `pumpSelf`, `damageAttacked`, `token`, `animate`, `draw`, `proliferate`, `revealUntil`, `untapThisWay`, `eachPlayerTokenExiledPower`, `moveAllCounters`, `removeAllCounters`, `counterChosen`, `untapChosen`, `chooseParity`, `bounceAll`, `life`, `namedToken`, `setBasePT`.
 */
import { amount, COLORS, NUM, parsePermanentFilter, permanentLabel, playerTarget } from "../effects-filters.js";
import { parseToken } from "../effects-helpers.js";
import { parsePumpSentence } from "../effects-pump.js";
import { knownKeyword } from "../effects-support.js";
import { quantityOf } from "../effects-variable.js";
import { parseSpellEffects } from "../effects.js";
import { ATTACKS_EACH_COMBAT, CANT_BE_BLOCKED, NUMBER_WORDS, keywordList } from "../text.js";
import type { Lecture } from "./contexte.js";
import { RE_JUSQU_A_LA_FIN_DU_TOUR_VIRGULE } from "../motifs-phrases.js";

/** Force et endurance, animation : inverser force et endurance, « becomes a N/N … creature », force et endurance de base, prolifération multiple, marqueurs déplacés ou retirés. */
export function lireAnimation(c: Lecture): boolean {
  const { cardName, result, target, sentences, followUps } = c;
  let { s } = c;
  const { sentence, prev } = c;
  let m: RegExpExecArray | null;
  let mb: RegExpExecArray | null;
  // Reverse the Polarity : « Switch each creature's power and toughness until end of turn. »
  if ((m = /^switch each (.+?)'s power and toughness until end of turn$/i.exec(s)) && parsePermanentFilter(m[1]!)?.types.includes("creature")) {
    result.effects.push({ type: "switchPT", filter: parsePermanentFilter(m[1]!)! });
    return true;
  }
  // 701.10b : « double the power and toughness of each creature you control until end of turn » (Unnatural Growth, Zopandrel), « double target creature's power and
  // toughness » (Nylea's Colossus), « double ~'s power », « double its toughness », « double the power of each other creature you control » (God-Eternal Rhonas),
  // « double equipped creature's power » (Junk Jet) : un seul lecteur pour la force, l'endurance ou les deux, sur la source, l'événement, la créature équipée, une cible ou un groupe.
  if ((m = /^(?:until end of turn, )?double (?:the (power and toughness|power|toughness) of (.+?)|(.+?)(?:'s)? (power and toughness|power|toughness))(?: until end of turn)?( X times)?(?: and it gains (.+?)(?: until end of turn)?)?$/i.exec(s))) {
    const statWord = (m[1] ?? m[4])!.toLowerCase();
    const subject = (m[2] ?? m[3])!;
    const stat = statWord === "power" ? ("power" as const) : statWord === "toughness" ? ("toughness" as const) : undefined;
    const base = { type: "doublePt" as const, ...(stat ? { stat } : {}), ...(m[5] ? { timesX: true as const } : {}) };
    let sm: RegExpExecArray | null;
    const gains = m[6] ? keywordList(m[6]) : [];
    if (m[6] && (gains.length === 0 || !gains.every(knownKeyword))) return false;
    // « … and it gains first strike » : la même cible, sans modification de force (le doublement reste un effet à part).
    const grant = (t: number) => (gains.length ? [{ type: "pumpTarget" as const, target: t, power: 0, toughness: 0, keywords: gains }] : []);
    if ((sm = /^each (other )?(.+)$/i.exec(subject)) && parsePermanentFilter(sm[2]!)?.types.includes("creature")) {
      if (m[6]) return false;
      const filter = parsePermanentFilter(sm[2]!)!;
      result.effects.push({ ...base, filter, ...(sm[1] ? { other: true } : {}) });
      // God-Eternal Rhonas : « Those creatures gain vigilance until end of turn. » (les créatures doublées, sans la source).
      const next = /^those creatures gain (.+?) until end of turn\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? "");
      const kws = next ? keywordList(next[1]!) : [];
      if (next && kws.length > 0 && kws.every(knownKeyword)) {
        result.effects.push({ type: "grantAll", filter, keywords: kws, ...(sm[1] ? { others: true } : {}) });
        followUps.push(/^those creatures gain .+? until end of turn\.?$/i);
      }
      return true;
    }
    if ((sm = /^target (.+)$/i.exec(subject))) {
      const filter = parsePermanentFilter(sm[1]!);
      if (filter?.types.includes("creature")) {
        const t = target({ label: permanentLabel(filter), permanent: filter });
        result.effects.push({ ...base, target: t }, ...grant(t));
        return true;
      }
    } else if (!m[6] && /^(?:~|this creature|this permanent)$/i.test(subject)) {
      result.effects.push({ ...base, self: true });
      return true;
    } else if (/^(?:its|it)$/i.test(subject)) {
      if (result.targets.length > 0) {
        result.effects.push({ ...base, target: result.targets.length - 1 }, ...grant(result.targets.length - 1));
        return true;
      }
      if (m[6]) return false;
      result.effects.push({ ...base, event: true });
      return true;
    } else if (!m[6] && /^(?:equipped|enchanted) creature$/i.test(subject)) {
      result.effects.push({ ...base, attached: true });
      return true;
    }
  }
  // World War Hulk, Solidarity of Heroes : « Choose target creature you control. » / « Choose any number of target creatures. » : la cible seule, reprise par la phrase suivante (« its », « each of them »).
  if ((m = /^choose (any number of |X )?target (.+)$/i.exec(s)) && /\b(?:double|it|them)\b/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    // Dominion Infiltration : « Choose X target creatures … » : exactement X.
    const filter = parsePermanentFilter(m[2]!);
    if (filter) {
      target({ label: permanentLabel(filter), permanent: filter, ...(m[1] ? { anyNumber: true, distinct: true, ...(/^X/i.test(m[1]) ? { maxX: true, exactX: true } : {}) } : {}) });
      return true;
    }
  }
  // Celestial Mantle : « double its controller's life total » (701.10d : le contrôleur de la créature de l'événement gagne autant de points de vie qu'il en a).
  if (/^double (?:its|that creature's) controller's life total$/i.test(s) && result.targets.length === 0) {
    result.effects.push({ type: "life", who: "eventController", amount: { perPlayer: { count: { kind: "lifeTotal" } } } });
    return true;
  }
  // Reverse the Polarity : « Creatures can't be blocked this turn. » (toutes les créatures, sans cible).
  if ((m = /^(creatures(?: you control| your opponents control)?|(?:nontoken |attacking )?creatures you control|creatures named [^."]+?) can't be blocked this turn$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    result.effects.push({ type: "grantAll", filter: parsePermanentFilter(m[1]!)!, keywords: [CANT_BE_BLOCKED] });
    return true;
  }
  // Aeromoeba, Aquamoeba : « Discard a card: Switch this creature's power and toughness until end of turn. » (la source).
  if (/^switch (?:~|this (?:creature|permanent))'s power and toughness until end of turn$/i.test(s)) {
    result.effects.push({ type: "switchPT", self: true });
    return true;
  }
  // Twisted Image, Inside Out : « Switch target creature's power and toughness until end of turn. »
  if ((m = /^switch (?:~'s|target (.+?)'s) power and toughness until end of turn$/i.exec(s)) && m[1]) {
    const filter = parsePermanentFilter(m[1]);
    if (filter) {
      result.effects.push({ type: "switchPT", target: target({ label: permanentLabel(filter), permanent: filter }) });
      return true;
    }
  }
  // Myr Battlesphere : « this creature gets +X/+0 until end of turn and deals X damage to the player or planeswalker it's attacking ».
  if (/^~ gets \+X\/\+0 until end of turn and deals X damage to the player or planeswalker it's attacking$/i.test(s) && result.effects.some((e) => e.type === "tapUntappedX")) {
    const x = { q: { tappedThisWay: true as const } };
    result.effects.push({ type: "pumpSelf", power: 0, toughness: 0, x: { amount: x, power: true, toughness: false } }, { type: "damageAttacked", amount: x });
    return true;
  }
  // Overclocked Electromancer : « double its power until end of turn » (701.10d : il gagne +X/+0, X étant sa force à la résolution).
  if (/^double (?:its|~'s) power until end of turn$/i.test(s) && result.targets.length === 0) {
    result.effects.push({ type: "pumpSelf", power: 0, toughness: 0, x: { amount: { q: { stat: "power", of: "self" } }, power: true, toughness: false } });
    return true;
  }
  // Skyclave Apparition : « the exiled card's owner creates an X/X blue Illusion creature token, where X is the mana value of the exiled card ».
  if ((m = /^the exiled card's owner creates an (X\/X .+? creature token), where X is the mana value of the exiled card$/i.exec(s))) {
    const token = parseToken(m[1]!);
    if (token) {
      result.effects.push({ type: "token", count: 1, token, tapped: false, exiledOwner: true });
      return true;
    }
  }
  // Bident of Thassa : « Creatures your opponents control attack this turn if able » (les créatures présentes à la résolution, 611.2c).
  if ((m = /^creatures (.+?) attack this turn if able$/i.exec(s))) {
    const filter = parsePermanentFilter(`creatures ${m[1]!}`) ?? parsePermanentFilter(`creature ${m[1]!}`);
    if (filter) {
      result.effects.push({ type: "grantAll", filter, keywords: [ATTACKS_EACH_COMBAT] });
      return true;
    }
  }
  // Bespoke Battlewagon : « This Vehicle becomes an artifact creature until end of turn » (sa force et son endurance imprimées, comme équipé, 301.7b).
  if (/^~ becomes an artifact creature until end of turn$/i.test(s)) {
    result.effects.push({ type: "animate", self: true, keywords: [], types: ["Artifact"] });
    return true;
  }
  // Invasion Submersible : « This Vehicle becomes an artifact creature. » (sans durée : pour toujours, 611.2a).
  if (/^~ becomes an artifact creature$/i.test(s)) {
    result.effects.push({ type: "animate", self: true, keywords: [], types: ["Artifact"], duration: "forever" });
    return true;
  }
  // Eldrazi Mimic, Shapeshifter : « you may have this creature's base power and toughness become equal to that creature's power and toughness until end of turn ».
  if ((m = /^(?:you may )?have (?:~|this creature)'s base power and toughness become equal to (that creature's|its) power and toughness until end of turn$/i.exec(s)) && result.targets.length === 0) {
    const power = quantityOf(`${m[1]!} power`, -1);
    const toughness = quantityOf(`${m[1]!} toughness`, -1);
    if (power && toughness) {
      result.effects.push({ type: "setBasePT", selfPowerOnly: true, power, toughness });
      return true;
    }
  }
  // Belligerent Yearling : « you may have this creature's base power become equal to that creature's power until end of turn ».
  if ((m = /^(?:you may )?have (?:~|this creature)'s base power become equal to (that creature's|its) power until end of turn$/i.exec(s)) && result.targets.length === 0) {
    const stat = quantityOf(`${m[1]!} power`, -1);
    if (stat) {
      result.effects.push({ type: "setBasePT", selfPowerOnly: true, power: stat });
      return true;
    }
  }
  // Katsumasa, Tezzeret : « If it's not a Vehicle, it has base power and toughness 1/1 [until end of turn]. »
  if ((m = /^if it(?:'s not| isn't) a vehicle, it has base power and toughness (\d+)\/(\d+)(?: until end of turn)?$/i.exec(s)) && prev?.type === "animate") {
    prev.power = parseInt(m[1]!, 10);
    prev.toughness = parseInt(m[2]!, 10);
    prev.unlessVehicle = true;
    return true;
  }
  // Liquimetal Torque : « Target nonland permanent becomes an artifact in addition to its other types until end of turn » ; Argent Mutation, Memnarch :
  // la durée en tête ou absente (sans durée : pour toujours, 611.2a). « That creature becomes an artifact … » : la cible précédente.
  if ((m = /^(until end of turn, )?(target (.+?)|that creature|it) becomes an (artifact|enchantment) in addition to its other types( until end of turn)?$/i.exec(s))) {
    const filter = m[3] ? parsePermanentFilter(m[3]) : null;
    const prevTarget = !m[3] && result.targets.at(-1)?.permanent ? result.targets.length - 1 : -1;
    if ((m[3] && filter) || prevTarget >= 0) {
      const t = filter ? target({ label: permanentLabel(filter), permanent: filter }) : prevTarget;
      result.effects.push({ type: "addCardTypes", target: t, types: [m[4]!.toLowerCase() === "artifact" ? "Artifact" : "Enchantment"], ...(!m[1] && !m[5] ? { duration: "forever" as const } : {}) });
      return true;
    }
  }
  // Coward : « Target creature can't block this turn and becomes a Coward in addition to its other types until end of turn » (le nom de la
  // carte, remplacé par « ~ » à la lecture, est ici un sous-type).
  if ((m = /^target (.+?) (can't block this turn and )?becomes an? (~|[A-Z][a-z]+) in addition to its other (?:creature )?types until end of turn$/.exec(s.charAt(0).toLowerCase() + s.slice(1)))) {
    const filter = parsePermanentFilter(m[1]!);
    const subtype = m[3] === "~" ? cardName : m[3]!;
    if (filter?.types.includes("creature") && /^[A-Z][a-z]+$/.test(subtype)) {
      const t = target({ label: permanentLabel(filter), permanent: filter });
      if (m[2]) result.effects.push(...(parsePumpSentence("Target creature can't block this turn", () => t, () => t) ?? []));
      result.effects.push({ type: "animate", target: t, keywords: [], subtypes: [subtype] });
      return true;
    }
  }
  // Coercive Recruiter : « Gain control of target creature until end of turn. Untap that creature. Until end of turn, it gains haste and becomes a Pirate in addition to its other types. »
  if ((m = /^until end of turn, (?:it|that creature) gains ([a-z, ]+?) and becomes an? ([A-Z][a-z]+) in addition to its other (?:creature )?types$/.exec(s.charAt(0).toLowerCase() + s.slice(1))) && result.targets.at(-1)?.permanent?.types.includes("creature")) {
    const kws = keywordList(m[1]!);
    if (kws.length > 0 && kws.every(knownKeyword)) {
      result.effects.push({ type: "animate", target: result.targets.length - 1, keywords: kws, subtypes: [m[2]!] });
      return true;
    }
  }
  // Butch DeLoria : « Put a menace counter on another target creature. It becomes a Rogue in addition to its other types. » (sans durée : pour toujours, 611.2a).
  if ((m = /^(?:it|that creature) becomes an? ([A-Z][a-z]+) in addition to its other (?:creature )?types$/.exec(s.charAt(0).toLowerCase() + s.slice(1))) && result.targets.at(-1)?.permanent?.types.includes("creature")) {
    result.effects.push({ type: "animate", target: result.targets.length - 1, keywords: [], subtypes: [m[1]!], duration: "forever" });
    return true;
  }
  // Karn, the Great Creator : « Until your next turn, up to one target noncreature artifact becomes an artifact creature with power and toughness
  // each equal to its mana value. » (couches 4 et 7b ; la valeur est fixée à la résolution, 608.2h ; fin au prochain tour du lanceur, 611.2a).
  if ((m = /^(until your next turn, |until end of turn, )?(up to one )?target (.+?) becomes an artifact creature with (?:base )?power and (?:base )?toughness each equal to its mana value( until end of turn| until your next turn)?$/i.exec(s)) && (!!m[1] !== !!m[4])) {
    const filter = parsePermanentFilter(m[3]!);
    if (filter && filter.types.includes("artifact")) {
      const nextTurn = /next turn/i.test(m[1] ?? m[4]!);
      result.effects.push({ type: "animate", target: target({ label: permanentLabel(filter), permanent: filter, ...(m[2] ? { upTo: true } : {}) }), keywords: [], types: ["Artifact"], ptMv: true, ...(nextTurn ? { duration: "untilYourNextTurn" as const } : {}) });
      return true;
    }
  }
  // Oko, Thief of Crowns : « Target artifact or creature loses all abilities and becomes a green Elk creature with base power and toughness 3/3. »
  // (sans durée : pour toujours, 611.2a ; il garde ses autres types de carte mais perd ses types de créature et ses couleurs, couches 4 à 7b).
  if ((m = /^target (.+?) loses all abilities and becomes an? (white|blue|black|red|green) ([A-Z][a-z]+) creature with base power and toughness (\d+)\/(\d+)$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter) {
      result.effects.push({ type: "animate", target: target({ label: permanentLabel(filter), permanent: filter }), keywords: [], power: parseInt(m[4]!, 10), toughness: parseInt(m[5]!, 10), colors: [COLORS[m[2]!.toLowerCase()]!], subtypes: [m[3]!], replaceCreatureTypes: true, loseAbilities: true, duration: "forever" });
      return true;
    }
  }
  // Zur, Eternal Schemer : « Target non-Aura enchantment you control becomes a creature in addition to its other types and has base power and base toughness each equal to its mana value. »
  if ((m = /^target (.+?) becomes a creature in addition to its other types and has base power and base toughness each equal to its mana value$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter) {
      result.effects.push({ type: "animate", target: target({ label: permanentLabel(filter), permanent: filter }), keywords: [], duration: "forever", ptMv: true });
      return true;
    }
  }
  // « Target Vehicle becomes an artifact creature until end of turn » (Mech Hangar, Peacewalker Colossus, Mobilizer Mech),
  // « Until end of turn, target noncreature artifact you control becomes an artifact creature and gains flying » (Katsumasa).
  if (
    (m = /^(?:until end of turn, )?((?:up to one other |up to one |another )?)target (.+?) becomes an? (artifact creature|creature)( until end of turn)?(?: and gains (.+?))?(?: until end of turn)?$/i.exec(s)) &&
    keywordList(m[5] ?? "").every(knownKeyword)
  ) {
    const filter = parsePermanentFilter(m[2]!);
    if (filter) {
      const t = target({ label: permanentLabel(filter), permanent: filter, ...(/up to/i.test(m[1]!) ? { upTo: true } : {}), ...(/another|other/i.test(m[1]!) ? { another: true } : {}) });
      result.effects.push({ type: "animate", target: t, keywords: m[5] ? keywordList(m[5]) : [], ...(/until end of turn/i.test(s) ? {} : { duration: "forever" as const }) });
      return true;
    }
  }
  // Inspiring Call : « Draw a card for each creature you control with a +1/+1 counter on it. Those creatures gain indestructible until end of turn. »
  if ((m = /^those creatures (gains? .+|gets? .+)$/i.exec(s)) && prev && "count" in prev && typeof prev.count === "object" && "perPermanent" in prev.count && !prev.count.all) {
    const filter = prev.count.perPermanent;
    const inner = parseSpellEffects(`Creatures you control ${m[1]!}.`, cardName).effects;
    if (inner.length === 1 && inner[0]!.type === "grantAll" && filter.controller === "you") {
      result.effects.push({ ...inner[0]!, filter });
      return true;
    }
  }
  // Elspeth, Storm Slayer 0 : « Put a +1/+1 counter on each creature you control. Those creatures gain flying until your next turn. »
  if ((m = /^those creatures (gains? .+|gets? .+)$/i.exec(s)) && prev?.type === "counterAll" && prev.filter.controller === "you") {
    const inner = parseSpellEffects(`Creatures you control ${m[1]!}.`, cardName).effects;
    if (inner.length === 1 && inner[0]!.type === "grantAll") {
      result.effects.push({ ...inner[0]!, filter: prev.filter });
      return true;
    }
  }
  // Emeria Shepherd : « If that land is a Plains, you may return that nonland permanent card to the battlefield instead. »
  if ((m = /^[Ii]f that land is an? (Plains|Island|Swamp|Mountain|Forest), you may return (?:that [a-z -]+? card|it) to the battlefield instead$/.exec(s)) && prev?.type === "fromGraveyard" && prev.to === "hand" && !prev.battlefieldIfEvent) {
    prev.battlefieldIfEvent = m[1]!;
    return true;
  }
  // « It's still a land. » après une animation lue par un autre chemin (Obuun : « where X is … », lu par `parseFactoredQuantity`).
  if (/^(?:it's still a land|they're still lands)$/i.test(s) && prev?.type === "animate") return true;
  // Inkmoth Nexus, terrains-créatures : « ~ becomes a 1/1 Phyrexian Blinkmoth artifact creature with flying and infect until end of turn. It's still a land. »
  // Needle Spires : « Until end of turn, ~ becomes a 2/1 red and white Elemental creature with double strike. » ; Obuun : « up to one target land you
  // control becomes an X/X Elemental creature with trample and haste until end of turn, where X is Obuun's power » (X lu par `parseFactoredQuantity`) ;
  // Embodiment of Insight : « you may have target land you control become a 3/3 Elemental creature with haste until end of turn » ;
  // Waker of the Wilds, éveil : « That land becomes a 0/0 Elemental creature with haste » (sans durée : pour toujours, 611.2a).
  // Wrenn and Realmbreaker : « Up to one target land you control becomes a 3/3 Elemental creature with vigilance, hexproof, and haste until your next turn. » ;
  // Nissa, Who Shakes the World : « Put three +1/+1 counters on up to one target noncreature land you control. Untap it. It becomes a 0/0 Elemental
  // creature with vigilance and haste that's still a land. » (« it » : la cible précédente, un terrain ; sans durée : pour toujours, 611.2a).
  // Nissa, Vital Force : « Untap target land you control. Until your next turn, it becomes a 5/5 Elemental creature with haste. »
  const enTete = /^until your next turn, it (?=becomes )/i.test(s);
  const sl = s.replace(/ that's still a land$/, "").replace(/^until your next turn, it (?=becomes )/i, "It ");
  if (
    (m = /^(?:[Uu]ntil end of turn, )?(?:[Hh]ave )?(~|[Tt]hat land|It|(?:[Uu]p to one |[Aa]nother )?[Tt]arget (.+?)) becom(?:es|e) an? (\d+|X)\/(\d+|X) ((?:(?:white|blue|black|red|green)(?:,? and (?:white|blue|black|red|green))* )?)((?:[A-Z][a-z]+ )*)(artifact )?creature(?: with ([a-z ,]+?))?( until end of turn| until your next turn)?$/.exec(sl)) &&
    keywordList(m[8] ?? "").every(knownKeyword) &&
    (m[3] === m[4] || (m[3] !== "X" && m[4] !== "X")) &&
    (sl === s || m[1] !== "~")
  ) {
    const nextTurn = enTete || m[9] === " until your next turn";
    const timed = RE_JUSQU_A_LA_FIN_DU_TOUR_VIRGULE.test(s) || enTete || !!m[9];
    const who = m[1]!;
    const filter = m[2] ? parsePermanentFilter(m[2]) : null;
    const lastTarget = result.targets.length - 1;
    const lastIsLand = lastTarget >= 0 && !!result.targets[lastTarget]!.permanent?.types.includes("land");
    const ok =
      who === "~"
        ? timed && !nextTurn && !/^have /i.test(s.replace(RE_JUSQU_A_LA_FIN_DU_TOUR_VIRGULE, ""))
        : /^that land$/i.test(who)
          ? lastTarget >= 0 && !timed
          : who === "It"
            ? lastIsLand && (!timed || (enTete && !m[9]))
            : !!filter;
    if (ok) {
      const colors = (m[5] ?? "").trim().split(/,? and |, /).filter(Boolean).map((c) => COLORS[c]!);
      const subtypes = (m[6] ?? "").trim().split(" ").filter(Boolean);
      const pt = m[3] === "X" ? { power: 0, toughness: 0, ptX: true as const } : { power: parseInt(m[3]!, 10), toughness: parseInt(m[4]!, 10) };
      const on =
        who === "~"
          ? { self: true }
          : /^that land$/i.test(who) || who === "It"
            ? { target: lastTarget }
            : { target: target({ label: permanentLabel(filter!), permanent: filter!, ...(/^up to one/i.test(who) ? { upTo: true } : {}), ...(/^another/i.test(who) ? { another: true } : {}) }) };
      result.effects.push({
        type: "animate",
        ...on,
        ...pt,
        keywords: keywordList(m[8] ?? ""),
        ...(m[7] ? { types: ["Artifact"] } : {}),
        ...(subtypes.length > 0 ? { subtypes } : {}),
        ...(colors.length > 0 ? { colors } : {}),
        ...(!timed ? { duration: "forever" as const } : nextTurn ? { duration: "untilYourNextTurn" as const } : {}),
      });
      if (/^it's still a land\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) followUps.push(/^it's still a land$/i);
      return true;
    }
  }
  // Animations plus riches : Sarkhan the Masterless (« each planeswalker you control becomes a 4/4 red Dragon creature and gains flying »),
  // Gideon Jura (« ~ becomes a 6/6 Human Soldier creature that's still a planeswalker »), Vronos (« … and gains vigilance, indestructible,
  // and "This creature can't be blocked." »), Sparkshaper Visionary (« they become 3/3 blue Bird creatures with flying, hexproof, and "…" »).
  {
    // Gideon, Battle-Forged : « becomes a 4/4 Human Soldier creature with indestructible that's still a planeswalker » (même sens que l'ordre inverse).
    const sa = s.replace(/ creature with ([a-z ,]+?) (that's still an? (?:planeswalker|land))$/, " creature $2 with $1");
    const am = /^((?:[Uu]ntil end of turn, )?)(~|[Tt]hey|(?:[Ee]ach|[Aa]ll) (.+?)|(?:[Uu]p to one )?[Tt]arget (.+?)) becomes? (?:an? )?(\d+)\/(\d+) ((?:(?:white|blue|black|red|green)(?:,? and (?:white|blue|black|red|green))* )?)((?:[A-Z][a-z]+ )*)(artifact )?creatures?( that's still an? (?:planeswalker|land))?(?: with (.+?))?(?: and gains? (.+?))?( until end of turn)?$/.exec(sa);
    const split = (t: string | undefined): { keywords: string[]; abilities: string[] } | null => {
      if (!t) return { keywords: [], abilities: [] };
      const abilities = [...t.matchAll(/"([^"]+)"/g)].map((q) => q[1]!.replace(/~/g, "this creature"));
      const rest = t.replace(/,? (?:and )?"[^"]+"/g, "").replace(/,?\s*and\s*$/, "").trim();
      const keywords = rest ? keywordList(rest) : [];
      if (rest && (keywords.length === 0 || !keywords.every(knownKeyword))) return null;
      return { keywords, abilities };
    };
    const withPart = am ? split(am[11]) : null;
    const gainsPart = am ? split(am[12]) : null;
    const who = am?.[2] ?? "";
    // Nissa, Sage Animist : « Untap up to six target lands. They become 6/6 Elemental creatures. » : la série de cibles identiques qui précède.
    let runStart = result.targets.length - 1;
    const sameSpec = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
    while (runStart > 0 && sameSpec(result.targets[runStart - 1], result.targets.at(-1))) runStart--;
    const series = result.targets.length > 1 && runStart < result.targets.length - 1 && runStart >= 0;
    const lastAny = result.targets.length > 0 && (result.targets.at(-1)!.anyNumber || series);
    const filter = am?.[3] ? parsePermanentFilter(am[3]) : am?.[4] ? parsePermanentFilter(am[4]) : null;
    const timed = !!am && (!!am[1] || !!am[13]);
    const okSubject = who === "~" ? timed : /^they$/i.test(who) ? lastAny : !!filter;
    // Seulement les formes que la branche précédente ne lit pas (pluriel, « each », « that's still », « and gains », capacité entre guillemets).
    const richer = !!am && (/^they$|^(?:each|all) /i.test(who) || !!am[10] || !!am[12] || /"/.test(am[11] ?? ""));
    if (am && withPart && gainsPart && okSubject && richer) {
      const colors = (am[7] ?? "").trim().split(/,? and |, /).filter(Boolean).map((c) => COLORS[c]!);
      const subtypes = (am[8] ?? "").trim().split(" ").filter(Boolean);
      const on =
        who === "~"
          ? { self: true }
          : /^they$/i.test(who)
            ? { target: series ? runStart : result.targets.length - 1, each: true }
            : /^(?:each|all) /i.test(who)
              ? { filter: filter! }
              : { target: target({ label: permanentLabel(filter!), permanent: filter!, ...(/^up to one/i.test(who) ? { upTo: true } : {}) }) };
      const abilities = [...withPart.abilities, ...gainsPart.abilities];
      result.effects.push({
        type: "animate",
        ...on,
        power: parseInt(am[5]!, 10),
        toughness: parseInt(am[6]!, 10),
        keywords: [...withPart.keywords, ...gainsPart.keywords],
        ...(am[9] ? { types: ["Artifact"] } : {}),
        ...(subtypes.length > 0 ? { subtypes } : {}),
        ...(colors.length > 0 ? { colors } : {}),
        ...(abilities.length > 0 ? { abilities } : {}),
        ...(timed ? {} : { duration: "forever" as const }),
      });
      return true;
    }
  }
  // Sparkshaper Visionary : « choose any number of target planeswalkers you control » (les cibles, que la phrase suivante reprend par « they »).
  if ((m = /^choose any number of target (.+?)$/i.exec(s)) && /^(?:until end of turn, )?they /i.test(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) {
    const filter = parsePermanentFilter(m[1]!.replace(/s( you control)?$/i, "$1").replace(/s$/i, ""));
    if (filter) {
      target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true });
      return true;
    }
  }
  // Ascendant Spirit : « This creature becomes a Spirit Warrior with base power and toughness 2/3. » (sans durée : pour toujours, 611.2a ;
  // les nouveaux types de créature remplacent les anciens, 205.1b ; force et endurance de base en couche 7b).
  if ((m = /^~ becomes an? ((?:[A-Z][a-z]+ )*[A-Z][a-z]+) with base power and toughness (\d+)\/(\d+)$/.exec(s))) {
    result.effects.push({ type: "animate", self: true, duration: "forever", keywords: [], subtypes: m[1]!.split(" "), replaceCreatureTypes: true, power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10) });
    return true;
  }
  // Scale Up : « Until end of turn, target creature you control becomes a green Wurm with base power and toughness 6/4. » (surcharge : « each creature you control »).
  if ((m = /^[Uu]ntil end of turn, (?:target (.+?)|each (.+?)) becomes an? ((?:white|blue|black|red|green) )?([A-Z][a-z]+) with base power and toughness (\d+)\/(\d+)$/.exec(s))) {
    const filter = parsePermanentFilter(m[1] ?? m[2]!);
    if (filter && filter.types.includes("creature")) {
      const common = {
        keywords: [],
        power: parseInt(m[5]!, 10),
        toughness: parseInt(m[6]!, 10),
        subtypes: [m[4]!],
        replaceCreatureTypes: true,
        ...(m[3] ? { colors: [COLORS[m[3].trim().toLowerCase()]!] } : {}),
      };
      if (m[1]) result.effects.push({ type: "animate", target: target({ label: permanentLabel(filter), permanent: filter }), ...common });
      else result.effects.push({ type: "animate", filter, ...common });
      return true;
    }
  }
  // Zimone, All-Questioning : « create Primo, the Indivisible, a legendary 0/0 green and blue Fractal creature token, then … » (jeton nommé en tête).
  if ((m = /^[Cc]reate ([A-Z][\w'-]*(?: [A-Z][\w'-]*)*(?:, the [A-Z][\w'-]*)?), (an? (?:legendary )?\d+\/\d+ [a-z ]+?(?: [A-Z][a-z]+)+ creature token)(, then .+)?$/.exec(s))) {
    s = c.s = `Create ${m[2]!} named ${m[1]!}${m[3] ?? ""}`;
  }
  // Commander's Insight : « Target player draws X cards plus an additional card for each time they've cast a commander from the command zone this game. »
  if (/^target player draws X cards plus an additional card for each time they've cast a commander from the command zone this game$/i.test(s)) {
    const t = target({ label: "joueur", player: true });
    result.effects.push({ type: "draw", who: { target: t }, count: { q: { commanderCasts: t, plusX: true } } });
    return true;
  }
  // Expansion Algorithm : « Proliferate X times. »
  if ((m = /^proliferate (X|two|three|four|five) times$|^proliferate twice$/i.exec(s))) {
    result.effects.push({ type: "proliferate", times: m[1] ? amount(m[1]) : 2 });
    return true;
  }
  // Tromell, Seymour's Butler : « Proliferate X times, where X is the number of nontoken creatures you control that entered this turn. »
  if ((m = /^proliferate x times, where x is (.+)$/i.exec(s)) && quantityOf(m[1]!, -1) !== null) {
    result.effects.push({ type: "proliferate", times: quantityOf(m[1]!, -1)! });
    return true;
  }
  // Open the Way : « X can't be greater than the number of players in the game. »
  if (/^X can't be greater than the number of players in the game$/i.test(s)) {
    result.maxXPlayers = true;
    return true;
  }
  // Soul Immolation : « X can't be greater than the greatest toughness among creatures you control. »
  if ((m = /^X can't be greater than (the greatest (?:power|toughness) among .+)$/i.exec(s))) {
    const max = quantityOf(m[1]!, -1);
    if (max) {
      result.maxXAmount = max;
      return true;
    }
  }
  // Empty the Laboratory : « Sacrifice X Zombies, then reveal cards from the top of your library until you reveal a number of Zombie creature cards equal to the number of Zombies sacrificed this way.
  // Put those cards onto the battlefield and the rest on the bottom of your library in a random order. » (la phrase est coupée à « , then »).
  if ((m = /^sacrifice X ([A-Z][a-z]+)s$/i.exec(s)) && sentences.some((x) => /^(?:then )?reveal cards from the top of your library until you reveal a number of /i.test(x))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter) {
      result.effects.push({ type: "sacrificeAny", filter: { ...filter, controller: "you" }, count: "X" });
      return true;
    }
  }
  if (
    (m = /^reveal cards from the top of your library until you reveal a number of ([A-Z][a-z]+) creature cards equal to the number of \1s sacrificed this way$/i.exec(s)) &&
    result.effects.at(-1)?.type === "sacrificeAny" &&
    sentences.some((x) => /^put those cards onto the battlefield and the rest on the bottom of your library in a random order\.?$/i.test(x))
  ) {
    result.effects.push({ type: "revealUntil", types: ["creature"], subtype: m[1]!, to: "battlefield", count: "event" });
    followUps.push(/^put those cards onto the battlefield and the rest on the bottom/i);
    return true;
  }
  // Open the Way : « Reveal cards from the top of your library until you reveal X land cards. Put those land cards onto the battlefield tapped and the rest
  // on the bottom of your library in a random order. »
  if (
    (m = new RegExp(`^reveal cards from the top of your library until you reveal ${NUM} (land|creature|artifact|enchantment|nonland) cards$`, "i").exec(s)) &&
    // Old Stickfingers : « Put all creature cards revealed this way into your graveyard, then put the rest on the bottom of your library in a random order. »
    (mb = /^put (?:those|all) (?:land|creature|artifact|enchantment|nonland) cards (?:revealed this way )?(onto the battlefield( tapped)?|into your hand|into your graveyard)((?: and|, then put) the rest on the bottom of your library in a random order)?\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? "")) &&
    (mb[3] || /^(?:then )?put the rest on the bottom of your library in a random order\.?$/i.test(sentences[sentences.indexOf(sentence) + 2]?.trim() ?? ""))
  ) {
    if (!mb[3]) followUps.push(/^(?:then )?put the rest on the bottom of your library in a random order$/i);
    const kind = m[2]!.toLowerCase();
    result.effects.push({ type: "revealUntil", types: [kind === "nonland" ? "land" : kind], ...(kind === "nonland" ? { not: true } : {}), to: /hand/i.test(mb[1]!) ? "hand" : /graveyard/i.test(mb[1]!) ? "graveyard" : "battlefield", count: amount(m[1]!), ...(mb[2] ? { tapped: true } : {}) });
    followUps.push(/^put (?:those|all) (?:land|creature|artifact|enchantment|nonland) cards (?:revealed this way )?(?:onto the battlefield|into your hand|into your graveyard)/i);
    return true;
  }
  // Animist's Awakening : « untap those lands » (ceux que l'effet précédent a mis sur le champ de bataille).
  if (/^untap those lands$/i.test(s) && result.effects.at(-1)?.type === "digPicks") {
    result.effects.push({ type: "untapThisWay" });
    return true;
  }
  // Oversimplify (après « Exile all creatures. »).
  if ((m = /^each player creates an? (.+?) and puts a number of (\+1\/\+1) counters on it equal to the total power of creatures they controlled that were exiled this way$/i.exec(s)) && parseToken(m[1]!) && result.effects.at(-1)?.type === "exileAll") {
    result.effects.push({ type: "eachPlayerTokenExiledPower", token: parseToken(m[1]!)!, kind: m[2]! });
    return true;
  }
  // Nesting Grounds : « Move a counter from target permanent you control onto a second target permanent. » ; « Move a +1/+1 counter from target creature onto another target creature. »
  if ((m = /^move an? (counter|[+\-\/\d]+ counter|[a-z]+ counter) from target (.+?) onto (?:(?:another|a second) )?target (.+)$/i.exec(s)) && parsePermanentFilter(m[2]!) && parsePermanentFilter(m[3]!)) {
    const a = parsePermanentFilter(m[2]!)!;
    const b = parsePermanentFilter(m[3]!)!;
    const from = target({ label: permanentLabel(a), permanent: a, distinct: true });
    const kind = /^counter$/i.test(m[1]!) ? undefined : m[1]!.replace(/ counter$/i, "").toLowerCase();
    result.effects.push({ type: "moveCounter", from, to: target({ label: permanentLabel(b), permanent: b, distinct: true }), ...(kind ? { kind } : {}) });
    return true;
  }
  // The Ozolith : « You may move all counters from ~ onto target creature. » (la source, 122.5).
  if ((m = /^(?:you may )?move all counters from ~ onto target (.+)$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    const b = parsePermanentFilter(m[1]!)!;
    result.effects.push({ type: "moveAllCounters", from: -1, to: target({ label: permanentLabel(b), permanent: b }) });
    return true;
  }
  // Nexus Mentality : « Move all counters from target nonland permanent you control onto another target nonland permanent you control. »
  if ((m = /^move all counters from target (.+?) onto another target (.+)$/i.exec(s)) && parsePermanentFilter(m[1]!) && parsePermanentFilter(m[2]!)) {
    const a = parsePermanentFilter(m[1]!)!;
    const b = parsePermanentFilter(m[2]!)!;
    const from = target({ label: permanentLabel(a), permanent: a });
    result.effects.push({ type: "moveAllCounters", from, to: target({ label: permanentLabel(b), permanent: b, distinct: true }) });
    result.targets[from]!.distinct = true;
    return true;
  }
  // Thrull Parasite : « Remove a counter from target nonland permanent. » ; « Remove two +1/+1 counters from target creature. »
  if ((m = /^remove (an?|one|two|three|four|\d+) (?:([a-z+\/\d-]+) )?counters? from target (.+)$/i.exec(s)) && parsePermanentFilter(m[3]!)) {
    const f = parsePermanentFilter(m[3]!)!;
    const word = m[1]!.toLowerCase();
    const count = /^an?$/.test(word) ? 1 : (NUMBER_WORDS[word] ?? Number(word));
    result.effects.push({ type: "removeCounterTarget", target: target({ label: permanentLabel(f), permanent: f }), ...(m[2] ? { kind: m[2].toLowerCase() } : {}), count });
    return true;
  }
  // Nexus Mentality : « Remove all counters from target nonland permanent you control. Draw a card for each counter removed this way. »
  if ((m = /^remove all counters from target (.+)$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    const f = parsePermanentFilter(m[1]!)!;
    result.effects.push({ type: "removeAllCounters", target: target({ label: permanentLabel(f), permanent: f }) });
    return true;
  }
  if (/^draw a card for each counter removed this way$/i.test(s) && result.effects.at(-1)?.type === "removeAllCounters") {
    result.effects.push({ type: "draw", who: "you", count: { q: { countersRemoved: true } } });
    return true;
  }
  // White Plume Adventurer : « Untap a creature you control. » (aucune cible : choisie à la résolution).
  if ((m = /^untap (?:an?|another) ([^,]+?)$/i.exec(s)) && !/\btarget\b/i.test(m[1]!) && !/^(?:lands?|permanents?)\b/i.test(m[1]!)) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter && filter.types.length > 0) {
      result.effects.push({ type: "untapChosen", filter });
      return true;
    }
  }
  // Zimone's Hypothesis : « You may put a +1/+1 counter on a creature. » (aucune cible : choisie à la résolution).
  if ((m = /^(you may )?put an? (\+1\/\+1|-1\/-1) counter on an? (creature|creature you control|permanent you control|artifact or creature you control)$/i.exec(s) ?? /^(you may )?put an? (vigilance|flying|trample|lifelink|deathtouch|haste|reach|menace|indestructible|hexproof|first strike|double strike) counter on an? (creature you control)$/i.exec(s)) && parsePermanentFilter(m[3]!)) {
    result.effects.push({ type: "counterChosen", filter: parsePermanentFilter(m[3]!)!, kind: m[2]!.toLowerCase(), count: 1, ...(m[1] ? { optional: true } : {}) });
    return true;
  }
  // Zimone's Hypothesis : « Then choose odd or even. Return each creature with power of the chosen quality to its owner's hand. »
  if (/^(?:then )?choose odd or even$/i.test(s) && (m = /^return each (creature|nonland permanent) with power of the chosen quality to its owner's hand\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1] ?? ""))) {
    const at = result.effects.length;
    result.effects.push({ type: "chooseParity" }, { type: "bounceAll", filter: parsePermanentFilter(m[1]!)!, parityOf: at });
    followUps.push(/^return each (?:creature|nonland permanent) with power of the chosen quality to its owner's hand$/i);
    return true;
  }
  // Lifeblood Hydra : « you gain life and draw cards equal to its power » (une même quantité pour les deux).
  if ((m = /^you gain life and draw cards equal to (.+)$/i.exec(s))) {
    const q = quantityOf(m[1]!, result.targets.length - 1);
    if (q) {
      result.effects.push({ type: "life", who: "you", amount: q }, { type: "draw", who: "you", count: q });
      return true;
    }
  }
  // Hydroid Krasis : « you gain half X life and draw half X cards. Round down each time. » (107.1a).
  if (/^you gain half X life and draw half X cards$/i.test(s) && /^round down each time\.?$/i.test(sentences[sentences.indexOf(sentence) + 1] ?? "")) {
    const half = { q: { xPaid: true as const }, half: "down" as const };
    result.effects.push({ type: "life", who: "you", amount: half }, { type: "draw", who: "you", count: half });
    followUps.push(/^round down each time$/i);
    return true;
  }
  // The Goose Mother : « create half X Food tokens, rounded up ».
  if ((m = /^create half X (Food|Treasure|Clue|Blood|Map) tokens, rounded (up|down)$/i.exec(s))) {
    result.effects.push({ type: "namedToken", name: m[1]!, count: { q: { xPaid: true }, half: m[2]!.toLowerCase() as "up" | "down" }, tapped: false });
    return true;
  }
  // Warkite Marauder : « target creature defending player controls loses all abilities and has base power and toughness 0/1 until end of turn » (couches 6 et 7b).
  if ((m = /^target (.+?) loses all abilities(?: and has base power and toughness (\d+)\/(\d+))? until end of turn$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter && filter.types.includes("creature")) {
      const t = target({ label: permanentLabel(filter), permanent: filter });
      result.effects.push({ type: "loseAllAbilities", target: t });
      if (m[2]) result.effects.push({ type: "setBasePT", target: t, power: parseInt(m[2], 10), toughness: parseInt(m[3]!, 10) });
      return true;
    }
  }
  // Admiral Brass, Unsinkable : « Return target Pirate creature card … to the battlefield … It has base power and toughness 4/4. » (sans durée : pour toujours, 611.2a).
  if ((m = /^(?:it|that creature) has base power and toughness (\d+)\/(\d+)$/i.exec(s)) && result.targets.length > 0) {
    const last = result.effects.at(-1);
    const t = result.targets.length - 1;
    if ((last?.type === "fromGraveyard" && last.to === "battlefield" && last.target === t) || result.targets[t]!.permanent?.types.includes("creature")) {
      result.effects.push({ type: "setBasePT", target: t, power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10), duration: "forever" });
      return true;
    }
  }
  // Quandrix Charm : « Target creature has base power and toughness 5/5 until end of turn. » ; Biomass Mutation : « Creatures you control have
  // base power and toughness X/X until end of turn. » (613.4b, couche 7b).
  // Mass Diminish : « Creatures target player controls have base power and toughness 1/1 until your next turn » ; Will Kenrith : « up to two target
  // creatures each have base power and toughness 0/3 and lose all abilities until your next turn » (couches 6 et 7b, 611.2a).
  if ((m = /^(target (.+?) has|(?:(up to )?(one|two|three) target (.+?)s each have)|(.+?) have) base power and toughness (\d+|X)\/(\d+|X)( and loses? all abilities)? (until end of turn|until your next turn)$/i.exec(s.replace(/^until your next turn, (.+)$/i, "$1 until your next turn")))) {
    const pt = (v: string) => (v === "X" ? ("X" as const) : parseInt(v, 10));
    const next = /next turn/i.test(m[10]!) ? { duration: "untilYourNextTurn" as const } : {};
    const ofPlayer = m[6] ? /^(?:all |each )?(.+?) target (player|opponent) controls?$/i.exec(m[6]) : null;
    const filter = parsePermanentFilter(ofPlayer ? ofPlayer[1]!.replace(/^creatures$/i, "creature") : (m[2] ?? m[5] ?? m[6])!);
    const count = m[4] ? NUMBER_WORDS[m[4].toLowerCase()]! : 1;
    if (filter && filter.types.includes("creature") && !(ofPlayer && filter.controller) && (!m[9] || !ofPlayer)) {
      if (m[2] || m[4]) {
        for (let k = 0; k < count; k++) {
          const t = target({ label: permanentLabel(filter), permanent: filter, ...(m[4] ? { distinct: true } : {}), ...(m[3] ? { upTo: true } : {}) });
          if (m[9]) result.effects.push({ type: "loseAllAbilities", target: t, ...next });
          result.effects.push({ type: "setBasePT", target: t, power: pt(m[7]!), toughness: pt(m[8]!), ...next });
        }
      } else {
        result.effects.push({ type: "setBasePT", filter, power: pt(m[7]!), toughness: pt(m[8]!), ...next, ...(ofPlayer ? { ofTarget: result.targets.length } : {}) });
        if (ofPlayer) target(playerTarget(ofPlayer[2]!));
        // You Exist Only to Amuse : « creatures your opponents control have base power and toughness 1/1 and lose all abilities ».
        if (m[9]) result.effects.push({ type: "loseAllAbilities", filter, ...next });
      }
      return true;
    }
  }
  // Mirror Entity : « Until end of turn, creatures you control have base power and toughness X/X and gain all creature types. » (couches 4 et 7b ;
  // 611.2c : les créatures touchées sont celles contrôlées à la résolution ; 205.3m : tous les types de créature).
  if ((m = /^until end of turn, (.+?) have base power and toughness (\d+|X)\/(\d+|X) and gain all creature types$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    const pt = (v: string) => (v === "X" ? ("X" as const) : parseInt(v, 10));
    if (filter && filter.types.includes("creature") && filter.controller === "you") {
      result.effects.push({ type: "setBasePT", filter, power: pt(m[2]!), toughness: pt(m[3]!), allCreatureTypes: true });
      return true;
    }
  }
  // Tanazir Quandrix : « you may have the base power and toughness of other creatures you control become equal to ~'s power and toughness until end of turn ».
  if ((m = /^(?:you may )?have the base power and toughness of (other )?(.+?) become equal to ~'s power and toughness until end of turn$/i.exec(s)) && parsePermanentFilter(m[2]!)) {
    result.effects.push({ type: "setBasePT", filter: parsePermanentFilter(m[2]!)!, fromSource: true, ...(m[1] ? { exceptSelf: true } : {}) });
    return true;
  }
  // Allosaurus Shepherd : « Until end of turn, each Elf creature you control has base power and toughness 5/5 and becomes a Dinosaur in addition to its other creature types. »
  if ((m = /^until end of turn, each (.+?) has base power and toughness (\d+)\/(\d+) and becomes an? ([A-Z][a-z]+) in addition to its other creature types$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    if (filter && filter.types.includes("creature") && filter.controller === "you") {
      result.effects.push({ type: "animate", filter, keywords: [], power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10), subtypes: [m[4]!] });
      return true;
    }
  }
  // « Vehicles you control become artifact creatures until end of turn », « each noncreature artifact you control becomes a 4/4 artifact creature until end of turn ».
  // Tezzeret the Seeker : « Artifacts you control become artifact creatures with base power and toughness 5/5 until end of turn. »
  if ((m = /^(?:each |all )?(.+?) becomes? (?:an? )?(?:(\d+)\/(\d+) )?artifact creatures?(?: with base power and toughness (\d+)\/(\d+))? until end of turn$/i.exec(s))) {
    const filter = parsePermanentFilter(m[1]!);
    const p = m[2] ?? m[4], t = m[3] ?? m[5];
    if (filter && filter.controller === "you") {
      result.effects.push({ type: "animate", filter, keywords: [], ...(p ? { power: parseInt(p, 10), toughness: parseInt(t!, 10) } : {}) });
      return true;
    }
  }
  return false;
}

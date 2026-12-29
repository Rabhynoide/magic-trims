/**
 * Normalisation des bonus temporaires de force / d'endurance (611.2a, 613.4c) :
 * « [sujet] gets +N/+M [and gains <mots-clés>] until end of turn [and can't be blocked this turn] [for each … | , where X is …] ».
 *
 * Le sujet (la source, une ou plusieurs cibles, un groupe, les créatures d'un joueur ciblé), le bonus (nombres ou X),
 * les mots-clés conférés, la durée et la quantité variable sont lus séparément puis combinés : un effet n'a pas besoin
 * d'un motif par combinaison. Les briques communes servent : filtre (`parsePermanentFilter`), quantités (`countOf`,
 * `quantityOf`), mots-clés (`keywordList`, `KEYWORD_HELP`).
 *
 * Essayé en dernier recours (après les motifs particuliers et `parseGroupSentence`) : aucune phrase déjà lue ne change.
 */
import { amount, parsePermanentFilter, permanentLabel, playerTarget } from "./effects-filters.js";
import { knownKeyword } from "./effects-support.js";
import type { Amount, Effect, TargetSpec } from "./effects-types.js";
import { countOf, negate, quantityOf } from "./effects-variable.js";
import { restrictionKeyword } from "./restrictions-combat.js";
import { ALL_MUST_BLOCK, BLOCKS_EACH_COMBAT, blockMoreKeyword, ASSIGNS_NO_DAMAGE, ASSIGNS_TOUGHNESS, CANT_BLOCK_THIS, CANT_BE_BLOCKED_POWER_LE_2, CANT_BE_BLOCKED_EXCEPT_HASTE, CANT_BE_BLOCKED_EXCEPT_DEFENDER, CANT_BE_BLOCKED_EXCEPT_FLYING_REACH, CANT_BE_BLOCKED_EXCEPT_TYPE_PREFIX, ATTACKS_EACH_COMBAT, CANT_ATTACK, CANT_BE_BLOCKED, CANT_BE_REGENERATED, CANT_BLOCK, CAN_ATTACK_DESPITE_DEFENDER, MUST_BE_BLOCKED, keywordList, NUM } from "./text.js";
import { RE_SUFFIXE_QUI_CONTROLE } from "./motifs-phrases.js";

const PT = "([+-])(\\d+|X)\\/([+-])(\\d+|X)";

/** Bonus lu : partie fixe, et partie variable (X) appliquée à la force et / ou à l'endurance. */
interface Boost {
  power: number;
  toughness: number;
  x: { amount: Amount; power: boolean; toughness: boolean; toughnessOpposite?: true } | null;
}

/**
 * Le bonus « +N/+M » et sa quantité : X seul (le X payé), « where X is … », ou « for each … » (N et M multipliés).
 * `null` si la combinaison n'a pas de sens pour le moteur (signes différents sur X, quantité inconnue).
 */
function readBoost(ps: string, pv: string, ts: string, tv: string, forEach: string | undefined, whereX: string | undefined, lastTarget: number): Boost | null {
  const pX = /x/i.test(pv);
  const tX = /x/i.test(tv);
  if (forEach !== undefined) {
    if (pX || tX) return null;
    const p = parseInt(pv, 10);
    const t = parseInt(tv, 10);
    // « +2/+0 for each … », « -1/-1 for each … » : un seul multiplicateur et un seul signe pour les deux.
    const steps = [p ? { n: p, s: ps } : null, t ? { n: t, s: ts } : null].filter((v): v is { n: number; s: string } => v !== null);
    if (steps.length === 0 || steps.some((v) => v.n !== steps[0]!.n || v.s !== steps[0]!.s)) return null;
    const q = countOf(forEach);
    if (!q || typeof q !== "object") return null;
    const times = steps[0]!.n;
    const scaled: Amount = { ...q, times: (q.times ?? 1) * times };
    const signed = steps[0]!.s === "-" ? negate(scaled) : scaled;
    return signed === null
      ? null
      : {
          power: 0,
          toughness: 0,
          x: { amount: signed, power: p !== 0, toughness: t !== 0 },
        };
  }
  const fixed = (s: string, v: string) => (/x/i.test(v) ? 0 : (s === "-" ? -1 : 1) * parseInt(v, 10));
  if (!pX && !tX) return whereX === undefined ? { power: fixed(ps, pv), toughness: fixed(ts, tv), x: null } : null;
  // « +X/-X » (Chatterfang) : l'endurance reçoit l'opposé de la quantité (`toughnessOpposite`), X seul ; avec « where X is » / « for each » : non lu.
  if (pX && tX && ps !== ts) {
    if (whereX !== undefined) return null;
    return { power: 0, toughness: 0, x: { amount: ps === "-" ? negate("X")! : "X", power: true, toughness: true, toughnessOpposite: true } };
  }
  const sign = pX ? ps : ts;
  let q: Amount | null;
  if (whereX !== undefined) {
    q = quantityOf(whereX, lastTarget);
    if (q === null || typeof q === "number") return null;
  } else q = "X";
  const signed = sign === "-" ? negate(q) : q;
  if (signed === null) return null;
  return {
    power: fixed(ps, pv),
    toughness: fixed(ts, tv),
    x: { amount: signed, power: pX, toughness: tX },
  };
}

/** « and gains flying », « gains trample and » : mots-clés que le moteur connaît, sinon `null`. */
function readKeywords(text: string | undefined): string[] | null {
  if (!text) return [];
  const kws = keywordList(text);
  return kws.length > 0 && kws.every(knownKeyword) ? kws : null;
}

/** Lit une phrase de bonus temporaire ; `target` enregistre une cible et rend son numéro. */
export function parsePumpSentence(sentence: string, target: (spec: TargetSpec) => number, lastTarget: () => number): Effect[] | null {
  // « gains your choice of A, B, or C » (608.2d : choisi par le contrôleur à la résolution) : lu comme un bonus sans mot-clé, qui porte le choix.
  const choix = /^(.+?) (gains?) your choice of ([a-z ]+?(?:(?:,? or |, )[a-z ]+?)+)( until end of turn)?$/i.exec(sentence.replace(/\.$/, ""));
  if (choix) {
    const options = choix[3]!.toLowerCase().split(/,? or |, /).map((k) => k.trim()).filter(Boolean);
    const durAvant = /^until end of turn, /i.test(choix[1]!);
    if (options.length < 2 || !options.every((k) => knownKeyword(k)) || (!choix[4] && !durAvant)) return null;
    const read = parsePumpSentence(`${choix[1]!} gets +0/+0${durAvant ? "" : " until end of turn"}`, target, lastTarget);
    // Un seul objet ou un groupe (le même choix pour tous) ; plusieurs cibles choisiraient chacune à leur tour : non lu.
    const e = read?.length === 1 ? read[0]! : null;
    if (!e || (e.type !== "pumpSelf" && e.type !== "pumpTarget" && e.type !== "grantAll") || (e.type === "pumpTarget" && e.each)) return null;
    return [{ ...e, chooseKeyword: options }];
  }
  // Mot de capacité (207.2c, sans effet de jeu) : « Domain — Target creature gets +1/+1 … for each basic land type … ».
  let s = sentence.replace(/\.$/, "").replace(/^(?!choose )[A-Z][a-z']+(?: [a-z']+)? — (?=[A-Z])/, "");
  // « you may have target creature get +2/+0 until end of turn » (le « may » est porté par la capacité déclenchée) : « Have target … get ».
  s = s.replace(/^have ((?:another |up to one (?:other )?)?target .+?) get /i, "$1 gets ");
  // « Until end of turn, target creature gets +1/+1 and gains trample » : la durée en tête.
  let lead: string | null = null;
  const leading = /^until (end of turn|your next turn), (.+)$/i.exec(s);
  if (leading) {
    lead = leading[1]!;
    s = leading[2]!;
  }
  // Baldin : « up to one hundred target creatures » : au plus cent cibles, soit toutes les créatures en pratique (lu « any number of target »).
  s = s.replace(/^up to one hundred target /i, "any number of target ");
  // « Citizens you control get an additional +1/+1 » : « additional » ne change pas le bonus.
  s = s.replace(/\b(gets?) an additional (?=[+-])/i, "$1 ");
  // « Double the power of target creature », « Double target creature's power » (701.10a : +X/+0, X sa force à la résolution).
  const doubler = /^double (?:the power of ((?:up to one (?:other )?|another )?target [^']+?)|((?:up to one (?:other )?|another )?target [^']+?)'s power)( until end of turn)?$/i.exec(s);
  if (doubler && !!doubler[3] !== !!lead) {
    // La force peut être négative : le moteur la lit telle quelle à la résolution (`doubler`), sans la ramener à 0 (701.10c).
    const read = parsePumpSentence(`${(doubler[1] ?? doubler[2])!} gets +X/+0 until end of turn, where X is its power`, target, lastTarget);
    const e = read?.length === 1 ? read[0]! : null;
    return e?.type === "pumpTarget" ? [{ ...e, doubler: true }] : null;
  }
  // « … gains flying until end of turn » sans bonus chiffré : un bonus +0/+0 qui donne les mots-clés (le sujet est lu comme pour un bonus).
  if (!/\bgets? [+-]|\bloses?\b/i.test(s)) {
    const gain = /^(.+?) (gains?) ([a-z ,]+?)( until end of turn)?$/i.exec(s);
    if (gain && !!gain[4] !== !!lead && readKeywords(gain[3])?.length) s = `${gain[1]!} ${/^gains$/i.test(gain[2]!) ? "gets" : "get"} +0/+0 and ${gain[2]!} ${gain[3]!}${gain[4] ?? ""}`;
  }
  // Restrictions et obligations de combat jusqu'à la fin du tour (508.1c, 509.1b) : « Target creature can't block this turn »,
  // « Creatures without flying can't block this turn », « Target creature attacks this turn if able » : lues comme un bonus +0/+0.
  // Spara's Adjudicators : « Target creature an opponent controls can't attack or block until your next turn » ; Spin Engine : « Target creature can't block this creature this turn ».
  // Gingerbrute : « ~ can't be blocked this turn except by creatures with haste » ; Verdant Outrider : « ~ can't be blocked by creatures with power 2 or less this turn ».
  s = s.replace(/^(.+?) can't be blocked this turn except by ([^."]+)$/i, "$1 can't be blocked except by $2 this turn");
  // Doorman : « Until end of turn, target creature can't be blocked by creatures with power 2 or less and/or Walls. »
  if (/^end of turn$/i.test(lead ?? "") && /^[^"]+ can't be blocked(?: (?:except )?by [^."]+)?$/i.test(s) && !/\bgets? |\bgains? /i.test(s)) {
    s = `${s} this turn`;
    lead = null;
  }
  // Pym Particles, Deadly Allure : « target creature gains vigilance until end of turn and can't be blocked this turn » : un bonus +0/+0 qui porte les deux.
  if (!lead) s = s.replace(/^((?:~|.*?\btarget\b .+?|(?:creatures|[A-Z][a-z]+s) you control)) (gains?) ([a-z ,]+?) until end of turn and ((?:can't|must|can|attacks) .+? this turn(?: if able)?)$/i, (_m, subj: string, v: string, kw: string, fin: string) => `${subj} ${/s$/i.test(v) ? "gets" : "get"} +0/+0 and ${v} ${kw} until end of turn and ${fin}`);
  // Revenge of the Hunted : « Until end of turn, target creature gets +6/+6 and gains trample, and all creatures able to block it this turn do so. »
  const appat = /^(.*\btarget\b.*?),? and all creatures able to block it this turn do so$/i.exec(s);
  if (appat && !/\bable to block\b/i.test(appat[1]!)) {
    const base = parsePumpSentence(lead ? `until ${lead}, ${appat[1]!}` : appat[1]!, target, lastTarget);
    const e = base?.length === 1 ? base[0]! : null;
    return e?.type === "pumpTarget" ? [{ ...e, keywords: [...e.keywords, ALL_MUST_BLOCK] }] : null;
  }
  const duty = /^(.+?) (can't (?:attack|block)(?: or block)?(?: (?:this creature|~))?|can't be blocked(?= until your next turn$)|(?<=^(?:up to )?(?:two|three) target [^,]*)can't be blocked(?= this turn$)|can't be blocked by [^.,"]+?|can't be blocked except by [^.,"]+?|must be blocked|blocks?|can block (?:an additional (?:[a-z-]+ )?creatures?|any number of creatures)|attacks?)(?: this turn| until your next turn)(?: if able)?$/i.exec(s);
  // Rhonas's Stalwart : « ~ gets +1/+1 until end of turn and can't be blocked by creatures with power 2 or less this turn » est une seule phrase de bonus, pas une restriction seule.
  if (duty && !/\bgets?\b/i.test(duty[1]!) && !/\b(?:it|its|that|those|they|them)\b/i.test(duty[1]!.replace(/ with toughness greater than its power$/i, "")) && (!/^(?:attacks?|blocks?|must be blocked)$/i.test(duty[2]!) || /if able$/i.test(s))) {
    const plural = !/^(?:~|(?:enchanted|equipped) creature|(?:up to one (?:other )?|another )?target [^,]*)$/i.test(duty[1]!) || /^(?:up to )?(?:two|three|four|five|\d+) target /i.test(duty[1]!);
    const nextT = /until your next turn$/i.test(s);
    // Tower of Coireall : « by Walls » garde sa majuscule (un type de créature).
    const rest = duty[2]!.replace(/^.+?(?= by )|^[^]*$/i, (x) => x.toLowerCase()).replace(/ (?:this creature|~)$/, " this creature").replace(/^(attack|block)$/, "$1s");
    s = `${duty[1]!} ${plural ? "each get" : "gets"} +0/+0 ${nextT ? "until your next turn" : "until end of turn"} and ${rest} this turn${/if able$/i.test(s) ? " if able" : ""}`;
  }
  // « Target creature can't be regenerated this turn », « ~ can attack this turn as though it didn't have defender » : lus comme un bonus +0/+0.
  if (!/\bgets? [+-]/i.test(s)) s = s.replace(/^(.+?) (can't be regenerated this turn|can attack this turn as though (?:it|they) didn't have defender)$/i, (_m, subj: string, what: string) => {
    const plural = !/^(?:~|(?:enchanted|equipped) creature|(?:up to one (?:other )?|another )?target [^,]*)$/i.test(subj) || /^(?:up to )?(?:two|three|four|five|\d+) target /i.test(subj);
    return `${subj} ${plural ? "each get" : "gets"} +0/+0 until end of turn and ${/regenerated/i.test(what) ? "can't be regenerated this turn" : "can attack this turn as though it didn't have defender"}`;
  });
  // Bill the Pony : « Until end of turn, target creature you control assigns combat damage equal to its toughness rather than its power » : lu comme un bonus +0/+0 qui donne ce pseudo-mot-clé (510.1a).
  if (!/\bgets? [+-]/i.test(s)) s = s.replace(/^(.+?) assigns combat damage equal to its toughness rather than its power(?: this turn)?$/i, (_m, subj: string) => {
    const plural = !/^(?:~|(?:enchanted|equipped) creature|(?:up to one (?:other )?|another )?target [^,]*)$/i.test(subj) || /^(?:up to )?(?:two|three|four|five|\d+) target /i.test(subj);
    return `${subj} ${plural ? "each get" : "gets"} +0/+0 and gains ${ASSIGNS_TOUGHNESS}${lead ? "" : " until end of turn"}`;
  });
  // Master of Cruelties : « ~ assigns no combat damage this combat » : lu comme un bonus +0/+0 qui donne ce pseudo-mot-clé (510.1a). Approximation : jusqu'à la fin du tour (un seul combat par tour, hors phases de combat supplémentaires).
  if (!/\bgets? [+-]/i.test(s)) s = s.replace(/^(.+?) assigns no combat damage this (?:combat|turn)$/i, (_m, subj: string) => {
    const plural = !/^(?:~|(?:enchanted|equipped) creature|(?:up to one (?:other )?|another )?target [^,]*)$/i.test(subj) || /^(?:up to )?(?:two|three|four|five|\d+) target /i.test(subj);
    return `${subj} ${plural ? "each get" : "gets"} +0/+0 and gains ${ASSIGNS_NO_DAMAGE} until end of turn`;
  });
  // Perte de mots-clés (613.1f) : « Target creature loses flying until end of turn », « ~ loses defender and gains flying … »,
  // « ~ gains flying and loses trample » : lus comme un bonus +0/+0 qui donne et retire des mots-clés (gagnés d'abord).
  s = s.replace(/^(.+?) (?:gains?) ([a-z ,]+?) and (loses?) ([a-z ,]+?)( until end of turn| until your next turn)?$/i, (_m, subj: string, gain: string, verb: string, lose: string, dur: string | undefined) => `${subj} ${/^loses$/i.test(verb) ? "gets" : "get"} +0/+0 and gains ${gain} and loses ${lose}${dur ?? ""}`);
  if (!/\bgets? [+-]|\+0\/\+0/i.test(s)) s = s.replace(/^(.+?) (loses?) ([a-z ,]+?)(?: and gains? ([a-z ,]+?))?( until end of turn| until your next turn)?$/i, (_m, subj: string, verb: string, lose: string, gain: string | undefined, dur: string | undefined) => `${subj} ${/^loses$/i.test(verb) ? "gets" : "get"} +0/+0${gain ? ` and gains ${gain}` : ""} and loses ${lose}${dur ?? ""}`);
  // « gains trample and gets +X/+X » : l'ordre habituel.
  s = s.replace(new RegExp(`^(.+?) (gains?) ([a-z ,]+?) and (gets?) (${PT.replace(/\(/g, "(?:")})`, "i"), "$1 $4 $5 and $2 $3");
  const m = new RegExp(
    `^(.+?) (?:each )?(gets?) ${PT}(?: and gains? ([a-z ,]+?))?(?: and loses? ([a-z ,]+?))?( until end of turn| until your next turn)?( and can't be blocked this turn| and can't be blocked by [^.,"]+? this turn| and can't be blocked except by [^.,"]+? this turn| and blocks this turn if able| and can't block this creature this turn| and can block (?:an additional (?:[a-z-]+ )?creatures?|any number of creatures) this turn| and can't be regenerated this turn| and can attack this turn as though it didn't have defender| and must be blocked this turn if able| and can't attack this turn| and can't block this turn| and can't attack or block this turn| and attacks this turn if able)?(?: for each (.+)|, where X is (.+))?$`,
    "i",
  ).exec(s);
  if (!m) return null;
  const [, subject, verb, ps, pv, ts, tv, kwText, loseText, tail, extra, forEach, whereX] = m as unknown as string[];
  // Une seule durée, en tête ou en fin.
  if (!lead === !tail) return null;
  const nextTurn = /next turn/i.test(lead ?? tail ?? "");
  const keywords = readKeywords(kwText);
  if (!keywords) return null;
  const kws: string[] = keywords;
  const lose = loseText ? readKeywords(loseText) : [];
  if (!lose) return null;
  const loseField = lose.length > 0 ? { lose } : {};
  if (extra) {
    // Hedgewitch's Mask, Dread Charge : « can't be blocked (except) by <créatures> this turn », sauf les formes déjà nommées plus bas.
    const restriction = restrictionKeyword(extra.replace(/^ and | this turn$/gi, ""));
    const nommee = /power 2 or less this turn$|except by (?:creatures with (?:haste|defender|flying or reach)|snow creatures|(?!creatures)[A-Za-z]+s) this turn$/i.test(extra) && !/\band\/or\b/i.test(extra);
    if (/ can't be blocked (?:except )?by /i.test(extra) && !nommee) {
      if (!restriction) return null;
      keywords.push(restriction);
    }
    else if (/^ and blocks this turn/i.test(extra)) keywords.push(BLOCKS_EACH_COMBAT);
    else if (/regenerated/i.test(extra)) keywords.push(CANT_BE_REGENERATED);
    else if (/as though/i.test(extra)) keywords.push(CAN_ATTACK_DESPITE_DEFENDER);
    // Act of Heroism, Valor Made Real : « … and can block an additional creature this turn » (509.1a).
    else if (/^ and can block /i.test(extra)) {
      const k = blockMoreKeyword(extra.replace(/^ and | this turn$/gi, ""));
      if (!k) return null;
      keywords.push(k);
    }
    else if (/attacks this turn/i.test(extra)) keywords.push(ATTACKS_EACH_COMBAT);
    else if (/can't attack or block/i.test(extra)) keywords.push(CANT_ATTACK, CANT_BLOCK);
    else if (/can't attack/i.test(extra)) keywords.push(CANT_ATTACK);
    else if (/can't block this creature/i.test(extra)) keywords.push(CANT_BLOCK_THIS);
    else if (/can't block this/i.test(extra)) keywords.push(CANT_BLOCK);
    else if (/power 2 or less/i.test(extra)) keywords.push(CANT_BE_BLOCKED_POWER_LE_2);
    else if (/except by creatures with haste/i.test(extra)) keywords.push(CANT_BE_BLOCKED_EXCEPT_HASTE);
    else if (/except by creatures with defender/i.test(extra)) keywords.push(CANT_BE_BLOCKED_EXCEPT_DEFENDER);
    else if (/except by creatures with flying or reach/i.test(extra)) keywords.push(CANT_BE_BLOCKED_EXCEPT_FLYING_REACH);
    // Rime Transfusion : « can't be blocked this turn except by snow creatures » (supertype).
    else if (/except by snow creatures this turn$/i.test(extra)) keywords.push(`${CANT_BE_BLOCKED_EXCEPT_TYPE_PREFIX}snow`);
    // Departed Deckhand : « can't be blocked this turn except by Spirits » (un type de créature).
    else if (/except by [A-Za-z]+s this turn$/i.test(extra) && !/^creatures$/i.test(/except by ([A-Za-z]+s)/i.exec(extra)![1]!)) keywords.push(`${CANT_BE_BLOCKED_EXCEPT_TYPE_PREFIX}${/except by ([A-Za-z]+)s/i.exec(extra)![1]!.toLowerCase()}`);
    else keywords.push(/blocked this turn$/i.test(extra) && /can't/i.test(extra) ? CANT_BE_BLOCKED : MUST_BE_BLOCKED);
  }
  const subj = subject!;
  // « gets » pour un seul objet, « get » pour plusieurs (« Target creatures get … » n'est pas une tournure Oracle).
  const singular = /^gets$/i.test(verb!);
  // « for each creature blocking it » désigne la source : seulement pour « ~ ».
  if (forEach && /\b(?:it|its)\b/i.test(forEach) && subj !== "~") return null;

  // La source : « ~ gets +1/+0 until end of turn and can't be blocked this turn ».
  if (/^~$/.test(subj) && singular) {
    if (nextTurn) return null;
    const b = readBoost(ps!, pv!, ts!, tv!, forEach, whereX, -1);
    if (!b) return null;
    return [
      {
        type: "pumpSelf",
        power: b.power,
        toughness: b.toughness,
        keywords,
        ...loseField,
        ...(b.x ? { x: b.x } : {}),
      },
    ];
  }

  // L'hôte de l'Aura ou de l'Équipement : « Enchanted creature gets +1/+0 until end of turn » (Firebreathing), « Equipped creature gets +X/+0 » (Demonspine Whip),
  // « Enchanted creature can't block this turn » (Manacles of Decay).
  if (/^(?:enchanted|equipped) creature$/i.test(subj)) {
    if (!singular || nextTurn || /\bits?\b/i.test(`${forEach ?? ""} ${whereX ?? ""}`)) return null;
    const b = readBoost(ps!, pv!, ts!, tv!, forEach, whereX, -1);
    return b ? [{ type: "pumpAttached", power: b.power, toughness: b.toughness, ...(keywords.length > 0 ? { keywords } : {}), ...loseField, ...(b.x ? { x: b.x } : {}) }] : null;
  }

  // Une cible : « target creature », « up to one other target creature you control », « another target attacking creature ».
  let t: RegExpExecArray | null;
  if ((t = /^(up to one (?:other )?|another )?target (.+)$/i.exec(subj)) && !/\b(?:and|or)\b.*\btarget\b/i.test(subj)) {
    if (!singular) return null;
    const filter = parsePermanentFilter(t[2]!);
    if (!filter?.types.includes("creature")) return null;
    // « where X is its power » : la cible que la phrase va enregistrer (aucune cible n'est ajoutée si la lecture échoue).
    const b = readBoost(ps!, pv!, ts!, tv!, forEach, whereX, lastTarget() + 1);
    if (!b) return null;
    const i = target({
      label: permanentLabel(filter),
      permanent: filter,
      ...(/up to/i.test(t[1] ?? "") ? { upTo: true } : {}),
      ...(/other|another/i.test(t[1] ?? "") ? { another: true } : {}),
    });
    return [
      {
        type: "pumpTarget",
        target: i,
        power: b.power,
        toughness: b.toughness,
        keywords,
        ...loseField,
        ...(nextTurn ? { duration: "untilYourNextTurn" as const } : {}),
        ...(b.x ? { x: b.x } : {}),
      },
    ];
  }

  // Plusieurs cibles : « two target creatures each get … », « up to three target creatures each get … » (115.3 : toutes différentes).
  // Secret Tunnel : « Two target creatures you control that share a creature type » (le nom au pluriel peut être suivi d'un complément).
  if ((t = new RegExp(`^(up to )?${NUM} target (.+?)( that share a creature type)?$`, "i").exec(subj)) && /\bcreatures\b|s$/i.test(t[3]!)) {
    const n = amount(t[2]!);
    const filter = parsePermanentFilter(/\bcreatures\b/i.test(t[3]!) ? t[3]!.replace(/\bcreatures\b/i, "creature") : t[3]!.replace(/s$/i, ""));
    if (typeof n !== "number" || n < 2 || n > 10 || !filter?.types.includes("creature")) return null;
    const b = readBoost(ps!, pv!, ts!, tv!, forEach, whereX, -1);
    if (!b || (b.x && typeof b.x.amount === "object" && "q" in b.x.amount && "of" in b.x.amount.q)) return null;
    const out: Effect[] = [];
    for (let k = 0; k < n; k++) {
      const i = target({
        label: permanentLabel(filter),
        permanent: filter,
        distinct: true,
        ...(t[1] ? { upTo: true } : {}),
        ...(t[4] ? { shareCreatureType: true } : {}),
      });
      out.push({
        type: "pumpTarget",
        target: i,
        power: b.power,
        toughness: b.toughness,
        keywords,
        ...loseField,
        ...(nextTurn ? { duration: "untilYourNextTurn" as const } : {}),
        ...(b.x ? { x: b.x } : {}),
      });
    }
    return out;
  }

  // « any number of target creatures each get +1/+1 and gain trample until end of turn » (115.1, 601.2c).
  if ((t = /^any number of target (.+?)s$/i.exec(subj))) {
    const filter = parsePermanentFilter(t[1]!);
    if (!filter?.types.includes("creature")) return null;
    const b = readBoost(ps!, pv!, ts!, tv!, forEach, whereX, -1);
    if (!b) return null;
    const i = target({
      label: permanentLabel(filter),
      permanent: filter,
      anyNumber: true,
      distinct: true,
    });
    return [
      {
        type: "pumpTarget",
        target: i,
        power: b.power,
        toughness: b.toughness,
        keywords,
        each: true,
        ...(nextTurn ? { duration: "untilYourNextTurn" as const } : {}),
        ...(b.x ? { x: b.x } : {}),
      },
    ];
  }

  // Les créatures d'un joueur ciblé : « Creatures target player controls get -1/-1 until end of turn ».
  if ((t = /^(?:all |each )?(.+?) target (player|opponent) controls?$/i.exec(subj))) {
    const filter = parsePermanentFilter(t[1]!.replace(/^creatures$/i, "creature").replace(/^(.+) creatures$/i, "$1 creature"));
    if (!filter?.types.includes("creature") || filter.controller) return null;
    const read = group(filter, lastTarget() + 1);
    if (read) target(playerTarget(t[2]!));
    return read;
  }

  // Un groupe : « All creatures get -X/-X until end of turn, where X is … », « Creatures you control get +1/+0 until end of turn for each … ».
  if (/\b(?:target|it|its|they|them|that|those|this|each of|up to|he|she)\b/i.test(subj.replace(/ that's attacking one of your opponents$/i, ""))) return null;
  const others = /^(?:(?:all|each) )?other /i.test(subj);
  const filter = parsePermanentFilter(subj.replace(/^(?:all|each) /i, "").replace(/^other /i, ""));
  // « Land creatures you control get +X/+X » (Jyoti), « artifact creatures » : le type de créature est dans `alsoTypes`.
  // Shadowspear : « Permanents your opponents control lose hexproof and indestructible » (seule une perte de capacités vaut pour un non-créature).
  const perteSeule = !!filter && lose.length > 0 && kws.length === 0 && pv === "0" && tv === "0" && !forEach && !whereX;
  if (!perteSeule && !filter?.types.includes("creature") && !filter?.alsoTypes?.includes("creature")) return null;
  // Comme pour parseGroupSentence : un type de créature seul doit être marqué (« all », un contrôleur, « creatures »).
  if (filter.subtype && !(/^(?:all|each|attacking|blocking) /i.test(subj) || RE_SUFFIXE_QUI_CONTROLE.test(subj) || /\bcreatures?\b/i.test(subj))) return null;
  return group(filter!, undefined, others);

  function group(filter: NonNullable<ReturnType<typeof parsePermanentFilter>>, ofTarget?: number, others = false): Effect[] | null {
    const b = readBoost(ps!, pv!, ts!, tv!, forEach, whereX, -1);
    if (!b) return null;
    // Une partie fixe et une partie variable à la fois (« +X/+1 ») ne se lit pas pour un groupe.
    if (b.x && (b.power || b.toughness || b.x.toughnessOpposite)) return null;
    const xNeg = b.x ? (typeof b.x.amount === "object" ? !!b.x.amount.negative : b.x.amount === "-X") : false;
    const xs: "X" | "-X" = xNeg ? "-X" : "X";
    const xFrom: Amount | undefined = b.x && b.x.amount !== "X" && b.x.amount !== "-X" ? (typeof b.x.amount === "object" ? { ...b.x.amount, negative: false } : b.x.amount) : undefined;
    return [
      {
        type: "grantAll",
        filter,
        keywords: kws,
        ...loseField,
        power: b.x?.power ? xs : b.power,
        toughness: b.x?.toughness ? xs : b.toughness,
        ...(xFrom !== undefined ? { xFrom } : {}),
        ...(others ? { others: true } : {}),
        ...(nextTurn ? { duration: "untilYourNextTurn" as const } : {}),
        ...(ofTarget !== undefined ? { ofTarget } : {}),
      },
    ];
  }
}

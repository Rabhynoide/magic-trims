/**
 * Découpage d'une phrase Oracle en propositions (première brique d'une lecture « grammaticale » :
 * condition, puis une suite d'actions, chacune lue par les motifs existants).
 *
 * « Tap target creature an opponent controls and put a stun counter on it. » → « Tap target creature an opponent controls. »
 * + « Put a stun counter on it. ». « Then each player draws a card. » → « Each player draws a card. ».
 * La condition de tête (« If you control a Wizard, … », « If ~ was kicked, … ») est déjà retirée par `parseSpellEffects`
 * avant d'arriver ici : elle s'applique à toutes les propositions.
 *
 * Le découpage n'est essayé qu'en dernier recours, sur une phrase qu'aucun motif ne lit entière, et il n'est gardé que
 * si **chaque** proposition est lue (sinon la phrase reste « non reconnue », sans effet ni cible partiels).
 */

/** Verbes d'action à l'impératif (« draw », « put »…) qui peuvent ouvrir une proposition sans sujet. */
const ACTION = "blight|prevent|draw|discard|mill|scry|surveil|lose|put|create|return|exile|destroy|sacrifice|tap|untap|shuffle|search|reveal|attach|investigate|proliferate|populate|explore|connive|amass|venture into|goad|regenerate|transform|remove|double|manifest|incubate|clash|counter|endure|add";

/** Sujets explicites d'une proposition (le joueur ou l'objet qui agit). */
const SUBJECT = "you|it|~|they|that player|each player|each opponent|target player|target opponent|its controller|that creature|its owner";

/** Verbes à la troisième personne après un sujet explicite (« it deals », « you gain », « that creature gains »). */
const THIRD = `(?:${ACTION})s?|deals|gains?|gets|loses|draws|creates|fights|become`;

/** Début d'une proposition : verbe d'action, ou sujet explicite puis verbe. */
const START = `(?:(?:${ACTION})\\b|(?:${SUBJECT}) (?:${THIRD})\\b|you have no maximum hand size\\b)`;

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * Les propositions d'une phrase (sans le point final), ou `null` s'il n'y a rien à découper.
 * - « Then X » en tête : « X » (l'ordre des phrases suffit à dire « ensuite ») ;
 * - « X and Y », « X, and Y », « X, Y, and Z », « X and then Y » quand Y (et Z) commencent par un verbe d'action ;
 * - jamais quand une proposition de gauche est facultative (« you may X and Y ») : le choix porterait sur les deux.
 */
export function splitPropositions(s: string): string[] | null {
  // « Target player draws X cards and loses X life, where X is … » : la seconde proposition garde le même joueur (« and that player loses »).
  const text = s.trim().replace(/\.$/, "").replace(/^((?:target (?:player|opponent)|that player) \w+ [^,]*?) and (loses|gains|draws|mills|discards) /i, "$1 and that player $2 ");
  // In Garruk's Wake : « Destroy all creatures you don't control and all planeswalkers you don't control. » : un groupe, puis l'autre (même verbe).
  const deuxGroupes = /^(destroy|exile|tap|untap) all ([^,]+?) and all ([^,]+)$/i.exec(text);
  // Seulement quand chaque groupe dit qui le contrôle : « all blocking creatures and all blocked creatures » (Fight to the Death) a sa lecture propre (`anyOf`, simultanée).
  if (deuxGroupes && /\bcontrols?\b/i.test(deuxGroupes[2]!) && /\bcontrols?\b/i.test(deuxGroupes[3]!)) return [`${cap(deuxGroupes[1]!)} all ${deuxGroupes[2]!}`, `${cap(deuxGroupes[1]!)} all ${deuxGroupes[3]!}`];
  // Root Manipulation : « Until end of turn, creatures you control get +2/+2 and gain menace and "Whenever ~ attacks, you gain 1 life." » :
  // le bonus (avec ses mots-clés), puis la capacité citée, pour le même groupe et la même durée.
  const quotedGrant = /^(until end of turn, )?(.+?) (gets?) ([+-]\d+\/[+-]\d+(?: and gains? [a-z, ]+?)?) and (?:gains? )?("[^"]+")( until end of turn)?$/i.exec(text);
  if (quotedGrant && (quotedGrant[1] || quotedGrant[6])) {
    const verb = quotedGrant[3]!.toLowerCase() === "gets" ? "gains" : "gain";
    return [`${cap(quotedGrant[2]!)} ${quotedGrant[3]!} ${quotedGrant[4]!} until end of turn.`, `${cap(quotedGrant[2]!)} ${verb} ${quotedGrant[5]!} until end of turn.`];
  }
  // Perch Protection : « all permanents you control phase out, and until your next turn, your life total can't change and … » : la durée ne porte que sur la fin.
  const puisDuree = /^((?!until |for as long )[^,"]+ phase out), and (until your next turn, [^"]+)$/i.exec(text);
  if (puisDuree) return [`${cap(puisDuree[1]!)}.`, `${cap(puisDuree[2]!)}.`];
  // Un préfixe qui n'est pas une condition porte sur toute la phrase : coût (« As an additional cost to cast ~, discard a card and sacrifice a creature »),
  // durée (« Until end of turn, … »), répétition (« For each … ») : rien à couper.
  if (/^(?:as |until |during |for each |each time |starting )/i.test(text)) return null;
  // Ajani Steadfast : « Put a +1/+1 counter on each creature you control and a loyalty counter on each other planeswalker you control » (verbe sous-entendu).
  const elided = /^put ((?:an?|\w+) \S+ counters? on each .+?) and ((?:an?|\w+) \S+ counters? on each .+)$/i.exec(text);
  if (elided) return [`Put ${elided[1]}.`, `Put ${elided[2]}.`];
  // Sabertooth Mauler, Gwenna : « Put a +1/+1 counter on ~ and untap it » (le même objet).
  const etDegager = /^(put (?:an?|\w+) \S+ counters? on ~),? and untap (?:it|~)$/i.exec(text);
  if (etDegager) return [`${cap(etDegager[1]!)}.`, "Untap ~."];
  // Fae Offering : « Create a Clue token, a Food token, and a Treasure token » (des jetons nommés, chacun sa phrase).
  const jetons = /^(you )?create ((?:an? [A-Z][a-z]+ token(?:, |,? and )){1,4}an? [A-Z][a-z]+ token)$/i.exec(text);
  if (jetons) return jetons[2]!.split(/,? and |, /).map((x) => `Create ${x}.`);
  // Trygon Prime : « Put a +1/+1 counter on it and a +1/+1 counter on up to one other target attacking creature » (la source, puis une cible).
  const selfAndTarget = /^put ((?:an?|\w+) \S+ counters?) on (?:it|~) and ((?:an?|\w+) \S+ counters? on (?:up to \w+ )?(?:other )?target .+)$/i.exec(text);
  if (selfAndTarget) return [`Put ${selfAndTarget[1]!} on ~.`, `Put ${selfAndTarget[2]!}.`];
  // Arwen, Mortal Queen : « Put a +1/+1 counter and a lifelink counter on that creature and a +1/+1 counter and a lifelink counter on ~ » (plusieurs genres de marqueurs, éventuellement sur deux objets).
  const KIND = "(?:an?|\\w+) \\S+ counters?";
  const DEST = "(?:that creature|it|~|(?:another )?target [^,]+?)";
  const twoDest = new RegExp(`^put (${KIND}(?: and ${KIND})*) on (that creature|it|~) and (${KIND}(?: and ${KIND})*) on (that creature|it|~)$`, "i").exec(text);
  const oneDest = new RegExp(`^put (${KIND}(?: and ${KIND})+) on (${DEST})$`, "i").exec(text);
  const kindsOf = (list: string) => list.split(new RegExp(` and (?=${KIND})`, "i"));
  // Qarsi Revenant, Scavenged Brawler : « a flying counter, a deathtouch counter, and a lifelink counter on target creature ».
  const liste = new RegExp(`^put (${KIND}(?:, ${KIND})+,? and ${KIND}) on (${DEST})$`, "i").exec(text);
  if (liste) return liste[1]!.split(/,? and |, /i).map((k, i) => `Put ${k} on ${i === 0 ? liste[2]! : /^(?:another )?target /i.test(liste[2]!) ? "it" : liste[2]!}.`);
  if (twoDest) return [...kindsOf(twoDest[1]!).map((k) => `Put ${k} on ${twoDest[2]!}.`), ...kindsOf(twoDest[3]!).map((k) => `Put ${k} on ${twoDest[4]!}.`)];
  if (oneDest) return kindsOf(oneDest[1]!).map((k, i) => `Put ${k} on ${i === 0 ? oneDest[2]! : /^(?:another )?target /i.test(oneDest[2]!) ? "it" : oneDest[2]!}.`);
  // Gogo, Mysterious Mime : « ~ and that creature each get +2/+0 and gain haste until end of turn and attack this turn if able » : la même
  // proposition pour chacun des deux objets (verbes au singulier).
  const each = /^(~|it|that creature) and (~|it|that creature) each ((?:get|gain|lose|attack)\b.+)$/i.exec(text);
  if (each && each[1]!.toLowerCase() !== each[2]!.toLowerCase()) {
    const singular = each[3]!.replace(/\b(get|gain|lose|attack)\b/gi, "$1s");
    return [`${cap(each[1]!)} ${singular}.`, `${cap(each[2]!)} ${singular}.`];
  }
  // Kang Dynasty : « Target creature you control gets +1/+1 until end of turn for each card in your hand and can't be blocked this turn » (deux propositions, même cible).
  const pumpPer = /^((?:up to one )?target .+?) gets ([+-]\d+\/[+-]\d+ until end of turn for each .+?) and can't be blocked this turn$/i.exec(text);
  if (pumpPer) return [`${cap(pumpPer[1]!)} gets ${pumpPer[2]!}.`, "It can't be blocked this turn."];
  // Vampire Gourmand, Sahagin, Riverfall Mimic : « draw a card and ~ can't be blocked this turn », « put a +1/+1 counter on ~ and it can't be blocked this turn » (la source).
  const imblocable = /^((?!.*\b(?:target|may|unless|each|gets?|gains?)\b).+?) and (~|it|this creature|(?=can't))( ?can't be blocked this turn)$/i.exec(text);
  if (imblocable && (/^(?:~|this creature)$/i.test(imblocable[2]!) || /(?:~|this (?:creature|artifact))/i.test(imblocable[1]!))) return [`${cap(imblocable[1]!)}.`, "~ can't be blocked this turn."];
  // Possessed Goat, Olivia : « put a +1/+1 counter on that creature, it gains haste until end of turn, and it becomes a Vampire in addition to its other types ».
  const enPlus = /^((?!.*\b(?:may|if)\b)(?:put|untap) .+?),? and (it becomes .+ in addition to its other .+)$/i.exec(text);
  if (enPlus) return [...enPlus[1]!.split(/, (?=it gains )/i), enPlus[2]!].map((p) => `${cap(p)}.`);
  // Ivory Gargoyle, Waterspout Elemental : « … and you skip your next draw step / turn » (614.10).
  const etSaute = /^((?!.*\b(?:may|unless)\b).+?),? and (you skip your next (?:turn|draw step|untap step|combat phase))$/i.exec(text);
  if (etSaute) return [`${cap(etSaute[1]!)}.`, `${cap(etSaute[2]!)}.`];
  const then = /^then,? (.+)$/i.exec(text);
  if (then) return [`${cap(then[1]!)}.`];
  // « Draw a card, then you may put a land card from your hand onto the battlefield tapped » : une proposition facultative après « , then ».
  const thenMay = new RegExp(`^(.+?), then (you may (?:${ACTION})\\b.+)$`, "i").exec(text);
  if (thenMay && !/\b(?:may|unless|if|where|for each)\b/i.test(thenMay[1]!) && new RegExp(`^(?:${ACTION})\\b`, "i").test(thenMay[1]!)) return [`${cap(thenMay[1]!)}.`, `${cap(thenMay[2]!)}.`];
  // Points de coupe : « , and then », « and then », « , and », « and » devant un début de proposition ; « , » seulement dans une énumération qui finit par « , and ».
  // Death Cloud : « Each player loses X life, discards X cards, sacrifices X creatures of their choice » (énumération sans « and », sujet commun).
  const sansAnd = /^(?:each (?:player|opponent)|target (?:player|opponent)|that player) \w+s\b[^,]*, (?:\w+s\b[^,]*, )*\w+s\b/i.test(text) && new RegExp(`, (?:then )?(?:${ACTION})s?\\b`, "i").test(text);
  const serial = sansAnd || new RegExp(`, and (?:then )?${START}`, "i").test(text);
  const cut = new RegExp(`(?:,? and (?:then )?${serial ? `|, (?:then )?` : ""})(?=${sansAnd ? `(?:${ACTION})s?\\b|` : ""}${START})`, "gi");
  const pieces = text.split(cut).map((p) => p.trim()).filter(Boolean);
  if (pieces.length < 2) return null;
  // Une proposition facultative ou conditionnelle ne se coupe pas : « you may tap it and draw a card » n'est pas « tap it » + « draw a card ».
  if (pieces.slice(0, -1).some((p) => /\b(?:may|unless|if|where|for each)\b/i.test(p))) return null;
  // « You draw X cards and ~ deals X damage to each opponent, where X is … » : le X de la fin vaut pour toutes les propositions.
  // Chaque proposition reprend alors la définition de X (« You gain X life, where X is … » + « Put X +1/+1 counters on …, where X is … »).
  const whereX = /^(.+?),? (where X is .+)$/i.exec(pieces.at(-1)!);
  if (whereX && pieces.slice(0, -1).some((p) => /\bX\b/.test(p))) {
    if (pieces.slice(0, -1).some((p) => /\bwhere X is\b/i.test(p))) return null;
    return [...pieces.slice(0, -1), whereX[1]!].map((p) => `${cap(p)}, ${whereX[2]!}.`);
  }
  // « gets / gains » n'ouvrent une proposition qu'après un sujet explicite : « target creature gets +2/+2 and gains flying until end of turn » garde sa durée commune.
  return pieces.map((p) => `${cap(p)}.`);
}

/**
 * Une phrase entière (avec son point) découpée en propositions, ou `null`. Le préfixe de tête (mot de capacité « Metalcraft — »,
 * condition « If you control a Wizard, », « Otherwise, », ligne de dé « 1—9 | ») reste sur la première proposition : la condition
 * est alors lue comme d'habitude et porte sur toutes les propositions du découpage.
 */
export function splitSentence(sentence: string): string[] | null {
  const m = /^((?:[A-Z][\w' ]*? — )?(?:\d+(?:\s*[—–-]\s*\d+|\+)? \| )?(?:(?:if|otherwise)\b[^,]*, )?)(.+?)\.?$/i.exec(sentence.trim());
  if (!m) return null;
  const pieces = splitPropositions(m[2]!);
  if (!pieces) return null;
  if (!m[1]) return pieces;
  return [`${m[1]}${pieces[0]!.charAt(0).toLowerCase()}${pieces[0]!.slice(1)}`, ...pieces.slice(1)];
}

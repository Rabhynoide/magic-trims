import { NUM } from "../text.js";
/**
 * Jetons, Rôles et marqueurs
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`) : jetons Rôle, jetons copies, jetons nommés (Trésor, Indice…), jetons créatures et leurs suites, marqueurs sur une cible ou sur un groupe.
 * Effets produits : `roleToken`, `copyTarget`, `shieldCounter`, `namedToken`, `token`, `damage`, `counterTarget`, `counterAll`, `returnLinkedExile`.
 */
import { amount, COLORS, COUNTER_KIND_WORDS, parsePermanentFilter, permanentLabel, playerTarget } from "../effects-filters.js";
import { lireJetonsCopies } from "./jetons-copies.js";
import { counterKind, damageTarget, NAMED_TOKEN_RE, parseCopyExcept, parseToken, tokenGrant } from "../effects-helpers.js";
import type { Effect } from "../effects-types.js";
import { quantityOf } from "../effects-variable.js";
import { parseSpellEffects } from "../effects.js";
import { parsePermanentAbilities } from "../triggers.js";
import type { Lecture } from "./contexte.js";
import { eachOfThem } from "./outils.js";

/** Jetons, Rôles et marqueurs : jetons Rôle, jetons copies, jetons nommés (Trésor, Indice…), jetons créatures et leurs suites, marqueurs sur une cible ou sur un groupe. */
export function lireJetonsMarqueurs(c: Lecture): boolean {
  const { result, target, roleHost, sentences, followUps } = c;
  const { s } = c;
  const { sentence } = c;
  let m: RegExpExecArray | null;
  // Ezuri's Predation : « For each creature your opponents control, create a 4/4 … token. Each of those tokens fights a different one of those creatures. »
  if (/^each of those tokens fights a different one of those creatures$/i.test(s)) {
    const prev = result.effects.at(-1);
    if (prev?.type === "token" && typeof prev.count === "object" && "perPermanent" in prev.count) {
      result.effects.push({ type: "tokensFightDifferent", filter: prev.count.perPermanent });
      return true;
    }
  }
  // Pest Infestation : « Create twice X 1/1 … tokens » : la phrase « create X … » lue telle quelle, le nombre devenant deux fois le X payé (107.3).
  if ((m = /^create twice X (.+? tokens?\b.*)$/i.exec(s))) {
    const inner = parseSpellEffects(`Create X ${m[1]!}.`, c.cardName);
    const token = inner.effects[0];
    if (inner.unknown.length === 0 && inner.targets.length === 0 && inner.effects.length === 1 && token?.type === "token" && token.count === "X" && !inner.modes) {
      result.effects.push({ ...token, count: { q: { xPaid: true }, times: 2 } });
      return true;
    }
  }
  // Replicating Ring : « create eight colorless snow artifact tokens named Replicated Ring with "{T}: Add one mana of any color." »
  // Roxanne, Starfall Savant : « create a tapped colorless artifact token named Meteorite with "When this token enters, …" and "{T}: Add one mana of any color." » (plusieurs capacités entre guillemets).
  if ((m = new RegExp(`^(?:you )?create ${NUM} (tapped )?colorless (snow )?artifact tokens? named ([A-Z][\\w' -]*?) with ("[^"]+"(?:,? and "[^"]+")*)$`, "i").exec(s)) && typeof amount(m[1]!) === "number") {
    // « this token » désigne le jeton lui-même : son nom (lu ensuite comme soi-même, `selfToTilde`).
    const text = [...m[5]!.matchAll(/"([^"]+)"/g)].map((q) => q[1]!.replace(/\bthis token\b/gi, m![4]!)).join("\n");
    result.effects.push({ type: "customArtifactToken", name: m[4]!, count: amount(m[1]!), text, ...(m[3] ? { snow: true } : {}), ...(m[2] ? { tapped: true } : {}) });
    return true;
  }
  // Farid : « create a colorless artifact token named Scrap » ; Everquill Phoenix : « a red artifact token named Feather with "…" » ; Toggo : « a colorless Equipment artifact token named Rock with "…" and equip {1} ».
  if ((m = /^(?:you )?create an? (colorless|white|blue|black|red|green) ((?:[A-Z][a-z]+ )*)artifact token named ([A-Z][\w' -]*?)(?: with ("[^"]+")(?: and (equip \{\d+\}))?)?$/.exec(s.charAt(0).toLowerCase() + s.slice(1))) && (!m[5] || /\bEquipment\b/.test(m[2]!))) {
    const nom = m[3]!;
    // « this token » et « ~ » (« this creature » dans la capacité donnée) : le jeton par son nom, la créature équipée telle qu'écrite.
    const text = [...(m[4] ? [m[4].slice(1, -1).replace(/\bthis token\b/gi, nom).replace(/(?<=: |[.,] )~/g, "This creature").replace(/([^.'])$/, "$1.")] : []), ...(m[5] ? [m[5].replace(/^e/, "E")] : [])].join("\n");
    const lu = text ? parsePermanentAbilities(text, nom) : undefined;
    if (lu && lu.unknown.length > 0) return false;
    result.effects.push({ type: "customArtifactToken", name: nom, count: 1, text, ...(m[2] ? { subtype: m[2].trim() } : {}), ...(m[1] === "colorless" ? {} : { color: COLORS[m[1]!]! }) });
    return true;
  }
  // Vraska, Betrayal's Sting : « If target player has fewer than nine poison counters, they get a number of poison counters equal to the difference. »
  if ((m = new RegExp(`^if (target (?:player|opponent)) has fewer than ${NUM} poison counters, they get a number of poison counters equal to the difference$`, "i").exec(s)) && typeof amount(m[2]!) === "number") {
    result.effects.push({ type: "poison", who: { target: target(playerTarget(m[1]!)) }, count: 0, jusqua: amount(m[2]!) as number });
    return true;
  }
  // Tamiyo, Compleated Sage : « Create Tamiyo's Notebook, a legendary colorless Book artifact token with "Spells you cast cost {2} less to cast" and "{T}: Draw a card." »
  if ((m = /^(?:you )?create ([A-Z~][\w'~ -]*?), an? (legendary )?colorless (?:([A-Z][a-z]+) )?artifact token with ("[^"]+"(?:,? and "[^"]+")*)$/i.exec(s))) {
    const text = [...m[4]!.matchAll(/"([^"]+)"/g)].map((q) => q[1]!.replace(/[.]?$/, ".")).join("\n");
    // Le nom du jeton reprend celui de la carte (« Tamiyo's Notebook » : `selfToTilde` l'a remplacé par « ~ »).
    result.effects.push({ type: "customArtifactToken", name: m[1]!.replace(/~/g, c.cardName.split(",")[0]!), count: 1, text, ...(m[2] ? { legendary: true } : {}), ...(m[3] ? { subtype: m[3] } : {}) });
    return true;
  }
  if ((m = /^(?:you )?create an? ((?:white|blue|black|red|green)(?: and (?:white|blue|black|red|green))?) Aura enchantment token named ([A-Z][^.]+?) attached to (.+)$/.exec(s.charAt(0).toLowerCase() + s.slice(1))) &&
    (c.mm2 = /^that token has enchant creature and "(Enchanted creature [^"]+?)\.?"\.?$/i.exec(sentences[sentences.indexOf(sentence) + 1]?.trim() ?? "")) &&
    parsePermanentAbilities(`${c.mm2[1]!}.`, m[2]!).statics.length === 1 &&
    parsePermanentAbilities(`${c.mm2[1]!}.`, m[2]!).unknown.length === 0 &&
    (c.roleH = roleHost(m[3]!))) {
    // The Rani : « create a red Aura enchantment token named Mark of the Rani attached to another target creature. That token has enchant
    // creature and "Enchanted creature gets +2/+2 and is goaded." » (jeton Aura nommé, comme un Rôle sans le sous-type).
    const colors = m[1]!.split(" and ").map((c) => COLORS[c]!);
    result.effects.push({ type: "roleToken", role: m[2]!, host: c.roleH, custom: { colors, text: `Enchant creature\n${c.mm2[1]!}.` } });
    followUps.push(/^that token has enchant creature and "/i);
    return true;
  }
  if ((m = /^(?:you )?create an? (Cursed|Monster|Royal|Sorcerer|Virtuous|Wicked|Young Hero) Role token attached to (.+)$/i.exec(s)) && (c.roleH = roleHost(m[2]!))) {
    // Witch's Mark, Cursed Courtier : un jeton Aura « Role » attaché à une créature (111.10j-r).
    result.effects.push({ type: "roleToken", role: m[1]!.replace(/\b\w/g, (ch) => ch.toUpperCase()), host: c.roleH });
    return true;
  }
  if ((m = /^for each (creature .+?), create an? (Cursed|Monster|Royal|Sorcerer|Virtuous|Wicked|Young Hero) Role token attached to that creature$/i.exec(s)) && parsePermanentFilter(m[1]!)) {
    // Asinine Antics : un jeton Rôle par créature adverse.
    result.effects.push({ type: "roleToken", role: m[2]!.replace(/\b\w/g, (ch) => ch.toUpperCase()), host: { each: parsePermanentFilter(m[1]!)! } });
    return true;
  }
  if ((m = /^create a tapped and attacking token that's a copy of that creature(?:, except (.+))?$/i.exec(s)) && result.targets.at(-1)?.permanent && (!m[1] || parseCopyExcept(m[1]) !== null)) {
    // Delina, Wild Mage : « choose target creature you control, then roll a d20. 1—14 | Create a tapped and attacking token that's a copy of that creature, except … ».
    const except = m[1] ? parseCopyExcept(m[1]) : undefined;
    result.effects.push({ type: "copyTarget", target: result.targets.length - 1, ...(except ? { except } : {}), attacking: true });
    return true;
  }
  if (/^create one of those tokens$/i.test(s) && [...result.effects].reverse().find((e) => e.type === "copyTarget" || e.type === "token")?.type === "copyTarget") {
    // Delina : « 15—20 | Create one of those tokens » : le même jeton copie que la ligne précédente de la table.
    const last = [...result.effects].reverse().find((e) => e.type === "copyTarget")!;
    const { ifRoll: _row, ...copy } = last;
    result.effects.push(structuredClone(copy) as Effect);
    return true;
  }
  if ((m = /^create (a tapped and attacking |a tapped )?(?:a )?token that's a copy of (up to one )?(another |other )?target (.+?)(?:, except (.+))?$/i.exec(s.replace(/^create a tapped and attacking token/i, "create a tapped and attacking a token").replace(/^create a tapped token/i, "create a tapped a token"))) && parsePermanentFilter(m[4]!) && (!m[5] || parseCopyExcept(m[5]) !== null)) {
    // Quantum Misalignment : « …, except it isn't legendary » ; Extravagant Replication : « another target nonland permanent you control ».
    // Satya : « create a tapped and attacking token that's a copy of up to one other target nontoken creature you control ».
    const filter = parsePermanentFilter(m[4]!)!;
    const except = m[5] ? parseCopyExcept(m[5]) : undefined;
    // Romana II : « Create a tapped token that's a copy of target token that entered this turn. »
    result.effects.push({ type: "copyTarget", target: target({ label: permanentLabel(filter), permanent: filter, ...(m[3] ? { another: true } : {}), ...(m[2] ? { upTo: true } : {}) }), ...(except ? { except } : {}), ...(m[1] && /attacking/i.test(m[1]) ? { attacking: true } : m[1] ? { tapped: true } : {}) });
    return true;
  }
  // For the Common Good : « Create X tokens that are copies of target token you control. »
  if ((m = new RegExp(`^create (X|two|three|four|five) (tapped )?tokens that are copies of (another )?target (.+?)(?:, except (.+))?$`, "i").exec(s)) && parsePermanentFilter(m[4]!) && (!m[5] || parseCopyExcept(m[5]) !== null)) {
    const filter = parsePermanentFilter(m[4]!)!;
    const except = m[5] ? parseCopyExcept(m[5]) : undefined;
    result.effects.push({ type: "copyTarget", target: target({ label: permanentLabel(filter), permanent: filter, ...(m[3] ? { another: true } : {}) }), count: /^x$/i.test(m[1]!) ? "X" : (amount(m[1]!) as number), ...(except ? { except } : {}), ...(m[2] ? { tapped: true } : {}) });
    return true;
  }
  if (/^put a shield counter on a creature you control$/i.test(s)) {
    result.effects.push({ type: "shieldCounter" });
    return true;
  }
  if ((m = new RegExp(`^(?:you )?create (?:a|an|one) (tapped )?(${NAMED_TOKEN_RE}) tokens? and (?:a|an) (.+? tokens?(?: with .+)?)$`, "i").exec(s)) && parseToken(m[3]!)) {
    // Reckoner Bankbuster : « create a Treasure token and a 1/1 colorless Pilot creature token with "…" ».
    const name = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1).toLowerCase();
    result.effects.push({ type: "namedToken", name, count: 1, tapped: !!m[1] }, { type: "token", count: 1, token: parseToken(m[3]!)!, tapped: false });
    return true;
  }
  if ((m = new RegExp(`^(?:you )?create your choice of (?:a|an) (${NAMED_TOKEN_RE}) token, (?:a|an) (${NAMED_TOKEN_RE}) token,? or (?:a|an) (${NAMED_TOKEN_RE}) token$`, "i").exec(s))) {
    // The Third Doctor : « create your choice of a Clue token, a Food token, or a Treasure token » (choix à la résolution).
    const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    result.effects.push({ type: "namedToken", name: cap(m[1]!), orNames: [cap(m[2]!), cap(m[3]!)], count: 1, tapped: false });
    return true;
  }
  if ((m = new RegExp(`^(?:you )?create (?:a|an) (${NAMED_TOKEN_RE}) token or (?:a|an) (${NAMED_TOKEN_RE}) token$`, "i").exec(s))) {
    // Tireless Provisioner : « create a Food token or a Treasure token » (choix à la résolution).
    const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    result.effects.push({ type: "namedToken", name: cap(m[1]!), orName: cap(m[2]!), count: 1, tapped: false });
    return true;
  }
  if ((m = new RegExp(`^(?:you )?create ${NUM} (tapped )?(${NAMED_TOKEN_RE}) tokens?$`, "i").exec(s))) {
    const name = m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1).toLowerCase();
    result.effects.push({ type: "namedToken", name, count: amount(m[1]!), tapped: !!m[2] });
    return true;
  }
  if ((m = /^create X (tapped )?(.+? tokens?(?: with .+?)?), where X is (.+)$/i.exec(s)) && parseToken(m[2]!) && !/^X\//.test(m[2]!) && quantityOf(m[3]!, -1)) {
    // Ghalta and Mavren : « create X 1/1 white Vampire creature tokens with lifelink, where X is the number of other attacking creatures ».
    result.effects.push({ type: "token", count: quantityOf(m[3]!, -1)!, token: parseToken(m[2]!)!, tapped: !!m[1] });
    return true;
  }
  if ((m = /^create (?:a|an|one) (tapped and attacking |tapped )?(X\/X .+? tokens?(?: with .+?)?), where X is (.+)$/i.exec(s)) && parseToken(m[2]!) && quantityOf(m[3]!, -1)) {
    // Shark Typhoon : « create an X/X blue Shark creature token with flying, where X is that spell's mana value ».
    // Ghalta and Mavren : « create a tapped and attacking X/X green Dinosaur creature token with trample, where X is the greatest power among other attacking creatures ».
    result.effects.push({ type: "token", count: 1, token: parseToken(m[2]!)!, tapped: !!m[1], ...(/attacking/i.test(m[1] ?? "") ? { attacking: true } : {}), sizeX: quantityOf(m[3]!, -1)! });
    return true;
  }
  if ((m = /^create (?:a|an|one) (tapped )?(.+? tokens?) for each (.+)$/i.exec(s)) && parseToken(m[2]!) && parsePermanentFilter(m[3]!)) {
    result.effects.push({ type: "token", count: { perPermanent: parsePermanentFilter(m[3]!)! }, token: parseToken(m[2]!)!, tapped: !!m[1] });
    return true;
  }
  if ((m = /^(?:~|it) deals damage to (.+?) equal to (?:(twice|three times) )?the number of (.+)$/i.exec(s)) && damageTarget(m[1]!) && parsePermanentFilter(m[3]!)) {
    // Surgehacker Mech : « it deals damage equal to twice the number of Vehicles you control to target creature … ».
    result.effects.push({ type: "damage", target: target(damageTarget(m[1]!)!), amount: { perPermanent: parsePermanentFilter(m[3]!)!, ...(m[2] ? { times: /twice/i.test(m[2]) ? 2 : 3 } : {}) } });
    return true;
  }
  if ((m = /^(?:~|it) deals damage equal to (twice|three times) the number of (.+?) to (target .+)$/i.exec(s)) && damageTarget(m[3]!) && parsePermanentFilter(m[2]!)) {
    result.effects.push({ type: "damage", target: target(damageTarget(m[3]!)!), amount: { perPermanent: parsePermanentFilter(m[2]!)!, times: /twice/i.test(m[1]!) ? 2 : 3 } });
    return true;
  }
  if ((m = /^(?:~|it) deals damage equal to the number of (.+?) to (target .+)$/i.exec(s)) && damageTarget(m[2]!) && parsePermanentFilter(m[1]!)) {
    result.effects.push({ type: "damage", target: target(damageTarget(m[2]!)!), amount: { perPermanent: parsePermanentFilter(m[1]!)! } });
    return true;
  }
  // Find // Finality : « you may put two +1/+1 counters on a creature you control » (choix à la résolution, sans cible).
  if ((m = new RegExp(`^(you may )?put ${NUM} (\\+1/\\+1|-1/-1) counters? on an? (creature(?: you control)?)$`, "i").exec(s)) && /you control$/i.test(m[4]!) && parsePermanentFilter(m[4]!) && typeof amount(m[2]!) === "number") {
    result.effects.push({ type: "counterChoose", filter: parsePermanentFilter(m[4]!)!, kind: m[3]!, count: amount(m[2]!) as number, ...(m[1] ? { optional: true } : {}) });
    return true;
  }
  // The Wise Mothman : « put a +1/+1 counter on each of up to X target creatures, where X is the number of nonland cards milled this way ».
  if ((m = new RegExp(`^put ${NUM} (\\+1/\\+1|-1/-1) counters? on each of up to X target (.+), where X is the number of (?:nonland )?cards milled this way$`, "i").exec(s)) && parsePermanentFilter(m[3]!) && typeof amount(m[1]!) === "number") {
    const filter = parsePermanentFilter(m[3]!)!;
    result.effects.push({ type: "counterTarget", target: target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true, maxEventAmount: true }), kind: m[2]!, count: amount(m[1]!) as number, each: true });
    return true;
  }
  if ((m = new RegExp(`^put ${NUM} (\\+1/\\+1|-1/-1) counters? on each of up to X target (.+)$`, "i").exec(s)) && parsePermanentFilter(m[3]!) && typeof amount(m[1]!) === "number") {
    // Silkguard, Run the Play : « put a +1/+1 counter on each of up to X target creatures (you control) » : au plus X cibles (choisies au lancement).
    const filter = parsePermanentFilter(m[3]!)!;
    result.effects.push({ type: "counterTarget", target: target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true, maxX: true }), kind: m[2]!, count: amount(m[1]!) as number, each: true });
    return true;
  }
  // Sweet-Gum Recluse : « put three +1/+1 counters on each of any number of target creatures that entered this turn » (115.1, cibles choisies en mettant la capacité sur la pile).
  if ((m = new RegExp(`^put ${NUM} (\\+1/\\+1|-1/-1|${COUNTER_KIND_WORDS}) counters? on each of any number of (other )?target (.+)$`, "i").exec(s)) && parsePermanentFilter(m[4]!) && typeof amount(m[1]!) === "number") {
    const filter = parsePermanentFilter(m[4]!)!;
    result.effects.push({ type: "counterTarget", target: target({ label: permanentLabel(filter), permanent: filter, anyNumber: true, distinct: true, ...(m[3] ? { another: true } : {}) }), kind: m[2]!, count: amount(m[1]!) as number, each: true });
    return true;
  }
  if ((m = new RegExp(`^put ${NUM} (\\+1/\\+1|-1/-1|${COUNTER_KIND_WORDS}) counters? on each of up to ${NUM} target (.+)$`, "i").exec(s)) && parsePermanentFilter(m[4]!) && typeof amount(m[3]!) === "number") {
    // Katsumasa : « put a +1/+1 counter on each of up to three target noncreature artifacts » : autant de cibles facultatives.
    // The Caves of Androzani : « Put two stun counters on each of up to two target tapped creatures. »
    const filter = parsePermanentFilter(m[4]!)!;
    for (let i = 0; i < (amount(m[3]!) as number); i++) {
      result.effects.push({ type: "counterTarget", target: target({ label: permanentLabel(filter), permanent: filter, upTo: true }), kind: m[2]!, count: amount(m[1]!) as number });
    }
    return true;
  }
  if ((m = new RegExp(`^put ${NUM} (\\+1/\\+1|-1/-1) counters? on each (.+?) (target (?:player|opponent)) controls$`, "i").exec(s)) && parsePermanentFilter(m[3]!) && typeof amount(m[1]!) === "number") {
    // Collective Effort : « Put a +1/+1 counter on each creature target player controls. »
    const filter = parsePermanentFilter(m[3]!)!;
    result.effects.push({ type: "counterAll", filter, kind: m[2]!, count: amount(m[1]!) as number, player: target(playerTarget(m[4]!)) });
    return true;
  }
  if ((m = new RegExp(`^put ${NUM} (\\+1/\\+1|-1/-1) counters? on (target|each) (.+)$`, "i").exec(s)) && parsePermanentFilter(m[4]!)) {
    const filter = parsePermanentFilter(m[4]!)!;
    const count = amount(m[1]!) as number;
    if (m[3]!.toLowerCase() === "each") result.effects.push({ type: "counterAll", filter, kind: m[2]!, count });
    else result.effects.push({ type: "counterTarget", target: target({ label: permanentLabel(filter), permanent: filter }), kind: m[2]!, count });
    return true;
  }
  if ((m = new RegExp(`^put ${NUM} (${COUNTER_KIND_WORDS}) counters? on each of them$`, "i").exec(s)) && typeof amount(m[1]!) === "number" && eachOfThem(result.effects).length > 0) {
    // Succumb to the Cold, Donatello : « Tap one or two target creatures. Put a stun counter on each of them. » : une pose par cible de la phrase précédente.
    // Last Night Together : « Untap them. Put two +1/+1 counters on each of them. » : la phrase précédente vaut déjà pour toutes les cibles à partir de la sienne.
    const dernier = result.effects.at(-1) as { each?: boolean; fromIndex?: boolean };
    for (const t of eachOfThem(result.effects)) result.effects.push({ type: "counterTarget", target: t, kind: counterKind(m[2]!), count: amount(m[1]!) as number, ...(dernier.each || dernier.fromIndex ? { each: true } : {}) });
    return true;
  }
  if ((m = new RegExp(`^put ${NUM} (${COUNTER_KIND_WORDS}) counters? on (?:up to ${NUM} )?(other |another )?target (.+)$`, "i").exec(s)) && parsePermanentFilter(m[5]!) && typeof amount(m[1]!) === "number") {
    // « put a flying counter on target creature », « put three +1/+1 counters on up to one target creature », « put a +1/+1 counter on another target creature » :
    // le nombre de cibles (« up to two target creatures »), « another / other » et les marqueurs de mot-clé se lisent ici, une seule fois.
    const filter = parsePermanentFilter(m[5]!)!;
    const upTo = /^put \S+ .+? counters? on up to /i.test(s);
    const targetsCount = m[3] ? (amount(m[3]) as number) : 1;
    if (typeof targetsCount !== "number" || Number.isNaN(targetsCount)) {
      result.unknown.push(sentence);
      return true;
    }
    for (let i = 0; i < targetsCount; i++) {
      result.effects.push({
        type: "counterTarget",
        target: target({ label: permanentLabel(filter), permanent: filter, ...(upTo ? { upTo: true } : {}), ...(m[4] ? { another: true } : {}) }),
        kind: m[2]!.toLowerCase(),
        count: amount(m[1]!) as number,
      });
    }
    return true;
  }
  if ((m = new RegExp(`^put ${NUM} (${COUNTER_KIND_WORDS}) counters? on each (other )?(.+)$`, "i").exec(s)) && parsePermanentFilter(m[4]!) && typeof amount(m[1]!) === "number") {
    // « put a +1/+1 counter on each other creature you control » (Cathars' Crusade) : la source ne reçoit rien.
    result.effects.push({ type: "counterAll", filter: parsePermanentFilter(m[4]!)!, kind: m[2]!.toLowerCase(), count: amount(m[1]!) as number, ...(m[3] ? { other: true } : {}) });
    return true;
  }
  if ((m = /^[Cc]reate (?:a|an|one) (\d+\/\d+) ([A-Z][a-z]+) creature token that's all colors$/.exec(s)) && parseToken(`${m[1]!} white ${m[2]!} creature token`)) {
    // Planewide Celebration : « Create a 2/2 Citizen creature token that's all colors. »
    result.effects.push({ type: "token", count: 1, token: { ...parseToken(`${m[1]!} white ${m[2]!} creature token`)!, allColors: true, colors: ["W", "U", "B", "R", "G"] }, tapped: false });
    return true;
  }
  if ((m = /^[Cc]reate ([A-Z][\w'-]*(?: [A-Z][\w'-]*)*(?:, the(?: [A-Z][\w'-]*)+)?), an? (legendary )?(.+ creature token(?: with .+)?) that's all colors$/.exec(s)) && parseToken(m[3]!)) {
    // Mechtitan Core : « create Mechtitan, a legendary 10/10 Construct artifact creature token with flying, … that's all colors ».
    result.effects.push({ type: "token", count: 1, token: { ...parseToken(m[3]!)!, name: m[1]!, allColors: true, colors: ["W", "U", "B", "R", "G"], ...(m[2] ? { legendary: true } : {}) }, tapped: false });
    return true;
  }
  if (/^when that token leaves the battlefield, return all cards exiled with ~ except ~ to the battlefield tapped under their owners' control$/i.test(s) &&
    result.effects.at(-1)?.type === "token") {
    const token = (result.effects.at(-1) as Extract<Effect, { type: "token" }>).token;
    token.linkExile = true;
    token.abilities = [...(token.abilities ?? []), "When ~ leaves the battlefield, return all cards exiled with the permanent that created ~ to the battlefield tapped under their owners' control."];
    return true;
  }
  if (/^return all cards exiled with the permanent that created ~ to the battlefield tapped under their owners' control$/i.test(s)) {
    result.effects.push({ type: "returnLinkedExile" });
    return true;
  }
  if ((m = /^[Cc]reate ([A-Z][\w'-]*(?: [A-Z][\w'-]*)*(?:, the(?: [A-Z][\w'-]*)+)?), an? (legendary )?(.+ (?:creature|Vehicle artifact) token(?: with .+)?)$/.exec(s)) && parseToken(m[3]!)) {
    // Kari Zev : « create Ragavan, a legendary 2/1 red Monkey creature token » ; Nissa : « Create Ashaya, the Awoken World, a legendary 4/4 … ».
    result.effects.push({ type: "token", count: 1, token: { ...parseToken(m[3]!)!, name: m[1]!, ...(m[2] ? { legendary: true } : {}) }, tapped: false });
    return true;
  }
  if ((m = /^(.+?) (?:enters|enter|enter the battlefield|enters the battlefield) tapped and attacking$/i.exec(s)) &&
    result.effects.at(-1)?.type === "token" &&
    (/^(it|they|that token|those tokens)$/i.test(m[1]!) || (result.effects.at(-1) as Extract<Effect, { type: "token" }>).token.name === m[1])) {
    const last = result.effects.at(-1) as Extract<Effect, { type: "token" }>;
    last.tapped = true;
    last.attacking = true;
    return true;
  }
  if ((m = /^(?:it has|they have|that token has|those tokens have) (.+)$/i.exec(s)) &&
    result.effects.at(-1)?.type === "token" &&
    tokenGrant(m[1]!)) {
    // Incubator Drone : « Create a 1/1 colorless Eldrazi Scion creature token. It has "Sacrifice this token: Add {C}." » : la capacité s'ajoute au jeton qui vient d'être créé.
    const token = (result.effects.at(-1) as Extract<Effect, { type: "token" }>).token;
    const grant = tokenGrant(m[1]!)!;
    token.keywords = [...token.keywords, ...grant.keywords];
    if (grant.abilities.length > 0) token.abilities = [...(token.abilities ?? []), ...grant.abilities];
    return true;
  }
  if (/^exile (?:that token|those tokens|it|them) at end of combat$/i.test(s) && result.effects.at(-1)?.type === "token") {
    (result.effects.at(-1) as Extract<Effect, { type: "token" }>).exileEndOfCombat = true;
    return true;
  }
  // Adeline, Resplendent Cathar : « for each opponent, create a 1/1 … token that's tapped and attacking that player or a planeswalker they control ».
  if ((m = new RegExp(`^for each opponent, (?:you )?create ${NUM} (.+?) that(?:'s| are) tapped and attacking that (?:player|opponent)( or a planeswalker they control)?$`, "i").exec(s))) {
    const token = parseToken(m[2]!);
    if (!token) return false;
    result.effects.push({ type: "token", count: amount(m[1]!), token, tapped: true, attacking: true, attackingEachOpponent: m[3] ? { orPlaneswalker: true } : {} });
    return true;
  }
  // My Wealth Will Bury You : « Create a number of Treasure tokens equal to the number of artifacts and enchantments your opponents control. If they control
  // fewer than four artifacts and enchantments, create four Treasure tokens instead. » : le même décompte, avec un minimum.
  {
    const prev = result.effects.at(-1);
    const floor = /^if (?:they|your opponents) control fewer than (\w+) (.+?), create (\w+) ([A-Z][a-z]+) tokens instead$/.exec(s.charAt(0).toLowerCase() + s.slice(1));
    const n = floor ? amount(floor[1]!) : NaN;
    if (floor && prev?.type === "namedToken" && typeof n === "number" && amount(floor[3]!) === n && prev.name === floor[4] && typeof prev.count === "object" && "perPermanent" in prev.count && prev.count.perPermanent.controller === "opponent" && !prev.count.all) {
      const counted = parsePermanentFilter(`${floor[2]!} your opponents control`);
      if (counted && JSON.stringify(counted) === JSON.stringify(prev.count.perPermanent)) {
        prev.atLeast = n;
        return true;
      }
    }
  }
  // Rotted Ones, Lay Siege : « for each opponent, create a 2/2 … token that attacks that player each combat if able ».
  if ((m = new RegExp(`^for each opponent, (?:you )?create ${NUM} (.+?) that attacks? that player each combat if able$`, "i").exec(s))) {
    const token = parseToken(m[2]!);
    if (!token) return false;
    result.effects.push({ type: "token", count: amount(m[1]!), token, tapped: false, mustAttackEachOpponent: true });
    return true;
  }
  // Brimaz, Parhelion II : « … token with vigilance that's attacking » : attaquant sans être engagé (508.4).
  if ((m = new RegExp(`^create ${NUM} (tapped )?(.+?)( that(?:'s| are) (?:tapped and )?attacking( that player)?| that(?:'s| are) blocking that creature)?$`, "i").exec(s))) {
    const token = parseToken(m[3]!);
    const blocking = / blocking that creature$/i.test(m[4] ?? "");
    if (!token) {
      if (lireJetonsCopies(c)) return true;
      result.unknown.push(sentence);
      return true;
    }
    result.effects.push({ type: "token", count: amount(m[1]!), token, tapped: !!m[2] || / tapped and /i.test(m[4] ?? ""), ...(blocking ? { blockingEvent: true } : m[4] ? { attacking: true } : {}), ...(m[5] ? { attackingEvent: true } : {}) });
    return true;
  }
  return false;
}

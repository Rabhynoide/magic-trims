/**
 * Prises de contrôle : qui, quoi, combien de temps
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`, juste avant le dernier recours : il ne lit que ce que les autres ne
 * lisent pas) : « [Until …,] [joueur] gain(s) control of [objet] [until …] », chaque partie lue à part (`joueurDe`, `objetPris`, `DUREES`), et leurs suites :
 * « untap it and it gains haste », « If they do, … », « When you lose control of that creature, tap it », ainsi que les échanges de contrôle (701.12b).
 * Effets produits : `takeControl`, `exchangeControl`, `exchangeControlSelf`, `quandControlePerdu`, `controleVoisin`.
 */
import { parsePermanentFilter, permanentLabel, playerTarget } from "../effects-filters.js";
import type { Effect, ExchangeRelation, PermanentFilter, Who } from "../effects-types.js";
import { NUMBER_WORDS } from "../text.js";
import type { Lecteur, Lecture } from "./contexte.js";
import { sujetDe } from "./en-plus.js";

type Prise = Extract<Effect, { type: "takeControl" }>;
type Autres = () => readonly Lecteur[];

const DUREES: [string, Pick<Prise, "duration">][] = [
  ["until end of turn", {}],
  ["until the end of your next turn", { duration: "untilEndOfYourNextTurn" }],
  ["until end of combat", { duration: "endOfCombat" }],
];

const majuscule = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** « that player », « its controller », « the player who controls the most Wizards » : qui prend le contrôle (ajoute la cible s'il est ciblé) ; `null` si non lu. */
function joueurDe(c: Lecture, texte: string): Who | null {
  const { result } = c;
  const t = texte.trim();
  let m: RegExpExecArray | null;
  if (/^you$/i.test(t)) return "you";
  if (/^target (?:opponent|player)$/i.test(t)) return { target: c.target(playerTarget(t)) };
  if (/^target opponent chosen at random$/i.test(t)) return { target: c.target({ ...playerTarget(t), random: true }) };
  if (/^an opponent$/i.test(t)) return { choix: "adversaire" };
  if (/^another player$/i.test(t)) return { choix: "autre" };
  if (/^the attacking player$/i.test(t)) return "attacking";
  if (/^the player to your right$/i.test(t)) return "droite";
  if (/^the player with the most life$/i.test(t)) return { enTete: "vie" };
  if (/^the player with the lowest life total$/i.test(t)) return { enTete: "vie", min: true };
  if (/^the player who has the most cards in hand$/i.test(t)) return { enTete: "main" };
  if ((m = /^the player who controls the most (.+)$/i.exec(t))) {
    const filtre = parsePermanentFilter(m[1]!);
    return filtre ? { enTete: filtre } : null;
  }
  if (/^that spell or ability's controller$/i.test(t)) return result.targets.length === 0 ? "event" : null;
  const dernier = result.targets.length - 1;
  // Crag Saurian : le contrôleur de la source des blessures est le joueur de l'événement (il est connu même si la source a disparu).
  if (/^that source's controller$/i.test(t)) return result.targets.length === 0 ? "event" : null;
  if (/^(?:its|(?:that|the) (?:creature|permanent|artifact|enchantment|land)'s) controller$/i.test(t)) {
    if (dernier < 0) return "eventController";
    return result.targets[dernier]!.permanent ? { controllerOf: dernier } : null;
  }
  if (/^(?:that player|they)$/i.test(t)) {
    // « Choose another player. That player gains control of … » (Discerning Financier), « choose one of your opponents » (Goblin Festival).
    const choix = RE_JOUEUR_CHOISI.exec(c.sentences[c.index - 1]?.replace(/\.$/, "") ?? "");
    if (choix) return { choix: /another player/i.test(choix[0]) ? "autre" : "adversaire" };
    if (dernier < 0) return "event";
    return result.targets[dernier]!.player ? { target: dernier } : null;
  }
  return null;
}
const RE_JOUEUR_CHOISI = /\bchoose (?:another player|one of your opponents|an opponent)$/i;

type Objet = Pick<Prise, "target" | "each" | "sur" | "filter" | "chez" | "sauf">;

/** « ~ », « that land », « all other permanents you control », « all artifacts that player controls », « each creature … », « up to three target creatures ». */
function objetPris(c: Lecture, texte: string, autres: Autres): Objet | null {
  const { result } = c;
  let m: RegExpExecArray | null;
  if (/^(?:~|this (?:creature|artifact|enchantment|land|permanent|aura|equipment|vehicle))$/i.test(texte)) return { sur: "source" };
  if (/^enchanted (?:creature|permanent|artifact|land|planeswalker)$/i.test(texte)) return { sur: "hote" };
  // Wellspring : « untap enchanted land. You gain control of that land … ».
  if (/^that (?:land|creature|permanent|artifact)$/i.test(texte) && /\b(?:enchanted) (?:land|creature|permanent|artifact)$/i.test(c.sentences[c.index - 1]?.replace(/\.$/, "") ?? "")) return { sur: "hote" };
  // Confusion : « the other creature » d'un combat ou d'une blessure est l'objet de l'événement.
  if (/^the other creature$/i.test(texte)) return result.targets.length === 0 ? { sur: "event" } : null;
  if ((m = /^all (.+?) (target (?:player|opponent)|that player|enchanted player) controls$/i.exec(texte))) {
    const filter = groupe(m[1]!);
    if (!filter || filter.controller) return null;
    return { filter, chez: /^target/i.test(m[2]!) ? { target: c.target(playerTarget(m[2]!)) } : /^enchanted/i.test(m[2]!) ? "enchanted" : "event" };
  }
  if ((m = /^(?:all|each) (other )?(.+)$/i.exec(texte)) && !/\btarget\b/i.test(texte)) {
    const filter = groupe(m[2]!);
    return filter ? { filter, ...(m[1] ? { sauf: "source" as const } : {}) } : null;
  }
  // Jace, Ingenious Mind-Mage : « up to three target creatures ».
  if ((m = /^(up to )?(two|three|four|five) target (.+)$/i.exec(texte))) {
    const filter = parsePermanentFilter(m[3]!);
    if (!filter) return null;
    const n = NUMBER_WORDS[m[2]!.toLowerCase()]!;
    const spec = { label: permanentLabel(filter), permanent: filter, distinct: true };
    if (m[1]) return { target: c.target({ ...spec, anyNumber: true, max: n }), each: true };
    const premiere = c.target(spec);
    for (let i = 1; i < n; i++) c.target(spec);
    return { target: premiere, each: true };
  }
  const lu = sujetDe(c, texte, autres);
  if (!lu || lu.filter) return null;
  const { target, each, sur } = lu;
  return { ...(target !== undefined ? { target } : {}), ...(each ? { each } : {}), ...(sur ? { sur } : {}) };
}

/** « artifacts and creatures » : l'un ou l'autre type. */
function groupe(texte: string): PermanentFilter | null {
  return parsePermanentFilter(texte) ?? parsePermanentFilter(texte.replace(/\band\b/i, "or"));
}

/** La prise de contrôle dont parle la phrase en cours : la dernière, si rien d'autre ne l'a suivie que ses propres suites. */
function priseDAvant(c: Lecture): Prise | null {
  const e = c.result.effects.at(-1);
  return e?.type === "takeControl" ? e : null;
}

/** Relit la phrase réécrite par tous les autres lecteurs ; rétablit tout si elle n'est pas lue en entier. */
function relire(c: Lecture, phrase: string, autres: Autres): boolean {
  const { s, sentence, result } = c;
  const avant = { e: result.effects.length, t: result.targets.length, u: result.unknown.length };
  c.s = c.sentence = phrase;
  if (autres().some((lire) => lire(c)) && result.unknown.length === avant.u) return true;
  c.s = s;
  c.sentence = sentence;
  result.effects.length = avant.e;
  result.targets.length = avant.t;
  result.unknown.length = avant.u;
  return false;
}

function lirePrise(c: Lecture, autres: Autres): boolean {
  const { result } = c;
  let s = c.s;
  let duree: Pick<Prise, "duration"> = { duration: "forever" };
  for (const [mots, d] of DUREES) {
    const fin = new RegExp(`^${mots}, (.+)$|^(.+?),? ${mots}$`, "i").exec(s);
    if (!fin) continue;
    s = (fin[1] ?? fin[2])!;
    duree = d;
    break;
  }
  // « gain control of target creature and it gains haste » (Grab the Reins), « … gains control of ~ and untaps it » (Contested Game Ball).
  const suite = /^(.+?) and (?:(untaps? (?:it|~))|(it gains haste))$/i.exec(s);
  if (suite && (suite[2] || duree.duration === undefined)) s = suite[1]!;
  const plus = suite ? (suite[2] ? { untap: true } : { haste: true }) : {};
  // « that player untaps ~ and gains control of it » (Karona).
  const avant = /^(.+?) untaps (~) and (gains control of) it$/i.exec(s);
  if (avant) s = `${avant[1]!} ${avant[3]!} ${avant[2]!}`;
  let m = /^(?:(.+?) )?gains? control of (.+)$/i.exec(s);
  if (!m) return false;
  const poser = (e: Omit<Prise, "type">) => result.effects.push({ type: "takeControl", ...e, ...plus, ...(avant ? { untap: true } : {}), ...duree });
  // Brooding Saurian, The Fall of Lord Konda : chaque joueur reprend ce qu'il possède.
  if (/^each player$/i.test(m[1] ?? "")) {
    const possede = /^all (.+?) (?:they own|owned by that player)$/i.exec(m[2]!);
    const filter = possede ? groupe(possede[1]!) : null;
    if (filter && !filter.controller) return !!poser({ filter, pour: "proprietaire" });
    const voisin = /^an? (.+?) of your choice controlled by the player to their right$/i.exec(m[2]!);
    const parmi = voisin ? parsePermanentFilter(voisin[1]!) : null;
    return !!parmi && !parmi.controller && !!result.effects.push({ type: "controleVoisin", filter: parmi });
  }
  const cibles = result.targets.length;
  const effets = result.effects.length;
  const pour = joueurDe(c, m[1] ?? "you");
  const objet = pour ? objetPris(c, m[2]!, autres) : null;
  if (!pour || !objet) {
    result.targets.length = cibles;
    result.effects.length = effets;
    return false;
  }
  poser({ ...objet, ...(pour === "you" ? {} : { pour }) });
  return true;
}

/** « you draw that many cards, create that many tapped Treasure tokens, then lose that much life » (sans cible) : la phrase, sinon chacun de ses verbes. */
function lireListe(c: Lecture, texte: string): Effect[] | null {
  const seule = (t: string) => {
    c.readAfterOther = c.index > 0;
    const lu = c.readAlone(t);
    return lu && lu.targets.length === 0 && lu.effects.length > 0 ? lu.effects : null;
  };
  const entiere = seule(texte);
  if (entiere) return entiere;
  const parties = texte.split(/, then |, and |, | and /).map((t) => seule(t) ?? seule(`you ${t}`));
  return parties.length > 1 && parties.every((e) => e) ? parties.flatMap((e) => e!) : null;
}

function lireSuites(c: Lecture, autres: Autres): boolean {
  const { result, s } = c;
  let m: RegExpExecArray | null;
  const prise = priseDAvant(c);
  if (prise) {
    // Dominus of Fealty : « If you do, untap it and it gains haste until end of turn » ; Loki : « If it's your turn, … » n'est pas lu.
    if (/^(?:if you do, )?untap (?:it|that creature|that permanent)(?:,)? and (?:it|that creature) gains haste until end of turn$/i.test(s)) {
      prise.untap = prise.haste = true;
      return true;
    }
    if ((m = /^when you lose control of (?:~|it|the \w+|that \w+), (tap|unattach) it$/i.exec(s)) && prise.target !== undefined && !prise.each && !prise.fromIndex) {
      result.effects.push({ type: "quandControlePerdu", target: prise.target, action: m[1]!.toLowerCase() as "tap" | "unattach" });
      return true;
    }
  }
  // Loxodon Peacekeeper : la règle en cas d'égalité est celle de `EnTete`.
  if (prise && typeof prise.pour === "object" && "enTete" in prise.pour && /^if two or more players are tied for (?:lowest|most) life(?: total)?, you choose one of them, and that player gains control of ~$/i.test(s)) return true;
  // Ogre Geargrabber : « … Attach it to ~. »
  if (prise?.target !== undefined && !prise.each && !prise.fromIndex && /^attach (?:it|that equipment) to ~$/i.test(s)) {
    result.effects.push({ type: "attachTargetToSelf", target: prise.target });
    return true;
  }
  // Ogre Geargrabber : « … Attach it to ~. When you lose control of that Equipment, unattach it. »
  if (!prise && (m = /^when you lose control of (?:the|that) \w+, (tap|unattach) it$/i.exec(s))) {
    const pris = result.effects.find((e): e is Prise => e.type === "takeControl" && e.target !== undefined && !e.each && !e.fromIndex);
    if (!pris || result.targets.length !== 1) return false;
    result.effects.push({ type: "quandControlePerdu", target: pris.target!, action: m[1]!.toLowerCase() as "tap" | "unattach" });
    return true;
  }
  // « If they do, you draw a card » (Stiltzkin), « If they do, … » (Bill Ferny, Kain) : seulement si le contrôle a changé.
  const donne = result.effects.at(-1);
  if ((m = /^if (?:they|you) do, (.+)$/i.exec(s)) && (donne?.type === "takeControl" || donne?.type === "exchangeControl" || donne?.type === "gainControl")) {
    const suite = lireListe(c, m[1]!);
    if (!suite) return false;
    result.effects.push(...suite.map((e) => ({ ...e, ifPaid: true })));
    donne.suivi = true;
    return true;
  }
  // Kain : « … create that many tapped Treasure tokens, then lose that much life » (le dernier verbe est une phrase à part).
  if (donne?.ifPaid && /^(?:lose|draw|create) /i.test(s) && result.effects.some((e) => "suivi" in e && e.suivi)) {
    const suite = lireListe(c, `you ${s}`);
    if (!suite) return false;
    result.effects.push(...suite.map((e) => ({ ...e, ifPaid: true })));
    return true;
  }
  // Act of Authority : « exile target artifact or enchantment. If you do, its controller gains control of ~. »
  if ((m = /^if you do, (.+)$/i.exec(s)) && donne?.type === "exile") {
    const debut = result.effects.length;
    if (!relire(c, majuscule(m[1]!), () => [(x) => lirePrise(x, autres)])) return false;
    for (const e of result.effects.slice(debut)) e.ifThisWay = { to: "exile" };
    return true;
  }
  return false;
}

const TYPES = /^(?:artifact|creature|enchantment|land|planeswalker)$/;

function lireEchange(c: Lecture): boolean {
  const { result, s } = c;
  let m: RegExpExecArray | null;
  const cible = (filter: PermanentFilter, plus: { another?: true } = {}) => c.target({ label: permanentLabel(filter), permanent: filter, ...plus });
  const poser = (fa: PermanentFilter | null, fb: PermanentFilter | null, relation?: ExchangeRelation, plus: { another?: true } = {}): boolean => {
    if (!fa || !fb) return false;
    const a = cible(fa, plus);
    result.effects.push({ type: "exchangeControl", a, b: cible(fb, plus), ...(relation ? { relation } : {}) });
    return true;
  };
  // « exchange control of two target permanents that share a card type », « two other target creatures controlled by different players ».
  if ((m = /^exchange control of two (other )?target (.+?) (that share a card type|controlled by different players)$/i.exec(s))) {
    const f = parsePermanentFilter(m[2]!);
    return poser(f, f, /share/i.test(m[3]!) ? "shareCardType" : "differentPlayers", m[1] ? { another: true } : {});
  }
  // Legerdemain, Gauntlets of Chaos : « target artifact or creature and another target permanent that shares one of those types with it ».
  if ((m = /^exchange control of target (.+?) and (?:another )?target (.+?) that shares one of those types with it$/i.exec(s))) {
    const fa = parsePermanentFilter(m[1]!);
    const types = fa?.types ?? [];
    return types.length > 1 && types.every((t) => TYPES.test(t)) && poser(fa, parsePermanentFilter(m[2]!), { types });
  }
  // Spawnbroker : « target creature you control and target creature with power less than or equal to that creature's power an opponent controls ».
  if ((m = /^exchange control of target (.+?) and target (creature) with power less than or equal to that creature's power (an opponent controls)$/i.exec(s))) return poser(parsePermanentFilter(m[1]!), parsePermanentFilter(`${m[2]!} ${m[3]!}`), "lesserPower");
  // Conjured Currency : « exchange control of ~ and target permanent you neither own nor control ».
  if ((m = /^exchange control of (?:~|this \w+) and target (.+?) you neither own nor control$/i.exec(s))) {
    const f = parsePermanentFilter(`${m[1]!} you don't control`);
    if (!f) return false;
    result.effects.push({ type: "exchangeControlSelf", b: cible({ ...f, owner: "notYou" }) });
    return true;
  }
  const echange = result.effects.at(-1);
  if (/^if those permanents are exchanged this way, destroy all auras attached to them$/i.test(s) && echange?.type === "exchangeControl") {
    echange.detruireAuras = true;
    return true;
  }
  return false;
}

export function lireControle(autres: Autres): Lecteur {
  return (c) => {
    if (!/\bcontrol\b|^(?:if (?:they|you) do|untap|attach|when you lose|if two or more|if those permanents|lose that much|draw|create)\b|\bchoose (?:another player|one of your opponents)$/i.test(c.s)) return false;
    // « Choose another player. That player gains control of … » : le choix est fait par la prise de contrôle qui suit.
    if (RE_JOUEUR_CHOISI.test(c.s) && /^choose /i.test(c.s)) return /^(?:if you (?:win|lose) the flip, )?choose /i.test(c.sentences[c.index]!) && /^that player gains control of /i.test(c.sentences[c.index + 1] ?? "");
    const debut = c.result.effects.length;
    if (!(lireSuites(c, autres) || lireEchange(c) || lirePrise(c, autres))) return false;
    // Goblin Festival : « If you lose the flip, choose one of your opponents. That player gains … » : la prise suit la condition du choix.
    const tirage = /^if you (win|lose) the flip, choose /i.exec(c.sentences[c.index - 1] ?? "");
    if (tirage && /^that player gains control of /i.test(c.s)) for (const e of c.result.effects.slice(debut)) e.ifFlip = tirage[1]!.toLowerCase() as "win" | "lose";
    return true;
  };
}

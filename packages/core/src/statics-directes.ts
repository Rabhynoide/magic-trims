/**
 * Statiques directes : la dernière lecture des capacités statiques (après `parseStaticLine`, `statics-tant-que.ts`, `statics-hote.ts` et
 * `lecteurs/arrivee-statique.ts`). Une phrase est soit réécrite dans une forme déjà lue (ordre des mots, « each », « during turns other than yours »),
 * soit coupée en plusieurs statiques, soit lue ici quand aucune autre lecture ne porte son sens.
 */
import { lireStatiqueRare } from "./lecteurs/statiques-rares.js";
import { lireStatiquePreconsLot3 } from "./lecteurs/statiques-precons-lot3.js";
import { lireStatiquePreconsLot5a } from "./lecteurs/statiques-precons-lot5a.js";
import { lireStatiquePreconsLot5b } from "./lecteurs/statiques-precons-lot5b.js";
import { lireStatiquePreconsLot5c } from "./lecteurs/statiques-precons-lot5c.js";
import { lireStatiquePreconsLot5d } from "./lecteurs/statiques-precons-lot5d.js";
import { lireStatiquePreconsLot5e } from "./lecteurs/statiques-precons-lot5e.js";
import { lireStatiquePreconsLot5f } from "./lecteurs/statiques-precons-lot5f.js";
import { lireStatiqueManquantesO1 } from "./lecteurs/statiques-manquantes-o1.js";
import { lireStatiqueManquantesO2 } from "./lecteurs/statiques-manquantes-o2.js";
import { lireStatiqueManquantesS2 } from "./lecteurs/statiques-manquantes-s2.js";
import { lireStatiqueManquantesS1 } from "./lecteurs/statiques-manquantes-s1.js";
import { keywordReminderLines } from "./text.js";
import { lireDeclencheursEnPlus } from "./lecteurs/declencheurs-en-plus.js";
import { lirePermissionDeJouer } from "./lecteurs/permissions-de-jouer.js";
import { lireMotsClesDesSorts } from "./lecteurs/mots-cles-des-sorts.js";
import { parseStatiqueHote } from "./statics-hote.js";
import { parseTantQue } from "./statics-tant-que.js";
import { lireStatiquesArrivee } from "./lecteurs/arrivee-statique.js";
import { isCreatureSubtype } from "./statics-couts.js";
import { parseStaticCondition } from "./statics-conditions.js";
import { grant, parsePermanentSubject, singularSubtype } from "./statics-filtres.js";
import type { PermFilter, StaticAbility, StaticCondition } from "./statics-types.js";

type Lire = (ligne: string) => StaticAbility | null;

/** Les lectures de dernier recours d'une ligne que `parseStaticLine` ne lit pas, dans l'ordre (chacune peut rendre plusieurs statiques). */
export function lireStatiquesEnDernier(l: string, lire: Lire): StaticAbility[] | null {
  return lireStatiquePreconsLot3(l, lire) ?? lireStatiquePreconsLot5a(l, lire) ?? lireStatiquePreconsLot5b(l) ?? lireStatiquePreconsLot5c(l, lire) ?? lireStatiquePreconsLot5d(l) ?? lireStatiquePreconsLot5e(l) ?? lireStatiquePreconsLot5f(l) ?? lireStatiqueManquantesS1(l) ?? lireStatiqueManquantesO1(l, lire) ?? lireStatiqueManquantesS2(l, lire) ?? lireStatiqueManquantesO2(l, lire) ?? parseTantQue(l, lire) ?? parseStatiqueHote(l, lire) ?? lireStatiquesArrivee(l, lire) ?? lireMotsClesDesSorts(l, lire) ?? lireDeclencheursEnPlus(l) ?? lirePermissionDeJouer(l) ?? lireStatiqueDirecte(l, lire) ?? lireStatiqueRare(l, lire) ?? sansNomDeCapacite(l, lire);
}

/** Mots qui changent le sens de la suite (coût, moment, condition) : ce ne sont pas de simples noms (207.2c). */
const PAS_UN_NOM = /^(?:Visit|To solve|Solved|Boast|Exhaust|Forecast|Max speed|Gift|Escape|Ward|Channel|Eminence|Prize|Case|Threshold|[IVX]+(?:, [IVX]+)*)$/i;

/** « Pray — Once during each of your turns, … », « Echo of the Lost — During your turn, … » : le nom d'une capacité n'a pas de sens de jeu (207.2c, 207.2d). */
function sansNomDeCapacite(l: string, lire: Lire): StaticAbility[] | null {
  const m = /^([A-Z][A-Za-z',!’ -]{2,40}) [—–] ((?:during|as long as|once|you may|creatures|other|each|spells|~|if) .+)$/i.exec(l);
  if (!m || PAS_UN_NOM.test(m[1]!)) return null;
  const seule = lire(m[2]!);
  return seule ? [seule] : lireStatiquesEnDernier(m[2]!, lire);
}

/** Les statiques qui portent un champ `when` : la condition s'y ajoute (en plus de la leur). `null` si l'une d'elles n'en porte pas. */
export function sousCondition(statiques: StaticAbility[], cond: StaticCondition): StaticAbility[] | null {
  const lus = statiques.map((s): StaticAbility | null => {
    if (s.kind === "conditionalSelf") return { ...s, condition: { kind: "all", conds: [cond, s.condition] } };
    if (s.kind === "attached") return s.ifHost ? null : { ...s, ifHost: { cond } };
    if (s.kind !== "anthem" && s.kind !== "layered" && s.kind !== "untapEachOtherTurn") return null;
    return { ...s, when: s.when ? { kind: "all", conds: [cond, s.when] } : cond } as StaticAbility;
  });
  return lus.every((s): s is StaticAbility => !!s) ? lus : null;
}

/** Un groupe de permanents ; sans contrôleur nommé, ceux de tout le champ de bataille (« Creature tokens », « Nonland permanents »). */
const groupe = (t: string): PermFilter | null => parsePermanentSubject(t) ?? deuxTypes(t) ?? (/\b(?:control|controls|own|battlefield)\b/i.test(t) ? null : parsePermanentSubject(`${t.replace(/^(?:all|each) /i, "")} on the battlefield`));

/** Broodwarden : « Eldrazi Spawn creatures you control » : les deux sous-types à la fois. */
function deuxTypes(t: string): PermFilter | null {
  const m = /^(Other )?([A-Z][a-z]+) ([A-Z][a-z]+) (creatures you control)$/.exec(t);
  const f = m && isCreatureSubtype(m[2]!) && isCreatureSubtype(m[3]!) ? parsePermanentSubject(`${m[1] ?? ""}${m[3]!} ${m[4]!}`) : null;
  return f ? { ...f, aussiSousType: m![2]! } : null;
}

/** Un ou plusieurs groupes : « Goblins and Orcs you control », « Nephilim, Wraiths and Spirits you control », « Creatures and enchantments you control ». */
function groupes(t: string): PermFilter[] | null {
  const seul = groupe(t);
  if (seul) return [seul];
  // Archon of the Wild Rose : « Other creatures you control that are enchanted by Auras you control » ; On Wings of Gold : « … that are Zombies and/or tokens ».
  const queSont = /^(.+?) that(?: are|'s| is) (.+)$/i.exec(t);
  if (queSont) {
    const base = groupe(queSont[1]!);
    if (!base) return null;
    if (/^enchanted by Auras you control$/i.test(queSont[2]!)) return [{ ...base, enchantedByYou: true }];
    const parts = queSont[2]!.split(/,? and\/or |,? or |, /).map((p) => p.replace(/^an? /i, ""));
    const lus = parts.map((p): PermFilter | null => (/^[A-Z][a-z]+$/.test(p) ? { ...base, subtype: singularSubtype(p) } : /^tokens?$/i.test(p) ? { ...base, token: true } : null));
    return lus.every((f) => !!f) && !base.subtype && !base.token ? (lus as PermFilter[]) : null;
  }
  // Verdeloth : « Saproling creatures and other Treefolk creatures » ; Masked Gorgon : « Green creatures and white creatures ».
  const deux = t.split(/ and (?=(?:other )?\S+ (?:creatures|permanents|artifacts)\b)/i);
  if (deux.length > 1) {
    const lus = deux.map(groupe);
    if (lus.every((f): f is PermFilter => !!f)) return lus;
  }
  const m = /^(?:(other|all|each|attacking|blocking) )?(.+?)( creatures?)?( (?:you control|your opponents control|your team controls|on the battlefield))?$/i.exec(t);
  const noms = m?.[2]!.split(/,? and\/or |, (?:and )?| and /).filter(Boolean) ?? [];
  if (!m || noms.length < 2) return null;
  const avant = m[1] && !/^(?:all|each)$/i.test(m[1]) ? `${m[1]} ` : "";
  const lus = noms.map((n) => groupe(`${avant}${m[3] ? `${singularSubtype(n.replace(/^other /i, ""))} creatures` : n.replace(/^other /i, "")}${m[4] ?? ""}`));
  return lus.every((f): f is PermFilter => !!f) ? lus : null;
}

const MOT_CLE_SIMPLE = "flying|reach|trample|haste|vigilance|menace|deathtouch|lifelink|first strike|double strike|defender|hexproof|shroud|indestructible|(?:island|swamp|forest|mountain|plains)walk";

function lireStatiqueDirecte(ligne: string, lire: Lire): StaticAbility[] | null {
  const l = ligne.replace(/\.$/, "").trim();
  let m: RegExpExecArray | null;
  /** Une ou plusieurs phrases équivalentes, toutes lues, ou rien. */
  const toutes = (...lignes: string[]): StaticAbility[] | null => {
    const lus = lignes.map((x) => {
      const s = lire(x);
      return s ? [s] : lireStatiquesEnDernier(x, lire);
    });
    return lus.every((s): s is StaticAbility[] => !!s) ? lus.flat() : null;
  };
  // --- Moment ---
  // Midnight Mangler, Warden of the Wall, Mesa Lynx : « During turns other than yours, … » ; Angry Mob garde ses deux phrases.
  if ((m = /^during turns other than yours, (.+)$/i.exec(l)) && !/^During /.test(m[1]!)) return toutes(`As long as it's not your turn, ${m[1]!}`);
  // Yuna, Gideon Blackblade, Raph's Bravado, Watchdog : « During your turn, … », « As long as …, … » devant un effet lu ici : la condition s'ajoute à chaque statique.
  if ((m = /^(?:during (your turn)|as long as ([^,"]+)), (.+)$/i.exec(l)) && !/^during /i.test(m[3]!)) {
    const cond = parseStaticCondition(m[1] ? "it's your turn" : m[2]!);
    const [bonus, corps] = [m[3]!.replace(/^./, (c) => c.toUpperCase()), cond ? toutes(m[3]!.replace(/^./, (c) => c.toUpperCase())) : null];
    const lus = cond && corps ? sousCondition(corps, cond) : null;
    if (lus) return lus;
    if (m[1]) {
      const autre = toutes(`As long as it's your turn, ${bonus.charAt(0).toLowerCase()}${bonus.slice(1)}`);
      if (autre) return autre;
    }
  }
  // Warden of the Wall : « As long as it's not your turn, ~ is a 2/3 Gargoyle artifact creature with flying » ; Gideon Blackblade : « … that's still a planeswalker » (205.1b : ses types restent).
  if ((m = /^as long as ([^,"]+), ~ is an? (\d+)\/(\d+) ((?:[A-Z][a-z]+ )*)(artifact )?creature(?: with ([a-z, ]+?))?( that's still an? (?:artifact|planeswalker|enchantment|land))?$/.exec(l) ?? /^As long as ([^,"]+), ~ is an? (\d+)\/(\d+) ((?:[A-Z][a-z]+ )*)(artifact )?creature(?: with ([a-z, ]+?))?( that's still an? (?:artifact|planeswalker|enchantment|land))?$/.exec(l)) && (m[5] || m[7])) {
    const condition = parseStaticCondition(m[1]!);
    const motsCles = m[6] ? grant(`has ${m[6]}`) : null;
    if (condition && (!m[6] || (motsCles && !motsCles.grantText))) {
      const subtypes = m[4]!.trim().split(" ").filter(Boolean);
      return [{
        kind: "conditionalSelf", condition, power: 0, toughness: 0, keywords: motsCles?.keywords ?? [], basePT: { power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10) },
        ...(m[7] ? { addCardTypes: ["Creature"], addTypes: subtypes } : { setTypes: { types: ["Artifact", "Creature"], subtypes } }),
      }];
    }
  }
  // --- Groupes ---
  // That Which Was Taken, Favor of the Mighty : « Each permanent with … has … » = « Permanents on the battlefield with … have … ».
  if ((m = /^each ((?:other )?(?:[a-z-]+ )*?)(creature|permanent|artifact|land|enchantment)( you control| your opponents control)?( with(?:out)? .+?| that's .+?)? (gets|has|loses|is) (.+)$/i.exec(l))) {
    const verbe = { gets: "get", has: "have", loses: "lose", is: "are" }[m[5]!.toLowerCase()]!;
    const lu = toutes(`${m[1]!}${m[2]!}s${m[3] ?? " on the battlefield"}${(m[4] ?? "").replace(/ on it\b/, " on them")} ${verbe} ${m[6]!}`.replace(/^./, (c) => c.toUpperCase()));
    if (lu) return lu;
  }
  // Illness in the Ranks, Leyline of the Meek, Common Cause : « Creature tokens get -1/-1 » (tous les joueurs).
  if ((m = /^((?:other )?(?:[a-z-]+ )*(?:creatures|tokens|permanents|artifacts|lands|enchantments)) (get|have|lose|are) (.+)$/i.exec(l)) && !/^(?:all|each) /i.test(l) && !/ on the battlefield /.test(l)) {
    const lu = toutes(`${m[1]!} on the battlefield ${m[2]!} ${m[3]!}`);
    if (lu) return lu;
  }
  // Leyline of Singularity : « All nonland permanents are legendary. »
  if ((m = /^(.+?) are legendary$/i.exec(l))) {
    const f = groupe(m[1]!);
    if (f) return [{ kind: "anthem", filters: [f], keywords: [], power: 0, toughness: 0, legendary: true }];
  }
  // Dress Down, Gravity Sphere, Mystic Decree : « Creatures lose all abilities », « All creatures lose flying and islandwalk » (couche 6).
  if ((m = /^(.+?) loses? all abilities$/i.exec(l))) {
    const f = groupe(m[1]!);
    if (f) return [{ kind: "layered", filters: [f], loseAbilities: true }];
  }
  if ((m = new RegExp(`^(.+?) loses? ((?:${MOT_CLE_SIMPLE})(?:(?:,? and |, )(?:${MOT_CLE_SIMPLE}))*)$`, "i").exec(l))) {
    const f = groupe(m[1]!);
    if (f) return [{ kind: "layered", filters: [f], loseKeywords: m[2]!.toLowerCase().split(/,? and |, /) }];
  }
  // Godhead of Awe : « Other creatures have base power and toughness 1/1 » ; Maha : « Creatures your opponents control have base toughness 1 ».
  if ((m = /^(.+?) have base (power|toughness) (\d+)$/i.exec(l))) {
    const f = groupe(m[1]!);
    if (f) return [{ kind: "layered", filters: [f], basePartielle: { [m[2]!.toLowerCase()]: parseInt(m[3]!, 10) } }];
  }
  // Aragorn, Hornburg Hero : « … have first strike and renown 1 » ; Lymph / Frenzy / Virulent Sliver : « All Sliver creatures have absorb 1 » ; Enduring Sliver : « … have outlast {2} » (702.107a, activée).
  if ((m = /^(.+?) ha(?:s|ve) (?:(.+?) and )?((?:renown|absorb|poisonous|frenzy|bushido|afflict|rampage|melee|training|mentor|dethrone|evolve|outlast|flanking)(?: \d+| (?:\{[^}]+\})+)?)$/i.exec(l)) && !/^(?:~|it)$/i.test(m[1]!)) {
    const f = groupe(m[1]!);
    const rappel = keywordReminderLines(m[3]!) ?? (/^(?:bushido \d+|flanking|training|mentor|melee)$/i.test(m[3]!) ? [m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1)] : null);
    const autres = m[2] ? toutes(`${m[1]!} have ${m[2]}`) : [];
    if (f && rappel && autres) return [...autres, { kind: "anthem", filters: [f], keywords: [], power: 0, toughness: 0, grantText: rappel }];
  }
  // Eidolon of Countless Battles : « ~ and enchanted creature each get +1/+1 for each creature you control and +1/+1 for each Aura you control ».
  if ((m = /^~ and enchanted creature each get (.+)$/i.exec(l))) {
    const bonus = m[1]!.split(/ and (?=[+-]\d)/);
    return toutes(...bonus.flatMap((b) => [`~ gets ${b}`, `Enchanted creature gets ${b}`]));
  }
  // Burakos, Tajuru Paragon : « ~ is also a Cleric, Rogue, Warrior, and Wizard » : les types s'ajoutent à la ligne de type (`RE_TYPES_AUSSI`), dans toutes les zones.
  if (/^~ is also an? (?:[A-Z][a-z]+(?:, and |, | and )?)+$/.test(l)) return [{ kind: "typesAussi" }];
  // Hero of the Dunes, Boarded Window, Khorvath Brightflame, Goblins and Orcs… : un sujet que `parseAnthem` ne lit pas, ou plusieurs, et le même effet pour tous.
  if ((m = /^(.+?) ((?:gets?|have|has) (?:[^"]+))$/i.exec(l)) && !/~|\b(?:enchanted|equipped) (?:creature|permanent|artifact|land|player)\b|\bif\b|\bwhen\b/i.test(m[1]!)) {
    const [sujets, effet] = [groupes(m[1]!), m[2]!];
    const tant = /^(.+?) as long as (.+)$/i.exec(effet);
    const when = tant ? parseStaticCondition(tant[2]!) : undefined;
    const donne = when === null ? null : grant(tant ? tant[1]! : effet.replace(/^have base/i, "has base"), false, /^have base/i.test(effet));
    if (sujets && donne) return [{ kind: "anthem", filters: sujets, ...donne, ...(when ? { when } : {}) }];
  }
  // Empty-Shrine Kannushi, Mirror Golem : « ~ has protection from … » ; Reaver Titan : le même mot-clé après un mot d'ambiance.
  if ((m = /^(?:~ has |[A-Z][\w' ]+ — )?(protection from (?:mana value \d+ or (?:less|greater)|each (?:color among permanents you control|of the exiled card's card types)))$/i.exec(l))) {
    return [{ kind: "conditionalSelf", condition: { kind: "all", conds: [] }, power: 0, toughness: 0, keywords: [m[1]!.toLowerCase()] }];
  }
  // --- Règles du jeu ---
  if (/^you have protection from each of your opponents$/i.test(l)) return [{ kind: "joueurProtege", contre: "adversaires" }];
  // Serra's Emissary : « You and creatures you control have protection from the chosen card type ».
  if ((m = /^you and (.+ have protection from the chosen card type)$/i.exec(l))) {
    const lu = toutes(m[1]!.replace(/^./, (c) => c.toUpperCase()));
    return lu && [...lu, { kind: "joueurProtege", contre: "typeChoisi" }];
  }
  if (/^the "legend rule" doesn't apply$/i.test(l)) return [{ kind: "noLegendRule", tokensOnly: false, tous: true }];
  // Quest for Renewal : « As long as …, untap all creatures you control during each other player's untap step » ; Murkfiend Liege : « all green and/or blue creatures ».
  if ((m = /^(?:as long as ([^,]+), )?(untap (?:all|each) .+ during each (?:other player|opponent)'s untap step)$/i.exec(l))) {
    const st = lire(m[2]!.replace(/\b(white|blue|black|red|green) and\/or (?=(?:white|blue|black|red|green) )/gi, "$1 "));
    if (st?.kind === "untapEachOtherTurn" && !m[1]) return [st];
    const when = m[1] ? parseStaticCondition(m[1]) : null;
    if (st?.kind === "untapEachOtherTurn" && when) return [{ ...st, when }];
  }
  return null;
}

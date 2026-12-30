/**
 * Mots-clés donnés aux sorts par un permanent : « Spells you cast [from …] [with mana value …] have <mot-clé> », « The first … spell you cast each turn
 * has … » (donnés en lançant, 601.2 : `grantSpellKeyword`), « Instant and sorcery spells you control have <mot-clé> » (tant que le sort est sur la pile :
 * `sortsControlesOnt`). L'affinité est une réduction du coût (702.41a). Dernier recours, après `parseStaticLine`.
 */
import type { ManaOrigin } from "../mana.js";
import { type SpellClass, parseCount, parseFlashClasses, parsePermanentSubject, parseXValue } from "../statics-filtres.js";
import type { CountSpec, StaticAbility } from "../statics-types.js";

type Lire = (ligne: string) => StaticAbility | null;
type Don = Extract<StaticAbility, { kind: "grantSpellKeyword" }>;

/** Les mots-clés de sort que le lancement ou la pile sait appliquer quand ils sont donnés. */
const MOT_CLE = "convoke|improvise|delve|cascade|storm|demonstrate|conspire|ripple \\d+|casualty \\d+|replicate (?:\\{[^}]+\\})+";

/** « Instant and sorcery », « Sliver », « Nonartifact », « Artifact creature » (les deux types), « Commander » ; vide : tous les sorts. */
function classesDe(texte: string): Pick<Don, "classes" | "commandant" | "tousTypes"> | null {
  const t = texte.trim();
  if (!t) return {};
  if (/^commander$/i.test(t)) return { commandant: true };
  const deux = /^(artifact|enchantment) (creature)$/i.exec(t);
  if (deux) return { tousTypes: [deux[1]!.toLowerCase(), "creature"] };
  const nonLegendaire = /^nonlegendary (.*)$/i.exec(t);
  const classes = parseFlashClasses(`${(nonLegendaire ? nonLegendaire[1]! : t).replace(/^./, (c) => c.toUpperCase())} spells`);
  if (!classes?.length) return null;
  return { classes: nonLegendaire ? classes.map((c): SpellClass => ({ ...c, nonlegendary: true })) : classes };
}

/** Ce qui suit « you cast » : la zone, la valeur de mana, le nombre de couleurs, « each turn ». */
function suiteDe(texte: string): Partial<Don> | null {
  let reste = ` ${texte.trim()}`.replace(/\s+$/, "");
  const out: Partial<Don> = {};
  while (reste.trim()) {
    let m: RegExpExecArray | null;
    if ((m = /^ from (exile|your hand|anywhere other than your hand)\b/i.exec(reste))) Object.assign(out, /exile/i.test(m[1]!) ? { fromExile: true } : /other/i.test(m[1]!) ? { pasDeLaMain: true } : { fromHand: true });
    else if ((m = /^ with mana value (\d+) or greater\b/i.exec(reste))) out.minManaValue = parseInt(m[1]!, 10);
    else if ((m = /^ each turn\b/i.exec(reste))) out.firstEachTurn = true;
    else if ((m = /^ that's exactly three colors\b/i.exec(reste))) out.nombreDeCouleurs = 3;
    else if ((m = /^ that mana from an? (Treasure|artifact|creature|Desert|Cave) was spent to cast\b/i.exec(reste))) out.origine = m[1]!.toLowerCase() as ManaOrigin;
    else return null;
    reste = reste.slice(m[0].length);
  }
  return out;
}

const DEBUT = /^(?:(the first|each) )?(.*?) ?\bspells? you cast\b(.*?) (?:has|have) (.+)$/i;

export function lireMotsClesDesSorts(ligne: string, lire: Lire): StaticAbility[] | null {
  const l = ligne.replace(/\.$/, "").trim();
  let m: RegExpExecArray | null;
  // Samut, Radiant Scrollwielder, Judith, Cast Through Time : « Instant and sorcery spells you control have split second » ; Lo and Li : « Noble creatures you control and Lesson spells you control have … ».
  if ((m = /^(?:(.+ you control) and )?(.+?) spells you control have (split second|lifelink|deathtouch|rebound)$/i.exec(l))) {
    const quoi = classesDe(m[2]!);
    const motCle = m[3]!.toLowerCase();
    if (!quoi?.classes) return null;
    const permanents = m[1] ? lire(`${m[1]} have ${motCle}`) : null;
    if (m[1] && !permanents) return null;
    return [...(permanents ? [permanents] : []), { kind: "sortsControlesOnt", classes: quoi.classes, motCle: motCle as "split second" | "lifelink" | "deathtouch" | "rebound" }];
  }
  let tonTour: true | undefined;
  let plafond: CountSpec | undefined;
  let phrase = l;
  if ((m = /^during your turn, (.+)$/i.exec(phrase))) [tonTour, phrase] = [true, m[1]!];
  // Abaddon the Despoiler : « … with mana value X or less have cascade, where X is … ».
  if ((m = /^(.+?) with mana value X or less (ha(?:s|ve) .+), where X is (.+)$/i.exec(phrase))) {
    const x = parseXValue(m[3]!) ?? parseCount(m[3]!.replace(/^the number of /i, ""));
    if (!x) return null;
    [plafond, phrase] = [x, `${m[1]!} ${m[2]!}`];
  }
  if (!(m = DEBUT.exec(phrase))) return null;
  const quoi = classesDe(m[2]!);
  const suite = suiteDe(m[3]!);
  if (!quoi || !suite || (/^the first$/i.test(m[1] ?? "")) !== !!suite.firstEachTurn) return null;
  // Djinn Illuminatus : « … has replicate. The replicate cost is equal to its mana cost » (702.56a) : le mot-clé seul, au coût du sort.
  const don = m[4]!.replace(/^(replicate)\. The replicate cost is equal to its mana cost$/i, "$1");
  const affinite = /^affinity for (.+)$/i.exec(don);
  if (affinite) {
    if (suite.firstEachTurn || suite.origine || suite.nombreDeCouleurs || tonTour || plafond) return null;
    const filter = parsePermanentSubject(`${affinite[1]!} you control`);
    if (!filter || (quoi.classes?.length ?? 0) > 1 || suite.fromExile || suite.pasDeLaMain || suite.fromHand || quoi.commandant) return null;
    const c = quoi.classes?.[0];
    return [{ kind: "costReduction", amount: 1, colors: [], types: [], notTypes: [], ...c, ...(quoi.tousTypes ? { tousTypes: quoi.tousTypes } : {}), per: { kind: "permanents", filter } }];
  }
  if (!new RegExp(`^(?:${MOT_CLE}|replicate)$`, "i").test(don)) return null;
  return [{ kind: "grantSpellKeyword", keyword: don.charAt(0).toUpperCase() + don.slice(1), types: [], notTypes: [], ...quoi, ...suite, ...(tonTour ? { tonTour } : {}), ...(plafond ? { plafond } : {}) }];
}

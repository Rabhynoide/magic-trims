/**
 * Éphémères et rituels, suite : réécritures (`REECRITURES_SUITE`) et phrases propres (`lireGesteSuite`) branchées sur `relireSort` (`ephemeres-et-rituels.ts`),
 * exécutées par `spell-exec/sorts-suite.ts`.
 *
 * Un objet choisi à la résolution et non visé (« target opponent chooses a creature they control », « put a counter on a creature you control ») prend un rang de cible
 * qu'aucun mot « target » n'a (`RANG_CHOISI`) : la suite de la phrase se lit et s'exécute comme pour une cible, mais rien n'est demandé au lancement (115.1, 608.2d).
 */
import { parsePermanentFilter, permanentLabel, playerTarget } from "../effects-filters.js";
import { mapTargets, offsetTargets } from "../effects-match.js";
import { type Effect, parseGraveyardTarget, type SpellEffects, type TargetSpec, type Who } from "../effects-types.js";
import { RANG_CHOISI } from "../effects-types-effets-30.js";
import { quantityOf } from "../effects-variable.js";
import { NUMBER_WORDS } from "../text.js";
import { parsePermanentAbilities } from "../triggers.js";

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const point = (t: string): string => (/[.")]$/.test(t) ? t : `${t}.`);
type Lire = (texte: string) => SpellEffects;
type Repris = { targets: TargetSpec[]; effects: Effect[] };
type Reecriture = [RegExp, string | ((...m: string[]) => string)];

/** Les mots de capacité (207.2c) n'ont pas de sens de règle : ôtés devant chaque phrase, sauf devant un déclencheur. */
const MOTS_DE_CAPACITE =
  "Morbid|Threshold|Ferocious|Metalcraft|Hellbent|Spell mastery|Delirium|Coven|Fateful hour|Adamant|Raid|Void|Corrupted|Revolt|Infusion|Formidable|Domain|Undergrowth|Addendum|Lieutenant|Descend \\d+|Fathomless descent|Converge|Magecraft|Strive|Kinfall|Flurry|Renew|Eerie|Survival|Celebration|Pack tactics|Will of the council|Council's dilemma|Tempting offer|Join forces|Parley|Imprint|Radiance|Sweep|Channel|Vivid|Opus|Repartee|Increment|Disappear|Teamwork|Secret council|Gotcha|Will of the Planeswalkers";

const NB = "one|two|three|four|five|six|seven|eight|nine|ten";

export const REECRITURES_SUITE: Reecriture[] = [
  [new RegExp(`(^|\\n|\\. )(?:${MOTS_DE_CAPACITE}) — (?!When|Whenever|At |Choose |\\{)`, "g"), "$1"],
  // Angel's Grace : une seule règle pour ce tour.
  [/^You can't lose the game this turn and your opponents can't win the game this turn\./im, "Regle de ce tour : You can't lose the game and your opponents can't win the game."],
  // Gilded Light, Due Respect.
  [/^You gain shroud until end of turn\./im, "Regle de ce tour : You have shroud."],
  [/^Permanents enter tapped this turn\./im, "Regle de ce tour : Permanents enter tapped."],
  // Souhaits : la carte part en exil, sur sa ligne.
  [/^(You may reveal [^.]+ from outside the game and put it into your hand\.) (Exile ~\.)$/im, "$1\n$2"],
  // Breaking Point.
  [/\b(If no one does, destroy [^.]+)\. \w+ destroyed this way can't be regenerated/gi, "$1 and they can't be regenerated"],
  // Ransack.
  [/\b(Look at the top \w+ cards of target (?:player|opponent)'s library)\. (Put any number of them on the bottom)/gi, "$1, then put any number of them on the bottom"],
  // Time Spiral, Cruel Ultimatum.
  [/\bYou untap up to\b/g, "Untap up to"],
  [/\bYou return (a \w+ card from your graveyard to your hand), draw (\w+) cards, then gain (\d+) life/i, "Return $1. Draw $2 cards. You gain $3 life"],
  [/\bDiscard all the cards in your hand\b/gi, "Discard your hand"],
  [/^(Destroy all lands or all creatures)\. Creatures destroyed this way can't be regenerated\./im, "$1."],
  [/\b(?:Creatures|Permanents|Artifacts|Enchantments) destroyed this way can't be regenerated\b/gi, "They can't be regenerated"],
  [/\bReturn the exiled cards to the battlefield\b/gi, "Return those cards to the battlefield"],
  // Insurrection, Mana Short.
  [/^Untap all creatures and gain control of them until end of turn\. They gain haste until end of turn/i, "Gain control of all creatures until end of turn. Untap those creatures. They gain haste until end of turn"],
  [/^(Tap all lands target player controls) and (that player loses all unspent mana)/i, "$1. $2"],
  // Fatal Push, Overload, Prohibit : la borne du « instead » contient la première ; la deuxième phrase ne garde que ce qu'elle ajoute, pour ne pas agir deux fois (608.2e).
  [/^((Destroy|Counter|Exile) target (\w+) if (?:it has mana value|its mana value is) (\d+) or less\.)\s+(?:If ([^.]+?), )?\2 that \3 if (?:it has mana value|its mana value is) (\d+) or less instead(?: if ([^.]+))?\./im, (g, un, verbe, quoi, n1, avant, n2, apres) => (avant || apres ? `${un!} If ${avant || apres}, ${verbe!.toLowerCase()} that ${quoi!} if it has mana value ${Number(n1) + 1} to ${n2!}.` : g!)],
  // Choking Sands.
  [/\bto the land's controller\b/gi, "to that land's controller"],
  // Oblation : le propriétaire, pas le contrôleur.
  [/^The owner of target ([^.]+?) shuffles it into their library, then draws (\w+) cards/i, "Target $1's owner shuffles it into their library. Le proprietaire pioche $2"],
  // Portent, Natural Selection : une phrase (`lireGesteSuite`).
  [/\b(Look at the top \w+ cards of target (?:player|opponent)'s library)\. (You may) then (have that player shuffle) that library/gi, "$1. $2 $3"],
  // --- Un ordre pour deux objets : deux phrases (608.2c) ---
  // Firespout, Moonhold, Fire and Brimstone.
  [/\b~ deals (\w+) damage to (each creature [^.]*?|target [^.]*?) if (\{\w\}) was spent to cast ~ and (\w+) damage to (each creature [^.]*?) if (\{\w\}) was spent to cast ~/i, "~ deals $1 damage to $2 if $3 was spent to cast ~. ~ deals $4 damage to $5 if $6 was spent to cast ~"],
  [/^(Target player can't play lands this turn if \{\w\} was spent to cast ~) and (can't cast creature spells this turn if \{\w\} was spent to cast ~)/i, "$1. That player $2"],
  [/^~ deals (\w+) damage to (each [^.]*?) and (?:an additional )?(\w+)(?: additional)? damage to (each [^.]*?)\.?$/i, "~ deals $1 damage to $2. ~ deals $3 damage to $4."],
  [/^~ deals (\w+) damage to (each [^.]*?) and (\w+) damage to you and (each [^.]*?)\.?$/i, "~ deals $1 damage to $2. ~ deals $3 damage to you. ~ deals $3 damage to $4."],
  [/^~ deals (\w+) damage to (each [^.]*?creature) and (each player [^.]*?)\.?$/i, "~ deals $1 damage to $2. ~ deals $1 damage to $3."],
  // Glistening Deluge, Faerie Fencing.
  [/\bCreatures that are (\w+ and\/or \w+) get an additional\b/gi, "$1 creatures get"],
  // Structural Collapse, Perilous Predicament, Catch.
  [/\b((?:target|each) (?:player|opponent)) sacrifices (an? [a-z]+(?: creature)?) and (an? [a-z]+(?: creature)?) of their choice\b/gi, "$1 sacrifices $2 of their choice. @$1 sacrifices $3 of their choice"],
  // Hail of blows : « destroy all A and all B ».
  [/\b(Destroy|Exile) all artifacts and creatures with (mana value [^.]+?)(?=\.|$)/gi, "$1 all creatures and artifacts with $2"],
  // Emerald Dragon, Brokers' tokens.
  // Inspired Ultimatum.
  [/^(Target player gains \w+ life), (~ deals \w+ damage to any target), then (you draw \w+ cards)/i, "$1. $2. $3"],
  // Drag the Canal, Finale of Revelation : une suite d'ordres.
  [/\bif ([^.,]+), (you gain \d+ life), (surveil \d+), then (investigate)\b/gi, "if $1, $2. If $1, $3. If $1, $4"],
  // Shadows' Verdict.
  [/^Exile all (creatures and planeswalkers) with (mana value \d+ or less) from the battlefield and all (creature and planeswalker) cards with mana value \d+ or less from all graveyards/i, "Exile all $1 with $2. Exile all $3 cards with $2 from all graveyards"],
  // Hope and Glory, Coordinated Clobbering.
  [/^(Untap two target creatures\. )Each of them gets\b/i, "$1They each get"],
  // Pore Over the Pages.
  [/\b(Draw \w+ cards), (untap up to \w+ lands), then (discard \w+ cards?)/i, "$1. $2. $3"],
  // Mythos of Nethroi.
  [/^Destroy target nonland permanent if it's a creature or if (\S+) was spent to cast ~\.?$/i, "Destroy target nonland permanent if it's a creature. If $1 was spent to cast ~, destroy that permanent."],
  // Mutinous Massacre, By Invitation Only : le choix et ce qu'il décide, d'un bloc (`lireGesteSuite`).
  [/^Choose odd or even\. ([^.]+?) of the chosen quality\./i, "Choose odd or even, then $1 of the chosen quality."],
  [/^Choose a number between (\d+) and (\d+)\. ([^.]+?(?:the chosen number|that many)[^.]*)\./i, "Choose a number between $1 and $2, then $3."],
  [/^Choose (creature or land|land or nonland)\. (.+)$/i, (g, a, b) => (/["\n]/.test(b!) ? g! : `Choose ${a!}, then ${b!.replace(/\. (?=[A-Z])/g, " ;; ")}`)],
  // Rise.
  [/^Return (target creature card from a graveyard) and (target creature) on the battlefield to their owners' hands/i, "Return $1 to its owner's hand. Return $2 to its owner's hand"],
  // Serene Remembrance : le sort lui-même.
  [/\bmana value (\d+) or greater to its owner's hand/i, "mana value $1 or greater to its owner's hand"],
  // Triumph : « creatures you controlled ».
  [/\bbasic land types among lands you control\b/i, "basic land types among lands you control"],
  // 608.2h : « as you cast ~ » se lit à la résolution dans les autres lecteurs ; ici la quantité est notée au lancement par `auLancement`.
  // Untap and goad.
  [/\b(Untap|Tap) and goad (that creature|target [^.]+?|it)(?=\.|$)/gi, "$1 $2. Goad it"],
  // Path of Mettle : « tokens … that's tapped ».
  [/\bCreate (\w+) of those tokens instead\b/i, "Create $1 of those tokens instead"],
  // Blood for Bones, Charnel Serenade : une carte choisie, pas visée.
  [/^(Look at (?:target \w+'s|its controller's) hand)\. Draw a card/i, "$1. Draw a card"],
  // Stern Scolding.
  [/\bTarget opponent chooses a creature they control\. (?:Exile it|Exile that creature)\b/i, "Target opponent exiles a creature they control"],
  [/\bTarget opponent chooses a creature they control\. Destroy it\b/i, "Target opponent chooses a creature they control. Destroy that creature"],
  // Fractalize & co : pluriel de propriétaires.
  [/\btheir owners' libraries\b/gi, "their owners' libraries"],
  // Seeds, Turtle Tracks.
  [/\bAny number of target players may each /i, "Any number of target players each may "],
];

const EXTREMES = /^(target (?:[a-z]+ )?creature) with the (greatest|least) (power|toughness|mana value) among creatures (?:on the battlefield|(your opponents control|target opponent controls|they control))$/i;

/** « target … » lu comme cible unique d'un permanent. */
function cibleDe(texte: string, lire: Lire): TargetSpec | null {
  const lu = lire(point(`Destroy ${texte}`));
  const [spec] = lu.targets;
  return lu.unknown.length === 0 && lu.targets.length === 1 && lu.effects.length === 1 && spec?.permanent && !spec.anyNumber ? spec : null;
}

const complet = (lu: SpellEffects): boolean => lu.unknown.length === 0 && !lu.modes && lu.effects.length > 0;

/** Une phrase sans pronom, lue par les lecteurs du corps des déclencheurs (« When ~ enters, … ») : ni événement ni source. */
function parDeclencheur(phrase: string): Repris | null {
  if (enDeclencheur || /~|"|\b(?:he|she|him|her|his|hers|it|its|that|those|they|them|their|this|another|other)\b/i.test(phrase.replace(/\btheir (?:choice|hand|library|graveyard|owners?'?s?)\b|\bits (?:owner|controller)'s\b/gi, "")) || /^(?:if|when|whenever|at|then|otherwise)\b/i.test(phrase)) return null;
  enDeclencheur = true;
  try {
    const lu = parsePermanentAbilities(`When this creature enters, ${phrase.charAt(0).toLowerCase()}${point(phrase.slice(1))}`, "Aucune Carte", "Creature — Goblin");
    const t = lu.triggers.length === 1 && lu.unknown.length === 0 ? lu.triggers[0]! : null;
    const effets = t?.effects;
    if (!t || t.optional || !effets || !complet(effets) || /"(?:self|source|toSelf)"|"event|Event|[a-z]Self"|counterSelf|eventAmount/.test(JSON.stringify(effets))) return null;
    // La lecture d'une capacité est gardée en cache : rendue en copie, ses effets reçoivent ensuite une condition.
    return structuredClone({ targets: effets.targets, effects: effets.effects });
  } finally {
    enDeclencheur = false;
  }
}
let enDeclencheur = false;

/** Le dernier objet choisi à la résolution, s'il l'a été après la dernière cible. */
const dernierChoix = (effets: Effect[]): Extract<Effect, { type: "choisirEnCible" }> | undefined => effets.filter((e): e is Extract<Effect, { type: "choisirEnCible" }> => e.type === "choisirEnCible").at(-1);

/** Les phrases qui parlent de l'objet choisi : lues comme si elles le visaient. */
function suiteDuChoix(phrase: string, targets: TargetSpec[], effets: Effect[], lire: Lire): Repris | null {
  const choix = dernierChoix(effets);
  if (!choix) return null;
  const nom = choix.zone === "graveyard" ? "card" : (choix.filtre.types.length === 1 ? choix.filtre.types[0]! : "permanent");
  const m = /\b(?:it|that (?:creature|permanent|card|planeswalker|land|artifact)|the chosen (?:creature|permanent|card))\b(?!'|\u2019)/i.exec(phrase);
  if (!m || /\btarget\b/i.test(phrase.slice(0, m.index))) return null;
  const essais =
    choix.zone === "graveyard"
      ? [`${phrase.slice(0, m.index)}target card from your graveyard${phrase.slice(m.index + m[0].length)}`, `${phrase.slice(0, m.index)}target creature card from your graveyard${phrase.slice(m.index + m[0].length)}`]
      : [nom, "creature", "permanent"].map((n) => `${phrase.slice(0, m.index)}target ${n}${phrase.slice(m.index + m[0].length)}`);
  for (const t of essais) {
    const lu = lire(point(cap(t)));
    const [premiere, ...autres] = lu.targets;
    if (!complet(lu) || !premiere || premiere.anyNumber || (choix.zone === "graveyard" ? !premiere.graveyard : !premiere.permanent)) continue;
    // La première cible est l'objet choisi ; les suivantes sont de vraies cibles.
    const n = targets.length;
    return { targets: autres, effects: lu.effects.map((e) => deplacerRangs(e, (i) => (i === 0 ? choix.target : n + i - 1))) };
  }
  return null;
}

const deplacerRangs = (e: Effect, f: (i: number) => number): Effect => mapTargets(e, f);

const FILTRE_CONTROLE = /^(.+?) (?:they|that player) controls?$/i;

/** Les phrases propres à cette suite ; les nouvelles cibles prennent leur rang après `targets`. */
export function lireGesteSuite(phrase: string, targets: TargetSpec[], effets: Effect[], lire: Lire): Repris | null {
  let m: RegExpExecArray | null;
  const n = targets.length;
  const seul = (e: Effect, t: TargetSpec[] = []): Repris => ({ targets: t, effects: [e] });
  const rang = RANG_CHOISI + effets.filter((e) => e.type === "choisirEnCible").length;

  // Deuxième ordre au même joueur visé (réécriture ci-dessus) : pas une deuxième cible.
  if (phrase.startsWith("@")) {
    const lu = lire(point(cap(phrase.slice(1))));
    if (!complet(lu)) return null;
    if (lu.targets.length === 0) return { targets: [], effects: lu.effects };
    return lu.targets.length === 1 && lu.targets[0]!.player && targets.at(-1)?.player ? { targets: [], effects: lu.effects.map((e) => offsetTargets(e, n - 1)) } : null;
  }
  const suite = suiteDuChoix(phrase, targets, effets, lire);
  if (suite) return suite;

  // --- Un objet choisi à la résolution, sans être visé ---
  // Imperial Edict, Sakashima's Will, Fatal Grudge.
  if ((m = /^(target opponent|target player|that player|an opponent) chooses an? (.+)$/i.exec(phrase))) {
    const qui = m[1]!.toLowerCase();
    const cible = qui.startsWith("target");
    if (qui === "an opponent" || (qui === "that player" && !targets.at(-1)?.player)) return null;
    const who: Who = { target: cible ? n : n - 1 };
    const t = cible ? [playerTarget(qui)] : [];
    const k = FILTRE_CONTROLE.exec(m[2]!);
    const filtre = k && parsePermanentFilter(k[1]!);
    if (filtre && !filtre.controller) return seul({ type: "choisirEnCible", target: rang, qui: who, zone: "battlefield", filtre }, t);
    const c = /^(.*?)card in their graveyard$/i.exec(m[2]!);
    const cim = c && parseGraveyardTarget(`target ${c[1]!}card from your graveyard`);
    return cim ? seul({ type: "choisirEnCible", target: rang, qui: who, zone: "graveyard", filtre: { types: [], notTypes: [] }, carte: cim }, t) : null;
  }
  // Crush Underfoot, Settle the Score, Reckoner Shakedown.
  if ((m = /^choose an? (.+? you control)$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(m[1]!);
    return filtre ? seul({ type: "choisirEnCible", target: rang, zone: "battlefield", filtre }) : null;
  }
  if ((m = /^(put (?:an?|two|three|four|X) \S+ counters?) on an? (?!target|another)([^.]+? you control)$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(m[2]!);
    const lu = filtre && lire(point(`${cap(m[1]!)} on target permanent`));
    return lu && complet(lu) && lu.targets.length === 1 ? { targets: [], effects: [{ type: "choisirEnCible", target: rang, zone: "battlefield", filtre: filtre! }, ...lu.effects.map((e) => deplacerRangs(e, () => rang))] } : null;
  }
  // Blood for Bones, Charnel Serenade, Mission Briefing : une carte de ton cimetière choisie à la résolution.
  if ((m = /^(return|put|exile) (an?|another) ((?:[a-z]+ (?:or )?)*?card)( with [^.]+?)? from your graveyard( .+)?$/i.exec(phrase))) {
    const carte = parseGraveyardTarget(`target ${m[3]!}${m[4] ?? ""} from your graveyard`);
    const lu = carte && lire(point(`${cap(m[1]!)} target ${m[3]!}${m[4] ?? ""} from your graveyard${m[5] ?? ""}`));
    return lu && complet(lu) && lu.targets.length === 1 ? { targets: [], effects: [{ type: "choisirEnCible", target: rang, zone: "graveyard", filtre: { types: [], notTypes: [] }, carte: carte! }, ...lu.effects.map((e) => deplacerRangs(e, () => rang))] } : null;
  }
  if ((m = /^choose an? ([^.]*?card) in your graveyard$/i.exec(phrase))) {
    const carte = parseGraveyardTarget(`target ${m[1]!} from your graveyard`);
    return carte ? seul({ type: "choisirEnCible", target: rang, zone: "graveyard", filtre: { types: [], notTypes: [] }, carte }) : null;
  }

  // --- Un choix, puis ce qu'il décide ---
  const options = (labels: string[], textes: string[]): Repris | null => {
    const lus = textes.map((t) => lire(t));
    return lus.every((l) => complet(l) && l.targets.length === 0) ? seul({ type: "choixDuJoueur", who: "you", options: labels.map((label, i) => ({ label, effets: lus[i]!.effects })) }) : null;
  };
  if ((m = /^choose odd or even, then (.+?) with (mana value|power) of the chosen quality$/i.exec(phrase))) return options(["Impair", "Pair"], ["odd", "even"].map((q) => point(cap(`${m![1]!.replace(/\beach (creature|permanent)/i, "all $1s")} with an ${q} ${m![2]!}`))));
  if ((m = /^choose a number between (\d+) and (\d+), then (.+)$/i.exec(phrase))) {
    const [a, b] = [parseInt(m[1]!, 10), parseInt(m[2]!, 10)];
    const corps = m[3]!;
    const mots = Object.fromEntries(Object.entries(NUMBER_WORDS).map(([mot, v]) => [v, mot]));
    const nombres = Array.from({ length: b - a + 1 }, (_, i) => a + i);
    return options(nombres.map(String), nombres.map((v) => point(cap(corps.replace(/greater than or equal to the chosen number/i, `${v} or greater`).replace(/less than or equal to the chosen number/i, `${v} or less`).replace(/\bthat many ([a-z]+)s\b/i, v === 1 ? "a $1" : `${mots[v] ?? v} $1s`)))));
  }
  if ((m = /^choose (creature|land) or (land|nonland), then (.+)$/i.exec(phrase))) return options([m[1]!, m[2]!].map((t) => ({ creature: "Créature", land: "Terrain", nonland: "Non-terrain" })[t.toLowerCase()]!), [m[1]!, m[2]!].map((t) => point(cap(m![3]!.replace(/ ;; /g, ". ").replace(/\ball cards of the chosen type\b/gi, `all ${t} cards`).replace(/\ba card of the chosen kind\b/gi, `a ${t} card`)))));

  // --- La cible la plus forte, la plus faible ---
  // Topple, Wretched Banquet.
  if ((m = /^(destroy|exile) (.+)$/i.exec(phrase)) && EXTREMES.test(m[2]!.replace(/ if it has the (least|greatest) (power) or is tied for \1 \2 among creatures on the battlefield$/i, " with the $1 $2 among creatures on the battlefield"))) {
    const x = EXTREMES.exec(m[2]!.replace(/ if it has the (least|greatest) (power) or is tied for \1 \2 among creatures on the battlefield$/i, " with the $1 $2 among creatures on the battlefield"))!;
    const spec = !x[4] && cibleDe(x[1]!, lire);
    if (!spec || /mana/i.test(x[3]!)) return null;
    const permanent = { ...spec.permanent!, extreme: { quoi: x[3]!.toLowerCase() as "power" | "toughness", sens: /^g/i.test(x[2]!) ? ("max" as const) : ("min" as const) } };
    // Wretched Banquet : n'importe quelle créature peut être visée, la condition se vérifie à la résolution (608.2b).
    if (/ if it has the /i.test(m[2]!)) return { targets: [spec], effects: [{ type: m[1]!.toLowerCase(), target: n, ifTargetIs: { target: n, etat: { permanent: { types: [], notTypes: [], extreme: permanent.extreme } } } } as Effect] };
    return { targets: [{ ...spec, permanent, label: permanentLabel(permanent) }], effects: [{ type: m[1]!.toLowerCase(), target: n } as Effect] };
  }

  // --- Dégagement ---
  // Breaking Wave.
  if (/^simultaneously untap all tapped creatures and tap all untapped creatures$/i.test(phrase)) return seul({ type: "inverserEngagement", filtre: { types: ["creature"], notTypes: [] } });
  // Tangle, Spore Cloud.
  if (/^each attacking creature( and each blocking creature)? doesn't untap during its controller's next untap step$/i.test(phrase)) {
    return seul({ type: "noUntap", on: { filter: { types: ["creature"], notTypes: [], state: / and /i.test(phrase) ? "attackingOrBlocking" : "attacking" } } });
  }

  // --- Zones entières ---
  // Morality Shift, Harness Infinity (701.12c).
  if ((m = /^exchange your (hand|graveyard) and (graveyard|library)$/i.exec(phrase))) return seul({ type: "echangerZones", zones: [m[1]!.toLowerCase() as "hand" | "graveyard", m[2]!.toLowerCase() as "graveyard" | "library"] });
  // Identity Crisis, Thought Distortion.
  if ((m = /^exile all (?:(.+?) )?cards from (target player's|target opponent's|that player's|your) hand and graveyard$/i.exec(phrase))) {
    const filtre = m[1] ? parsePermanentFilter(m[1]!.replace(/^(noncreature), (nonland)$/i, "$1, $2 permanent")) : undefined;
    if (filtre === null) return null;
    const cible = /^target/i.test(m[2]!);
    if (/^that/i.test(m[2]!) && !targets.at(-1)?.player) return null;
    return seul({ type: "viderZones", who: /^your/i.test(m[2]!) ? "you" : { target: cible ? n : n - 1 }, zones: ["hand", "graveyard"], ...(filtre ? { filtre } : {}) }, cible ? [playerTarget(m[2]!.replace(/'s$/, "").toLowerCase())] : []);
  }
  // Strategic Betrayal.
  if (/^target opponent exiles a creature they control and their graveyard$/i.test(phrase)) return { targets: [playerTarget("target opponent")], effects: [{ type: "exilerLesSiens", who: { target: n }, nombre: 1, filtre: { types: ["creature"], notTypes: [] } }, { type: "viderZones", who: { target: n }, zones: ["graveyard"] }] };
  // Final Act (122.1).
  if ((m = /^(each opponent|target player|target opponent) loses all counters$/i.exec(phrase))) return seul({ type: "perdreMarqueurs", who: /^each/i.test(m[1]!) ? "opponents" : { target: n } }, /^each/i.test(m[1]!) ? [] : [playerTarget(m[1]!.toLowerCase())]);
  // Hurkyl's Recall : « owns », pas « controls ».
  if ((m = /^return all (.+?) target player owns to (?:their|its owner's) hand$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(m[1]!);
    return filtre ? seul({ type: "rendreLesSiens", target: n, filtre }, [playerTarget("target player")]) : null;
  }
  // Curfew.
  if ((m = /^each player returns an? (.+?) they control to its owner's hand$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(m[1]!);
    return filtre ? seul({ type: "chacunRend", who: "all", filtre }) : null;
  }
  // End Hostilities : ce qui est attaché l'est au moment de la destruction, en même temps (704.3).
  if (/^destroy all creatures and all permanents attached to creatures$/i.test(phrase)) return seul({ type: "destroyAll", filter: { types: [], notTypes: [], anyOf: [{ types: ["creature"], notTypes: [] }, { types: [], notTypes: [], attacheAUn: { types: ["creature"], notTypes: [] } }] } });
  // Leadership Vacuum (903.9).
  if (/^target player returns each commander they control from the battlefield to the command zone$/i.test(phrase)) return seul({ type: "commandantsAuBercail", target: n }, [playerTarget("target player")]);
  // Oketra's Last Mercy, Repay in Kind (119.5).
  if (/^your life total becomes equal to your starting life total$/i.test(phrase)) return seul({ type: "totalDeVie", who: "you", vers: "depart" });
  if (/^each player's life total becomes the lowest life total among all players$/i.test(phrase)) return seul({ type: "totalDeVie", who: "all", vers: "plusBas" });
  // Mana Short.
  if (/^that player loses all unspent mana$/i.test(phrase) && targets.at(-1)?.player) return seul({ type: "viderReserve", who: { target: n - 1 } });
  // Chance for Glory : sans durée, l'effet dure jusqu'à la fin de la partie (611.2a), pour les créatures de ce moment (611.2c).
  if ((m = /^creatures you control gain ([a-z ]+)$/i.exec(phrase))) {
    const lu = lire(point(`${phrase} until end of turn`));
    return complet(lu) && lu.targets.length === 0 && lu.effects.every((e) => e.type === "grantAll") ? { targets: [], effects: lu.effects.map((e) => ({ ...e, duration: "forever" }) as Effect) } : null;
  }
  // Full Flowering.
  if ((m = /^(populate|manifest dread) X times$/i.exec(phrase))) {
    const lu = lire(point(cap(m[1]!)));
    return complet(lu) ? seul({ type: "repeter", nombre: "X", effets: lu.effects }) : null;
  }
  // Ghostly Flicker, Lake-town Mariners.
  if ((m = /^exile two target (.+?) you control, then return (?:them|those cards) to the battlefield under (your|their owner's) control$/i.exec(phrase))) {
    const nom = m[1]!.replace(/, and\/or |, | and\/or /g, " or ").replace(/(\w)s\b/g, "$1");
    const spec = cibleDe(`target ${nom.replace(/ or (?=.* or )/g, ", ")} you control`, lire);
    return spec ? { targets: [0, 1].map(() => ({ ...spec, distinct: true })), effects: [{ type: "partirEtRevenir", targets: [n, n + 1], ...(/^your$/i.test(m[2]!) ? { sousTon: true } : {}) }] } : null;
  }
  // Sudden Disappearance.
  if ((m = /^exile all (.+?) (target player|target opponent) controls$/i.exec(phrase))) {
    const filter = parsePermanentFilter(m[1]!);
    return filter && !filter.controller ? seul({ type: "exileAll", filter, player: n }, [playerTarget(m[2]!.toLowerCase())]) : null;
  }
  // Oblation.
  if ((m = /^le proprietaire pioche (\w+)$/i.exec(phrase)) && targets.at(-1)?.permanent && NUMBER_WORDS[m[1]!.toLowerCase()]) return seul({ type: "repeter", nombre: 1, proprietaireDe: n - 1, effets: [{ type: "draw", who: "you", count: NUMBER_WORDS[m[1]!.toLowerCase()]! }] });
  // Thoughts of Ruin.
  if ((m = /^(each player|target opponent|target player) sacrifices an? (.+?) of their choice for each (.+)$/i.exec(phrase))) {
    const lu = lire(point(cap(`${m[1]!} sacrifices a ${m[2]!} of their choice`)));
    const nombre = /\bthey\b/i.test(m[3]!) ? null : quantityOf(`the number of ${m[3]!.replace(/^(\w+)/, (mot) => (/s$/.test(mot) || /^\w+ counters? on /i.test(m![3]!) ? mot : `${mot}s`))}`, -1);
    return nombre !== null && complet(lu) && lu.effects.length === 1 && lu.effects[0]!.type === "sacrificeMany" ? { targets: lu.targets, effects: [offsetTargets({ ...lu.effects[0]!, nombre } as Effect, n)] } : null;
  }
  // Incriminate, Cannibalize, Barrin's Spite, Retribution, Trial of Agony : deux cibles d'un même joueur, dont l'une est choisie à la résolution.
  if ((m = /^choose two target creatures controlled by the same (player|opponent)$/i.exec(phrase))) {
    const spec = cibleDe(/^o/i.test(m[1]!) ? "target creature an opponent controls" : "target creature", lire);
    return spec ? { targets: [0, 1].map(() => ({ ...spec, distinct: true, memeControleurs: true })), effects: [] } : null;
  }
  if (n >= 2 && targets.at(-1)!.memeControleurs && targets.at(-2)!.memeControleurs) {
    const r = RANG_CHOISI + 10;
    const sur = (texte: string, rang: number): Effect[] | null => {
      const lu = lire(point(cap(texte)));
      return complet(lu) && lu.targets.length === 1 ? lu.effects.map((e) => mapTargets(e, () => rang)) : null;
    };
    const choix = (par: "controleur" | "toi"): Effect => ({ type: "uneDesCibles", target: r, parmi: n - 2, nombre: 2, par });
    const dejaChoisi = effets.some((e) => e.type === "uneDesCibles");
    if (/^(?:that player|their controller) (?:sacrifices one of them of their choice|chooses and sacrifices one of (?:them|those creatures))$/i.test(phrase)) return { targets: [], effects: [{ type: "uneDesCibles", target: r, parmi: n - 2, nombre: 2, par: "controleur", sacrifiee: true }] };
    if (/^that player chooses one of those creatures$/i.test(phrase)) return seul(choix("controleur"));
    if ((m = /^exile one of those creatures and (put .+?) on the other$/i.exec(phrase))) {
      const autre = sur(`${m[1]!} on target creature`, r + 1);
      return autre && { targets: [], effects: [choix("toi"), { type: "exile", target: r }, ...autre] };
    }
    if (dejaChoisi && (m = /^(.+?), and the other (can't block this turn)$/i.exec(phrase))) {
      const [a, b] = [sur(m[1]!.replace(/that creature/i, "target creature"), r), sur(`Target creature ${m[2]!}`, r + 1)];
      return a && b && { targets: [], effects: [...a, ...b] };
    }
    if (dejaChoisi && /\bthe other\b/i.test(phrase)) {
      const autre = sur(phrase.replace(/\bthe other\b/i, "target creature"), r + 1);
      return autre && { targets: [], effects: autre };
    }
  }
  // Portent, Discombobulate, Ransack.
  if ((m = new RegExp(`^look at the top (${NB}) cards of (your|target player's|target opponent's) library, then put them back in any order$`, "i").exec(phrase))) {
    const cible = !/^your$/i.test(m[2]!);
    return seul({ type: "rangerDessus", ...(cible ? { target: n } : {}), nombre: NUMBER_WORDS[m[1]!.toLowerCase()]! }, cible ? [playerTarget(m[2]!.replace(/'s$/, "").toLowerCase())] : []);
  }
  if ((m = new RegExp(`^look at the top (${NB}) cards of (target player|target opponent)'s library, then put any number of them on the bottom of that library in any order and the rest on top of the library in any order$`, "i").exec(phrase))) return seul({ type: "rangerDessus", target: n, nombre: NUMBER_WORDS[m[1]!.toLowerCase()]!, ouDessous: true }, [playerTarget(m[2]!.toLowerCase())]);
  // Temporal Tribulation, Sudden Disappearance : le retour retardé de ce qui vient de partir (603.7).
  const parti = effets.at(-1);
  if (/^return those cards to the battlefield under their owner's control at the beginning of the next end step$/i.test(phrase) && (parti?.type === "exile" || (parti?.type === "exileAll" && parti.player !== undefined))) return seul({ type: "delayedAtEnd", action: "returnBattlefield", ...(parti.type === "exileAll" ? { of: { avant: [1] } } : {}) });
  // Catastrophe : choisi à la résolution.
  if ((m = /^destroy all (\w+) or all (\w+)$/i.exec(phrase))) return options([cap(m[1]!), cap(m[2]!)].map((t) => ({ Lands: "Terrains", Creatures: "Créatures" })[t] ?? t), [`Destroy all ${m[1]!}.`, `Destroy all ${m[2]!}${/creature/i.test(m[2]!) ? " and they can't be regenerated" : ""}.`]);
  if ((m = /^untap all (.+?) (target opponent|target player) controls$/i.exec(phrase))) {
    const filter = parsePermanentFilter(m[1]!);
    return filter && !filter.controller ? seul({ type: "untapAll", filter, player: n }, [playerTarget(m[2]!.toLowerCase())]) : null;
  }
  if (/^you may have that player shuffle$/i.test(phrase) && targets.at(-1)?.player) return seul({ type: "peutFaireMelanger", target: n - 1 });
  // Fatal Push : « if you control …, destroy that creature if it has mana value 4 or less ».
  if ((m = /^(destroy|counter|exile) that (\w+) if it has mana value (\d+) to (\d+)$/i.exec(phrase)) && (targets.at(-1)?.permanent || targets.at(-1)?.spell)) {
    const [minManaValue, maxManaValue] = [parseInt(m[3]!, 10), parseInt(m[4]!, 10)];
    const etat = targets.at(-1)!.spell ? { spell: { types: [], notTypes: [], minManaValue, maxManaValue } } : { permanent: { types: [], notTypes: [], minManaValue, maxManaValue } };
    return seul({ type: m[1]!.toLowerCase(), target: n - 1, ifTargetIs: { target: n - 1, etat } } as Effect);
  }
  // Fateseal (701.29).
  if ((m = /^fateseal (\d+)$/i.exec(phrase))) return seul({ type: "fateseal", nombre: parseInt(m[1]!, 10) });

  // --- Le contrôleur ou le propriétaire de la cible ---
  const derniere = targets.at(-1);
  if (derniere?.permanent || derniere?.spell) {
    // Unwanted Remake.
    if (/^its controller manifests dread$/i.test(phrase)) return seul({ type: "commeJoueur", who: { controllerOf: n - 1 }, effets: [{ type: "manifestDread" }] });
    // Vex, Oblation, Unravel : « that spell's controller … ».
    if ((m = /^that spell's controller (.+)$/i.exec(phrase)) && derniere.spell) {
      const lu = lire(point(`You ${m[1]!.replace(/\bmay (?=draw)/i, "may ").replace(/^(draw|lose|gain|mill|discard|create)s\b/i, "$1")}`));
      const effects = complet(lu) && lu.targets.length === 0 ? lu.effects.map((e) => ("who" in e && e.who === "you" ? ({ ...e, who: { controllerOf: n - 1 } } as Effect) : null)) : [];
      return effects.length > 0 && effects.every((e) => e) ? { targets: [], effects: effects as Effect[] } : null;
    }
    // Phthisis.
    if (/^its controller loses life equal to its power plus its toughness$/i.test(phrase)) {
      const [a, b] = ["power", "toughness"].map((quoi) => lire(`Destroy target creature. Its controller loses life equal to its ${quoi}.`));
      return a && b && complet(a) && complet(b) && a.effects.length === 2 && b.effects.length === 2 ? { targets: [], effects: [a.effects[1]!, b.effects[1]!].map((e) => offsetTargets(e, n - 1)) } : null;
    }
  }

  // --- Plusieurs cibles d'une même phrase ---
  // Cone of Flame, Arc Trail.
  if ((m = /^~ deals (\d+) damage to any target, (\d+) damage to another target, and (\d+) damage to a third target$/i.exec(phrase))) {
    const une = lire("~ deals 1 damage to any target.").targets[0];
    if (!une) return null;
    return { targets: [0, 1, 2].map(() => ({ ...une, distinct: true, otherThanPrevious: true })), effects: [1, 2, 3].map((i) => ({ type: "damage", target: n + i - 1, amount: parseInt(m![i]!, 10) }) as Effect) };
  }
  // Hex (601.2c : exactement autant de cibles).
  if ((m = new RegExp(`^(destroy|exile) (${NB}) target ([^.]+)$`, "i").exec(phrase))) {
    const spec = cibleDe(`target ${m[3]!.replace(/s\b(?=$| )/, "")}`, lire);
    const k = NUMBER_WORDS[m[2]!.toLowerCase()]!;
    return spec ? { targets: Array.from({ length: k }, () => ({ ...spec, distinct: true })), effects: Array.from({ length: k }, (_, i) => ({ type: m![1]!.toLowerCase(), target: n + i }) as Effect) } : null;
  }
  // Plow Under, Rebuking Ceremony : l'ordre est celui du propriétaire (401.4) quand les deux sont au même.
  if ((m = /^put two target (lands|artifacts) on top of their owners' libraries$/i.exec(phrase))) {
    const lu = lire(point(`Put target ${m[1]!.slice(0, -1)} on top of its owner's library`));
    if (!complet(lu) || lu.targets.length !== 1) return null;
    return { targets: [0, 1].map(() => ({ ...lu.targets[0]!, distinct: true })), effects: [0, 1].flatMap((i) => lu.effects.map((e) => offsetTargets(e, n + i))) };
  }
  // Memory's Journey, Prying Questions : le même joueur visé fait deux choses.
  if ((m = /^(target (?:opponent|player)) ((?:loses|gains|discards|draws|mills|sacrifices) .+?) and ((?:loses|gains|puts|discards|draws|mills|sacrifices|creates) .+)$/i.exec(phrase))) {
    const [a, b] = [m[2]!, m[3]!].map((v) => lire(point(cap(`${m![1]!} ${v}`))));
    if (!a || !b || !complet(a) || !complet(b) || a.targets.length !== 1 || b.targets.length !== 1) return null;
    return { targets: a.targets, effects: [...a.effects, ...b.effects].map((e) => offsetTargets(e, n)) };
  }
  // Mutiny, Breaking of the Fellowship : la deuxième créature est au même joueur.
  if (/^target creature an opponent controls deals damage equal to its power to another target creature that player controls$/i.test(phrase)) {
    const spec = cibleDe("target creature an opponent controls", lire);
    return spec ? { targets: [{ ...spec, distinct: true, memeControleurs: true }, { ...spec, distinct: true, memeControleurs: true, another: true }], effects: [{ type: "bite", a: n, b: n + 1 }] } : null;
  }
  // Show and Tell, Metamorphose, Divine Gambit.
  if ((m = /^(each player|target opponent|that player|that opponent) may put an? (.+?)( card)? from their hand onto the battlefield$/i.exec(phrase))) {
    const mots = m[2]!.replace(/ card$/i, "");
    const filtre = /^permanent$/i.test(mots) ? { types: [], notTypes: [] } : parsePermanentFilter(mots.replace(/, or | or |, /g, " or ").replace(/ or (?=.* or )/g, ", ").replace(/ or /, " or "));
    const qui = m[1]!.toLowerCase();
    if (!filtre || (/^that/.test(qui) && !targets.at(-1)?.player && !targets.at(-1)?.permanent)) return null;
    const who: Who = qui === "each player" ? "all" : qui === "target opponent" ? { target: n } : targets.at(-1)!.player ? { target: n - 1 } : { controllerOf: n - 1 };
    return seul({ type: "mettreDeLaMain", who, filtre }, qui === "target opponent" ? [playerTarget("target opponent")] : []);
  }
  // Incite, Alchemist's Gift.
  if ((m = /^(target creature) (becomes (?:white|blue|black|red|green) until end of turn) and (attacks this turn if able)$/i.exec(phrase))) {
    const [a, b] = [m[2]!, m[3]!].map((v) => lire(point(cap(`${m![1]!} ${v}`))));
    return a && b && complet(a) && complet(b) && a.targets.length === 1 && b.targets.length === 1 ? { targets: a.targets, effects: [...a.effects, ...b.effects].map((e) => offsetTargets(e, n)) } : null;
  }
  if ((m = /^target creature gets ([+-]\d+\/[+-]\d+) and gains your choice of ([a-z ]+) or ([a-z ]+) until end of turn$/i.exec(phrase))) {
    const [a, b] = [`Target creature gets ${m[1]!} until end of turn.`, `Target creature gains your choice of ${m[2]!} or ${m[3]!} until end of turn.`].map(lire);
    return a && b && complet(a) && complet(b) && a.targets.length === 1 && b.targets.length === 1 ? { targets: a.targets, effects: [...a.effects, ...b.effects].map((e) => offsetTargets(e, n)) } : null;
  }
  // Essence Filter, Reign of Terror : l'un ou l'autre, au choix.
  if ((m = /^destroy all (.+?) or all (.+)$/i.exec(phrase))) {
    const lus = [m[1]!, m[2]!].map((t) => lire(point(`Destroy all ${t}`)));
    return lus.every((l) => complet(l) && l.targets.length === 0) ? seul({ type: "choixDuJoueur", who: "you", options: [`Détruire : ${m[1]!}`, `Détruire : ${m[2]!}`].map((label, i) => ({ label, effets: lus[i]!.effects })) }) : null;
  }
  // Lava Storm.
  if ((m = /^(~ deals \w+ damage to each attacking creature) or (~ deals \w+ damage to each blocking creature)$/i.exec(phrase))) {
    const lus = [m[1]!, m[2]!].map((t) => lire(point(t)));
    return lus.every(complet) ? seul({ type: "choixDuJoueur", who: "you", options: ["Les créatures attaquantes", "Les créatures bloqueuses"].map((label, i) => ({ label, effets: lus[i]!.effects })) }) : null;
  }
  // « Forked Lightning » : au plus trois cibles différentes, chacune avec au moins 1 blessure (601.2d).
  if ((m = /^(~ deals \w+ damage divided as you choose among) (one, two, or three|one or two) (target .+|targets)$/i.exec(phrase))) {
    const lu = lire(point(`${m[1]!} any number of ${m[3]!}`));
    return complet(lu) && lu.targets.length === 1 ? { targets: [{ ...lu.targets[0]!, maxDistinct: /three/i.test(m[2]!) ? 3 : 2 }], effects: lu.effects.map((e) => offsetTargets(e, n)) } : null;
  }
  // Path to the Festival… : les corps de déclencheurs lisent d'autres phrases encore.
  return ((r) => r && { targets: r.targets, effects: r.effects.map((e) => offsetTargets(e, n)) })(parDeclencheur(phrase));
}

// --- Plusieurs phrases qui n'ont de sens qu'ensemble ---

/** « their library », « they control » d'un joueur : redit avec « you » ; ses verbes perdent leur « s ». */
const enToi = (t: string): string =>
  t
    .replace(/^(\w+?)(?:ses|s)\b/i, (g) => ({ searches: "search", puts: "put", creates: "create", returns: "return", sacrifices: "sacrifice", draws: "draw", discards: "discard", exiles: "exile", gains: "gain", loses: "lose" })[g.toLowerCase()] ?? g)
    .replace(/, puts\b/gi, ", put")
    .replace(/, then shuffles\b/gi, ", then shuffle")
    .replace(/\btheir (library|graveyard|hand)\b/gi, "your $1")
    .replace(/\bthey control\b/gi, "you control")
    .replace(/ of their choice\b/gi, "");

type Bloc = { targets: TargetSpec[]; effects: Effect[] };

function lireBloc(ligne: string, lire: Lire): Bloc | null {
  let m: RegExpExecArray | null;
  const tien = (t: string): Effect[] | null => {
    const lu = lire(point(cap(t)));
    return complet(lu) && lu.targets.length === 0 ? lu.effects : null;
  };
  // Tempt with Vengeance, Tempt with Discovery.
  if ((m = /^(?:Tempting offer — )?Choose (target [^."]+)\. ([^."]+)\. Each opponent may ([^."]+)\. For each opponent who does, ([^."]+)\.$/i.exec(ligne))) {
    const spec = cibleDe(m[1]!, lire);
    const [a, b, c] = [m[2]!, m[3]!, m[4]!].map((t) => {
      const lu = lire(point(cap(t.replace(/\bthat (?:creature|permanent)\b/i, m![1]!))));
      return complet(lu) && lu.targets.length === 1 ? lu.effects : null;
    });
    return spec && a && b && c ? { targets: [spec], effects: [...a, { type: "offreTentante", accepte: b, retour: c, question: "accepter l'offre ?" }] } : null;
  }
  if ((m = /^(?:Tempting offer — )?([^."]+)\. (?:Then )?each opponent may ([^."]+)\. For each opponent who (?:does|searches a library this way), ([^."]+)\.( Then each player who searched a library this way shuffles\.)?$/i.exec(ligne))) {
    const cherche = (t: string): string => (m![4] && !/shuffle/i.test(t) ? `${t}, then shuffle` : t);
    const [a, b, c] = [tien(cherche(m[1]!)), tien(cherche(enToi(m[2]!))), tien(cherche(m[3]!.replace(/\byou (create|draw)\b/gi, "$1")))];
    return a && b && c && { targets: [], effects: [...a, { type: "offreTentante", accepte: b, retour: c, question: "accepter l'offre ?" }] };
  }
  // Pir's Whim, Virtus's Maneuver, Zndrsplt's Judgment.
  if ((m = /^For each player, choose friend or foe\. Each friend ([^."]+)\. Each foe ([^."]+)\.$/i.exec(ligne))) {
    const [ami, ennemi] = [tien(enToi(m[1]!)), tien(enToi(m[2]!))];
    return ami && ennemi && { targets: [], effects: [{ type: "amisEtEnnemis", ami, ennemi }] };
  }
  // Souhaits (Living Wish, Burning Wish).
  if (/^You may reveal an? [^."]+ card you own from outside the game and put it into your hand\.$/i.test(ligne)) return { targets: [], effects: [{ type: "horsPartie" }] };
  // Eureka, Hypergenesis.
  if ((m = /^Starting with you, each player may put an? ([^."]+?) card from their hand onto the battlefield\. Repeat this process until no one puts a card onto the battlefield\.$/i.exec(ligne))) {
    const filtre = /^permanent$/i.test(m[1]!) ? { types: [], notTypes: ["instant", "sorcery"] } : parsePermanentFilter(m[1]!);
    return filtre && { targets: [], effects: [{ type: "poserTourATour", filtre }] };
  }
  // Intellectual Offering, Benevolent Offering, Sylvan Offering, Infernal Offering : deux adversaires choisis à la résolution, sans être visés.
  if ((m = /^Choose an opponent\. ([^"]+)$/i.exec(ligne)) && /\bthat player\b/i.test(m[1]!)) {
    const texte = m[1]!
      .replace(/\bYou and that player each ([a-z]+) ([^.]+)\./i, (_g, v: string, suite: string) => `You ${v} ${suite}. That player ${v}s ${suite}.`)
      .replace(/ and all ([^.]+?) that player controls\./i, ". Untap all $1 that player controls.")
      .replace(/ and that player gains/i, ". That player gains")
      .replace(/, then that player returns/i, ". That player returns");
    const effects: Effect[] = [{ type: "choisirEnCible", target: RANG_CHOISI, zone: "joueur", filtre: { types: [], notTypes: [] } }];
    for (const phrase of texte.split(/(?<=\.) /)) {
      const lu = lire(phrase.replace(/\bthat player\b/gi, (g) => (g[0] === "T" ? "Target opponent" : "target opponent")));
      const sien = complet(lu) ? null : /^That player (.+)\.$/i.exec(phrase);
      const corps = sien && tien(enToi(sien[1]!));
      if (corps) effects.push({ type: "commeJoueur", who: { target: RANG_CHOISI }, effets: corps });
      else if (complet(lu) && lu.targets.length <= 1 && (lu.targets.length === 0 || lu.targets[0]!.player)) effects.push(...lu.effects.map((e) => mapTargets(e, () => RANG_CHOISI)));
      else return null;
    }
    return { targets: [], effects };
  }
  // Shape Anew : la seule cible est « choisie » par son contrôleur, qui la sacrifie (701.21a).
  if ((m = /^The controller of (target \w+) sacrifices it, then (reveals .+)$/i.exec(ligne))) {
    const spec = cibleDe(m[1]!, lire);
    const suite = spec && lireBloc(`Destroy ${m[1]!}. Its controller ${m[2]!}`, lire);
    return suite && { targets: [spec], effects: [{ type: "uneDesCibles", target: RANG_CHOISI, parmi: 0, nombre: 1, par: "controleur", sacrifiee: true }, ...suite.effects.slice(1)] };
  }
  // Polymorph, Transmogrify, Divergent Transformations, Shape Anew.
  if ((m = /^(.+?\.) (?:(?:Its|That creature's) controller|That player|For each of those (?:creatures|permanents), its controller) reveals cards from the top of their library until (?:they reveal an? (\w+) card|an? (\w+) card is revealed)(?:\. (?:The|That) player puts|, puts) that card onto the battlefield, then shuffles (?:the rest|all other cards revealed this way) into their library\.$/i.exec(ligne))) {
    const lu = lire(m[1]!);
    if (!complet(lu) || lu.targets.length === 0 || !lu.targets.every((t) => t.permanent && !t.anyNumber)) return null;
    const type = (m[2] ?? m[3])!.toLowerCase();
    return { targets: lu.targets, effects: [...lu.effects, ...lu.targets.map((_, i): Effect => ({ type: "revealUntil", types: [type], to: "battlefield", libraryOf: { controllerOf: i }, shuffleRest: true }))] };
  }
  return null;
}

/** Le texte, ligne par ligne, quand l'une d'elles est un bloc : les autres lignes doivent se lire toutes seules. */
export function lireBlocs(texte: string, lireSeul: Lire): SpellEffects | null {
  // Une phrase d'un bloc peut elle-même être un geste de ce fichier.
  const vus = new Set<string>();
  const lire: Lire = (t) => {
    const lu = lireSeul(t);
    if (lu.unknown.length === 0 || vus.has(t) || /\. |\n/.test(t)) return lu;
    vus.add(t);
    const geste = lireGesteSuite(t.replace(/\.$/, ""), [], [], lire);
    vus.delete(t);
    return geste ? { ...geste, unknown: [] } : lu;
  };
  const lignes = texte.split("\n").map((l) => l.trim()).filter(Boolean);
  const blocs = lignes.map((l) => lireBloc(l, lire));
  if (blocs.every((b) => !b)) return null;
  const reste = lignes.filter((_, i) => !blocs[i]);
  const autres = reste.length > 0 ? lire(reste.join("\n")) : null;
  // Des phrases à effet entre deux blocs : leur ordre compte, elles ne sont lues qu'après le dernier bloc.
  const apres = autres && autres.effects.length > 0;
  if (autres && (autres.unknown.length > 0 || autres.modes || (apres && blocs.at(-1) !== null))) return null;
  const targets: TargetSpec[] = [];
  const effects: Effect[] = [];
  for (const b of [...blocs, ...(apres ? [{ targets: autres!.targets, effects: autres!.effects }] : [])]) {
    if (!b) continue;
    const n = targets.length;
    // `mapTargets` ne descend pas dans les listes d'effets : un bloc de ce genre ne se décale pas.
    if (n > 0 && b.targets.length > 0 && b.effects.some((e) => /"(?:accepte|effets|ami)":\[/.test(JSON.stringify(e)))) return null;
    // Les objets choisis à la résolution gardent leur rang d'un bloc à l'autre : chacun est remplacé avant de resservir.
    effects.push(...b.effects.map((e) => mapTargets(e, (i) => (i >= RANG_CHOISI ? i : i + n))));
    targets.push(...b.targets);
  }
  return { ...(autres ?? {}), targets, effects, unknown: [] };
}

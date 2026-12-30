/**
 * Éphémères et rituels : les phrases conditionnelles d'un sort, et ses tournures que les autres lecteurs ne lisent pas (dernier recours sur le texte entier)
 *
 * `relireSort` est essayé après toutes les autres relectures de `parseSpellEffects` : une lecture existante ne change jamais.
 *   1. `REECRITURES` : la même chose dite autrement, relue par tous les lecteurs ;
 *   2. `lireConditionnel` : chaque phrase est séparée de sa condition (« If C, A », « A if C », « A instead if C », « Otherwise, B »), lue sans elle à la suite des
 *      phrases d'avant, puis ses effets portent la condition. La condition vient de `conditionDe` : l'état de la partie (`ifCond`), ce qu'est ou était la cible
 *      (`ifTargetIs.etat`), ou la façon dont le sort a été lancé (n'importe quelle condition que les lecteurs savent mettre devant « you gain 1 life »).
 * « Instead » (608.2e, 614.1a pour les effets de remplacement seulement) : la phrase remplacée porte la condition niée. Elle est vérifiée sur la même information que
 * la phrase qui la remplace (`condNote`, ou l'état de la cible au début de la résolution), si bien qu'une seule des deux a lieu.
 */
import { parsePermanentFilter, permanentLabel, playerTarget } from "../effects-filters.js";
import { offsetTargets, parseSpellFilter } from "../effects-match.js";
import { type Effect, parseGraveyardTarget, type PermanentFilter, type SpellEffects, type TargetSpec, type Who } from "../effects-types.js";
import { NOTE_AU_LANCEMENT } from "../effects-types-effets-29.js";
import { parseStaticCondition } from "../statics.js";
import { NUMBER_WORDS, selfToTilde, stripAbilityWord } from "../text.js";
import { splitSentencesOutsideQuotes } from "./outils.js";
import { lireBlocs, lireGesteSuite, REECRITURES_SUITE } from "./sorts-suite.js";

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const point = (t: string): string => (/[.")]$/.test(t) ? t : `${t}.`);

type Lire = (texte: string) => SpellEffects;
type Cond = Partial<Effect>;
/** Une condition et sa négation, telles que les effets les portent ; `non` absent : la condition ne sait pas être niée. */
type Condition = { oui: Cond; non?: Cond };

/** Le texte redit comme les lecteurs l'attendent. */
const REECRITURES: [RegExp, string | ((...m: string[]) => string)][] = [
  ...REECRITURES_SUITE,
  // Misleading Motes, Aether Gust.
  [/\btarget ([^.•]+?)'s owner puts it on their choice of the top or bottom of their library/gi, "the owner of target $1 puts it on their choice of the top or bottom of their library"],
  [/^Choose target ([^.]+)\. Its owner puts it on their choice/i, "The owner of target $1 puts it on their choice"],
  // Run Afoul, Exile into Darkness.
  [/\b(sacrifices an? [a-z ]*?creature) of their choice ((?:with|that) [^.,]+?)(?=[.,]| until)/gi, "$1 $2 of their choice"],
  // Skulduggery, Rookie Mistake : deux bonus d'une même durée.
  [/^Until end of turn, (.+? gets? [+-]\w+\/[+-]\w+),? and (.+? gets? [+-]\w+\/[+-]\w+)\.?$/i, (_g, a, b) => `${cap(a!)} until end of turn. ${cap(b!)} until end of turn.`],
  // Aspirant's Ascent.
  [/^Until end of turn, (target .+? gets? [+-]\w+\/[+-]\w+(?:,| and) .+?)\.?$/i, "$1 until end of turn."],
  // Unnerving Assault, Dawnglow Infusion.
  [/^(.+? if (\{\w\}) was spent to cast ~), and (.+? if (\{\w\}) was spent to cast ~)\.?$/i, (_g, a, _b, c) => `${a!}. ${cap(c!)}.`],
  [/^You gain X life if (\{\w\}) was spent to cast ~ and X life if (\{\w\}) was spent to cast ~\.?$/i, "You gain X life if $1 was spent to cast ~. You gain X life if $2 was spent to cast ~."],
  // Incremental Growth, Stand Together.
  [/^Put (\S+ [+-]\d\/[+-]\d counters?) on target creature,? (?:and )?(\S+ [+-]\d\/[+-]\d counters?) on another target creature(?:, and (\S+ [+-]\d\/[+-]\d counters?) on a third target creature)?\.?$/i, (_g, a, b, c) => `Put ${a!} on target creature. Put ${b!} on another target creature.${c ? ` Put ${c} on another target creature.` : ""}`],
  [/\bTarget player untaps all (.+?) they control\b/gi, "Untap all $1 target player controls"],
  // Imaginary Threats, Mana Vapors.
  [/\bdon't untap during their next untap step\b/gi, "don't untap during their controller's next untap step"],
  [/\bCreatures don't untap during target player's next untap step\b/i, "Creatures target player controls don't untap during their controller's next untap step"],
  [/\bWhen (?:it|that creature) dies this turn\b/g, "When that creature dies this turn"],
  [/\bExile all cards from target player's graveyard\b/i, "Target player exiles their graveyard"],
  [/\bShuffle all cards from your graveyard into your library\b/i, "Shuffle your graveyard into your library"],
  // Chandra's Flame Wave, Radiating Lightning.
  [/~ deals (\w+) damage to (target (?:player|opponent)) and (?:(\w+) damage to )?each (creature|creature or planeswalker) that player controls/gi, (_g, a, qui, b, quoi) => `~ deals ${a!} damage to ${qui!}. ~ deals ${b ?? a!} damage to each ${quoi!} that player controls`],
  [/\bLook at (target (?:player|opponent))'s hand and choose (a [a-z, ]*?card) from it\./gi, "Look at $1's hand. You choose $2 from it."],
  // Druidic Ritual, Sudden Reclamation.
  [/\bReturn (up to one )?(?:a|one)? ?(\w+) card and (up to one |an? )(\w+) card from your graveyard to your hand/gi, (_g, u, a, v, b) => `Return ${u ? "up to one" : "a"} ${a!} card from your graveyard to your hand. Return ${v!}${b!} card from your graveyard to your hand`],
  [/\bDraw (\w+) cards, then (?=(?:put a card from your hand|shuffle a card from your hand|untap)\b)/gi, "Draw $1 cards. Then "],
];

/** Conditions booléennes de `Effect` : la négation est `false`. */
const BOOLEENNES = new Set(["ifKicked", "ifGift", "ifPaid", "ifMainPhase", "ifFirstResolution", "ifExtra", "ifCastFromExile", "ifCastFromGraveyard", "ifCastFromHand"]);

function nier(cond: Cond): Cond | undefined {
  const cles = Object.keys(cond);
  if (cles.length !== 1) return undefined;
  const [k] = cles as [keyof Effect];
  const v = (cond as Record<string, unknown>)[k];
  if (BOOLEENNES.has(k)) return { [k]: !v } as Cond;
  if (k === "ifClash") return { ifClash: v === "win" ? "lose" : "win" };
  if (k === "ifCastAlt" && typeof v === "string") return { ifCastAlt: { not: v } } as Cond;
  if (["ifManaSpent", "ifSacrificed", "ifDesignation"].includes(k) && !(v as { not?: boolean }).not) return { [k]: { ...(v as object), not: true } } as Cond;
  return undefined;
}

const COULEURS = "(?:white|blue|black|red|green)";
/** « a Goblin or Orc », « legendary », « blue or black », « attacking », « a Nissa planeswalker », « an artifact creature card » : le nom et son article, sans « card » / « spell ». */
function descriptions(pred: string): string[] | null {
  const t = pred.trim();
  if (new RegExp(`^${COULEURS}(?:(?:, |,? or )${COULEURS})*$`).test(t)) return t.split(/,? or |, /).map((k) => `${k} OBJET`);
  if (/^(?:legendary|nonbasic|basic|snow|tapped|untapped|attacking|blocking|colorless|multicolored|modified|enchanted|equipped|nonlegendary|token|nontoken)$/.test(t)) return [`${t} OBJET`];
  const m = /^an? (.+?)(?: (?:card|spell))?$/.exec(t);
  if (t === "kicked") return ["kicked OBJET"];
  if (!m || /\b(?:that|with|which|until)\b/.test(m[1]!)) return null;
  const noms = m[1]!.split(/,? or |, /).map((x) => x.replace(/^an? /, ""));
  return noms;
}

/** Le filtre d'une description, selon la sorte de cible. */
function etatDe(spec: TargetSpec, nom: string, avec = ""): Pick<TargetSpec, "permanent" | "spell" | "graveyard"> | null {
  if (spec.permanent) {
    const permanent = parsePermanentFilter(`${nom.replace("OBJET", "permanent")}${avec}`);
    return permanent && { permanent };
  }
  if (spec.spell) {
    const mv = /^ with mana value (\d+) or less$/.exec(avec);
    if (avec && !mv) return null;
    const mot = nom.replace(/ ?OBJET/, "");
    const spell = mot === "" ? { types: [], notTypes: [] } : mot === "kicked" ? { types: [], notTypes: [], kicke: true as const } : parseSpellFilter(mot);
    return spell && { spell: { ...spell, ...(mv ? { maxManaValue: parseInt(mv[1]!, 10) } : {}) } };
  }
  if (spec.graveyard) {
    const mot = nom.replace(/ ?OBJET/, "");
    const graveyard = parseGraveyardTarget(`target ${mot ? `${mot} ` : ""}card${avec} from a graveyard`);
    return graveyard && { graveyard };
  }
  return null;
}

const IL = "(?:it|(?:that|the) (?:creature|permanent|land|artifact|enchantment|planeswalker|card|spell))";
const SON = "(?:its|(?:that|the) (?:creature|permanent|land|artifact|enchantment|planeswalker|card|spell)'s)";

/** Ce qu'est (« is ») ou était (« was ») la dernière cible. */
function conditionSurLaCible(texte: string, target: number, spec: TargetSpec): Condition | null {
  let m: RegExpExecArray | null;
  const t = texte.trim().replace(/^It/, "it").replace(/^That/, "that");
  let noms: string[] | null = null;
  let avec = "";
  let avant = false;
  let not = false;
  if (new RegExp(`^${IL} was dealt damage this turn$`).test(t)) {
    const etat = { permanent: { types: [], notTypes: [], damagedThisTurn: true }, avant: true as const };
    return { oui: { ifTargetIs: { target, etat } }, non: { ifTargetIs: { target, not: true, etat } } };
  }
  if ((m = new RegExp(`^(?:it's|${IL} (?:is|was|isn't|wasn't)) (not )?(.+)$`).exec(t))) {
    avant = / was(?:n't)? /.test(m[0]);
    not = !!m[1] || /^(?:it|(?:that|the) \w+) (?:is|was)n't /.test(m[0]);
    if (m[2] === "dealt damage this turn") return null;
    noms = descriptions(m[2]!);
  } else if ((m = new RegExp(`^${SON} (mana value|power|toughness) (is|was) (.+)$`).exec(t)) || (m = new RegExp(`^${IL} (?:has|had) (mana value|power|toughness)( )(.+)$`).exec(t))) {
    if (!/^(?:\d+|X)(?: or (?:less|greater))?$/.test(m[3]!)) return null;
    avant = m[2] === "was" || / had /.test(m[0]);
    noms = [""];
    avec = ` with ${m[1]!} ${m[3]!}`;
  } else if ((m = new RegExp(`^${IL} (has|had) (an? (?:\\S+ )?counter on it|flying|toxic|infect|deathtouch|lifelink|trample|reach|defender)$`).exec(t))) {
    avant = m[1] === "had";
    noms = [""];
    avec = ` with ${m[2]!}`;
  } else if (new RegExp(`^${IL} entered this turn$`).test(t)) {
    noms = [""];
    avec = " that entered this turn";
  }
  if (!noms) return null;
  const etats = noms.map((n) => etatDe(spec, n === "" ? "OBJET" : n, avec));
  if (etats.some((e) => !e)) return null;
  const etat = etats.length === 1 ? etats[0]! : { ou: etats as NonNullable<(typeof etats)[number]>[] };
  const oui = { ifTargetIs: { target, etat: { ...etat, ...(avant ? { avant: true as const } : {}) } } };
  const non = { ifTargetIs: { ...oui.ifTargetIs, not: true } };
  return not ? { oui: non, non: oui } : { oui, non };
}

/** Les mots qui renvoient à une phrase d'avant. */
const REPREND = /\b(?:it|its|that|those|they|them|their)\b/i;

/** Une condition qui parle d'un objet de l'effet ou de ce qu'il vient de faire n'est pas un état de la partie. */
const HORS_ETAT = /^(?:it|its|it's|he|she|his|her|they|their|that|those|this spell|the)\b|\b(?:this way|would|do|does|don't|doesn't|instead)$|\b(?:this way|another)\b/i;

/** Un sort n'a ni événement ni permanent source : une phrase où les lecteurs en trouvent un est lue de travers. (`returnEventCard` : la dernière carte exilée.) */
const horsSujet = (effects: Effect[]): boolean => /"(?:type":"(?:(?!returnEventCard)[a-zA-Z]*Event|counterTriggering|grantTriggerSelf)|event|toSelf)/.test(JSON.stringify(effects)) || effects.some((e) => e.type === "returnEventCard" && !e.exilee);

const VIDE: SpellEffects = { targets: [], effects: [], unknown: [] };

type Morceau = { cond: Condition; corps: string; instead: boolean; texte: string };

/** `sortEntier` : le texte d'un sort, jamais le corps d'une capacité déclenchée (qui a ses propres lecteurs pour « if » et « you may » en tête). `dejaLu` : la lecture (incomplète) de ce texte par les autres lecteurs. */
export function relireSort(oracleText: string, cardName: string, dejaLu: SpellEffects, relire: Lire, sortEntier = false): SpellEffects | null {
  if (/•/.test(oracleText)) return null;
  // « Exile target … », « Regenerate target … » : le verbe d'une carte du même nom, pas la carte.
  const verbe = /^(?:Exile|Regenerate|Destroy|Tap|Counter|Fight)$/.test(cardName) ? cardName.toLowerCase() : null;
  const texte = selfToTilde(oracleText, verbe ? "" : cardName).replace(verbe ? new RegExp(`^${verbe} target`, "i") : /$^/, `${verbe ?? ""} target`).trim();
  // Les mêmes phrases sont relues plusieurs fois : chaque lecture est gardée, et rendue en copie (les effets reçoivent ensuite leur condition).
  const lues = new Map<string, SpellEffects>([[texte, dejaLu]]);
  const lire: Lire = (t) => {
    let lu = lues.get(t);
    if (!lu) lues.set(t, (lu = relire(t)));
    return lu.unknown.length > 0 ? lu : structuredClone(lu);
  };
  const reecrit = REECRITURES.reduce((t, [re, vers]) => t.replace(re, vers as string), texte);
  if (reecrit !== texte) {
    const lu = lire(reecrit);
    if (lu.unknown.length === 0 && (lu.effects.length > 0 || lu.modes)) return lu;
  }
  const blocs = lireBlocs(reecrit, lire);
  if (blocs) return blocs;
  // Les relectures d'une phrase ne redécoupent pas à leur tour.
  if (enCours) return null;
  enCours = true;
  try {
    return lireConditionnel(reecrit, lire, sortEntier);
  } finally {
    enCours = false;
  }
}
let enCours = false;

/** Les mots qui ne disent qu'une addition à la phrase d'avant. */
const sansAussi = (t: string): string => t.replace(/\b(it|he|she|they|~|that creature|those creatures|you) also (?=\w)/i, "$1 ").replace(/^also /i, "").replace(/ gets? an additional (?=[+-])/i, (g) => (/gets/i.test(g) ? " gets " : " get "));

function lireConditionnel(texte: string, lire: Lire, sortEntier: boolean): SpellEffects | null {
  if (/^(?:when|whenever|at) /i.test(texte)) return null;
  // Les lignes de coût et de mots-clés (« Kicker {2} », « As an additional cost … ») gardent leur ligne, devant les phrases de l'effet.
  const entete: string[] = [];
  const phrases: string[] = [];
  for (const ligne of texte.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const seule = lire(ligne);
    if (phrases.length === 0 && seule.unknown.length === 0 && seule.effects.length === 0 && seule.targets.length === 0 && !seule.modes) entete.push(ligne);
    else phrases.push(...splitSentencesOutsideQuotes(ligne).map((p) => p.trim()).filter(Boolean));
  }
  // 603.4 : « When …, if C, A » : la condition d'une capacité déclenchée est vérifiée aussi au déclenchement ; elle appartient à ses lecteurs.
  if (!sortEntier && /^(?:then )?if\b/i.test(stripAbilityWord(phrases[0] ?? ""))) return null;
  // « When …, you may A. If you do, B » : le choix, le prix ou la cible facultative d'une capacité déclenchée appartient à ses lecteurs.
  if (!sortEntier && /^you may\b/i.test(stripAbilityWord(phrases[0] ?? "")) && (phrases.length === 1 || /\b(?:if|when) you (?:do|don't)\b/i.test(texte))) return null;
  const avecEntete = (ps: string[]): string => [...entete, ps.map((p) => point(cap(p))).join(" ")].filter(Boolean).join("\n");
  /** Les phrases lues, sans leur condition. */
  let dit: string[] = [];
  let dernier: SpellEffects | null = null;
  const lus: { effects: Effect[]; phrase: string; cond?: Condition; non?: true }[] = [];
  const targets: TargetSpec[] = [];
  const effets: Effect[] = [];
  let vues = 0;

  const conditionDe = (t: string, i: number): Condition | null => {
    // Un état de la partie, vérifié une seule fois pour la phrase et celle qu'elle remplace (`condNote`).
    if ((!HORS_ETAT.test(t) || /^it's (?:not |neither |either )?(?:your turn|night|day)\b/i.test(t)) && !/[."]/.test(t)) {
      const c = parseStaticCondition(t);
      if (c && c.kind !== "targets") return { oui: { ifCond: c, condNote: `${i}:${t}` }, non: { ifCond: c, condNote: `${i}:${t}`, condNon: true } };
    }
    // Steer Clear, Faerie Fencing : « if you controlled a Mount as you cast ~ » : vérifiée en lançant le sort.
    const lance = /^(you (?:controlled|control|had|have) .+) as you cast ~$/i.exec(t)?.[1]?.replace(/^you controlled/i, "you control").replace(/^you had/i, "you have");
    if (lance) {
      const c = parseStaticCondition(lance);
      const note = `${NOTE_AU_LANCEMENT}${lance}`;
      return c && c.kind !== "targets" ? { oui: { ifCond: c, condNote: note }, non: { ifCond: c, condNote: note, condNon: true } } : null;
    }
    // « If ~ was cast from anywhere other than your hand » : la négation d'une condition lue.
    if (/^(?:~|it) (?:wasn't cast from your hand|was cast from anywhere other than your hand)$/i.test(t)) {
      const c = conditionDe("~ was cast from your hand", i);
      return c?.non ? { oui: c.non, non: c.oui } : null;
    }
    // « If the creature you control entered this turn » : la seule cible de ce contrôleur.
    const nommee = /^the (creature|permanent) (you control|an opponent controls|you don't control) (?=is|was|entered|has|had)/i.exec(t);
    if (nommee) {
      const tien = /^you control/i.test(nommee[2]!);
      const rangs = targets.flatMap((s, k) => (s.permanent && !s.anyNumber && !s.player && (tien ? s.permanent.controller === "you" : s.permanent.controller === "opponent" || s.permanent.controller === "notYou") ? [k] : []));
      return rangs.length === 1 ? conditionSurLaCible(`it ${t.slice(nommee[0].length)}`, rangs[0]!, targets[rangs[0]!]!) : null;
    }
    const rang = targets.length - 1;
    const spec = targets[rang];
    if (spec && !spec.anyNumber && !spec.perOpponent && !spec.maxX && (targets.length === 1 || !targets[rang - 1]!.upTo || !spec.upTo)) {
      const c = conditionSurLaCible(t, rang, spec);
      if (c) return c;
    }
    // La réponse à la question de la phrase d'avant.
    if (/^(?:you|they|that player|no one) (?:do|does|don't|doesn't)$/i.test(t) && lus.at(-1)?.effects.some((e) => (e.type === "peut" || (e.type === "mainDansBibliotheque" && e.facultatif) || e.type === "mayPayCost"))) {
      const fait = /^no one does$|n't$/i.test(t);
      return { oui: { ifPaid: !fait }, non: { ifPaid: fait } };
    }
    // Comment le sort a été lancé : la condition que les lecteurs mettent devant n'importe quel effet.
    if (/^(?:it|its|that|those|they|the (?!gift))\b/i.test(t) || /\bthis way\b/i.test(t)) return null;
    const base = dit.length > 0 ? lire(avecEntete(dit)) : null;
    const sonde = lire(avecEntete([...dit, `If ${t}, you gain 1 life`]));
    const e = sonde.unknown.length === 0 && sonde.effects.length === (base?.effects.length ?? 0) + 1 ? sonde.effects.at(-1)! : null;
    if (!e || e.type !== "life") return null;
    const oui: Cond = Object.fromEntries(Object.entries(e as object).filter(([k]) => /^(?:if|si[A-Z]|cond)/.test(k))) as unknown as Cond;
    if (Object.keys(oui).length === 0 || oui.ifControls || oui.ifGraveyard) return null;
    const non = nier(oui);
    return { oui, ...(non ? { non } : {}) };
  };

  const separer = (phrase: string, i: number): Morceau | null => {
    const sans = (corps: string): { corps: string; instead: boolean } => {
      const m = /^instead,? (.+)$/i.exec(corps) ?? /^(.+?),? instead$/i.exec(corps);
      return m ? { corps: m[1]!, instead: true } : { corps, instead: false };
    };
    const tete = /^if (.+)$/i.exec(phrase);
    if (tete) {
      for (const v of tete[1]!.matchAll(/, /g)) {
        const t = tete[1]!.slice(0, v.index);
        const cond = conditionDe(t, i);
        if (cond) return { cond, texte: t, ...sans(tete[1]!.slice(v.index + 2)) };
      }
      return null;
    }
    if (/["•]/.test(phrase)) return null;
    for (const v of [...phrase.matchAll(/ (instead )?if /g)].reverse()) {
      if (/^ if able\b/.test(phrase.slice(v.index))) continue;
      let t = phrase.slice(v.index + v[0].length);
      const apres = / instead$/.test(t);
      if (apres) t = t.replace(/ instead$/, "");
      let cond = conditionDe(t, i);
      // « Destroy target creature if it has mana value 2 or less » : la condition parle de la cible de cette phrase même.
      if (!cond && /^(?:it|its|that|the)\b/i.test(t)) {
        const ajout = nouveaux(dit, sans(phrase.slice(0, v.index)).corps)?.lu.targets.slice(targets.length) ?? [];
        if (ajout.length === 1) {
          targets.push(ajout[0]!);
          cond = conditionDe(t, i);
          targets.pop();
        }
      }
      if (cond) {
        const s = sans(phrase.slice(0, v.index));
        return { cond, texte: t, corps: s.corps, instead: s.instead || !!v[1] || apres };
      }
    }
    return null;
  };

  /** Lit `phrase` à la suite de `avant` ; ses seuls effets, si les phrases d'avant se lisent comme avant. */
  const nouveaux = (avant: string[], phrase: string): { lu: SpellEffects; effects: Effect[]; base: number } | null => {
    const base = avant.length > 0 ? lire(avecEntete(avant)) : null;
    // « destroy it », « exile that creature » : la cible, jamais l'objet d'un événement.
    const geste = /^(exile|destroy|tap|untap) (?:it|that (?:creature|permanent|artifact|land))$/i.exec(phrase)?.[1]?.toLowerCase();
    if (geste && base && targets.at(-1)?.permanent && !targets.at(-1)!.anyNumber) return { lu: base, effects: [{ type: geste === "untap" ? "untapTarget" : geste, target: targets.length - 1 } as Effect], base: base.targets.length };
    const contre = targets.at(-1)?.spell ? /^counter that spell(?:, then (scry \d+|draw a card))?$/i.exec(phrase) : null;
    if (contre) return { lu: base ?? VIDE, effects: [{ type: "counter", target: targets.length - 1 }, ...(contre[1] ? lire(point(cap(contre[1]))).effects : [])], base: targets.length };
    const lu = lire(avecEntete([...avant, phrase]));
    // Une phrase d'avant n'est lue que par `lireGeste` ou `reprendre` : celle-ci est lue seule, si elle ne parle que d'elle-même.
    if (base && base.unknown.length > 0) {
      const seule = lire(avecEntete([phrase]));
      const debut = phrase.replace(/\b(?:target|you|your|each|any|an opponent)\b.*$/i, "");
      if (seule.unknown.length === 0 && !seule.modes && seule.effects.length > 0 && !/\b(?:it|its|that|those|they|them|their|he|she|the (?:creature|permanent)|this way)\b/i.test(debut) && !/\b(?:this way|another target|any other target|that player|that (?:creature|permanent|spell|card)|chosen)\b/i.test(phrase) && !horsSujet(seule.effects))
        return { lu: { ...seule, targets: [...targets, ...seule.targets] }, effects: seule.effects.map((e) => offsetTargets(e, targets.length)), base: targets.length };
    }
    if (lu.unknown.length > 0) {
      let repris = lireGeste(phrase, targets, effets, lire) ?? reprendre(phrase, targets, dit.at(-1), lire);
      // « You may A » : la question, puis A si la réponse est oui ; « If you do, … » suit la même réponse.
      const permis = repris ? null : /^you may (.+)$/i.exec(phrase);
      if (permis) {
        const corps = permis[1]!.replace(/^have (~|target \w+(?: \w+)?|it|that creature) (deal|get|gain|fight)\b/i, "$1 $2s");
        const seul = lire(point(cap(corps)));
        const libre = seul.unknown.length === 0 && !seul.modes && seul.effects.length > 0 && !REPREND.test(corps) && !horsSujet(seul.effects) && !seul.effects.some((e) => /^(?:sacrifice|discard|pay)/.test(e.type));
        const fait = lireGeste(corps, targets, effets, lire) ?? reprendre(corps, targets, dit.at(-1), lire) ?? (libre ? { targets: seul.targets, effects: seul.effects.map((e) => offsetTargets(e, targets.length)) } : null);
        if (fait && fait.effects.every((e) => e.ifPaid === undefined)) repris = { targets: fait.targets, effects: [{ type: "peut" }, ...fait.effects.map((e) => ({ ...e, ifPaid: true }) as Effect)] };
      }
      if (repris) vues++;
      return repris && { lu: { ...(base ?? lu), targets: [...targets, ...repris.targets], unknown: [] }, effects: repris.effects, base: targets.length };
    }
    if (lu.modes) return null;
    // « Whenever it deals combat damage …, exile … . You may play those cards » : la suite appartient au déclencheur.
    if (effets.at(-1)?.type === "delayedTrigger" && REPREND.test(phrase)) return null;
    const n = base?.effects.length ?? 0;
    const k = base?.targets.length ?? 0;
    if (lu.effects.length <= n || JSON.stringify(lu.effects.slice(0, n)) !== JSON.stringify(base?.effects ?? []) || JSON.stringify(lu.targets.slice(0, k)) !== JSON.stringify(base?.targets ?? [])) return null;
    const effects = lu.effects.slice(n);
    // Un sort n'a pas d'événement : une phrase qui en trouve un est lue de travers.
    if (horsSujet(effects)) return null;
    return { lu, effects, base: k };
  };
  const garder = (r: { lu: SpellEffects; effects: Effect[] }, phrase: string, cond?: Condition, non?: true): boolean => {
    const c = cond && (non ? cond.non : cond.oui);
    if (cond && !c) return false;
    // Une condition déjà lue avec le corps (« If C, A if D ») ne se compose pas.
    if (c && r.effects.some((e) => Object.keys(c).some((k) => k in e))) return false;
    if (c) for (const e of r.effects) Object.assign(e, structuredClone(c as object));
    targets.push(...r.lu.targets.slice(targets.length));
    effets.push(...r.effects);
    dernier = r.lu;
    lus.push({ effects: r.effects, phrase, ...(cond ? { cond } : {}), ...(non ? { non } : {}) });
    return true;
  };

  for (const [i, brute] of phrases.entries()) {
    const phrase = stripAbilityWord(brute.replace(/\.$/, "")).replace(/^then /i, "");
    const precedent = lus.at(-1);
    const sinon = /^otherwise, (.+)$/i.exec(phrase);
    if (sinon) {
      if (!precedent?.cond || precedent.non) return null;
      const r = nouveaux(dit, sansAussi(sinon[1]!));
      if (!r || r.lu.targets.length > targets.length || !garder(r, sinon[1]!, precedent.cond, true)) return null;
      dit.push(sansAussi(sinon[1]!));
      continue;
    }
    const s = separer(phrase, i);
    if (!s) {
      const r = nouveaux(dit, phrase);
      if (!r || !garder(r, phrase)) return null;
      dit.push(phrase);
      continue;
    }
    vues++;
    const corps = sansAussi(s.corps);
    if (!s.instead) {
      const r = nouveaux(dit, corps);
      if (!r || !garder(r, corps, s.cond)) return null;
      dit.push(corps);
      continue;
    }
    // 608.2e : la phrase remplacée n'a lieu que si la condition n'est pas remplie.
    if (!precedent || precedent.cond || !s.cond.non || precedent.effects.some((e) => Object.keys(s.cond.oui).some((k) => k in e))) return null;
    // Vérifiée avant que la phrase remplacée n'agisse.
    const avantTout = (c: Cond): Cond => (c.ifTargetIs?.etat && effets.length === precedent.effects.length ? { ifTargetIs: { ...c.ifTargetIs, etat: { ...c.ifTargetIs.etat, avant: true } } } : c);
    const cond = { oui: avantTout(s.cond.oui), non: avantTout(s.cond.non) };
    const avant = dit.slice(0, -1);
    const redite = redire(corps, precedent.phrase);
    const r = (redite ? memesCibles(nouveaux(avant, redite), targets) : null) ?? memesCibles(nouveaux(dit, corps), targets) ?? (precedent.effects.length > 0 ? memesCibles(nouveaux(avant, corps), targets) : null);
    if (!r) return null;
    // « Clash with an opponent, then return … » : l'affrontement lui-même a toujours lieu.
    const remplaces = precedent.effects.filter((e) => !(cond.oui.ifClash && e.type === "clash"));
    // « You may put it on top instead » : refusé, la phrase d'avant a lieu quand même.
    const refus = r.effects[0]?.type === "peut" ? remplaces.map((e) => ({ ...structuredClone(e), ifPaid: false }) as Effect) : [];
    if (refus.length > 0 && remplaces.some((e) => e.ifPaid !== undefined)) return null;
    for (const e of remplaces) Object.assign(e, structuredClone(cond.non as object));
    if (!garder({ ...r, effects: [...r.effects, ...refus] }, corps, cond)) return null;
  }
  if (vues === 0 || !dernier) return null;
  return { ...(dernier as SpellEffects), targets, effects: effets, unknown: [] };
}

type Repris = { targets: TargetSpec[]; effects: Effect[] };

/**
 * Une phrase qui reprend la dernière cible (« it », « that creature », « those creatures », « that player ») : lue comme si elle la visait elle-même, puis ses effets
 * portent sur la cible déjà choisie. Aucun « target » nouveau n'est ajouté pour elle (115.1).
 */
function reprendre(phrase: string, targets: TargetSpec[], avant: string | undefined, lire: Lire): Repris | null {
  const essayer = (rang: number, texte: string, sorte: (t: TargetSpec) => boolean): Repris | null => {
    const geste = lireGeste(texte, [], [], lire);
    const lu = geste ? { ...geste, unknown: [], modes: undefined } : lire(point(cap(texte)));
    const [premiere, ...autres] = lu.targets;
    if (lu.unknown.length > 0 || lu.modes || lu.effects.length === 0 || !premiere || !sorte(premiere) || (premiere.permanent && Object.keys(premiere.permanent).some((k) => !["types", "notTypes"].includes(k))) || premiere.another || premiere.distinct !== undefined && !premiere.anyNumber) return null;
    if (autres.length > 0 && rang !== targets.length - 1) return null;
    if (horsSujet(lu.effects)) return null;
    return { targets: autres.map((t) => (t.ofPlayer !== undefined ? { ...t, ofPlayer: t.ofPlayer + rang } : t)), effects: lu.effects.map((e) => offsetTargets(e, rang)) };
  };
  const simple = (t: TargetSpec): boolean => !!t.permanent && !t.spell && !t.graveyard && !t.player && !t.anyNumber;
  let m: RegExpExecArray | null;
  // « The creature you control », « the permanent you don't control » : la cible de ce contrôleur, s'il n'y en a qu'une.
  if ((m = /\b(?:the|that) (creature|permanent)( you control| an opponent controls| you don't control)(?!')/i.exec(phrase))) {
    const tien = / you control/i.test(m[2]!);
    const rangs = targets.flatMap((t, i) => (simple(t) && (tien ? t.permanent!.controller === "you" : t.permanent!.controller === "opponent" || t.permanent!.controller === "notYou") ? [i] : []));
    if (rangs.length === 1) return essayer(rangs[0]!, `${phrase.slice(0, m.index)}target ${m[1]!}${phrase.slice(m.index + m[0].length)}`, simple);
  }
  const rang = targets.length - 1;
  const spec = targets[rang];
  if (!spec) return null;
  if (simple(spec) && (rang === 0 || !simple(targets[rang - 1]!)) && (m = /\b(?:it|(?:that|the) (creature|permanent|artifact|land|planeswalker|enchantment|Equipment|Aura))\b(?!'|\u2019)/i.exec(phrase)) && !/\btarget\b/i.test(phrase.slice(0, m.index))) {
    const mot = m[1]?.toLowerCase() ?? (spec.permanent!.types.length === 1 ? spec.permanent!.types[0]! : "permanent");
    for (const nom of [...new Set([mot, "creature", "permanent"])]) {
      const lu = essayer(rang, `${phrase.slice(0, m.index)}target ${nom}${phrase.slice(m.index + m[0].length)}`, simple);
      if (lu) return lu;
    }
  }
  if (spec.permanent && spec.anyNumber && (m = /\b(?:they|those (?:creatures|permanents|artifacts|lands))\b(?!'|\u2019)/i.exec(phrase))) {
    return essayer(rang, `${phrase.slice(0, m.index)}any number of target ${spec.permanent.types.length === 1 && spec.permanent.types[0] === "creature" ? "creatures" : "permanents"}${phrase.slice(m.index + m[0].length)}`, (t) => !!t.permanent && !!t.anyNumber);
  }
  if (spec.player && !spec.permanent && !spec.anyNumber && (m = /\bthat player\b(?!'|\u2019)/i.exec(phrase))) {
    return essayer(rang, `${phrase.slice(0, m.index)}target player${phrase.slice(m.index + m[0].length)}`, (t) => !!t.player && !t.permanent && !t.anyNumber);
  }
  // « Creatures you control get … . Those creatures / They gain … » : le même groupe, dans la même résolution.
  const groupe = /^((?:all )?creatures (?:you control|your opponents control)) (?:gets?|gains?) .+ until end of turn$/i.exec(avant ?? "")?.[1];
  if (groupe && (m = /^(untap )?(?:they|those creatures)\b/i.exec(phrase))) {
    const lu = lire(point(cap(`${m[1] ? `untap ${groupe.replace(/^(?!all )/i, "all ")}` : groupe}${phrase.slice(m[0].length)}`)));
    if (lu.unknown.length === 0 && lu.targets.length === 0 && lu.effects.length > 0) return { targets: [], effects: lu.effects };
  }
  return null;
}

const ATTACHES = "(Equipment|Auras and Equipment|Auras?(?: or Equipment)?|permanents)";
const filtreAttaches = (mots: string): PermanentFilter | null => parsePermanentFilter(mots === "Auras and Equipment" ? "Aura or Equipment" : mots.replace(/^Auras$/, "Aura").replace(/^permanents$/, "permanent"));
const nombreDe = (mot: string): number | undefined => (/^an?$/i.test(mot) ? 1 : (NUMBER_WORDS[mot.toLowerCase()] ?? (/^\d+$/.test(mot) ? parseInt(mot, 10) : undefined)));

/** Les phrases propres à cette famille ; les nouvelles cibles prennent leur rang après `targets`. */
function lireGeste(phrase: string, targets: TargetSpec[], effets: Effect[], lire: Lire): Repris | null {
  let m: RegExpExecArray | null;
  const n = targets.length;
  const derniere = targets.at(-1);
  /** « target creature », « any number of target creatures » : les cibles que lisent les autres lecteurs, ou la dernière pour « it ». */
  const vise = (texte: string): { spec?: TargetSpec; rang: number; each?: true } | null => {
    if (/^(?:it|that (?:creature|permanent)|them)$/i.test(texte)) return derniere?.permanent && !derniere.player ? { rang: n - 1, ...(derniere.anyNumber ? { each: true as const } : {}) } : null;
    const lu = lire(point(cap(`destroy ${texte}`)));
    const [spec] = lu.targets;
    return lu.unknown.length === 0 && lu.effects.length === 1 && lu.targets.length === 1 && spec?.permanent ? { spec, rang: n, ...(spec.anyNumber ? { each: true as const } : {}) } : null;
  };
  // Turn to Slag, Strip Bare, Light of Judgment, Disarm.
  if ((m = new RegExp(`^(destroy|exile|unattach) (all|up to one) ${ATTACHES} (?:attached to|from) (it|them|that creature|target .+)$`, "i").exec(phrase))) {
    const filtre = filtreAttaches(m[3]!);
    const hote = vise(m[4]!);
    if (!filtre || !hote) return null;
    return { targets: hote.spec ? [hote.spec] : [], effects: [{ type: "attachesDe", target: hote.rang, ...(hote.each ? { each: true } : {}), filtre, action: /^u/i.test(m[1]!) ? "detacher" : (m[1]!.toLowerCase() as "destroy" | "exile"), ...(/^up/i.test(m[2]!) ? { auPlusUn: true } : {}) }] };
  }
  // Resolute Strike, Vow to Erebor.
  if ((m = /^attach an Equipment you control to (it|that creature|target .+)$/i.exec(phrase))) {
    const hote = vise(m[1]!);
    return hote && !hote.each ? { targets: hote.spec ? [hote.spec] : [], effects: [{ type: "equiperCible", target: hote.rang }] } : null;
  }
  // Eaten by Spiders, Soul Nova, Silence the Believers.
  if ((m = new RegExp(`^(destroy|exile) ((?:any number of |up to \\w+ )?target .+?) and all ${ATTACHES} attached to (?:it|them|that creature)$`, "i").exec(phrase))) {
    const filtre = filtreAttaches(m[3]!);
    const hote = vise(m[2]!);
    if (!filtre || !hote?.spec) return null;
    return { targets: [hote.spec], effects: [{ type: "attachesDe", target: hote.rang, ...(hote.each ? { each: true } : {}), filtre, action: m[1]!.toLowerCase() as "destroy" | "exile", avecHote: true }] };
  }
  // Doomfall, End of the Hunt : l'exil n'est pas un sacrifice (701.17).
  if ((m = /^(target opponent|target player|that player|each opponent|each player) exiles (an?|two|three) (.+?) (?:they|that player) controls?(?: with the greatest (mana value|power) among .+ (?:they|that player) controls?)?$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(m[3]!);
    const qui = m[1]!.toLowerCase();
    if (!filtre || (qui === "that player" && !derniere?.player)) return null;
    const cible = qui.startsWith("target");
    const who: Who = cible ? { target: n } : qui === "that player" ? { target: n - 1 } : qui === "each opponent" ? "opponents" : "all";
    return { targets: cible ? [playerTarget(qui)] : [], effects: [{ type: "exilerLesSiens", who, nombre: nombreDe(m[2]!)!, filtre, ...(m[4] ? { plusGrande: m[4] === "power" ? "power" : "manaValue" } : {}) }] };
  }
  // Amass the Components, See Beyond, Fire Prophecy.
  if ((m = /^(?:then )?(you may )?(put|shuffle) (an?|two|three) cards? from your hand (on the bottom of|on top of|into) your library$/i.exec(phrase))) {
    if ((m[2]!.toLowerCase() === "shuffle") !== (m[4] === "into")) return null;
    return { targets: [], effects: [{ type: "mainDansBibliotheque", nombre: nombreDe(m[3]!)!, ou: m[4] === "into" ? "melange" : / top /.test(m[4]!) ? "top" : "bottom", ...(m[1] ? { facultatif: true } : {}) }] };
  }
  // Painful Memories, Perish the Thought, Lost Hours : la carte que l'effet d'avant a fait choisir.
  const choix = effets.at(-1);
  if (choix?.type === "chooseDiscard" && !choix.exile && choix.vers === undefined) {
    const vers = /^(?:put (?:that card|it) on top of (?:that player's|their) library|that player puts that card on top of their library)$/i.test(phrase)
      ? "top"
      : /^that player shuffles that card into their library$/i.test(phrase)
        ? "melange"
        : (m = /^that player puts that card into their library (second|third|fourth|fifth) from the top$/i.exec(phrase))
          ? { second: 2, third: 3, fourth: 4, fifth: 5 }[m[1]!.toLowerCase()]
          : undefined;
    if (vers !== undefined) {
      choix.vers = vers as "top" | "melange" | number;
      return { targets: [], effects: [] };
    }
  }
  // Entrust the Spark : un prix, pas un effet : sans planeswalker à sacrifier, la suite « if you do » n'a pas lieu.
  if ((m = /^you may sacrifice an? (.+)$/i.exec(phrase)) && !/\bor\b|\band\b/.test(m[1]!)) {
    const filter = parsePermanentFilter(m[1]!);
    return filter && { targets: [], effects: [{ type: "mayPayCost", cost: { text: "sacrifier un permanent", sacrifice: { filter, count: 1 } } }] };
  }
  // Browbeat, Book Burning ; Risk Factor : accepter les blessures est le prix payé (608.2d) ; la suite n'a lieu que si personne ne l'a payé.
  if ((m = /^(any player|target opponent|target player) may have ~ deal (\d+|X) damage to them$/i.exec(phrase))) {
    const montant = m[2] === "X" ? ("X" as const) : parseInt(m[2]!, 10);
    const tous = /^any/i.test(m[1]!);
    return { targets: tous ? [] : [playerTarget(m[1]!.toLowerCase())], effects: [{ type: "mayPayCost", who: tous ? "all" : { target: n }, sauf: tous ? "quiconque" : "un", cost: { text: `subir ${montant} blessures`, blessures: montant } }] };
  }
  // Fade from History, Depopulate, No Witnesses.
  if ((m = /^each player who controls (an?|the most) (.+?) ((?:draws|creates|investigates|loses|gains|discards|sacrifices|mills)\b.*)$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(m[2]!);
    const lu = filtre && !/^the/i.test(m[1]!) ? lire(point(`Each player ${m[3]!}`)) : null;
    if (!filtre || !lu || lu.unknown.length > 0 || lu.targets.length > 0 || !lu.effects.every((e) => "who" in e && e.who === "all")) return null;
    return { targets: [], effects: lu.effects.map((e) => ({ ...e, who: { quiControle: filtre } }) as Effect) };
  }
  // Moonlight Hunt, Signature Slam, Nissa's Judgment.
  if ((m = /^(?:then )?each (.+?) deals damage equal to its power to (target .+|that creature)$/i.exec(phrase)) && / you control\b/i.test(m[1]!)) {
    const filtre = parsePermanentFilter(m[1]!) ?? parsePermanentFilter(m[1]!.replace(/^creature you control that's an? (.+?)(?: or an? (.+))?$/i, (_g, a: string, b?: string) => `${a}${b ? ` or ${b}` : ""} you control`)) ?? parsePermanentFilter(m[1]!.replace(/^(creature) you control (with .+)$/i, "$1 $2 you control"));
    const cible = vise(m[2]!);
    return filtre && cible && !cible.each ? { targets: cible.spec ? [cible.spec] : [], effects: [{ type: "chacuneMord", filtre, target: cible.rang }] } : null;
  }
  // Betrayal at the Vault, Wisecrack : la créature inflige à d'autres cibles, ou à elle-même.
  if ((m = /^(target .+?) deals damage equal to its power to (itself|another target creature|each of two other target creatures)$/i.exec(phrase))) {
    const a = vise(m[1]!);
    if (!a?.spec || a.each) return null;
    const autre = (): TargetSpec => ({ label: "créature", permanent: parsePermanentFilter("creature")!, another: true, distinct: true });
    if (/^itself$/i.test(m[2]!)) return { targets: [a.spec], effects: [{ type: "bite", a: n, b: n }] };
    const victimes = /two/i.test(m[2]!) ? [autre(), autre()] : [autre()];
    return { targets: [{ ...a.spec, distinct: true }, ...victimes], effects: victimes.map((_, i) => ({ type: "bite", a: n, b: n + 1 + i })) };
  }
  // Thrilling Encore, Supper for Spiders.
  if ((m = /^put onto the battlefield under your control all (.+?) cards? in (all graveyards|your opponents' graveyards) that were put there from the battlefield this turn$/i.exec(phrase)) && /^all/i.test(m[2]!)) {
    const filter = parseGraveyardTarget(`target ${m[1]!} card from a graveyard that was put there from the battlefield this turn`);
    return filter && { targets: [], effects: [{ type: "graveyardAll", filter, to: "battlefield", yourControl: true }] };
  }
  // Lost Days, Temporal Cleansing.
  if ((m = /^the owner of (target .+?) puts it into their library second from the top or on the bottom$/i.exec(phrase))) {
    const cible = vise(m[1]!);
    return cible?.spec && !cible.each ? { targets: [cible.spec], effects: [{ type: "groupToLibraryChoice", target: n, deuxieme: true }] } : null;
  }
  // Swat Away, Aether Gust, Press the Enemy : un sort ou un permanent.
  if ((m = /^(?:the owner of target (?:(.+?) )?spell or (.+?) puts it on their choice of the top or bottom of their library|(return) target (?:(.+?) )?spell or (.+?) to its owner's hand)$/i.exec(phrase))) {
    const rend = !!m[3];
    const nom = (rend ? m[5] : m[2])!;
    const permanent = parsePermanentFilter(nom);
    if (!permanent || (rend ? m[4] : m[1])) return null;
    const controle = / an opponent controls\b/i.test(nom);
    const autres = Object.keys(permanent).filter((k) => !["types", "notTypes", "colors", "controller"].includes(k));
    if (autres.length > 0 || (permanent.controller && !controle)) return null;
    const spec: TargetSpec = { label: `sort ou ${permanentLabel(permanent)}`, permanent, spell: { types: [], notTypes: [], ...(permanent.colors ? { colors: permanent.colors } : {}), ...(controle ? { opponentControls: true } : {}) } };
    return { targets: [spec], effects: [rend ? { type: "bounce", target: n } : { type: "groupToLibraryChoice", target: n }] };
  }
  // Intervene, Outwit, Hindering Light.
  if ((m = /^counter target (?:(.+?) )?spell that targets (a player|you or (?:a|another) (.+? you control)|you|an? (.+))$/i.exec(phrase))) {
    const spell = m[1] ? parseSpellFilter(m[1]) : { types: [], notTypes: [] };
    const quoi = m[3] ?? m[4];
    const permanent = quoi && quoi !== "player" ? parsePermanentFilter(quoi) : undefined;
    if (!spell || permanent === null) return null;
    const viseJoueur = /^a player$/i.test(m[2]!) ? "tous" as const : /^you\b/i.test(m[2]!) ? "toi" as const : undefined;
    return { targets: [{ label: `sort qui cible ${[...(viseJoueur ? [viseJoueur === "toi" ? "toi" : "un joueur"] : []), ...(permanent ? [permanentLabel(permanent)] : [])].join(" ou ")}`, spell, ...(viseJoueur ? { viseJoueur } : {}), ...(permanent ? { viseParmi: permanent } : {}) }], effects: [{ type: "counter", target: n }] };
  }
  // Nullify, Hisoka's Defiance.
  if ((m = /^counter target ((?:\w+ or )?(?:Aura|Spirit)(?: or Arcane)?) spell$/i.exec(phrase))) {
    const spell = parseSpellFilter(m[1]!);
    return spell && { targets: [{ label: `sort ${m[1]!}`, spell }], effects: [{ type: "counter", target: n }] };
  }
  return lireGesteSuite(phrase, targets, effets, lire);
}

/** La phrase remplacée et celle qui la remplace ont les mêmes cibles : elles sont choisies une seule fois, en lançant le sort (601.2c). */
const memesCibles = <T extends { lu: SpellEffects }>(r: T | null, targets: TargetSpec[]): T | null => (r && JSON.stringify(r.lu.targets) === JSON.stringify(targets) ? r : null);

/** « ~ deals 5 damage instead », « … gets +4/+4 … instead », « surveil 3 instead » : la phrase d'avant, avec ce nombre. */
function redire(corps: string, avant: string): string | null {
  let m: RegExpExecArray | null;
  const p = stripAbilityWord(avant.replace(/\.$/, ""));
  if ((m = /^(?:~|it) deals ((?:\d+|twice X|X plus \d+|X)) damage(?: to (?:it|that (?:creature|permanent|player)|those creatures))?$/i.exec(corps)) && /\bdeals (?:\d+|X) damage\b/.test(p)) return p.replace(/\bdeals (?:\d+|X) damage\b/, `deals ${m[1]!} damage`);
  if ((m = /^(?:it|that creature|those creatures|they) gets? ([+-]\w+\/[+-]\w+) until end of turn$/i.exec(corps)) && /\bgets? [+-]\w+\/[+-]\w+/.test(p)) return p.replace(/(\bgets? )[+-]\w+\/[+-]\w+/, `$1${m[1]!}`);
  return null;
}

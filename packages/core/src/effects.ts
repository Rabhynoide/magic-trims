/**
 * Effets courants des éphémères et des rituels, lus dans le texte Oracle
 * (en anglais, tel que donné par Scryfall).
 *
 * Le moteur reconnaît une phrase à la fois : piocher, détruire, exiler,
 * renvoyer en main, infliger des blessures, gagner ou perdre des points de
 * vie, créer des jetons, contrer un sort. Ce qu'il ne reconnaît pas reste à
 * appliquer à la main, et le journal le rappelle.
 */
import { marqueursDeLaCible, objetDeLaPhrasePrecedente } from "./objet-de-la-phrase.js";
import { lireNoms, relireNoms } from "./lecteurs/noms.js";
import { lireCiblesEnNombre } from "./lecteurs/cibles-en-nombre.js";
import { lireAttaque } from "./lecteurs/attaque.js";
import { lireLancement } from "./lecteurs/lancement.js";
import { relireArrivee } from "./lecteurs/arrivee.js";
import { lireActivee, relireActivee, relireActiveeSuite } from "./lecteurs/activees.js";
import { lireMort } from "./lecteurs/morts.js";
import { lireRare } from "./lecteurs/evenements-rares.js";
import { lireCombat, relireCombat } from "./lecteurs/blessures-de-combat.js";
import { lireDeCetteFacon, relireDeCetteFacon } from "./lecteurs/de-cette-facon.js";
import { relireSort } from "./lecteurs/ephemeres-et-rituels.js";
import { lireBlocImperatif } from "./lecteurs/blocs-imperatifs.js";
import { lireCouleurs, relireCouleurs } from "./lecteurs/couleurs.js";
import { lireDefausse, relireDefausse } from "./lecteurs/defausse.js";
import { lireEntretien } from "./lecteurs/entretien.js";
import { lireFacultatives, relireFacultatives } from "./lecteurs/cibles-facultatives.js";
import { parseStaticCondition } from "./statics.js";
import { splitSentence } from "./effects-clauses.js";
import { cleavedText, overloadCost, overloadedText, parseEscalate } from "./effects-helpers.js";
import { parseFactoredSentence } from "./effects-quantities.js";
import { parseReferentSentence } from "./effects-referent.js";
import { rewriteSentence } from "./effects-synonyms.js";
import type { Effect, SpellEffects, TargetSpec } from "./effects-types.js";
import { nouvelleLecture } from "./lecteurs/contexte.js";
import { lireAMoinsQue } from "./lecteurs/a-moins-que.js";
import { LECTEURS, lireFace } from "./lecteurs/index.js";
import { AWAKEN_RE, splitSentencesOutsideQuotes } from "./lecteurs/outils.js";
import { ASSIGNS_NO_DAMAGE, COND_EXTRA, RE_REGLE_DE_CONSTRUCTION, joinModes, selfToTilde, stripAbilityWord } from "./text.js";
import { parleDuDessus } from "./lecteurs/dessus.js";
import { lireSuitePayee, relireEntier } from "./lecteurs/peut-payer.js";
import { lireSelonCondition } from "./lecteurs/selon-condition.js";
import { lireChapitres, relireChapitre } from "./lecteurs/chapitres.js";
import { lireTirages, relireTirages } from "./lecteurs/des-et-pieces.js";
import { lireEffetsIsoles } from "./lecteurs/effets-isoles.js";
import { lireRetardesObjet, lireRetardesSuite } from "./lecteurs/retardes-objet.js";
import { reecrireOuXEst } from "./lecteurs/ou-x-est.js";
import { lireSuiteObjet } from "./lecteurs/suites-d-objet.js";
import { lireEquipement } from "./lecteurs/equipement.js";
import { relirePreconsBibliotheque } from "./lecteurs/precons-bibliotheque.js";
import { relirePreconsLot2 } from "./lecteurs/precons-lot2.js";
import { relirePreconsLot3 } from "./lecteurs/precons-lot3.js";
import { relirePreconsLot4 } from "./lecteurs/precons-lot4.js";
import { relirePreconsLot5a } from "./lecteurs/precons-lot5a.js";
import { relirePreconsLot5b } from "./lecteurs/precons-lot5b.js";
import { relirePreconsLot5c } from "./lecteurs/precons-lot5c.js";
import { relirePreconsLot5d } from "./lecteurs/precons-lot5d.js";
import { relirePreconsLot5e } from "./lecteurs/precons-lot5e.js";
import { relirePreconsLot5f } from "./lecteurs/precons-lot5f.js";
import { relireManquantesS1 } from "./lecteurs/manquantes-s1.js";
import { relireManquantesS2 } from "./lecteurs/manquantes-s2.js";
import { relireManquantesO1 } from "./lecteurs/manquantes-o1.js";
import { relireManquantesO2 } from "./lecteurs/manquantes-o2.js";
import { RE_ACTIVEE_D_UN_SORT, RE_DECLENCHEE_D_UN_SORT, RE_DECLENCHEE_DE_RECYCLAGE, RE_BONUS_DE_COUT_ET_EFFET } from "./motifs-phrases.js";

export { selfToTilde };
export { expandTargetSpecs, fixerNombresDeCibles, graveyardLabel, multiTargetSpecs, specAt, targetGroup, apresSaut, cibleAuRang, ciblesParRang, rangCible, rangerCibles, rangsFiables, rangsValides, choisiesPourMot, cibleDuMot, depuis, placerCible, rangsDepuis, remplacerCible } from "./effects-types.js";
export type { AdditionalCost, Amount, BorneMv, CopyExcept, DigPick, Effect, ExchangeRelation, GraveyardFilter, PermanentFilter, PreventPart, Quantity, SpellEffects, SpellFilter, Target, TargetSpec, ThisWay, TokenSpec, VillainFacing, VillainWho, Who } from "./effects-types.js";
export { libelleAltPart, altPartChoix } from "./cout-alternatif-libelles.js";
export type { AltPart } from "./effects-types-sorts.js";
export { filtreAttacheASource, parsePermanentFilterText, permanentLabel, typeLineMatches } from "./effects-filters.js";
export { coutSupplementaireEnX, overloadCost, overloadedText, parseCopyExcept, parseToken } from "./effects-helpers.js";
export { cibleRepond, printedAlternativeLine, duplicateTargetError, targetSetError, legaliteDesCibles, flattenModes, giftEffects, kickerEffects, type KickState, isLegalTarget, filtreCimetiereX, resoudreTypes, matchesPermanent, matchesCardInHand, modesAtCast, modesCost, modesDuLanceur, modesMax, modesSelonCout, modesTargeted, permanentMatches, etatDeCombat, resolveAmount, spellEffectsOf, spellMatches, thresholdValue, withThresholdBounds } from "./effects-match.js";
export type { PermanentFacts } from "./effects-match.js";
export { KEYWORD_HELP, knownKeyword, abilityReport, auraTarget, cardSupport, optionalCostOf, printedAdditionalCost, printedOptionalCost } from "./effects-support.js";
export type { AbilityReportItem, CardSupport, SupportCardData } from "./effects-support.js";
export { AWAKEN_RE } from "./lecteurs/outils.js";

/**
 * Lecture d'un texte de sort ou d'un corps de capacité. Un texte sur le dessus d'une bibliothèque que les lecteurs ne lisent pas entier est relu avec la
 * brique « dessus » en premier (`lecteurs/dessus.ts`), gardée seulement si tout est alors lu : une lecture complète n'est jamais remplacée.
 */
export function parseSpellEffects(oracleText: string, cardName: string, options: OptionsLecture = {}): SpellEffects {
  const lu = lireOuRelire(oracleText, cardName, options);
  // Pas pendant une relecture : les lecteurs qui relisent une phrase comparent les effets à leur forme d'origine (Splash Portal).
  if (!options.relecture) objetDeLaPhrasePrecedente(lu);
  if (!options.relecture) marquerEnsemble(lu.effects, oracleText);
  return lu;
}

function lireOuRelire(oracleText: string, cardName: string, options: OptionsLecture): SpellEffects {
  const lu = lireTexte(oracleText, cardName, options);
  // « …, where X is Q » non lu : le texte réécrit dans des tournures connues (lecteurs/ou-x-est.ts), gardé seulement s'il est lu entier.
  if (lu.unknown.length > 0 && !options.relecture) {
    const reecrit = reecrireOuXEst(oracleText);
    const relu = reecrit === null ? null : parseSpellEffects(reecrit, cardName, options);
    if (relu?.unknown.length === 0) return relu;
  }
  if (lu.unknown.length === 0) return lu;
  if (options.dessus === undefined && parleDuDessus(oracleText)) {
    const relu = lireTexte(oracleText, cardName, { ...options, dessus: true });
    if (relu.unknown.length === 0) return relu;
  }
  // Paiements proposés à la résolution et leurs suites, sur plusieurs phrases (lecteurs/peut-payer.ts).
  if ((options.relecture ?? 0) >= 3) return lu;
  const relire = (texte: string) => parseSpellEffects(texte, cardName, { ...options, relecture: (options.relecture ?? 0) + 1 });
  return relirePreconsBibliotheque(oracleText, cardName, relire) ?? relirePreconsLot2(oracleText, cardName, relire) ?? relirePreconsLot3(oracleText, cardName, relire) ?? relirePreconsLot4(oracleText, cardName, relire) ?? relirePreconsLot5a(oracleText, cardName, relire) ?? relirePreconsLot5b(oracleText, cardName, relire) ?? relirePreconsLot5c(oracleText, cardName, relire) ?? relirePreconsLot5d(oracleText, cardName, relire) ?? relirePreconsLot5e(oracleText, cardName, relire) ?? relirePreconsLot5f(oracleText, cardName, relire) ?? relireManquantesS1(oracleText, cardName, relire) ?? relireManquantesO1(oracleText, cardName, relire) ?? relireManquantesS2(oracleText, cardName, relire) ?? relireManquantesO2(oracleText, cardName, relire) ?? relireEntier(oracleText, relire) ?? lireSelonCondition(oracleText, relire) ?? relireChapitre(oracleText, relire) ?? relireTirages(oracleText, cardName, relire) ?? relireNoms(oracleText, cardName, relire) ?? relireFacultatives(oracleText, cardName, relire) ?? relireDefausse(oracleText, cardName, relire) ?? relireCouleurs(oracleText, relire) ?? relireCombat(oracleText, relire) ?? relireDeCetteFacon(oracleText, relire) ?? relireActivee(oracleText, relire) ?? relireArrivee(oracleText, relire) ?? (options.relecture ? null : relireSort(oracleText, cardName, lu, (texte) => parseSpellEffects(texte, cardName, { ...options, relecture: 2 }), options.alternative !== undefined)) ?? (options.relecture ? null : relireActiveeSuite(oracleText, relire, (texte) => parseSpellEffects(texte, cardName, options))) ?? (options.relecture ? null : lireBlocImperatif(oracleText, cardName, (texte) => parseSpellEffects(texte, cardName, { ...options, relecture: 2 }))) ?? lu;
}

type OptionsLecture = { alternative?: boolean; /** Brique « dessus de la bibliothèque » en premier (voir `parseSpellEffects`) ; `false` : jamais, même en relecture. */ dessus?: boolean; relecture?: number };

function lireTexte(oracleText: string, cardName: string, options: { alternative?: boolean; dessus?: boolean; /** Relecture interne (`parseReferentSentence`) : « draw …, then discard … » restent deux effets ; nombre de relectures imbriquées. */ relecture?: number } = {}): SpellEffects {
  // Hammer of Bogardan : « {2}{R}{R}{R}: Return this card from your graveyard to your hand. » : une capacité activée de la carte, pas un effet du sort.
  // « When you cycle this card, … » (702.29d) est une capacité déclenchée, lue à part : aucune de ses phrases n'est un effet du sort (Decree of Justice : « If you do, … »).
  if (oracleText.includes("\n")) oracleText = oracleText.split("\n").filter((l) => !RE_ACTIVEE_D_UN_SORT.test(l) && !RE_DECLENCHEE_D_UN_SORT.test(l) && !RE_DECLENCHEE_DE_RECYCLAGE.test(l)).join("\n");
  // « you get {E}{E} (two energy counters). » : le rappel s'en va avec l'espace qui le précède (sinon « {E}{E} . »).
  oracleText = oracleText.replace(/ \([^)]*\)(?=[ .,])/g, "");
  // Intrépidité (702.125a) : « This spell costs {1} less to cast for each opponent » (le rappel de la règle, lu comme la réduction ordinaire).
  oracleText = oracleText.replace(/^Undaunted(?: \([^)]*\))?$/gim, "This spell costs {1} less to cast for each opponent.");
  // Pox Plague : « Each player loses half their life, then discards half …, then sacrifices half …. Round down each time. » (107.1a) : l'arrondi rejoint chaque moitié.
  oracleText = oracleText.replace(/\b(Each player [^.]*\bhalf\b[^.]*)\. Round (up|down) each time\./gi, (_, phrase: string, sens: string) => phrase.split(/, then /i).map((p, i) => `${i > 0 ? "Each player " : ""}${p}${/\bhalf\b/i.test(p) ? `, rounded ${sens.toLowerCase()}` : ""}.`).join(" "));
  if (/^A deck can have /im.test(oracleText)) oracleText = oracleText.split("\n").filter((l) => !RE_REGLE_DE_CONSTRUCTION.test(l.trim())).join("\n");
  // Escalade : la ligne se lit à part ; le reste du texte est un sort modal ordinaire.
  const escalateLine = oracleText.replace(/\([^)]*\)/g, "").split("\n").find((l) => /^escalate\b/i.test(l.trim()));
  if (escalateLine) {
    const escalate = parseEscalate(escalateLine);
    if (escalate) {
      const rest = oracleText.split("\n").filter((l) => !/^escalate\b/i.test(l.trim())).join("\n");
      return { ...parseSpellEffects(rest, cardName, options), escalate };
    }
  }
  // Intrication (702.42) : « Entwine {2} » se lit à part ; le reste du texte est un sort modal ordinaire dont on peut choisir tous les modes.
  const entwineLine = oracleText.replace(/\([^)]*\)/g, "").split("\n").map((l) => /^entwine (\{[^\n]+\})\s*$/i.exec(l.trim())).find(Boolean);
  if (entwineLine) {
    const rest = oracleText.split("\n").filter((l) => !/^entwine \{/i.test(l.trim())).join("\n");
    const parsed = parseSpellEffects(rest, cardName, options);
    if (parsed.modes) parsed.modes.entwine = entwineLine[1]!;
    return parsed;
  }
  // Surcharge : le coût alternatif change le texte du sort, qui n'a alors plus de cible.
  const overload = overloadCost(oracleText);
  if (overload) {
    const parsed = parseSpellEffects(options.alternative ? overloadedText(oracleText) : oracleText.split("\n").filter((l) => !/^overload \{/i.test(l)).join("\n"), cardName);
    return { ...parsed, alternativeCost: overload, overload: true };
  }
  // Pourfendre (702.148a) : lancé pour ce coût, le sort perd le texte entre crochets ; sinon les crochets n'ont pas d'effet.
  const cleave = /^cleave ((?:\{[^}]+\})+)/im.exec(oracleText)?.[1];
  if (cleave) return { ...parseSpellEffects(cleavedText(oracleText, !!options.alternative), cardName), alternativeCost: cleave, cleave: true };
  // Éveil (702.113a) : « Awaken N—{coût} » : lancé pour ce coût, le sort met aussi N marqueurs +1/+1 sur un terrain ciblé que l'on contrôle,
  // qui devient une créature Élémental 0/0 avec la célérité (pour toujours). Sans éveil, la ligne n'a pas d'effet ni de cible.
  const awaken = AWAKEN_RE.exec(oracleText);
  if (awaken) {
    const rest = oracleText.split("\n").filter((l) => !/^awaken \d/i.test(l.trim())).join("\n");
    const text = options.alternative ? `${rest}\nPut ${awaken[1]} +1/+1 counters on target land you control. That land becomes a 0/0 Elemental creature with haste.` : rest;
    return { ...parseSpellEffects(text, cardName), alternativeCost: awaken[2]!, awaken: parseInt(awaken[1]!, 10) };
  }
  // Flame of Anor, See Double : « Choose one. If [condition], you may choose two instead. »
  const plusSi = /^((?:.*\n)?Choose one)\. (?:[A-Z][A-Za-z ]*(?: \d+)? — )?If ([^.•\n]+), you may choose (both|two|three|one or more|any number) instead\.\s*(?=•)/i.exec(oracleText);
  const condPlus = plusSi && !/control a commander/i.test(plusSi[2]!) ? parseStaticCondition(plusSi[2]!.replace(/ as you cast (?:this spell|~)$/i, "")) : null;
  if (plusSi && condPlus) {
    const parsed = parseSpellEffects(`${plusSi[1]!} —\n${oracleText.slice(plusSi[0].length)}`, cardName, options);
    if (parsed.modes) parsed.modes.maxSi = { cond: condPlus, max: /^two$/i.test(plusSi[3]!) ? 2 : /^three$/i.test(plusSi[3]!) ? 3 : parsed.modes.list.length };
    return parsed;
  }
  // Paliers (702.183a) : « Tiered » : un seul mode, choisi en lançant le sort, dont le coût s'ajoute (601.2b).
  const paliers = /^Tiered(?: \([^)]*\))?\n(?=•)/m.exec(oracleText);
  if (paliers) {
    const parsed = parseSpellEffects(`${oracleText.slice(0, paliers.index)}Choose one —\n${oracleText.slice(paliers.index + paliers[0].length).replace(/^(• [^—\n]+ — )(?:\{[^}]+\})+ — /gm, "$1")}`, cardName, options);
    const couts = [...oracleText.matchAll(/^• [^—\n]+ — ((?:\{[^}]+\})+) — /gm)].map((m) => m[1]!);
    if (parsed.modes?.list.length === couts.length) {
      parsed.modes.list.forEach((mode, i) => Object.assign(mode, { cost: couts[i]!, label: mode.label.replace(" — ", ` — ${couts[i]!} — `) }));
      return parsed;
    }
  }
  // Spree (Trash the Town) : « Spree » puis une ligne par mode, « + {2} — effet ». Au moins un mode, chacun ajoute son coût.
  const lines = oracleText.replace(/\([^)]*\)/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  const spreeAt = lines.findIndex((l) => /^spree$/i.test(l));
  if (spreeAt >= 0) {
    const rest = lines.slice(0, spreeAt);
    const list: NonNullable<SpellEffects["modes"]>["list"] = [];
    const unknownModes: string[] = [];
    for (const line of lines.slice(spreeAt + 1)) {
      const m = RE_BONUS_DE_COUT_ET_EFFET.exec(line);
      if (!m) {
        rest.push(line);
        continue;
      }
      const parsed = parseSpellEffects(m[2]!, cardName, options);
      if (parsed.unknown.length > 0 || parsed.effects.length === 0) unknownModes.push(line);
      list.push({ label: line, cost: m[1]!, effects: parsed.effects, ...(parsed.targets.length > 0 ? { targets: parsed.targets } : {}) });
    }
    if (list.length > 0) {
      const result: SpellEffects = rest.length > 0 ? parseSpellEffects(rest.join("\n"), cardName, options) : { targets: [], effects: [], unknown: [] };
      result.unknown.push(...unknownModes);
      result.modes = { min: 1, max: list.length, list };
      return result;
    }
  }
  // « Choose one or more — • Sell Contraband — Create a Treasure token. … • … »
  // Akroma's Will : « Choose one. If you control a commander as you cast this spell, you may choose both instead. • … »
  const modal = /^(.*?)\bchoose (one|two|three|four|five|one or more|one or both|any number|x)(?: that hasn't been chosen(?: this turn)?| at random)?(?: ?(?:—|-)|(\. if you control a commander as you cast (?:this spell|~), you may choose both instead\.)|(\. you may choose the same mode more than once\.)|\. if ([^.•]+), choose both instead\.|(\. if (?:~|this spell) was kicked, choose any number instead\.)|(\. each mode must target a different player\.)|\.)\s*(•.+)$/is.exec(
    joinModes(oracleText).replace(/\([^)]*\)/g, ""),
  );
  if (modal) {
    const before = modal[1]!.trim();
    const result = before ? parseSpellEffects(before, cardName, options) : { targets: [], effects: [], unknown: [] };
    const kind = modal[2]!.toLowerCase();
    const min = kind === "two" ? 2 : kind === "three" ? 3 : kind === "four" ? 4 : kind === "five" ? 5 : kind === "any number" ? 0 : 1;
    const list: { label: string; effects: Effect[]; targets?: TargetSpec[] }[] = [];
    const bullets = modal[8]!.split("•").map((b) => b.trim()).filter(Boolean);
    // Blood on the Snow : la ligne « Then … » qui suit la dernière puce vaut pour chaque mode choisi (700.2), pas pour la seule dernière puce.
    let common: Effect[] = [];
    const lastBullet = bullets.at(-1);
    const tailAt = lastBullet?.search(/\nThen /);
    if (lastBullet && tailAt !== undefined && tailAt > 0) {
      const tail = parseSpellEffects(lastBullet.slice(tailAt + 1), cardName, options);
      if (tail.unknown.length === 0 && tail.effects.length > 0 && tail.targets.length === 0 && !tail.modes) {
        common = tail.effects;
        bullets[bullets.length - 1] = lastBullet.slice(0, tailAt).trim();
      }
    }
    for (const bullet of bullets) {
      const named = /^([^—.]+?) — (.+)$/s.exec(bullet);
      const parsed = parseSpellEffects(named ? named[2]! : bullet, cardName, options);
      if (parsed.unknown.length > 0 || parsed.effects.length === 0) result.unknown.push(bullet);
      // Balor : « Each mode must target a different player. » : la cible joueur de chaque mode dit son mode.
      if (modal[7]) parsed.targets = parsed.targets.map((t) => (t.player ? { ...t, label: `${t.label} (mode ${list.length + 1}, un joueur différent par mode)`, distinct: true, differentPlayers: true } : t));
      // Le libellé s'arrête à la fin de la ligne : les lignes de mots-clés qui suivent (« Rebound ») n'en font pas partie.
      list.push({ label: bullet.split("\n")[0]!.trim(), effects: [...parsed.effects, ...common], ...(parsed.targets.length > 0 ? { targets: parsed.targets } : {}) });
    }
    // You Exist Only to Amuse : « Choose one. If you control six or more lands, choose both instead. » (modes sans cible seulement).
    // Collaboration, Pyrrhic Strike : « If this spell was cast using teamwork, choose both instead. » : les deux modes si le coût facultatif est payé (601.2b).
    const allIfExtra = !!modal[5] && !!result.optionalCost && new RegExp(`^${COND_EXTRA}$`, "i").test(modal[5]);
    const allIf = modal[5] && !allIfExtra ? parseStaticCondition(modal[5]) : null;
    if (modal[5] && !allIfExtra && (!allIf || list.some((mode) => mode.targets))) result.unknown.push(`If ${modal[5]}, choose both instead.`);
    // Doomsday Confluence : « Choose X. You may choose the same mode more than once. » : exactement X modes (X payé, `countX`).
    const max = kind === "x" ? 99 : kind === "one or more" || kind === "one or both" || kind === "any number" ? list.length : min;
    result.modes = { min: kind === "x" ? 0 : min, max, list, ...(kind === "x" ? { countX: true } : {}), ...(/\bchoose one at random\b/i.test(oracleText) ? { random: true } : {}), ...(modal[3] ? { maxWithCommander: list.length } : {}), ...(modal[4] ? { repeat: true } : {}), ...(allIf ? { allIf } : {}), ...(allIfExtra ? { allIfExtra } : {}), ...(modal[6] ? { maxIfKicked: true } : {}), ...(/choose one that hasn't been chosen/i.test(oracleText) ? { exclusive: true } : {}), ...(/choose one that hasn't been chosen this turn/i.test(oracleText) ? { exclusiveThisTurn: true } : {}) };
    return result;
  }
  // Contexte de lecture (lecteurs/contexte.ts) : résultat, aides de cible, conditions en attente. Les phrases sont lues par les
  // lecteurs de lecteurs/*.ts, dans l'ordre de LECTEURS (lecteurs/index.ts) : le premier qui reconnaît la phrase la consomme.
  const c = nouvelleLecture(oracleText, cardName, options);
  const { result, sentences, flushIf, snapshot, oneOrTwo, restore, readAlone } = c;
  /** Les morceaux ajoutés après chaque phrase découpée. */
  const decoupes: { debut: number; fin: number }[] = [];
  // La phrase relue à la suite des précédentes, sa quantité (« that card's mana value », « … this way ») mise à part (effects-referent.ts).
  const lireALaSuite = (snap: NonNullable<typeof c.current>, index = snap.index) => {
    // Phabine, Boss's Confidant : une phrase dont la relecture ramène à elle-même.
    if ((options.relecture ?? 0) >= 3) return null;
    // Dans un découpage, la phrase entière (gardée devant ses morceaux) n'est pas relue.
    const avant = c.group ? [...sentences.slice(0, c.group.index - 1), ...sentences.slice(c.group.index, index)] : sentences.slice(0, index);
    return parseReferentSentence(snap.sentence, snap.targets.length, snap.effects.length, (phrase) => {
      const lu = parseSpellEffects([...avant.map((p) => (/[."”)]$/.test(p.trim()) ? p : `${p.trim()}.`)), `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)}.`].join(" "), cardName, { ...options, relecture: (options.relecture ?? 0) + 1 });
      const pareil = (a: unknown[], b: unknown[]) => JSON.stringify(b.slice(0, a.length)) === JSON.stringify(a);
      return lu.unknown.length === 0 && !lu.modes && lu.effects.length > snap.effects.length && pareil(snap.effects, lu.effects) && pareil(snap.targets, lu.targets) ? lu : null;
    });
  };
  /** Relit les phrases d'avant suivies de `texte` ; rend toutes les cibles et les seuls effets nouveaux, si rien d'autre n'a changé. */
  const relireAvec = (snap: NonNullable<typeof c.current>, texte: string): { targets: TargetSpec[]; effects: Effect[] } | null => {
    if ((options.relecture ?? 0) >= 3) return null;
    // Fin d'un découpage : la phrase entière est au rang d'avant ses morceaux ; les morceaux d'un découpage déjà fini la redisent (Dreamdew Entrancer).
    const fin = "end" in snap ? snap.index - 1 : snap.index;
    const avant = sentences.slice(0, fin).filter((_, i) => !decoupes.some((d) => i >= d.debut && i <= d.fin && fin > d.fin));
    const lu = parseSpellEffects([...avant.map((p) => (/[."”)]$/.test(p.trim()) ? p : `${p.trim()}.`)), `${texte.charAt(0).toUpperCase()}${texte.slice(1)}.`].join(" "), cardName, { ...options, relecture: (options.relecture ?? 0) + 1 });
    const pareil = (a: unknown[], b: unknown[]) => JSON.stringify(b.slice(0, a.length)) === JSON.stringify(a);
    return lu.unknown.length === 0 && !lu.modes && lu.effects.length > snap.effects.length && pareil(snap.effects, lu.effects) && pareil(snap.targets, lu.targets) ? { targets: lu.targets, effects: lu.effects.slice(snap.effects.length) } : null;
  };
  /** Dernier recours de tous, sur la phrase entière ; non lue, elle est gardée dans `unknown`. */
  const dernierRecours = (snap: NonNullable<typeof c.current>): void => {
    // Rien n'est lu : tout est remis comme avant l'essai (Frost Bite : la phrase d'avant garde « sinon » de son « instead »).
    const etat = { ...c };
    const avant = { effects: structuredClone(result.effects), targets: structuredClone(result.targets), unknown: [...result.unknown] };
    restore(snap);
    const phrase = stripAbilityWord(snap.sentence.replace(/\.$/, ""));
    // « that creature » d'un déclencheur, lu comme un groupe d'un seul objet (Dead-Iron Sledge, Talruum Champion).
    c.s = phrase;
    const sauf = lireAMoinsQue(phrase, {
      cibles: () => result.targets,
      avant: () => result.effects.slice(debuts.at(-2) ?? 0),
      lire: (texte) => relireAvec(snap, texte),
    });
    if (sauf) {
      result.targets.push(...sauf.targets.slice(result.targets.length));
      if (sauf.sinon) for (const e of result.effects.slice(debuts.at(-2) ?? 0)) e.ifCond = { kind: "not", cond: sauf.sinon };
      result.effects.push(...sauf.effects);
      return;
    }
    const suitePayee = lireSuitePayee(phrase, (texte) => relireAvec(snap, texte));
    if (suitePayee) {
      result.targets.push(...suitePayee.targets.slice(result.targets.length));
      result.effects.push(...suitePayee.effects);
      return;
    }
    if (lireSuiteObjet(c, phrase, snap.effects, cardName)) return;
    if (lireEquipement(c, phrase, (texte) => relireAvec(snap, texte))) return;
    if (lireFace(c) || lireEffetsIsoles(c) || lireChapitres(c) || lireTirages(c) || lireNoms(c)) return;
    // « sacrifice it at the beginning of the next end step », « … at end of combat » (capacité retardée sur un objet, 603.7).
    const retardee = lireRetardesObjet(phrase, snap.effects, cardName, snap.targets.length, sentences[snap.index + 1]);
    if (retardee) {
      const { phraseSuivante, ...effet } = retardee;
      result.effects.push(effet);
      if (phraseSuivante) c.followUps.push(/^that creature is an? (?:white|blue|black|red|green) [A-Z][a-z]+ in addition to its other colors and types$/i);
      return;
    }
    const suite = lireRetardesSuite(phrase, snap.effects, cardName, snap.targets.length, sentences.slice(snap.index + 1).map((p) => p.trim()));
    if (suite) {
      result.effects.push(...suite.effets);
      for (const p of sentences.slice(snap.index + 1, snap.index + 1 + suite.absorbees)) c.followUps.push(new RegExp(`^${p.trim().replace(/\.$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"));
      return;
    }
    if (lireCiblesEnNombre(c, true) || lireFacultatives(c, phrase, (texte) => relireAvec(snap, texte)) || lireDefausse(c, phrase, (texte) => relireAvec(snap, texte)) || lireEntretien(c, phrase)) return;
    if (lireAttaque(c, phrase)) return;
    if (lireCombat(c, phrase)) return;
    if (lireLancement(c, phrase)) return;
    if (lireDeCetteFacon(c, phrase)) return;
    if (lireCouleurs(c, phrase, () => LECTEURS, (texte) => relireAvec(snap, texte), () => result.effects.slice(debuts.at(-2) ?? 0))) return;
    if (lireActivee(c, phrase, (texte) => relireAvec(snap, texte))) return;
    if (lireMort(c, phrase)) return;
    if (lireRare(c, phrase)) return;
    Object.assign(c, etat);
    result.effects.splice(0, result.effects.length, ...avant.effects);
    result.targets.splice(0, result.targets.length, ...avant.targets);
    result.unknown.splice(0, result.unknown.length, ...avant.unknown);
    if (avant.unknown.at(-1) !== snap.sentence) result.unknown.push(snap.sentence);
  };
  const garder = (lu: Pick<SpellEffects, "effects" | "targets">) => {
    result.targets.push(...lu.targets.slice(result.targets.length));
    result.effects.push(...lu.effects.slice(result.effects.length));
  };
  let morceau: typeof c.current = null;
  /** Où commencent les effets de chaque phrase. */
  const debuts: number[] = [];
  for (let index = 0; ; index++) {
    // Felothar : « Draw cards equal to …, then discard cards equal to its power » : un morceau du découpage, relu à la suite des précédents.
    if (c.group && morceau && result.unknown.length > morceau.unknown && result.unknown.at(-1) === morceau.sentence) {
      const relu = lireALaSuite(morceau);
      if (relu) {
        restore(morceau);
        garder(relu);
      }
    }
    morceau = null;
    if (c.group && index > c.group.end) {
      // Fin d'un découpage : gardé seulement si toutes les propositions ont été lues.
      if (result.unknown.length > c.group.unknown) {
        const { group } = c;
        restore(group);
        c.group = null;
        // Dernier recours : la phrase entière, relue à la suite des précédentes (ses morceaux, essayés, ne sont pas gardés).
        const relu = lireALaSuite(group, group.index - 1);
        if (relu) garder(relu);
        else dernierRecours(group);
      }
      c.group = null;
    } else if (!c.group && c.current && result.unknown.length > c.current.unknown && result.unknown.at(-1) === c.current.sentence) {
      // Quantité en facteur, sur la phrase entière : un motif plus général a pu la refuser avant le dernier recours.
      c.readAfterOther = c.current.index > 0;
      const factored = result.targets.length === c.current.targets.length ? parseFactoredSentence(c.current.sentence, readAlone) : null;
      if (factored) {
        restore(c.current);
        const effectsBefore = result.effects.length;
        const targetsBefore = result.targets.length;
        result.targets.push(...factored.targets);
        result.effects.push(...factored.effects);
        bindThatPlayer(c.current.sentence, result, effectsBefore, targetsBefore);
      } else {
        // Synonymes (effects-synonyms.ts) : la phrase est réécrite sous la forme que les motifs lisent, puis éventuellement découpée.
        const rewritten = rewriteSentence(c.current.sentence);
        const phrases = rewritten ? splitSentencesOutsideQuotes(rewritten) : [];
        const pieces = phrases.length > 1 ? phrases : rewritten ? (splitSentence(rewritten) ?? [rewritten]) : splitSentence(c.current.sentence);
        if (pieces) {
          restore(c.current);
          // « one or two target … » (115.1) : lu « up to two », mais la première cible est obligatoire.
          if (/\bone or two (?:other )?target\b/i.test(c.current.sentence)) oneOrTwo.push(result.targets.length);
          sentences.splice(c.current.index + 1, 0, ...pieces);
          decoupes.push({ debut: c.current.index + 1, fin: c.current.index + pieces.length });
          c.group = { ...c.current, index: c.current.index + 1, end: c.current.index + pieces.length };
        } else {
          const relu = lireALaSuite(c.current);
          if (relu) {
            restore(c.current);
            garder(relu);
          } else {
            dernierRecours(c.current);
          }
        }
      }
    }
    c.current = null;
    if (index >= sentences.length) break;
    const sentence = (c.sentence = sentences[index]!);
    c.index = index;
    // Dans un découpage, la condition de tête (« If you control a Wizard, … ») porte sur toutes les propositions : pas de clôture entre elles.
    if (!c.group) {
      // 608.2c : « If you do, draw a card, then scry 2 » : la condition de tête vaut pour toute la phrase, donc pour ce qui suit « , then » (#1249).
      if (!c.suitesDePhrase.has(sentence) || index === 0 || /^(?:if|for each) /i.test(sentence) || c.pendingPerVote || c.pendingPaid === null) flushIf();
      c.beforePreviousStart = c.previousStart;
      c.previousStart = c.sentenceStart;
      c.sentenceStart = result.effects.length;
      debuts.push(c.sentenceStart);
      c.current = snapshot(index, sentence);
    } else morceau = snapshot(index, sentence);
    // Mot de capacité (« Ferocious — », « Raid — ») : retiré comme pour les permanents (`stripAbilityWord`), la condition qui suit est lue normalement.
    c.s = stripAbilityWord(sentence.replace(/\.$/, ""));
    const effectsBefore = result.effects.length;
    const targetsBefore = result.targets.length;
    c.pumpX = c.pumpSelfX = null;
    for (const lire of LECTEURS) if (lire(c)) break;
    // « gets +X/+X …, where X is … » : la quantité, mise de côté par `lireManaSuites`, doit se retrouver dans l'effet ; sinon la phrase n'est pas lue (#845).
    const { pumpX, pumpSelfX } = c as ReturnType<typeof nouvelleLecture>;
    const quantite = pumpX ?? pumpSelfX;
    if (quantite && result.effects.length > effectsBefore && !porteLaQuantite(result.effects.slice(effectsBefore), quantite)) {
      result.effects.length = effectsBefore;
      result.targets.length = targetsBefore;
      result.unknown.push(sentence);
    }
    bindThatPlayer(c.s, result, effectsBefore, targetsBefore);
  }
  flushIf();
  if (!options.relecture) marquerSuites(result.effects, debuts);
  if (/assigns no combat damage this combat/i.test(oracleText)) for (const e of result.effects) if ("keywords" in e && Array.isArray(e.keywords) && e.keywords.includes(ASSIGNS_NO_DAMAGE)) e.duration ??= "endOfCombat";
  // Un regard au milieu d'une résolution qui revient en arrière (relancer un dé, « repeat this process ») : elle ne se découpe pas, il ne peut pas être posé à son tour.
  if (result.effects.some((e) => e.type === "rollAgain" || e.type === "repeatProcess")) {
    for (let i = result.effects.length - 2; i >= 0; i--) {
      const e = result.effects[i]!;
      // Table de dé : les lignes suivantes s'excluent, le regard reste le dernier effet réellement appliqué.
      const exclusiveAfter = !!e.ifRoll && result.effects.slice(i + 1).every((f) => f.ifRoll && (f.ifRoll.min > e.ifRoll!.max || f.ifRoll.max < e.ifRoll!.min));
      if (e.type !== "scry" || !e.after || exclusiveAfter) continue;
      result.effects.splice(i, 1);
      result.unknown.push(`${e.surveil ? "Surveil" : "Scry"} ${e.count}.`);
    }
  }
  if (c.wheel) result.unknown.push("puts the cards in their hand on the bottom of their library");
  // « Draw …, then discard three cards » : la pioche se fait avant le choix des cartes à défausser.
  if (!options.relecture) for (let i = result.effects.length - 1; i > 0; i--) {
    const e = result.effects[i]!;
    const prev = result.effects[i - 1]!;
    if (e.type === "discardChoose" && prev.type === "draw" && prev.who === "you" && !prev.ifControls && prev.ifKicked === e.ifKicked && prev.ifExtra === e.ifExtra && prev.ifPaid === e.ifPaid) {
      e.drawFirst = prev.count;
      // Ancient Excavation : « discard a card for each card drawn this way » : les cartes vraiment piochées (608.2c).
      if (typeof e.countAmount === "object" && "q" in e.countAmount && "thisWay" in e.countAmount.q) {
        e.countDrawn = true;
        delete e.countAmount;
      }
      result.effects.splice(i - 1, 1);
    }
  }
  // Icy Blast : « Tap X target creatures. … those creatures don't untap … » : toutes les cibles de l'emplacement, pas la première seule.
  for (const e of result.effects) if (e.type === "noUntap" && typeof e.on === "object" && "target" in e.on && result.targets[e.on.target]?.anyNumber) e.on = { ...e.on, each: true };
  for (const i of oneOrTwo) {
    const first = result.targets[i];
    const second = result.targets[i + 1];
    if (first?.upTo && second?.upTo && first.label === second.label) {
      const { upTo: _facultatif, ...premiere } = first;
      result.targets[i] = premiere;
    }
  }
  if (!options.relecture) marqueursDeLaCible(oracleText.replaceAll(cardName, "~"), result);
  return result;
}

/** Un des effets (ou un effet imbriqué) porte-t-il cette quantité mise de côté ? (même objet, pas une copie) */
function porteLaQuantite(o: unknown, quantite: { amount: unknown }): boolean {
  if (o === quantite || o === quantite.amount) return true;
  return !!o && typeof o === "object" && Object.values(o).some((v) => porteLaQuantite(v, quantite));
}

const FAMILLES_SUCCESSIVES = [/^(?:damage(?!Modify|Unprev)|bite|fight)/, /^(?:counter(?!$|All$|AllSpells|Ability)|counterAll$|proliferate$|bolster$|support$)/];

/** 608.2c : les blessures (ou les marqueurs) d'une phrase viennent après celles d'une phrase d'avant : `suite` sur le premier effet de chacune. */
function marquerSuites(effects: Effect[], debuts: number[]): void {
  for (const famille of FAMILLES_SUCCESSIVES) {
    const premiers = effects.flatMap((e, i) => (famille.test(e.type) ? [i] : []));
    let phrase = -1;
    for (const i of premiers) {
      const debut = Math.max(0, ...debuts.filter((d) => d <= i));
      if (phrase >= 0 && debut !== phrase) effects[i]!.suite = true;
      phrase = debut;
    }
  }
}

/** Blessures, départs et arrivées qu'une même phrase fait en même temps : le verbe de la phrase, et les effets qui la lisent. */
const FAMILLES_SIMULTANEES: { verbe: RegExp; effets: RegExp }[] = [
  { verbe: /\bdeals?\b[^.]*\bdamage\b/i, effets: /^(?:damage(?!Modify|Unprev)|bite$)/ },
  { verbe: /\bexiles?\b/i, effets: /^(?:exile|exileSelfPermanent|exileAll)$/ },
  { verbe: /\breturns?\b/i, effets: /^(?:returnSelf|bounce|bounceAll)$/ },
  { verbe: /\bdestroys?\b/i, effets: /^(?:destroy|destroyAll)$/ },
  { verbe: /\bputs?\b[^.]*\bonto the battlefield\b/i, effets: /^putFromHand$/ },
  { verbe: /\bcreates?\b/i, effets: /^(?:token|namedToken)$/ },
];

/**
 * 608.2c : ce qu'une seule phrase inflige ou déplace, sans « then », forme un seul événement (« deals 2 damage to any target and 3 damage to
 * itself », « Exile ~ and target permanent »). Une phrase dite deux fois dans le texte ne permet pas de savoir laquelle : rien n'est marqué.
 */
function marquerEnsemble(effects: Effect[], texte: string): void {
  if (effects.length < 2) return;
  const phrases = texte.replace(/\([^)]*\)/g, "").split(/[.\n]+/);
  for (const { verbe, effets } of FAMILLES_SIMULTANEES) {
    const dites = phrases.filter((p) => verbe.test(p));
    if (dites.length !== 1 || /\bthen\b|\binstead\b/i.test(dites[0]!)) continue;
    effects.forEach((e, i) => {
      if (i === 0 || !effets.test(e.type) || !effets.test(effects[i - 1]!.type)) return;
      e.ensemble = true;
      delete e.suite;
    });
  }
}

/**
 * 608.2c : « that player » renvoie au dernier joueur nommé. Après « target player / target opponent » (dans une phrase précédente,
 * ou plus tôt dans la même phrase), c'est ce joueur ciblé, pas le joueur d'un événement : les lecteurs qui écrivent « that player »
 * comme le joueur de l'événement (`"event"`, fait pour les capacités déclenchées) sont corrigés ici, pour les effets de la phrase.
 */
function bindThatPlayer(s: string, result: SpellEffects, effectsBefore: number, targetsBefore: number): void {
  if (!/\bthat (?:player|opponent)\b/i.test(s) || result.effects.length <= effectsBefore) return;
  const isPlayer = (i: number) => !!result.targets[i]?.player && !result.targets[i]!.permanent;
  let idx = -1;
  for (let i = targetsBefore - 1; i >= 0 && idx < 0; i--) if (isPlayer(i)) idx = i;
  if (idx < 0 && /\btarget (?:player|opponent)\b.*\bthat (?:player|opponent)\b/i.test(s)) for (let i = result.targets.length - 1; i >= targetsBefore && idx < 0; i--) if (isPlayer(i)) idx = i;
  if (idx < 0) return;
  const bind = (o: unknown): void => {
    if (Array.isArray(o)) return o.forEach(bind);
    if (!o || typeof o !== "object") return;
    const r = o as Record<string, unknown>;
    if (r.who === "event") r.who = { target: idx };
    if (r.ofPlayer === "event") r.ofPlayer = idx;
    if (r.type === "damage" && r.target === "event") r.target = idx;
    const q = (r.q ?? null) as Record<string, unknown> | null;
    if (q && q.eventHand === true && Object.keys(q).length === 1) r.q = { handOf: idx };
    const pc = q?.playerCount as { of: unknown } | undefined;
    if (pc?.of === "event") pc.of = idx;
    for (const v of Object.values(r)) if (v && typeof v === "object") bind(v);
  };
  result.effects.slice(effectsBefore).forEach(bind);
}

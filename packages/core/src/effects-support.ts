/** Niveau de support d'une carte et rapport sur ses capacités. */
import { lireRemplacementMana } from "./mana-engage.js";
import { estRestriction } from "./restrictions-combat.js";
import { estInterditObjet } from "./interdits-objet.js";
import { COMBAT_KEYWORDS } from "./combat.js";
import { parsePermanentFilter, permanentLabel } from "./effects-filters.js";
import { CREATURE_TYPES } from "./choices.js";
import { coutAuChoix, overloadCost, overloadedText, parseAdditionalCost, parseOptionalCost, reductionParCarte } from "./effects-helpers.js";
import { type AdditionalCost, type SpellEffects, type TargetSpec, graveyardLabel, parseGraveyardTarget } from "./effects-types.js";
import { AWAKEN_RE, parseSpellEffects } from "./effects.js";
import { grantedManaAbility, manaOptions, manaTapEffect } from "./mana.js";
import { escapeCost, warpCost, warpFromGraveyard, blitzParts, blitzFromGraveyard, flashbackCompose, foretellCost, kickerInfo, morphInfo, parseStatics, printedEvoke, squadCost, offspringCost, type StaticAbility } from "./statics.js";
import { conditionDepuisCimetiere } from "./statics-zones-de-jeu.js";
import { BLOCKS_EACH_ATTACKER, CAN_BLOCK_ANY, canBlockExtra, extraBlocksOf, CANT_BE_BLOCKED_BY_COLOR_OF_CHOICE, HEXPROOF_COLOR_OF_CHOICE, ASSIGNS_NO_DAMAGE, ASSIGNS_TOUGHNESS, ASSIGNS_TOUGHNESS_IF_GREATER, ALL_MUST_BLOCK, ATTACKS_A_PLAYER, ATTACKS_EACH_COMBAT, BLOCKS_EACH_COMBAT, CANT_ATTACK, CANT_BE_BLOCKED, CANT_BE_REGENERATED, CAN_ATTACK_DESPITE_DEFENDER, CANT_BLOCK, CANT_BLOCK_THIS, CANT_BE_BLOCKED_POWER_LE_2, CANT_BE_BLOCKED_EXCEPT_HASTE, CANT_BE_BLOCKED_EXCEPT_DEFENDER, CANT_BE_BLOCKED_EXCEPT_FLYING_REACH, MUST_BE_BLOCKED, PROTECTION_COLOR_OF_CHOICE, PROTECTION_DE_SES_COULEURS, PROTECTION_CHOSEN_COLOR, HEXPROOF_CHOSEN_COLOR, RE_REGLE_DE_CONSTRUCTION, estPalierDeNiveau, joinModes, selfToTilde, MUST_BE_BLOCKED_BY_ONE } from "./text.js";
import { keywordReminderLines, parsePermanentAbilities, parseWard } from "./triggers.js";
import type { CardData, CardFace } from "./types.js";
import { ALT_KEYWORDS, ALT_KEYWORD_TITRE, printedAltKeyword } from "./statics-cout-mot-cle.js";
import { RE_EPHEMERE_RITUEL } from "./motifs-types.js";
import { RE_ACTIVEE_D_UN_SORT, RE_DECLENCHEE_D_UN_SORT, RE_BONUS_DE_COUT_ET_EFFET } from "./motifs-phrases.js";

/** Ce que le moteur sait faire d'une carte. */
export interface CardSupport {
  /** « full » : tout est automatique ; « partial » : une partie ; « manual » : à gérer à la main. */
  level: "full" | "partial" | "manual";
  /** Phrases ou capacités que le moteur n'applique pas. */
  unknown: string[];
}

/** Un mot-clé qu'un effet peut donner : ceux de `KEYWORD_HELP`, et ceux à nombre (« toxic 1 », « afterlife 1 »). */
export function knownKeyword(k: string): boolean {
  return !!KEYWORD_HELP[k] || extraBlocksOf(k) > 0 || estRestriction(k) || estInterditObjet(k) || /^(?:toxic|afterlife|annihilator|bushido) \d+$/.test(k);
}

const HANDLED_KEYWORDS = new Set([...COMBAT_KEYWORDS, "Flash", "Exploit", "Read ahead", "Evoke", "Changeling", "Rebound", "Cascade", "Myriad", "Foretell", "Improvise", "Delve", "Madness", "Retrace", "Jump-start", "Flashback", "Convoke", "Disturb", "Devoid", "Compleated", "Daybound", "Nightbound", "Mutate", "Aftermath", "Umbra armor", "Totem armor", "Split second", "Cipher", "Assist"].map((k) => k.toLowerCase()));

/** Ce que le moteur fait d'une ligne de texte d'un permanent. */
interface LineStatus {
  title: string;
  status: "auto" | "partial" | "manual";
  manual?: string[];
}

/** Ce qu'une aura enchante (« Enchant creature or planeswalker you control ») : la cible à choisir en la lançant. */
export function auraTarget(typeLine: string, oracleText: string): TargetSpec | null {
  if (!/\bAura\b/.test(typeLine)) return null;
  for (const raw of oracleText.split("\n")) {
    const m = /^enchant (.+)$/i.exec(raw.replace(/\([^)]*\)/g, "").trim());
    if (!m) continue;
    if (/^player$/i.test(m[1]!)) return { label: "joueur", player: true };
    if (/^opponent$/i.test(m[1]!)) return { label: "adversaire", player: true, opponent: true };
    // Animate Dead : « Enchant creature card in a graveyard » (l'Aura vise une carte d'un cimetière, 303.4a).
    const inGraveyard = /^(.+? card) in a graveyard$/i.exec(m[1]!);
    if (inGraveyard) {
      const gy = parseGraveyardTarget(`target ${inGraveyard[1]!} from a graveyard`);
      return gy ? { label: graveyardLabel(gy), graveyard: gy } : null;
    }
    // Daybreak Coronet : « Enchant creature with another Aura attached to it ».
    if (/^creature with another aura attached to it$/i.test(m[1]!)) return { label: "créature portant une autre Aura", permanent: { types: ["creature"], notTypes: [], avecAura: true } };
    const filter = parsePermanentFilter(m[1]!);
    return filter ? { label: permanentLabel(filter), permanent: filter } : null;
  }
  // Cloudform : « When ~ enters, it becomes an Aura with enchant creature » : elle n'est une Aura (type vérifié plus haut) qu'une fois devenue telle.
  if (/\bbecomes an Aura with enchant creature\. /i.test(oracleText)) return { label: "créature", permanent: { types: ["creature"], notTypes: [] } };
  return null;
}

/**
 * Capacités qui ne servent qu'à construire le deck (deux commandants, carte
 * non-créature qui peut être commandant) : la validation du deck les applique.
 */
const DECKBUILDING_LINES: [RegExp, string][] = [
  [/^Partner$/i, "Partenaire"],
  [/^Partner\s*[—–-]\s*[^.]+\.?$/i, "Partenaire"],
  [/^Friends forever$/i, "Amis pour toujours"],
  [/^Choose a Background$/i, "Choisissez un historique"],
  [/^Doctor's companion$/i, "Compagnon du Docteur"],
  // Jegantha : « Companion — No card in your starting deck has more than one of the same mana symbol in its mana cost. » (702.139a : capacité qui ne joue qu'en dehors de la partie, pour construire le deck).
  [/^Companion\s*[—–-]\s*.+$/i, "Compagnon"],
  [/^.+ can be your commander\.?$/i, "Peut être votre commandant"],
];

/**
 * Coût supplémentaire imprimé d'un permanent (601.2b) : « As an additional cost to cast this spell, sacrifice a creature. »,
 * « …, discard a card. », « …, tap an untapped Vampire you control. ». Les sorts instantanés et les rituels passent par `parseSpellEffects`.
 */
export function printedAdditionalCost(oracleText: string): { sacrifice?: ReturnType<typeof parsePermanentFilter>; tapCost?: ReturnType<typeof parsePermanentFilter>; discard?: number; additional?: AdditionalCost[] } | null {
  const out: { sacrifice?: NonNullable<ReturnType<typeof parsePermanentFilter>>; tapCost?: NonNullable<ReturnType<typeof parsePermanentFilter>>; discard?: number; additional?: AdditionalCost[] } = {};
  for (const raw of oracleText.split("\n")) {
    const entiere = raw.replace(/\([^)]*\)/g, "").trim().replace(/\.$/, "");
    // Torgaar : « …, you may sacrifice any number of creatures. This spell costs {2} less to cast for each creature sacrificed this way. »
    const suite = /^(as an additional cost to cast (?:this spell|~), .+?)\. (this spell costs .+)$/i.exec(entiere);
    const parCarte = suite ? reductionParCarte(suite[2]!) : null;
    const line = parCarte !== null ? suite![1]! : entiere;
    let m: RegExpExecArray | null;
    if ((m = /^as an additional cost to cast (?:this spell|~), sacrifice (?:a|an) (.+)$/i.exec(line)) && parsePermanentFilter(m[1]!)) {
      // Deadly Dispute : « sacrifice an artifact or creature » est un seul sacrifice (filtre à deux types), comme le lit `parseSpellEffects` ;
      // « sacrifice a creature or pay {3} » (alternative) n'est pas un filtre et passe par `parseAdditionalCost` plus bas (#569).
      out.sacrifice = { ...parsePermanentFilter(m[1]!)!, controller: "you" };
    } else if ((m = /^as an additional cost to cast (?:this spell|~), tap an untapped (.+)$/i.exec(line))) {
      const f = parsePermanentFilter(m[1]!);
      if (f) out.tapCost = { ...f, controller: "you" };
    } else if (/^as an additional cost to cast (?:this spell|~), discard a card$/i.test(line)) out.discard = 1;
    else if ((m = /^as an additional cost to cast (?:this spell|~), (.+)$/i.exec(line))) {
      // Makeshift Mauler, Thunderherd Migration : « exile a creature card from your graveyard », « reveal a Dinosaur card from your hand or pay {1} »…
      const auChoix = /^you may /i.test(m[1]!);
      const cost = parseAdditionalCost(m[1]!.replace(/^you may /i, ""));
      // « You may » : seul « any number of » est un coût ordinaire (de zéro à tous) ; les autres sont facultatifs (`printedOptionalCost`).
      if (cost && (auChoix ? coutAuChoix(cost) : true)) (out.additional ??= []).push(parCarte !== null ? { ...cost, less: parCarte } : cost);
    }
  }
  return out.sacrifice || out.tapCost || out.discard || out.additional ? out : null;
}

/** Coût supplémentaire facultatif imprimé sur un permanent (601.2b) : « As an additional cost to cast this spell, you may collect evidence 6 », « Teamwork 2 » (Vitu-Ghazi Inspector, Katara, Redemptor Dreadnought). */
export function printedOptionalCost(oracleText: string): NonNullable<SpellEffects["optionalCost"]> | null {
  for (const raw of oracleText.split("\n")) {
    const line = raw.replace(/\([^)]*\)/g, "").trim().replace(/\.$/, "");
    const m = /^(?:[A-Z][\w' ]+ — )?as an additional cost to cast (?:this spell|~), you may (.+)$/i.exec(line) ?? /^(teamwork \d+)$/i.exec(line);
    const cost = m && parseOptionalCost(m[1]!);
    if (cost) return cost;
  }
  return null;
}

/** Le coût supplémentaire facultatif d'une face, sort ou permanent. */
export function optionalCostOf(oracleText: string, typeLine: string, name: string): NonNullable<SpellEffects["optionalCost"]> | null {
  return /\b(?:Instant|Sorcery)\b/.test(typeLine) ? parseSpellEffects(oracleText, name).optionalCost ?? null : printedOptionalCost(oracleText);
}

export function permanentLineStatus(line: string, typeLine: string, name: string): LineStatus {
  for (const [re, title] of DECKBUILDING_LINES) if (re.test(line)) return { title, status: "auto" };
  // Grist, the Hunger Tide : créature hors du champ de bataille (113.6), appliquée par `printedState` / `cardTypeLine`.
  if (/^As long as ~ isn't on the battlefield, it's an? \d+\/\d+ (?:[A-Z][a-z]+ )*creature in addition to its other types\.?$/.test(selfToTilde(line, name))) return { title: "Créature hors du champ de bataille", status: "auto" };
  // Rétrospective, perturbation : lancées depuis le cimetière par `castSpell` (`graveyardCast`).
  if (/^Flashback (?:\{[^}]+\})+$/i.test(line) || flashbackCompose(line)) return { title: "Rétrospective", status: "auto" };
  if (/^Disturb (?:\{[^}]+\})+$/i.test(line)) return { title: "Perturbation", status: "auto" };
  if (/^Harmonize (?:\{[^}]+\})+$/i.test(line)) return { title: "Harmonie", status: "auto" };
  if (/^You may cast this card from your graveyard, but not from anywhere else\.?$/i.test(line)) return { title: "Se lance seulement depuis le cimetière", status: "auto" };
  if (/^You may cast this card from your graveyard by discarding a card in addition to paying its other costs\.?$/i.test(line)) return { title: "Lancer depuis le cimetière en défaussant une carte", status: "auto" };
  if (/^You may cast this card from your graveyard by removing (?:two|three|four|five|six|seven|eight|nine|ten|\d+) counters from among creatures you control in addition to paying its other costs\.?$/i.test(line)) return { title: "Lancer depuis le cimetière en retirant des marqueurs", status: "auto" };
  if (/^You may cast this card from your graveyard as long as you control an? [A-Z][a-z]+\.?$/.test(line)) return { title: "Lancer depuis le cimetière si tu contrôles un permanent de ce type", status: "auto" };
  if (/^You may cast this card from your graveyard as long as you control \w+ or more tapped \w+?s?(?: and\/or \w+?s?)?\.?$/i.test(line)) return { title: "Lancer depuis le cimetière si assez de permanents engagés", status: "auto" };
  if (conditionDepuisCimetiere(line)) return { title: "Lancer depuis le cimetière sous condition", status: "auto" };
  // « Partner with X » : la paire est vérifiée, mais la recherche du partenaire à l'arrivée reste à faire.
  // « Partner with X » : la paire est vérifiée au deck ; à l'arrivée, un joueur ciblé peut chercher le partenaire (capacité déclenchée, triggers.ts).
  if (/^Partner with [^.]+$/i.test(line)) return { title: "Partenaire avec", status: "auto" };
  // Épuiser (701.43) : « You may exert this creature as it attacks. » se choisit en déclarant les attaquants (`declareAttackers`, `mayExert`).
  if (/^You may exert (?:this creature|~|[A-Z][^.]*?) as (?:it|he|she|they) attacks?\.?$/.test(line)) return { title: "Épuiser", status: "auto" };

  if (/^enchant /i.test(line) && auraTarget(typeLine, line)) return { title: "Aura", status: "auto" };
  if (printedEvoke(line)) return { title: "Évocation", status: "auto" };
  // Sephara, Sky's Blade : « You may pay {W} and tap four untapped creatures you control with flying rather than pay this spell's mana cost » (coût alternatif d'un permanent, `castSpell`, `altTap`).
  // Skyshroud Cutter : « If you control a Forest, rather than pay this spell's mana cost, you may have each other player gain 5 life » (coût alternatif d'un permanent).
  if (/^if [^.]+, rather than pay (?:this spell's|~'s) mana cost, you may have each other player gain \d+ life\.?$/i.test(line) && parseSpellEffects(line, name, { alternative: true }).alternativeOthersLife) return { title: "Coût alternatif", status: "auto" };
  // Bringers, Hand of Emrakul, Zahid, Lashknife… : tout coût alternatif composé imprimé sur un permanent (`lecteurs/cout-alternatif.ts`).
  if (/^(?:if [^.]+?, )?you may .+ rather than pay (?:this spell's|~'s) mana cost\.?$/i.test(line) && parseSpellEffects(line, name, { alternative: true }).alternativeCost) return { title: "Coût alternatif", status: "auto" };
  // Legates, Qasali : « If an opponent controls a Forest and you control a Swamp, you may cast this spell without paying its mana cost » (coût alternatif gratuit d'un permanent, `castSpell`, `alternativeIfCond`).
  if (/^if [^.]+, you may cast (?:this (?:spell|creature|permanent)|~) without paying its mana cost\.?$/i.test(line) && parseSpellEffects(line, name, { alternative: true }).alternativeIfCond) return { title: "Coût alternatif", status: "auto" };
  // Hierophant Bio-Titan : retirer des marqueurs +1/+1 de ses créatures pour payer {2} de moins chacun (`castSpell`, `counterCost`).
  if (/^(?:[A-Z][\w' ]+ — )?as an additional cost to cast this spell, you may remove any number of \+1\/\+1 counters from among creatures you control\. This spell costs \{\d+\} less to cast for each counter removed this way\.?$/i.test(line)) return { title: "Coût additionnel : retirer des marqueurs", status: "auto" };
  // Gorex : exiler des cartes de créature de son cimetière pour payer {2} de moins chacune (`castSpell`, `exileCost`).
  if (/^as an additional cost to cast this spell, you may exile any number of [a-z]+ cards from your graveyard\. This spell costs \{\d+\} less to cast for each card exiled this way\.?$/i.test(line)) return { title: "Coût additionnel : exiler des cartes du cimetière", status: "auto" };
  // Caller of the Hunt : le type est choisi en lançant le sort (`chooseTypeOf`).
  if (/^as an additional cost to cast this spell, choose a creature type\.?$/i.test(line)) return { title: "Coût supplémentaire", status: "auto" };
  if (printedOptionalCost(line)) return { title: "Coût supplémentaire facultatif", status: "auto" };
  if (/^as an additional cost to cast this spell,/i.test(line) && printedAdditionalCost(line)) return { title: "Coût supplémentaire", status: "auto" };
  if (/^Kicker (?:\{[^}]+\})+$/i.test(line)) return { title: "Kicker", status: "auto" };
  // Thieving Skydiver : « Kicker {X}. X can't be 0. » (`kickerInfo().minX`).
  if (/^Kicker (?:\{[^}]+\})*\{X\}(?:\{[^}]+\})*\. X can't be 0\.?$/i.test(line)) return { title: "Kicker", status: "auto" };
  if (/^Kicker (?:\{[^}]+\})+ and\/or (?:\{[^}]+\})+$/i.test(line)) return { title: "Kicker", status: "auto" };
  if (/^Multikicker (?:\{[^}]+\})+$/i.test(line)) return { title: "Multikicker", status: "auto" };
  if (/^Devour (?:(?:Food|land|artifact|creature) \d+|\d+|X, where X is the number of creatures devoured this way)$/.test(line)) return { title: "Dévorer", status: "auto" };
  if (/^Amplify \d+$/.test(line)) return { title: "Amplification", status: "auto" };
  if (/^Tribute \d+$/.test(line)) return { title: "Tribut", status: "auto" };
  if (/^Offspring\b/.test(line) && offspringCost(line)) return { title: "Rejeton", status: "auto" };
  if (/^Squad\b/.test(line) && squadCost(line)) return { title: "Escouade", status: "auto" };
  // Kicker à coût autre que du mana : lu par `kickerInfo` (le filtre doit être compris).
  if (/^Kicker\s*[—–-]/i.test(line)) {
    const info = kickerInfo({ oracleText: line } as CardData);
    const filter = info?.sacrifice ?? info?.tap;
    if ((filter && parsePermanentFilter(filter)) || info?.extra?.length) return { title: "Kicker", status: "auto" };
  }
  // Toski : « This spell can't be countered. » (appliqué par `cantBeCountered`, qui lit le texte de la carte sur la pile).
  if (/^(?:This spell|~) can't be countered\.?$/i.test(line)) return { title: "Ne peut pas être contrecarré", status: "auto" };
  if (/^Suspend (?:\d+\s*[—–-]\s*(?:\{[^}]+\})+|X\s*[—–-]\s*(?:\{[^}]+\})+\. X can't be 0\.)$/i.test(line)) return { title: "Suspension", status: "auto" };
  if (/^Madness (?:\{[^}]+\})+$/i.test(line)) return { title: "Folie", status: "auto" };
  if (/^Miracle (?:\{[^}]+\})+$/i.test(line)) return { title: "Miracle", status: "auto" };
  if (/^Casualty (?:\d+|X)$/i.test(line)) return { title: "Victime", status: "auto" };
  // Offrande (702.48) : « Artifact offering », « Fox offering » : sacrifier un permanent de cette qualité (`offering` de `castSpell`).
  if (/^[A-Za-z]+ offering$/i.test(line)) return { title: "Offrande", status: "auto" };
  if (/^Replicate (?:\{[^}]+\})+$/i.test(line)) return { title: "Réplique", status: "auto" };
  // Exterminate! : « Replicate—Tap an untapped Dalek you control » (un permanent engagé par paiement).
  const repTap = /^Replicate\s*[—–-]\s*Tap an untapped ([^.(]+?)\.?(?:\s*\(|$)/i.exec(line);
  if (repTap && parsePermanentFilter(repTap[1]!)) return { title: "Réplique", status: "auto" };
  // Conspiration (702.78a) : deux créatures de sa couleur engagées en lançant le sort ; le sort est copié.
  if (/^Conspire\.?(?:\s*\(|$)/i.test(line)) return { title: "Conspiration", status: "auto" };
  if (/^Impending \d+\s*[—–-]\s*(?:\{[^}]+\})+$/i.test(line)) return { title: "Imminence", status: "auto" };
  // Distorsion à coût composé (Timeline Culler : « Warp—{B}, Pay 2 life. ») et sa permission depuis le cimetière.
  if (/^Warp\s*[—–-]/i.test(line) && warpCost(line)) return { title: "Distorsion", status: "auto" };
  if (warpFromGraveyard({ oracleText: line } as CardData)) return { title: "Distorsion", status: "auto" };
  if (blitzParts(line).length > 0) return { title: "Blitz", status: "auto" };
  if (blitzFromGraveyard({ oracleText: line } as CardData)) return { title: "Blitz", status: "auto" };
  if (/^Madness\s*[—–-]\s*(?:\{[^}]+\})+, Pay \d+ life\.?$/i.test(line)) return { title: "Folie", status: "auto" };
  const m0 = /^(Dash|Blitz|Spectacle|Surge|Mutate|Emerge|Prowl|Bestow|Warp) (?:\{[^}]+\})+$/i.exec(line);
  if (m0) return { title: { dash: "Précipitation", blitz: "Blitz", spectacle: "Spectacle", surge: "Déferlement", mutate: "Mutation", emerge: "Émergence", prowl: "Rôder", bestow: "Grâce", warp: "Distorsion" }[m0[1]!.toLowerCase() as "dash"], status: "auto" };
  // Sournoiserie, chaos, course libre, lancer de toile (`statics-cout-mot-cle.ts`) ; « Mayhem » seul : terrain joué depuis le cimetière.
  for (const kind of ALT_KEYWORDS) if (printedAltKeyword(line, kind)) return { title: ALT_KEYWORD_TITRE[kind], status: "auto" };
  if (/\bLand\b/.test(typeLine) && /^Mayhem$/.test(line)) return { title: ALT_KEYWORD_TITRE.mayhem, status: "auto" };
  if (/^Prototype (?:\{[^}]+\})+\s*[—–-]\s*\d+\/\d+$/i.test(line)) return { title: "Prototype", status: "auto" };
  if (/^Plot (?:\{[^}]+\})+$/i.test(line)) return { title: "Complot", status: "auto" };
  // Sage of the Beyond : « Foretell {4}{U} » sur une créature (702.143 : action spéciale `foretell`, lancer plus tard pour le coût de présage).
  if (/^Foretell (?:\{[^}]+\})+$/i.test(line) && foretellCost({ oracleText: line } as CardData)) return { title: "Présage", status: "auto" };
  if (/^Aftermath$/i.test(line)) return { title: "Après-coup", status: "auto" };
  if (/^Start your engines!$/i.test(line)) return { title: "Démarrez vos moteurs !", status: "auto" };
  if (escapeCost({ oracleText: line } as CardData)) return { title: "Échappée", status: "auto" };
  if (/^(?:Mega)?morph\b/i.test(line) && morphInfo({ oracleText: line } as CardData)) return { title: "Morph", status: "auto" };
  if (/^Disguise\b/i.test(line) && morphInfo({ oracleText: line } as CardData)) return { title: "Déguisement", status: "auto" };
  const abilities = parsePermanentAbilities(line, name, typeLine);
  if (/^\{T\}(?:, Pay \d+ life)?: Add /.test(line) && manaOptions(typeLine, line).length > 0) return { title: "Capacité de mana", status: "auto" };
  // Vitesse maximale (702.179f) : « Max speed — {T}: Add {C}{C}. » (seulement à la vitesse 4, `activateIf`).
  if (/^(?:Corrupted|Metalcraft|Ferocious|Formidable)\s*[—–-]\s*\{T\}: Add /.test(line) && manaOptions(typeLine, line).length > 0) return { title: "Capacité de mana (mot de capacité)", status: "auto" };
  if (/^Grand Summon\s*[—–-]\s*\{T\}: Add /.test(line) && manaOptions(typeLine, line).length > 0) return { title: "Capacité de mana", status: "auto" };
  if (/^Max speed\s*[—–-]\s*\{T\}: Add /i.test(line) && manaOptions(typeLine, line).length > 0) return { title: "Capacité de mana (vitesse maximale)", status: "auto" };
  if (/^(?:\w+ — )?\{T\}: For each color among permanents you control, add one mana of that color\.?$/.test(line)) return { title: "Capacité de mana", status: "auto" };
  // Reflecting Pool : le mana dépend de ce que les terrains du joueur pourraient produire.
  if (/^\{T\}(?:, Pay \d+ life)?: Add one mana of any (?:type|color) that a (?:land|Gate) (?:you control|an opponent controls) could produce\.?(?: If (?:this creature|~) has an? \S+ counter on it, add (?:two|three) mana of that (?:type|color) instead\.)?$/i.test(line)) return { title: "Capacité de mana", status: "auto" };
  // Plaza of Heroes, Mox Amber, The Grey Havens : le mana dépend des objets légendaires du joueur.
  if (/^\{T\}: Add one mana of any color among legendary (?:permanents|creatures and planeswalkers) you control\.?$|^\{T\}: Add one mana of any color among legendary creature cards in your graveyard\.?$/i.test(line)) return { title: "Capacité de mana", status: "auto" };
  // Coldsteel Heart, Mirage Mesa : la couleur choisie en arrivant (`chosenType`, lue par `cardManaDetailed`).
  if (/^\{T\}: Add one mana of the chosen color\.?$/i.test(line)) return { title: "Capacité de mana", status: "auto" };
  // Chrome Mox : le mana dépend de la carte exilée avec l'empreinte.
  if (/^\{T\}: Add one mana of any of the exiled card's colors\.?$/i.test(line)) return { title: "Capacité de mana", status: "auto" };
  if (grantedManaAbility(line)) return { title: "Capacité de mana donnée", status: "auto" };
  if (manaTapEffect(line)) return { title: "Mana en plus", status: "auto" };
  if (lireRemplacementMana(line).some((r) => r.par !== "choisie")) return { title: "Mana remplacé", status: "auto" };
  // Une partie de la ligne non lue (Siège : la capacité inhérente 310.12b est toujours ajoutée ; Équipement : « gets +1/+1 and has "…" »
  // dont la capacité donnée n'est pas lue) : la ligne n'est que partielle, même si une capacité a été lue (#845).
  const partial = (title: string): LineStatus => ({ title, status: "partial", manual: abilities.unknown });
  if (abilities.triggers.length > 0) return abilities.unknown.length > 0 ? partial("Capacité déclenchée") : { title: "Capacité déclenchée", status: "auto" };
  const activated = abilities.activated[0];
  if (activated) {
    const title = activated.equip ? "Équipement" : activated.cost.loyalty !== undefined ? "Capacité de loyauté" : activated.mana ? "Capacité de mana" : "Capacité activée";
    const { effects, unknown } = activated.effects;
    if (unknown.length === 0 && (effects.length > 0 || activated.effects.modes)) return { title, status: "auto" };
    // Le coût est payé par le moteur ; l'effet (ou une partie) reste à faire à la main.
    return { title, status: "partial", manual: unknown };
  }
  if (abilities.statics.length > 0) return abilities.unknown.length > 0 ? partial("Effet statique") : { title: "Effet statique", status: "auto" };
  const title = /^(When|Whenever|At) /.test(line) ? "Capacité déclenchée" : /^[^"]*:/.test(line) ? "Capacité activée" : "Capacité";
  return { title, status: "manual" };
}

/** Statiques que le moteur applique depuis la zone de commandement (emblème, machination face visible : `commandObjectsOf`, `emblems`). */
const COMMAND_ZONE_STATICS = new Set<StaticAbility["kind"]>(["choosePlayers", "oneSpellPerTurn", "cantAttackYou", "noUntapGroup", "anthem", "costReduction", "extraLandPlays", "preventSome", "preventToYou", "doubleDamage", "othersEnterWithCounters", "loyaltyAtInstant", "groupDuty", "attackTax", "flashFor", "untapEachOtherTurn"]);

function faceSupport(typeLine: string, oracleText: string, name: string): { known: number; unknown: string[] } {
  if (RE_EPHEMERE_RITUEL.test(typeLine)) {
    // Decree of Pain : « When you cycle this card, … » est une capacité déclenchée (702.29d) qui fonctionne depuis le cimetière, pas un effet du sort : lue comme celle d'un permanent.
    const cycleLines = oracleText.split("\n").filter((l) => /^(?:(?:gravestorm|haunt|when the creature ~ haunts dies, .+|ripple \d+|recover\b.*?)\.?(?:\s*\(.*)?$|when you (?:cycle|discard) (?:this card|~)(?=[ ,])|when a spell or ability an opponent controls causes you to discard (?:this card|~)(?=[ ,])|at the beginning of (?:each player's|your) upkeep, if (?:this card|~) is suspended)/i.test(selfToTilde(l, name)));
    cycleLines.push(...oracleText.split("\n").filter((l) => !cycleLines.includes(l) && (RE_ACTIVEE_D_UN_SORT.test(l) || RE_DECLENCHEE_D_UN_SORT.test(l))));
    if (cycleLines.length > 0) {
      const rest = faceSupport(typeLine, oracleText.split("\n").filter((l) => !cycleLines.includes(l)).join("\n"), name);
      let known = rest.known;
      const unknown = [...rest.unknown];
      for (const l of cycleLines) {
        const st = permanentLineStatus(l, typeLine, name);
        if (st.status !== "manual") known++;
        if (st.status !== "auto") unknown.push(l);
      }
      return { known, unknown };
    }
    const parsed = parseSpellEffects(oracleText, name, { alternative: true });
    // Surcharge : le sort doit être géré avec et sans.
    const normal = parsed.overload || parsed.awaken || parsed.cleave ? parseSpellEffects(oracleText, name) : null;
    return {
      known: parsed.effects.length + (parsed.sacrifice ? 1 : 0) + (parsed.additionalCosts?.length ?? 0) + (parsed.discardCost ? 1 : 0) + (parsed.tapCost ? 1 : 0) + (parsed.alternativeCost ? 1 : 0) + (parsed.modes?.list.length ?? 0),
      unknown: normal ? [...new Set([...normal.unknown, ...parsed.unknown])] : parsed.unknown,
    };
  }
  let known = 0;
  const unknown: string[] = [];
  // Les mots-clés définis par leur texte de rappel (Afterlife, Vanishing…) : chaque phrase du rappel est vérifiée.
  for (const raw of joinModes(oracleText).split("\n").filter((l) => !RE_REGLE_DE_CONSTRUCTION.test(l.trim())).filter((l) => !estPalierDeNiveau(l)).map((r) => r.replace(/^\d+\+ \| /, "")).flatMap((r) => keywordReminderLines(r) ?? [r])) {
    const line = raw.replace(/ \([^)]*\)(?=[ .,])/g, "").replace(/\([^)]*\)/g, "").trim();
    if (!line) continue;
    const parts = protectionsSeparees(sansDefensePartielle(line)).split(/[,;]\s*/).map((p) => p.trim().toLowerCase()).filter(Boolean);
    // Stonecoil Serpent : « protection from multicolored » (702.16, `protectedFromObject`).
    // Needlebug : « protection from artifacts » ; « everything », « creatures », « colorless »… : lus par `protectedFromObject` (combat.ts).
    const isProtection = (p: string) => /^protection from (?:white|blue|black|red|green|each opponent|opponents|multicolored|monocolored|artifacts|artifact creatures|creatures|everything|colorless|all colors|each color|auras|equipment|instants|sorceries|enchantments|planeswalkers)(?:,? and from (?:white|blue|black|red|green|each opponent|opponents|artifacts|creatures))*$/.test(p);
    if (parts.every((p) => HANDLED_KEYWORDS.has(p) || /^(?:snow|legendary|nonbasic) (?:land|plains|island|swamp|mountain|forest)walk$/.test(p) || p === "desertwalk" || isProtection(p) || protectionFromCreatureType(p) || RE_PROTECTION_PARTICULIERE.test(p) || parseWard(p) || /^dredge \d+$/.test(p) || (parts.length > 1 && /^(?:and )?(?:annihilator|toxic) \d+$/.test(p)))) {
      known++;
      continue;
    }
    const st = permanentLineStatus(line, typeLine, name);
    // Machination (904.8) : un statique ne compte que si le moteur le lit depuis la zone de commandement.
    if (st.status === "auto" && /\bScheme\b/.test(typeLine) && parseStatics(selfToTilde(line, name), name).some((x) => !COMMAND_ZONE_STATICS.has(x.kind))) {
      known++;
      unknown.push(line);
      continue;
    }
    if (st.status === "auto") known++;
    else if (st.status === "partial") {
      known++;
      unknown.push(line);
    } else unknown.push(line);
  }
  return { known, unknown };
}

/** Le moteur gère-t-il cette carte (toutes ses faces) ? */
/** Ce que lit `cardSupport` d'une carte : nom, type et texte Oracle (et ceux de ses faces). */
export type SupportCardData = Pick<CardData, "name" | "typeLine" | "oracleText"> & {
  faces?: Pick<CardFace, "name" | "typeLine" | "oracleText">[];
};

/** Supports déjà calculés, pour les données de carte gelées (celles d'une partie : `cloneState` les gèle, elles ne changent plus). */
const frozenSupport = new WeakMap<object, CardSupport>();

export function cardSupport(data: SupportCardData): CardSupport {
  if (!Object.isFrozen(data)) return computeCardSupport(data);
  let known = frozenSupport.get(data);
  if (!known) frozenSupport.set(data, (known = computeCardSupport(data)));
  return { level: known.level, unknown: [...known.unknown] };
}

function computeCardSupport(data: SupportCardData): CardSupport {
  const faces = data.faces && data.faces.length > 0 ? data.faces : [data];
  let known = 0;
  const unknown: string[] = [];
  for (const face of faces) {
    const r = faceSupport(face.typeLine ?? data.typeLine, face.oracleText ?? "", face.name ?? data.name);
    known += r.known;
    unknown.push(...r.unknown);
  }
  const level = unknown.length === 0 ? "full" : known > 0 ? "partial" : "manual";
  return { level, unknown };
}

/** Une capacité de la carte, et ce que le moteur en fait. */
export interface AbilityReportItem {
  /** Titre court (mot-clé en français, ou genre de capacité). */
  title: string;
  /** Texte de la capacité (anglais, tel que lu par le moteur). */
  text: string;
  /** « auto » : appliquée par le moteur ; « partial » : en partie ; « manual » : à faire à la main. */
  status: "auto" | "partial" | "manual";
  /** Ce qui reste à faire à la main, pour « partial ». */
  manual?: string[];
}

/** Noms français des mots-clés gérés, avec ce que fait le moteur. */
export const KEYWORD_HELP: Record<string, { name: string; help: string }> = {
  assist: { name: "Aide", help: "Un autre joueur peut payer une partie du coût générique." },
  persist: { name: "Persistance", help: "Quand elle meurt sans marqueur -1/-1, elle revient avec un marqueur -1/-1." },
  undying: { name: "Éternel", help: "Quand elle meurt sans marqueur +1/+1, elle revient avec un marqueur +1/+1." },
  prowess: { name: "Prouesse", help: "+1/+1 jusqu'à la fin du tour à chaque sort non-créature que tu lances." },
  exalted: { name: "Exaltation", help: "Une de tes créatures qui attaque seule gagne +1/+1 jusqu'à la fin du tour." },
  flanking: { name: "Débordement", help: "Une créature sans débordement qui la bloque gagne -1/-1 jusqu'à la fin du tour." },
  "battle cry": { name: "Cri de guerre", help: "Quand elle attaque, les autres créatures attaquantes gagnent +1/+0." },
  melee: { name: "Mêlée", help: "Quand elle attaque, +1/+1 pour chaque adversaire attaqué." },
  mentor: { name: "Mentor", help: "Quand elle attaque, un marqueur +1/+1 sur une attaquante de force inférieure." },
  evolve: { name: "Évolution", help: "Gagne un marqueur +1/+1 quand une créature plus forte ou plus endurante arrive sous ton contrôle." },
  extort: { name: "Extorsion", help: "Quand tu lances un sort, tu peux payer {W/B} pour drainer 1 PV à chaque adversaire." },
  dethrone: { name: "Détrônement", help: "Un marqueur +1/+1 quand elle attaque le joueur qui a le plus de points de vie." },
  training: { name: "Entraînement", help: "Un marqueur +1/+1 quand elle attaque avec une créature plus forte." },
  flying: { name: "Vol", help: "Ne peut être bloquée que par des créatures avec le vol ou la portée." },
  soulbond: { name: "Âme liée", help: "Peut s'apparier à une autre créature non appariée que tu contrôles quand l'une des deux arrive ; elles le restent tant que tu les contrôles toutes les deux." },
  reach: { name: "Portée", help: "Peut bloquer les créatures avec le vol." },
  vigilance: { name: "Vigilance", help: "Attaquer ne la fait pas s'engager." },
  haste: { name: "Célérité", help: "Peut attaquer et s'engager dès son arrivée." },
  "first strike": { name: "Initiative", help: "Inflige ses blessures de combat avant les créatures sans initiative." },
  "double strike": { name: "Double initiative", help: "Inflige des blessures de combat deux fois." },
  deathtouch: { name: "Contact mortel", help: "Toute blessure qu'elle inflige à une créature est mortelle." },
  lifelink: { name: "Lien de vie", help: "Ses blessures font gagner autant de PV à son contrôleur." },
  trample: { name: "Piétinement", help: "Les blessures en trop passent au joueur attaqué." },
  menace: { name: "Menace", help: "Ne peut être bloquée que par deux créatures ou plus." },
  infect: { name: "Infection", help: "Blesse les créatures avec des marqueurs -1/-1 et les joueurs avec des marqueurs poison." },
  wither: { name: "Flétrissure", help: "Blesse les créatures avec des marqueurs -1/-1." },
  defender: { name: "Défenseur", help: "Ne peut pas attaquer." },
  indestructible: { name: "Indestructible", help: "Ni « détruire » ni les blessures mortelles ne la détruisent." },
  hexproof: { name: "Défense talismanique", help: "Les adversaires ne peuvent pas la cibler." },
  shroud: { name: "Linceul", help: "Personne ne peut la cibler." },
  "protection from each color that's not in your commander's color identity": { name: "Protection contre les autres couleurs", help: "Ni ciblée, ni bloquée, ni blessée par une source d'une couleur absente de l'identité de couleur de ton commandant." },
  "protection from each color": { name: "Protection contre chaque couleur", help: "Ni ciblée, ni bloquée, ni blessée par une source de couleur." },
  [HEXPROOF_COLOR_OF_CHOICE]: { name: "Défense talismanique contre la couleur de ton choix", help: "La couleur est choisie à la résolution ; les sources adverses de cette couleur ne peuvent pas la cibler." },
  [CANT_BE_BLOCKED_BY_COLOR_OF_CHOICE]: { name: "Ne peut pas être bloquée par la couleur de ton choix", help: "La couleur est choisie à la résolution ; les créatures de cette couleur ne peuvent pas la bloquer." },
  [HEXPROOF_CHOSEN_COLOR]: { name: "Défense talismanique contre la couleur choisie", help: "Les sources adverses de cette couleur ne peuvent pas la cibler." },
  [PROTECTION_DE_SES_COULEURS]: { name: "Protection contre chacune de ses couleurs", help: "Ni ciblée, ni bloquée, ni blessée par une source d'une de ses couleurs." },
  [PROTECTION_CHOSEN_COLOR]: { name: "Protection contre la couleur choisie", help: "Ni ciblée, ni bloquée, ni blessée par une source de cette couleur." },
  [PROTECTION_COLOR_OF_CHOICE]: { name: "Protection contre la couleur de ton choix", help: "La couleur est choisie à la résolution ; ni ciblée, ni bloquée, ni blessée par une source de cette couleur." },
  "protection from white": { name: "Protection contre le blanc", help: "Ni ciblée, ni bloquée, ni blessée par une source blanche." },
  "protection from blue": { name: "Protection contre le bleu", help: "Ni ciblée, ni bloquée, ni blessée par une source bleue." },
  "protection from black": { name: "Protection contre le noir", help: "Ni ciblée, ni bloquée, ni blessée par une source noire." },
  "protection from red": { name: "Protection contre le rouge", help: "Ni ciblée, ni bloquée, ni blessée par une source rouge." },
  "protection from green": { name: "Protection contre le vert", help: "Ni ciblée, ni bloquée, ni blessée par une source verte." },
  intimidate: { name: "Intimidation", help: "Ne peut être bloquée que par des créatures-artefacts et/ou des créatures qui partagent une couleur avec elle." },
  banding: { name: "Regroupement", help: "Peut attaquer en bande avec d'autres créatures (dont une au plus sans regroupement) : bloquer l'une bloque toute la bande. Son contrôleur répartit les blessures des créatures qu'elle bloque ou qui la bloquent." },
  horsemanship: { name: "Cavalerie", help: "Ne peut être bloquée que par des créatures avec la cavalerie." },
  shadow: { name: "Ombre", help: "Ne peut bloquer ou être bloquée que par des créatures avec l'ombre." },
  plainswalk: { name: "Traversée des plaines", help: "Imblocable tant que le joueur défenseur contrôle une Plaine." },
  islandwalk: { name: "Traversée des îles", help: "Imblocable tant que le joueur défenseur contrôle une Île." },
  swampwalk: { name: "Traversée des marais", help: "Imblocable tant que le joueur défenseur contrôle un Marais." },
  mountainwalk: { name: "Traversée des montagnes", help: "Imblocable tant que le joueur défenseur contrôle une Montagne." },
  desertwalk: { name: "Traversée des déserts", help: "Imblocable tant que le joueur défenseur contrôle un Désert." },
  forestwalk: { name: "Traversée des forêts", help: "Imblocable tant que le joueur défenseur contrôle une Forêt." },
  spree: { name: "Spree", help: "En lançant le sort, tu choisis un ou plusieurs modes et paies le coût en plus de chacun." },
  "read ahead": { name: "Lecture anticipée", help: "En lançant la saga, tu choisis le chapitre de départ ; les chapitres sautés ne se déclenchent pas." },
  exploit: { name: "Exploitation", help: "En arrivant, tu peux sacrifier une créature (le moteur te le demande)." },
  flash: { name: "Flash", help: "Peut se lancer à tout moment où l'on a la priorité." },
  fear: { name: "Peur", help: "Ne peut être bloquée que par des créatures-artefacts et/ou noires." },
  skulk: { name: "Rôder", help: "Ne peut pas être bloquée par des créatures de plus grande force." },
  goad: { name: "Provocation", help: "Jusqu'au prochain tour du joueur qui provoque, la créature doit attaquer à chaque combat, et un autre joueur que lui si possible." },
  myriad: { name: "Myriade", help: "Quand elle attaque, une copie attaque chacun des autres adversaires ; les copies sont exilées à la fin du combat." },
  cascade: { name: "Cascade", help: "Quand tu la lances, exile des cartes jusqu'à une carte non-terrain de plus petite valeur de mana : tu peux la lancer gratuitement." },
  encore: { name: "Encore", help: "Depuis le cimetière, en l'exilant : un jeton copie par adversaire, qui l'attaque, avec la célérité, sacrifié à la fin du tour." },
  retrace: { name: "Retracer", help: "Peut se lancer depuis ton cimetière en défaussant une carte de terrain en plus de ses autres coûts." },
  "jump-start": { name: "Saut", help: "Peut se lancer depuis ton cimetière en défaussant une carte en plus ; il est ensuite exilé." },
  cipher: { name: "Chiffrement", help: "Après sa résolution, tu peux exiler cette carte chiffrée sur une créature que tu contrôles ; chaque fois que cette créature blesse un joueur, tu peux lancer une copie de la carte sans payer son coût de mana." },
  rebound: { name: "Rebond", help: "Lancé depuis la main, il est exilé en se résolvant ; tu peux le relancer gratuitement à ton prochain entretien." },
  annihilator: { name: "Annihilateur", help: "Quand elle attaque, le joueur défenseur sacrifie autant de permanents." },
  evoke: { name: "Évocation", help: "Peut se lancer pour son coût d'évocation ; elle est alors sacrifiée en arrivant." },
  changeling: { name: "Changelin", help: "Cette carte a tous les types de créature." },
  [CANT_BE_BLOCKED]: { name: "Imblocable", help: "Ne peut pas être bloquée." },
  [ALL_MUST_BLOCK]: { name: "Tous doivent la bloquer", help: "Toutes les créatures qui peuvent la bloquer le font (509.1c), sauf si une restriction l'interdit." },
  [MUST_BE_BLOCKED_BY_ONE]: { name: "Bloquée par une seule créature", help: "Si c'est possible, exactement une créature la bloque (509.1c)." },
  [MUST_BE_BLOCKED]: { name: "Doit être bloquée", help: "Au moins une créature qui peut la bloquer le fait (509.1c)." },
  [CANT_ATTACK]: { name: "Ne peut pas attaquer", help: "Ne peut pas attaquer (508.1c)." },
  [CANT_BE_REGENERATED]: { name: "Ne peut pas être régénérée", help: "Les boucliers de régénération sont ignorés (701.19)." },
  [CAN_ATTACK_DESPITE_DEFENDER]: { name: "Peut attaquer malgré le défenseur", help: "Peut attaquer comme si elle n'avait pas le défenseur (702.3b)." },
  [ASSIGNS_NO_DAMAGE]: { name: "N'assigne aucune blessure de combat", help: "N'assigne aucune blessure de combat (510.1a)." },
  [ASSIGNS_TOUGHNESS]: { name: "Blessures selon l'endurance", help: "Assigne ses blessures de combat égales à son endurance plutôt qu'à sa force (510.1a)." },
  [ASSIGNS_TOUGHNESS_IF_GREATER]: { name: "Blessures selon l'endurance (si supérieure)", help: "Si son endurance dépasse sa force, assigne ses blessures de combat égales à son endurance plutôt qu'à sa force (510.1a)." },
  [CAN_BLOCK_ANY]: { name: "Peut bloquer autant de créatures que voulu", help: "Peut bloquer n'importe quel nombre d'attaquants à chaque combat (509.1a)." },
  [canBlockExtra(1)]: { name: "Peut bloquer une créature de plus", help: "Peut bloquer un attaquant de plus à chaque combat (509.1a) ; plusieurs de ces effets s'ajoutent." },
  [BLOCKS_EACH_ATTACKER]: { name: "Bloque chaque attaquant", help: "Bloque chaque créature attaquante si elle le peut (509.1c)." },
  [CANT_BLOCK]: { name: "Ne peut pas bloquer", help: "Ne peut pas bloquer (509.1b)." },
  [CANT_BLOCK_THIS]: { name: "Ne peut pas bloquer cette créature", help: "Ne peut pas bloquer la créature source de l'effet (509.1b)." },
  [CANT_BE_BLOCKED_POWER_LE_2]: { name: "Imblocable par force 2 ou moins", help: "Ne peut pas être bloquée par des créatures de force 2 ou moins (509.1b)." },
  [CANT_BE_BLOCKED_EXCEPT_HASTE]: { name: "Imblocable sauf par célérité", help: "Ne peut être bloquée que par des créatures avec la célérité (509.1b)." },
  [CANT_BE_BLOCKED_EXCEPT_DEFENDER]: { name: "Imblocable sauf par défenseur", help: "Ne peut être bloquée que par des créatures avec le défenseur (509.1b)." },
  [CANT_BE_BLOCKED_EXCEPT_FLYING_REACH]: { name: "Imblocable sauf par vol ou portée", help: "Ne peut être bloquée que par des créatures avec le vol ou la portée (509.1b)." },
  [ATTACKS_EACH_COMBAT]: { name: "Attaque à chaque combat", help: "Attaque à chaque combat si elle le peut (508.1d)." },
  [ATTACKS_A_PLAYER]: { name: "Attaque un joueur à chaque combat", help: "Attaque un joueur (ni planeswalker ni bataille) à chaque combat si elle le peut (508.1d)." },
  [BLOCKS_EACH_COMBAT]: { name: "Bloque à chaque combat", help: "Bloque un attaquant à chaque combat si elle le peut (509.1c)." },
};

/**
 * Le détail, capacité par capacité, de ce que le moteur applique pour la
 * face visible d'une carte (pour l'encart à côté de la carte agrandie).
 */
export function abilityReport(data: CardData, faceIndex = 0): AbilityReportItem[] {
  const face = data.faces?.[faceIndex];
  const typeLine = face?.typeLine ?? data.typeLine;
  const oracleText = face?.oracleText ?? data.oracleText;
  const name = face?.name ?? data.name;
  const items = rawAbilityReport(typeLine, oracleText, name);
  // Une face que `cardSupport` compte comme gérée (le « 100 % » des decks) ne montre aucune capacité « à la main » :
  // les mots-clés lus ailleurs que par la ligne seule (Bargain, Cycling, Convoke, Devoid, protections…) sont bien appliqués.
  const unknown = faceSupport(typeLine, oracleText, name).unknown;
  if (unknown.length > 0) {
    // Et l'inverse : une face non gérée montre ce qui manque, même si chaque ligne seule paraît lue (Changelin d'un sort…).
    if (items.every((i) => i.status === "auto")) items.push(...unknown.map((u): AbilityReportItem => ({ title: "À faire à la main", text: u, status: "manual" })));
    return items;
  }
  return items.map((item) => {
    if (item.status === "auto") return item;
    const text = item.text === UNHANDLED_KEYWORD ? item.title : item.text;
    return { title: keywordTitle(text) ?? item.title, text, status: "auto" };
  });
}

const UNHANDLED_KEYWORD = "Mot-clé que le moteur n'applique pas encore.";

/** Noms français des mots-clés lus hors de la ligne seule (coûts, modes de lancement, caractéristiques). */
const KEYWORD_TITLES: [RegExp, string][] = [
  [/^bargain\b/i, "Marchandage"],
  [/^devoid\b/i, "Dépourvu"],
  [/^compleated\b/i, "Compléaté"],
  [/^convoke\b/i, "Convocation"],
  [/^improvise\b/i, "Improvisation"],
  [/^delve\b/i, "Fouille"],
  [/^daybound\b/i, "Lié au jour"],
  [/^nightbound\b/i, "Lié à la nuit"],
  [/^split second\b/i, "Seconde partagée"],
  [/^(?:umbra|totem) armor\b/i, "Armure d'ombre"],
  [/^(?:basic land|[a-z]+)cycling\b/i, "Recyclage de type"],
  [/^cycling\b/i, "Recyclage"],
  [/^storm\b/i, "Déluge"],
  [/^fuse\b/i, "Fusion"],
  [/^aftermath\b/i, "Contrecoup"],
  [/^buyback\b/i, "Rachat"],
  [/^entwine\b/i, "Enlacement"],
  [/^escalate\b/i, "Escalade"],
  [/^miracle\b/i, "Miracle"],
  [/^splice onto arcane\b/i, "Raccord"],
  [/^transmute\b/i, "Transmutation"],
  [/^affinity for\b/i, "Affinité"],
  [/^assist\b/i, "Assistance"],
  [/^foretell\b/i, "Présage"],
  [/^paradigm\b/i, "Paradigme"],
  [/^protection from\b/i, "Protection"],
  [/^hexproof from\b/i, "Défense talismanique partielle"],
];

function keywordTitle(text: string): string | undefined {
  return KEYWORD_TITLES.find(([re]) => re.test(text))?.[1];
}

/**
 * La ligne de mots-clés sans ses « hexproof from [qualité] » (702.11d-g, `protegeParTalisman`) : « Flying, hexproof from monocolored »,
 * « Hexproof from artifacts, creatures, and enchantments ». Une qualité que le moteur ne sait pas comparer laisse la ligne telle quelle.
 */
function sansDefensePartielle(line: string): string {
  if (line.includes(".")) return line;
  const quality = "(?:white|blue|black|red|green|multicolored|monocolored|colorless|each color|artifacts|creatures|enchantments|planeswalkers|instants|sorceries|activated and triggered abilities)";
  return line.replace(new RegExp(`(?:^|[,;]\\s*)hexproof from ${quality}(?:(?:, and |, | and )(?:from )?${quality})*(?=$|[,;])`, "gi"), "");
}

/** « Protection from Demons and from Dragons », « … from Vampires, from Werewolves, and from Zombies » : une protection par qualité (702.16g). */
function protectionsSeparees(line: string): string {
  const i = line.toLowerCase().indexOf("protection from ");
  if (i < 0 || line.includes(".")) return line;
  return line.slice(0, i) + line.slice(i).replace(/,? (?:and )?from (?=[a-z])/gi, (tout, pos: number) => (pos === "protection".length ? tout : ", protection from "));
}

/** Les qualités lues par `qualiteParticuliere` (combat.ts). */
const RE_PROTECTION_PARTICULIERE = /^protection from (?:mana value \d+ or (?:less|greater)|lands|snow|legendary creatures|(?:non-)?[a-z]+ creatures|ring-bearers|permanents with [a-z]+ counters on them|arcane|each color that's not in your commander's color identity)$/;

/** Yawgmoth, Thran Physician : « Protection from Humans » : un type de créature au pluriel (702.16, lu par `protectedFromObject`). */
function protectionFromCreatureType(p: string): boolean {
  const m = /^protection from ([a-z' -]+)$/.exec(p);
  if (!m) return false;
  const q = m[1]!;
  return CREATURE_TYPES.some((t) => { const l = t.toLowerCase(); return l === q || `${l}s` === q || (l.endsWith("f") && `${l.slice(0, -1)}ves` === q); });
}

/** Le détail ligne à ligne, sans tenir compte de ce que lit le reste de la carte. */
function rawAbilityReport(typeLine: string, oracleText: string, name: string): AbilityReportItem[] {
  const items: AbilityReportItem[] = [];
  const spell = RE_EPHEMERE_RITUEL.test(typeLine);
  const overload = spell && overloadCost(oracleText) !== undefined;
  for (const raw of joinModes(oracleText).split("\n").filter((l) => !RE_REGLE_DE_CONSTRUCTION.test(l.trim())).filter((l) => !estPalierDeNiveau(l)).map((r) => r.replace(/^\d+\+ \| /, ""))) {
    const line = raw.replace(/\([^)]*\)/g, "").trim();
    if (!line) continue;
    const parts = (parseWard(line) ? [line] : line.split(/,\s*/)).map((p) => p.trim());
    // « Lifelink, ward {2} » : une liste de mots-clés (avec un coût éventuel).
    const isKeywordLine = !spell && !line.includes(":") && parts.every((p) => parseWard(p) || (!p.includes(".") && /^[A-Za-z]+( [a-z]+)?( \{[^}]+\})*$/.test(p)));
    if (isKeywordLine) {
      for (const part of parts) {
        const ward = parseWard(part);
        if (ward) {
          const cost = ward.waterbend ? `maîtrise de l'eau ${ward.mana}` : ward.blight ? `flétrir ${ward.blight}` : ward.evidence ? `rassembler des preuves ${ward.evidence}` : (ward.mana ? (ward.life ? `${ward.mana} et ${ward.life} PV` : ward.mana) : undefined) ?? (ward.life ? `${ward.life} PV` : ward.permanent ? `sacrifier ${ward.permanent.count} × ${permanentLabel({ ...ward.permanent.filter, controller: undefined })}` : "défausser une carte");
          items.push({ title: `Garde (${cost})`, text: `Si un adversaire la cible avec un sort ou une capacité, ce sort ou cette capacité est contré(e), sauf s'il paie ${cost}.`, status: "auto" });
          continue;
        }
        const help = KEYWORD_HELP[part.toLowerCase()];
        const other = help ? null : permanentLineStatus(part, typeLine, name);
        items.push(
          help
            ? { title: help.name, text: help.help, status: "auto" }
            : other && other.status !== "manual"
              ? { title: other.title, text: part, status: other.status }
              : { title: part.charAt(0).toUpperCase() + part.slice(1), text: UNHANDLED_KEYWORD, status: "manual" },
        );
      }
      continue;
    }
    if (spell && /^spree$/i.test(line)) {
      items.push({ title: KEYWORD_HELP.spree!.name, text: KEYWORD_HELP.spree!.help, status: "auto" });
      continue;
    }
    const spreeMode = spell ? RE_BONUS_DE_COUT_ET_EFFET.exec(line) : null;
    if (spreeMode) {
      const parsed = parseSpellEffects(spreeMode[2]!, name, { alternative: true });
      const status = parsed.effects.length === 0 ? "manual" : parsed.unknown.length === 0 ? "auto" : "partial";
      items.push({ title: `Mode (+ ${spreeMode[1]!})`, text: spreeMode[2]!, status, ...(status === "partial" ? { manual: parsed.unknown } : {}) });
      continue;
    }
    if (spell) {
      const awaken = AWAKEN_RE.exec(line);
      if (awaken) {
        const parsed = parseSpellEffects(oracleText, name, { alternative: true });
        const status = parsed.unknown.length === 0 ? "auto" : "partial";
        items.push({ title: "Éveil", text: `${line} : peut se lancer pour ce coût ; met alors ${awaken[1]} marqueurs +1/+1 sur un terrain ciblé que tu contrôles, qui devient une créature Élémental 0/0 avec la célérité. C'est toujours un terrain.`, status, ...(status === "partial" ? { manual: parsed.unknown } : {}) });
        continue;
      }
      if (/^cleave \{/i.test(line)) {
        items.push({ title: "Pourfendre", text: `${line} : peut se lancer pour ce coût ; le texte entre crochets est alors retiré.`, status: "auto" });
        continue;
      }
      if (overload && /^overload \{/i.test(line)) {
        items.push({ title: "Surcharge", text: `${line} : peut se lancer pour ce coût ; « cible » devient alors « chaque ».`, status: "auto" });
        continue;
      }
      // Mot-clé de sort (Rebond, Cascade…) : lu par `castSpell` / `resolveTop`, pas par `parseSpellEffects`.
      const keywordHelp = KEYWORD_HELP[line.replace(/\.$/, "").toLowerCase()];
      if (keywordHelp && HANDLED_KEYWORDS.has(line.replace(/\.$/, "").toLowerCase())) {
        items.push({ title: keywordHelp.name, text: keywordHelp.help, status: "auto" });
        continue;
      }
      const keywordLine = /^(?:Flashback|Disturb|Harmonize|Kicker|Multikicker|Suspend|Foretell|Evoke|Madness|Escape|Dash|Blitz|Spectacle|Surge|Mutate|Emerge|Prowl|Bestow|Warp|Prototype|Plot|Casualty|Replicate|Conspire|Sneak|Mayhem|Freerunning|Web-slinging)\b/i.test(line) ? permanentLineStatus(line, typeLine, name) : null;
      if (keywordLine && keywordLine.status !== "manual") {
        items.push({ title: keywordLine.title, text: line, status: keywordLine.status });
        continue;
      }
      // « As an additional cost to cast this spell, discard a card » (Thrill of Possibility) : payé par `castSpell` (`discardCost`).
      if (printedAdditionalCost(line)?.discard) {
        items.push({ title: "Coût supplémentaire", text: line, status: "auto" });
        continue;
      }
      const parsed = parseSpellEffects(line, name, { alternative: true });
      // Surcharge : la ligne doit aussi marcher avec « each » à la place de « target ».
      const over = overload ? parseSpellEffects(overloadedText(line), name) : null;
      const unknown = over ? [...new Set([...parsed.unknown, ...over.unknown])] : parsed.unknown;
      const known = parsed.effects.length + (parsed.tapCost ? 1 : 0) + (parsed.sacrifice ? 1 : 0) + (parsed.additionalCosts?.length ?? 0) + (parsed.alternativeCost ? 1 : 0) + (parsed.modes?.list.length ?? 0);
      const status = known === 0 ? "manual" : unknown.length === 0 ? "auto" : "partial";
      const title = parsed.alternativeCost && parsed.effects.length === 0 ? "Coût alternatif" : parsed.sacrifice && parsed.effects.length === 0 ? "Coût supplémentaire" : "Effet du sort";
      items.push({ title, text: line, status, ...(status === "partial" ? { manual: unknown } : {}) });
      continue;
    }
    const st = permanentLineStatus(line, typeLine, name);
    items.push({ title: st.title, text: line, status: st.status, ...(st.manual && st.manual.length > 0 ? { manual: st.manual } : {}) });
  }
  return items;
}

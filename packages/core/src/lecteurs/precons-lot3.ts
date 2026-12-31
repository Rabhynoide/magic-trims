/**
 * Préconstruits, lot 3 : combat, règles de tour et couches.
 *
 * Comme `precons-lot2.ts` : relecture d'un texte que les autres lecteurs n'ont pas lu, donc une lecture existante ne change jamais.
 * Motifs sur le texte entier (le nom de la carte est `~`). Exécution : `spell-exec/precons-lot3.ts`.
 */
import { parsePermanentFilter, playerTarget, permanentLabel } from "../effects-filters.js";
import { parseToken } from "../effects-helpers.js";
import type { Effect, SpellEffects, TargetSpec } from "../effects-types.js";
import type { OpLot3 } from "../effects-types-effets-35.js";
import { NUMBER_WORDS, selfToTilde } from "../text.js";
import { parseSpellEffects } from "../effects.js";

type Lire = (texte: string) => SpellEffects;

const entierLu = (r: SpellEffects): boolean => r.unknown.length === 0;
const complet = (r: SpellEffects): boolean => entierLu(r) && r.effects.length > 0;
const lot = (op: OpLot3): Effect => ({ type: "preconsLot3", op });
const lu = (effects: Effect[], targets: TargetSpec[] = []): SpellEffects => ({ effects, targets, unknown: [] });
const cible = (texte: string, plus: Partial<TargetSpec> = {}): TargetSpec | null => {
  const filter = parsePermanentFilter(texte);
  return filter ? { label: permanentLabel(filter), permanent: filter, ...plus } : null;
};
const nombre = (mot: string): number | undefined => NUMBER_WORDS[mot.toLowerCase()] ?? (/^\d+$/.test(mot) ? parseInt(mot, 10) : undefined);
const COULEURS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const majuscule = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** Le début du texte, lu par les autres lecteurs, puis nos effets (sans nouvelle cible). */
const apres = (debut: string, lire: Lire, suite: Effect[], targets: TargetSpec[] = []): SpellEffects | null => {
  const t = debut.trim();
  if (!t) return lu(suite, targets);
  const r = lire(majuscule(t));
  return entierLu(r) ? { ...r, effects: [...r.effects, ...suite], targets: [...r.targets, ...targets] } : null;
};

type Motif = [RegExp, (m: RegExpExecArray, lire: Lire) => SpellEffects | null];

/** Phrases que les autres lecteurs lisent en entier, mais de travers : essayées avant eux dans un corps déclenché. */
const PRIORITAIRES: Motif[] = [
  [/^(Look at the top .+ onto the battlefield tapped and attacking\. .+)\. Return that creature to its owner's hand at end of combat\.$/i, (m, lire) => apres(`${m[1]!}.`, lire, [lot({ op: "renvoyerFinDuCombat" })])],
  [/^Target attacking ([A-Z][a-z]+(?:(?:, or |, | or )[A-Z][a-z]+)+) (gains .+? until end of turn)\. It explores\.$/, (m, lire) => {
    const r = lire(`Target attacking creature ${m[2]!}.`);
    const spec = r.targets[0];
    if (!complet(r) || r.targets.length !== 1 || !spec?.permanent) return null;
    return lu([...r.effects, { type: "explore", on: { target: 0 } }], [{ ...spec, label: `${spec.label} (${m[1]!})`, permanent: { ...spec.permanent, anyOf: m[1]!.split(/, or |, | or /).map((subtype) => ({ types: ["creature"], notTypes: [], subtype })) } }]);
  }],
];

const MOTIFS: Motif[] = [
  [/^You (put an? \S+ counter on ~) and (you draw .+)$/i, (m, lire) => {
    const r = lire(`${majuscule(m[1]!)}. ${majuscule(m[2]!)}`);
    return complet(r) ? r : null;
  }],
  // Overencumbered : plusieurs jetons nommés pour le même joueur (sans cible).
  [/^((?:Enchanted|Each) (?:player|opponent)) creates ((?:an? [A-Z][a-z]+ token(?:, and |, | and )){1,4}an? [A-Z][a-z]+ token)\.$/i, (m, lire) => {
    const r = lire(m[2]!.split(/, and |, | and /).map((x) => `${m[1]!} creates ${x}.`).join(" "));
    return complet(r) ? r : null;
  }],
  // --- Exil et marqueurs ---
  [/^You may exile an? ([a-z]+(?: or [a-z]+)*) card from your hand or graveyard and put an? (\w+) counter on it\.$/i, (m) => lu([lot({ op: "exilerAvecMarqueur", types: m[1]!.split(/ or /i), marqueur: m[2]!.toLowerCase() })])],
  [/^Choose (target .+? card in a graveyard)\. Exile it with an? (\w+) counter on it\.$/i, (m, lire) => {
    const r = lire(`Exile ${m[1]!}.`);
    return complet(r) && r.targets.length === 1 ? apres(`Exile ${m[1]!}.`, lire, [lot({ op: "marqueurEnExil", marqueur: m[2]!.toLowerCase(), target: 0 })]) : null;
  }],
  [/^Exile it with an? (\w+) counter on it\.$/i, (m) => lu([{ type: "exileEventCard" }, lot({ op: "marqueurEnExil", marqueur: m[1]!.toLowerCase() })])],
  [/^You may remove an? (\w+) counter from a card that player owns in exile\. If you do, (.+)$/is, (m, lire) => {
    const r = lire(majuscule(m[2]!));
    return complet(r) && r.targets.length === 0 ? lu([lot({ op: "retirerMarqueurEnExil", marqueur: m[1]!.toLowerCase(), suite: r.effects })]) : null;
  }],
  // --- Couches ---
  [/^Until end of turn, each creature target player controls loses all abilities and becomes an? (white|blue|black|red|green) ([A-Z][a-z]+) with base power and toughness (\d+)\/(\d+)\.$/i, (m) =>
    lu([lot({ op: "transformerCreatures", target: 0, couleur: COULEURS[m[1]!.toLowerCase()]!, sousType: m[2]!, power: parseInt(m[3]!, 10), toughness: parseInt(m[4]!, 10) })], [playerTarget("target player")])],
  [/^Exchange its power and the power of target creature it's blocking until end of combat\.$/i, (_m, lire) => {
    const r = lire("Target creature blocked by ~ gets +1/+1 until end of turn.");
    return complet(r) && r.targets.length === 1 ? lu([lot({ op: "echangerForces", target: 0 })], r.targets) : null;
  }],
  [/^Switch the power and toughness of each of any number of target creatures until end of turn\.$/i, () => lu([lot({ op: "inverserCibles" })], [cible("creature", { anyNumber: true, distinct: true })!])],
  [/^Each ([A-Z][a-z]+) you control gains all activated abilities of target (.+?) until end of turn\. You may spend (white|blue|black|red|green) mana as though it were mana of any color to activate those abilities\.$/, (m) => {
    const groupe = parsePermanentFilter(`${m[1]!} you control`);
    const spec = cible(m[2]!);
    return groupe && spec ? lu([lot({ op: "donnerActivees", filtre: groupe, target: 0, couleur: COULEURS[m[3]!.toLowerCase()]! })], [spec]) : null;
  }],
  [/^Until end of turn, permanents your opponents control gain "When (?:~|this permanent) deals damage to the player who cast ~, (.+)"$/i, (m) => {
    const filtre = parsePermanentFilter("permanent an opponent controls");
    return filtre ? lu([lot({ op: "donnerContreLanceur", filtre, texte: m[1]!.replace(/~/g, "this permanent") })]) : null;
  }],
  [/^((?:Kicker .+\n)?Search your library for .+?)\.? If ~ was kicked, untap all \w+ put onto the battlefield this way\. They become (\d+)\/(\d+) (white|blue|black|red|green) creatures with (\w+) that are still lands\.$/is, (m, lire) =>
    apres(`${m[1]!}.`, lire, [lot({ op: "animerTerrainsPoses", power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10), couleur: COULEURS[m[4]!.toLowerCase()]!, motCle: m[5]!.toLowerCase() })])],
  // --- Combat ---
  [/^Each opponent can't block with more than one creature this combat\.$/i, () => lu([lot({ op: "unSeulBloqueur" })])],
  [/^(Gain control of all creatures target opponent controls until end of turn\..+?) You can't attack that player this turn\. You can't sacrifice those creatures this turn\.$/is, (m, lire) => {
    const r = lire(m[1]!);
    return complet(r) && r.targets.length === 1 ? lu([lot({ op: "emprunterSansAttaquer", target: 0 }), ...r.effects], r.targets) : null;
  }],
  [/^(.*?)\s*(?:If it's a combat phase, (you may) end|End) the combat phase\.$/is, (m, lire) => apres(m[1]!, lire, [lot({ op: "finDuCombat", ...(m[2] ? { siVoulu: true as const } : {}) })])],
  [/^After the second main phase this turn, there's an additional combat phase followed by an additional main phase\. At the beginning of that combat, untap all creatures that attacked this turn\.$/i, () => lu([lot({ op: "combatApresPrincipale" })])],
  [/^Choose left or right\.$/i, () => lu([lot({ op: "choisirDirection" })])],
  [/^(.*?)\s*For each opponent, create (\w+) (.+? creature tokens? with [a-z ]+?) that attack that opponent this turn if able\. They gain haste until end of turn\.$/is, (m, lire) => {
    const token = parseToken(m[3]!);
    const n = nombre(m[2]!);
    return token && n ? apres(m[1]!, lire, [lot({ op: "jetonsContreChacun", token, n })]) : null;
  }],
  [/^During target player's next turn, each creature that player controls attacks if able\.$/i, () => lu([lot({ op: "attaquesDuProchainTour", target: 0 })], [playerTarget("target player")])],
  [/^(Each player creates .+?)\. The tokens are goaded for the rest of the game\.$/i, (m, lire) => apres(`${m[1]!}.`, lire, [{ type: "provoquePourToujours" }])],
  [/^(Mill a card) and choose an opponent at random\. (?:~|This creature) attacks that player this combat if able\. (Until end of turn, .+)$/i, (m, lire) => {
    const suite = lire(m[2]!);
    return complet(suite) && suite.targets.length === 0 ? apres(`${m[1]!}.`, lire, [lot({ op: "attaquerAuHasard" }), ...suite.effects]) : null;
  }],
  [/^That attacking player creates a (tapped .+? creature token with [a-z ]+?) that's attacking that opponent\.$/i, (m) => {
    const token = parseToken(m[1]!.replace(/^tapped /i, ""));
    return token ? lu([lot({ op: "jetonPourLAttaquant", token })]) : null;
  }],
  [/^Put a \+1\/\+1 counter on ~, then you may reselect which player ~ is attacking\.$/i, () => lu([{ type: "counterSelf", kind: "+1/+1", count: 1 }, lot({ op: "rechoisirAttaque" })])],
  [/^Choose odd or even\. Creatures with mana value of that quality can't block this turn\.$/i, () => lu([lot({ op: "pariteSansBlocage" })])],
  [/^(Target attacking creature can't be blocked this turn)\. It connives\. Then choose another attacking creature with lesser power\. That creature gains ([a-z ]+?) until end of turn\.$/i, (m, lire) =>
    apres(`${m[1]!}.`, lire, [{ type: "connive", on: { target: 0 }, n: 1 }, lot({ op: "autreAttaquantePlusFaible", target: 0, motCle: m[2]!.toLowerCase() })])],
  [/^Tap target creature that player controls and goad it\.$/i, () => lu([{ type: "tap", target: 0 }, { type: "goad", targets: [0] }], [cible("creature", { eventPlayer: true })!])],
  [/^You and the attacking player each draw a card and lose (\d+) life\.$/i, (m) => lu([lot({ op: "avecLAttaquant", pioche: 1, perte: parseInt(m[1]!, 10) })])],
  [/^Choose any number of creatures with different powers\. Those creatures gain ([a-z ]+?) until end of turn\.$/i, (m) => lu([lot({ op: "forcesDifferentes", motCle: m[1]!.toLowerCase() })])],
  [/^(?:It|~) deals X damage divided as you choose among up to X target creatures, where X is its power\. Each of those creatures deals damage equal to its power to (?:~|this creature)\.$/i, (_m, lire) =>
    apres("~ deals X damage divided as you choose among any number of target creatures, where X is ~'s power.", lire, [lot({ op: "ripostes" })])],
  [/^Creatures can't attack this combat\.$/i, () => lu([lot({ op: "interdireAttaque", ceCombat: true })])],
  [/^Creatures they control can't attack ([A-Z][a-z]+)s you control this turn\.$/, (m) => lu([lot({ op: "interdireAttaque", sousType: m[1]! })])],
  // --- Sorts et capacités ---
  [/^Each opponent loses 1 life for each card type among those cards\.$/i, () => lu([lot({ op: "perteParTypesDuLot" })])],
  [/^Put an? (\w+) counter on each of up to one target land and up to one target creature\.$/i, (m, lire) => {
    const r = lire(`Put an ${m[1]!} counter on up to one target land and an ${m[1]!} counter on up to one target creature.`);
    return complet(r) && r.targets.length === 2 ? r : null;
  }],
  [/^(Mill \w+ cards), then return any number of ([a-z]+(?: [a-z]+)*) cards with total mana value (\d+) or less from your graveyard to the battlefield\.$/i, (m, lire) =>
    apres(`${m[1]!}.`, lire, [lot({ op: "reanimerTotal", types: m[2]!.split(" "), max: parseInt(m[3]!, 10) })])],
  [/^(Exile the top \w+ cards of your library)\. You may cast an? (.+? or .+?) spell from among them\. Then put the rest on the bottom of your library in a random order\.$/i, (m, lire) =>
    apres(`${m[1]!}.`, lire, [{ type: "castFree", from: "thisWay", filter: { parmi: m[2]!.split(" or ").map((x) => x.split(" ")) }, pay: true, rest: "bottom" }])],
  [/^Reveal the top (\w+) cards of your library\. Choose from among them a card with flying, a card with first strike, and so on for ([a-z, ]+)\. Put one of the chosen cards onto the battlefield, the other chosen cards into your hand, and the rest into your graveyard\.$/i, (m) => {
    const n = nombre(m[1]!);
    return n ? lu([lot({ op: "adaptationSelective", n, motsCles: ["flying", "first strike", ...m[2]!.toLowerCase().split(/, and |, /)] })]) : null;
  }],
  [/^(Each of X target creatures you control connive)\. You may have any number of them phase out\.$/i, (m, lire) => apres(`${m[1]!}.`, lire, [lot({ op: "horsPhaseAuChoix" })])],
  [/^Target opponent whose turn it is puts target nonlegendary creature card from your graveyard onto the battlefield under their control\. It gains haste\. Goad it\. At the beginning of the next end step, exile it\.$/i, () =>
    lu([lot({ op: "confierCreature", joueur: 0, carte: 1 })], [{ ...playerTarget("target opponent"), joueurSi: "sonTour" }, { label: "carte de créature non légendaire de ton cimetière", graveyard: { types: ["creature"], whose: "you", notLegendary: true } }])],
  [/^~'s controller loses (\d+) life and you (.+)$/i, (m, lire) => {
    const r = lire(majuscule(`you ${m[2]!}`));
    return complet(r) ? lu([lot({ op: "perteDuControleur", n: parseInt(m[1]!, 10) }), ...r.effects], r.targets) : null;
  }],
  [/^(Target opponent takes an extra turn after this one)\. Until your next turn, you and planeswalkers you control gain protection from that player\.$/i, (m, lire) => apres(`${m[1]!}.`, lire, [lot({ op: "protectionContreJoueur", target: 0 })])],
  [/^Exile any number of target creatures controlled by different players\. For each creature exiled this way, its controller reveals cards from the top of their library until they reveal a creature card, puts that card onto the battlefield, then puts the rest on the bottom of their library in a random order\.$/i, () =>
    lu([lot({ op: "mutationDuChaos" })], [cible("creature", { anyNumber: true, distinct: true, differentControllers: true })!])],
  [/^Target creature phases out until ~ leaves the battlefield\. Tap that creature as it phases in this way\.$/i, () => lu([{ type: "phaseOut", target: 0, until: "leaves", engageAuRetour: true }], [cible("creature")!])],
  [/^Reverse the game's turn order\.$/i, () => lu([lot({ op: "inverserOrdre" })])],
  // --- Assimiler (Borg) ---
  [/^Target opponent exiles cards from the top of their library until they exile a creature card\. Assimilate that card\. They put the rest on the bottom in a random order\.$/i, () => lu([lot({ op: "assimilerCarte", de: "dessus" })], [playerTarget("target opponent")])],
  [/^Assimilate a creature card exiled with (?:it|~)\.$/i, () => lu([lot({ op: "assimilerCarte", de: "exilee" })])],
  [/^For each opponent, assimilate up to one target creature card from that player's graveyard that was put there from the battlefield this turn\.$/i, () =>
    lu([lot({ op: "assimilerCarte", de: "cibles" })], [{ label: "carte de créature morte ce tour du cimetière d'un adversaire", graveyard: { types: ["creature"], whose: "opponent", fromBattlefieldThisTurn: true }, upTo: true, perOpponent: true }])],
  [/^Each opponent reveals cards from the top of their library until they reveal a creature card\. Assimilate one of the creature cards revealed this way\. Then each opponent puts the other cards they revealed this way on the bottom of their library in a random order\.$/i, () =>
    lu([lot({ op: "assimilerCarte", de: "revelees" })])],
  [/^You may attach to (?:it|~) any number of Auras on the battlefield and you may put onto the battlefield attached to (?:it|~) any number of Aura cards that could enchant (?:it|~) from your graveyard and\/or hand\.$/i, () => lu([lot({ op: "attacherAuras" })])],
  [/^(?:enchanted opponent|enchanted player) (creates an? .+)$/i, (m, lire) => {
    const r = lire(`Target opponent ${m[1]!}`);
    // « enchanted opponent » : le joueur que cette Aura enchante, pas une cible.
    const versEnchante = (e: Effect): Effect | null => ("who" in e && typeof e.who === "object" && "target" in e.who ? ({ ...e, who: "enchanted" } as Effect) : null);
    const effets = r.effects.map(versEnchante);
    return complet(r) && effets.every((e): e is Effect => !!e) ? lu(effets as Effect[]) : null;
  }],
  [/^(.+?)\s*At the beginning of the next main phase this turn, (.+)$/is, (m, lire) => {
    const r = lire(majuscule(m[2]!));
    return complet(r) && r.targets.length === 0 ? apres(m[1]!, lire, [lot({ op: "prochainePrincipale", texte: m[2]! })]) : null;
  }],
  [/^Choose a player at random\. When you do, ~ fights another target creature that player controls\.$/i, () =>
    lu([lot({ op: "joueurAuHasard", suite: lu([{ type: "fightSelf", b: 0 }], [cible("creature", { eventPlayer: true, another: true })!]) })])],
];

/** Lignes de mot-clé lues à part : mises de côté pour les motifs, puis relues (`apres` lit aussi celles que le motif garde : kicker). */
const LIGNES_MOTS_CLES = /^(?:Rebound|Retrace|Split second|Jump-start|If ~ was kicked, it has split second\.|(?:Suspend|Foretell|Flashback|Madness|Overload)\b.*?)[ \t]*$/gim;

export function relirePreconsLot3(oracleText: string, cardName: string, lire: Lire): SpellEffects | null {
  if (/^•|\n•/.test(oracleText)) return null;
  const entier = selfToTilde(oracleText, cardName).replace(/ \([^)]*\)/g, "").replace(/^\([^)]*\)$/gm, "").trim();
  const motsCles = entier.match(LIGNES_MOTS_CLES) ?? [];
  const t = entier.replace(LIGNES_MOTS_CLES, "").replace(/\n{2,}/g, "\n").trim();
  // Molten Disaster : la ligne « If ~ was kicked, it has split second » se vérifie sur la pile (`splitSecondSpell`) ; le reste est déjà lu.
  if (motsCles.some((l) => /^If ~ was kicked, it has split second/i.test(l))) {
    const r = lire(t);
    return complet(r) ? r : null;
  }
  for (const [re, faire] of MOTIFS) {
    const m = re.exec(t);
    if (!m) continue;
    const res = faire(m, lire);
    if (!res) continue;
    if (motsCles.length === 0) return res;
    const avec = lire(motsCles.join("\n"));
    return entierLu(avec) ? { ...avec, ...res, effects: res.effects, targets: res.targets, unknown: [] } : null;
  }
  return null;
}

/** Corps d'une capacité déclenchée ou activée que les autres lecteurs ne lisent pas : gardé seulement s'il est lu entier par les motifs de ce module. */
export function corpsPreconsLot3(texte: string, prioritaires = false): SpellEffects | null {
  const t = majuscule(texte.trim());
  for (const [re, faire] of prioritaires ? PRIORITAIRES : MOTIFS) {
    const m = re.exec(t);
    const res = m && faire(m, (x) => parseSpellEffects(x, "~"));
    if (res && complet(res)) return res;
  }
  return null;
}

/**
 * Phrases de chapitres de Sagas (714), lues en dernier recours
 *
 * Trois entrées, qui ne changent jamais une lecture existante :
 *   - `relireChapitre` : le texte entier réécrit dans des tournures que les lecteurs connaissent (`REECRITURES`), gardé seulement s'il est alors lu entier ;
 *   - `lireChapitres` : appelé par `dernierRecours` (`effects.ts`) après `lireEffetsIsoles`, phrase par phrase ; une phrase qui en absorbe d'autres les met dans `followUps` ;
 *   - `corpsChapitres` : le corps d'une capacité déclenchée que `parseTriggerBody` ne lit pas, quand chaque « may » du texte est porté par un effet
 *     (608.2d : le choix se fait pendant la résolution, la capacité elle-même n'est pas facultative).
 * Effets produits : `effects-types-effets-13.ts` et `castFree`, `mill`, `detruireExtreme`, `noUntap`, `tapAll`, `devientEnPlus`, `damage`, `incubate`, `destroyAll`…
 * Une nouvelle tournure va d'abord dans `REECRITURES` ; un effet nouveau seulement si aucune brique ne le fait.
 */
import { parsePermanentFilter, permanentLabel, playerTarget } from "../effects-filters.js";
import { parseToken } from "../effects-helpers.js";
import { parseSpellEffects } from "../effects.js";
import type { Effect, PermanentFilter, SpellEffects, TargetSpec } from "../effects-types.js";
import { NUMBER_WORDS } from "../text.js";
import type { Lecteur, Lecture } from "./contexte.js";
import { filtreDe } from "./permission-exil.js";

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const echapper = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Recruter : la définition du rappel de la carte. */
const RECRUTER = "Draw a card, then discard a card. If a nonland card is discarded this way, create a 1/1 white Human Soldier creature token.";

/** Le texte entier → la même chose dite autrement ; `null` si la règle ne s'applique pas. */
const REECRITURES: [RegExp, string | ((...m: string[]) => string)][] = [
  [/(^|[.,] )(?:you )?recruit(?=\.|$)\.?/gi, (_, avant) => `${avant === ", " ? ". " : avant}${RECRUTER}`],
  // Airbend (701.65a) : « its owner may cast it by paying {2} rather than paying its mana cost », pour chaque carte tant qu'elle reste exilée.
  [/\bairbend ([^.]+)\.?$/i, (_, x) => `${/^airbend/i.test(_) && _.startsWith("A") ? "Exile" : "exile"} ${x}. For as long as that card remains exiled, its owner may cast it for {2} rather than its mana cost.`],
  [/^Whenever ([^"]*?) this turn, ([^]+)$/i, "Until end of turn, whenever $1, $2"],
  // The Inner Light : la cible est choisie en mettant la capacité sur la pile, où que le texte la nomme (603.3d).
  [/^Choose (target creature[^.]*)\. Whenever it (deals [^.]+)\.?$/i, "Whenever $1 $2."],
  [/^Each player may discard a card\. Each player who doesn't loses (\d+) life\.?$/i, "Each player loses $1 life unless they discard a card."],
  [/\bexile ~ and you may cast it this turn\b/i, "exile ~. You may cast it this turn"],
  [/^(Create an? .+? token)s? and (an? (?:Food|Treasure|Clue|Blood|Map) token)\.?$/i, "$1. Create $2."],
  [/\bYou may put (an? .+? card) from your graveyard onto the battlefield\b/i, "Then you may return $1 from your graveyard to the battlefield"],
  // Les symboles à la suite : « {W}{W}, {U}{U}, …, and {G}{G} ».
  [/\bAdd ((?:\{[WUBRGC]\})+(?:, (?:\{[WUBRGC]\})+)+,? and (?:\{[WUBRGC]\})+)/i, (_, s) => `Add ${s!.replace(/[^{}WUBRGC]|\band\b/g, "")}`],
  [/\bCreate a Spellgorger Weird token\b/i, 'Create a 2/2 red Weird creature token named Spellgorger Weird with "Whenever you cast a noncreature spell, put a +1/+1 counter on this creature."'],
  [/\bIf a graveyard has (\w+) or more cards in it\b/i, "If there are $1 or more cards in a single graveyard"],
  [/\bif there's (an? .+?) in your graveyard\b/i, "if there is $1 in your graveyard"],
  // Vault 112 : payer zéro ou « one or more » : la suite ne dépend que du paiement.
  [/\bPay any amount of \{E\}\. If you paid one or more \{E\} this way, (.+?), then exile that many cards from the top\b/i, "You may pay any amount of {E}. If you do, $1, then exile the top X cards of your library"],
  // Fall of Gil-galad, The Grand Evolution : la phrase d'après commence derrière les guillemets fermants, sans point pour la séparer.
  [/^(Until end of turn, [^"]+? gains? "[^"]+?)\." (?=[A-Z])/, '$1". '],
  [/^Choose up to (one) (target creature or planeswalker)\. Each (creature with power \d+ or greater) you control deals damage equal to its power to that permanent\.?$/i, "Each $3 you control deals damage equal to its power to up to $1 $2."],
  [/^Choose (target nontoken [^.]+)\. Create a token that's a copy of it, /i, "Create a token that's a copy of $1, "],
  // Esper Terra : la phrase du savoir après le sacrifice retardé ; les deux suivent le jeton.
  [/\. (If it's a Saga, put up to \w+ lore counters on it)\. (Sacrifice it at the beginning of [^.]+)\./i, ". $2. $1."],
  [/, then each player mills cards equal to your ring-bearer's power\b/i, ". Each player mills cards equal to your Ring-bearer's power"],
];

/** Le texte entier réécrit, ou `null` si aucune règle ne s'applique. */
export function reecrireChapitre(texte: string): string | null {
  let t = texte.trim();
  for (const [de, vers] of REECRITURES) t = typeof vers === "string" ? t.replace(de, vers) : t.replace(de, vers as (s: string, ...a: string[]) => string);
  return t === texte.trim() ? null : t;
}

/** Les cibles et les effets d'un texte lu d'un bloc (« A, then B » serait coupé en deux phrases sans rapport). */
const bloc = (effects: Effect[], targets: TargetSpec[] = []): SpellEffects => ({ targets, effects, unknown: [] });
const UNE_CREATURE: TargetSpec = { label: "créature", permanent: { types: ["creature"], notTypes: [] } };

const RE_SUITE_JETON = /(?:,? and |, )(?=(?:an?|two|three|four|five) (?:tapped )?\d+\/\d+ [^,."]*?tokens?\b)/i;

const ENTIERS: ((t: string, lire: (texte: string) => SpellEffects) => SpellEffects | null)[] = [
  (t) => {
    const m = /^The owner of (up to one )?target creature draws (\w+) cards, then shuffles that creature into their library$/i.exec(t);
    const n = m && nombre(m[2]!);
    return n ? bloc([{ type: "piocherPuisMelanger", target: 0, nombre: n }], [{ ...UNE_CREATURE, ...(m[1] ? { upTo: true } : {}) }]) : null;
  },
  (t) => (/^Exile the Borg assimilated with ~, then return it to the battlefield under its owner's control$/i.test(t) ? bloc([{ type: "rendreAssimiles" }]) : null),
  (t) => (/^Choose a creature you control\. Until your next turn, all damage that would be dealt to creatures you control is dealt to that creature instead$/i.test(t) ? bloc([{ type: "redirigerVersChoisie" }]) : null),
  (t) => {
    const m = /^Mill (\w+) cards\. If (\w+) cards that share a card type were milled this way, draw a card and repeat this process$/i.exec(t);
    const n = m && m[1]!.toLowerCase() === m[2]!.toLowerCase() ? nombre(m[1]!) : undefined;
    return n ? bloc([{ type: "meulerTantQuePartage", nombre: n }]) : null;
  },
  // The Aesir Escape Valhalla : la carte choisie et exilée, puis sa valeur de mana.
  (t, lire) => {
    const m = /^(Exile an? .+? card from your graveyard)\. You gain life equal to its mana value$/i.exec(t);
    const lu = m && lire(`${m[1]!}.`);
    return lu && complet(lu) && lu.effects.length === 1 && lu.effects[0]!.type === "graveyardPick" ? bloc([...lu.effects, { type: "pvValeurDeLiee" }], lu.targets) : null;
  },
  // The War in Heaven : « Return each of them to the battlefield with a necrodermis counter on it. They're artifacts in addition to their other types. »
  (t, lire) => {
    const m = /^Choose (up to \w+ target creature cards with total mana value \d+ or less) in your graveyard\. Return each of them to the battlefield with an? (\w+) counter on it\. (They're artifacts in addition to their other types)$/i.exec(t);
    const lu = m && lire(`Return ${m[1]!} from your graveyard to the battlefield. ${m[3]!}.`);
    return lu && complet(lu) && lu.effects.length === 2 ? { ...lu, effects: [...lu.effects, { type: "gainPrecedents", avant: [2], marqueurs: { kind: m[2]!.toLowerCase(), n: 1 }, duration: "forever" }] } : null;
  },
  // Fugitive of the Judoon : « Create a 1/1 … token with ward {2} and a 4/4 … token ».
  (t, lire) => {
    if (t.includes('"') || !/^Create (?:an?|two|three|four|five) (?:tapped )?\d+\/\d+ /i.test(t)) return null;
    const jetons = t.replace(/\.$/, "").split(RE_SUITE_JETON);
    const lu = jetons.length > 1 && !jetons.slice(0, -1).some((j) => j.includes(".")) ? lire(`${jetons.join(". Create ")}.`) : null;
    return lu && complet(lu) ? lu : null;
  },
  // Roar of the Fifth People : la capacité donnée en contient une autre, entre guillemets simples.
  (t) => {
    const m = /^~ gains "(Creatures you control have )'([^']+)'"$/i.exec(t);
    return m ? bloc([{ type: "devientEnPlus", forme: { abilities: [`${m[1]!}"${m[2]!}"`] }, sur: "source", duration: "forever" }]) : null;
  },
];

const complet = (lu: SpellEffects): boolean => lu.unknown.length === 0 && (lu.effects.length > 0 || !!lu.modes);

/** Dernier recours de `parseSpellEffects` sur le texte entier. */
export function relireChapitre(texte: string, lire: (texte: string) => SpellEffects): SpellEffects | null {
  if (/[•\n]/.test(texte)) return null;
  for (const regle of ENTIERS) {
    const lu = regle(texte.trim().replace(/\.$/, ""), lire);
    if (lu) return lu;
  }
  const t = reecrireChapitre(texte);
  const lu = t === null ? null : lire(t);
  return lu && complet(lu) ? lu : null;
}

/** Les effets dont le « may » (ou « up to ») est demandé au joueur pendant la résolution. */
export const porteUnMay = (e: Effect): boolean =>
  ["mayPayCost", "castFree", "permissionExil", "extraLand", "castCopies", "playExiledThisTurn", "loyauteDouble", "prochainSortGratuit", "attacherArrive", "peutReveler", "peutExilerEnsemble", "putFromHand", "peut", "degatsSaufChoisie", "relancerDesGardes", "controlerSort", "mainGratuite", "auraDeLaMain", "exilerUneDuLot", "lancerDuCimetiereAdverse", "terrainsDeLaMain"].includes(e.type) ||
  (e.type === "liees" && !!e.siCreature) ||
  (e.type === "poserExilees" && !!e.peut) ||
  ((e.type === "copySpell" || e.type === "copyStackSpell") && !!e.newTargets) ||
  // Les « may » d'une capacité réflexe sont portés par ses effets.
  (e.type === "reflexive" && (!!e.revelee || e.effects.effects.some(porteUnMay))) ||
  (e.type === "topTake" && !!e.may) ||
  (e.type === "deplacerCarte" && !!e.facultatif) ||
  ((e.type === "returnChoose" || e.type === "reflexive" || e.type === "discardChoose") && !!e.optional);

/** Le corps d'une capacité déclenchée, quand les autres lectures ont échoué ; `relire` : `parseTriggerBody` sur le texte réécrit. */
export function corpsChapitres<T extends { effects: SpellEffects }>(texte: string, relire: (texte: string) => T | null): T | { effects: SpellEffects; optional: false } | null {
  const reecrit = reecrireChapitre(texte);
  const lu = reecrit === null ? null : relire(reecrit);
  if (lu && complet(lu.effects)) return lu;
  // The Legend of Yangchen, Armor Wars : « You may [have target opponent] draw … . If you do, … draw … » : un seul choix pour l'ensemble (603.5).
  const pioches = /^you may (?:have target opponent (draw [^.]+)|(draw [^.]+))\. If you do, (draw|each opponent draws) ([^.]+)\.?$/i.exec(texte);
  const deux = pioches && relire(`${pioches[1] ? `Target opponent ${pioches[1].replace(/^draw/i, "draws")}` : cap(pioches[2]!)}. ${/^draw$/i.test(pioches[3]!) ? "You draw" : cap(pioches[3]!)} ${pioches[4]!}.`);
  if (deux && complet(deux.effects)) return { ...deux, optional: true };
  const t = cap(texte);
  const entier = parseSpellEffects(t, "~");
  if (!complet(entier) || entier.modes) return null;
  const mays = (t.replace(/"[^"]*"/g, "").match(/\bmay\b/gi) ?? []).length;
  return mays <= entier.effects.filter(porteUnMay).length ? { effects: entier, optional: false } : null;
}

/** La phrase d'après, sans son point. */
const suivante = (c: Lecture, n = 1): string => (c.sentences[c.index + n] ?? "").trim().replace(/\.$/, "");
const absorber = (c: Lecture, n = 1): void => {
  for (let k = 1; k <= n; k++) c.followUps.push(new RegExp(`^${echapper(suivante(c, k))}$`, "i"));
};
const nombre = (mot: string): number | undefined => (/^\d+$/.test(mot) ? parseInt(mot, 10) : /^an?$/i.test(mot) ? 1 : NUMBER_WORDS[mot.toLowerCase()]);

/** Chaque règle rend les effets de la phrase, ou `null`. */
const PHRASES: ((s: string, c: Lecture) => Effect[] | null)[] = [
  // ——— Chaque joueur choisit (101.4) ———
  (s, c) => {
    const m = /^each opponent chooses a (creature) with the greatest mana value among creatures they control$/i.exec(s);
    if (!m || !/^return those creatures to their owners' hands$/i.test(suivante(c))) return null;
    absorber(c);
    return [{ type: "chacunChoisit", qui: "opponents", nombre: 1, filtre: parsePermanentFilter(m[1]!)!, parmi: "soi", plusGrandeMv: true, puis: "hand" }];
  },
  (s, c) => {
    const m = /^starting with you, each player chooses (?:(up to one) |an? )(.+?)(?: from among permanents your opponents control)?$/i.exec(s);
    const action = /^(destroy each .+ chosen this way|exile those permanents)$/i.exec(suivante(c));
    const filtre = m && parsePermanentFilter(m[2]!);
    if (!m || !filtre || !action) return null;
    absorber(c);
    return [{ type: "chacunChoisit", qui: "all", nombre: 1, ...(m[1] ? { jusqua: true as const } : {}), filtre, parmi: / your opponents control$/i.test(s) ? "adversaires" : "tous", puis: /^destroy/i.test(action[1]!) ? "destroy" : "exile" }];
  },
  (s, c) => {
    const m = /^each player chooses (\w+) (.+?)s they control$/i.exec(s);
    const n = m && nombre(m[1]!);
    const filtre = m && parsePermanentFilter(m[2]!);
    if (!m || !n || !filtre || !new RegExp(`^destroy all other ${echapper(m[2]!)}s$`, "i").test(suivante(c))) return null;
    absorber(c);
    return [{ type: "chacunChoisit", qui: "all", nombre: n, filtre, parmi: "soi", puis: "garder" }];
  },
  // ——— Cartes exilées avec la source (607.2a) ———
  (s) => {
    const m = /^(?:put|return) (an?|one|two|three) cards? exiled with ~ (?:in)?to (?:its owner's hand|their owners' hands)$/i.exec(s);
    return m ? [{ type: "liees", vers: "hand", nombre: nombre(m[1]!)! }] : null;
  },
  (s) => {
    const m = /^return (\w+) cards exiled with ~ to the battlefield under their owners' control( and put the rest on the bottom of their owners' libraries)?$/i.exec(s);
    const n = m && nombre(m[1]!);
    return n ? [{ type: "liees", vers: "battlefield", nombre: n, ...(m[2] ? { reste: true as const } : {}) }] : null;
  },
  (s) => (/^return ~ and the exiled card to their owner's hand$/i.test(s) ? [{ type: "liees", vers: "hand", avecSource: true }] : null),
  (s, c) => {
    if (!/^you may put the exiled card onto the battlefield if it's a creature card$/i.test(s) || !/^if you don't put it onto the battlefield, put it into its owner's hand$/i.test(suivante(c))) return null;
    absorber(c);
    return [{ type: "liees", vers: "battlefield", siCreature: true }];
  },
  (s, c) => {
    if (!/^turn the exiled card face up$/i.test(s) || !/^if it's a creature card, you lose life equal to its mana value$/i.test(suivante(c))) return null;
    absorber(c);
    return [{ type: "retournerLiee" }];
  },
  (s, c) => {
    const m = /^if all cards exiled with ~ share a card type, (.+)$/i.exec(s);
    const lu = m && c.readAlone(cap(m[1]!));
    return lu && lu.targets.length === 0 ? [{ type: "siLieesPartagent", effets: lu.effects }] : null;
  },
  // Summon: Esper Valigarmanda : « You may cast an instant or sorcery card exiled with ~, and mana of any type can be spent to cast that spell » (608.2g).
  (s) => {
    const m = /^(?:you may )?cast an? (.+? card) exiled with ~, and mana of any type can be spent to cast that spell$/i.exec(s);
    const filter = m && filtreDe(m[1]!);
    return filter ? [{ type: "castFree", from: "exiledWith", filter, pay: true, anyType: true }] : null;
  },
  // Dragon-Kami's Egg : les cartes exilées avec un marqueur d'éclosion que ce joueur possède.
  (s) => {
    const m = /^(?:you may )?cast an? (\w+) spell from among cards you own in exile with (\w+) counters on them without paying its mana cost$/i.exec(s);
    const filter = m && filtreDe(m[1]!);
    return filter ? [{ type: "castFree", from: "exil", marqueur: m[2]!.toLowerCase(), filter }] : null;
  },
  // The Dragon-Kami Reborn : « Exile one of them face down with a hatching counter on it, then put the rest on the bottom … in any order. »
  (s, c) => {
    const m = /^look at the top (\w+) cards of your library$/i.exec(s);
    const n = m && nombre(m[1]!);
    const k = /^exile one of them face down with an? (\w+) counter on it(?:, then put the rest on the bottom of your library in any order)?$/i.exec(suivante(c));
    if (!n || !k) return null;
    absorber(c);
    if (!/put the rest/i.test(k[0])) {
      if (!/^(?:then )?put the rest on the bottom of your library in any order$/i.test(suivante(c, 2))) return null;
      absorber(c, 2);
    }
    return [{ type: "lookTopExileOne", who: "you", count: n, faceDown: true, rest: "bottom", marqueur: k[1]!.toLowerCase() }];
  },
  // ——— Noms et types choisis ———
  (s, c) => {
    if (!/^choose a card name$/i.test(s)) return null;
    const suite = /^whenever a creature with the chosen name (.+?) this turn, (.+)$/i.exec(suivante(c));
    if (!suite) return c.sentences.length === 1 ? [{ type: "nommerCarte" }] : null;
    absorber(c);
    return [{ type: "nommerCarte", puis: `Whenever a creature named NOM ${suite[1]!}, ${suite[2]!}.` }];
  },
  (s) => {
    const m = /^when you cast a spell with the chosen name for the first time this turn, (.+)$/i.exec(s);
    return m ? [{ type: "retardeAvecNom", texte: `Whenever you cast a spell named NOM, ${m[1]!}.` }] : null;
  },
  (s, c) => {
    if (!/^note a creature type that hasn't been noted for ~$/i.test(s)) return null;
    const m = /^when you next cast a creature spell of that type this turn, (.+)$/i.exec(suivante(c));
    if (!m) return null;
    absorber(c);
    return [{ type: "noterType", texte: `Whenever you cast a TYPE creature spell, ${m[1]!}.` }];
  },
  // ——— Bibliothèque, cimetière, main ———
  (s) => (/^look at the top card of each player's library$/i.test(s) ? [{ type: "regarderDessusDeChacun" }] : null),
  (s, c) => {
    const m = /^choose (\w+) cards in each graveyard$/i.exec(s);
    const n = m && nombre(m[1]!);
    if (!n || !/^their owners shuffle those cards into their libraries$/i.test(suivante(c))) return null;
    absorber(c);
    return [{ type: "melangerDesCimetieres", nombre: n }];
  },
  (s, c) => {
    const m = /^reveal up to (\w+) nonland cards from your hand$/i.exec(s);
    const n = m && nombre(m[1]!);
    if (!n || !/^for each of those cards that has the same mana value as another card revealed this way, create a treasure token$/i.test(suivante(c))) return null;
    absorber(c);
    return [{ type: "tresorsMemeValeur", max: n }];
  },
  (s) => {
    const m = /^(?:then )?you may reveal an? (.+?) card from your hand$/i.exec(s);
    const filtre = m && parsePermanentFilter(m[1]!);
    return filtre ? [{ type: "peutReveler", filtre }] : null;
  },
  // One Ring to Rule Them All : « each player mills cards equal to your Ring-bearer's power ».
  (s) =>
    /^(?:then )?each player mills cards equal to your ring-bearer's power$/i.test(s)
      ? [{ type: "mill", who: "all", count: { q: { greatest: "power", filter: { types: ["creature"], notTypes: [], ringBearer: true, controller: "you" } } } }]
      : null,
  (s, c) => {
    const m = /^you gain (\w+) life for each foretold card you own in exile$/i.exec(s);
    const n = m && nombre(m[1]!);
    void c;
    return n ? [{ type: "life", who: "you", amount: { q: { count: { kind: "presagees" } }, times: n } }] : null;
  },
  // ——— Jetons ———
  (s, c) => {
    if (!/^choose any number of artifact tokens and\/or creature tokens you control with different names$/i.test(s) || !/^for each of them, create a token that's a copy of it$/i.test(suivante(c))) return null;
    absorber(c);
    return [{ type: "copierJetonsDifferents" }];
  },
  (s) => {
    const m = /^if it's a saga, put up to (\w+) lore counters on it$/i.exec(s);
    const n = m && nombre(m[1]!);
    return n ? [{ type: "savoirSurJeton", max: n }] : null;
  },
  (s) => {
    // Pas le Rocher de Toggo : sa capacité donnée sacrifie l'Équipement qui la donne (coût non géré, comme Blazing Torch).
    const m = /^create a colorless Equipment artifact token named (.+?) with "([^"']+)" and (equip \{[^}]+\})$/i.exec(s);
    return m ? [{ type: "customArtifactToken", name: m[1]!, count: 1, subtype: "Equipment", text: `${m[2]!.replace(/\.?$/, ".")}\n${cap(m[3]!)}` }] : null;
  },
  (s, c) => {
    if (!/^choose target opponent$/i.test(s)) return null;
    const m = /^if they control fewer (\w+)s than you, create a number of (.+? creature tokens .+?) equal to the difference$/i.exec(suivante(c));
    const filtre = m && parsePermanentFilter(m[1]!);
    const token = m && parseToken(m[2]!.replace(/ tokens /i, " token "));
    if (!filtre || !token) return null;
    absorber(c);
    return [{ type: "jetonsDeLaDifference", target: c.target(playerTarget("target opponent")), filtre, token }];
  },
  (s) => {
    const m = /^(?:incubate|~ incubates) (\d+) (\w+) times$/i.exec(s);
    const n = m && nombre(m[2]!);
    return n ? [{ type: "incubate", counters: parseInt(m[1]!, 10), times: n }] : null;
  },
  (s) => (/^(?:then )?transform all Incubator tokens you control$/i.test(s) ? [{ type: "transformerTous", filtre: { types: [], notTypes: [], subtype: "Incubator", controller: "you" } }] : null),
  // ——— Permanents ———
  (s) => {
    const m = /^destroy all (other )?permanents except for artifacts, lands, and ([A-Z][a-z]+)s$/.exec(s.replace(/^D/, "d"));
    return m ? [{ type: "destroyAll", filter: { types: [], notTypes: ["artifact", "land"], notSubtype: m[2]! }, ...(m[1] ? { exceptSelf: true } : {}) }] : null;
  },
  (s, c) => {
    const m = /^tap all (.+?)s target opponent controls$/i.exec(s);
    const filter = m && parsePermanentFilter(m[1]!);
    if (!filter) return null;
    const player = c.target(playerTarget("target opponent"));
    if (/^(?:they|those (?:permanents|creatures)) don't untap during their controller's next untap step$/i.test(suivante(c))) {
      absorber(c);
      return [{ type: "tapAll", filter, player }, { type: "noUntap", on: { filter, player } }];
    }
    return [{ type: "tapAll", filter, player }];
  },
  (s, c) => {
    const m = /^exile a creature with the greatest (power|toughness) among creatures (target (?:opponent|player)) controls$/i.exec(s);
    return m ? [{ type: "detruireExtreme", filter: { types: ["creature"], notTypes: [] }, stat: m[1]!.toLowerCase() as "power" | "toughness", exil: true, joueur: c.target(playerTarget(m[2]!)) }] : null;
  },
  (s, c) => {
    const m = /^~ deals (\d+) damage to target opponent and each creature (?:they control|that player controls)$/i.exec(s);
    if (!m) return null;
    const target = c.target(playerTarget("target opponent"));
    // 120.3 : un seul événement de blessures ; le joueur et les créatures sont touchés l'un après l'autre sans que rien ne s'intercale.
    return [{ type: "damage", target, amount: parseInt(m[1]!, 10) }, { type: "damageCreaturesOf", target, amount: parseInt(m[1]!, 10) }];
  },
  (s, c) => {
    const m = /^each (creature with power \d+ or greater) you control deals damage equal to its power to (up to one )?target (creature or planeswalker)$/i.exec(s);
    const filtre = m && parsePermanentFilter(m[1]!);
    const cible = m && parsePermanentFilter(m[3]!);
    return filtre && cible ? [{ type: "chacuneMord", filtre: { ...filtre, controller: "you" }, target: c.target({ label: permanentLabel(cible), permanent: cible, ...(m[2] ? { upTo: true } : {}) }) }] : null;
  },
  (s, c) => {
    const m = /^any number of target (.+? creature)s you control have base power and toughness (\d+)\/(\d+)$/i.exec(s);
    const filtre = m && parsePermanentFilter(`${m[1]!} you control`);
    return m && filtre ? [{ type: "devientEnPlus", forme: { base: { power: parseInt(m[2]!, 10), toughness: parseInt(m[3]!, 10) } }, target: c.target({ label: permanentLabel(filtre), permanent: filtre, anyNumber: true, distinct: true }), each: true, duration: "forever" }] : null;
  },
  // Old Fat Spider Can't See Me : la prévention dure tant que la Saga reste là (611.2b).
  (s, c) => {
    const m = /^prevent all damage that would be dealt by (up to one )?target (creature) for as long as ~ remains on the battlefield$/i.exec(s);
    const filtre = m && parsePermanentFilter(m[2]!);
    return filtre ? [{ type: "preventDamage", by: { target: c.target({ label: permanentLabel(filtre), permanent: filtre, ...(m[1] ? { upTo: true } : {}) }) }, tantQue: ["battlefield"] }] : null;
  },
  (s, c) => {
    const m = /^assimilate target (.+)$/i.exec(s);
    const filtre = m && parsePermanentFilter(m[1]!);
    return filtre ? [{ type: "assimiler", target: c.target({ label: permanentLabel(filtre), permanent: filtre }) }] : null;
  },
  (s, c) => {
    const m = /^gain control of (up to (\w+) target creatures) with total mana value (\d+) or less for as long as ~ remains on the battlefield$/i.exec(s);
    const max = m?.[2] ? nombre(m[2]) : undefined;
    const filtre = parsePermanentFilter("creature")!;
    return m && max ? [{ type: "takeControl", target: c.target({ label: permanentLabel(filtre), permanent: filtre, distinct: true, anyNumber: true, max, maxTotalManaValue: parseInt(m[3]!, 10) }), each: true, duration: "forever", tantQue: ["battlefield"] }] : null;
  },
  (s, c) => {
    const m = /^at the beginning of the next combat this turn, (gain control of) that creature until end of turn$/i.exec(s);
    const target = c.result.targets.length - 1;
    if (!m || !c.result.targets[target]?.permanent || !/^untap it$/i.test(suivante(c)) || !/^it gains haste until end of turn$/i.test(suivante(c, 2))) return null;
    absorber(c, 2);
    return [{ type: "auProchainCombat", target, texte: "gain control of ~ until end of turn. Untap it. It gains haste until end of turn." }];
  },
  (s, c) => {
    const m = /^(?:then )?that creature fights up to one other target creature$/i.exec(s);
    const a = c.result.targets.length - 1;
    const filtre = parsePermanentFilter("creature")!;
    if (!m || !c.result.targets[a]?.permanent) return null;
    c.result.targets[a]!.distinct = true;
    return [{ type: "fight", a, b: c.target({ label: permanentLabel(filtre), permanent: filtre, upTo: true, distinct: true }) }];
  },
  // Vault 101: Birthday Party : la carte vient d'être posée par `deplacerCarte`.
  (s, c) => (/^if an equipment is put onto the battlefield this way, you may attach it to a creature you control$/i.test(s) && c.result.effects.at(-1)?.type === "deplacerCarte" ? [{ type: "attacherArrive" }] : null),
  (s) => {
    const m = /^you may put (an? .+?) card from your hand or graveyard onto the battlefield$/i.exec(s);
    const filter = m && filtreOu(m[1]!.replace(/^an? /i, ""));
    return filter ? [{ type: "deplacerCarte", zones: ["hand", "graveyard"], filter, to: "battlefield", facultatif: true }] : null;
  },
  (s, c) => {
    const m = /^you may exile an? ([^,.]+?) you control and an? ([^,.]+?) you control$/i.exec(s);
    const filtres = m ? [m[1]!, m[2]!].map((t) => parsePermanentFilter(`${t} you control`)) : [];
    return m && filtres.every((f): f is PermanentFilter => !!f) && /^if you do, /i.test(suivante(c)) ? [{ type: "peutExilerEnsemble", filtres: filtres as PermanentFilter[] }] : null;
  },
  // La suite d'un de ces choix : « If you do, … » (les suites plus précises sont déjà lues ailleurs).
  (s, c) => {
    const m = /^if you do, (.+)$/i.exec(s);
    const avant = [...c.result.effects].reverse().find((e) => e.ifPaid !== true);
    if (!m || !avant || !(avant.type === "peutExilerEnsemble" || (avant.type === "mayPayCost" && !avant.who) || (avant.type === "discardChoose" && avant.optional))) return null;
    // « exile the top two cards of your library. You may play them until … » : la permission va avec l'exil.
    const permission = /^(?:you may play (?:them|those cards|it|that card)|until [^,]+, you may play) ?/i.test(suivante(c)) ? suivante(c) : "";
    const melange = !permission && /^shuffle$/i.test(suivante(c)) ? ", then shuffle" : "";
    const lu = parseSpellEffects(`${cap(m[1]!)}${permission ? `. ${permission}` : melange}.`, "~");
    if (!complet(lu) || lu.targets.length > 0) return null;
    if (permission || melange) absorber(c);
    return lu.effects.map((e) => ({ ...e, ifPaid: true as const }));
  },
  // ——— Ce tour ———
  (s) => {
    const m = /^the next (white|blue|black|red|green) or (white|blue|black|red|green) (creature|artifact|enchantment|instant|sorcery) spell you cast this turn can be cast without paying its mana cost$/i.exec(s);
    return m ? [{ type: "prochainSortGratuit", colors: [m[1]!, m[2]!].map((k) => COULEURS[k.toLowerCase()]!), sorte: m[3]!.toLowerCase() }] : null;
  },
  (s) => (/^you may activate the loyalty abilities of planeswalkers you control twice this turn rather than only once$/i.test(s) ? [{ type: "loyauteDouble" }] : null),
];

const COULEURS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };

/** « Aura or Equipment » : l'un ou l'autre. */
function filtreOu(texte: string): PermanentFilter | null {
  const parts = texte.split(/ or /i).map((t) => parsePermanentFilter(t));
  if (!parts.every((f): f is PermanentFilter => !!f)) return null;
  return parts.length === 1 ? parts[0]! : { types: [], notTypes: [], anyOf: parts };
}

export const lireChapitres: Lecteur = (c) => {
  if (/•/.test(c.s)) return false;
  for (const regle of PHRASES) {
    const cibles = c.result.targets.length;
    const effets = regle(c.s, c);
    if (effets) {
      c.result.effects.push(...effets);
      return true;
    }
    c.result.targets.length = cibles;
  }
  return false;
};

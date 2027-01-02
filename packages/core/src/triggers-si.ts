/**
 * Relecture d'une capacité déclenchée que les motifs de `parsePermanentAbilities` ne lisent pas, en trois briques :
 *   - la condition d'intervention « Whenever X, **if Y**, Z » (603.4) : Y est vérifié au déclenchement puis à la résolution ;
 *   - la circonstance « Whenever X **while Y**, Z » : elle fait partie de l'événement, donc vérifiée au déclenchement seulement (603.2) ;
 *   - deux événements pour un même effet : « Whenever ~ enters **or** deals combat damage to a player, Z », « When ~ enters **and when** you sacrifice it, Z ».
 * Dans chaque cas, la ligne est relue sans Y (ou une fois par événement) par le même lecteur, puis Y est ajouté aux déclencheurs obtenus (`TriggeredAbility.si`).
 * Rien n'est changé pour une ligne déjà lue.
 */
import { matchesPermanent, nomActuel } from "./effects-match.js";
import { memeNomQue, nomsDeCarte } from "./statics-noms.js";
import { parsePermanentFilterText } from "./effects.js";
import { areTeammates } from "./modes.js";
import { creatureStats } from "./combat.js";
import { reecrireLigneAttaque } from "./lecteurs/attaque.js";
import { reecrireLigneCombat } from "./lecteurs/blessures-de-combat.js";
import { reecrireLigneLancement } from "./lecteurs/lancement.js";
import { reecrireLigneMort } from "./lecteurs/morts.js";
import { reecrireLigneRare } from "./lecteurs/evenements-rares.js";
import { conditionSurObjet, reecrireLigneArrivee } from "./lecteurs/arrivee.js";
import { reecrireLigneEntretien } from "./lecteurs/entretien.js";
import { parseStaticCondition, staticConditionHolds, type StaticCondition } from "./statics.js";
import { lastKnownMatches } from "./trigger-pieces.js";
import type { PermanentFilter } from "./effects-types.js";
import { CARD_TYPE_WORDS, castFilterMatches, parseCastFilter, type PermanentAbilities, type TriggeredAbility } from "./triggers-lancer.js";
import { parseTriggerConditions } from "./triggers-lecture-conditions.js";
import type { CastFilter, TriggerCondition, TriggerEvent } from "./triggers-types.js";
import type { CardInstance, CardInstanceId, GameState, LastKnown, PlayerId } from "./types.js";

/** Une condition d'un déclencheur : de qui ou de quoi elle parle, et ce qu'elle demande. */
export type SiDeclencheur = (
  /** L'état de la partie vu par le contrôleur : « if an opponent lost life this turn ». */
  | { de: "etat"; cond: StaticCondition }
  /** Le joueur de l'événement, le joueur attaqué, un membre de votre équipe : la condition est lue avec « you », puis évaluée pour ce joueur. */
  | { de: "joueur" | "defenseur" | "equipe"; cond: StaticCondition }
  /** L'objet de l'événement (sa dernière information connue s'il est parti, 603.10a) : « if it was a Human », « if its power was 3 or greater ». */
  | { de: "objet"; filtre: PermanentFilter; non?: true; /** Sigil Captain : un état qui peut changer, revérifié à la résolution (603.4) tant que l'objet est là. */ revoir?: true }
  /** Mongrel Pack : « when ~ dies during combat » (506.1) : pendant la phase de combat. */
  | { de: "combat" }
  /** Thijarian Witness : « if it was attacking or blocking alone » (506.5, dernière information connue). */
  | { de: "seulAuCombat" }
  /** Firkraag : « if that creature had to attack this combat » (508.1d : au moins une obligation d'attaquer à la déclaration des attaquants). */
  | { de: "devaitAttaquer" }
  /** Zuberas : « if 4 or more damage was dealt to it this turn » ; Wave of Rats : « if it dealt combat damage to a player this turn » (l'objet de l'événement, avant de partir). */
  | { de: "blessuresRecues"; min: number }
  | { de: "aBlesseUnJoueur" }
  /** Urza's Miter : « if it wasn't sacrificed » ; Taeko : « leaves the battlefield, if it didn't die » (700.4). */
  | { de: "pasSacrifie" | "pasMort" }
  /** Dawn Evangel : « if an Aura you controlled was attached to it ». */
  | { de: "monAuraAttachee" }
  /** Gandalf, Galadriel, Faramir : « Whenever the Ring tempts you, if you chose a creature other than ~ as your Ring-bearer » (701.54). */
  | { de: "autrePorteur" }
  /** Verity Circle, Rhoda : « becomes tapped, if it isn't being declared as an attacker » (508.1f). */
  | { de: "pasEnAttaquant" }
  /** « if it was equipped », « if it had no time counters on it » (la créature qui part). */
  | { de: "attache"; type: "Aura" | "Equipment" }
  | { de: "sansMarqueur"; marqueur?: string; /** Donatello : « if it had counters on it ». */ non?: true }
  /** Éminence (207.2c, 113.6b) : « if ~ is in the command zone or on the battlefield » ; la capacité fonctionne aussi depuis la zone de commandement. */
  | { de: "zone"; zones: ("command" | "battlefield")[] }
  /** Suppressor Skyguard : « if that player has another opponent who isn't being attacked » (508.1b : un planeswalker ou une bataille attaqués ne comptent pas). */
  | { de: "adversaireNonAttaque" }
  /** O-Kagachi : « that player attacked you during their last turn » (`attaquesDernierTour`). */
  | { de: "joueurAttaqueDernierTour" }
  /** Sword Coast Sailor : « Whenever this creature attacks a player, if no opponent has more life than that player, … » : aucun adversaire du contrôleur n'a plus de PV que le joueur attaqué. */
  | { de: "attaqueLePlusHaut"; /** Scourge of the Throne : « the player with the most life or tied for most life » : parmi tous les joueurs. */ tous?: true }
  /** Breena : « if that opponent has more life than another of your opponents ». */
  | { de: "plusDeVieQuUnAutre" }
  /** Adrestia : « if an Assassin crewed it this turn » (la source). */
  | { de: "pilotee"; filtre: PermanentFilter }
  /** « if it has greater power or toughness than ~ », « if that creature's power is greater than ~'s ». */
  | { de: "plusFort"; endurance?: true }
  /** Comment l'objet de l'événement a été lancé : « if you cast it from your hand », « if it wasn't cast », « if at least four mana was spent to cast it », « if that spell was kicked ». */
  | { de: "lance"; pasLance?: true; /** « if it was cast » (par n'importe qui), « if you cast it ». */ lance?: "quelconque" | "toi"; /** Codespell Cleric : « it was the second spell you cast this turn ». */ rang?: number; /** Breathless Knight : arrivé d'un cimetière, ou lancé par toi d'un cimetière. */ dUnCimetiere?: true; pasDeLaMain?: true; deLaMain?: boolean; /** Arrivé de ton cimetière, ou lancé par toi depuis ton cimetière. */ duCimetiere?: true; minMana?: number; minMemeCouleur?: number; sansCouleur?: true; kicke?: true; /** Ink-Treader Nephilim : « if that spell targets only ~ ». */ cibleSoiSeul?: true; /** Alania : « if it's the first instant spell, the first sorcery spell, or the first Otter spell other than ~ you've cast this turn ». */ premier?: { filtre: CastFilter; saufSoi?: true }[] }
  /** Historian's Wisdom : l'hôte de la source est une créature, et aucune créature n'a plus de force. */
  | { de: "hotePlusFort" }
  /** Tunnel Ignus : « if that player had another land enter the battlefield under their control this turn ». */
  | { de: "autreTerrain" }
  /** Kodama : « if it wasn't put onto the battlefield with this ability ». */
  | { de: "pasPoseParElle" }
  /** Portal Mage : « enters during the declare attackers step ». */
  | { de: "etape"; etape: string }
  /** Cemetery Protector : « if it shares a card type with the exiled card » (la carte jouée ou le sort lancé, et une carte exilée par la source, 607.2a). */
  | { de: "typeDeLExilee" }
  /** Spellweaver Helix : « if it has the same name as one of the cards exiled with ~ » (201.2, 607.2a). */
  | { de: "nomDUneExilee" }
  /** Ochre Jelly : « if it had two or more +1/+1 counters on it » (dernière information connue, 603.10a). */
  | { de: "marqueursAuMoins"; marqueur: string; min: number }
  /** Thousand-Faced Shadow : « enters from your hand » : mise sur le champ de bataille depuis ta main, pas lancée (110.2a). */
  | { de: "depuisTaMain" }
  /** Obscura Ascendancy : « if its mana value is equal to 1 plus the number of soul counters on ~ ». */
  | { de: "valeurSelonMarqueurs"; marqueur: string; plus: number }
  /** Comment la capacité de l'événement a été activée : « if life was paid to activate it » (Verrak), « if one or more permanents were sacrificed to activate it » (Ashnod). */
  | { de: "activee"; vie?: true; sacrifie?: true }
) & { /** « while » : vérifiée au déclenchement seulement. */ seulementAuDeclenchement?: true };

type Lire = (text: string) => PermanentAbilities;

/** Événements dont l'objet (`cardId`) est un permanent encore en jeu. */
const OBJET_EN_JEU = new Set<TriggerCondition["on"]>(["combatDamage", "combat"]);
const NOMBRES: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/** Relit la ligne `tilde` ; `null` si elle reste non lue. */
export function relireDeclencheur(tilde: string, lire: Lire): TriggeredAbility[] | null {
  const m = /^(When|Whenever|At) (.+)$/s.exec(tilde);
  if (!m) return null;
  const reecrite = reecrireLigneRare(reecrireLigneMort(reecrireLigneArrivee(reecrireLigneLancement(reecrireLigneCombat(reecrireLigneAttaque(reecrireLigneEntretien(tilde)))))));
  if (reecrite !== tilde) return lireLigne(reecrite, lire);
  const mot = m[1]!;
  const suite = m[2]!;
  // Ran and Shaw : « When Ran and Shaw enter, if you cast them … » : un nom au pluriel, un seul objet.
  if (/^~ enter, /.test(suite)) return lireLigne(`${mot} ${suite.replace(/^~ enter, /, "~ enters, ").replace(/, except it's not legendary\b/, ", except it isn't legendary")}`, lire);
  // Ran and Shaw : « if you cast them and there are three or more Dragon and/or Lesson cards in your graveyard » : la seconde moitié a son propre lecteur.
  const lancee = /^~ enters, if you cast (?:it|them) and (there are \w+ or more \w+ and\/or \w+ cards in your graveyard, .+)$/s.exec(suite);
  if (lancee) return lireLigne(`${mot} ~ enters, if ${lancee[1]!}`, lire)?.map((t) => ({ ...t, si: [...(t.si ?? []), { de: "lance", lance: "toi" }] })) ?? null;
  // Thousand-Faced Shadow.
  const main = /^~ enters from your hand, (.+)$/s.exec(suite);
  if (main) return lireLigne(`${mot} ~ enters, ${main[1]!}`, lire)?.map((t) => ({ ...t, si: [...(t.si ?? []), { de: "depuisTaMain" }] })) ?? null;
  // Anje Falkenrath : « Whenever you discard a card, if it has madness, … » : une qualité imprimée de la carte défaussée, la même au déclenchement et à la résolution.
  const motCle = /^((?:you|an opponent|a player) discards? a card), if it has (madness|flashback|cycling|disturb), (.+)$/is.exec(suite);
  if (motCle) return lireLigne(`${mot} ${motCle[1]!} with ${motCle[2]!}, ${motCle[3]!}`, lire);
  // Mary Read and Anne Bonny : « Whenever you discard an Island, Pirate, or Vehicle card » : une énumération, dont la virgule ne finit pas l'événement.
  const liste = /^((?:you|an opponent|a player) discards? an? )([A-Z][a-z]+), ([A-Z][a-z]+), or ([A-Z][a-z]+ card, .+)$/s.exec(suite);
  if (liste) return lireLigne(`${mot} ${liste[1]!}${liste[2]!} or ${liste[3]!} or ${liste[4]!}`, lire);
  return relireSi(mot, suite, lire) ?? relireTantQue(mot, suite, lire) ?? relireDeuxEvenements(mot, suite, lire) ?? relireListeEvenements(mot, suite, lire);
}

/** Les déclencheurs d'une ligne, si elle ne contient que cela et que tout est lu. */
function lireLigne(text: string, lire: Lire): TriggeredAbility[] | null {
  const r = lire(text);
  if (r.triggers.length === 0 || r.unknown.length > 0 || r.activated.length > 0 || r.statics.length > 0) return null;
  return r.triggers.every((t) => t.effects.unknown.length === 0) ? r.triggers : null;
}

const virgules = (s: string): number[] => [...s.matchAll(/, /g)].map((x) => x.index);

function relireSi(mot: string, suite: string, lire: Lire): TriggeredAbility[] | null {
  const debut = suite.indexOf(", if ");
  if (debut < 0) return null;
  const evenement = suite.slice(0, debut);
  // La condition est celle de l'événement, pas d'une phrase suivante de l'effet.
  if (/[."]/.test(evenement)) return null;
  const conditions = parseTriggerConditions(evenement);
  const reste = suite.slice(debut + 5);
  for (const v of virgules(reste)) {
    // Skyclave Shade : « this card is in your graveyard » est porté par la capacité (`fromGraveyard`, via son effet) ; reste le moment.
    const si = reste.slice(0, v).replace(/^(?:this card|~) is in your graveyard and /i, "");
    if (/[."]/.test(si)) return null;
    let corps = sujetDeLaCondition(evenement, si, reste.slice(v + 2));
    if (corps !== null) corps = autantQueLaCondition(si, corps);
    if (corps === null || renvoieALaCondition(si, corps)) continue;
    // Lifeline : « return the first card » : celle de l'événement.
    corps = corps.replace(/\bthe first card\b/i, "that card");
    // Nether Spirit : la condition dit que la carte est au cimetière ; « return ~ to the battlefield » part de là.
    if (/^~ is the only creature card in your graveyard$/i.test(si)) corps = corps.replace(/\breturn ~ to the battlefield\b/i, "return ~ from your graveyard to the battlefield");
    const lues = conditions ? conditions.map((c) => lireSi(si, evenement, c)) : null;
    if (!lues || lues.some((x) => !x)) continue;
    const triggers = lireLigne(`${mot} ${evenement}, ${corps}`, lire);
    if (triggers && triggers.length === lues.length) return triggers.map((t, i) => ({ ...t, si: [...(t.si ?? []), ...lues[i]!] }));
  }
  return null;
}

/**
 * « When ~ enters, if enchanted creature is a Wolf, untap **that creature** », « Whenever you cast a noncreature spell, if ~ isn't a creature, put two charge counters on **it** » :
 * le pronom de l'effet reprend le sujet de la condition, à nommer avant de l'ôter. `null` si le pronom reste ambigu.
 */
function sujetDeLaCondition(evenement: string, si: string, corps: string): string | null {
  // Éminence (Inalla) : la condition ne dit que la zone de la source ; « exile it » parle du jeton créé.
  if (/^~ is (?:in the command zone|on the battlefield or in the command zone)\b/i.test(si)) return corps;
  const sujet = /^(~|(?:enchanted|equipped) (?:creature|permanent|land|artifact)|fortified land)(?='s | )/i.exec(si)?.[1] ?? (/^the beginning /.test(evenement) && /(?:^| )~(?='s | )/.test(si) ? "~" : undefined);
  if (sujet === "~") corps = corps.replace(/^(?:he|she) (?=gets |gains |becomes )/i, "~ ").replace(/^(?:he|she|it) phases out\b/i, "~ phases out").replace(/^its owner shuffles it into their library\b/i, "~'s owner shuffles ~ into their library").replace(/^it deals (?=[^.]+$|[^.]+\.$)/i, "~ deals ").replace(/ unless it came under your control this turn\b/i, " unless ~ came under your control this turn");
  if (!sujet || evenement.toLowerCase().startsWith(sujet.toLowerCase())) return corps;
  const pronom = /\b(?:it|that (?:creature|permanent|land|artifact))\b(?!'s)/i;
  if (!pronom.test(corps)) return corps;
  // Fractal Tender : « create a 0/0 … token and put three +1/+1 counters on it » : le jeton, pas la source.
  if (/\bcreates? [^.]*\btokens?\b/i.test(corps.slice(0, corps.search(pronom)))) return corps;
  corps = corps.replace(/^it becomes\b/i, `${sujet} becomes`);
  const nomme = corps.replace(/\b((?:un)?tap|return|sacrifice|destroy|exile|transform|counters? on) (?:it|that (?:creature|permanent|land|artifact))\b/gi, `$1 ${sujet}`).replace(/\bequal to its (power|toughness)\b/gi, `equal to ${sujet}'s $1`);
  return pronom.test(nomme) ? null : nomme;
}

/** Les conditions dont « that much », « that many » reprend le nombre, et ce nombre tel que les effets le lisent. */
const NOMBRE_DE_LA_CONDITION: [RegExp, string][] = [
  [/^you sacrificed one or more permanents this turn$/i, "the number of permanents you've sacrificed this turn"],
  [/^one or more creatures died this turn$/i, "the number of creatures that died this turn"],
  [/^you(?:'ve)? gained life this turn$/i, "the amount of life you gained this turn"],
];

/** Sawblade Skinripper : « if you sacrificed one or more permanents this turn, ~ deals that much damage to any target » : le nombre est dit en toutes lettres. */
function autantQueLaCondition(si: string, corps: string): string {
  const nombre = NOMBRE_DE_LA_CONDITION.find(([re]) => re.test(si))?.[1];
  if (!nombre || !/\bthat (?:many|much)\b/i.test(corps)) return corps;
  return corps
    .replace(/^(~ deals) that much (damage to [^.,]+)(?=\.?$)/i, `$1 $2 equal to ${nombre}`)
    .replace(/\b(you gain) that much life\b/i, `$1 life equal to ${nombre}`)
    .replace(/\band distribute that many (\S+ counters among [^.,]+)/i, `. Distribute X $1, where X is ${nombre}`)
    .replace(/ \. /g, ". ");
}

/** L'effet parle d'un joueur, d'un objet ou d'un nombre introduits par la condition : sans elle, il serait lu de travers. */
function renvoieALaCondition(si: string, corps: string): boolean {
  // Verrak : « if life was paid to activate it, you may pay that much life again » : la quantité est celle de l'événement (`eventAmount`).
  // Ochre Jelly : « half that many +1/+1 counters » : compté sur la créature morte (`scissionPlusTard`).
  if (/^it had two or more \+1\/\+1 counters on it$/i.test(si) && /\bwith half that many \+1\/\+1 counters on it\b/i.test(corps)) return false;
  if (/^life was paid to activate it$/i.test(si) && /^you may pay that much life again\./i.test(corps)) return false;
  if (/\b(?:that (?:many|much)|the difference)\b/i.test(corps)) return true;
  if (/\b(?:a player|an opponent|another player)\b/i.test(si) && /\b(?:that player|that opponent|they|their)\b/i.test(corps)) return true;
  // « if you control an Equipment, attach it » : « it » serait l'objet de la condition ; « that creature », « those creatures » de même.
  // Might Makes Right : « gain control of target creature … Untap that creature » : la cible, pas l'objet de la condition.
  if (/^[^"]*?\btarget (?:creature|permanent|artifact|land)\b/i.test(corps.split(/\b(?:that (?:creature|permanent|artifact|land|card)|those)\b/i)[0]!)) return false;
  // Elanor Gardner : « search your library for a basic land card, put that card … » : la carte cherchée.
  if (/^(?:you may )?search your library for an? [^"]*?\bcard, [^"]*?\bthat card\b/i.test(corps)) return false;
  return /^you (?:control|sacrificed)\b/i.test(si) && /\bthat (?:creature|permanent|artifact|land|card)\b|\bthose\b/i.test(corps);
}

function relireTantQue(mot: string, suite: string, lire: Lire): TriggeredAbility[] | null {
  const i = suite.indexOf(" while ");
  if (i < 0) return null;
  const evenement = suite.slice(0, i);
  if (/[,."]/.test(evenement)) return null;
  const reste = suite.slice(i + 7);
  const conditions = parseTriggerConditions(evenement);
  if (!conditions) return null;
  for (const v of virgules(reste)) {
    const etat = reste.slice(0, v);
    if (/[."]/.test(etat)) return null;
    const lues = conditions.map((c) => lireSi(etat, evenement, c));
    if (lues.some((x) => !x)) continue;
    const triggers = lireLigne(`${mot} ${evenement}, ${reste.slice(v + 2)}`, lire);
    if (triggers && triggers.length === lues.length) return triggers.map((t, k) => ({ ...t, si: [...(t.si ?? []), ...lues[k]!.map((s) => ({ ...s, seulementAuDeclenchement: true as const }))] }));
  }
  return null;
}

/** Le sujet d'un événement, à reprendre devant le second verbe. */
const SUJET = /^(~ or another [^,]*?you control|~ or another (?:nontoken )?[a-z]+(?= (?:enters|dies)\b)|~|equipped creature|enchanted (?:creature|permanent|land|artifact)|(?:another|an?|one or more) [^,]*?you control|you|an opponent|a player) (?=[a-z])/i;

function relireDeuxEvenements(mot: string, suite: string, lire: Lire): TriggeredAbility[] | null {
  for (const v of virgules(suite).slice(0, 2)) {
    const evenement = suite.slice(0, v);
    if (/[."]/.test(evenement)) return null;
    const corps = suite.slice(v + 2);
    const et = /^(.+?) and (when|whenever|at) (.+)$/i.exec(evenement);
    if (et) {
      // Carrot Cake : « When ~ enters and when you sacrifice it » : « it » est la source.
      const second = /^~ /.test(et[1]!) ? et[3]!.replace(/^it\b/, "~").replace(/\bit$/, "~") : et[3]!;
      const deux = lireDeux(`${mot} ${et[1]}, ${corps}`, `${et[2]![0]!.toUpperCase()}${et[2]!.slice(1)} ${second}, ${corps}`, lire);
      if (deux) return deux;
      continue;
    }
    for (let i = evenement.indexOf(" or "); i >= 0; i = evenement.indexOf(" or ", i + 1)) {
      const a = evenement.slice(0, i);
      const b = evenement.slice(i + 4);
      const sujet = SUJET.exec(a)?.[1];
      // Même sujet, deux verbes : « ~ enters or deals combat damage to a player ».
      const essais: [string, string][] = sujet ? [[a, `${sujet} ${b}`]] : [];
      // Deux événements complets : « you cast … or a creature you control enters ».
      essais.push([a, b]);
      // Deux sujets, un même verbe : « ~ or equipped creature deals combat damage to a player », « a Samurai or Warrior you control attacks alone ».
      const sujetB = /^(equipped creature|enchanted creature|a commander you control) (.+)$/i.exec(b);
      if (sujetB && /^~$/.test(a)) essais.push([`~ ${sujetB[2]}`, b]);
      const types = /^an? ([A-Z][a-z]+)$/.exec(a);
      const typeB = /^([A-Z][a-z]+)( you control .+)$/.exec(b);
      if (types && typeB) essais.push([`${a}${typeB[2]}`, `a ${b}`]);
      for (const [x, y] of essais) {
        const cx = parseTriggerConditions(x);
        const cy = parseTriggerConditions(y);
        if (!cx || !cy) continue;
        const deux = lireDeux(`${mot} ${x}, ${corps}`, `${mot} ${y}, ${corps}`, lire);
        if (deux) return deux;
      }
    }
  }
  return null;
}

/** Syr Konrad : « Whenever another creature dies, or a creature card …, or a creature card …, ~ deals 1 damage … » : chaque événement est lu seul, pour une même capacité. */
function relireListeEvenements(mot: string, suite: string, lire: Lire): TriggeredAbility[] | null {
  const m = /^([^,."]+), or ([^,."]+), or ([^,."]+), (.+)$/s.exec(suite);
  if (!m) return null;
  const lus = [m[1]!, m[2]!, m[3]!].map((e) => lireLigne(`${mot} ${e}, ${m[4]!}`, lire));
  if (lus.some((x) => x?.length !== 1 || x[0]!.oncePerTurn || x[0]!.onceIfDone || x[0]!.fromGraveyard || x[0]!.exiledOnly)) return null;
  return lus.flatMap((x) => x!).map((t) => ({ ...t, variante: true as const }));
}

/** Une capacité, deux événements : `variante` marque les deux lectures (603.2c : un événement qui correspond aux deux ne la déclenche qu'une fois). */
function lireDeux(a: string, b: string, lire: Lire): TriggeredAbility[] | null {
  const x = lireLigne(a, lire);
  const y = x && lireLigne(b, lire);
  if (!x || !y || x.length !== 1 || y.length !== 1) return null;
  // « only once each turn » : la limite porte sur la capacité, pas sur chaque événement.
  if ([...x, ...y].some((t) => t.oncePerTurn || t.onceIfDone || t.fromGraveyard || t.exiledOnly)) return null;
  return [...x, ...y].map((t) => ({ ...t, variante: true as const }));
}

// ---------------------------------------------------------------------------------------------
// Lecture d'une condition

/** Événements qui portent un joueur (« that player », « they »). */
const AVEC_JOUEUR = new Set(["step", "draw", "cast", "discarded", "combatDamage", "lifeGain", "lifeLoss", "landPlayed"]);
const PARTI = new Set(["dies", "leaves"]);
const enVous = (t: string): string =>
  t
    .replace(/^(?:that player|they|defending player) (?:has|have)\b/i, "you have")
    .replace(/^(?:that player|they|defending player) (?:controls?)\b/i, "you control")
    .replace(/^(?:that player|they|defending player) (?:is|are)\b/i, "you are")
    .replace(/^(?:that player|they|defending player) /i, "you ")
    .replace(/\btheir (hand|graveyard|library)\b/gi, "your $1");

/** La condition que le corps d'un déclencheur garde en tête, à vérifier aussi au déclenchement (603.4) ; rien si elle n'est pas lue. */
export function siDeTete(si: string | undefined, evenement: string, c: TriggerCondition): { si?: SiDeclencheur[] } {
  if (!si) return {};
  const lues = lireSi(si, evenement, c);
  return lues ? { si: lues } : {};
}

/** Les conditions des capacités d'arrivée : comment l'objet est arrivé, ce qu'il est, l'hôte de la source. */
function lireSiArrivee(t: string, evenement: string, c: TriggerCondition): SiDeclencheur[] | null {
  const soi = /^~ /.test(evenement);
  let m: RegExpExecArray | null;
  if (PARTI.has(c.on) && !soi && /^that creature's power is greater than ~'s$/i.test(t)) return [{ de: "plusFort" }];
  if (c.on !== "enters") return null;
  if (/^(?:it was|they were) cast$/i.test(t)) return [{ de: "lance", lance: "quelconque" }];
  if (/^you cast (?:it|him|her|them)$/i.test(t)) return [{ de: "lance", lance: "toi" }];
  if ((m = /^it was the (second|third) spell you cast this turn$/i.exec(t))) return [{ de: "lance", lance: "toi", rang: /^second$/i.test(m[1]!) ? 2 : 3 }];
  if (/^(?:it|that creature) entered from a graveyard or you cast it from a graveyard$|^they entered or were cast from a graveyard$/i.test(t)) return [{ de: "lance", dUnCimetiere: true }];
  if (/^it wasn't put onto the battlefield with this ability$/i.test(t)) return [{ de: "pasPoseParElle" }];
  if (/^that player had another land enter the battlefield under their control this turn$/i.test(t)) return [{ de: "autreTerrain" }];
  if (/^it's during the declare attackers step$/i.test(t)) return [{ de: "etape", etape: "declareAttackers" }];
  if (soi && (m = /^enchanted (?:creature|permanent) (?=is |has |'s )/i.exec(t))) {
    if (/ is a creature with the greatest power among creatures on the battlefield$/i.test(t)) return [{ de: "hotePlusFort" }];
    const sur = conditionSurObjet(t);
    return sur?.filtre && !parseStaticCondition(t) ? [{ de: "etat", cond: { kind: "hote", filtre: sur.filtre } }] : null;
  }
  if (!soi && /^(?:it|its|it's|that creature|that creature's|that permanent)\b/i.test(t)) {
    const sur = conditionSurObjet(t);
    if (sur?.force === "plus") return [{ de: "plusFort" }];
    if (sur?.filtre) return [{ de: "objet", filtre: sur.filtre, revoir: true }];
  }
  // Ran and Shaw, Deathbringer Regent : « you cast it … and there are five or more other creatures on the battlefield ».
  if ((m = /^(you cast (?:it|him|her|them)(?: from your hand)?|it was cast) and (.+)$/i.exec(t))) {
    const [a, b] = [lireSi(m[1]!, evenement, c), lireSi(m[2]!, evenement, c)];
    return a && b ? [...a, ...b] : null;
  }
  return null;
}

/** Lit Y dans « if Y » / « while Y » pour cet événement ; plusieurs conditions = toutes. */
function lireSi(texte: string, evenement: string, c: TriggerCondition): SiDeclencheur[] | null {
  const t = texte.trim();
  let m: RegExpExecArray | null;
  const soi = /^~ /.test(evenement);
  const arrivee = lireSiArrivee(t, evenement, c);
  if (arrivee) return arrivee;
  // Ian the Reckless : « if it's modified » (700.9).
  if (soi && /^it(?:'s| is) modified$/i.test(t)) return [{ de: "etat", cond: { kind: "self", state: "modified" } }];
  if ((m = /^~ is (?:in the command zone( or on the battlefield)?|on the battlefield or in the command zone)$/i.exec(t))) return [{ de: "zone", zones: /battlefield/i.test(t) ? ["command", "battlefield"] : ["command"] }];
  // --- Joueurs ---
  if ((AVEC_JOUEUR.has(c.on) || (c.on === "evenement" && c.quoi.ev === "mana")) && /^it(?:'s not| is not| isn't) (?:that player's|their) turn$/i.test(t)) return [{ de: "joueur", cond: { kind: "not", cond: { kind: "self", state: "yourTurn" } } }];
  if (c.on === "attack" && /^that player has another opponent who isn't being attacked$/i.test(t)) return [{ de: "adversaireNonAttaque" }];
  if (c.on === "combat" && c.attacks && !c.blocks && /^no opponent has more life than that player$/i.test(t)) return [{ de: "attaqueLePlusHaut" }];
  if (c.on === "combat" && c.attacks && soi && /^it's attacking the player with the most life or tied for most life$/i.test(t)) return [{ de: "attaqueLePlusHaut", tous: true }];
  if (c.on === "evenement" && c.quoi.ev === "assaut" && c.quoi.cible === "adversaire" && /^that opponent has more life than another of your opponents$/i.test(t)) return [{ de: "plusDeVieQuUnAutre" }];
  if (soi && (m = /^(an? .+) crewed it this turn$/i.exec(t))) {
    const filtre = parsePermanentFilterText(m[1]!.replace(/^an? /i, ""));
    return filtre && [{ de: "pilotee", filtre }];
  }
  if (AVEC_JOUEUR.has(c.on) && /^that player attacked you during their last turn$/i.test(t)) return [{ de: "joueurAttaqueDernierTour" }];
  if (/^(?:that player|they) /i.test(t) && !/\bopponents?\b/i.test(t)) {
    if (!AVEC_JOUEUR.has(c.on)) return null;
    const cond = parseStaticCondition(enVous(t));
    return cond && sansSource(cond) ? [{ de: "joueur", cond }] : null;
  }
  if (/^defending player /i.test(t)) {
    if (c.on !== "combat" || !c.attacks || c.blocks) return null;
    const cond = parseStaticCondition(enVous(t));
    return cond && sansSource(cond) ? [{ de: "defenseur", cond }] : null;
  }
  // Têtes d'équipe : en chacun pour soi, votre équipe, c'est vous (102.3).
  if ((m = /^your team (controls|gained) (.+)$/i.exec(t))) {
    const cond = parseStaticCondition(`you ${m[1]!.toLowerCase() === "controls" ? "control" : "gained"} ${m[2]!}`);
    return cond ? [{ de: "equipe", cond }] : null;
  }
  // --- L'objet de l'événement qui a quitté le champ de bataille ---
  // Fyndhorn Druid, Guildsworn Prowler : « When ~ dies, if it was blocked this turn / wasn't blocking » : la source, vue juste avant de partir (608.2h).
  if (soi && PARTI.has(c.on) && /^it (?:was|wasn't) (?:blocked this turn|blocking|attacking)$/i.test(t)) {
    const cond = parseStaticCondition(t.replace(/^it/i, "~"));
    return cond ? [{ de: "etat", cond }] : null;
  }
  if (PARTI.has(c.on)) {
    if (/^it's combat$/i.test(t)) return [{ de: "combat" }];
    if (c.on === "dies" && /^it was attacking or blocking alone$/i.test(t)) return [{ de: "seulAuCombat" }];
    if ((m = /^(\d+) or more damage was dealt to it this turn$/i.exec(t))) return [{ de: "blessuresRecues", min: parseInt(m[1]!, 10) }];
    if (/^it dealt combat damage to a player this turn$/i.test(t)) return [{ de: "aBlesseUnJoueur" }];
    if (/^it wasn't sacrificed$/i.test(t)) return [{ de: "pasSacrifie" }];
    if (c.on === "leaves" && /^it didn't die$/i.test(t)) return [{ de: "pasMort" }];
    if (c.on === "dies" && /^an Aura you controlled was attached to it$/i.test(t)) return [{ de: "monAuraAttachee" }];
    if (/^it had (?:one or more )?counters on it$/i.test(t)) return [{ de: "sansMarqueur", non: true }];
    if ((m = /^(?:it|that creature|that permanent)(?: (was|wasn't|is|isn't)|('s)( not)?) (an? )?(.+)$/i.exec(t))) {
      const negatif = /n't$/i.test(m[1] ?? "") || !!m[3];
      if (/^equipped$/i.test(m[5]!) && !negatif && c.on === "dies") return [{ de: "attache", type: "Equipment" }];
      if (/^enchanted$/i.test(m[5]!) && !negatif && c.on === "dies") return [{ de: "attache", type: "Aura" }];
      const filtre = filtreParti(/^historic$/i.test(m[5]!) ? "historic permanent" : m[5]!);
      return filtre && (m[4] || /^historic$/i.test(m[5]!)) ? [{ de: "objet", filtre, ...(negatif ? { non: true as const } : {}) }] : null;
    }
    if ((m = /^its (power|toughness) was (?:(\d+) or (greater|less)|less than (\d+))$/i.exec(t)) && c.on === "dies") {
      const cle = m[1]!.toLowerCase() === "power" ? "Power" : "Toughness";
      const n = m[2] ? parseInt(m[2], 10) : parseInt(m[4]!, 10) - 1;
      return [{ de: "objet", filtre: { types: [], notTypes: [], [`${m[3]?.toLowerCase() === "greater" ? "min" : "max"}${cle}`]: n } }];
    }
    if (c.on === "dies" && (m = /^it had (\w+) or more (\S+) counters on it$/i.exec(t)) && NOMBRES[m[1]!.toLowerCase()]) return [{ de: "marqueursAuMoins", marqueur: m[2]!.toLowerCase(), min: NOMBRES[m[1]!.toLowerCase()]! }];
    if ((m = /^it had no (?:([^ ]+) )?counters on it$/i.exec(t))) return [{ de: "sansMarqueur", ...(m[1] ? { marqueur: m[1].toLowerCase() } : {}) }];
  }
  // Samut, Vizier of Naktamun : « Whenever a creature you control deals combat damage to a player, if that creature entered this turn, … ».
  if (OBJET_EN_JEU.has(c.on) && !soi && /^(?:it|that creature|that permanent) entered(?: the battlefield)? this turn$/i.test(t)) return [{ de: "objet", filtre: { types: [], notTypes: [], enteredThisTurn: true } }];
  if (c.on === "combatDamage" && !soi && /^that creature had to attack this combat$/i.test(t)) return [{ de: "devaitAttaquer" }];
  // --- L'objet qui arrive, ou le sort lancé ---
  // Lifeline : « Whenever a creature dies, if another creature is on the battlefield » : une autre que celle qui est morte.
  if (c.on === "dies" && !soi && /^another creature is on the battlefield$/i.test(t)) return [{ de: "etat", cond: parseStaticCondition("a creature is on the battlefield")! }];
  if (c.on === "enters" || c.on === "cast") {
    if (c.on === "enters") {
      // Prized Amalgam : « if it entered from your graveyard or you cast it from your graveyard ».
      if (/^it entered(?: the battlefield)? from your graveyard or you cast it from your graveyard$/i.test(t)) return [{ de: "lance", duCimetiere: true }];
      // Gruff Triplets : « When ~ enters, if it isn't a token, … ».
      if (/^(?:it|he|she|they)(?: isn't|'s not|'re not| is not| aren't) a token$/i.test(t)) return [{ de: "objet", filtre: { types: [], notTypes: [], token: true }, non: true }];
      if (/^it wasn't cast$/i.test(t)) return [{ de: "lance", pasLance: true }];
      if (/^you cast it from your hand$/i.test(t)) return [{ de: "lance", deLaMain: true }];
      // Chainer : « if you didn't cast it from your hand » : pas lancé, ou lancé d'ailleurs, ou par un autre joueur.
      if (/^you didn't cast it from your hand$/i.test(t)) return [{ de: "lance", pasDeLaMain: true }];
      if (/^you cast it from anywhere other than your hand$/i.test(t)) return [{ de: "lance", deLaMain: false }];
      if (/^it has greater power or toughness than ~$|^its power is greater than ~'s power or its toughness is greater than ~'s toughness$/i.test(t) && !soi) return [{ de: "plusFort", endurance: true }];
    }
    if ((m = /^at least (\w+) mana was spent to cast (?:it|that spell)$/i.exec(t)) && NOMBRES[m[1]!.toLowerCase()]) return [{ de: "lance", minMana: NOMBRES[m[1]!.toLowerCase()]! }];
    if ((m = /^at least (\w+) mana of the same color was spent to cast it$/i.exec(t)) && NOMBRES[m[1]!.toLowerCase()]) return [{ de: "lance", minMemeCouleur: NOMBRES[m[1]!.toLowerCase()]! }];
    if (c.on === "cast" && /^no colored mana was spent to cast it$/i.test(t)) return [{ de: "lance", sansCouleur: true }];
    if (c.on === "cast" && /^that spell was kicked$/i.test(t)) return [{ de: "lance", kicke: true }];
    if (c.on === "cast" && /^(?:that spell|it) targets only ~$/i.test(t)) return [{ de: "lance", cibleSoiSeul: true }];
    // Alania : « it's the first instant spell, the first sorcery spell, or the first Otter spell other than ~ you've cast this turn ».
    if (c.on === "cast" && (m = /^it's (the first .+?) you've cast this turn$/i.exec(t))) {
      const premier = m[1]!.split(/,? or (?=the first )|, (?=the first )/i).map((x) => {
        const p = /^the first (.+?)( other than ~)?$/i.exec(x);
        const filtre = p && parseCastFilter(`a ${p[1]!}`);
        return filtre ? { filtre, ...(p[2] ? { saufSoi: true as const } : {}) } : null;
      });
      return premier.every((x) => x !== null) ? [{ de: "lance", premier: premier as { filtre: CastFilter; saufSoi?: true }[] }] : null;
    }
  }
  if (c.on === "cast" && /^it has the same name as one of the cards exiled with ~$/i.test(t)) return [{ de: "nomDUneExilee" }];
  if ((c.on === "cast" || c.on === "landPlayed") && /^it shares a card type with the exiled card$/i.test(t)) return [{ de: "typeDeLExilee" }];
  if (c.on === "cast" && (m = /^its mana value is equal to (?:(\d+) plus )?the number of ([a-z]+) counters on ~$/i.exec(t))) return [{ de: "valeurSelonMarqueurs", marqueur: m[2]!.toLowerCase(), plus: parseInt(m[1] ?? "0", 10) }];
  if (c.on === "activated" || (c.on === "evenement" && c.quoi.ev === "active")) {
    if (/^life was paid to activate it$/i.test(t)) return [{ de: "activee", vie: true }];
    if (/^one or more permanents were sacrificed to activate it$/i.test(t)) return [{ de: "activee", sacrifie: true }];
  }
  if (c.on === "ringTempted" && /^you chose a creature other than (?:~|[A-Z][\w-]+) as your Ring-bearer$/i.test(t)) return [{ de: "autrePorteur" }];
  if (c.on === "tapped" && /^it isn't being declared as an attacker$/i.test(t)) return [{ de: "pasEnAttaquant" }];
  // --- L'état de la partie ---
  // Damia, Kozilek : « if you have fewer than seven cards in hand ».
  if ((m = /^you have fewer than (\w+) cards in hand$/i.exec(t))) {
    const n = NOMBRES[m[1]!.toLowerCase()] ?? parseInt(m[1]!, 10);
    const cond = Number.isFinite(n) ? parseStaticCondition(`you have ${n - 1} or fewer cards in hand`) : null;
    return cond ? [{ de: "etat", cond }] : null;
  }
  // « it » : la source quand l'événement parle d'elle ; sinon l'objet de l'événement, pas lu ici.
  let etat = t;
  if (/^(?:it|its|it's|that|he|she|he's|she's|his|her)\b/i.test(t) && !/^it(?:'s| is) (?:your|not your|an opponent's|day|night|the first)\b/i.test(t)) {
    if (!soi || PARTI.has(c.on)) return null;
    etat = t.replace(/^(?:it|he|she)'s not\b/i, "~ is not").replace(/^(?:it|he|she)'s\b/i, "~ is").replace(/^(?:it|he|she)\b/i, "~").replace(/^(?:its|his|her)\b/i, "~'s");
  }
  // « ~ is not suspected » se lit « ~ isn't suspected » ; « ~ is an X » d'une source partie n'aurait plus de sens.
  const cond = parseStaticCondition(etat) ?? (etat === t ? null : parseStaticCondition(t));
  if (!cond || parleDesCibles(cond)) return null;
  // « Whenever ~ dies, if ~ … » n'a plus de source à regarder ; « Whenever a creature dies, if ~ isn't a creature » (Sarcophagus) parle d'une source restée en jeu.
  if (PARTI.has(c.on) && !sansSource(cond) && (soi || etat !== t || !/^~/.test(t))) return null;
  return [{ de: "etat", cond }];
}

/** Un filtre que la dernière information connue sait vérifier (types, couleur, jeton, force…). */
function filtreParti(texte: string): PermanentFilter | null {
  const f = /^token$/i.test(texte) ? { types: [], notTypes: [], token: true } : parsePermanentFilterText(texte);
  const exclus: (keyof PermanentFilter)[] = ["withKeyword", "sansCapaciteDeMana", "withoutKeyword", "withoutAnyKeyword", "withAnyKeyword", "withAllKeywords", "modified", "state", "commander", "named", "status", "enchanted", "equipped", "attackingYou", "threshold", "chosenType", "faceDown"];
  return f && !exclus.some((k) => f[k] !== undefined) ? f : null;
}

const morceaux = (c: StaticCondition): StaticCondition[] => (c.kind === "any" || c.kind === "all" ? c.conds.flatMap(morceaux) : c.kind === "not" ? morceaux(c.cond) : [c]);
/** La condition ne parle pas de la source elle-même (`self`, ses marqueurs, son hôte). */
const sansSource = (c: StaticCondition): boolean => morceaux(c).every((x) => (x.kind === "self" ? /Turn$|Phase$|YourTurn$/.test(x.state) && !/^(?:entered|attacked)/.test(x.state) : !["selfCounters", "selfPower", "selfSubtype", "etatSource", "hote"].includes(x.kind) && !(x.kind === "attackedWith" && x.what === "self")));
const parleDesCibles = (c: StaticCondition): boolean => morceaux(c).some((x) => x.kind === "targets");

// ---------------------------------------------------------------------------------------------
// Vérification

export interface ContexteSi {
  sourceId: CardInstanceId;
  controllerId: PlayerId;
  eventCardId?: CardInstanceId;
  eventPlayerId?: PlayerId;
  /** L'événement, au déclenchement ; absent à la résolution (la dernière information connue n'a pas changé depuis). */
  event?: TriggerEvent;
  lastKnown?: LastKnown;
  /** À la résolution : le numéro de déplacement de la source et de l'objet de l'événement au déclenchement (un autre = un nouvel objet, 400.7). */
  sourceMoves?: number;
  eventCardMoves?: number;
  /** Force et endurance de l'objet de l'événement au déclenchement : un jeton parti a cessé d'exister. */
  eventStats?: { power: number; toughness: number };
}

/** Force et endurance d'un objet : actuelles s'il est toujours là, sinon sa dernière information connue (608.2h). */
export function statsConnues(g: GameState, card: CardInstance | undefined, moves?: number): { power: number; toughness: number } | undefined {
  if (!card) return undefined;
  if (card.zone === "battlefield" && (moves === undefined || (card.moves ?? 0) === moves)) return creatureStats(g, card);
  return moves === undefined || card.lastKnown?.moves === moves ? card.lastKnown?.stats : undefined;
}

/** Les conditions sont-elles remplies ? Au déclenchement (`event`), puis à la résolution (603.4). */
export function siTient(g: GameState, si: SiDeclencheur[] | undefined, ctx: ContexteSi): boolean {
  return !si || si.every((s) => (s.seulementAuDeclenchement && !ctx.event) || unSiTient(g, s, ctx));
}

function unSiTient(g: GameState, s: SiDeclencheur, ctx: ContexteSi): boolean {
  const ici = g.cards[ctx.sourceId];
  // 608.2h : une source partie du champ de bataille est lue sur sa dernière information connue.
  const src = ici && { ...ici, controllerId: ctx.controllerId, ...(ctx.lastKnown ? { counters: ctx.lastKnown.counters, tapped: ctx.lastKnown.tapped } : {}) };
  const pour = (id: PlayerId | undefined, cond: StaticCondition) => !!src && !!id && !!g.players[id] && staticConditionHolds(g, cond, { ...src, controllerId: id } as CardInstance);
  const objet = ctx.eventCardId ? g.cards[ctx.eventCardId] : undefined;
  switch (s.de) {
    case "zone":
      return !!ici && (s.zones as string[]).includes(ici.zone);
    case "etat":
      return pour(ctx.controllerId, s.cond);
    case "joueur":
      return pour(ctx.eventPlayerId, s.cond);
    case "defenseur":
      return pour(ctx.eventCardId ? (g.combat?.attackers[ctx.eventCardId] ?? g.combat?.formerAttackers?.[ctx.eventCardId]) : undefined, s.cond);
    case "joueurAttaqueDernierTour":
      return !!g.players[ctx.eventPlayerId ?? ""]?.attaquesDernierTour?.includes(ctx.controllerId);
    case "attaqueLePlusHaut": {
      const attaquant = ctx.eventCardId ?? ctx.sourceId;
      const attaque = g.players[g.combat?.attackers[attaquant] ?? g.combat?.formerAttackers?.[attaquant] ?? ""];
      return !!attaque && g.turnOrder.every((id) => (!s.tous && (id === ctx.controllerId || areTeammates(g, id, ctx.controllerId))) || g.players[id]!.hasConceded || g.players[id]!.life <= attaque.life);
    }
    case "plusDeVieQuUnAutre": {
      const vise = g.players[ctx.eventPlayerId ?? ""];
      return !!vise && g.turnOrder.some((id) => id !== vise.id && id !== ctx.controllerId && !areTeammates(g, id, ctx.controllerId) && !g.players[id]!.hasConceded && g.players[id]!.life < vise.life);
    }
    case "pilotee":
      return (ici?.crewedBy ?? []).some((id) => !!g.cards[id] && matchesPermanent(g, g.cards[id]!, s.filtre, ctx.controllerId));
    case "adversaireNonAttaque": {
      const attaquant = ctx.eventPlayerId;
      if (!attaquant) return false;
      const attaques = new Set(Object.entries(g.combat?.attackers ?? {}).filter(([id]) => !g.combat?.attackTargets?.[id]).map(([, joueur]) => joueur));
      return g.turnOrder.some((id) => id !== ctx.controllerId && id !== attaquant && !g.players[id]!.hasConceded && !areTeammates(g, id, attaquant) && !attaques.has(id));
    }
    case "equipe":
      return g.turnOrder.some((id) => (id === ctx.controllerId || areTeammates(g, id, ctx.controllerId)) && pour(id, s.cond));
    case "objet": {
      if (!ctx.event) return !s.revoir || objet?.zone !== "battlefield" || (ctx.eventCardMoves !== undefined && (objet.moves ?? 0) !== ctx.eventCardMoves) || matchesPermanent(g, objet, s.filtre, ctx.controllerId) !== !!s.non;
      if (ctx.event.type !== "dies" && ctx.event.type !== "leaves") return !!objet && matchesPermanent(g, objet, s.filtre, ctx.controllerId) !== !!s.non;
      return lastKnownMatches(g, ctx.event, s.filtre, ctx.controllerId) !== !!s.non;
    }
    case "attache":
      if (!ctx.event) return true;
      return ctx.event.type === "dies" && (ctx.event.attachedIds ?? []).some((id) => new RegExp(`\\b${s.type}\\b`).test(g.cardData[g.cards[id]?.cardId ?? ""]?.typeLine ?? ""));
    case "sansMarqueur": {
      if (!ctx.event) return true;
      if (ctx.event.type !== "dies" && ctx.event.type !== "leaves") return false;
      const n = ctx.event.counters ?? {};
      return (s.marqueur ? (n[s.marqueur] ?? 0) <= 0 : !Object.values(n).some((x) => x > 0)) !== !!s.non;
    }
    case "combat":
      return !ctx.event || ["beginCombat", "declareAttackers", "declareBlockers", "combatDamage", "endCombat"].includes(g.turn.step);
    case "seulAuCombat":
      return !ctx.event || (ctx.event.type === "dies" && !!ctx.event.seulAuCombat);
    case "devaitAttaquer":
      return !ctx.event || (!!ctx.eventCardId && !!g.combat?.devaientAttaquer?.includes(ctx.eventCardId));
    case "blessuresRecues":
    case "aBlesseUnJoueur": {
      if (!ctx.event) return true;
      // Le journal du tour distingue les objets successifs d'une même carte (400.7) : avant de partir, elle avait un déplacement de moins.
      const objetAvant = (objet?.lastKnown?.moves ?? (objet?.moves ?? 1) - 1);
      const faits = g.journalTour?.turn === g.turn.number ? g.journalTour.faits.filter((f) => f.k === "blesse") : [];
      if (s.de === "aBlesseUnJoueur") return faits.some((f) => f.id === ctx.eventCardId && f.objet === objetAvant && f.genre === "combat" && !f.face);
      return faits.filter((f) => f.face?.id === ctx.eventCardId && f.face?.objet === objetAvant).reduce((n, f) => n + (f.montant ?? 0), 0) >= s.min;
    }
    case "pasSacrifie":
      return !ctx.event || ((ctx.event.type === "dies" || ctx.event.type === "leaves") && !ctx.event.sacrifie);
    case "pasMort":
      return !ctx.event || (ctx.event.type === "leaves" && !(ctx.event.to === "graveyard" && !!ctx.event.creature));
    case "monAuraAttachee":
      return !ctx.event || (ctx.event.type === "dies" && !!ctx.event.auraControllers?.includes(ctx.controllerId));
    case "autrePorteur":
      return !ctx.event || (ctx.event.type === "ringTempted" && !!ctx.event.bearer && ctx.event.bearer !== ctx.sourceId);
    case "pasEnAttaquant":
      return !ctx.event || (ctx.event.type === "tapped" && !ctx.event.enAttaquant);
    case "nomDUneExilee":
      return !!objet && Object.values(g.cards).some((k) => k.zone === "exile" && k.exiledWith === ctx.sourceId && nomsDeCarte(g, k).some((n) => memeNomQue(n, nomActuel(g, objet))));
    case "marqueursAuMoins":
      return !ctx.event || (ctx.event.type === "dies" && (ctx.event.counters?.[s.marqueur] ?? 0) >= s.min);
    case "depuisTaMain":
      return !ctx.event || (ctx.event.type === "enters" && !ctx.event.cast && ctx.event.fromZone === "hand" && objet?.ownerId === ctx.controllerId);
    case "typeDeLExilee": {
      const types = (k: CardInstance | undefined): string[] => {
        const d = k && g.cardData[k.cardId];
        const ligne = k?.faceDown ? "" : k?.zone === "exile" ? (d?.typeLine.split(" // ")[0] ?? "") : (d?.faces?.[k!.faceIndex]?.typeLine ?? d?.typeLine ?? "");
        return CARD_TYPE_WORDS.concat("land").filter((x) => new RegExp(`\\b${x}\\b`, "i").test(ligne));
      };
      const siens = types(objet);
      return Object.values(g.cards).some((k) => k.zone === "exile" && !k.isToken && k.exiledWith === ctx.sourceId && types(k).some((x) => siens.includes(x)));
    }
    case "valeurSelonMarqueurs": {
      const sort = Object.values(g.players).flatMap((p) => p.castHistory?.spells ?? []).find((r) => r.cardId === ctx.eventCardId);
      return !!sort && !!src && sort.manaValue === s.plus + (src.counters[s.marqueur] ?? 0);
    }
    case "plusFort": {
      // 603.4 : revérifiée à la résolution ; un objet parti est lu sur sa dernière information connue (608.2h), l'autre tel qu'il est.
      const a = statsConnues(g, objet, ctx.eventCardMoves) ?? ctx.eventStats;
      const b = statsConnues(g, ici, ctx.sourceMoves);
      if (!a || !b) return !ctx.event;
      return a.power > b.power || (!!s.endurance && a.toughness > b.toughness);
    }
    case "hotePlusFort": {
      const hote = ici?.zone === "battlefield" && ici.attachedTo ? g.cards[ici.attachedTo] : undefined;
      if (!hote || hote.zone !== "battlefield" || !matchesPermanent(g, hote, { types: ["creature"], notTypes: [] }, ctx.controllerId)) return false;
      const force = creatureStats(g, hote).power;
      return !Object.values(g.cards).some((k) => k.zone === "battlefield" && matchesPermanent(g, k, { types: ["creature"], notTypes: [] }, ctx.controllerId) && creatureStats(g, k).power > force);
    }
    case "pasPoseParElle":
      return !ctx.event || objet?.poseePar !== ctx.sourceId;
    case "autreTerrain": {
      const terrains = g.players[(ctx.event?.type === "enters" ? ctx.event.controllerId : ctx.eventPlayerId) ?? ""]?.landsEnteredThisTurn;
      return !ctx.event || (terrains?.turn === g.turn.number && terrains.count >= 2);
    }
    case "etape":
      return !ctx.event || g.turn.step === s.etape;
    case "activee":
      // Comment elle a été activée ne change plus : vérifié au déclenchement.
      if (!ctx.event) return true;
      return ctx.event.type === "activated" && (!s.vie || (ctx.event.viePayee ?? 0) > 0) && (!s.sacrifie || !!ctx.event.sacrifie);
    case "lance": {
      // Comment il a été lancé ne change plus : vérifié une fois, au déclenchement.
      if (!ctx.event) return true;
      if (!objet) return false;
      const parMana = objet.manaSpentCast ?? "";
      if (ctx.event.type === "enters") {
        const lance = !!ctx.event.cast;
        if (s.pasLance) return !lance;
        if (s.dUnCimetiere) return lance ? !!objet.castFromGraveyard && objet.controllerId === ctx.controllerId : ctx.event.fromZone === "graveyard";
        if (s.lance && (!lance || (s.lance === "toi" && objet.controllerId !== ctx.controllerId))) return false;
        if (s.rang) {
          const h = g.players[ctx.controllerId]?.castHistory;
          return h?.turn === g.turn.number && h.spells[s.rang - 1]?.cardId === objet.instanceId;
        }
        if (s.duCimetiere) return objet.ownerId === ctx.controllerId && (lance ? !!objet.castFromGraveyard && objet.controllerId === ctx.controllerId : ctx.event.fromZone === "graveyard");
        if (s.pasDeLaMain) return !(lance && ctx.event.castFromHand && objet.controllerId === ctx.controllerId);
        if (!lance) return false;
        if (s.deLaMain !== undefined && !!ctx.event.castFromHand !== s.deLaMain) return false;
        // « you cast it » : celui qui l'a lancé est celui sous le contrôle de qui il arrive.
        if (s.deLaMain !== undefined && objet.controllerId !== ctx.controllerId) return false;
      } else if (ctx.event.type !== "cast" || ctx.event.copied) return false;
      if (s.minMana !== undefined && parMana.length < s.minMana) return false;
      if (s.minMemeCouleur !== undefined && !["W", "U", "B", "R", "G"].some((c) => [...parMana].filter((x) => x === c).length >= s.minMemeCouleur!)) return false;
      if (s.sansCouleur && /[WUBRG]/.test(parMana)) return false;
      if (s.cibleSoiSeul && !(objet.targets?.length && objet.targets.every((x) => x.kind === "card" && x.id === ctx.sourceId))) return false;
      if (s.premier) {
        const sorts = g.players[ctx.controllerId]?.castHistory?.turn === g.turn.number ? g.players[ctx.controllerId]!.castHistory!.spells : [];
        if (!s.premier.some((p) => sorts.find((r) => castFilterMatches(p.filtre, r) && !(p.saufSoi && r.cardId === ctx.sourceId))?.cardId === objet.instanceId)) return false;
      }
      return !s.kicke || !!objet.kicked;
    }
  }
}

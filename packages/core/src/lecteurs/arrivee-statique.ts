/**
 * Comment un permanent arrive (614.1c, 614.1d, 614.12) : les lignes que `parseStaticLine` ne lit pas, en dernier recours de `parseStatics`.
 *   - deux arrivées dites en une phrase (« enters with two +1/+1 counters and a lifelink counter on it ») : autant de statiques déjà lus ;
 *   - « As ~ enters, [action] » : `enArrivant`, exécuté par `en-arrivant.ts` avant que la carte ne change de zone ;
 *   - « Lands you control enter untapped », le jour qui commence, la carte lancée du cimetière qui arrive avec un marqueur.
 */
import { NUMBER_WORDS } from "../text.js";
import { filterHooks, type StaticAbility } from "../statics-types.js";
import { parsePermanentGroup } from "../statics-filtres.js";
import { parseStaticCondition } from "../statics-conditions.js";

/** Par les crochets : importer `effects-filters.ts` ici ferait une boucle avec les statiques. */
const parsePermanentFilterText = (t: string) => filterHooks.parse?.(t) ?? null;
type LireLigne = (ligne: string) => StaticAbility | null;
const NOMBRE = "a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\\d+";
const nombre = (t: string): number => (/^an?$/i.test(t) ? 1 : (NUMBER_WORDS[t.toLowerCase()] ?? parseInt(t, 10)));
const MARQUEUR = "\\+1\\/\\+1|-1\\/-1|[a-z]+";

export function lireStatiquesArrivee(ligne: string, lire: LireLigne): StaticAbility[] | null {
  const l = ligne.replace(/\.$/, "").trim();
  if (!/\benters?\b|\byou may cast (?:this card|~) from your graveyard\b/i.test(l) || l.includes('"')) return null;
  const toutes = (...lignes: string[]): StaticAbility[] | null => {
    const lus = lignes.map(lire);
    return lus.every((s): s is StaticAbility => !!s) ? lus : null;
  };
  let m: RegExpExecArray | null;
  // Michelangelo, Dakkon : une légende est « him » ou « her » dans son propre texte.
  const neutre = l.replace(/^(~ enters with .+? counters? on )(?:him|her|them)\b/i, "$1it");
  if (neutre !== l) {
    const lu = lire(neutre);
    if (lu) return [lu];
  }
  // --- Engagés ou dégagés ---
  if ((m = /^(.+?) enter tapped$/i.exec(l)) && !/~|\bthey\b|\bit\b| control$|\bthis turn\b/i.test(m[1]!)) {
    const filters = m[1]!.split(/,? and |, /i).map((n) => parsePermanentGroup(n, "all"));
    if (filters.every((f) => !!f)) return [{ kind: "othersEnterTapped", filters: filters as NonNullable<(typeof filters)[number]>[] }];
  }
  if ((m = /^(.+?) you control enter untapped$/i.exec(l))) {
    const filter = parsePermanentGroup(m[1]!, "you");
    return filter && [{ kind: "othersEnterUntapped", filter }];
  }
  if (/^~ enters tapped if it's not your turn$/i.test(l)) return toutes("~ enters tapped unless it's your turn");
  // --- Marqueurs des autres ---
  if ((m = /^each (creature) you control that (?:has an (Adventure)|is an? ([A-Z][a-z]+) or an? ([A-Z][a-z]+)|'s an? ([A-Z][a-z]+) or an? ([A-Z][a-z]+)) (enters with .+)$/i.exec(l.replace(/\bthat's an? /i, "that is a "))) && !m[2]) {
    const [a, b] = [m[3] ?? m[5]!, m[4] ?? m[6]!];
    const lu = lire(`Each ${a} creature you control ${m[7]!}`);
    // Une créature des deux types ne compte qu'une fois.
    const sans = lire(`Each ${b} creature you control ${m[7]!}`);
    if (lu?.kind === "othersEnterWithCounters" && sans?.kind === "othersEnterWithCounters") return [lu, { ...sans, sauf: lu.filter }];
  }
  // Thunderous Velocipede, Mysterious Pathlighter, Venser : ce que doit être l'arrivant.
  const donne = (ligneLue: string, arrivant: NonNullable<Extract<StaticAbility, { kind: "othersEnterWithCounters" }>["arrivant"]>): StaticAbility | null => {
    const lu = lire(ligneLue);
    return lu?.kind === "othersEnterWithCounters" ? { ...lu, arrivant } : null;
  };
  if ((m = /^each other (Vehicle) and creature you control enters with an additional \+1\/\+1 counter on it if its mana value is (\d+) or less\. Otherwise, it enters with (two|three) additional \+1\/\+1 counters on it$/i.exec(l))) {
    const seuil = parseInt(m[2]!, 10);
    const [creature, vehicule] = ["each other creature you control", `each other ${m[1]!} you control`].map((q) => [donne(`${q} enters with an additional +1/+1 counter on it`, { maxValeur: seuil }), donne(`${q} enters with ${m![3]!} additional +1/+1 counters on it`, { minValeur: seuil + 1 })]);
    const filtre = creature![0]?.kind === "othersEnterWithCounters" ? creature![0].filter : null;
    if (filtre && creature!.every((x) => !!x) && vehicule!.every((x) => !!x)) return [...(creature as StaticAbility[]), ...vehicule!.map((x) => ({ ...(x as Extract<StaticAbility, { kind: "othersEnterWithCounters" }>), sauf: filtre }))];
  }
  if ((m = /^(each creature you control) that has an Adventure (enters with .+)$/i.exec(l))) {
    const lu = donne(`${m[1]!} ${m[2]!}`, { aventure: true });
    return lu && [lu];
  }
  if ((m = /^(each nontoken creature you control) that wasn't cast from your hand (enters with .+)$/i.exec(l))) {
    const lu = donne(`${m[1]!} ${m[2]!}`, { pasDeTaMain: true });
    return lu && [lu];
  }
  // Umori, Stenn : le type de carte est choisi parmi les types officiels (205.2a).
  if ((m = /^as ~ enters, choose a card type( other than creature or land)?$/i.exec(l))) return [{ kind: "chooseType", what: "option", options: ["Creature", "Artifact", "Battle", "Enchantment", "Instant", "Kindred", "Land", "Planeswalker", "Sorcery"].filter((x) => !m![1] || !/^(?:Creature|Land)$/.test(x)) }];
  // Uphill Battle reste à part (« played by your opponents ») ; Master Biomancer : le type Mutant est donné avant l'arrivée.
  if ((m = /^(each .+? you control) enters with a number of additional (\+1\/\+1) counters on it equal to (~'s (?:power|toughness))$/i.exec(l))) return toutes(`${m[1]!} enters with an additional X ${m[2]!} counters on it, where X is ${m[3]!}`);
  if ((m = /^(face-down creatures you control enter with) (an? [a-z]+ counters? on them)$/i.exec(l))) return toutes(`${m[1]!} an additional ${m[2]!.replace(/^an? /i, "")}`);
  if ((m = /^as long as ~ is in your graveyard, (each .+? you control enters with .+)$/i.exec(l))) {
    const lu = lire(m[1]!);
    return lu?.kind === "othersEnterWithCounters" ? [{ ...lu, duCimetiere: true }] : null;
  }
  // --- Marqueurs de la source ---
  // Dust Animus : « If you control five or more untapped lands, ~ enters with two +1/+1 counters and a lifelink counter on it » ; Voidpouncer : « … and with haste ».
  if ((m = new RegExp(`^if (.+?), (?:~|it) enters with (${NOMBRE}) (${MARQUEUR}) counters?(?: and an? ([a-z]+) counter)? on it( and with [a-z ]+)?$`, "i").exec(l))) {
    const kicke = /^~ was kicked$/i.test(m[1]!);
    const premier = lire(kicke ? `If ~ was kicked, it enters with ${m[2]!} ${m[3]!} counters on it${m[5] ?? ""}` : `~ enters with ${m[2]!} ${m[3]!} counters on it if ${m[1]!}`);
    if (premier?.kind !== "entersWithCounters" || (m[5] && !kicke)) return null;
    const { keywords: _k, abilities: _a, ...reste } = premier;
    return m[4] ? [premier, { ...reste, counter: m[4]!.toLowerCase(), count: 1 }] : [premier];
  }
  if ((m = new RegExp(`^(~ enters with an? (?:${MARQUEUR}) counter on it) plus an additional ((?:${MARQUEUR}) counter on it for each .+)$`, "i").exec(l))) return toutes(m[1]!, `~ enters with a ${m[2]!}`);
  if ((m = new RegExp(`^~ enters with (${NOMBRE}) (${MARQUEUR}) counters? on it if you didn't cast it from your hand$`, "i").exec(l))) return [{ kind: "entersWithCounters", counter: m[2]!.toLowerCase(), count: nombre(m[1]!), condition: "pasDeLaMain" }];
  if ((m = new RegExp(`^~ enters with (${NOMBRE}) (${MARQUEUR}) counters? on it for each creature that convoked it$`, "i").exec(l))) return [{ kind: "entersWithCounters", counter: m[2]!.toLowerCase(), count: "convoques", each: nombre(m[1]!) }];
  // Murktide Regent : les cartes exilées par la fouille en le lançant (702.66b).
  if (/^~ enters with a \+1\/\+1 counter on it for each instant and sorcery card exiled with it$/i.test(l)) return [{ kind: "entersWithCounters", counter: "+1/+1", count: "fouillees" }];
  if ((m = new RegExp(`^~ enters with (${NOMBRE}) (${MARQUEUR}) counters? on it\\. It escapes with (${NOMBRE}) \\2 counters? on it instead$`, "i").exec(l))) return [{ kind: "entersWithCounters", counter: m[2]!.toLowerCase(), count: nombre(m[1]!), condition: "pasEchappe" }, { kind: "entersWithCounters", counter: m[2]!.toLowerCase(), count: nombre(m[3]!), condition: "escaped" }];
  if ((m = /^~ enters with X (\+1\/\+1) counters on it\. If X is (\d+) or more, it enters with an additional X \1 counters on it$/i.exec(l))) return [{ kind: "entersWithCounters", counter: "+1/+1", count: "X" }, { kind: "entersWithCounters", counter: "+1/+1", count: "X", xAuMoins: parseInt(m[2]!, 10) }];
  // --- Lancée du cimetière ---
  if ((m = new RegExp(`^you may cast (?:this card|~) from your graveyard(?: if (.+?))?\\. If you do, (?:it|~) enters with (${NOMBRE}) (${MARQUEUR}) counters? on it$`, "i").exec(l))) {
    const si = m[1] ? parseStaticCondition(m[1]) : null;
    if (m[1] && !si) return null;
    return [{ kind: "lancableDuCimetiere", ...(si ? { si } : {}) }, { kind: "entersWithCounters", counter: m[3]!.toLowerCase(), count: nombre(m[2]!), condition: "lanceDuCimetiere" }];
  }
  // Agent's Toolkit : « enters with a +1/+1 counter, a flying counter, a deathtouch counter, and a shield counter on it ».
  if ((m = new RegExp(`^~ enters with ((?:an? (?:${MARQUEUR}) counter(?:, and |, | and )){2,}an? (?:${MARQUEUR}) counter) on it$`, "i").exec(l))) return toutes(...m[1]!.split(/, and |, | and /).map((x) => `~ enters with ${x} on it`));
  // --- « As ~ enters, … » ---
  if (/^if it's neither day nor night, it becomes day as ~ enters$/i.test(l)) return [{ kind: "enArrivant", action: { a: "jour" } }];
  const action = lireAction(l);
  return action && [{ kind: "enArrivant", action }];
}

export type ActionEnArrivant =
  /** Vadrik, Brimstone Vandal : « If it's neither day nor night, it becomes day as ~ enters » (730.2). */
  | { a: "jour" }
  /** Shimatsu, Devouring Hellion (`fois` marqueurs par permanent) ; Overlaid Terrain (`tous`) ; Dracoplasm (`forces` : sa force et son endurance deviennent leurs totaux). */
  | { a: "sacrifier"; filtre: import("../effects-types.js").PermanentFilter; tous?: true; fois?: number; forces?: true }
  /** Heightened Awareness. */
  | { a: "defausserMain" }
  /** Monstrous War-Leech (kickée), Urborg Lhurgoyf (`parKick`). */
  | { a: "meuler"; n: number; parKick?: true }
  /** Rescuer Sphinx. */
  | { a: "renvoyer"; filtre: import("../effects-types.js").PermanentFilter; marqueurs: number }
  /** Dragon's Disciple : « you may reveal a Dragon card from your hand. If you do or if you control a Dragon, ~ enters with a +1/+1 counter on it ». */
  | { a: "reveler"; type: string; marqueurs: number }
  /** Theorist's Sanctum : « you may behold a Jace. If you don't, ~ enters tapped » (701.4). */
  | { a: "contempler"; type: string }
  /** Ulamog's Despoiler : « you may put two cards your opponents own from exile into their owners' graveyards. If you do, … ». */
  | { a: "traiter"; n: number; marqueurs: number }
  /** Canker Abomination : « choose an opponent. ~ enters with a -1/-1 counter on it for each creature that player controls ». */
  | { a: "adversaire"; marqueur: string; types: string[] }
  /** Grimdancer : « enters with your choice of two different counters on it from among menace, deathtouch, and lifelink ». */
  | { a: "marqueursAuChoix"; n: number; parmi: string[] }
  /** Primal Clay, Primal Plasma, Corrupted Shapeshifter : « it becomes your choice of a 3/3 …, a 2/2 … with flying, or a 1/6 … ». */
  | { a: "forme"; formes: { power: number; toughness: number; motsCles: string[]; types: string[]; sousTypes: string[] }[] }
  /** Ixidron : « turn all other nontoken creatures face down ». */
  | { a: "faceCachee" }
  /** Thief of Blood : tous les marqueurs de tous les permanents ; un marqueur +1/+1 pour chacun. */
  | { a: "retirerMarqueurs" }
  /** Living Lore : « exile an instant or sorcery card from your graveyard » (la carte reste liée à la créature). */
  | { a: "exilerDuCimetiere"; types: string[]; /** Dermotaxi : « from a graveyard ». */ tous?: true; /** Mimeoplasm, Revered One : « up to X … from your graveyard », et autant de marqueurs +1/+1 par carte exilée ainsi. */ jusquaX?: { marqueurs: number } }
  /** Sin, Unending Cataclysm : les marqueurs retirés des permanents choisis donnent `fois` autant de marqueurs +1/+1. */
  | { a: "retirerChoisis"; fois: number }
  /** Metamorphic Alteration : « choose a creature » : ses valeurs copiables sont fixées (`CardInstance.copieChoisie`). */
  | { a: "choisirModele" }
  /** Phyrexian Processor : « pay any amount of life » (`CardInstance.viePayeeEnArrivant`). */
  | { a: "payerVie" }
  /** Archangel of Strife : « each player chooses war or peace » (`CardInstance.choixDesJoueurs`). */
  | { a: "chacunChoisit"; parmi: [string, string] };

function lireAction(l: string): ActionEnArrivant | null {
  let m: RegExpExecArray | null;
  if ((m = /^~ enters with your choice of (two|three) different counters on it from among ([a-z, ]+)$/i.exec(l))) return { a: "marqueursAuChoix", n: nombre(m[1]!), parmi: m[2]!.split(/,? and |, /) };
  if ((m = /^as ~ enters, each player chooses ([a-z]+) or ([a-z]+)$/i.exec(l))) return { a: "chacunChoisit", parmi: [m[1]!.toLowerCase(), m[2]!.toLowerCase()] };
  const s = /^as ~ enters, (.+)$/i.exec(l)?.[1];
  if (!s) return null;
  const filtreDe = (t: string) => parsePermanentFilterText(t.replace(/s$/, "").replace(/s and\/or /, " or "));
  if ((m = /^(you may )?sacrifice any number of ([a-z/ ]+)\. (?:~ enters with (that many) \+1\/\+1 counters on it|If you do, it enters with (twice that many) \+1\/\+1 counters on it)$/i.exec(s))) {
    const filtre = filtreDe(m[2]!);
    return filtre && { a: "sacrifier", filtre, fois: m[4] ? 2 : 1 };
  }
  if ((m = /^sacrifice any number of (creatures)\. ~'s power becomes the total power of those creatures and its toughness becomes their total toughness$/i.exec(s))) return { a: "sacrifier", filtre: { types: ["creature"], notTypes: [] }, forces: true };
  if ((m = /^sacrifice all ([a-z]+)s you control$/i.exec(s))) return { a: "sacrifier", filtre: { types: [m[1]!.toLowerCase()], notTypes: [] }, tous: true };
  if (/^discard your hand$/i.test(s)) return { a: "defausserMain" };
  if ((m = /^if it was kicked, mill (\w+) cards$/i.exec(s))) return { a: "meuler", n: nombre(m[1]!) };
  if ((m = /^mill (\w+) cards for each time it was kicked$/i.exec(s))) return { a: "meuler", n: nombre(m[1]!), parKick: true };
  if ((m = /^you may return an? (.+? you control) to its owner's hand\. If you do, ~ enters with a \+1\/\+1 counter on it$/i.exec(s))) {
    const filtre = parsePermanentFilterText(m[1]!);
    return filtre && { a: "renvoyer", filtre, marqueurs: 1 };
  }
  if ((m = /^you may reveal an? ([A-Z][a-z]+) card from your hand\. If you do or if you control an? \1, ~ enters with a \+1\/\+1 counter on it$/i.exec(s))) return { a: "reveler", type: m[1]!, marqueurs: 1 };
  if ((m = /^you may behold an? ([A-Z][a-z]+)\. If you don't, ~ enters tapped$/i.exec(s))) return { a: "contempler", type: m[1]! };
  if ((m = /^you may put (\w+) cards your opponents own from exile into their owners' graveyards\. If you do, ~ enters with (\w+) \+1\/\+1 counters on it$/i.exec(s))) return { a: "traiter", n: nombre(m[1]!), marqueurs: nombre(m[2]!) };
  if ((m = /^choose an opponent\. ~ enters with an? (-1\/-1|\+1\/\+1) counter on it for each ([a-z]+) that player controls$/i.exec(s))) return { a: "adversaire", marqueur: m[1]!, types: [m[2]!.toLowerCase()] };
  if (/^turn all other nontoken creatures face down$/i.test(s)) return { a: "faceCachee" };
  // Living Lore : la carte reste liée à la créature (« the exiled card »).
  if (/^exile an instant or sorcery card from your graveyard$/i.test(s)) return { a: "exilerDuCimetiere", types: ["Instant", "Sorcery"] };
  // Sin, Unending Cataclysm.
  if (/^remove all counters from any number of artifacts, creatures, and enchantments\. ~ enters with X \+1\/\+1 counters on it, where X is twice the number of counters removed this way$/i.test(s)) return { a: "retirerChoisis", fois: 2 };
  if ((m = /^it becomes your choice of (.+?)(?: in addition to its other types)?$/i.exec(s))) {
    const formes = m[1]!.split(/, or |, /).map((f) => /^an? (\d+)\/(\d+) ([A-Za-z ]*?)creature(?: with ([a-z ]+))?$/.exec(f));
    if (formes.length < 2 || formes.some((f) => !f)) return null;
    return {
      a: "forme",
      formes: formes.map((f) => {
        const mots = f![3]!.trim().split(" ").filter(Boolean);
        return { power: +f![1]!, toughness: +f![2]!, motsCles: f![4] ? [f![4]] : [], types: mots.filter((x) => /^artifact$/i.test(x)).map(() => "Artifact"), sousTypes: mots.filter((x) => !/^artifact$/i.test(x)) };
      }),
    };
  }
  return null;
}

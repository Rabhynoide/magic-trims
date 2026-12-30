/**
 * Permanents qui meurent, vont au cimetière ou quittent le champ de bataille : ce que les autres lecteurs ne lisent pas, en dernier recours.
 *
 * Entrées, qui ne changent jamais une lecture existante :
 *   - `reecrireLigneMort` (la ligne d'un déclencheur) : l'événement ou sa condition, dits autrement (`LIGNES`) ;
 *   - `corpsMort` (corps d'un déclencheur) : la même chose dite autrement (`REECRITURES`), ou deux branches selon ce qu'était l'objet parti (`ifEtait`) ;
 *   - `lireMort` (une phrase) : effets propres à cette famille, exécutés par `spell-exec/morts.ts`.
 */
import { parsePermanentFilter, permanentLabel } from "../effects-filters.js";
import { offsetTargets } from "../effects-match.js";
import { knownKeyword } from "../effects-support.js";
import type { Amount, Effect, PermanentFilter, SpellEffects, TargetSpec } from "../effects-types.js";
import { parseStaticCondition } from "../statics.js";
import { parseSpellEffects } from "../effects.js";
import { quantityOf } from "../effects-variable.js";
import { keywordList, NUMBER_WORDS } from "../text.js";
import { parsePermanentAbilities } from "../triggers.js";
import type { Lecture } from "./contexte.js";

type Reecriture = [RegExp, string | ((...a: string[]) => string)];
type Corps = { effects: SpellEffects; optional: boolean };

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const appliquer = (texte: string, liste: Reecriture[]): string => liste.reduce((x, [re, par]) => x.replace(re, par as string), texte);

// --- La ligne du déclencheur -----------------------------------------------------------------------

const LIGNES: Reecriture[] = [
  // Tom, Bert, and William : un nom au pluriel, une seule créature.
  [/^When ~ die, if they were (.+?), return them to the battlefield\. They're (.+)$/i, "When ~ dies, if it was $1, return it to the battlefield. It's $2"],
  // Fang, Princess Yue : « if he wasn't a Spirit ».
  [/^(When ~ (?:dies|leaves the battlefield), if )(?:he|she) (was|wasn't|had)\b/i, "$1it $2"],
  // Mongrel Pack, Cathedral Membrane : la circonstance fait partie de l'événement (603.2).
  [/^(When ~ dies) during combat, /i, "$1 while it's combat, "],
  // Verdant Succession ; Valkyrie's Call.
  [/^(Whenever an? )(white|blue|black|red|green) nontoken /i, "$1nontoken $2 "],
  [/^(Whenever an? nontoken), (non-[A-Z][a-z]+ creature)/, "$1 $2"],
  // Hawkeye : la source des blessures (« dealt damage by ~ this turn »).
  [/^(Whenever a creature)( an opponent controls)? dies, if ~ dealt damage to it this turn, /i, "$1$2 dealt damage by ~ this turn dies, "],
  // Les Genju : « When enchanted Plains is put into a graveyard ».
  [/^(When enchanted )(?:Plains|Island|Swamp|Mountain|Forest) (is put into a graveyard)/i, "$1land $2"],
  // Body Launderer, Colfenor : la carte comparée à la créature morte.
  [/^(When ~ dies, .*\bcreature card) with equal or lesser (power|toughness)\b/i, "$1 with $2 less than or equal to ~'s $2"],
  [/^(Whenever [^,]* dies, .*\bcreature card) with lesser (power|toughness)\b/i, "$1 with $2 less than event's $2"],
  // Lembas : « its owner shuffles it into their library » (le cimetière de son propriétaire).
  [/^(When ~ (?:dies|is put into (?:a|your) graveyard from the battlefield), )its owner shuffles it into their library\.?$/i, "$1shuffle ~ from your graveyard into your library."],
  [/^(When ~ (?:dies|is put into (?:a|your) graveyard from the battlefield), you may )shuffle ~ into your library\.?$/i, "$1shuffle ~ from your graveyard into your library."],
  // Enormous Energy Blade.
  [/^(Whenever )~( becomes attached to a creature, )tap that creature\.?$/i, "$1~$2tap equipped creature."],
  // Jaws : rien. Shimmering Glasskite, Glyph Keeper, Jetting Glasskite : le sort ou la capacité qui la cible.
  [/^(Whenever ~ becomes the target of a spell or ability for the first time each turn, )counter that spell or ability\.?$/i, "$1counter it."],
  // Retromancer, Lava Runner : le contrôleur du sort ou de la capacité est le joueur de l'événement.
  [/^(Whenever ~ becomes the target of a spell or ability, ~ deals \d+ damage to )that spell or ability's controller\.?$/i, "$1that player."],
  [/^(Whenever ~ becomes the target of a spell or ability, )that spell or ability's controller sacrifices /i, "$1that player sacrifices "],
  // Phyrexian Devourer.
  [/^(When ~'s power is \d+ or greater, )sacrifice it\b/i, "$1sacrifice ~"],
  // Evin : avec « only once each turn », un seul sacrifice suffit.
  [/^Whenever one or more players sacrifice one or more creatures, (.+ This ability triggers only once each turn\.)$/i, "Whenever a player sacrifices a creature, $1"],
  // Plague Wight.
  [/^(Whenever ~ becomes blocked, )each creature blocking it gets /i, "$1creatures blocking ~ get "],
];

/** L'événement redit, ou la ligne telle quelle. */
export function reecrireLigneMort(ligne: string): string {
  return appliquer(ligne, LIGNES);
}

// --- Corps -----------------------------------------------------------------------------------------

const REECRITURES: Reecriture[] = [
  // Weatherlight Compleated ; Blood Spatter Analysis ; Amalia.
  [/\bThen (draw a card|sacrifice it|[^.,]+) if (?:it|~) has (\w+) or more (\S+) counters on it\. If it doesn't, (.+)$/i, (_, a, n, k, b) => `Then if ~ has ${n} or more ${k} counters on it, ${a}. Otherwise, ${b}`],
  [/^mill a card and (put a \S+ counter on ~)\. Then sacrifice it if it has (\w+) or more (\S+) counters on it\. /i, "mill a card. $1. Then if ~ has $2 or more $3 counters on it, sacrifice ~. "],
  // Haunted Angel.
  [/^exile it and (each other player creates )/i, "Exile it. $1"],
  // Roalesk.
  [/^proliferate, then proliferate again\.?$/i, "Proliferate. Proliferate."],
  // Brood of Cockroaches.
  [/^at the beginning of the next end step, (you lose \d+ life) and return ~ to your hand\.?$/i, "$1 at the beginning of the next end step. Return ~ to your hand at the beginning of the next end step."],
  // Hoarding Dragon, Watcher for Tomorrow, Fear of Abduction, Parallax Nexus, The Spot (607.2a).
  [/\bput the exiled card into its owner's hand\b/i, "return the exiled card to its owner's hand"],
  [/^put each card exiled with (?:it|~) into its owner's hand\.?$/i, "Return each card exiled with ~ to its owner's hand."],
  [/^each player returns to their hand all cards they own exiled with (?:it|~)\.?$/i, "Return each card exiled with ~ to its owner's hand."],
  [/^put (?:it|him|her) on the bottom of (?:its|his|her) owner's library\. If you do, return the exiled cards to their owners' hands\.?$/i, "Put it on the bottom of its owner's library. If you do, return all cards exiled with ~ to their owner's hand."],
  // Realm Razer, Underworld Sentinel, Day of the Dragons, Clone Shell.
  [/^return the exiled cards to the battlefield tapped under their owners' control\.?$/i, "Return all cards exiled with ~ to the battlefield tapped under their owners' control."],
  [/^put all cards exiled with (?:it|~) onto the battlefield\.?$/i, "Return all cards exiled with ~ to the battlefield under your control."],
  [/\bThen return the exiled cards to the battlefield under your control\.?$/i, "Return all cards exiled with ~ to the battlefield under your control."],
  [/^turn the exiled card face up\. If it's a creature card, put it onto the battlefield under your control\.?$/i, "Return all creature cards exiled with ~ to the battlefield under your control."],
  // Barishi, Elvish Soultiller.
  [/^exile it, then (shuffle all creature cards )/i, "Exile it. $1"],
  [/\bshuffle all creature cards of that type from\b/i, "shuffle all creature cards of the chosen type from"],
  // Hidetsugu and Kairi.
  [/^(exile the top card of your library\. Target opponent loses life equal to )its mana value\./i, "$1that card's mana value."],
  // Cinderheart Giant.
  [/^(?:it|~) deals (\d+) damage to a creature an opponent controls chosen at random\.?$/i, "Choose a creature an opponent controls at random. ~ deals $1 damage to it."],
  // Splinter.
  [/^you and another target player each draw a card\.?$/i, "You draw a card. Another target player draws a card."],
  // Ao, the Dawn Sky.
  [/\beach permanent you control that's a creature or Vehicle\b/i, "each creature and Vehicle you control"],
  // Yosei.
  [/^(target player skips their next untap step\. Tap up to \w+ target permanents) that player controls\.?$/i, "$1 they control."],
  // Genku : « Create a creature token with those characteristics. • 2/2 white Fox with vigilance. ».
  [/^(choose one that hasn't been chosen this turn)\. Create a creature token with those characteristics\.( •.+)$/i, (_, a, modes) => `${a} — ${modes.trim().replace(/• (\d+\/\d+ [a-z]+ [A-Z][a-z]+)( with [^.•]+)?/g, (_x: string, corps: string, avec?: string) => `• Create a ${corps} creature token${avec ?? ""}`)}`],
  // Bogardan Phoenix.
  [/\breturn it to the battlefield under your control and put a (\S+) counter on it\b/i, "return it to the battlefield under your control with a $1 counter on it"],
  // Fang, Hellcat.
  // Suivi d'une phrase sur ce que la carte devient ; seul, « return ~ … » peut être le corps d'une capacité retardée (`retardes-objet.ts`).
  [/^return ~ to the battlefield under your control(?=\. (?:He|She|It)'s )/i, "return it to the battlefield under your control"],
  [/^return (?:her|him) to the battlefield under (?:(?:her|his) (?=owner))?/i, (x) => `return it to the battlefield under ${/(?:her|his) $/i.test(x) ? "its " : ""}`],
  [/\bcounter on (?:her|him)\. She loses all\b/i, "counter on it. It loses all"],
  [/\. (?:He|She|They)'s (an? [A-Z][a-z]+ in addition to )(?:his|her) other types\b/, ". It's $1its other types"],
  // Retched Wretch.
  [/^(return it to the battlefield under its owner's control) and it loses all abilities\.?$/i, "$1. It loses all abilities."],
  // Old-Growth Troll : la tournure de Harold and Bob.
  [/^return it to the battlefield\. (It's an Aura enchantment with enchant .+? and "Enchanted [a-z]+ (?:has|gains) .+)"\.?$/i, "Return it to the battlefield. $1\" ~ loses all other abilities."],
  // Ich-Tekik.
  [/^(put a \+1\/\+1 counter on ~) and (a \+1\/\+1 counter on each [^.]+)\.?$/i, "$1. Put $2."],
  // Gimli : déclenchement réflexe (603.12), cible choisie alors.
  [/\bWhen this ability resolves for the third time this turn, /i, "Troisieme resolution : "],
  // Bounty Board.
  [/^each of its controller's opponents draws a card and gains (\d+) life\.?$/i, "Each of that player's opponents draws a card and gains $1 life."],
  // The Ghoul.
  [/\bIf that player is you, (create a Treasure token)\.?$/i, "Si ce joueur est toi, $1."],
  // Tergrid.
  [/^you may put that card from a graveyard onto the battlefield under your control\.?$/i, "you may put that card onto the battlefield under your control."],
  // Ambitious Augmenter.
  [/^(create an? [^."]+? token), then put ~'s counters on that token\.?$/i, "$1 avec les marqueurs de ~."],
  // Amalia.
  [/\bThen destroy all other creatures if its power is exactly 20\.?$/i, "Then if ~'s power is exactly 20, destroy all other creatures."],
  // Prize Pig.
  [/\bThen if there are (\w+) or more (\S+) counters on ~, remove those counters and untap it\.?$/i, "Then if ~ has $1 or more $2 counters on it, remove all $2 counters from ~ and untap ~."],
  // Death to Our Enemies : « it » est la source sacrifiée.
  [/^(sacrifice )it(\. When you do, )it (deals \d+ damage divided )/i, "$1~$2~ $3"],
  // Political Triumph.
  [/^sacrifice it, draw a card, and (put a \+1\/\+1 counter on each creature you control)\.?$/i, "Sacrifice ~. Draw a card. $1."],
  // Avatar Destiny.
  [/^(mill cards equal to its power\. Return ~ to its owner's hand) and up to one creature card milled this way to the battlefield under your control\.?$/i, "$1. Put up to one creature card milled this way onto the battlefield under your control."],
  // Omarthis.
  [/^manifest a number of cards from the top of your library equal to the number of counters on it\.?$/i, "Manifest the top X cards of your library, where X is the number of counters on it."],
  // Grim Giganotosaurus : « destroy all artifacts and creatures other than ~ ».
  [/^destroy all artifacts and creatures other than ~\.?$/i, "destroy all other artifacts and creatures."],
  // Dream Fighter.
  [/^~ and that creature phase out\.?$/i, "~ phases out. That creature phases out."],
  // The Destined White Mage.
  [/^(put a \+1\/\+1 counter on target creature you control)\. If (you have a full party), put three \+1\/\+1 counters on that creature instead\.?$/i, "$1. Deux de plus si $2."],
  // King of the Oathbreakers.
  [/^it phases out\.?$/i, "that creature phases out."],
];

const NOTE = "etait";

/** Ce qu'était l'objet parti : « attacking », « a Cleric », « had a death counter on it ». */
function qualiteDeLEvenement(texte: string): PermanentFilter | null {
  const t = texte.trim();
  if (/^was attacking$/i.test(t)) return parsePermanentFilter("attacking creature");
  const marqueur = /^had an? (\S+) counter on it$/i.exec(t);
  if (marqueur) return parsePermanentFilter(`creature with a ${marqueur[1]!} counter on it`);
  const m = /^was an? ((?:[A-Z][a-z]+)(?: or [A-Z][a-z]+)?|legendary creature|artifact|enchantment)$/.exec(t);
  if (!m) return null;
  const types = m[1]!.split(" or ").map((x) => parsePermanentFilter(x));
  return types.length === 1 ? types[0]! : types.every((x) => x !== null) ? { types: [], notTypes: [], anyOf: types as PermanentFilter[] } : null;
}

/** Deux branches lues à part : `a` si l'objet n'était pas `filtre` (ou toujours), `b` s'il l'était. */
function branches(a: string, siA: "etait" | "netait" | "toujours", b: string, siB: "etait" | "netait", filtre: PermanentFilter, parse: (t: string) => Corps | null): Corps | null {
  const lue = (texte: string, quand: typeof siA, debut: number): { targets: TargetSpec[]; effects: Effect[] } | null => {
    const lu = parse(texte);
    if (!lu || lu.effects.unknown.length > 0 || lu.effects.effects.length === 0 || lu.effects.modes) return null;
    // Un paiement ou un « unless » porté par la capacité entière ne vaudrait que pour une branche.
    if (Object.keys(lu).some((k) => k !== "effects" && k !== "optional" && (lu as unknown as Record<string, unknown>)[k] !== undefined)) return null;
    let effets = offsetTargets(lu.effects.effects, debut);
    if (lu.optional) effets = [{ type: "commeJoueur", who: "you", facultatif: "faire ce que dit la capacité ?", effets }];
    if (quand !== "toujours") effets = effets.map((e) => ({ ...e, ifEtait: { filtre, ...(quand === "netait" ? { non: true as const } : {}) } }) as Effect);
    return { targets: lu.effects.targets, effects: effets };
  };
  const x = lue(a, siA, 0);
  const y = x && lue(b, siB, x.targets.length);
  if (!x || !y) return null;
  // « You may … if you do » d'une branche facultative : sans cible, elle est faite par `commeJoueur`.
  if (y.targets.length > 0 && y.effects.some((e) => e.type === "commeJoueur")) return null;
  return { effects: { targets: [...x.targets, ...y.targets], effects: [...x.effects, ...y.effects], unknown: [] }, optional: false };
}

/** Le corps d'un déclencheur que rien d'autre ne lit. */
export function corpsMort(texte: string, parse: (t: string) => Corps | null): Corps | null {
  const bare = texte.replace(/\.$/, "");
  let m: RegExpExecArray | null;
  // Garna, Zurgo Stormrender, Bogardan Phoenix : « A if it was attacking. Otherwise, B ».
  if ((m = /^([^.]+?) if it (was attacking|had an? \S+ counter on it)\. Otherwise, (.+)$/i.exec(bare))) {
    const filtre = qualiteDeLEvenement(m[2]!);
    const lu = filtre && branches(`${m[1]!}.`, "etait", `${appliquer(m[3]!, REECRITURES)}.`, "netait", filtre, parse);
    if (lu) return lu;
  }
  // Overgrowth Elemental, Venom, Taborax : « A. If that creature was a Cleric, B » ; Uglúk : « … instead ».
  if ((m = /^(.+?)\. If (?:that creature|it) (was an? [^,]+), (.+?)( instead)?$/i.exec(bare)) && !/\bif\b/i.test(m[1]!)) {
    const filtre = qualiteDeLEvenement(m[2]!);
    const lu = filtre && branches(`${m[1]!}.`, m[4] ? "netait" : "toujours", `${m[3]!}.`, "etait", filtre, parse);
    if (lu) return lu;
  }
  // Flitting Guerrilla : un seul « you may », porté par l'effet (`commeJoueur`).
  if (/\. Then you may /i.test(bare) && (bare.match(/\bmay\b/gi) ?? []).length === 1) {
    const lu = parseSpellEffects(cap(texte), "~");
    if (lu.unknown.length === 0 && lu.effects.at(-1)?.type === "commeJoueur" && !lu.modes) return { effects: lu, optional: false };
  }
  const reecrit = appliquer(texte, REECRITURES);
  if (reecrit === texte) return null;
  const lu = parse(reecrit) ?? parse(cap(reecrit));
  return lu && lu.effects.unknown.length === 0 && (lu.effects.effects.length > 0 || !!lu.effects.modes) ? lu : null;
}

// --- Une phrase ------------------------------------------------------------------------------------

/** Phrases que rien d'autre ne lit (dernier recours de `parseSpellEffects`). */
export function lireMort(c: Lecture, brute: string): boolean {
  const { result } = c;
  const phrase = brute.trim().replace(/\.$/, "");
  const pousser = (...e: Effect[]): true => {
    result.effects.push(...e);
    return true;
  };
  let m: RegExpExecArray | null;

  // --- Bibliothèque et exil ---
  if ((m = /^(?:then )?shuffle all (.+?) cards( of the chosen type)? from your graveyard into your library$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(m[1]!);
    if (!filtre) return false;
    return pousser({ type: "cimetiereDansBibliotheque", filtre, ...(m[2] ? { duTypeChoisi: true as const } : {}) });
  }
  if (/^return (?:all|each) cards? exiled with ~ to its owner's hand$/i.test(phrase)) return pousser({ type: "exileesReviennent", vers: "hand" });
  if (/^return all cards exiled with ~ to the battlefield tapped under their owners' control$/i.test(phrase)) return pousser({ type: "exileesReviennent", vers: "battlefield", engagees: true });
  // Arashin Sovereign, Diver Skaab : le choix se fait à la résolution (608.2d).
  if ((m = /^put (it|that card) on your choice of the top or bottom of its owner's library$/i.exec(phrase))) {
    const lus = ["top", "bottom"].map((ou) => c.readAlone(`Put it on ${ou === "top" ? "top" : "the bottom"} of its owner's library`));
    if (lus.some((l) => !l || l.targets.length > 0 || l.effects.length === 0)) return false;
    return pousser({ type: "choixDuJoueur", who: "you", options: [{ label: "Au-dessus de la bibliothèque", effets: lus[0]!.effects }, { label: "Au-dessous de la bibliothèque", effets: lus[1]!.effects }] });
  }

  // --- Cartes comparées à la créature de l'événement ---
  if ((m = /^(?:then )?return (an? .*?)card with lesser mana value than the creature that died from your graveyard to your hand$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(m[1]!.replace(/^an? /i, "").trim());
    return !!filtre && pousser({ type: "carteSelonEvenement", zone: "graveyard", vers: "hand", filtre, carte: "manaValue", cmp: "lt", evenement: "manaValue" });
  }
  if ((m = /^put an? (.+?) card with (mana value|power|toughness) (less than|less than or equal to) that creature's (mana value|power|toughness) from your hand onto the battlefield$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(m[1]!);
    const cle = (t: string) => (/^mana/i.test(t) ? "manaValue" : t.toLowerCase()) as "manaValue" | "power" | "toughness";
    return !!filtre && pousser({ type: "carteSelonEvenement", zone: "hand", vers: "battlefield", filtre, carte: cle(m[2]!), cmp: /equal/i.test(m[3]!) ? "le" : "lt", evenement: cle(m[4]!) });
  }

  // --- La carte qui revient ---
  const dernier = result.effects.at(-1);
  if (dernier?.type === "returnEventCard" && (m = /^it loses all abilities(?: and gains ([a-z, ]+))?$/i.exec(phrase))) {
    const motsCles = m[1] ? keywordList(m[1]) : [];
    if (m[1] && (motsCles.length === 0 || !motsCles.every((k) => knownKeyword(k.toLowerCase())))) return false;
    return pousser({ type: "revenueDevient", perd: true, ...(motsCles.length > 0 ? { motsCles } : {}) });
  }
  // Valkyrie's Call : « It has flying and is an Angel in addition to its other types ».
  if (dernier?.type === "returnEventCard" && (m = /^it has ([a-z ]+) and is an? ([A-Z][a-z]+) in addition to its other types$/i.exec(phrase))) {
    const motsCles = keywordList(m[1]!);
    if (motsCles.length === 0 || !motsCles.every((k) => knownKeyword(k.toLowerCase()))) return false;
    return pousser({ type: "revenueDevient", motsCles, typesEnPlus: [m[2]!] });
  }
  // Vengeful Strangler, Accursed Witch, Radiant Grace (303.4f, 712.14a).
  if ((m = /^return (?:it|~) to the battlefield( transformed)? under your control attached to target (.+)$/i.exec(phrase))) {
    const transformee = m[1] ? { transformee: true as const } : {};
    if (/^opponent$/i.test(m[2]!)) return pousser({ type: "revientAttachee", target: c.target({ label: "adversaire", player: true, opponent: true }), ...transformee });
    const permanent = parsePermanentFilter(m[2]!);
    return !!permanent && pousser({ type: "revientAttachee", target: c.target({ label: permanentLabel(permanent), permanent }), ...transformee });
  }

  // --- Auras qui reviennent attachées (303.4f) ---
  if (/^that creature's controller returns ~ from its owner's graveyard to the battlefield$/i.test(phrase)) return pousser({ type: "auraRevient", par: "event" });
  if (/^choose a creature at random ~ can enchant$/i.test(phrase) && /^return ~ to the battlefield attached to that creature\.?$/i.test((c.sentences[c.index + 1] ?? "").trim())) {
    c.followUps.push(/^return ~ to the battlefield attached to that creature$/i);
    return pousser({ type: "auraRevient", par: "hasard" });
  }
  if ((m = /^return ~ from your graveyard to the battlefield attached to (?:an? )(creature that shares a creature type with that creature)$/i.exec(phrase))) {
    return pousser({ type: "auraRevient", par: "you", hotes: { types: ["creature"], notTypes: [], partage: { avec: "event" } } });
  }

  // Bronzehide Lion : la capacité entre guillemets est celle de l'Aura, pas du permanent enchanté.
  if (dernier?.type === "returnEventCard" && (m = /^it's an Aura enchantment with enchant (.+?) and "([^"]+?),?" and it loses all other abilities$/i.exec(phrase))) {
    const enchant = parsePermanentFilter(m[1]!);
    const grant = m[2]!.replace(/\.?$/, ".");
    if (!enchant || parsePermanentAbilities(grant, "~", "Enchantment — Aura").unknown.length > 0) return false;
    dernier.asAura = { enchant, grant, propre: true };
    return true;
  }
  // The Spot : la suite n'a lieu que si sa carte est allée dans la bibliothèque (608.2c).
  if (dernier?.type === "eventCardToHand" && dernier.libraryBottom && /^if you do, return all cards exiled with ~ to their owner's hand$/i.test(phrase)) return pousser({ type: "exileesReviennent", vers: "hand", siRangee: true });
  // Vraska, the Silencer : elle garde ses capacités et ses autres sous-types d'artefact, pas ses types de créature (205.1a).
  if (dernier?.type === "returnEventCard" && (m = /^it's an? ([A-Z][a-z]+) (artifact|enchantment) with "([^"]+?),?" and it loses all other card types$/i.exec(phrase))) {
    const capacite = m[3]!.replace(/\.?$/, ".");
    if (parsePermanentAbilities(capacite, "~", cap(m[2]!)).unknown.length > 0) return false;
    return pousser({ type: "revenueDevient", types: [cap(m[2]!.toLowerCase())], typesEnPlus: [m[1]!], capacite });
  }
  // Death to Our Enemies : autant d'emplacements que de blessures, sur deux ou trois cibles différentes au plus (601.2d).
  if ((m = /^(~ deals \d+ damage divided as you choose among )(?:one or (two)|one, two, or (three)|up to (two|three)) targets$/i.exec(phrase))) {
    const lu = c.readAlone(`${m[1]!}any number of targets`);
    if (!lu || lu.targets.length !== 1 || lu.effects.length !== 1 || lu.effects[0]!.type !== "damageDivided" || !lu.targets[0]!.repeatable) return false;
    const debut = result.targets.length;
    c.target({ ...lu.targets[0]!, maxDistinct: NUMBER_WORDS[(m[2] ?? m[3] ?? m[4])!.toLowerCase()]! });
    return pousser(...offsetTargets(lu.effects, debut));
  }
  // Donatello.
  if ((m = /^put (?:its|those) counters on (up to one )?target (.+)$/i.exec(phrase))) {
    const permanent = parsePermanentFilter(m[2]!);
    return !!permanent && pousser({ type: "counterEventTo", target: c.target({ label: permanentLabel(permanent), permanent, ...(m[1] ? { upTo: true } : {}) }) });
  }
  // Omarthis (701.40e : une carte à la fois).
  if ((m = /^manifest the top (.+?) cards of your library(?:, where X is (.+))?$/i.exec(phrase))) {
    const nombre = m[2] ? (/^the number of counters on it$/i.test(m[2]) ? ({ q: { count: { kind: "selfCounters", counter: "*" } } } as Amount) : quantityOf(m[2], -1)) : (NUMBER_WORDS[m[1]!.toLowerCase()] ?? null);
    return nombre !== null && pousser({ type: "manifest", who: "you", nombre });
  }
  // Dread Tiller.
  if ((m = /^put an? (.+?) card from your hand or graveyard onto the battlefield tapped$/i.exec(phrase))) {
    const filter = parsePermanentFilter(m[1]!);
    return !!filter && pousser({ type: "deplacerCarte", zones: ["hand", "graveyard"], filter, to: "battlefield", engagee: true });
  }
  // Flitting Guerrilla : « Then you may exile ~. When you do, … » : le choix à la résolution, puis le déclenchement réflexe (603.12).
  if ((m = /^then you may (.+)$/i.exec(phrase))) {
    const suite = /^when you do, (.+)$/i.exec((c.sentences[c.index + 1] ?? "").trim().replace(/\.$/, ""));
    const lu = /^exile ~$/i.test(m[1]!) ? { targets: [], effects: [{ type: "exileSelfPermanent" } as Effect] } : c.readAlone(cap(m[1]!));
    const puis = suite && c.readAlone(cap(suite[1]!));
    if (!lu || lu.targets.length > 0 || lu.effects.length === 0 || !puis || puis.effects.length === 0) return false;
    c.followUps.push(/^when you do, /i);
    return pousser({ type: "commeJoueur", who: "you", facultatif: "faire ce que dit la capacité ?", effets: [...lu.effects, { type: "reflexive", effects: { targets: puis.targets, effects: puis.effects, unknown: [] } }] });
  }

  // --- Divers ---
  if (/^counter all abilities your opponents control$/i.test(phrase)) return pousser({ type: "contrerCapacitesAdverses" });
  if (/^cast ~ from your graveyard$/i.test(phrase)) return pousser({ type: "lancerSourceDuCimetiere" });
  if ((m = /^(create .+? token) avec les marqueurs de ~$/i.exec(phrase))) {
    const lu = c.readAlone(cap(m[1]!));
    return !!lu && lu.targets.length === 0 && lu.effects.length > 0 && pousser({ type: "jetonAvecMarqueurs", jeton: lu.effects });
  }
  if ((m = /^Troisieme resolution : (.+)$/i.exec(phrase))) {
    const lu = c.readAlone(cap(m[1]!));
    return !!lu && lu.effects.length > 0 && pousser({ type: "reflexive", effects: { targets: lu.targets, effects: lu.effects, unknown: [] }, ifNthResolution: 3 });
  }
  // Bounty Board : les adversaires du contrôleur de la créature morte.
  if ((m = /^each of that player's opponents (draws a card and gains \d+ life)$/i.exec(phrase))) {
    const lu = c.readAlone(`Each player ${m[1]!}`);
    if (!lu || lu.targets.length > 0) return false;
    const effets = lu.effects.map((e) => ({ ...e, who: "you" }) as Effect);
    return pousser({ type: "commeJoueur", who: "adversairesDeLui", effets });
  }
  // Faces of the Past.
  if ((m = /^(tap all .+?) or (untap all .+)$/i.exec(phrase))) {
    const lus = [m[1]!, m[2]!].map((t) => c.readAlone(cap(t)));
    if (lus.some((l) => !l || l.targets.length > 0 || l.effects.length === 0)) return false;
    return pousser({ type: "choixDuJoueur", who: "you", options: [{ label: "Engager", effets: lus[0]!.effects }, { label: "Dégager", effets: lus[1]!.effects }] });
  }
  // The Ghoul : le joueur visé est le contrôleur de la capacité.
  if ((m = /^si ce joueur est toi, (.+)$/i.exec(phrase))) {
    const cible = result.targets.findIndex((t) => t.player);
    const lu = c.readAlone(cap(m[1]!));
    if (cible < 0 || !lu || lu.targets.length > 0) return false;
    return pousser(...lu.effects.map((e) => ({ ...e, ifTargetIs: { target: cible, toi: true } }) as Effect));
  }
  // The Destined White Mage : trois marqueurs au lieu d'un.
  if ((m = /^deux de plus si (.+)$/i.exec(phrase))) {
    const cond = parseStaticCondition(m[1]!);
    if (!cond || dernier?.type !== "counterTarget" || dernier.count !== 1) return false;
    result.effects.splice(-1, 1, { ...dernier, ifCond: cond, condNon: true, condNote: NOTE } as Effect, { ...dernier, count: 3, ifCond: cond, condNote: NOTE } as Effect);
    return true;
  }
  // Vengeance Mission : « That player loses 2 life instead if there are seven or more quest counters on ~ » (remplace la perte d'avant).
  if ((m = /^that player loses (\d+) life instead if (.+)$/i.exec(phrase))) {
    const cond = parseStaticCondition(m[2]!);
    if (!cond || dernier?.type !== "life" || typeof dernier.who !== "object" || !("target" in dernier.who)) return false;
    result.effects.splice(-1, 1, { ...dernier, ifCond: cond, condNon: true, condNote: NOTE } as Effect, { ...dernier, amount: -parseInt(m[1]!, 10), ifCond: cond, condNote: NOTE } as Effect);
    return true;
  }
  // Splinter : un autre joueur que toi.
  if ((m = /^another target player draws a card$/i.exec(phrase))) return pousser({ type: "draw", who: { target: c.target({ label: "autre joueur", player: true, autreQueToi: true }) }, count: 1 });
  return false;
}

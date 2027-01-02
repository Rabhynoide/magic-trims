/** Petits lecteurs partagés : jetons, copies, surcharge, escalade. */
import { NUMBER_WORDS } from "./text.js";
import { counterKey } from "./counters.js";
import { knownKeyword } from "./effects-support.js";
import { parsePermanentAbilities } from "./triggers.js";
import { COLORS, amount, parsePermanentFilter, permanentLabel, playerTarget } from "./effects-filters.js";
import type { AdditionalCost, CopyExcept, PermanentFilter, SpellEffects, TargetSpec, TokenSpec } from "./effects-types.js";

/** Clé du marqueur nommé dans un texte Oracle (voir counters.ts) ; garde son ancien nom pour les lecteurs de motifs. */
export const counterKind = counterKey;

/**
 * Ce que touchent des blessures de zone : « creature without flying and each player », « other creature », « creature and planeswalker
 * your opponents control », « opponent and each creature and planeswalker they control ». `null` si une partie n'est pas lue
 * (« that player controls », « it blocked », « creature dealt damage this way »).
 */
export function parseDamageGroup(text: string): { permanents: PermanentFilter[]; players?: "all" | "opponents"; other?: boolean } | null {
  let t = text.trim();
  // Battle-Scarred Goblin, Warpath : « creature blocking it », « creature it blocked this turn ».
  if (/\b(?:blocking|blocked)\b/i.test(t) && /\b(?:it|~|combat|turn)\b/i.test(t)) {
    const face = parsePermanentFilter(t);
    return face?.face ? { permanents: [face] } : null;
  }
  if (/\b(?:target|that|those|this way|chosen|defending|blocked(?! creatures?\b)|blocking it)\b/i.test(t.replace(/ of the chosen color\b/i, ""))) return null;
  let controller: PermanentFilter["controller"];
  const suffix = / (they control|your opponents control|an opponent controls|you don't control|you control)$/i.exec(t);
  if (suffix) {
    controller = /^you control$/i.test(suffix[1]!) ? "you" : /^you don't/i.test(suffix[1]!) ? "notYou" : "opponent";
    t = t.slice(0, suffix.index);
  }
  let other = false;
  let players: "all" | "opponents" | undefined;
  const permanents: PermanentFilter[] = [];
  for (let item of t.split(/,\s*(?:and\s+)?|\s+and\s+(?:each\s+)?/).map((x) => x.trim()).filter(Boolean)) {
    item = item.replace(/^each /i, "");
    if (/^(?:other )(creatures?)$/i.test(item) || /^other\b/i.test(item)) {
      other = true;
      item = item.replace(/^other /i, "");
    }
    if (/^players?$/i.test(item)) players = "all";
    else if (/^(?:of )?(?:your )?opponents?$/i.test(item)) players = "opponents";
    else {
      const filter = parsePermanentFilter(item);
      if (!filter) return null;
      permanents.push(controller ? { ...filter, controller } : filter);
    }
  }
  if (!players && permanents.length === 0) return null;
  // « each creature and each player » : « each player » comprend déjà les adversaires.
  return { permanents, ...(players ? { players } : {}), ...(other ? { other: true } : {}) };
}

/** Cibles de blessures : « any target », « target creature or planeswalker »… */
export function damageTarget(text: string): TargetSpec | null {
  const t = text.toLowerCase();
  if (t === "any target") {
    return { label: "n'importe quelle cible", player: true, permanent: { types: ["creature", "planeswalker", "battle"], notTypes: [] } };
  }
  // Invasion of Ulgrotha : « ~ deals 3 damage to any other target » (pas la source elle-même, 115.10).
  if (t === "any other target") {
    return { label: "n'importe quelle autre cible", player: true, permanent: { types: ["creature", "planeswalker", "battle"], notTypes: [] }, another: true };
  }
  if (t === "target player" || t === "target opponent") return playerTarget(t);
  if (t === "target player or planeswalker" || t === "target opponent or planeswalker") {
    // Chandra, Fire Artisan : « opponent » exclut le lanceur et ses coéquipiers (102.3).
    const adversaire = t.startsWith("target opponent");
    return { label: `${adversaire ? "adversaire" : "joueur"} ou planeswalker`, player: true, ...(adversaire ? { opponent: true } : {}), permanent: { types: ["planeswalker"], notTypes: [] } };
  }
  // Craig Boone : « up to one target creature ».
  const m = /^(up to one )?(?:(another|other) )?target (.+)$/.exec(t);
  // « target non-Dragon creature » (Glorybringer) : le sous-type exclu garde sa majuscule (même longueur qu'en minuscules).
  const filter = m && parsePermanentFilter(text.slice(text.length - m[3]!.length));
  // Duggan : « another target creature » (pas la source, 115.10).
  return filter ? { label: permanentLabel(filter), permanent: filter, ...(m[2] ? { another: true } : {}), ...(m[1] ? { upTo: true } : {}) } : null;
}

/** Jetons prédéfinis (111.10) que le moteur sait créer : leur définition est dans `NAMED_TOKENS` (reducer.ts). */
export const NAMED_TOKEN_RE = "Treasure|Food|Clue|Blood|Vibranium|Gold|Powerstone|Map|Junk|Lander|Mutagen|Shard|Heartwood";

/** Mots-clés simples qu'une phrase « It has … » peut ajouter à un jeton qui vient d'être créé. */
const TOKEN_KEYWORD = "flying|first strike|double strike|deathtouch|haste|hexproof|indestructible|lifelink|menace|reach|trample|vigilance|defender|flash";

/** « trample, haste, and "At the beginning of the end step, sacrifice this token." » : mots-clés et capacités entre guillemets ; `null` si autre chose. */
export function tokenGrant(text: string): { keywords: string[]; abilities: string[] } | null {
  const abilities = [...text.matchAll(/"([^"]+)"/g)].map((q) => q[1]!.replace(/\.?$/, "."));
  const plain = text.replace(/(?:,? and |, )?"[^"]+"/g, "").trim();
  const words = plain ? plain.split(/, and |, | and /).map((k) => k.trim()) : [];
  if (!words.every((w) => new RegExp(`^(?:${TOKEN_KEYWORD})$`, "i").test(w)) || words.length + abilities.length === 0) return null;
  return { keywords: words.map((k) => k.replace(/^\w/, (c) => c.toUpperCase())), abilities };
}

/** Ce qui peut suivre « with » dans la description d'un jeton : un mot-clé seul ou à nombre / coût (« training », « toxic 1 », « ward {2} »), une protection, ou un mot-clé que le moteur connaît ; jamais un bout de phrase. */
function motCleDeJeton(k: string): boolean {
  return /^(?:first strike|double strike|(?:protection|hexproof) from [a-z ]+|[a-z]+(?: (?:\d+|x|(?:\{[^}]+\})+))?)$/i.test(k) || knownKeyword(k.toLowerCase());
}

export function parseToken(text: string): TokenSpec | null {
  // « 1/1 white Soldier creature token », « 2/2 black Zombie creature tokens with deathtouch »,
  // « legendary 4/4 white Angel creature token », « 2/2 black Wizard Soldier creature token named Cadet ».
  // The Blackjack (Setzer) : « legendary 3/3 colorless Vehicle artifact token with flying and crew 2 » : un artefact non-créature avec force et endurance (301.7).
  const v = /^(legendary )?(\d+)\/(\d+) ((?:[a-z]+ )*)Vehicle artifact tokens?(?: named ([A-Z][\w' -]*?))?(?: with ([^"]+))?$/.exec(text);
  if (v) {
    const colors: string[] = [];
    for (const w of v[4]!.split(/ and |\s+/).filter(Boolean)) {
      if (w === "colorless") continue;
      if (!COLORS[w]) return null;
      colors.push(COLORS[w]!);
    }
    const keywords = v[6] ? v[6].split(/, and |, | and /).map((k) => k.trim().replace(/^\w/, (c) => c.toUpperCase())) : [];
    return { power: v[2]!, toughness: v[3]!, colors, subtypes: ["Vehicle"], keywords, artifact: true, notCreature: true, ...(v[1] ? { legendary: true } : {}), ...(v[5] ? { name: v[5] } : {}) };
  }
  const m = /^(legendary )?(?:(\d+|x)\/(\d+|x) )?(.+?) ((?:artifact |enchantment )*)(land )?creature tokens?(?: named ([A-Z][\w'-]*(?: (?:(?:of|the|and) )*[A-Z][\w'-]*)*(?:, the [A-Z][\w'-]*)?))?(?: with (.+))?$/i.exec(text);
  if (!m) return null;
  // Wrenn and Seven −3 : « a green Treefolk creature token with reach and "This token's power and toughness are each equal to …" » : sans force ni endurance imprimées (0/0), une caractéristique définie par une capacité (604.3).
  if (!m[2] && !/"This token's power and toughness are each equal to [^"]+"/i.test(m[8] ?? "")) return null;
  // Desert Warfare : « 1/1 red, green, and white Sand Warrior » : virgules de la liste des couleurs.
  const words = m[4]!.split(/,? and |,\s*|\s+/).filter(Boolean);
  const colors: string[] = [];
  const subtypes: string[] = [];
  for (const w of words) {
    const lower = w.toLowerCase();
    if (lower === "colorless") continue;
    if (lower === "artifact") return null;
    if (COLORS[lower]) colors.push(COLORS[lower]!);
    else if (/^[A-Z]/.test(w)) subtypes.push(w);
    else return null;
  }
  // Murmuration : « … token with flying named Storm Crow » : le nom après les mots-clés.
  let withText = m[8] ?? "";
  // Jared Carthalion : « … Kavu creature token with trample that's all colors » (105.2) : les cinq couleurs, pas un mot-clé.
  if (/ that(?:'s| are) all colors$/i.test(withText)) {
    withText = withText.replace(/ that(?:'s| are) all colors$/i, "");
    colors.splice(0, colors.length, "W", "U", "B", "R", "G");
  }
  let name = m[7];
  const lateName = !name ? / named ([A-Z][\w'-]*(?: (?:(?:of|the|and) )*[A-Z][\w'-]*)*)$/.exec(withText) : null;
  if (lateName && !withText.includes('"')) {
    name = lateName[1]!;
    withText = withText.slice(0, lateName.index);
  }
  const quoted = [...withText.matchAll(/"([^"]+)"/g)].map((q) => q[1]!.replace(/,$/, "."));
  const plain = withText.replace(/(?:,? and |, )?"[^"]+"/g, "").trim();
  // « … token with "…" for each opponent you have » : la quantité n'est pas un mot-clé (elle est lue ensuite, `parseFactoredQuantity`).
  // « … token with flying for each opponent » non plus : « Flying for each opponent » n'est pas un mot-clé.
  // « … with trample, where X is … » non plus : la définition de X se lit avec le nombre ou la taille des jetons.
  if (/\bfor each\b|\bwhere X is\b/i.test(plain)) return null;
  // Construct a Cosmic Cube : « … with menace and put a plan counter on ~ » : une autre instruction, pas un mot-clé.
  if (/\band (?:put|draw|gain|scry|surveil|investigate|you) /i.test(plain)) return null;
  // Fugitive of the Judoon : « … with ward {2} and a 4/4 white Alien Rhino creature token », Mascot Exhibition : un second jeton, pas un mot-clé.
  if (/(?:^|, |\band )(?:an?|two|three|four|five|X) (?:tapped )?(?:\d+|X)\/(?:\d+|X) /i.test(plain)) return null;
  const keywords = plain ? plain.split(/, and |, | and /).map((k) => k.trim().replace(/^\w/, (c) => c.toUpperCase())) : [];
  // Un reste de phrase (« vigilance that's attacking », « menace if … ») n'est pas un mot-clé : la phrase n'est pas lue, plutôt que lue de travers.
  if (!keywords.every(motCleDeJeton)) return null;
  return { power: (m[2] ?? "0").toUpperCase(), toughness: (m[3] ?? "0").toUpperCase(), colors, subtypes, keywords, ...(quoted.length > 0 ? { abilities: quoted } : {}), artifact: /artifact/.test(m[5]!), ...(m[6] ? { land: true } : {}), ...(/enchantment/.test(m[5]!) ? { enchantment: true } : {}), ...(m[1] ? { legendary: true } : {}), ...(name ? { name } : {}) };
}

/** Lit « except … » d'une copie ; `null` si une partie n'est pas comprise. */
export const COPY_COLORS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };

export function parseCopyExcept(texte: string): CopyExcept | null {
  // Voq, Ezri Dax : « her name is … and she's a legendary Trill in addition to her other types » (le personnage parle de lui).
  const text = texte
    .split(/("[^"]*")/)
    .map((p) => (p.startsWith('"') ? p : p.replace(/\b(?:he|she)'s /g, "it's ").replace(/\b(?:he|she) (?=has |isn't |gains )/g, "it ").replace(/\b(?:his|her) (?=name |other )/g, "its ")))
    .join("");
  // Mirage Phalanx.
  const perd = /^(.+?) and loses (soulbond)$/i.exec(text);
  if (perd) {
    const autres = parseCopyExcept(perd[1]!);
    return autres && { ...autres, perd: [perd[2]!.toLowerCase()] };
  }
  // Kimahri, Lazav, Hulkling : « its name is X, it's legendary in addition to its other types, and it has hexproof and this ability » : le nom se lit à part, le reste par les lectures générales.
  const nom = /(?:^|,? and |, )its name is (~|[A-Z][\w'’-]*(?: [A-Za-z][\w'’-]*)*?(?:, [A-Z][\w'’ -]*?)?)(?=,? and it(?:'s| isn't| has| gains| enters) |, it(?:'s| isn't| has| gains| enters) |$)/.exec(text);
  if (nom) {
    const reste = (text.slice(0, nom.index) + text.slice(nom.index + nom[0].length)).replace(/^\s*(?:,|and)\s+/, "").replace(/\s*(?:,|and)\s*$/, "").trim();
    const autres = reste ? parseCopyExcept(reste) : {};
    if (!autres) return null;
    return { ...autres, name: nom[1]! };
  }
  const lu = parseCopyExceptions(text) ?? parseCopyExceptions(exceptionAuSingulier(text)) ?? parseExceptionsCopie(text);
  // « This token gets … » : la capacité du jeton parle de lui-même (201.5).
  if (lu?.abilities) lu.abilities = lu.abilities.map((l) => (/\bthis token\b/i.test(l) && !capacitesLisibles([l]) ? l.replace(/\bthis token\b/gi, (w) => (/^T/.test(w) ? "This permanent" : "this permanent")) : l));
  return lu;
}

/** « the token has … », « they're … and they aren't legendary » : la forme « it has … », « it's … », hors des guillemets. */
function exceptionAuSingulier(text: string): string {
  return text
    .split(/("[^"]*")/)
    .map((part) =>
      part.startsWith('"')
        ? part
        : part
            .replace(/\bthe tokens? (?:is|are)(n't| not)? /gi, (_, non: string) => (non ? "it isn't " : "it's "))
            .replace(/\bthe tokens? (?:has|have) /gi, "it has ")
            .replace(/\bthey(?:'re not| aren't) /gi, "it isn't ")
            .replace(/\bthey're /gi, "it's ")
            .replace(/\bthey have /gi, "it has ")
            .replace(/\btheir other /gi, "its other "),
    )
    .join("");
}

/** Les capacités données à une copie sont-elles toutes lues par le moteur ? */
export function capacitesLisibles(lignes: string[]): boolean {
  // « {T}: Add {G}, {W}, or {U}. » : une capacité de mana donnée est lue par la réserve de mana (`reducer-mana.ts`), pas ici.
  lignes = lignes.filter((l) => !/^\{T\}: Add (?:\{[WUBRGC]\})+(?:(?:, \{[WUBRGC]\})*,? or \{[WUBRGC]\})?\.$/.test(l));
  if (lignes.length === 0) return true;
  const lu = parsePermanentAbilities(lignes.join("\n"), "~", "Creature");
  return lu.unknown.length === 0 && [...lu.triggers, ...lu.activated].every((a) => (a.effects?.unknown.length ?? 0) === 0) && lu.triggers.length + lu.activated.length + lu.statics.length >= lignes.length;
}

const TYPES_DE_CARTE = /^(?:artifact|creature|enchantment|land)s?$/i;
const COULEURS_EXCEPTION = "white|blue|black|red|green|colorless";

/**
 * Exceptions d'une copie (707.9), lecture générale quand les motifs précis de `parseCopyExceptions` ne suffisent pas : chaque exception est
 * « it isn't legendary », « it has [mots-clés, capacités entre guillemets] » ou « it's [a] [N/N] [légendaire] [couleurs] [types] [with mots-clés]
 * [in addition to its other types] ». Sans « in addition », couleurs et types sont remplacés (205.1a) ; une couleur sans « other colors » l'est aussi (105.3).
 */
function parseExceptionsCopie(text: string): CopyExcept | null {
  const textes: string[] = [];
  const masque = exceptionAuSingulier(text).replace(/"([^"]*)"/g, (_, t: string) => `§${textes.push(t) - 1}`);
  const out: CopyExcept = {};
  const capacite = (i: string): string => textes[Number(i)]!.replace(/~|\bthis token\b/gi, (w) => (/^T/.test(w) ? "This permanent" : "this permanent")).replace(/[.,]?$/, ".");
  const donner = (liste: string): boolean => {
    for (const mot of liste.split(/, and |, | and /).map((k) => k.trim()).filter(Boolean)) {
      const texte = /^§(\d+)$/.exec(mot);
      if (texte) {
        const ligne = capacite(texte[1]!);
        if (!capacitesLisibles([ligne])) return false;
        (out.abilities ??= []).push(ligne);
      }
      else if (/^this ability$/i.test(mot)) out.thisAbility = true;
      else if (/^toxic \d+$/i.test(mot)) (out.abilities ??= []).push(mot.charAt(0).toUpperCase() + mot.slice(1));
      else if (knownKeyword(mot.toLowerCase())) (out.keywords ??= []).push(mot.toLowerCase());
      else return false;
    }
    return true;
  };
  const phrase = masque.replace(/[,.]\s*$/, "").replace(/,(?: and)? (is|has) /gi, (_, v: string) => (/is/i.test(v) ? " and it's " : " and it has ")).replace(/ and (is|has) /gi, (_, v: string) => (/is/i.test(v) ? " and it's " : " and it has "));
  const AJOUT = / in addition to its other (colors and |creature )?types$/i;
  for (const brut of phrase.split(/,? and (?=it(?:'s| isn't| has| gains| enters) )|, (?=it(?:'s| isn't| has| gains| enters) )/i)) {
    const ajout = AJOUT.exec(brut.trim());
    const part = brut.trim().replace(AJOUT, "");
    let m: RegExpExecArray | null;
    if (/^it(?:'s not| isn't) legendary$/i.test(part)) out.nonLegendary = true;
    else if ((m = /^it enters with an additional ([^ ]+) counter on it$/i.exec(part))) out.marqueurPlus = m[1]!;
    else if (/^it's legendary$/i.test(part)) out.legendary = true;
    else if ((m = /^it (?:has|gains) (.+)$/i.exec(part))) {
      if (!donner(m[1]!)) return null;
    } else if ((m = /^it's an? (artifact|enchantment|creature)(?:,? and (?:it )?loses all other card types| and no other card types)$/i.exec(part))) {
      // Myrkul, Espers to Magicite : plus que ce type de carte, donc plus de type de créature non plus (205.1a).
      out.setTypes = [m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase()];
      if (!/creature/i.test(m[1]!)) out.setCreatureTypes = [];
    } else if ((m = /^it's an? ([A-Z][a-z]+) artifact with (§\d+),? and it loses all other card types$/.exec(part))) {
      // Shelob : le jeton n'est plus qu'un artefact ; les sous-types d'artefact restent (205.1a).
      out.setTypes = ["Artifact"];
      out.setCreatureTypes = [m[1]!];
      if (!donner(m[2]!)) return null;
    } else if ((m = new RegExp(`^it's (?:an? )?(legendary )?(?:(\\d+)/(\\d+) ?)?(legendary )?((?:(?:${COULEURS_EXCEPTION})(?:,? and |, | |$))*)((?:(?!with )[A-Za-z]+(?: |$))*)(?:with (.+))?$`).exec(part))) {
      const ajoute = !!ajout;
      if (m[2]) [out.power, out.toughness] = [m[2], m[3]!];
      if (m[1] || m[4]) out.legendary = true;
      const couleurs = m[5]!.split(/,? and |, | /).filter(Boolean);
      if (couleurs.length > 0) {
        const lues = couleurs.filter((x) => x !== "colorless").map((x) => COPY_COLORS[x]!);
        if (/colors/i.test(ajout?.[1] ?? "")) out.colors = lues;
        else out.setColors = lues;
      }
      const types: string[] = [];
      const sous: string[] = [];
      for (const w of m[6]!.trim().split(" ").filter(Boolean)) {
        if (TYPES_DE_CARTE.test(w)) types.push(w.charAt(0).toUpperCase() + w.slice(1).toLowerCase().replace(/s$/, ""));
        else if (/^[A-Z][a-z]+$/.test(w)) sous.push(w);
        else return null;
      }
      if (ajoute) {
        if (types.length > 0) out.types = types;
        if (sous.length > 0) out.subtypes = sous;
      } else {
        if (types.length > 0) out.setTypes = types;
        if (sous.length > 0) out.setCreatureTypes = sous;
      }
      if (m[7] && !donner(m[7])) return null;
      if (!m[2] && !m[1] && !m[4] && couleurs.length + types.length + sous.length === 0) return null;
    } else return null;
  }
  return out;
}

function parseCopyExceptions(text: string): CopyExcept | null {
  // Moritte of the Frost : « … and, if it's a creature, it enters with two additional +1/+1 counters on it and has changeling » (707.9b : seulement si la copie est une créature).
  const ifCreature = /^(.+?),? and, if it's a creature, it enters with (\w+) additional \+1\/\+1 counters? on it and has ([a-z]+(?: and [a-z]+)*)$/i.exec(text);
  if (ifCreature) {
    const n = NUMBER_WORDS[ifCreature[2]!.toLowerCase()] ?? parseInt(ifCreature[2]!, 10);
    const rest = parseCopyExceptions(ifCreature[1]!);
    if (!rest || !Number.isFinite(n) || rest.ifCreature) return null;
    return { ...rest, ifCreature: { counters: n, keywords: ifCreature[3]!.toLowerCase().split(" and ") } };
  }
  const out: CopyExcept = {};
  // Auton Soldier : « it isn't legendary, is an artifact in addition to its other types, and has myriad » (sujet sous-entendu).
  // Spark Double : les marqueurs en plus selon le type de la copie (une seule exception, lue d'un bloc).
  const extra = /^it enters with an additional \+1\/\+1 counter on it if it's a creature, (?:and )?it enters with an additional loyalty counter on it if it's a planeswalker(?:, and |, |$)/i.exec(text);
  if (extra) {
    out.extraCounters = true;
    text = text.slice(extra[0].length);
    if (!text) return out;
  }
  // Altered Ego : « except it enters with X additional +1/+1 counters on it » (le X du sort, 107.3m).
  const extraX = /^it enters with X additional (\+1\/\+1) counters on it(?:, and |, |$)/i.exec(text);
  if (extraX) {
    out.extraX = extraX[1]!;
    text = text.slice(extraX[0].length);
    if (!text) return out;
  }
  text = text.replace(/,(?: and)? (is|has) /gi, (_, v: string) => (v.toLowerCase() === "is" ? " and it's " : " and it has "));
  // Likeness Looter : « it has flying and this ability » (deux choses données par un même « has »).
  text = text.replace(/^(it has [a-z ]+?) and this ability$/i, "$1 and it has this ability");
  for (const raw of text.split(/,? and (?=it(?:'s| isn't| has| gains|s starting loyalty) )|, (?=it(?:'s| has|s starting loyalty) )/i)) {
    const part = raw.trim();
    let m: RegExpExecArray | null;
    if (/^it(?:'s not| isn't) legendary$/i.test(part)) {
      out.nonLegendary = true;
    } else if ((m = /^it's ((?:legendary|snow)(?: and (?:legendary|snow))?) in addition to its other types$/i.exec(part))) {
      // Moritte of the Frost : « it's legendary and snow in addition to its other types » (supertypes ajoutés, 205.4).
      for (const w of m[1]!.toLowerCase().split(" and ")) {
        if (w === "legendary") out.legendary = true;
        else out.supertypes = [...(out.supertypes ?? []), "Snow"];
      }
    } else if ((m = /^its name is (~|[A-Z][\w' ,-]+)$/.exec(part))) {
      // Olag, Ludevic's Hubris : « its name is Olag, Ludevic's Hubris » (« ~ » : le nom de la face qui copie).
      out.name = m[1]!;
    } else if ((m = /^its starting loyalty is (\d+)$/i.exec(part))) {
      out.startingLoyalty = m[1]!;
    } else if ((m = /^it's an? (legendary )?((?:[A-Z][a-z]+ )*[A-Z][a-z]+) named ([A-Z][\w' ,-]+)$/.exec(part))) {
      if (m[1]) out.legendary = true;
      out.setSubtypes = m[2]!.split(" ");
      out.name = m[3]!;
    } else if ((m = /^it has vanishing (\d+) if that creature doesn't have vanishing$/i.exec(part))) {
      out.vanishingIfNone = parseInt(m[1]!, 10);
    } else if (/^it has this ability$/i.test(part)) {
      out.thisAbility = true;
    } else if ((m = /^it has this ability and "(.+)"$/i.exec(part))) {
      // Aurora Shifter : « except it has this ability and "Whenever this creature deals combat damage to a player, you get that many {E}." »
      out.thisAbility = true;
      (out.abilities ??= []).push(m[1]!.replace(/~/g, "this creature").replace(/\.?$/, "."));
    } else if ((m = /^it's an? (colorless|white|blue|black|red|green) ((?:[A-Z][a-z]+ )*)creature$/.exec(part))) {
      // Benthic Anomaly : « it's a colorless Eldrazi creature » : couleurs, types de carte et types de créature remplacés (205.1a, 707.9b).
      out.setColors = m[1] === "colorless" ? [] : [COPY_COLORS[m[1]!]!];
      out.setTypes = ["Creature"];
      const subs = m[2]!.trim().split(" ").filter(Boolean);
      if (subs.length > 0) out.setSubtypes = subs;
    } else if ((m = /^it's an? (\d+)\/(\d+) ((?:(?:white|blue|black|red|green)(?:,? and |, | ))+)((?:[A-Z][a-z]+ )*[A-Z][a-z]+)(?: with ((?:flying|menace|haste|trample|deathtouch|lifelink|vigilance|reach)(?:(?:, | and |, and )(?:flying|menace|haste|trample|deathtouch|lifelink|vigilance|reach))*))?$/.exec(part)) && !/\b(?:Artifact|Creature|Enchantment|Land|Planeswalker|Battle|Legendary)\b/.test(m[4]!)) {
      // The Scarab God, God-Pharaoh's Gift : « it's a 4/4 black Zombie » : force et endurance de base, couleurs et types de créature
      // remplacés (205.1a : sans « in addition to its other types », les nouveaux types de créature remplacent les anciens ; 707.9b).
      out.power = m[1]!;
      out.toughness = m[2]!;
      out.setColors = m[3]!.trim().split(/,? and |, | /).filter(Boolean).map((c) => COPY_COLORS[c]!);
      out.setCreatureTypes = m[4]!.split(" ");
      if (m[5]) out.keywords = [...(out.keywords ?? []), ...m[5].split(/, and |, | and /)];
    } else if ((m = /^it's (white|blue|black|red|green)$/i.exec(part))) {
      out.setColors = [COPY_COLORS[m[1]!.toLowerCase()]!];
    } else if (/^it has no mana cost$/i.test(part)) {
      out.noManaCost = true;
    } else if ((m = /^it's a (\d+)\/(\d+) (white|blue|black|red|green) ([A-Z][a-z]+) with no mana cost$/i.exec(part))) {
      // Éternisation (702.129a) : « it's a 4/4 black Zombie with no mana cost » (le sous-type s'ajoute aux autres).
      out.power = m[1]!;
      out.toughness = m[2]!;
      out.setColors = [COPY_COLORS[m[3]!.toLowerCase()]!];
      out.subtypes = [...(out.subtypes ?? []), m[4]!];
      out.noManaCost = true;
    } else if (/^it (?:has|gains) haste$/i.test(part)) {
      out.haste = true;
    } else if ((m = /^it has "(.+)"$/i.exec(part))) {
      // Mercurial Pretender : une capacité entre guillemets, ajoutée au texte de la copie.
      // Delina : « it has "At end of combat, exile this token." » (« ~ » : la copie elle-même, relue sous son propre nom).
      (out.abilities ??= []).push(m[1]!.replace(/~|\bthis token\b/g, "this creature").replace(/\.?$/, "."));
    } else if ((m = /^it (?:has|gains) ((?:haste|changeling|dethrone|myriad|defender|shadow|wither|infect|intimidate|fear|flash)(?:(?:, | and |, and )(?:changeling|dethrone|myriad|defender|shadow|wither|infect|intimidate|fear|flash|haste))*)$/i.exec(part))) {
      out.keywords = [...(out.keywords ?? []), ...m[1]!.toLowerCase().split(/, and |, | and /)];
    } else if ((m = /^it's (\d+)\/(\d+)$/i.exec(part))) {
      out.power = m[1]!;
      out.toughness = m[2]!;
    } else if ((m = /^it (?:has|gains) ((?:flying|vigilance|lifelink|trample|reach|menace|deathtouch|first strike|double strike|indestructible|hexproof)(?:(?:, | and |, and )(?:flying|vigilance|lifelink|trample|reach|menace|deathtouch|first strike|double strike|indestructible|hexproof))*)$/i.exec(part))) {
      out.keywords = [...(out.keywords ?? []), ...m[1]!.toLowerCase().split(/, and |, | and /)];
    } else if ((m = /^it's an? (?:(\d+)\/(\d+) )?(legendary )?((?:(?:white|blue|black|red|green)(?:,? and |, | ))*)((?:[A-Za-z]+ )*?[A-Za-z]+) in addition to its other (?:colors and types|types)$/i.exec(part))) {
      // Olag : « it's a legendary blue and black Zombie in addition to its other colors and types ».
      if (m[3]) out.legendary = true;
      m.splice(3, 1);
      if (m[1]) {
        out.power = m[1];
        out.toughness = m[2]!;
      }
      const colors = (m[3] ?? "").split(/,? and |, | /).filter(Boolean).map((c) => COPY_COLORS[c.toLowerCase()]!);
      if (colors.length > 0) out.colors = colors;
      for (const w of m[4]!.split(" ")) {
        if (/^(artifact|creature|enchantment|land)$/i.test(w)) (out.types ??= []).push(w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
        else if (/^[A-Z][a-z]+$/.test(w)) (out.subtypes ??= []).push(w);
        else return null;
      }
    } else {
      return null;
    }
  }
  return out;
}

/** Lit les effets d'un éphémère ou d'un rituel. */
/** Coût de surcharge (« Overload {6}{U} »), s'il y en a un. */
export function overloadCost(oracleText: string): string | undefined {
  return /^overload ((?:\{[^}]+\})+)/im.exec(oracleText)?.[1];
}

/**
 * Le texte du sort lancé avec surcharge : sans la ligne de surcharge,
 * « target » remplacé par « each » (règle 702.96b).
 */
export function overloadedText(oracleText: string): string {
  return oracleText
    .split("\n")
    .filter((line) => !/^overload \{/i.test(line))
    .join("\n")
    .replace(/\btarget\b/g, "each")
    .replace(/\bTarget\b/g, "Each");
}

/** Pourfendre (702.148a) : le texte sans la ligne de coût, et sans ce qui est entre crochets si ce coût a été payé. */
export function cleavedText(oracleText: string, paid: boolean): string {
  return oracleText
    .split("\n")
    .filter((line) => !/^cleave \{/i.test(line))
    .map((line) => (paid ? line.replace(/ ?\[[^\]]*\]/g, "").trim() : line.replace(/\. \[X is ([^\]]+)\.\]/, ", where X is $1.").replace(/[[\]]/g, "")))
    .filter(Boolean)
    .join("\n");
}

/** Escalade (702.120a) : « Escalate {1} », « Escalate—Tap an untapped creature you control. » (le texte de rappel est déjà retiré). */
const ESCALATE_LINE = /^escalate\s*(?:—|-)?\s*(.+?)\.?$/i;

export function parseEscalate(line: string): NonNullable<SpellEffects["escalate"]> | null {
  const m = ESCALATE_LINE.exec(line.trim());
  if (!m) return null;
  if (/^(?:\{[^}]+\})+$/.test(m[1]!)) return { mana: m[1]! };
  const tap = /^tap an untapped (.+)$/i.exec(m[1]!);
  const filter = tap && parsePermanentFilter(tap[1]!);
  return filter ? { tap: { ...filter, controller: "you" } } : null;
}

/** Le coût supplémentaire lu (« exile a creature card from your graveyard », « sacrifice a creature or pay {2} ») ; `null` si non compris. */
export function parseAdditionalCost(text: string, uneOption = false): AdditionalCost | null {
  let body = text.trim();
  // Bone Shards, Dusk Mangler, Souls of the Lost, Final Payment : « sacrifice a creature, discard a card, or pay 4 life » : un seul de ces coûts, au choix (601.2b).
  const VERBE = "(?:sacrifice|discard|pay|exile|tap|return|reveal|behold|put|blight)";
  const parts = body.split(new RegExp(`,? or (?=${VERBE} )|, (?=${VERBE} )`, "i"));
  if (parts.length > 1 && !/^pay (?:\{[^}]+\})+$/i.test(parts[parts.length - 1]!) && !/^pay (?:\{[^}]+\})+$/i.test(parts[0]!)) {
    const options = parts.map((p) => parseAdditionalCost(p, true));
    if (options.every((o) => o && !o.orMana && o.kind !== "choice")) return { kind: "choice", options: options as AdditionalCost[] };
  }
  // Feed the Cycle : « forage or pay {B} » (701.61 : exiler trois cartes de son cimetière ou sacrifier un Aliment).
  if (/^forage or pay (?:\{[^}]+\})+$/i.test(body)) {
    const mana = /(\{.*)$/.exec(body)![1]!;
    const food = parsePermanentFilter("Food");
    if (food) return { kind: "choice", options: [{ kind: "exileGraveyard", count: 3 }, { kind: "sacrificeMany", count: 1, filter: { ...food, controller: "you" } }], orMana: mana };
  }
  let orMana: string | undefined;
  let mm: RegExpExecArray | null;
  if ((mm = /^(.+?) or pay ((?:\{[^}]+\})+)$/i.exec(body))) {
    body = mm[1]!;
    orMana = mm[2]!;
  } else if ((mm = /^pay ((?:\{[^}]+\})+) or (.+)$/i.exec(body))) {
    // Annihilating Glare : « pay {B} or sacrifice an artifact or creature » : même choix, écrit à l'envers.
    body = mm[2]!;
    orMana = mm[1]!;
  }
  const withMana = <T extends AdditionalCost>(c: T): T => (orMana ? { ...c, orMana } : c);
  const count = (w: string): number | null => (/^(a|an|one)$/i.test(w) ? 1 : typeof amount(w) === "number" ? (amount(w) as number) : null);
  const singular = (t: string) => t.replace(/s$/i, "");
  // Skeletal Scrying, Haunting Misery, Flash of Insight : « exile X [creature / blue] cards from your graveyard ».
  if ((mm = /^exile X (?:(creature|artifact|land|enchantment|instant|sorcery|planeswalker) |(white|blue|black|red|green) )?cards from your graveyard$/i.exec(body))) {
    return withMana({ kind: "exileGraveyard", count: "X", ...(mm[1] ? { types: [mm[1].toLowerCase()] } : {}), ...(mm[2] ? { color: COLORS[mm[2].toLowerCase()]! } : {}) });
  }
  // Firestorm, Devastating Dreams, Scorched Earth, Aether Tide : « discard X [land / creature] cards [at random] ».
  if ((mm = /^discard X (?:(land|creature|artifact|enchantment|instant|sorcery) )?cards( at random)?$/i.exec(body))) {
    return withMana({ kind: "discard", count: "X", ...(mm[2] ? { random: true } : {}), ...(mm[1] ? (/^land$/i.test(mm[1]) ? { land: true } : { cardType: mm[1].toLowerCase() }) : {}) });
  }
  // Infernal Harvest : « return X Swamps you control to their owner's hand ».
  if ((mm = /^return X (.+?) you control to their owner's hand$/i.exec(body))) {
    const filter = parsePermanentFilter(mm[1]!) ?? parsePermanentFilter(singular(mm[1]!));
    if (filter) return withMana({ kind: "bounce", count: "X", filter: { ...filter, controller: "you" } });
  }
  if ((mm = /^exile (a|an|one|two|three|four|five|six|seven|eight|\d+) (?:(creature|artifact|land|enchantment|instant|sorcery|planeswalker) )?cards? from your graveyard$/i.exec(body)) && count(mm[1]!)) {
    return withMana({ kind: "exileGraveyard", count: count(mm[1]!)!, ...(mm[2] ? { types: [mm[2].toLowerCase()] } : {}) });
  }
  if ((mm = /^exile (two|three|four|five|\d+) cards from your graveyard$/i.exec(body)) && count(mm[1]!)) return withMana({ kind: "exileGraveyard", count: count(mm[1]!)! });
  // Surge of Strength : « discard a red or green card » (une carte d'au moins une de ces couleurs).
  if ((mm = /^discard an? ((?:white|blue|black|red|green)(?: or (?:white|blue|black|red|green))*) card$/i.exec(body))) {
    return withMana({ kind: "discard", count: 1, colors: mm[1]!.toLowerCase().split(" or ").map((c) => COLORS[c]!) });
  }
  if ((mm = /^discard (a|an|one|two|three|\d+) (land )?cards?( at random)?$/i.exec(body)) && count(mm[1]!)) {
    const n = count(mm[1]!)!;
    // « discard a card » seul reste lu par `discardCost` (plus haut).
    if (!(n === 1 && !mm[2] && !mm[3] && !orMana && !uneOption)) return withMana({ kind: "discard", count: n, ...(mm[3] ? { random: true } : {}), ...(mm[2] ? { land: true } : {}) });
  }
  if ((mm = /^return (?:a|an) (.+?) you control to its owner's hand$/i.exec(body)) && parsePermanentFilter(mm[1]!)) {
    return withMana({ kind: "bounce", filter: { ...parsePermanentFilter(mm[1]!)!, controller: "you" } });
  }
  // Immoral Bargain : « sacrifice X creatures » (X annoncé en lançant le sort, 107.3a).
  if ((mm = /^sacrifice X (.+)$/.exec(body))) {
    const filter = parsePermanentFilter(mm[1]!) ?? parsePermanentFilter(singular(mm[1]!));
    if (filter) return withMana({ kind: "sacrificeMany", count: "X", filter: { ...filter, controller: "you" } });
  }
  // Corpse Cobble, Vicious Betrayal : « sacrifice any number of creatures » (de zéro à tous ; la suite compte les sacrifiés).
  if ((mm = /^sacrifice any number of (.+)$/i.exec(body))) {
    const filter = parsePermanentFilter(mm[1]!) ?? parsePermanentFilter(singular(mm[1]!));
    if (filter) return withMana({ kind: "sacrificeMany", count: "any", filter: { ...filter, controller: "you" } });
  }
  // Explosive Singularity : « tap any number of untapped creatures you control ».
  if ((mm = /^tap any number of untapped (.+?) you control$/i.exec(body))) {
    const filter = parsePermanentFilter(mm[1]!) ?? parsePermanentFilter(singular(mm[1]!));
    if (filter) return withMana({ kind: "tapMany", count: "any", filter: { ...filter, controller: "you", state: "untapped" } });
  }
  // March of Otherworldly Light : « exile any number of white cards from your hand ».
  if ((mm = /^exile any number of (?:(white|blue|black|red|green) )?cards from your hand$/i.exec(body))) {
    return withMana({ kind: "exileHand", count: "any", ...(mm[1] ? { color: COLORS[mm[1].toLowerCase()]! } : {}) });
  }
  if ((mm = /^sacrifice (a|an|one|two|three|\d+) (.+)$/i.exec(body)) && count(mm[1]!)) {
    const n = count(mm[1]!)!;
    const filter = parsePermanentFilter(n > 1 ? mm[2]! : singular(mm[2]!).replace(/^(\w+) or (\w+)$/, "$1 or $2")) ?? (n > 1 ? parsePermanentFilter(singular(mm[2]!)) : null);
    if (filter) return withMana({ kind: "sacrificeMany", count: n, filter: { ...filter, controller: "you" } });
  }
  if ((mm = /^tap (a|an|one|two|three|four|five|six|seven|eight|\d+) untapped (.+?) you control$/i.exec(body)) && count(mm[1]!)) {
    const filter = parsePermanentFilter(mm[2]!) ?? parsePermanentFilter(singular(mm[2]!));
    if (filter) return withMana({ kind: "tapMany", count: count(mm[1]!)!, filter: { ...filter, controller: "you", state: "untapped" } });
  }
  // Necrotic Fumes : « exile a creature you control » (coût : le permanent n'est pas lié au sort).
  if ((mm = /^exile (?:a|an) (.+?) you control$/i.exec(body)) && parsePermanentFilter(mm[1]!)) {
    return withMana({ kind: "exilePermanent", filter: { ...parsePermanentFilter(mm[1]!)!, controller: "you" } });
  }
  // Lethal Sting, Scarscale Ritual : « put a -1/-1 counter on a creature you control » ; Wild Unraveling : « blight 2 » (701.68a).
  if ((mm = /^blight (\d+|X)$/i.exec(body))) return withMana({ kind: "blight", count: /^x$/i.test(mm[1]!) ? "X" : parseInt(mm[1]!, 10) });
  // Urgent Necropsy (701.59a).
  if (/^collect evidence X, where X is the total mana value of the permanents ~ targets$/i.test(body)) return { kind: "collectEvidence", count: "targetsMv" };
  // Water Whip, Waterbender's Restoration (701.67) : « waterbend {5} », « waterbend {X} » (X annoncé en lançant le sort, 107.3a).
  if ((mm = /^waterbend ((?:\{[^}]+\})+)$/i.exec(body))) return { kind: "payMana", mana: mm[1]!, waterbend: true };
  if (/^put a -1\/-1 counter on a creature you control$/i.test(body)) return withMana({ kind: "blight", count: 1 });
  // Mudbutton Cursetosser, Caustic Exhale, Countersculpt : « behold a Goblin » (701.4a), sans exil.
  if ((mm = /^behold an? ([A-Z][A-Za-z]+)$/.exec(body))) return withMana({ kind: "behold", subtype: mm[1]! });
  if ((mm = /^pay (\d+) life$/i.exec(body))) return withMana({ kind: "payLife", amount: parseInt(mm[1]!, 10) });
  if (/^reveal a colorless creature card from your hand$/i.test(body)) return withMana({ kind: "reveal", subtype: "Creature", incolore: true });
  if ((mm = /^reveal an? ([A-Za-z]+) card from your hand$/i.exec(body))) return withMana({ kind: "reveal", subtype: mm[1]!.charAt(0).toUpperCase() + mm[1]!.slice(1).toLowerCase() });
  // Champion of the Path : « behold an Elemental and exile it » (701.4a : un permanent que tu contrôles ou une carte de ta main).
  if ((mm = /^behold an? ([A-Z][A-Za-z]+) and exile it$/.exec(body))) return withMana({ kind: "beholdExile", subtype: mm[1]! });
  return null;
}

/** Un coût supplémentaire facultatif (601.2b) : « you may blight 1 », « collect evidence 6 », « waterbend {5} », « reveal a Dragon card from your hand », « Teamwork 3 » ; `null` si non compris. */
export function parseOptionalCost(text: string): NonNullable<SpellEffects["optionalCost"]> | null {
  const body = text.trim().replace(/\.$/, "");
  let mm: RegExpExecArray | null;
  if ((mm = /^collect evidence (\d+)$/i.exec(body))) return { cost: { kind: "collectEvidence", count: parseInt(mm[1]!, 10) } };
  if ((mm = /^teamwork (\d+)$/i.exec(body))) return { cost: { kind: "tapPower", power: parseInt(mm[1]!, 10) } };
  if ((mm = /^pay ((?:\{[^}]+\})+)$/i.exec(body))) return { cost: { kind: "payMana", mana: mm[1]! } };
  // Silumgar's Scorn, Orator of Ojutai : « If you revealed a Dragon card or controlled a Dragon as you cast this spell » : le sous-type contrôlé compte aussi.
  if ((mm = /^reveal an? ([A-Za-z]+) card from your hand$/i.exec(body))) {
    const subtype = mm[1]!.charAt(0).toUpperCase() + mm[1]!.slice(1).toLowerCase();
    return { cost: { kind: "reveal", subtype }, alsoControls: subtype };
  }
  // Hulk's Thunderclap : « behold a Gamma creature » = behold un permanent ou une carte de ce sous-type.
  if ((mm = /^behold an? ([A-Z][A-Za-z]+) creature$/.exec(body))) return { cost: { kind: "behold", subtype: mm[1]! } };
  const cost = parseAdditionalCost(body);
  if (!cost || cost.orMana || coutAuChoix(cost) || cost.kind === "choice" || (cost.kind === "sacrificeMany" && cost.count !== 1)) return null;
  return { cost };
}

/** « You may sacrifice any number of … » : de zéro à tous. Le « you may » n'ajoute rien : c'est un coût supplémentaire ordinaire (`additionalCosts`), pas un coût facultatif payé ou non. */
export function coutAuChoix(cost: AdditionalCost | null): boolean {
  return !!cost && "count" in cost && cost.count === "any";
}

/** « This spell costs {2} less to cast for each card exiled / creature sacrificed / permanent sacrificed / creature tapped this way » : la réduction par carte du coût « any number », ou `null`. */
export function reductionParCarte(text: string): number | null {
  const m = /^(?:~|this spell) costs \{(\d+)\} less to cast for each (?:[a-z]+ )?(?:cards?|creatures?|permanents?|artifacts?|lands?|enchantments?) (?:exiled|sacrificed|tapped) this way\.?$/i.exec(text.trim());
  return m ? parseInt(m[1]!, 10) : null;
}

/** Le X d'un sort est-il annoncé pour un coût supplémentaire (« discard X cards ») et non pour du mana (107.3a) ? */
export function coutSupplementaireEnX(costs: AdditionalCost[] | undefined): boolean {
  return !!costs?.some((c) => ("count" in c && c.count === "X") || (c.kind === "payMana" && /\{X\}/.test(c.mana)));
}

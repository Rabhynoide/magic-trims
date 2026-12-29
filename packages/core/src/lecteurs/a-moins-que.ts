/**
 * « … unless … » (118.12a) : lecture de dernier recours de `parseSpellEffects`, pour une phrase entière que rien d'autre ne lit.
 *
 * La phrase est lue en trois parties, sans option par effet : l'effet (relu par tous les autres lecteurs), qui peut l'éviter, et comment :
 *   - un coût : `mayPayCost` (avec `sauf`), proposé pendant la résolution, puis l'effet marqué `ifPaid: false` ;
 *   - une condition (« unless you control another Pirate ») : l'effet porte la condition niée (`ifCond`, ou `ifJoueur` pour « that player ») ;
 *   - une phrase distributive (« each opponent … unless they pay », « for each creature, its controller … ») : `chacunSauf`.
 * Nouveau coût : une branche de `coutSimple` et un champ de `ResolutionCost` (exécution : `spell-exec/cout-resolution.ts`).
 */
import { resolutionCostOf } from "../activated.js";
import { parsePermanentFilterText, permanentLabel, playerTarget } from "../effects-filters.js";
import type { Effect, PermanentFilter, ResolutionCost, SanctionSauf, TargetSpec, Who } from "../effects-types.js";
import { graveyardLabel, parseGraveyardTarget, type Amount } from "../effects-types.js";
import { quantityOf } from "../effects-variable.js";
import { parseStaticCondition, type StaticCondition } from "../statics.js";
import { NUMBER_WORDS } from "../text.js";

export interface OutilsSauf {
  cibles: () => TargetSpec[];
  /** Les effets de la phrase précédente. */
  avant: () => Effect[];
  /** Relit `texte` à la suite des phrases précédentes. */
  lire: (texte: string) => { targets: TargetSpec[]; effects: Effect[] } | null;
}

const MANA = "((?:\\{[^}]+\\})+)";
const nombre = (w: string): number | undefined => (/^\d+$/.test(w) ? parseInt(w, 10) : /^an?$/i.test(w) ? 1 : NUMBER_WORDS[w.toLowerCase()]);
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;
const filtreDe = (t: string): PermanentFilter | null => parsePermanentFilterText(t.trim()) ?? (/s$/.test(t) ? parsePermanentFilterText(t.trim().replace(/s$/, "")) : null);

/** Le coût écrit à la deuxième personne : « discards their hand » → « discard your hand ». */
const enTu = (t: string): string =>
  t
    .replace(/\b(pay|sacrifice|discard|return|exile|put|remove|tap|untap)s\b/gi, "$1")
    .replace(/^(?:has|have) /i, "have ")
    .replace(/ of (?:their|your) choice\b/gi, "")
    .replace(/\bthey control\b/gi, "you control")
    .replace(/\bsame name as the spell\b/i, "same name as that spell")
    .replace(/\btheir\b/gi, "your");

/** L'objet dont parle « it » dans « unless that player sacrifices it » : une cible, l'hôte de l'Aura, la source. */
type Objet = number | "hote" | "source" | undefined;

function coutSimple(t: string, objet: Objet, derniere: number): ResolutionCost | null {
  let m: RegExpExecArray | null;
  const quantite = (q: string): Amount | null => (/^its mana value$/i.test(q) && derniere < 0 ? { q: { eventManaValue: true } } : quantityOf(q, derniere));
  if ((m = new RegExp(`^pay ${MANA}$`, "i").exec(t))) {
    if (/\{E\}/.test(m[1]!)) {
      const k = resolutionCostOf(t);
      return k && { ...k, text: `payer ${m[1]!}` };
    }
    // Excise, Soul Strings : le X du sort ou de la capacité.
    if (/\{X\}/i.test(m[1]!)) {
      const reste = m[1]!.replace(/\{X\}/gi, "");
      const fois = m[1]!.match(/\{X\}/gi)!.length;
      return { text: `payer ${m[1]!}`, ...(reste ? { mana: reste } : {}), manaPar: { quantite: "X", symbole: `{${fois}}` } };
    }
    return { text: `payer ${m[1]!}`, mana: m[1]! };
  }
  if (/^pay twice \{X\}$/i.test(t)) return { text: "payer deux fois {X}", manaPar: { quantite: "X", symbole: "{2}" } };
  if ((m = new RegExp(`^pay ${MANA} and (\\d+) life$`, "i").exec(t))) return { text: `payer ${m[1]!} et ${m[2]!} PV`, mana: m[1]!, life: parseInt(m[2]!, 10) };
  if ((m = /^pay (\d+) life$/i.exec(t))) return { text: `payer ${m[1]!} PV`, life: parseInt(m[1]!, 10) };
  if (/^pay X life$/i.test(t)) return { text: "payer X PV", lifeOf: "X" };
  if ((m = /^pay life equal to (.+)$/i.exec(t))) {
    const q = quantite(m[1]!);
    return q === null ? null : { text: "payer des PV", lifeOf: q };
  }
  if ((m = /^pay (\{\d+\}|\{[WUBRG]\}) for each (.+)$/i.exec(t))) {
    const q = quantite(`the number of ${m[2]!}`) ?? quantite(`the number of ${m[2]!.replace(/^(basic land type)\b/i, "$1s").replace(/^(\S+ counter|card|creature|other creature|land)\b/i, "$1s")}`);
    return q === null ? null : { text: `payer ${m[1]!} plusieurs fois`, manaPar: { quantite: q, symbole: m[1]! } };
  }
  if ((m = /^pay \{X\}, where X is (.+)$/i.exec(t))) {
    const q = quantite(m[1]!);
    return q === null ? null : { text: "payer {X}", manaPar: { quantite: q, symbole: "{1}" } };
  }
  if (/^pay its mana cost$/i.test(t)) return { text: "payer son coût de mana", manaDe: "source" };
  if ((m = /^have (?:~|it) deal (?:(\d+) damage to them|damage to them equal to (.+))$/i.exec(t))) {
    const q = m[1] ? parseInt(m[1], 10) : quantite(m[2]!.replace(/^(?:his|her) /i, "~'s "));
    return q === null ? null : { text: m[1] ? `subir ${pluriel(parseInt(m[1], 10), "blessure")}` : "subir les blessures", blessures: q };
  }
  if (/^discard your hand$/i.test(t)) return { text: "défausser sa main", defausserMain: true };
  if (/^exile all cards from your graveyard$/i.test(t)) return { text: "exiler toutes les cartes de son cimetière", exilerCimetiere: true };
  if (/^put a card from your hand on top of your library$/i.test(t)) return { text: "mettre une carte de sa main sur sa bibliothèque", mainSurBibliotheque: true };
  if (/^put a -1\/-1 counter on a creature you control$/i.test(t)) return { text: "mettre un marqueur -1/-1 sur une créature que l'on contrôle", blight: 1 };
  if (/^sacrifice (?:it|that (?:creature|artifact|enchantment|permanent|land)|enchanted (?:creature|artifact|permanent))$/i.test(t)) return objet === undefined ? null : { text: "le sacrifier", sacrifierObjet: objet };
  if ((m = /^sacrifice any number of (creatures) with total power (\d+) or greater$/i.exec(t))) return { text: `sacrifier des créatures de force totale ${m[2]!} ou plus`, sacrifierForce: { filter: filtreDe(m[1]!)!, min: parseInt(m[2]!, 10) } };
  if ((m = /^(return|exile) (an?|another|two|three|four) (.+?) you control( other than ~)?(?: to (?:its|your) owner's hand)?$/i.exec(t)) && /hand$/i.test(t) === /^return$/i.test(m[1]!)) {
    const filter = filtreDe(m[3]!);
    const count = /^another$/i.test(m[2]!) ? 1 : nombre(m[2]!)!;
    if (!filter) return null;
    const main = /^return$/i.test(m[1]!);
    return { text: `${main ? "renvoyer en main" : "exiler"} ${pluriel(count, permanentLabel(filter))}`, permanentsVers: { filter, count, vers: main ? "hand" : "exile", ...(m[4] || /^another$/i.test(m[2]!) ? { another: true } : {}) } };
  }
  if ((m = /^(?:(exile|reveal) an? ((?:\S+ )*?)card from your hand|exile an? ((?:\S+ )*?)card from a graveyard)$/i.exec(t))) {
    const mots = (m[2] ?? m[3] ?? "").trim();
    const filter = mots ? filtreDe(mots) : undefined;
    if (filter === null) return null;
    const quoi = `une carte${filter ? ` (${permanentLabel(filter)})` : ""}`;
    const objetDuCout = filter ? { filter } : {};
    if (!m[1]) return { text: `exiler ${quoi} d'un cimetière`, exilerDUnCimetiere: objetDuCout };
    return /^exile$/i.test(m[1]) ? { text: `exiler ${quoi} de sa main`, exilerDeLaMain: objetDuCout } : { text: `révéler ${quoi} de sa main`, revelerDeLaMain: objetDuCout };
  }
  if ((m = /^(?:return (an? .+?|a) card from your graveyard to your hand|put (an? .+?|a) card from your graveyard on the bottom of your library)$/i.exec(t))) {
    const quoi = (m[1] ?? m[2]!).replace(/^an? ?/i, "");
    const filter = parseGraveyardTarget(`target ${quoi ? `${quoi} ` : ""}card from your graveyard`);
    if (!filter) return null;
    return { text: m[1] ? `reprendre en main une carte de son cimetière (${graveyardLabel(filter)})` : "mettre une carte de son cimetière au-dessous de sa bibliothèque", cimetiereVers: { filter, vers: m[1] ? "hand" : "libraryBottom" } };
  }
  // Drekavac, Thirst for Discovery, Steamcore Scholar : « discard a noncreature card », « a basic land card », « a creature card with flying ».
  if ((m = /^discard an? ([^ ]+(?: [^ ]+)?) card$/i.exec(t)) && !/^(?:creature|land|artifact|enchantment|instant|sorcery|planeswalker|historic)$/i.test(m[1]!)) {
    const filter = / or /i.test(m[1]!) ? null : filtreDe(m[1]!);
    return filter && { text: `défausser une carte (${permanentLabel(filter)})`, discard: { count: 1, filter } };
  }
  if ((m = /^discard an? (creature|artifact) card (with .+)$/i.exec(t))) {
    const filter = filtreDe(`${m[1]!} ${m[2]!}`);
    return filter && { text: `défausser une carte (${permanentLabel(filter)})`, discard: { count: 1, filter } };
  }
  if ((m = /^sacrifice (an?|two|three) (.+?) other than ~$/i.exec(t))) {
    const filter = filtreDe(m[2]!);
    return filter && { text: `sacrifier ${pluriel(nombre(m[1]!)!, permanentLabel(filter))} (autre que la source)`, sacrifice: { filter, count: nombre(m[1]!)!, another: true } };
  }
  const connu = resolutionCostOf(t.replace(/ from it$/i, " from ~"));
  if (!connu) return null;
  return { ...connu, text: texteFr(connu, t), ...(connu.sacrifice?.another && (typeof objet === "number" || objet === "hote") ? { sacrifierAutreQue: objet } : {}) };
}

/** Le coût lu par `resolutionCostOf`, dit en français dans la question. */
function texteFr(k: ResolutionCost, brut: string): string {
  const morceaux = [
    k.sacrifice && `sacrifier ${pluriel(k.sacrifice.count, permanentLabel(k.sacrifice.filter))}`,
    k.discard && `défausser ${pluriel(k.discard.count, "carte")}${k.discard.type ? ` (${TYPES_FR[k.discard.type.toLowerCase()] ?? k.discard.type})` : k.discard.filter ? ` (${permanentLabel(k.discard.filter)})` : k.discard.subtype ? ` (${k.discard.subtype})` : ""}`,
    k.tapOthers && `engager ${pluriel(k.tapOthers.count, permanentLabel(k.tapOthers.filter))}`,
    k.exileFromGraveyard && (k.exileFromGraveyard.sousBibliotheque ? `mettre ${pluriel(k.exileFromGraveyard.count, "carte")} de son cimetière au-dessous de sa bibliothèque` : `exiler ${pluriel(k.exileFromGraveyard.count, "carte")} de son cimetière`),
    k.removeCounter && `retirer ${pluriel(k.removeCounter.count, "marqueur")}`,
    k.removeCounterFrom && "retirer un marqueur d'un permanent que l'on contrôle",
    k.life && `payer ${k.life} PV`,
    k.energy && `payer ${"{E}".repeat(k.energy)}`,
    k.mana && `payer ${k.mana}`,
  ].filter((x): x is string => !!x);
  return morceaux.length > 0 ? morceaux.join(" et ") : brut;
}
const TYPES_FR: Record<string, string> = { creature: "créature", land: "terrain", artifact: "artefact", enchantment: "enchantement", instant: "éphémère", sorcery: "rituel", planeswalker: "planeswalker" };

/** « pay {1} or 1 life », « sacrifice a creature or pay 3 life », « discard an instant or sorcery card » : une ou plusieurs façons de payer. */
export function lireCouts(texte: string, objet: Objet, derniere: number): ResolutionCost[] | null {
  const t = enTu(texte.trim());
  const seul = coutSimple(t, objet, derniere);
  if (seul) return [seul];
  // « discard an instant or sorcery card or a creature card with flying » : le dernier « or » qui laisse deux coûts lisibles.
  for (let i = t.lastIndexOf(" or "); i > 0; i = t.lastIndexOf(" or ", i - 1)) {
    const droite = t.slice(i + 4);
    const verbe = /^[a-z]+/i.exec(t)![0];
    const a = lireCouts(t.slice(0, i), objet, derniere);
    const b = a && (coutSimple(droite, objet, derniere) ?? coutSimple(`${verbe} ${droite}`, objet, derniere));
    if (a && b) return [...a, b];
  }
  // « discard an instant or sorcery card » : l'un des deux types.
  const types = /^discard an? (\w+) or (\w+) card$/i.exec(t);
  if (types) {
    const a = coutSimple(`discard a ${types[1]!} card`, objet, derniere);
    const b = coutSimple(`discard a ${types[2]!} card`, objet, derniere);
    return a && b ? [a, b] : null;
  }
  return null;
}

/** Sépare « X unless Y » (ou « unless Y, X ») ; pas dans une citation. */
function separer(phrase: string): { effet: string; sauf: string } | null {
  if (/["•]/.test(phrase)) return null;
  const s = phrase.replace(/^then /i, "").trim();
  let m: RegExpExecArray | null;
  if ((m = /^unless ([^,]+), (.+)$/i.exec(s)) && !/\bunless\b/i.test(m[2]!)) return { effet: m[2]!, sauf: m[1]! };
  if ((m = /^(.+?),? unless (.+)$/i.exec(s)) && !/\bunless\b/i.test(m[2]!)) return { effet: m[1]!, sauf: m[2]! };
  return null;
}

/** L'effet, dit comme les autres lecteurs l'attendent. */
const reecrire = (t: string): string =>
  t
    // Wild Might, Flay : « gets an additional +4/+4 », « discards another card » (après une première fois).
    .replace(/\b(gets?) an additional \+/i, "$1 +")
    .replace(/\b(discards?) another card\b/i, "$1 a card")
    // Athreos, Pia's Revolution : une carte ne va que dans la main de son propriétaire (400.3).
    .replace(/^return (?:it|that card) to your hand$/i, "return that card to its owner's hand")
    // Mana Vortex : « When you cast this spell, counter it » : le sort de l'événement.
    .replace(/^counter it$/i, "counter that spell");

/** Celui qui peut payer, et ce qu'il fait. */
const PAYEUR = /^(you|they|the player|that player|that opponent|any player|any opponent|an opponent|a player|target opponent|target player|defending player|its controller|(?:that|the) [a-z' ]+?'s controller|that player or that planeswalker's controller) (.+)$/i;

/** La sanction d'une phrase distributive, dite de « that player » ou de l'objet. */
function sanctionDe(t: string): SanctionSauf | null {
  let m: RegExpExecArray | null;
  if ((m = /^(?:(?:its controller|that player|you|they) )?loses? (\d+) life$/i.exec(t))) return { perte: parseInt(m[1]!, 10) };
  if ((m = /^(?:~|it) deals (\d+) damage to (?:that player|its controller|that (?:land|creature|artifact|permanent)'s controller|them)$/i.exec(t))) return { degats: parseInt(m[1]!, 10) };
  // Osseous Sticktwister : « deals damage equal to its power to that player ».
  if ((m = /^(?:~|it) deals damage equal to (.+?) to that player$/i.exec(t))) {
    const degats = quantityOf(m[1]!, -1);
    return degats === null ? null : { degats };
  }
  if ((m = /^(?:(?:its controller|that player|you|they) )?discards? (an?|\w+) cards?$/i.exec(t)) && nombre(m[1]!)) return { defausse: nombre(m[1]!)! };
  if (/^its controller sacrifices (?:it|that creature|that permanent)$/i.test(t)) return { objet: "sacrifier" };
  if (/^destroy (?:it|that (?:land|creature|artifact|permanent|enchantment))$/i.test(t)) return { objet: "detruire" };
  if (/^return (?:it|that (?:land|creature|artifact|permanent)) to its owner's hand$/i.test(t)) return { objet: "main" };
  if (/^counter it$/i.test(t)) return { objet: "contrer" };
  if ((m = /^that player returns an? (.+?) they control to its owner's hand$/i.exec(t))) {
    const filter = filtreDe(m[1]!);
    return filter && { renvoie: filter };
  }
  if ((m = /^(?:(?:its controller|that player|you|they) )?sacrifices? an? (.+?)( other than ~)?(?: of their choice)?$/i.exec(t))) {
    const filter = filtreDe(m[1]!);
    return filter && { sacrifie: filter, ...(m[2] ? { another: true } : {}) };
  }
  return null;
}

function lireDistributive(effet: string, sauf: string): Effect | null {
  let m: RegExpExecArray | null;
  const p = PAYEUR.exec(sauf);
  if (!p) return null;
  const couts = lireCouts(p[2]!, undefined, -1);
  if (!couts) return null;
  const quiconque = /^(?:any|a) player$/i.test(p[1]!);
  const vous = /^you$/i.test(p[1]!);
  const produit = (pour: Extract<Effect, { type: "chacunSauf" }>["pour"], sinon: SanctionSauf | null): Effect | null =>
    sinon && { type: "chacunSauf", pour, cost: couts[0]!, ...(couts.length > 1 ? { ou: couts.slice(1) } : {}), sinon, ...(quiconque ? { quiconque: true } : {}) };
  const lui = /^(?:they|that player|the player|that opponent|its controller|that (?:land|creature|artifact|permanent)'s controller)$/i.test(p[1]!);
  if ((m = /^each (opponent|player|other player) (.+)$/i.exec(effet)) && (lui || quiconque)) return produit({ joueurs: /^player$/i.test(m[1]!) ? "all" : "opponents" }, sanctionDe(`that player ${m[2]!}`));
  if (/^that player returns an? .+? they control to its owner's hand$/i.test(effet) && lui) return produit({ joueurs: "event" }, sanctionDe(effet));
  if ((m = /^for each (opponent|player), (.+)$/i.exec(effet)) && (lui || quiconque)) {
    const sinon = sanctionDe(m[2]!);
    return sinon && !("objet" in sinon) && !/^you /i.test(m[2]!) ? produit({ joueurs: /^player$/i.test(m[1]!) ? "all" : "opponents" }, sinon) : null;
  }
  if (/^for each spell and ability your opponents control, counter it$/i.test(effet) && lui) return produit({ pile: "opponents" }, { objet: "contrer" });
  if ((m = /^for each [a-z]+ destroyed this way, (.+)$/i.exec(effet)) && lui) {
    const sinon = sanctionDe(m[1]!);
    return sinon && !("objet" in sinon) ? produit({ detruits: true }, sinon) : null;
  }
  // Oath of Lim-Dûl, Delaying Shield, Read the Runes : une fois par point de vie, marqueur ou carte.
  if ((m = /^for each (.+?), (.+)$/i.exec(effet)) && vous && !/^(?:that player|its controller|they)\b/i.test(m[2]!)) {
    const fois: Amount | null = /^1 life you lost$/i.test(m[1]!) ? "event" : quantityOf(`the number of ${m[1]!.replace(/^(card|[a-z]+ counter) /i, "$1s ")}`, -1);
    const sinon = sanctionDe(m[2]!);
    return fois !== null && sinon && !("objet" in sinon) ? produit({ fois }, sinon) : null;
  }
  if ((m = /^for each (.+?), (.+)$/i.exec(effet)) && (lui || quiconque) && !/this way/i.test(m[1]!)) {
    const filter = filtreDe(m[1]!);
    const sinon = sanctionDe(m[2]!);
    return filter && sinon ? produit({ permanents: filter }, sinon) : null;
  }
  return null;
}

/** « they control », « they have » → « you … », pour une condition sur le joueur de l'événement. */
const conditionDuJoueur = (t: string): string | null => {
  const m = /^(?:they|that player) (control|controls|have|has|are|is|cast|attacked) (.+)$/i.exec(t);
  if (m) return `you ${{ controls: "control", has: "have", is: "are" }[m[1]!.toLowerCase()] ?? m[1]!} ${m[2]!.replace(/\btheir\b/gi, "your")}`;
  if (/^one of their opponents /i.test(t)) return t.replace(/^one of their opponents /i, "an opponent ");
  return null;
};

const permanentVise = (s: TargetSpec | undefined): boolean => !!s && !s.player && !!(s.permanent || s.spell || s.stackAbility);

/** `sinon` : la phrase précédente n'a lieu que si cette condition est fausse (« instead »). */
export function lireAMoinsQue(phrase: string, o: OutilsSauf): { targets: TargetSpec[]; effects: Effect[]; sinon?: StaticCondition } | null {
  // Lofty Denial : « If you control a creature with flying, counter that spell unless its controller pays {4} instead » : le même contresort, un autre prix.
  const autrePrix = new RegExp(`^if ([^,]+), counter that spell unless its controller pays ${MANA} instead$`, "i").exec(phrase);
  const dernier = o.avant().at(-1);
  if (autrePrix && dernier?.type === "counter" && dernier.unless && !dernier.ifCond) {
    const cond = parseStaticCondition(autrePrix[1]!);
    return cond && { targets: o.cibles(), effects: [{ ...dernier, unless: { ...dernier.unless, mana: autrePrix[2]! }, ifCond: cond }], sinon: cond };
  }
  // Court of Ambition : « If you're the monarch, instead each opponent loses 6 life unless they discard two cards. »
  const auLieu = /^if ([^,]+), instead (.+)$/i.exec(phrase);
  if (auLieu) {
    const cond = parseStaticCondition(auLieu[1]!);
    const suite = cond && lireAMoinsQue(auLieu[2]!, o);
    return suite && !suite.sinon && suite.effects.every((e) => !e.ifCond) && o.avant().length > 0 ? { ...suite, effects: suite.effects.map((e) => ({ ...e, ifCond: cond })), sinon: cond } : null;
  }
  const parts = separer(phrase);
  if (!parts) return null;
  const { effet, sauf } = parts;
  if (/\bmay\b/i.test(effet)) return null;
  // Blood Clock : « that player returns a permanent they control to its owner's hand unless they pay 2 life » : une phrase distributive à un seul joueur.
  const distributive = lireDistributive(effet, sauf);
  if (distributive) return { targets: o.cibles(), effects: [distributive] };
  if (/^for each |^each /i.test(effet)) return null;
  const lu = o.lire(reecrire(effet));
  if (!lu || lu.effects.some((e) => e.ifPaid !== undefined || e.type === "mayPayCost" || e.type === "chacunSauf")) return null;
  // Tilonalli's Summoner : « At the beginning of the next end step, exile those tokens unless you have the city's blessing » : vérifié à l'étape de fin (603.7), pas maintenant.
  if (/^at the beginning of\b/i.test(effet)) {
    const [seul, ...autres] = lu.effects;
    return seul?.type === "delayedAtEnd" && autres.length === 0 && parseStaticCondition(sauf) ? { targets: lu.targets, effects: [{ ...seul, sauf }] } : null;
  }
  // --- Un coût ---
  const p = PAYEUR.exec(sauf);
  if (p) {
    const qui = p[1]!.toLowerCase();
    const cibles = [...lu.targets];
    const objetVise = cibles.map(permanentVise).lastIndexOf(true);
    const joueurVise = cibles.map((t) => !!t.player).lastIndexOf(true);
    let who: Who | undefined;
    let quiconque = false;
    if (qui === "you") who = undefined;
    else if (qui === "any player" || qui === "a player") [who, quiconque] = ["all", true];
    else if (qui === "any opponent" || qui === "an opponent") [who, quiconque] = ["opponents", true];
    else if (qui === "defending player") who = "defending";
    else if (/^target /.test(qui)) {
      // Rhystic Syphon : « Unless target player pays {3}, that player loses 5 life » ; Athreos : « … unless target opponent pays 3 life ».
      cibles.push(playerTarget(qui));
      who = { target: cibles.length - 1 };
      if (/\bthat player\b/i.test(effet)) for (const e of lu.effects) if ("who" in e && e.who === "event") (e as { who?: Who }).who = who;
    } else if (/controller$/.test(qui)) who = objetVise >= 0 ? { controllerOf: objetVise } : joueurVise >= 0 && /^that player or/.test(qui) ? { controllerOf: joueurVise } : /\bcounter (?:that|it)\b/i.test(effet) ? "event" : "eventController";
    else who = joueurVise >= 0 ? { target: joueurVise } : objetVise >= 0 ? { controllerOf: objetVise } : "event";
    const objet: Objet = objetVise >= 0 ? objetVise : /^sacrifices? (?:enchanted|that)\b/i.test(p[2]!) || (/\banother\b/i.test(p[2]!) && qui === "they") ? "hote" : undefined;
    const couts = lireCouts(p[2]!, objet, objetVise);
    if (couts) {
      return {
        targets: cibles,
        effects: [
          { type: "mayPayCost", cost: couts[0]!, ...(couts.length > 1 ? { ou: couts.slice(1) } : {}), ...(who ? { who } : {}), sauf: quiconque ? "quiconque" : "un" },
          ...lu.effects.map((e) => ({ ...e, ifPaid: false })),
        ],
      };
    }
  }
  // --- Une condition ---
  const joueur = conditionDuJoueur(sauf);
  if (joueur) {
    const cond = parseStaticCondition(joueur);
    return cond && lu.effects.every((e) => !e.ifJoueur) && lu.targets.every((t) => !t.player) ? { targets: lu.targets, effects: lu.effects.map((e) => ({ ...e, ifJoueur: { kind: "not", cond } })) } : null;
  }
  const cond = parseStaticCondition(sauf.replace(/^this (?:creature|permanent|enchantment|artifact) entered this turn$/i, "~ entered this turn"));
  if (cond && lu.effects.every((e) => !e.ifCond)) return { targets: lu.targets, effects: lu.effects.map((e) => ({ ...e, ifCond: { kind: "not", cond } })) };
  return null;
}

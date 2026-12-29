import { NUM } from "../text.js";
/**
 * Recherche dans la bibliothèque (701.23) : brique commune (qui cherche, où, quoi, puis ce que deviennent les cartes trouvées)
 *
 * Deuxième moitié de la brique `dessus.ts`, active comme elle seulement à la relecture `options.dessus` (un texte que les autres lecteurs lisent entier
 * n'arrive jamais ici). Les cartes trouvées deviennent « it », « them », « those cards » de cette brique : les prises (`topTake`), le reste (`topRest`)
 * et les conditions (`ifTop`) se lisent ensuite comme pour les cartes du dessus. Grammaire, une phrase à la fois :
 * - « [joueur] [may] search [zones] for [lots] [, reveal …] [, put …] [, shuffle] » (`topSearch`) ;
 * - « shuffle », « that player shuffles », « if you search your library this way, shuffle », « each player who searched … shuffles » (`topShuffle`).
 */
import { amount, parsePermanentFilter, permanentLabel, playerTarget } from "../effects-filters.js";
import type { Amount, Effect, Who } from "../effects-types.js";
import type { FiltreCarte, LotFouille, RefNom, ZoneFouille } from "../effects-types-effets-9.js";
import { quantityOf } from "../effects-variable.js";
import type { Lecture } from "./contexte.js";
import { filtreCarte, lirePrise } from "./dessus.js";

type Fouille = Extract<Effect, { type: "topSearch" }>;

/** Test bon marché avant la relecture. */
export function parleDeFouille(text: string): boolean {
  return /\bsearch(?:es)? (?:your|their|its|his or her|that|target|the)\b/i.test(text);
}

const ZONE = "(?:library|graveyard|hand)";
const RE_FOUILLE = new RegExp(
  `^(?:(you|they|target player|target opponent|that player|the player|its controller|that (?:creature|land|permanent|artifact|enchantment|spell)'s controller|each player|each opponent) (may )?)?search(?:es)? (your|their|that player's|target player's|target opponent's|its controller's|its owner's) (${ZONE}(?:(?:, and\\/or |, and |, | and\\/or | and )${ZONE})*) for (.+)$`,
  "i",
);
/** Début d'une action après l'objet cherché : « , reveal it », « and put that card … », « , shuffle ». */
const COUPE = /(?:, and |, | and )(?=(?:reveals? (?:it|them|that card|those cards)|puts? (?:it|them|that card|those cards|one|up to one|two)|exiles? (?:it|them|that card|those cards)|discards? |shuffles?)\b)/i;

const derniereCible = (c: Lecture, joueur: boolean): number => {
  for (let i = c.result.targets.length - 1; i >= 0; i--) if (!!c.result.targets[i]!.player === joueur && (joueur || !!(c.result.targets[i]!.permanent || c.result.targets[i]!.spell || c.result.targets[i]!.graveyard))) return i;
  return -1;
};

/** Le joueur d'un sujet ou d'un possessif (« that player », « its controller »). */
function joueurDe(mot: string, c: Lecture): Who | null {
  const p = mot.toLowerCase().replace(/^(target (?:player|opponent)|that player|its (?:controller|owner))'s$/, "$1");
  if (/^target (?:player|opponent)$/.test(p)) return { target: c.target(playerTarget(p)) };
  if (p === "each player") return "all";
  if (p === "each opponent") return "opponents";
  if (p === "that player" || p === "the player" || p === "they") {
    const j = derniereCible(c, true);
    if (j >= 0) return { target: j };
    const o = derniereCible(c, false);
    return o >= 0 ? { controllerOf: o } : c.result.effects.length === 0 ? "event" : null;
  }
  const o = derniereCible(c, false);
  if (o >= 0) return { controllerOf: o };
  return /controller$/.test(p) && c.result.effects.length === 0 ? "eventController" : null;
}

/** « that creature », « target nontoken creature », « ~ » : l'objet dont on prend le nom (201.2). */
function refNom(mot: string, c: Lecture): RefNom | null {
  if (/^~$/.test(mot)) return "self";
  // Infernal Tutor, Assembly Hall : « reveal a card in your hand. Search … with the same name as that card » (`revelerDeLaMain`).
  if (/^that card$/i.test(mot) && c.result.effects.some((e) => e.type === "revelerDeLaMain")) return "dessus";
  let m: RegExpExecArray | null;
  if ((m = /^target (.+)$/i.exec(mot))) {
    const f = parsePermanentFilter(m[1]!);
    return f ? { target: c.target({ label: permanentLabel(f), permanent: f }) } : null;
  }
  if ((m = /^another (.+)$/i.exec(mot))) {
    const f = parsePermanentFilter(m[1]!);
    return f ? { autre: f } : null;
  }
  if (!/^(?:that (?:card|spell|creature|land|artifact|enchantment|permanent)|the exiled card)$/i.test(mot)) return null;
  const o = derniereCible(c, false);
  if (o >= 0) return { target: o };
  return c.result.effects.length === 0 && /^that/i.test(mot) ? "event" : null;
}

/** « up to three Elf cards with different names », « a Zombie card and a Swamp card » : les lots de cartes à trouver. */
function lireLots(texte: string, c: Lecture): (Pick<Fouille, "lots" | "nomsDifferents" | "totalMv">) | null {
  let t = texte.trim();
  let x: Amount = "X";
  let m: RegExpExecArray | null;
  if ((m = /^(.+?), where X is (.+)$/i.exec(t))) {
    const q = quantityOf(m[2]!, -1);
    if (q === null) return null;
    x = q;
    t = m[1]!;
  }
  const extra: Pick<Fouille, "nomsDifferents" | "totalMv"> = {};
  if ((m = /^(.+? cards)(?:,? (?:with|that (?:each )?have) different names)( .+)?$/i.exec(t))) {
    extra.nomsDifferents = true;
    t = `${m[1]!}${m[2] ?? ""}`;
  } else if ((m = /^(.+? cards) with different names that each (have mana value .+)$/i.exec(t))) {
    extra.nomsDifferents = true;
    t = `${m[1]!} that ${m[2]!}`;
  } else if ((m = /^(.+? cards .+?) (?:with|that (?:each )?have) different names$/i.exec(t))) {
    extra.nomsDifferents = true;
    t = m[1]!;
  }
  if ((m = /^(.+? cards) with total mana value (\w+) or less$/i.exec(t))) {
    const n = /^X$/i.test(m[2]!) ? x : amount(m[2]!);
    if (typeof n === "number" && Number.isNaN(n)) return null;
    extra.totalMv = n;
    t = m[1]!;
  }
  const un = (objet: string): LotFouille | null => {
    let k: RegExpExecArray | null;
    let max: LotFouille["max"];
    let toutes = false;
    if ((k = /^any number of /i.exec(objet))) max = "any";
    else if ((k = /^all /i.exec(objet))) {
      max = "any";
      toutes = true;
    } else if ((k = /^(?:up to )?that many /i.exec(objet))) max = { q: { eventAmount: true } };
    else if ((k = new RegExp(`^(?:up to |exactly )?(an?|any|X|${NUM}) `, "i").exec(objet))) {
      max = /^(?:an?|any)$/i.test(k[1]!) ? 1 : /^X$/i.test(k[1]!) ? x : amount(k[1]!);
      if (typeof max === "number" && Number.isNaN(max)) return null;
    } else return null;
    let reste = objet.slice(k[0].length).replace(/\bthat (?:each )?have (?=mana value)/i, "with ");
    let nom: RefNom | undefined;
    const n = /^(.*?\bcards?) with (?:the same|that) name(?: as (.+))?$/i.exec(reste);
    if (n) {
      const r = n[2] ? refNom(n[2], c) : null;
      // « … as a card in your graveyard » : lu par le filtre de la carte (`nomParmi`).
      if (!r && !(n[2] && filtreCarte(reste, x))) return null;
      if (r) {
        nom = r;
        reste = n[1]!;
      }
    }
    // Une quantité comptée sur l'événement ne vaut que s'il y en a un (aucun effet avant elle).
    if (typeof max === "object" && /that many/i.test(k[0]) && c.result.effects.length > 0) return null;
    const lu = filtreCarte(reste, x);
    if (!lu) return null;
    const filtre: FiltreCarte = nom ? lu.map((b) => ({ ...b, memeNom: nom! })) : lu;
    const nu = filtre.every((b) => Object.keys(b).length === 0);
    if (toutes && nu) return null;
    return { ...(nu ? {} : { filtre }), max, ...(toutes ? { toutes: true } : {}) };
  };
  // « an Island card, a Swamp card, and a Mountain card » ; « a card named A and/or a card named B ».
  const morceaux = t.split(/(?:, and\/or |, and | and\/or | and |, )(?=an? [^,]*?\bcards?\b)/i);
  const lots = morceaux.map(un);
  if (lots.some((l) => !l) || (lots.length > 1 && lots.some((l) => l!.max !== 1))) return null;
  return { lots: lots as LotFouille[], ...extra };
}

/** « shuffle », « that player shuffles », « if you search your library this way, shuffle », « each player who searched their library this way shuffles ». */
function lireMelange(s: string, c: Lecture): boolean {
  if (!c.result.effects.some((e) => e.type === "topSearch")) return false;
  const re = /^(?:if (?:you|they|that player) search(?:es)?(?:ed)? (?:your|their) library this way, )?(?:(?:you|they|that player|the player|its controller|each player who searched (?:their|a) library this way) )?shuffles?(?: (?:your|their|that) library)?$/i;
  let m: RegExpExecArray | null;
  if (re.test(s)) {
    c.result.effects.push({ type: "topShuffle" });
    return true;
  }
  // « shuffle and put that card on top », « shuffle and put those cards on top in any order » (701.24d).
  if ((m = /^shuffles? and puts? (it|them|that card|the card|those cards)( back)? on top(?: of (?:your|their) library)?(?: in any order)?$/i.exec(s))) {
    c.result.effects.push({ type: "topShuffle" }, { type: "topTake", hits: true, max: "all", to: "top" });
    return true;
  }
  return false;
}

export function lireFouille(s0: string, c: Lecture): boolean {
  let s = s0;
  // « You may sacrifice a creature. If you do, search … » : comme `lecteurs/conditions.ts`, le sacrifice facultatif porte déjà la suite (capacité facultative).
  if (c.result.effects.length === 1 && c.result.effects[0]!.type === "sacrifice") s = s.replace(/^if you do, (?=search )/i, "");
  if (lireMelange(s, c)) return true;
  const { result } = c;
  const revele = [...result.effects].reverse().find((e) => e.type === "topSearch") as Fouille | undefined;
  if (revele && result.effects.at(-1) === revele && /^reveals? (?:it|them|that card|those cards|the card)$/i.test(s)) {
    revele.reveal = true;
    return true;
  }
  // « Reveal those cards, put them into your hand »
  const suite = revele && result.effects.at(-1) === revele ? /^reveals? (?:it|them|that card|those cards), (?:and )?(put .+)$/i.exec(s) : null;
  if (suite) {
    const une = revele!.lots.length === 1 && revele!.lots[0]!.max === 1;
    const prise = revele!.who === "you" ? lirePrise(suite[1]!, { une, x: "X", regard: true, choisies: false, toutes: false, cible: (t) => cibleHote(t, c) }) : null;
    if (!prise) return false;
    revele!.reveal = true;
    // « … instead search …. Reveal those cards » : vaut aussi pour la fouille remplacée.
    if (revele!.ifKicked) for (const e of result.effects) if (e.type === "topSearch" && e.ifKicked === false) e.reveal = true;
    result.effects.push(...prise);
    return true;
  }
  const m = RE_FOUILLE.exec(s);
  if (!m) return false;
  const cibles = result.targets.length;
  const effets = result.effects.length;
  const abandon = () => {
    result.targets.splice(cibles);
    result.effects.splice(effets);
    return false;
  };
  const sujet = m[1] && !/^you$/i.test(m[1]) ? joueurDe(m[1], c) : "you";
  if (sujet === null) return abandon();
  const poss = m[3]!.toLowerCase();
  let chez: Who | undefined;
  if (poss === "their") {
    if (sujet === "you") return abandon();
  } else if (poss === "your") {
    if (sujet !== "you") return abandon();
  } else {
    if (sujet !== "you") return abandon();
    const j = joueurDe(poss, c);
    if (j === null) return abandon();
    chez = j;
  }
  const zones = [...m[4]!.toLowerCase().matchAll(/library|graveyard|hand/g)].map((z) => z[0] as ZoneFouille);
  const [objet, ...actions] = m[5]!.split(new RegExp(COUPE, "gi"));
  const lots = lireLots(objet!, c);
  if (!lots) return abandon();
  const fouille: Fouille = {
    type: "topSearch",
    who: sujet,
    ...(chez !== undefined ? { chez } : {}),
    zones,
    ...(/and\/or/i.test(m[4]!) ? { auChoix: true } : {}),
    ...(m[2] ? { may: true } : {}),
    ...lots,
  };
  result.effects.push(fouille);
  const une = fouille.lots.length === 1 && fouille.lots[0]!.max === 1;
  const plusieurs = sujet === "all" || sujet === "opponents";
  for (let k = 0; k < actions.length; k++) {
    const a = actions[k]!.trim();
    if (/^reveals? /i.test(a)) {
      fouille.reveal = true;
      continue;
    }
    if (lireMelange(a, c)) continue;
    // « discard a card at random » : un effet ordinaire entre deux actions sur les cartes trouvées.
    const autre = sujet === "you" && /^discard /i.test(a) ? c.readAlone(`D${a.slice(1)}`) : null;
    if (autre && autre.targets.length === 0) {
      result.effects.push(...autre.effects);
      continue;
    }
    // « put one of them onto the battlefield tapped and the other into your hand » : le « and … » n'est pas une nouvelle action.
    const prise = lirePrise(a.replace(/^puts /i, "put ").replace(/^exiles /i, "exile "), { une, x: "X", regard: true, choisies: false, toutes: false, cible: (texte) => cibleHote(texte, c) });
    // Chaque joueur dispose de ses cartes : seulement « them » (un choix de chacun se lirait comme un choix unique).
    if (!prise || (plusieurs && prise.some((e) => e.type !== "topTake" || !e.hits))) return abandon();
    result.effects.push(...prise.map((e) => (e.type === "topTake" && !e.hits && sujet !== "you" ? { ...e, chooser: "owner" as const } : e)));
  }
  return true;
}

/** « attached to target creature / target player » : la cible de l'hôte. */
export function cibleHote(texte: string, c: Lecture): number | null {
  const t = texte.replace(/^target /i, "");
  if (/^(?:player|opponent)$/i.test(t)) return c.target(playerTarget(`target ${t}`));
  const f = parsePermanentFilter(t);
  return f ? c.target({ label: permanentLabel(f), permanent: f }) : null;
}

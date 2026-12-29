/**
 * Équipements : les phrases d'effet que rien d'autre ne lit
 *
 * Lecture de dernier recours de `parseSpellEffects` (appelée par `effects.ts` après `lireSuiteObjet` : une lecture existante ne change jamais). « Equipped creature » est
 * l'hôte de la source (301.5a), « it » / « that creature » l'objet de l'événement.
 *   - « put a +1/+1 counter on equipped creature if it's blue » : la condition sur l'hôte, vérifiée à la résolution (608.2c) ;
 *   - « You may draw two cards. If you do, … », « You may return up to one target … » après une autre phrase : le choix se fait à la résolution (608.2d) ;
 *   - « destroy all permanents other than ~ », « goad each creature that player controls », « tap or untap equipped creature »,
 *     « you may have target creature block it this turn if able », « put an Aura card from your hand onto the battlefield attached to it »,
 *     « deals damage equal to … to defending player », « that player sacrifices … . If they do, … ».
 */
import { COLORS, parsePermanentFilter, permanentLabel } from "../effects-filters.js";
import { knownKeyword } from "../effects-support.js";
import type { Effect, SpellEffects, TargetSpec } from "../effects-types.js";
import { parseSpellEffects } from "../effects.js";
import { quantityOf } from "../effects-variable.js";
import { parseStaticCondition } from "../statics.js";
import { keywordList } from "../text.js";
import { parsePermanentAbilities } from "../triggers.js";
import type { Lecture } from "./contexte.js";

type Lu = { targets: TargetSpec[]; effects: Effect[] };
const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const siPaye = (l: Effect[]): Effect[] => l.map((e) => ({ ...e, ifPaid: true as const }));

export function lireEquipement(c: Lecture, phrase: string, lire: (texte: string) => Lu | null): boolean {
  const { result, target } = c;
  let m: RegExpExecArray | null;
  // Mabel, Icingdeath : « create Cragflame, a legendary colorless Equipment artifact token with "…" and equip {2} » (111.3 : ces caractéristiques sont celles du jeton).
  if ((m = /^(?:you )?create ([A-Z~][^"]*), a (legendary )?(colorless|white|blue|black|red|green) Equipment artifact token with ("[^"]+"(?:,? "[^"]+")*),? and (equip \{\d+\})$/i.exec(phrase))) {
    // Le nom du jeton reprend celui de la carte (« Icingdeath, Frost Tongue ») : `selfToTilde` l'a remplacé par « ~ ».
    const name = m[1]!.replace(/~/g, c.cardName.split(",")[0]!);
    const text = [...[...m[4]!.matchAll(/"([^"]+)"/g)].map((q) => q[1]!.replace(/[.,]?$/, ".")), cap(m[5]!)].join("\n");
    if (parsePermanentAbilities(text, name).unknown.length > 0) return false;
    result.effects.push({ type: "customArtifactToken", name, count: 1, text, subtype: "Equipment", ...(m[2] ? { legendary: true } : {}), ...(m[3] === "colorless" ? {} : { color: COLORS[m[3]!.toLowerCase()]! }) });
    return true;
  }
  if (/["•]/.test(phrase)) return false;
  const ajouter = (lu: Lu, effets: Effect[] = lu.effects): true => {
    result.targets.push(...lu.targets.slice(result.targets.length));
    result.effects.push(...effets);
    return true;
  };
  // Les anneaux (Ring of Evos Isle…) : la condition porte sur l'hôte au moment de la résolution.
  if ((m = /^(put .+ on (?:equipped|enchanted) creature) if it's (.+)$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(`${m[2]!} creature`);
    const lu = filtre && lire(cap(m[1]!));
    return !!lu && ajouter(lu, lu.effects.map((e) => ({ ...e, ifCond: { kind: "hote" as const, filtre } })));
  }
  if (/^destroy all (?:permanents other than ~|other permanents)$/i.test(phrase)) {
    result.effects.push({ type: "destroyAll", filter: { types: [], notTypes: [] }, exceptSelf: true });
    return true;
  }
  if (/^goad each creature that player controls$/i.test(phrase)) {
    result.effects.push({ type: "goad", targets: [], each: { types: ["creature"], notTypes: [] }, deLEvenement: true });
    return true;
  }
  if (/^(?:you may )?tap or untap (?:equipped|enchanted) (?:creature|permanent)$/i.test(phrase)) {
    result.effects.push({ type: "tapOrUntap", target: "hote" });
    return true;
  }
  // Grappling Hook : une exigence de blocage (509.1c), si le joueur le veut.
  if ((m = /^(you may have )?target creature blocks? it this turn if able$/i.exec(phrase))) {
    const permanent = parsePermanentFilter("creature")!;
    const effet: Effect = { type: "forceBlock", target: target({ label: permanentLabel(permanent), permanent }), attackerIsEvent: true };
    result.effects.push(...(m[1] ? [{ type: "peut" } as Effect, ...siPaye([effet])] : [effet]));
    return true;
  }
  // Holy Avenger : seulement une Aura qui peut enchanter cette créature (303.4a, 303.4g).
  if (/^you may put an aura card from your hand onto the battlefield attached to (?:it|that creature|equipped creature)$/i.test(phrase)) {
    result.effects.push({ type: "auraDeLaMain" });
    return true;
  }
  // Barret Wallace : « it deals damage equal to the number of … to defending player ».
  if ((m = /^(it|~) deals damage equal to (.+) to defending player$/i.exec(phrase))) {
    // Iron Mastiff : « ~ deals damage equal to its power » : la sienne, pas celle de l'objet de l'événement.
    const q = quantityOf(m[1] === "~" ? m[2]!.replace(/^its /i, "~'s ") : m[2]!, -1);
    if (!q) return false;
    result.effects.push({ type: "damageGroup", amount: q, permanents: [], players: "defending" });
    return true;
  }
  // « Defending player sacrifices a creature of their choice. If they do, … »
  const avant = result.effects.at(-1);
  if ((m = /^if they do, (.+)$/i.exec(phrase)) && avant?.type === "sacrificeMany") {
    const lu = lire(cap(m[1]!.replace(/^you create /i, "create ")));
    if (!lu) return false;
    avant.suivi = true;
    return ajouter(lu, siPaye(lu.effects));
  }
  if (/^attach it to ~$/i.test(phrase) && avant?.type === "customArtifactToken" && avant.subtype === "Equipment") {
    result.effects.push({ type: "attacherJetonCree" });
    return true;
  }
  if (/^~ deals that much damage to each other creature defending player controls$/i.test(phrase)) {
    result.effects.push({ type: "blessuresAuxAutres" });
    return true;
  }
  if (/^sacrifice (?:equipped|enchanted) creature$/i.test(phrase)) {
    result.effects.push({ type: "sacrifierHote" });
    return true;
  }
  if ((m = /^(you may )?attach all equipment attached to that creature to ~$/i.exec(phrase))) {
    result.effects.push(...(m[1] ? [{ type: "peut" } as Effect, { type: "attacherSesEquipements", ifPaid: true } as Effect] : [{ type: "attacherSesEquipements" } as Effect]));
    return true;
  }
  if (/^you may exile one of those creatures$/i.test(phrase)) {
    result.effects.push({ type: "exilerUneDuLot" });
    return true;
  }
  if ((m = /^you may cast an? (.+) spell from that player's graveyard this turn(, and you may spend mana as though it were mana of any color to cast that spell)?$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(m[1]!);
    if (!filtre) return false;
    result.effects.push({ type: "lancerDuCimetiereAdverse", filtre, ...(m[2] ? { toutesCouleurs: true as const } : {}) });
    return true;
  }
  // Nahiri, Forged in Fury : la permission gratuite remplace, pour un Équipement, celle de la phrase d'avant.
  if (/^you may cast equipment spells this way without paying their mana costs$/i.test(phrase) && avant?.type === "playExiledThisTurn") {
    result.effects.push({ type: "permissionExil", from: "thisWay", free: true, until: "turn", filter: { subtype: "Equipment" } });
    return true;
  }
  const visee = result.targets.at(-1)?.permanent?.types.includes("creature") ? result.targets.length - 1 : -1;
  // Awaken the Sleeper : « If it's equipped, you may destroy all Equipment attached to that creature. »
  if (visee >= 0 && /^if (?:it|that creature)(?:'s| is) equipped, you may destroy all equipment attached to (?:it|that creature)$/i.test(phrase)) {
    const ifTargetIs = { target: visee, filtre: { types: ["creature"], notTypes: [], equipped: true } };
    result.effects.push({ type: "peut", ifTargetIs }, { type: "detruireSesEquipements", target: visee, ifTargetIs, ifPaid: true });
    return true;
  }
  // Pathway Arrows : « If a colorless creature is dealt damage this way, tap it. » (des blessures prévenues ne comptent pas)
  if (visee >= 0 && avant?.type === "damage" && avant.target === visee && (m = /^if an? (.*creature) is dealt damage this way, (tap it|.+)$/i.exec(phrase))) {
    const filtre = parsePermanentFilter(m[1]!);
    const lu: Lu | null = /^tap it$/i.test(m[2]!) ? { targets: [], effects: [{ type: "tap", target: visee }] } : lire(cap(m[2]!));
    return !!filtre && !!lu && ajouter(lu, lu.effects.map((e) => ({ ...e, ifTargetIs: { target: visee, filtre }, siBlesse: true as const })));
  }
  // Éowyn : « If that creature is equipped, it gains first strike and vigilance until end of turn instead. »
  if (visee >= 0 && avant?.type === "pumpTarget" && avant.target === visee && !avant.ifTargetIs && (m = /^if that creature is equipped, it gains (.+) until end of turn instead$/i.exec(phrase))) {
    const filtre = { types: ["creature"], notTypes: [], equipped: true };
    const keywords = keywordList(m[1]!);
    if (keywords.length === 0 || !keywords.every(knownKeyword)) return false;
    avant.ifTargetIs = { target: visee, filtre, not: true };
    result.effects.push({ type: "pumpTarget", target: visee, power: 0, toughness: 0, keywords, ifTargetIs: { target: visee, filtre } });
    return true;
  }
  // Sorcerer's Wand : « If this creature is a Wizard, it deals 2 damage instead. »
  if (avant?.type === "damage" && typeof avant.amount === "number" && !avant.ifCond && (m = /^if (.+), (?:it|~) deals (\d+) damage instead$/i.exec(phrase))) {
    const cond = parseStaticCondition(m[1]!.replace(/^this creature\b/i, "~"));
    if (!cond) return false;
    result.effects.push({ ...avant, amount: parseInt(m[2]!, 10), ifCond: cond });
    avant.ifCond = { kind: "not", cond };
    return true;
  }
  if ((m = /^(.+) unless it was unattached from an? ([A-Z][a-z]+)$/.exec(phrase))) {
    const lu = lire(m[1]!);
    return !!lu && ajouter(lu, lu.effects.map((e) => ({ ...e, saufDetacheDe: m![2]! })));
  }
  // « You may X » : le choix est fait à la résolution ; les cibles, elles, sont choisies en mettant la capacité sur la pile (603.3d).
  if ((m = /^you may ((?:draw|return up to one target) .+)$/i.exec(phrase))) {
    const lu = lire(cap(m[1]!));
    if (!lu || lu.effects.some((e) => e.ifPaid !== undefined)) return false;
    return ajouter(lu, [{ type: "peut" }, ...siPaye(lu.effects)]);
  }
  if ((m = /^if you do, (.+)$/i.exec(phrase)) && avant?.ifPaid && result.effects.some((e) => e.type === "peut")) {
    const lu = lire(cap(m[1]!));
    return !!lu && ajouter(lu, siPaye(lu.effects));
  }
  return false;
}

const complet = (lu: SpellEffects | undefined): lu is SpellEffects => !!lu && lu.unknown.length === 0 && lu.effects.length > 0 && !lu.modes;
type Corps = { effects: SpellEffects; optional: boolean };

/** Le corps d'une capacité déclenchée que rien d'autre ne lit ; `relire` : `parseTriggerBody` sur un texte réécrit. */
export function corpsEquipement(texte: string, relire: (texte: string) => (Corps & Record<string, unknown>) | null): Corps | null {
  const t = texte.trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  const lire = (x: string) => parseSpellEffects(`${cap(x)}.`, "~");
  // Sword of Light and Shadow : le gain n'est pas facultatif, le retour l'est, et se décide à la résolution.
  if ((m = /^(you gain \d+ life)(?: and|\.) you may (return up to one target [^.]+)$/i.exec(t))) {
    const [vie, retour] = [lire(m[1]!), lire(m[2]!)];
    if (!complet(vie) || !complet(retour)) return null;
    return { effects: { targets: retour.targets, effects: [...vie.effects, { type: "peut" }, ...siPaye(retour.effects)], unknown: [] }, optional: false };
  }
  // Whispersteel Dagger : une permission pour le tour, pas un choix à la résolution.
  if (/^you may cast an? .+ spell from that player's graveyard this turn\b/i.test(t)) {
    const permission = lire(t);
    return complet(permission) ? { effects: permission, optional: false } : null;
  }
  // Sword of Hearth and Home : la créature exilée puis le terrain ; la créature d'abord, pour voir arriver le terrain (603.6a, arrivées simultanées).
  if ((m = /^exile up to one target creature you own, then (search your library for a basic land card)\. put both cards onto the battlefield under your control, then shuffle$/i.exec(t))) {
    const [exil, terrain] = [lire("exile up to one target creature you own"), lire(`${m[1]!}, put it onto the battlefield, then shuffle`)];
    if (!complet(exil) || !complet(terrain)) return null;
    return { effects: { targets: exil.targets, effects: [...exil.effects, { type: "returnEventCard", tapped: false, owner: false, exilee: true }, ...terrain.effects], unknown: [] }, optional: false };
  }
  // Trepanation Blade.
  if ((m = /^(defending player reveals cards from the top of their library until they reveal an? \w+ card)\. (?:the creature|it|that creature) gets \+1\/\+0 until end of turn for each card revealed this way\. That player puts the revealed cards into their graveyard$/i.exec(t))) {
    const corps = relire(`${m[1]!}, then puts those cards into their graveyard.`);
    const [revele, ...range] = corps?.effects.effects ?? [];
    if (!corps || corps.effects.unknown.length > 0 || revele?.type !== "topLook" || range.length !== 1) return null;
    const pump: Effect = { type: "pumpAttached", power: 0, toughness: 0, x: { amount: { q: { revealedCount: true } }, power: true, toughness: false } };
    return { effects: { ...corps.effects, effects: [revele, pump, ...range] }, optional: false };
  }
  // Saw : « sacrifice a permanent other than that creature or this Equipment ».
  if ((m = /^(you may sacrifice )an? (permanent|artifact|creature) other than that creature or ~(\. If you do, .+)$/i.exec(t))) {
    const corps = relire(`${m[1]!}another ${m[2]!}${m[3]!}.`);
    const cout = corps?.effects.effects[0];
    if (!corps || corps.effects.unknown.length > 0 || cout?.type !== "sacrifice") return null;
    return { ...corps, effects: { ...corps.effects, effects: [{ ...cout, filter: { ...cout.filter, saufHote: true } }, ...corps.effects.effects.slice(1)] } };
  }
  // Oathkeeper : « return that card … if it's a Samurai card » (changelin compris, 702.73a : la carte au cimetière).
  if ((m = /^(return that card to the battlefield under your control) if it's an? ([A-Z][a-z]+) card$/i.exec(t))) {
    const corps = relire(`${m[1]!}.`);
    const retour = corps?.effects.effects[0];
    if (!corps || corps.effects.effects.length !== 1 || retour?.type !== "returnEventCard") return null;
    return { ...corps, effects: { ...corps.effects, effects: [{ ...retour, siType: m[2]! }] } };
  }
  // Dancing Sword : il devient une créature, et n'est plus un Équipement (aucune durée : pour toujours, 611.2a).
  if ((m = /^you may have ~ become an? (\d+)\/(\d+) ([A-Z][a-z]+) artifact creature with ([a-z ]+?)(?: and (ward \{\d+\}))?\. If you do, it isn't an Equipment$/i.exec(t))) {
    const keywords = keywordList(m[4]!);
    if (keywords.length === 0 || !keywords.every(knownKeyword)) return null;
    const forme = { types: ["Artifact", "Creature"], remplace: true as const, subtypes: [m[3]!], sansSousTypes: ["Equipment"], base: { power: parseInt(m[1]!, 10), toughness: parseInt(m[2]!, 10) }, keywords, ...(m[5] ? { abilities: [cap(m[5])] } : {}) };
    return { effects: { targets: [], effects: [{ type: "devientEnPlus", forme, sur: "source", duration: "forever" }], unknown: [] }, optional: true };
  }
  // The Irencrag : nouveau nom, nouveaux types, et seulement les capacités qu'il gagne (613.1).
  if ((m = /^you may have ~ become a legendary Equipment artifact named ([^."]+)\. If you do, it gains (equip \{\d+\}) and "(Equipped creature gets [+-]\d+\/[+-]\d+)\.?" and loses all other abilities$/i.exec(t))) {
    const forme = { nom: m[1]!, types: ["Artifact"], legendary: true as const, subtypes: ["Equipment"], perdTout: true as const, abilities: [cap(m[2]!), `${m[3]!}.`] };
    return { effects: { targets: [], effects: [{ type: "devientEnPlus", forme, sur: "source", duration: "forever" }], unknown: [] }, optional: true };
  }
  // Starfleet Communicator : X est compté une fois (608.2c), puis les terrains sont choisis parmi la main, cartes piochées comprises.
  if ((m = /^draw X cards, then you may put up to X land cards from your hand onto the battlefield tapped, where X is (.+)$/i.exec(t))) {
    const q = quantityOf(m[1]!, -1);
    if (q === null) return null;
    return { effects: { targets: [], effects: [{ type: "draw", who: "you", count: q }, { type: "terrainsDeLaMain", max: q, tapped: true }], unknown: [] }, optional: false };
  }
  return null;
}

/**
 * Une déclaration d'attaquants vue comme un tout (508.3b à 508.3e), pour ce que `on: "attack"` et `on: "attackPlayer"` ne disent pas :
 * qui attaque, avec quoi (filtre, nombre, force totale), qui ou quoi (un joueur, un adversaire, un planeswalker à toi, le joueur ensorcelé),
 * une fois pour toutes ou une fois par joueur attaqué. `lotsDAssaut` rend un lot par déclenchement : « those creatures », et le joueur attaqué.
 */
import { creatureStats } from "./combat.js";
import { parsePermanentFilter } from "./effects-filters.js";
import { matchesPermanent } from "./effects-match.js";
import type { PermanentFilter } from "./effects-types.js";
import { areTeammates } from "./modes.js";
import { NUMBER_WORDS } from "./text.js";
import type { TriggerEvent, Whose } from "./triggers-types.js";
import type { CardInstance, CardInstanceId, GameState, PlayerId } from "./types.js";

export interface Assaut {
  ev: "assaut";
  /** Le joueur attaquant. */
  qui: Whose | "autre";
  /** Seuls ces attaquants comptent. */
  attaquants?: PermanentFilter;
  min?: number;
  /** « with exactly two creatures ». */
  exact?: number;
  /** « with total power 12 or greater » ; `premiere` : « for the first time each turn ». */
  force?: number;
  premiere?: true;
  /**
   * Ce qui est attaqué. « attacks a player » : le joueur lui-même, ni ses planeswalkers ni ses batailles (508.3e) ;
   * `joueurOuPw` : « a player or planeswalker », une fois par joueur ou planeswalker attaqué.
   */
  cible?: /** « attacks you » : toi, pas tes planeswalkers. */ "toi" | "joueur" | "adversaire" | "enchante" | "joueurOuPw" | "tonPw" | /** Tenuous Truce : toi contre l'adversaire enchanté, ou lui contre toi ; ses planeswalkers et les tiens comptent. */ "treve";
  /** Une fois pour toute la déclaration, même si plusieurs joueurs sont attaqués (« one or more of your opponents »). */
  ensemble?: true;
  /** « attacks a player alone » : seule créature déclarée attaquante (506.5). */
  seule?: true;
  /** « all non-Wall creatures you control attack ». */
  toutes?: PermanentFilter;
  /** Firemane Commando, Mirkwood Trapper : aucune de ces créatures n'attaque le contrôleur de la capacité. */
  pasToi?: true;
  /** « ~ and another creature attack different players ». */
  differents?: true;
}

type Declaration = Extract<TriggerEvent, { type: "attackDeclared" }>;
export type Lot = { joueur?: PlayerId; ids: CardInstanceId[] };

export function lotsDAssaut(g: GameState, q: Assaut, event: Declaration, source: Pick<CardInstance, "instanceId" | "controllerId">): Lot[] {
  const moi = source.controllerId;
  const adverse = (id: PlayerId) => id !== moi && !areTeammates(g, id, moi);
  const attaquant = event.playerId;
  if (q.qui === "you" ? attaquant !== moi : q.qui === "opponent" ? !adverse(attaquant) : q.qui === "autre" ? attaquant === moi : false) return [];
  const objet = (id: CardInstanceId) => g.combat?.attackTargets?.[id];
  const estPw = (id: CardInstanceId | undefined) => !!id && !!g.cards[id] && matchesPermanent(g, g.cards[id]!, { types: ["planeswalker"], notTypes: [] }, moi);
  const enchante = g.cards[source.instanceId]?.attachedPlayer;
  const vise = (id: CardInstanceId, joueur: PlayerId): boolean => {
    switch (q.cible) {
      case undefined: return true;
      case "joueur": return !objet(id);
      case "toi": return !objet(id) && joueur === moi;
      case "adversaire": return !objet(id) && adverse(joueur);
      case "enchante": return !objet(id) && joueur === enchante;
      case "joueurOuPw": return !objet(id) || estPw(objet(id));
      case "tonPw": return joueur === moi && estPw(objet(id));
      case "treve": return ((attaquant === moi && joueur === enchante) || (attaquant === enchante && joueur === moi)) && (!objet(id) || estPw(objet(id)));
    }
  };
  if (q.pasToi && Object.entries(event.attackers).some(([id, joueur]) => joueur === moi && !objet(id))) return [];
  if (q.differents) {
    const mien = event.attackers[source.instanceId];
    const autre = Object.entries(event.attackers).some(([id, joueur]) => id !== source.instanceId && !objet(id) && joueur !== mien);
    return mien && !objet(source.instanceId) && autre ? [{ ids: [source.instanceId] }] : [];
  }
  if (q.toutes) {
    const voulues = Object.values(g.cards).filter((c) => c.zone === "battlefield" && matchesPermanent(g, c, q.toutes!, moi));
    return voulues.length > 0 && voulues.every((c) => event.attackers[c.instanceId] !== undefined) ? [{ ids: Object.keys(event.attackers) }] : [];
  }
  if (q.seule && Object.keys(event.attackers).length !== 1) return [];
  const convient = (id: CardInstanceId) => !q.attaquants || (!!g.cards[id] && matchesPermanent(g, g.cards[id]!, q.attaquants, moi));
  const lots = new Map<string, Lot>();
  for (const [id, joueur] of Object.entries(event.attackers)) {
    if (!vise(id, joueur) || !convient(id)) continue;
    const cle = !q.cible || q.ensemble || q.cible === "toi" ? "" : (objet(id) ?? joueur);
    // « that player » : le joueur attaqué ; pour tes planeswalkers, c'est l'attaquant (celui de l'événement).
    const lot = lots.get(cle) ?? { ids: [], ...(cle && q.cible !== "tonPw" ? { joueur } : {}) };
    lot.ids.push(id);
    lots.set(cle, lot);
  }
  return [...lots.values()].filter(({ ids }) => {
    if (ids.length < (q.min ?? 1) || (q.exact !== undefined && ids.length !== q.exact)) return false;
    if (q.force === undefined) return true;
    if (q.premiere && (event.forceAvant ?? -Infinity) >= q.force) return false;
    return ids.reduce((n, id) => n + creatureStats(g, g.cards[id]!).power, 0) >= q.force;
  });
}

const QUI: Record<string, Assaut["qui"]> = { you: "you", "a player": "any", "an opponent": "opponent", "another player": "autre" };
const nombre = (mot: string): number => NUMBER_WORDS[mot.toLowerCase()] ?? parseInt(mot, 10);

/** « creatures you control with flying that entered this turn » : au singulier, pour le lecteur de filtres. */
function filtre(texte: string): PermanentFilter | null {
  return parsePermanentFilter(texte.replace(/^creatures\b/i, "creature").replace(/\b([A-Z][a-z]+)s\b/g, "$1").replace(/ your opponents control\b/i, " an opponent controls"));
}

export function lireAssaut(t: string): Assaut | null {
  let m: RegExpExecArray | null;
  if ((m = /^(.+) and none of them attack you$/i.exec(t))) {
    const base = lireAssaut(m[1]!);
    return base && { ...base, pasToi: true };
  }
  if ((m = /^(a player|an opponent) attacks you with (\w+) or more creatures$/i.exec(t)) && NUMBER_WORDS[m[2]!.toLowerCase()]) return { ev: "assaut", qui: QUI[m[1]!.toLowerCase()]!, min: nombre(m[2]!), cible: "toi" };
  // Frenzied Gorespawn, Garruk ; Whirlwind : « one or more creatures you control that entered this turn attack a player ».
  if ((m = /^(one|two|three|four|five) or more (.+?) attack( a player| one or more players| one of your opponents)?$/i.exec(t))) {
    const f = filtre(m[2]!);
    if (!f || (!m[3] && !/\b(?:control|opponents)\b/i.test(m[2]!))) return null;
    return { ev: "assaut", qui: f.controller === "you" ? "you" : f.controller === "opponent" ? "opponent" : "any", attaquants: f, min: nombre(m[1]!), ...(m[3] ? { cible: /opponents/i.test(m[3]) ? "adversaire" : "joueur", ...(/players/i.test(m[3]) ? { ensemble: true as const } : {}) } : {}) };
  }
  // Curse of Chaos, Rigo, Oath of Kaya, Firemane Commando, Champions from Beyond, Love on the Battlefield.
  if ((m = /^(you|a player|an opponent|another player) attacks?( enchanted player| a player or planeswalker| a planeswalker you control)? with (?:(\w+) or more|(exactly) (\w+)) (.+)$/i.exec(t)) && (!m[3] || NUMBER_WORDS[m[3].toLowerCase()])) {
    const tout = /^creatures?$/i.test(m[6]!);
    const f = tout ? undefined : filtre(m[6]!);
    if (f === null) return null;
    const cible = m[2]?.trim().toLowerCase();
    return {
      ev: "assaut",
      qui: QUI[m[1]!.toLowerCase()]!,
      ...(f ? { attaquants: f } : {}),
      ...(m[4] ? { exact: nombre(m[5]!) } : { min: nombre(m[3]!) }),
      ...(cible ? { cible: cible.startsWith("enchanted") ? "enchante" : cible.startsWith("a player") ? "joueurOuPw" : "tonPw" } : {}),
    };
  }
  if ((m = /^you attack with creatures with total power (\d+) or greater( for the first time each turn)?$/i.exec(t))) return { ev: "assaut", qui: "you", force: parseInt(m[1]!, 10), ...(m[2] ? { premiere: true } : {}) };
  // Breena, Ellie (508.3e : une fois par adversaire attaqué) ; Jolene (« one or more » : une fois).
  if ((m = /^a player attacks (one or more|one) of your opponents$/i.exec(t))) return { ev: "assaut", qui: "any", cible: "adversaire", ...(/more/i.test(m[1]!) ? { ensemble: true } : {}) };
  // Karazikar : l'attaquant est un de tes adversaires, le joueur attaqué un autre (508.3e : une fois par joueur attaqué).
  if (/^an opponent attacks another one of your opponents$/i.test(t)) return { ev: "assaut", qui: "opponent", cible: "adversaire" };
  if (/^a creature you control attacks a player alone$/i.test(t)) return { ev: "assaut", qui: "you", cible: "joueur", seule: true };
  if ((m = /^all (.+?) you control attack$/i.exec(t))) {
    const toutes = filtre(`${m[1]!} you control`);
    return toutes && { ev: "assaut", qui: "you", toutes };
  }
  // Une seule déclaration d'attaquants remplit au plus une des deux moitiés : un seul déclenchement.
  if (/^you attack enchanted opponent or a planeswalker they control or when they attack you or a planeswalker you control$/i.test(t)) return { ev: "assaut", qui: "any", cible: "treve", ensemble: true };
  if (/^~ and another creature attack different players$/i.test(t)) return { ev: "assaut", qui: "any", differents: true };
  return null;
}

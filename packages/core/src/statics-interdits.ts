import { withReadOnlyLayers } from "./layers.js";
/**
 * Interdictions faites aux joueurs par un permanent (101.2) : « Players can't cast creature spells », « Each player can't cast more than one spell each
 * turn », « During combat, players can't cast instant spells or activate abilities that aren't mana abilities ». Ce qui est interdit : `interdictions.ts`.
 * Les interdictions des sorts et capacités résolus (`GameState.interdictions`) sont jugées ici aussi, par les mêmes fonctions.
 */
import { areTeammates } from "./modes.js";
import { type Interdit, type SortInterdit, interditFr, lireInterdits } from "./interdictions.js";
import { interditObjetKeyword } from "./interdits-objet.js";
import { battlefield, emblems, staticsOf, staticsOfOrEmblem } from "./statics-acces.js";
import { cardTypeLine, stateOf } from "./statics-comptage.js";
import { parseStaticCondition, staticConditionHolds } from "./statics-conditions.js";
import { grant, spellClassMatches } from "./statics-filtres.js";
import { memeNomQue, nomsDeCarte } from "./statics-noms.js";
import type { StaticAbility } from "./statics-types.js";
import type { CardInstance, GameState, PlayerId } from "./types.js";

const ETAPES_DE_COMBAT = ["beginCombat", "declareAttackers", "declareBlockers", "combatDamage", "endCombat"];

export type QuiInterdit = "you" | "opponents" | "players" | "enchanted" | "controleurHote" | "defenseur";

const QUI: [RegExp, QuiInterdit][] = [
  [/^you /i, "you"],
  [/^(?:your opponents|each opponent) /i, "opponents"],
  [/^(?:players|each player) /i, "players"],
  [/^enchanted player /i, "enchanted"],
  [/^enchanted (?:creature|permanent)'s controller /i, "controleurHote"],
  [/^defending player /i, "defenseur"],
];

/** Lit une ligne d'interdiction, d'un joueur ou d'un objet ; `lire` : la lecture des autres statiques. */
export function parseLigneInterdit(ligne: string, lire: (l: string) => StaticAbility | null): StaticAbility | null {
  const l = ligne.trim().replace(/\.$/, "");
  if (!/can't/i.test(l) || /"/.test(l)) return null;
  return parseInterditJoueur(l) ?? parseInterditObjet(l, lire);
}

function parseInterditJoueur(ligne: string): StaticAbility | null {
  let l = ligne;
  let pendant: "combat" | undefined;
  let when: ReturnType<typeof parseStaticCondition> | undefined;
  let m: RegExpExecArray | null;
  if ((m = /^during combat, (.+)$/i.exec(l)) || (m = /^(.+) during combat$/i.exec(l))) {
    pendant = "combat";
    l = m[1]!;
  }
  if ((m = /^as long as ([^,]+), (.+)$/i.exec(l)) || (m = /^((?:(?! as long as ).)+) as long as (.+)$/i.exec(l))) {
    const [cond, corps] = /^as long as/i.test(l) ? [m[1]!, m[2]!] : [m[2]!, m[1]!];
    // « As long as ~ is attacking, defending player … » : le défenseur n'existe que si la source attaque.
    if (/^~ is attacking$/i.test(cond) && /^defending player /i.test(corps)) l = corps;
    else {
      when = parseStaticCondition(cond);
      if (!when) return null;
      l = corps;
    }
  } else if (/^defending player /i.test(l)) return null;
  // « Creature spells can't be cast » = « Players can't cast creature spells ».
  if ((m = /^(.* spells) can't be cast$/i.exec(l))) l = `Players can't cast ${m[1]!}`;
  if (/^players can't activate planeswalkers' loyalty abilities$/i.test(l)) l = "Players can't activate loyalty abilities";
  const qui = QUI.find(([re]) => re.test(l));
  const quoi = qui && /^can't /i.test(l.replace(qui[0], "")) ? lireInterdits(l.replace(qui[0], "").slice("can't ".length)) : null;
  if (!qui || !quoi) return null;
  // Ce qui n'a de sens qu'à la résolution d'un effet (« that spell », « that creature »).
  if (quoi.some((i) => i.quoi === "lancer" && (i.sort.memeMv || i.sort.nom === "cible"))) return null;
  return { kind: "interdit", qui: qui[1], quoi, ...(pendant ? { pendant } : {}), ...(when ? { when } : {}) };
}

/** « Creatures you control can't be the targets of blue spells … », « ~ can't have counters put on it », « Activated abilities of artifacts and creatures can't be activated ». */
function parseInterditObjet(l: string, lire: (l: string) => StaticAbility | null): StaticAbility | null {
  let m: RegExpExecArray | null;
  // Intercessor's Arrest : « Enchanted permanent can't attack, block, or crew Vehicles. Its activated abilities can't be activated … ».
  if ((m = /^(enchanted .+?)\. its (activated abilities can't be activated(?: unless they're mana abilities)?)$/i.exec(l))) return lire(`${m[1]!}, and its ${m[2]!}`);
  // Frozen in Ice : « Enchanted creature loses all abilities and can't become untapped ».
  if ((m = /^(enchanted \w+) (loses all abilities and can't .+)$/i.exec(l))) return lire(`${m[1]!} gets +0/+0, ${m[2]!}`);
  // Stupefying Touch : « Enchanted creature's activated abilities can't be activated ».
  if ((m = /^((?:enchanted|equipped) \w+)'s (activated abilities can't be activated(?: unless they're mana abilities)?)$/i.exec(l))) return lire(`${m[1]!} gets +0/+0 and its ${m[2]!}`);
  // Damping Matrix, Clarion Conqueror : plusieurs types de permanent, un seigneur dont les filtres s'ajoutent.
  if ((m = /^activated abilities of ([a-z]+s(?:(?:, and |, | and )[a-z]+s)+) (can't be activated(?: unless they're mana abilities)?)$/i.exec(l))) {
    const lus = m[1]!.split(/,? and |, /).map((t) => lire(`Activated abilities of ${t} ${m![2]!}`));
    const premier = lus[0];
    if (premier?.kind !== "anthem" || !lus.every((x) => x?.kind === "anthem")) return null;
    return { ...premier, filters: lus.flatMap((x) => (x as Extract<StaticAbility, { kind: "anthem" }>).filters) };
  }
  m = /^((?:(?!\bcan't\b).)+?) ((?:can't (?:be (?:the targets?|enchanted|equipped|turned)|have|become|phase|transform)|(?:can't attack or block, and )?their activated abilities with).*)$/i.exec(l);
  if (!m || / (?:gets?|ha(?:s|ve)|and|is|are) /i.test(` ${m[1]!} `) || /\bunless\b|\bif\b|\bduring\b|\bas long as\b/i.test(l)) {
    // Karlov Watchdog : « … can't be turned face up during your turn ».
    const tour = /^(.+ can't be turned face up) during your turn$/i.exec(l);
    const st = tour ? parseInterditObjet(tour[1]!, lire) : null;
    const when = st?.kind === "anthem" && !st.when ? parseStaticCondition("it's your turn") : null;
    return st?.kind === "anthem" && when ? { ...st, when } : null;
  }
  const sujet = m[1]!;
  if (/^(?:~|this \w+)$/i.test(sujet)) {
    const g = grant(m[2]!);
    if (!g || g.power || g.toughness || g.keywords.length === 0 || !g.keywords.every((k) => interditObjetKeyword(k) === k)) return null;
    return { kind: "anthem", filters: [{ types: [], whose: "all", self: true }], keywords: g.keywords, power: 0, toughness: 0 };
  }
  if (/^(?:you|players?|cards|spells|each|counters)\b/i.test(sujet)) return null;
  const st = lire(`${sujet} ${/^(?:enchanted|equipped) /i.test(sujet) ? "gets" : "get"} +0/+0 and ${m[2]!}`);
  return st?.kind === "anthem" || st?.kind === "attached" ? st : null;
}

/** Une interdiction qui pèse sur ce joueur maintenant, et le permanent (ou le nom du sort) qui la fait. */
interface Pese {
  interdit: Interdit;
  source: string;
  carte?: CardInstance;
}

/** Toutes les interdictions de ce genre qui pèsent sur ce joueur : permanents, emblèmes, puis effets en cours. */
function interditsSur(g: GameState, playerId: PlayerId, quoi: Interdit["quoi"]): Pese[] {
  return withReadOnlyLayers(g, () => interditsSurIn(g, playerId, quoi));
}

function interditsSurIn(g: GameState, playerId: PlayerId, quoi: Interdit["quoi"]): Pese[] {
  const out: Pese[] = [];
  const voir = (card: CardInstance, statics: StaticAbility[]) => {
    for (const s of statics) {
      if (s.kind !== "interdit" || !s.quoi.some((i) => i.quoi === quoi)) continue;
      if (s.pendant === "combat" && !ETAPES_DE_COMBAT.includes(g.turn.step)) continue;
      if (!concerne(g, s.qui, card, playerId) || (s.when && !staticConditionHolds(g, s.when, card))) continue;
      for (const i of s.quoi) if (i.quoi === quoi) out.push({ interdit: i, source: g.cardData[card.cardId]?.name ?? "?", carte: card });
    }
  };
  for (const card of battlefield(g)) voir(card, staticsOf(g, card));
  for (const card of emblems(g)) voir(card, staticsOfOrEmblem(g, card));
  for (const e of g.interdictions ?? []) {
    if (e.playerId !== playerId || e.duree.type === "sonProchainTour" || (e.duree.type === "tour" && e.duree.tour !== g.turn.number)) continue;
    for (const i of e.quoi) if (i.quoi === quoi) out.push({ interdit: i, source: e.source });
  }
  return out;
}

function concerne(g: GameState, qui: QuiInterdit, source: CardInstance, playerId: PlayerId): boolean {
  switch (qui) {
    case "you":
      return source.controllerId === playerId;
    case "opponents":
      return source.controllerId !== playerId && !areTeammates(g, source.controllerId, playerId);
    case "players":
      return true;
    case "enchanted":
      return source.attachedPlayer === playerId;
    case "controleurHote":
      return !!source.attachedTo && g.cards[source.attachedTo]?.zone === "battlefield" && g.cards[source.attachedTo]!.controllerId === playerId;
    case "defenseur":
      return g.combat?.attackers[source.instanceId] === playerId;
  }
}

/** Un sort sur le point d'être lancé (la face choisie). */
export interface SortLance {
  typeLine: string;
  colors: string[];
  manaValue: number;
  name?: string;
  zone: string;
  oracleText?: string;
}

function sortVise(g: GameState, s: SortInterdit, sort: SortLance, playerId: PlayerId, carte?: CardInstance): boolean {
  if (s.classes.length > 0 && !s.classes.some((c) => spellClassMatches(c, sort))) return false;
  if (s.mvMax !== undefined && sort.manaValue > s.mvMax) return false;
  if (s.mvMin !== undefined && sort.manaValue < s.mvMin) return false;
  if (s.parite && (sort.manaValue % 2 === 0) !== (s.parite === "paire")) return false;
  if (s.mv !== undefined && sort.manaValue !== s.mv) return false;
  if (s.mvAuDelaDesTerrains && sort.manaValue <= g.players[playerId]!.zones.battlefield.filter((id) => /\bLand\b/.test(cardTypeLine(g, g.cards[id]!))).length) return false;
  if (s.zones && !s.zones.includes(sort.zone)) return false;
  if (s.saufMain && sort.zone === "hand") return false;
  if (s.couleurDuDernier && !(g.dernierSort?.turn === g.turn.number && g.dernierSort.colors.some((c) => sort.colors.includes(c)))) return false;
  if (s.noms && !s.noms.includes(sort.name ?? "")) return false;
  if (s.nom === "choisi" && !s.noms && !memeNomQue(sort.name, carte?.chosenType)) return false;
  if (s.typeChoisi && !(carte?.chosenType && new RegExp(`\\b${carte.chosenType}\\b`, "i").test(sort.typeLine))) return false;
  if (s.nom === "permanent" && !nomDUnPermanent(g, sort.name)) return false;
  if (s.nom === "exilees") {
    const noms = Object.values(g.cards).filter((c) => c.zone === "exile" && !c.faceDown && !!carte && c.exiledWith === carte.instanceId).flatMap((c) => nomsDe(g, c));
    if (!sort.name || !noms.includes(sort.name)) return false;
  }
  return true;
}

/** Cornered Market : un permanent non-jeton porte-t-il ce nom ? */
function nomDUnPermanent(g: GameState, nom: string | undefined): boolean {
  return !!nom && battlefield(g).some((c) => !c.isToken && !c.faceDown && memeNomQue(stateOf(g, c).name ?? g.cardData[c.cardId]?.faces?.[c.faceIndex]?.name ?? g.cardData[c.cardId]?.name, nom));
}

/** Les noms d'une carte : chaque face (201.2a). */
export function nomsDe(g: GameState, card: CardInstance): string[] {
  const d = g.cardData[card.cardId];
  return d ? [d.name, ...(d.faces ?? []).map((f) => f.name)] : [];
}

/** Pourquoi ce joueur ne peut pas lancer ce sort, d'après les interdictions de ce module, ou `null`. */
export function lancerInterdit(g: GameState, playerId: PlayerId, sort: SortLance): string | null {
  for (const { interdit: i, source, carte } of interditsSur(g, playerId, "lancer")) {
    if (i.quoi !== "lancer" || !sortVise(g, i.sort, sort, playerId, carte)) continue;
    if (i.parTour !== undefined) {
      const lances = g.players[playerId]!.castHistory;
      const n = lances?.turn === g.turn.number ? lances.spells.filter((r) => sortVise(g, i.sort, { ...r, zone: r.zone ?? "hand" }, playerId, carte)).length : 0;
      if (n < i.parTour) continue;
    }
    return `${source} : tu ne peux pas ${interditFr(i)}.`;
  }
  return null;
}

/** Pourquoi ce joueur ne peut pas activer cette capacité (`mana` : de mana), ou `null`. */
export function activerInterdit(g: GameState, playerId: PlayerId, cap: { mana: boolean; loyaute: boolean; zone: string }): string | null {
  for (const { interdit: i, source } of interditsSur(g, playerId, "activer")) {
    if (i.quoi !== "activer" || (i.saufMana && cap.mana) || (i.loyaute && !cap.loyaute) || (i.cimetiere && cap.zone !== "graveyard")) continue;
    return `${source} : tu ne peux pas ${interditFr(i)}.`;
  }
  return null;
}

/** Ce joueur ne peut-il pas jouer de terrain depuis cette zone ? */
export function terrainInterdit(g: GameState, playerId: PlayerId, zone?: string, /** Le terrain, s'il est connu : une interdiction par nom ne vise que lui. */ carte?: CardInstance): boolean {
  return interditsSur(g, playerId, "terrain").some(({ interdit: i, carte: source }) => i.quoi === "terrain" && (!i.deLaMain || zone === "hand") && (!i.nonBase || (!!carte && !/\bBasic\b/.test(cardTypeLine(g, carte)))) && (i.nom !== "permanent" || (!!carte && nomsDeCarte(g, carte).some((n) => nomDUnPermanent(g, n)))) && (i.nom !== "choisi" || !!i.noms || (!!carte && nomsDeCarte(g, carte).some((n) => memeNomQue(n, source?.chosenType)))) && (!i.noms || (!!carte && nomsDe(g, carte).some((n) => i.noms!.includes(n)))));
}

export const gainInterdit = (g: GameState, playerId: PlayerId): boolean => interditsSur(g, playerId, "gagnerPv").length > 0;

/** Les tours de ces joueurs commencent (ou auraient commencé, 800.4m) : les interdictions « jusqu'au prochain tour » finissent, celles qui durent ce tour s'y fixent. */
export function avancerInterdictions(g: GameState, actifs: PlayerId[]): void {
  if (!g.interdictions) return;
  const tour = { type: "tour" as const, tour: g.turn.number };
  g.interdictions = g.interdictions
    .filter((e) => !(e.duree.type === "avant" && actifs.includes(e.duree.de)) && !(e.duree.type === "tour" && e.duree.tour !== g.turn.number))
    .map((e) => ((e.duree.type === "fin" && actifs.includes(e.duree.de)) || (e.duree.type === "sonProchainTour" && actifs.includes(e.playerId)) ? { ...e, duree: tour } : e));
  if (g.interdictions.length === 0) delete g.interdictions;
}

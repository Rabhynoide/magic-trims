/**
 * Rappel des mots-clés au survol d'une carte : définition courte en français,
 * d'après le glossaire officiel (`docs/cr/glossaire.md`). Les rappels de la
 * carte elle-même sont déjà dans sa langue ; ceci sert à comprendre un mot-clé
 * sans ouvrir les règles.
 */
import type { CardData } from "./types.js";

/** Mot-clé (nom du glossaire officiel, en anglais) → définition française. */
export const MOTS_CLES_RAPPEL: Record<string, string> = {
  Flying: "Ne peut être bloquée que par des créatures avec le vol ou la portée.",
  Reach: "Peut bloquer les créatures avec le vol.",
  Trample: "Si elle est bloquée, l'excédent de blessures létales est assigné au joueur ou au planeswalker attaqué.",
  Deathtouch: "Toute blessure infligée par cette source à une créature est létale.",
  Lifelink: "Les blessures infligées par cette source font gagner autant de points de vie à son contrôleur.",
  Haste: "Peut attaquer et utiliser les capacités avec {T} dès son arrivée, sans mal d'invocation.",
  Vigilance: "Attaquer ne la fait pas s'engager.",
  Menace: "Ne peut être bloquée que par au moins deux créatures.",
  Defender: "Ne peut pas attaquer.",
  Flash: "Peut être lancée à tout moment où l'on pourrait lancer un éphémère.",
  Hexproof: "Ne peut pas être ciblée par les sorts ou capacités des adversaires.",
  Shroud: "Ne peut pas être ciblée.",
  Indestructible: "Ne peut pas être détruite (ni par blessures létales, ni par « détruisez »).",
  "First Strike": "Inflige ses blessures de combat avant les créatures sans initiative.",
  "Double Strike": "Inflige ses blessures de combat deux fois : avec initiative, puis normalement.",
  Ward: "Quand elle devient la cible d'un sort ou d'une capacité d'un adversaire, celui-ci doit payer le coût de protection, sinon c'est contré.",
  Prowess: "Chaque fois que tu lances un sort non-créature, la créature gagne +1/+1 jusqu'à la fin du tour.",
  Myriad: "Quand elle attaque, pour chaque autre adversaire, crée un jeton copie engagé et attaquant ce joueur ; les jetons sont exilés en fin de combat.",
  Cascade: "Quand tu lances ce sort, exile des cartes du dessus de ta bibliothèque jusqu'à un sort de valeur de mana inférieure ; tu peux le lancer gratuitement.",
  Convoke: "Tes créatures peuvent t'aider à lancer ce sort : chaque créature engagée paie {1} ou un mana de sa couleur.",
  Equip: "Capacité d'Équipement : paie le coût pour l'attacher à une créature que tu contrôles (vitesse du sorcier).",
  Flashback: "Tu peux lancer ce sort depuis ton cimetière en payant son coût de flashback, puis il est exilé.",
  Kicker: "Coût supplémentaire optionnel à payer en lançant le sort pour obtenir un effet renforcé.",
  Infect: "Inflige ses blessures aux créatures sous forme de marqueurs -1/-1 et aux joueurs sous forme de marqueurs poison.",
  Undying: "Quand elle meurt sans marqueur +1/+1, elle revient avec un marqueur +1/+1.",
  Persist: "Quand elle meurt sans marqueur -1/-1, elle revient avec un marqueur -1/-1.",
  Annihilator: "Quand elle attaque, le joueur défenseur sacrifie N permanents.",
  Afterlife: "Quand elle meurt, crée N jetons Esprit 1/1 blancs et noirs avec le vol.",
  Toxic: "Le joueur blessé par cette créature reçoit N marqueurs poison de plus.",
  Fear: "Ne peut être bloquée que par des créatures artefacts et/ou noires.",
  Intimidate: "Ne peut être bloquée que par des créatures artefacts et/ou de l'une de ses couleurs.",
  Skulk: "Ne peut pas être bloquée par des créatures de force supérieure.",
  Decayed: "Ne peut pas bloquer ; quand elle attaque, sacrifie-la à la fin du combat.",
  Extort: "Chaque fois que tu lances un sort, tu peux payer {W/B} : chaque adversaire perd 1 point de vie et tu en gagnes autant.",
  Evolve: "Quand une créature plus grande arrive sous ton contrôle, elle reçoit un marqueur +1/+1.",
  Exalted: "Quand une créature que tu contrôles attaque seule, elle gagne +1/+1 jusqu'à la fin du tour.",
  Changeling: "Elle est de tous les types de créature.",
  Crew: "Engage des créatures de force totale N pour que ce Véhicule devienne une créature artefact jusqu'à la fin du tour.",
  Mentor: "Quand elle attaque, met un marqueur +1/+1 sur une créature attaquante de force inférieure.",
  Melee: "Quand elle attaque, gagne +1/+1 pour chaque adversaire attaqué.",
  Training: "Quand elle attaque avec une créature de force supérieure, elle reçoit un marqueur +1/+1.",
  Ninjutsu: "Renvoie un attaquant non bloqué dans ta main pour mettre ce ninja en jeu engagé et attaquant.",
  Unearth: "Depuis le cimetière : la met en jeu avec la célérité ; exilée en fin de tour ou si elle doit partir.",
  Delve: "Tu peux exiler des cartes de ton cimetière pour payer chacune {1} du coût de ce sort.",
  Storm: "Quand tu lances ce sort, copie-le pour chaque sort lancé avant lui ce tour-ci.",
  Cycling: "Paie le coût et défausse cette carte : pioche une carte.",
  Escape: "Tu peux lancer cette carte depuis ton cimetière en payant son coût d'évasion et en exilant d'autres cartes.",
  Mutate: "Peut être lancée sur une créature non-Humain pour fusionner avec elle.",
  Bestow: "Peut être lancée comme une Aura qui enchante une créature ; devient une créature si elle est détachée.",
  Overload: "Tu peux payer le coût de surcharge : le sort affecte tous les objets au lieu d'un seul.",
  Madness: "Si tu défausses cette carte, tu peux la lancer pour son coût de folie au lieu de la mettre au cimetière.",
  Surveil: "Regarde les N cartes du dessus de ta bibliothèque, mets-en dans ton cimetière et remets le reste dans l'ordre.",
  Scry: "Regarde les N cartes du dessus de ta bibliothèque, mets-en en dessous et remets le reste dans l'ordre.",
  Proliferate: "Choisis des permanents et joueurs ayant des marqueurs : ajoute un marqueur de chaque type qu'ils ont déjà.",
  Goad: "La créature ciblée attaque à chaque combat si possible et attaque un autre joueur que son contrôleur d'origine si possible.",
  Investigate: "Crée un jeton Indice (artefact : {2}, sacrifice : pioche une carte).",
  Amass: "Mets N marqueurs +1/+1 sur ton Armée ; si tu n'en as pas, crées-en une 0/0.",
  Connive: "Pioche une carte puis défausse-en une ; si ce n'est pas un terrain, mets un marqueur +1/+1.",
  Backup: "Quand elle arrive, mets des marqueurs +1/+1 sur une créature ; si ce n'est pas elle, celle-ci gagne ses capacités.",
  Boast: "Capacité activable une fois par tour, seulement si cette créature a attaqué ce tour-ci.",
  Blitz: "Alternative : célérité, pioche à sa mort, sacrifiée en fin de tour.",
  Dash: "Alternative : célérité, renvoyée en main à la fin du tour.",
  Evoke: "Alternative : se sacrifie à son arrivée, mais son effet d'arrivée se déclenche.",
  Casualty: "Tu peux sacrifier une créature de force N ou plus en la lançant pour copier ce sort.",
  Devour: "En arrivant, tu peux sacrifier des créatures : N marqueurs +1/+1 par créature sacrifiée.",
  Offspring: "Tu peux payer son coût supplémentaire : à son arrivée, un jeton copie 1/1 arrive.",
  Squad: "Tu peux payer son coût de section autant de fois que tu veux : un jeton copie arrive par paiement.",
  Disturb: "Tu peux la lancer depuis ton cimetière transformée (face Aura), puis elle est exilée.",
  Bushido: "Quand elle bloque ou est bloquée, elle gagne +N/+N jusqu'à la fin du tour.",
  Flanking: "Quand elle est bloquée par une créature sans cette capacité, celle-ci reçoit -1/-1.",
  Rampage: "Quand elle est bloquée, elle gagne +N/+N pour chaque créature bloqueuse au-delà de la première.",
  Dredge: "Si tu devais piocher, tu peux plutôt mettre N cartes de ta bibliothèque au cimetière et reprendre cette carte.",
  Echo: "À ton entretien suivant, paie son coût d'écho ou sacrifie-la.",
  Fading: "Arrive avec N marqueurs d'évanouissement ; sacrifie-la si tu ne peux pas en retirer un à ton entretien.",
  Vanishing: "Arrive avec N marqueurs de disparition ; sacrifie-la quand il n'y en a plus.",
  "Cumulative Upkeep": "À ton entretien, ajoute un marqueur d'âge puis paie son coût pour chaque marqueur, sinon sacrifie-la.",
  Rebound: "Si lancé depuis ta main, exilé puis relancé gratuitement à ton prochain entretien.",
  Suspend: "Exile-la avec N marqueurs de temps ; à la fin, lance-la gratuitement avec la célérité.",
  Replicate: "Paie le coût de réplication autant de fois que tu veux pour copier le sort autant de fois.",
  Emerge: "Tu peux sacrifier une créature pour payer le coût d'émergence réduit de sa valeur de mana.",
  Spectacle: "Tu peux la lancer pour son coût de spectacle si un adversaire a perdu des points de vie ce tour-ci.",
  Sneak: "Pendant ton étape de déclaration des bloqueurs, tu peux la lancer pour ce coût en renvoyant dans ta main un de tes attaquants non bloqués ; un permanent arrive engagé et attaquant.",
  Mayhem: "Tu peux la lancer depuis ton cimetière pour ce coût si tu l'as défaussée ce tour-ci.",
  Freerunning: "Tu peux la lancer pour ce coût si un de tes Assassins ou commandants a infligé des blessures de combat à un joueur ce tour-ci.",
  "Web-slinging": "Tu peux la lancer pour ce coût en renvoyant aussi dans ta main une de tes créatures engagées.",
  Improvise: "Tes artefacts peuvent t'aider à lancer ce sort : chaque artefact engagé paie {1}.",
  Soulbond: "Tu peux l'associer avec une autre créature non associée : elles gagnent une capacité tant qu'elles restent associées.",
  Haunt: "Quand elle meurt, exile-la en la hantant sur une créature ; l'effet se redéclenche à la mort de celle-ci.",
  Banding: "Peut attaquer en bande (bloquer une créature bloque toute la bande) ; son contrôleur répartit les blessures des créatures qu'elle combat.",
  "Level Up": "Paie ce coût (à la vitesse d'un rituel) pour mettre un marqueur niveau ; sa force, son endurance et ses capacités suivent le palier atteint.",
  Amplify: "Quand elle arrive, tu peux révéler des cartes de ta main qui partagent un type de créature avec elle : N marqueurs +1/+1 pour chacune.",
  Tribute: "Quand elle arrive, un adversaire de ton choix peut lui mettre N marqueurs +1/+1 ; s'il refuse, sa capacité se déclenche.",
  Cleave: "Tu peux le lancer pour ce coût ; le texte entre crochets est alors retiré.",
  Recover: "Depuis ton cimetière, quand une de tes créatures meurt : paie ce coût pour reprendre la carte en main, sinon exile-la.",
  Ripple: "Quand tu la lances, tu peux révéler les N cartes du dessus de ta bibliothèque et lancer gratuitement celles du même nom ; le reste va dessous.",
  Gravestorm: "Quand tu le lances, copie-le pour chaque permanent mis au cimetière depuis le champ de bataille ce tour-ci.",
  Epic: "Tu ne peux plus lancer de sort de la partie ; au début de chacun de tes entretiens, copie ce sort sans sa capacité épique.",
  Increment: "Quand tu lances un sort avec plus de mana que sa force ou son endurance, elle gagne un marqueur +1/+1.",
  Phasing: "Pendant l'étape de dégagement de son contrôleur, elle passe hors phase, puis revient à la suivante.",
  Firebending: "Quand elle attaque, ajoute N manas rouges, gardés jusqu'à la fin du combat.",
  Reinforce: "Paie ce coût et défausse-la : N marqueurs +1/+1 sur une créature ciblée.",
  Hideaway: "Arrive engagée ; regarde les N cartes du dessus, exile-en une face cachée pour la jouer plus tard.",
  Prototype: "Peut être lancée avec un coût, une force et une endurance réduits.",
  Encore: "Depuis ton cimetière : crée un jeton copie par adversaire, qui doit attaquer ; sacrifiés en fin de tour.",
  Embalm: "Depuis ton cimetière : crée un jeton copie blanc Zombie en plus de ses types, puis exile la carte.",
  Eternalize: "Depuis ton cimetière : crée un jeton copie noir 4/4 Zombie en plus de ses types, puis exile la carte.",
  "Living Weapon": "Quand cet Équipement arrive, crée un jeton Germe 0/0 noir et attache-le-lui.",
  Provoke: "Quand elle attaque, une créature du défenseur doit la bloquer si possible.",
  Entwine: "Tu peux payer le coût d'entrelacement pour choisir tous les modes du sort.",
  Buyback: "Tu peux payer le coût de rachat : le sort retourne dans ta main au lieu d'aller au cimetière.",
  Cloak: "Mets la carte face cachée comme créature 2/2 avec Ward {2} ; elle peut être retournée si c'est une créature.",
  Impending: "Peut être lancée pour son coût d'imminence : arrive avec N marqueurs de temps et n'est pas une créature tant qu'il en reste.",
  Bloodthirst: "Si un adversaire a été blessé ce tour-ci, elle arrive avec N marqueurs +1/+1.",
  Unleash: "Elle peut arriver avec un marqueur +1/+1 ; avec ce marqueur, elle ne peut pas bloquer.",
  Ravenous: "Arrive avec X marqueurs +1/+1 ; si X ≥ 5, pioche une carte.",
  Cipher: "Après résolution, encode la carte sur une créature : chaque fois qu'elle blesse un joueur, lance une copie gratuitement.",
  Partner: "Tu peux avoir deux commandants si les deux ont le Partenariat.",
};

export interface RappelMotCle {
  /** Nom du mot-clé tel qu'il figure sur la carte (anglais, glossaire officiel). */
  motCle: string;
  definition: string;
}

const NOMS = Object.keys(MOTS_CLES_RAPPEL);

/** Mots-clés d'une face (liste Scryfall et texte Oracle, sans texte de rappel) ayant un rappel. Aucune information cachée : tout est imprimé sur la carte. */
export function rappelsMotsCles(data: CardData, faceIndex = 0): RappelMotCle[] {
  const face = data.faces?.[faceIndex];
  const texte = (face?.oracleText ?? data.oracleText ?? "").replace(/\([^)]*\)/g, " ");
  const listes = faceIndex === 0 ? data.keywords ?? [] : [];
  const out: RappelMotCle[] = [];
  for (const nom of NOMS) {
    const re = new RegExp(`(^|[,;]\\s*)${nom.replace(/ /g, "\\s+")}(?![a-z])`, "im");
    const enListe = listes.some((k) => k.toLowerCase() === nom.toLowerCase());
    if (enListe || re.test(texte)) out.push({ motCle: nom, definition: MOTS_CLES_RAPPEL[nom] as string });
  }
  return out;
}

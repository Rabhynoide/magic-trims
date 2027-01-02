import { askReplacementChoice } from "./replacement.js";
import { cardName, log } from "./reducer-divers.js";
import { poserReflexe } from "./declencheur-reflexe.js";
import { addContinuousEffect } from "./layers.js";
import { areTeammates } from "./modes.js";
import { MANA_LABELS, type ManaType } from "./mana.js";
import { staticsOfData } from "./statics.js";
import type { CardInstance, GameState } from "./types.js";

const COULEURS: ManaType[] = ["W", "U", "B", "R", "G"];

/**
 * « As ~ enters, … » (614.1c, 614.12) : les choix que son contrôleur fait pendant l'arrivée, sans pile ni priorité : un sens (Pramikon), un adversaire en
 * secret (Emissary of Grudges), deux couleurs (Seal of the Guildpact). `entered` : l'instance modifiable qui vient d'arriver.
 */
export function choixDArrivee(g: GameState, entered: CardInstance): void {
  const { copieAGeler } = entered;
  if (copieAGeler) {
    delete entered.copieAGeler;
    poserReflexe(g, entered, {
      sourceId: entered.instanceId, sourceName: cardName(g, entered), controllerId: entered.controllerId,
      text: "When you do, tap the copied creature and it doesn't untap during its controller's untap step for as long as you control this creature.",
      effects: [{ type: "preconsLot5b", op: { op: "gelerLaCopiee", ...copieAGeler } }],
    });
  }
  if (entered.celeriteEnCopie) {
    delete entered.celeriteEnCopie;
    addContinuousEffect(g, { layer: 6, duration: { type: "endOfTurn" }, affected: [entered.instanceId], mod: { kind: "keywords", keywords: ["haste"] } });
  }
  if (entered.faceDown) return;
  const joueur = g.players[entered.controllerId]!;
  for (const st of staticsOfData(g.cardData[entered.cardId], entered.faceIndex)) {
    if (st.kind !== "choixDArrivee") continue;
    const nom = cardName(g, entered);
    if (st.choix === "sens") {
      const pick = askReplacementChoice(joueur.id, `${nom} : gauche ou droite ?`, [{ id: "left", label: "Gauche" }, { id: "right", label: "Droite" }], "left");
      entered.directionChoisie = pick === "right" ? "right" : "left";
      log(g, null, `${joueur.name} choisit ${entered.directionChoisie === "left" ? "la gauche" : "la droite"} (${nom}).`);
    } else if (st.choix === "adversaireSecret") {
      const adversaires = g.turnOrder.filter((id) => id !== joueur.id && !g.players[id]!.hasConceded && !areTeammates(g, id, joueur.id));
      if (adversaires.length === 0) continue;
      const conseil = [...adversaires].sort((a, b) => g.players[b]!.zones.battlefield.length - g.players[a]!.zones.battlefield.length)[0]!;
      entered.secretPlayer = askReplacementChoice(joueur.id, `${nom} : choisis un adversaire en secret`, adversaires.map((id) => ({ id, label: g.players[id]!.name })), conseil, true);
      delete entered.secretRevealed;
      log(g, null, `${joueur.name} choisit un adversaire en secret pour ${nom}.`);
    } else {
      const compte = (c: ManaType) => [...joueur.zones.hand, ...joueur.zones.library, ...joueur.zones.command].filter((id) => g.cards[id]!.ownerId === joueur.id && (g.cardData[g.cards[id]!.cardId]?.colors ?? []).includes(c)).length;
      const ordre = [...COULEURS].sort((a, b) => compte(b) - compte(a));
      const prises: ManaType[] = [];
      while (prises.length < 2) {
        const libres = COULEURS.filter((c) => !prises.includes(c));
        prises.push(askReplacementChoice(joueur.id, `${nom} : choisis une couleur (${prises.length + 1}/2)`, libres.map((c) => ({ id: c, label: MANA_LABELS[c] })), ordre.find((c) => libres.includes(c))!) as ManaType);
      }
      entered.couleursChoisies = prises;
      log(g, null, `${nom} : couleurs choisies : ${prises.map((c) => MANA_LABELS[c]).join(" et ")}.`);
    }
  }
}

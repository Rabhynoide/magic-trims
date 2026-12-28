/** Bouton « Aide » de la frise : les touches de la partie et ce que la table permet de faire à la souris. */
import { useEffect, useRef, useState } from "react";
import { useUi } from "../ui-store";
import { useQuestionActive } from "../screens/table/dock";
import { Modal } from "./Modal";

/** Libellés tenus à jour avec les raccourcis de `screens/table/barre.tsx` (chiffres lus par position : AZERTY sans Maj, pavé numérique). */
const TOUCHES: [string[], string][] = [
  [["1", "Entrée"], "Valider la question ; sinon passer la priorité ou aller à l'étape suivante. Déclare aussi l'attaque ou les blocages préparés."],
  [["3"], "Oui (ou la première réponse)."],
  [["4"], "Non (ou la seconde réponse)."],
  [["2"], "Passer la priorité tant que personne n'ajoute rien à la pile."],
  [["6"], "Passer le tour : à ton tour, le finir ; sinon attendre le tour suivant sans tes arrêts (s'arrête si on te vise)."],
  [["0"], "Céder jusqu'à l'étape de fin du tour, où tu t'arrêtes."],
  [["5"], "Annuler ou tout retirer dans une question ; sinon arrêter le passage automatique."],
  [["Échap"], "Annuler le choix d'une cible, fermer une fenêtre ou réduire un adversaire agrandi."],
  [["F"], "Pendant le survol d'une carte double face : voir l'autre face."],
  [["T"], "Pendant le survol : traduction et texte anglais côte à côte."],
];

const TABLE: [string, string][] = [
  ["Voir une carte", "La survoler."],
  ["Agrandir un adversaire", "À trois joueurs et plus : cliquer son portrait, une place vide de son champ de bataille ou le bouton ⤢ ; recliquer pour réduire."],
  ["Ses autres zones", "Cliquer les petites puces sous son nom (cimetière, exil, commandement…)."],
  ["Poser un arrêt", "Cliquer une étape de la frise : tu reçois la priorité à cette étape pendant le tour des autres."],
  ["Déplier une pile", "Cliquer le compteur ×N de plusieurs permanents identiques."],
  ["Montrer une carte ou un joueur", "Clic molette dessus : les autres le voient clignoter."],
  ["Rattraper un tour", "Le bouton « Résumé » de la frise, au début de ton tour, et le bouton « Journal »."],
];

export function BoutonAide() {
  const [ouvert, setOuvert] = useState(false);
  const { targeting, boardPick } = useUi();
  const question = useQuestionActive();
  // La fenêtre s'efface quand un choix arrive : elle ne doit couvrir ni carte à cliquer ni question nouvelle.
  const avant = useRef(question);
  useEffect(() => {
    if (targeting || boardPick || (question && !avant.current)) setOuvert(false);
    avant.current = question;
  }, [targeting, boardPick, question]);
  return (
    <>
      <button className="frise-journal" data-testid="bouton-aide" title="Touches et astuces de la table" aria-haspopup="dialog" onClick={() => setOuvert(true)}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17v.1" />
        </svg>
        Aide
      </button>
      {ouvert && (
        <Modal title="Touches et astuces" onClose={() => setOuvert(false)} wide>
          <div className="aide-touches" data-testid="aide-touches">
            <h3>Au clavier</h3>
            <dl>
              {TOUCHES.map(([touches, texte]) => (
                <div key={touches.join()}>
                  <dt>
                    {touches.map((t) => (
                      <kbd key={t}>{t}</kbd>
                    ))}
                  </dt>
                  <dd>{texte}</dd>
                </div>
              ))}
            </dl>
            <h3>À la souris</h3>
            <dl>
              {TABLE.map(([quoi, comment]) => (
                <div key={quoi}>
                  <dt>{quoi}</dt>
                  <dd>{comment}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Modal>
      )}
    </>
  );
}

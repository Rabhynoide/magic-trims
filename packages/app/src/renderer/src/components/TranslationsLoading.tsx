import { session, useSession } from "../session";

/**
 * Écran de chargement des traductions du serveur du groupe, au lancement d'une partie en ligne : barre de
 * progression (cartes reçues sur le total annoncé par le serveur), et « Continuer sans attendre » (elles
 * finissent d'arriver en arrière-plan, les cartes restent en anglais d'ici là).
 */
export function TranslationsLoading() {
  const { translationsLoading: p } = useSession();
  if (!p) return null;
  const known = p.total > 0;
  return (
    <div className="modal-backdrop" data-testid="chargement-traductions" role="alertdialog" aria-label="Chargement des traductions">
      <div className="modal loading-modal">
        <div className="modal-header">
          <h2>Chargement des traductions</h2>
        </div>
        <div className="loading-body">
          <p>Récupération des textes de cartes traduits depuis le serveur du groupe…</p>
          {known ? <progress max={p.total} value={p.done} aria-label="Avancement" /> : <progress aria-label="Avancement" />}
          <p className="hint">{known ? `${p.done.toLocaleString("fr-FR")} / ${p.total.toLocaleString("fr-FR")} cartes` : "Connexion au serveur…"}</p>
          <button onClick={() => session.skipTranslations()}>Continuer sans attendre</button>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import type { UpdateStatus } from "../../../shared/api";
import { RECHECK_EVENT } from "./UpdateBanner";

/**
 * Bouton « Vérifier les mises à jour » de l'accueil : relance la recherche et
 * dit le résultat. Une nouvelle version s'annonce par le bandeau habituel.
 */
export function UpdateCheckButton() {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  /** Vrai une fois que le joueur a cliqué : le résultat ne s'affiche qu'à ce moment-là. */
  const [asked, setAsked] = useState(false);

  useEffect(() => {
    const updates = window.magic?.updates;
    if (!updates) return;
    let alive = true;
    void updates.status().then((st) => alive && setStatus(st));
    const off = updates.onStatus(setStatus);
    return () => {
      alive = false;
      off();
    };
  }, []);

  const check = () => {
    setAsked(true);
    window.dispatchEvent(new Event(RECHECK_EVENT));
    void window.magic?.updates.check();
  };

  const busy = status?.state === "checking" || status?.state === "downloading";
  let message: string | null = null;
  let tone = "";
  if (status?.state === "unsupported") {
    // Toujours visible : le bouton ne peut rien faire dans ce mode.
    message = asked ? status.reason : null;
  } else if (asked && status) {
    switch (status.state) {
      case "checking":
        message = "Vérification en cours…";
        break;
      case "none":
        message = "Tu as la dernière version.";
        break;
      case "available":
        message = `Nouvelle version disponible : ${status.version} (voir le bandeau en haut).`;
        break;
      case "downloading":
        message = `Téléchargement de la version ${status.version}… ${status.percent} %`;
        break;
      case "ready":
        message = `Version ${status.version} prête à installer (voir le bandeau en haut).`;
        break;
      case "checkFailed":
        message = `Vérification impossible : ${status.message} Vérifie ta connexion Internet.`;
        tone = " update-check-error";
        break;
      case "error":
        message = "La dernière mise à jour a échoué (voir le bandeau en haut).";
        tone = " update-check-error";
        break;
    }
  }

  return (
    <span className="update-check">
      {" · "}
      <button className="link" onClick={check} disabled={busy}>
        {status?.state === "checking" ? "Vérification…" : "Vérifier les mises à jour"}
      </button>
      {message && (
        <span className={`update-check-result${tone}`} role="status">
          {" "}
          {message}
        </span>
      )}
    </span>
  );
}

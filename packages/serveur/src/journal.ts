/**
 * Journaux du serveur : une ligne par événement sur la sortie standard (lue par
 * `docker logs` et Portainer). Jamais de jeton, de clé ni de contenu de deck.
 */

export type Niveau = "info" | "attention" | "erreur";

export type Journal = (niveau: Niveau, message: string, details?: Record<string, string | number | boolean | null | undefined>) => void;

export function journalConsole(ecrire: (ligne: string) => void = (l) => console.log(l)): Journal {
  return (niveau, message, details) => {
    const extra = details
      ? Object.entries(details)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => ` ${k}=${typeof v === "string" && /\s/.test(v) ? JSON.stringify(v) : String(v)}`)
          .join("")
      : "";
    ecrire(`${new Date().toISOString()} ${niveau.toUpperCase().padEnd(9)} ${message}${extra}`);
  };
}

/** Journal muet (tests). */
export const journalMuet: Journal = () => {};

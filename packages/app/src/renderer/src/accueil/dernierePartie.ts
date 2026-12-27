import { useEffect, useState } from "react";
import { storage } from "../storage";

/** Résumé de la dernière partie : celle du groupe si connecté, sinon la dernière contre des bots sur ce PC. */
export function useDernierePartie(connecte: boolean): string | null {
  const [texte, setTexte] = useState<string | null>(null);
  useEffect(() => {
    let vivant = true;
    const decrire = (endedAt: number, players: { name: string; winner?: boolean }[]) => {
      const gagnant = players.find((p) => p.winner)?.name;
      const date = new Date(endedAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
      return `${date}, à ${players.length} joueurs${gagnant ? `, gagnée par ${gagnant}` : ""}`;
    };
    const conn = storage.getCentral();
    void (async () => {
      if (connecte && conn) {
        const r = await window.magic?.central.listGames(conn);
        const g = r?.ok ? r.value.filter((x) => !x.campagne).sort((a, b) => b.endedAt - a.endedAt)[0] : undefined;
        if (vivant && g) setTexte(decrire(g.endedAt, g.players));
      } else {
        const locales = await window.magic?.replay.listLocal();
        const g = locales ? [...locales].sort((a, b) => b.summary.endedAt - a.summary.endedAt)[0] : undefined;
        if (vivant && g) setTexte(decrire(g.summary.endedAt, g.summary.players));
      }
    })().catch(() => undefined);
    return () => {
      vivant = false;
    };
  }, [connecte]);
  return texte;
}

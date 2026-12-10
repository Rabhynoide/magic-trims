import { useEffect } from "react";
import { TranslationsLoading } from "./components/TranslationsLoading";
import { Home } from "./screens/Home";
import { Lobby } from "./screens/Lobby";
import { Table } from "./screens/Table";
import { session, useSession } from "./session";
import { UpdateBanner } from "./components/UpdateBanner";

export function App() {
  const s = useSession();
  // L'appli de l'hôte annonce que la partie finie est (ou n'est pas encore) dans l'historique du groupe.
  useEffect(
    () =>
      window.magic?.onGameReported(({ saved }) =>
        session.toast(
          saved
            ? "Partie enregistrée dans l'historique du groupe."
            : "Historique du groupe injoignable : la partie sera envoyée à la prochaine ouverture de l'onglet Historique.",
          "info",
        ),
      ),
    [],
  );
  return (
    <>
      {s.screen === "home" && <Home />}
      {s.screen === "lobby" && <Lobby />}
      {s.screen === "game" && s.view && <Table />}
      <UpdateBanner />
      <TranslationsLoading />
      <div className="toasts" role="status">
        {s.toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            {t.text}
          </div>
        ))}
      </div>
    </>
  );
}

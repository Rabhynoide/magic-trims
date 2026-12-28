import { TranslationsLoading } from "./components/TranslationsLoading";
import { Accueil } from "./screens/Accueil";
import { Lobby } from "./screens/Lobby";
import { Table } from "./screens/Table";
import { useSession } from "./session";
import { UpdateBanner } from "./components/UpdateBanner";
import { ReplayScreen } from "./screens/Replay";
import { useReplay } from "./replay-store";

export function App() {
  const s = useSession();
  const replay = useReplay();
  return (
    <>
      {replay && <ReplayScreen key={replay.id} open={replay} />}
      {/* L'accueil reste monté pendant un replay : on y revient sur le même onglet. */}
      {s.screen === "home" && (
        <div style={{ display: replay ? "none" : "contents" }}>
          <Accueil />
        </div>
      )}
      {!replay && s.screen === "lobby" && <Lobby />}
      {!replay && s.screen === "game" && s.view && <Table />}
      {s.reconnecting && (
        <div className="coupure" role="alert" data-testid="coupure">
          Connexion à la table perdue : nouvel essai en cours.{" "}
          {s.spectator ? "L'affichage de la partie reprendra au retour." : "Ta place et la partie sont gardées ; tes actions reprendront au retour."}
        </div>
      )}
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

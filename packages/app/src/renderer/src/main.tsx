import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { storage } from "./storage";
import { installerRaccourciCampagne } from "./espaces";
import "./styles.css";

installerRaccourciCampagne();

// Le jeton du groupe est chiffré : on le déchiffre (asynchrone) avant d'afficher l'interface.
void storage.init().catch(() => undefined).then(() => {
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
});

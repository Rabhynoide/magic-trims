import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { storage } from "./storage";
import "@fontsource/grenze/600.css";
import "@fontsource/grenze/700.css";
import "@fontsource/alegreya-sans/400.css";
import "@fontsource/alegreya-sans/500.css";
import "@fontsource/alegreya-sans/700.css";
import "@fontsource/alegreya-sans/800.css";
import "./styles.css";
import "./accueil/accueil.css";
import "./components/fenetres.css";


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

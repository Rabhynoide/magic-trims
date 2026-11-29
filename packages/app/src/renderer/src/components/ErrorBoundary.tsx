import { Component, type ErrorInfo, type ReactNode } from "react";

/**
 * Filet de sécurité : une erreur d'affichage ne vide plus la fenêtre. Le message et la pile
 * d'appels sont montrés (et copiables) pour pouvoir diagnostiquer un plantage du client.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null; info: string }> {
  override state = { error: null as Error | null, info: "" };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Erreur d'affichage :", error, info.componentStack);
    this.setState({ info: info.componentStack ?? "" });
  }

  override render() {
    const { error, info } = this.state;
    if (!error) return this.props.children;
    const report = `${error.name}: ${error.message}\n${error.stack ?? ""}\n${info}`;
    return (
      <div style={{ padding: 24, maxWidth: 900, margin: "0 auto" }}>
        <h2>Une erreur d'affichage est survenue</h2>
        <p>La partie continue côté serveur. Copie ce rapport et envoie-le pour qu'on corrige le problème.</p>
        <pre style={{ whiteSpace: "pre-wrap", maxHeight: 360, overflow: "auto", userSelect: "text" }}>{report}</pre>
        <button onClick={() => void navigator.clipboard.writeText(report)}>Copier le rapport</button>{" "}
        <button className="primary" onClick={() => this.setState({ error: null, info: "" })}>
          Réafficher
        </button>
      </div>
    );
  }
}

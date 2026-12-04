---
name: interface
description: Travailler sur l'appli Electron + React de Magic Trims (`packages/app`) - écrans, composants, textes affichés, traduction des cartes, IPC main/preload/renderer, vue du joueur. À utiliser pour tout changement visible par le joueur ou dans `packages/app`.
---

# Travailler sur l'interface

## Contraintes du user (fermes)

- **Hauteur des lignes du tableau des decks (`DeckBrowser`) : ne jamais la changer.**
- Libellés, messages, journal : **français**.
- **Texte de carte affiché** : dans la langue du client si disponible, anglais en repli, toujours via `packages/app/src/renderer/src/localization.ts` (`localizer`) ; jamais l'Oracle anglais en dur. Scryfall passe par la file de requêtes existante (pas d'appel direct : erreurs 429).
- **Rien ne doit révéler la main d'un adversaire** ni l'absence d'éphémère : l'interface n'utilise que la vue filtrée (`core/src/view.ts`, `VisibleCardView`) ; pas de passage de priorité automatique.
- **Actions légales = moteur** : l'interface ne décide pas qu'une action est légale ; elle affiche ce que le moteur expose (ex. `VisibleCardView.canAttack`, PR 335). Si l'info manque, l'ajouter à la vue côté `core`, avec un test.
- Préférer un menu déroulant à une saisie libre quand les valeurs sont connues (PR 322).

## Où sont les choses

| Besoin | Fichier |
|---|---|
| Écrans / composants | `packages/app/src/renderer/src/screens/`, `components/` |
| État d'interface | `ui-store.ts`, `session.ts`, `storage.ts` |
| Pont main ↔ renderer | `packages/app/src/main/index.ts` (`ipcMain.handle("domaine:action", …)`), `packages/app/src/preload/index.ts` (`api`, exposée en `window.magic`) |
| Effets temporaires d'une carte | `core/src/card-effects.ts` → `VisibleCardView.effects` → `Card.tsx`, `AbilityPanel.tsx` |
| Prompt moteur / lien d'issue | `engine-prompt.ts`, `core/test/issue-link.test.ts` |
| Mises à jour auto | `packages/app/src/main/updater.ts` |

Nouveau canal IPC : nom `domaine:action`, handler dans `main/index.ts`, entrée dans `api` du preload, et **validation des arguments côté main** (ex. `isIssueUrl` avant `shell.openExternal`) : le renderer n'est pas de confiance.

## Tester

- Pas de suite de tests dans `packages/app` : mettre la **logique** dans une fonction pure testable (côté `core`, ou fichier sans React importé par un test de `core/test/`, comme `issue-link.test.ts`).
- `npm run typecheck` à la racine vérifie aussi `app` (`tsconfig.node.json` et `tsconfig.web.json`).
- **L'appli n'est lancée que par le user, sous Windows** : ne jamais affirmer qu'un rendu fonctionne ; écrire « non vérifié à l'écran » dans la PR et le `CHANGELOG.md`, et dire au user quoi regarder.

Puis compétence **preparer-pr**.

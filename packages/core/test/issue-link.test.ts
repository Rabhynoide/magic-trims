import { describe, expect, it } from "vitest";
import { ISSUE_MAX_URL, issueLink, isIssueUrl } from "../src/index.js";

describe("lien de création d'issue", () => {
  it("préremplit titre et corps encodés quand le prompt tient dans l'adresse", () => {
    const l = issueLink("Deck : Élfes & co", "Ligne 1\nCarte #2 (100%)");
    expect(l.needsClipboard).toBe(false);
    const u = new URL(l.url);
    expect(u.origin + u.pathname).toBe("https://github.com/Rabhynoide/magic-trims/issues/new");
    expect(u.searchParams.get("title")).toBe("Deck : Élfes & co");
    expect(u.searchParams.get("body")).toBe("Ligne 1\nCarte #2 (100%)");
    expect(isIssueUrl(l.url)).toBe(true);
  });

  it("passe par le presse-papiers quand l'adresse serait trop longue", () => {
    const l = issueLink("Deck", "é".repeat(5000));
    expect(l.needsClipboard).toBe(true);
    expect(l.url.length).toBeLessThanOrEqual(ISSUE_MAX_URL);
    expect(new URL(l.url).searchParams.get("body")).toContain("Ctrl+V");
  });

  it("n'ouvre que la page nouvelle issue du dépôt", () => {
    expect(isIssueUrl("https://github.com/Rabhynoide/magic-trims/issues/new?title=a")).toBe(true);
    expect(isIssueUrl("https://github.com/autre/depot/issues/new")).toBe(false);
    expect(isIssueUrl("https://github.com/Rabhynoide/magic-trims/issues/new.evil.com")).toBe(false);
    expect(isIssueUrl("file:///etc/passwd")).toBe(false);
  });
});

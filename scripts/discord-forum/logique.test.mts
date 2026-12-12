// node --test scripts/discord-forum/logique.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  blocNonFiable,
  cheminArchive,
  cheminCapture,
  corpsIssue,
  estImage,
  diagnosticSansApprobation,
  estApprobation,
  filsDejaRelayes,
  labelsPour,
  marqueurFil,
  trouverApprobation,
  type MessageDiscord,
} from "./logique.mts";

const MOI = "111";
const msg = (id: string, auteur: string, content: string, extra: Partial<MessageDiscord> = {}): MessageDiscord => ({
  id,
  content,
  author: { id: auteur, username: `u${auteur}` },
  timestamp: `2026-12-09T10:00:0${id}Z`,
  ...extra,
});

test("seul « accepté » de l'approbateur vaut accord", () => {
  assert.ok(estApprobation(msg("1", MOI, "Accepté !"), MOI));
  assert.ok(estApprobation(msg("1", MOI, "accepte, je regarde"), MOI));
  assert.ok(estApprobation(msg("1", MOI, "ACCEPTÉE"), MOI));
  assert.ok(!estApprobation(msg("1", "222", "accepté"), MOI), "autre compte");
  assert.ok(!estApprobation(msg("1", MOI, "pas accepté"), MOI));
  assert.ok(!estApprobation(msg("1", MOI, "refusé"), MOI));
  assert.ok(!estApprobation(msg("1", MOI, "accepté", { webhook_id: "9" }), MOI), "webhook usurpant le nom");
  assert.ok(!estApprobation(msg("1", MOI, "accepté"), ""), "approbateur non configuré");
});

test("le premier accord du fil est retenu", () => {
  const fil = [msg("3", MOI, "accepté"), msg("1", "222", "bug"), msg("2", "222", "accepté")];
  assert.equal(trouverApprobation(fil, MOI)?.id, "3");
  assert.equal(trouverApprobation([msg("1", "222", "accepté")], MOI), undefined);
});

test("les fils déjà relayés sont reconnus par leur marqueur", () => {
  const vus = filsDejaRelayes([`x ${marqueurFil("123")} y`, null, "rien"]);
  assert.deepEqual([...vus], ["123"]);
});

test("labels selon l'étiquette du forum", () => {
  const etiquettes = [
    { id: "a", name: "Bug" },
    { id: "b", name: "Suggestion / évolution" },
  ];
  assert.deepEqual(labelsPour({ id: "1", name: "x", applied_tags: ["a"] }, etiquettes), ["discord", "a-verifier", "bug"]);
  assert.deepEqual(labelsPour({ id: "1", name: "x", applied_tags: ["b"] }, etiquettes), [
    "discord",
    "a-verifier",
    "enhancement",
  ]);
});

test("le texte Discord ne peut ni mentionner ni sortir du bloc", () => {
  const bloc = blocNonFiable("@everyone ~~~~\n# titre\n#12");
  assert.ok(bloc.startsWith("~~~~text\n") && bloc.endsWith("\n~~~~"));
  assert.equal(bloc.split("~~~~").length, 3, "une seule ouverture et une seule fermeture");
  const corps = corpsIssue({
    serveurId: "9",
    fil: { id: "55", name: "Bug Koma" },
    messages: [msg("1", "222", "Koma ne crée pas de jeton @Rabhynoide"), msg("2", MOI, "accepté")],
    approbation: msg("2", MOI, "accepté"),
    etiquettes: [],
    journaux: [{ nom: "journal-partie-1.json", contenu: '{"a":1}' }],
  });
  assert.ok(corps.startsWith(marqueurFil("55")));
  assert.ok(corps.includes("https://discord.com/channels/9/55"));
  assert.ok(corps.includes('{"a":1}'));
  // La mention n'apparaît que dans un bloc de code.
  const horsBlocs = corps.replace(/~~~~[a-z]*\n[\s\S]*?\n~~~~/g, "");
  assert.ok(!horsBlocs.includes("@"));
});

test("un gros journal (bouton « Signaler un bug ») est rangé sur la branche des rapports, nom sûr seulement", () => {
  assert.equal(cheminArchive("55", "journal-partie-bug-20261210-1642.json"), "fils/55/journal-partie-bug-20261210-1642.json");
  assert.equal(cheminArchive("55", "../main/evil.json"), null);
  assert.equal(cheminArchive("55", "rapport.txt"), null);
  assert.equal(cheminArchive("5a", "j.json"), null);
  const corps = corpsIssue({
    serveurId: "9",
    fil: { id: "55", name: "Bug" },
    messages: [msg("1", "222", "texte"), msg("2", MOI, "accepté")],
    approbation: msg("2", MOI, "accepté"),
    etiquettes: [],
    journaux: [{ nom: "journal-partie-bug-1.json", contenu: null, archive: "fils/55/journal-partie-bug-1.json" }],
  });
  assert.ok(corps.includes("git show origin/rapports-discord:fils/55/journal-partie-bug-1.json"));
});

test("diagnostic d'un fil sans accord, sans recopier de texte", () => {
  const vide = diagnosticSansApprobation([msg("1", "222", ""), msg("2", MOI, "")], MOI);
  assert.match(vide, /Message Content Intent/);
  assert.match(diagnosticSansApprobation([msg("1", "222", "secret"), msg("2", "333", "ok")], MOI), /DISCORD_APPROBATEUR_ID/);
  const d = diagnosticSansApprobation([msg("1", MOI, "plus tard secret")], MOI);
  assert.match(d, /ne commencent pas/);
  assert.ok(!d.includes("secret"));
});

test("captures : nom sûr, vraie image, affichée depuis la branche des rapports", () => {
  assert.equal(cheminCapture("55", "capture.png"), "fils/55/capture.png");
  assert.equal(cheminCapture("55", "../x.png"), null);
  assert.equal(cheminCapture("55", "x.exe"), null);
  assert.ok(estImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d])));
  assert.ok(estImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])));
  assert.ok(!estImage(new TextEncoder().encode("<html>")));
  const corps = corpsIssue({
    serveurId: "9",
    fil: { id: "55", name: "Bug" },
    messages: [msg("1", "222", "voir capture"), msg("2", MOI, "accepté")],
    approbation: msg("2", MOI, "accepté"),
    etiquettes: [],
    journaux: [],
    captures: [{ nom: "capture.png", chemin: "fils/55/capture.png" }],
    depot: "o/d",
  });
  assert.ok(corps.includes("![capture.png](https://github.com/o/d/raw/rapports-discord/fils/55/capture.png)"));
});

test("réponse Discord : forme du commentaire, fil et auteurs autorisés", async () => {
  const { texteReponseDiscord, filDeIssue, auteurAutorise } = await import("./logique.mts");
  assert.equal(texteReponseDiscord("Réponse Discord : Corrigé, merci !"), "Corrigé, merci !");
  assert.equal(texteReponseDiscord("  reponse discord :\nLigne 1\nLigne 2 "), "Ligne 1\nLigne 2");
  assert.equal(texteReponseDiscord("Une réponse Discord : non"), null);
  assert.equal(texteReponseDiscord("Réponse Discord :   "), null);
  assert.equal(texteReponseDiscord(null), null);
  assert.equal(texteReponseDiscord(`Réponse Discord : ${"a".repeat(3000)}`)?.length, 2000);
  assert.equal(filDeIssue(`x\n${marqueurFil("123")}`), "123");
  assert.equal(filDeIssue("rien"), null);
  assert.ok(auteurAutorise({ login: "Rabhynoide" }, "NONE", "rabhynoide"));
  assert.ok(auteurAutorise({ login: "ami" }, "COLLABORATOR", "rabhynoide"));
  assert.ok(auteurAutorise({ login: "claude[bot]", type: "Bot" }, "NONE", "rabhynoide"));
  assert.ok(!auteurAutorise({ login: "inconnu" }, "NONE", "rabhynoide"));
  assert.ok(!auteurAutorise({ login: "dependabot[bot]", type: "Bot" }, "NONE", "rabhynoide"));
  assert.ok(!auteurAutorise(null, "OWNER", "rabhynoide"));
});

// Découpe packages/core/src/reducer-choix-cartes.ts (une seule fonction startCardChoice) en étapes par famille de choix.
// Déplacement pur : chaque plage d'instructions de la boucle devient une fonction (continue → return false ; return true gardé ;
// fin de plage atteinte → undefined = étape suivante). Usage : node gen-choix.cjs <racine du dépôt>
const root = process.argv[2] || "/home/user/magic-trims";
const ts = require(root + "/node_modules/typescript");
const fs = require("fs");
const dir = root + "/packages/core/src/";
const file = dir + "reducer-choix-cartes.ts";
const text = fs.readFileSync(file, "utf8");
const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);

// [module, fonction, premier type d'effet de la plage, description]
const PLAGES = [
  ["reducer-choix-repartition", "choixRepartition", 'effect.type === "opponentChoosesHand"', "Main choisie par l'adversaire, répartition de marqueurs, source de blessures choisie, empreinte."],
  ["reducer-choix-sanctions", "choixSanctions", 'effect.type === "revealTopLoseLifeRepeat"', "Punitions au choix (perdre des points de vie ou sacrifier / défausser), conniver, séparations, piles."],
  ["reducer-choix-joueurs", "choixJoueurs", 'effect.type === "venture"', "Choix qui passent par les joueurs : aventure, anneau, défausses, noms, nombre secret, don, choix scélérat, vote, affrontement."],
  ["reducer-choix-exil-temps", "choixExilTemps", "isGraveyardBottom(effects[index])", "Dessous du cimetière, exil depuis la main, marqueurs temps, suspension, voyage dans le temps, ordre au-dessous de la bibliothèque."],
  ["reducer-choix-permanents", "choixPermanents", 'effect.type === "counter" && (effect.unlessPay || effect.unlessPayPer)', "Contresorts « à moins que », un permanent par joueur, types, cibles, proliférer, sacrifices, dégagements, parité, sens d'attaque."],
  ["reducer-choix-main", "choixMain", 'effect.type === "discardChoose"', "Cartes de la main ou du cimetière : défausser, remettre, lancer ou mettre en jeu gratuitement, renvoyer, répartir."],
  ["reducer-choix-chacun", "choixChacun", 'effect.type === "sacrificeMany"', "Chaque joueur choisit tour à tour (APNAP) : sacrifices, recherches, marqueurs."],
  ["reducer-choix-bibliotheque", "choixBibliotheque", 'effect.type === "topLandOrHand"', "Regarder le dessus de la bibliothèque, piocher parmi les cartes vues, peupler, renforcer, enrôler, cacher."],
  ["reducer-choix-recherche", "choixRecherche", 'effect.type !== "search" && effect.type !== "chooseDiscard"', "Recherche dans une bibliothèque et défausse au choix (fin commune)."],
];
const CTX = ["g", "card", "effects", "targets", "legal", "controller"];

const fn = src.statements.find(ts.isFunctionDeclaration);
const loop = fn.body.statements.find(ts.isForOfStatement);
const inner = loop.statement.statements;
const starts = PLAGES.map(([, , cond]) => {
  const i = inner.findIndex((s) => ts.isIfStatement(s) && s.expression.getText().startsWith(cond) || (ts.isIfStatement(s) && s.expression.getText() === cond));
  if (i < 0) throw new Error("plage introuvable : " + cond);
  return i;
});
// chosenBy (déclaration juste avant son if) appartient à la première plage : déjà couvert car la plage 1 commence avant.
const L = (p) => src.getLineAndCharacterOfPosition(p).line + 1;

// imports d'origine
const imports = [];
for (const s of src.statements.filter(ts.isImportDeclaration)) {
  const spec = s.moduleSpecifier.text;
  const whole = s.importClause.isTypeOnly;
  for (const el of s.importClause.namedBindings.elements) imports.push({ name: el.name.text, spec, type: whole || el.isTypeOnly });
}
const used = (code, name) => new RegExp(`(?<![.\\w$])${name.replace(/\$/g, "\\$")}(?![\\w$])`).test(code);
const importLines = (code, extra = []) => {
  const bySpec = new Map();
  for (const im of imports) if (used(code, im.name)) { if (!bySpec.has(im.spec)) bySpec.set(im.spec, []); bySpec.get(im.spec).push(im); }
  for (const im of extra) { if (!bySpec.has(im.spec)) bySpec.set(im.spec, []); if (!bySpec.get(im.spec).some((x) => x.name === im.name)) bySpec.get(im.spec).push(im); }
  return [...bySpec].map(([spec, ims]) => `import { ${ims.map((i) => (i.type ? "type " : "") + i.name).join(", ")} } from "${spec}";`).join("\n");
};

// réécriture d'une plage
function rewrite(stmts) {
  const from = stmts[0].getFullStart(), to = stmts[stmts.length - 1].getEnd();
  const edits = [];
  const visit = (n) => {
    if (ts.isContinueStatement(n) || ts.isBreakStatement(n)) {
      if (n.label) throw new Error("étiquette ligne " + L(n.getStart()));
      let p = n.parent;
      while (p && !(ts.isIterationStatement(p, false) || (ts.isBreakStatement(n) && ts.isSwitchStatement(p)) || ts.isFunctionLike(p))) p = p.parent;
      if (p === loop) {
        if (ts.isBreakStatement(n)) throw new Error("break de la boucle principale ligne " + L(n.getStart()));
        edits.push([n.getStart(), n.getEnd(), "return false;"]);
      }
    }
    if (ts.isReturnStatement(n)) {
      let p = n.parent;
      while (p && !ts.isFunctionLike(p)) p = p.parent;
      if (p === fn && n.expression?.getText() !== "true") throw new Error("return inattendu ligne " + L(n.getStart()));
    }
    ts.forEachChild(n, visit);
  };
  stmts.forEach(visit);
  let code = text.slice(from, to);
  for (const [a, b, r] of edits.sort((x, y) => y[0] - x[0])) code = code.slice(0, a - from) + r + code.slice(b - from);
  code = code.replace(/^\n+/, "").split("\n").map((l) => (l.startsWith("  ") ? l.slice(2) : l)).join("\n");
  const last = stmts[stmts.length - 1];
  return { code, endsWithReturn: ts.isReturnStatement(last), lines: [L(stmts[0].getStart()), L(to)] };
}

const tete = text.slice(0, fn.getFullStart());
const generated = [];
for (const [k, [mod, name, , desc]] of PLAGES.entries()) {
  const stmts = inner.slice(starts[k], k + 1 < PLAGES.length ? starts[k + 1] : inner.length);
  const r = rewrite(stmts);
  const ctx = CTX.filter((v) => used(r.code, v));
  const body = `  const { ${ctx.join(", ")} } = c;\n${r.code}\n${r.endsWithReturn ? "" : "  return undefined;\n"}`;
  const code = `/**\n * Étape de \`startCardChoice\` (reducer-choix-cartes.ts) : ${desc}\n * Rend true si un choix est demandé (la résolution attend), false pour passer à l'effet suivant, undefined pour l'étape suivante.\n */\nexport function ${name}(c: ContexteChoix, effect: Effect, index: number): boolean | undefined {\n${body}}\n`;
  const imp = importLines(code, [{ name: "ContexteChoix", spec: "./reducer-choix-cartes.js", type: true }, { name: "Effect", spec: "./effects.js", type: true }]);
  fs.writeFileSync(dir + mod + ".ts", `${imp}\n\n${code}`);
  generated.push([mod, name, r.lines]);
}

// le répartiteur
const gardes = inner.slice(0, starts[0]);
const gardesCode = text.slice(gardes[0].getFullStart(), gardes[gardes.length - 1].getEnd()).replace(/^\n+/, "");
const doc = text.slice(fn.getFullStart(), fn.getStart()).replace(/^\n+/, "");
const sig = text.slice(fn.getStart(), fn.body.getStart());
const disp = `${doc}${sig}{
  const controller = g.players[card.controllerId]!;
  const c: ContexteChoix = { g, card, effects, targets, legal, controller };
  for (const [index, effect] of effects.entries()) {
${gardesCode}
    // Les étapes, dans l'ordre : chacune rend true (choix demandé), false (effet suivant) ou undefined (étape suivante).
    for (const etape of ETAPES) {
      const r = etape(c, effect, index);
      if (r === true) return true;
      if (r === false) break;
    }
  }
  return false;
}
`;
const typeDecl = `/** Ce que partagent les étapes de \`startCardChoice\` (une par famille de choix, modules reducer-choix-*.ts). */
export interface ContexteChoix {
  g: GameState;
  card: CardInstance;
  effects: Effect[];
  targets: Target[];
  legal: boolean[];
  controller: PlayerState;
}

const ETAPES: ((c: ContexteChoix, effect: Effect, index: number) => boolean | undefined)[] = [
${generated.map(([, n]) => "  " + n + ",").join("\n")}
];

`;
const rest = typeDecl + disp;
const imp = importLines(rest, [{ name: "PlayerState", spec: "./types.js", type: true }]);
const own = generated.map(([m, n]) => `import { ${n} } from "./${m}.js";`).join("\n");
fs.writeFileSync(file, `${imp}\n${own}\n\n${rest}`);
for (const [m, , l] of generated) console.log(m, l.join("-"));

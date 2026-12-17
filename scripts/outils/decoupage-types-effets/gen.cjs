// Découpe statics.ts et triggers.ts en modules contigus (découpage pur). Usage : node gen.cjs <racine du dépôt> [statics|triggers]
// Un module commence à l'instruction de ce nom ; les instructions « cœur » (réexportations, effets de bord) restent dans le fichier d'origine.
const root = process.argv[2] || "/home/user/magic-trims";
const which = "types";
const ts = require(root + "/node_modules/typescript");
const fs = require("fs");
const dir = root + "/packages/core/src/";
const CONF = {
  statics: {
    file: "statics", lets: [],
    modules: [
      ["statics-types", "filterHooks"], ["statics-filtres", "COLOR_WORDS"], ["statics-lecture", "BEFORE_COMBAT_STEPS"],
      ["statics-acces", "dataStatics"], ["statics-comptage", "cardTypeLine"], ["statics-conditions", "CARD_TYPES"],
      ["statics-mots-cles", "grantedTo"], ["statics-couts-alternatifs", "kickConditionHolds"], ["statics-restrictions", "handTypeLine"],
      ["statics-couts", "costReduction"], ["statics-zones-de-jeu", "canAttackAsThoughHaste"], ["statics-degats", "DamageSource"],
      ["statics-divers", "playerHasShroud"],
    ],
    core: new Set(["__export"]),
  },
  types: {
    file: "effects-types", lets: [],
    modules: [
      ["effects-types-cibles", "Target"], ["effects-types-filtres", "GraveyardFilter"], ["effects-types-quantites", "PlayerCount"],
      ["effects-types-condition", "Effect"], ["effects-types-effets-1", "EffectPart1"], ["effects-types-effets-2", "EffectPart2"],
      ["effects-types-effets-3", "EffectPart3"], ["effects-types-effets-4", "EffectPart4"], ["effects-types-effets-5", "EffectPart5"],
      ["effects-types-effets-6", "EffectPart6"], ["effects-types-effets-7", "EffectPart7"], ["effects-types-effets-8", "EffectPart8"],
      ["effects-types-sorts", "TokenSpec"],
    ],
    core: new Set(["__export"]),
  },
  triggers: {
    file: "triggers", lets: ["noLineRewrite"],
    modules: [
      ["triggers-types", "TriggerEvent"], ["triggers-lancer", "CARD_TYPE_WORDS"], ["triggers-lecture-conditions", "whose"],
      ["triggers-corps", "cache"], ["triggers-permanents", "noLineRewrite"], ["triggers-acces", "grantedTextsRead"],
      ["triggers-conditions", "whoseMatches"],
    ],
    core: new Set(["__export", "__expr"]),
  },
}[which];
const LETS = CONF.lets;
const file = dir + CONF.file + ".ts";
const text = fs.readFileSync(file, "utf8");
const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
const stmts = src.statements;
const importDecls = stmts.filter(ts.isImportDeclaration);
const body = stmts.filter((s) => !ts.isImportDeclaration(s));
const header = text.slice(0, importDecls[0].getStart());
const isTypeDecl = (s) => ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s);
const nameOf = (s) => ts.isVariableStatement(s) ? s.declarationList.declarations.map((d) => d.name.getText()) : (ts.isExportDeclaration(s) || ts.isExpressionStatement(s)) ? [] : s.name ? [s.name.text] : [];
const firstName = (s) => ts.isExportDeclaration(s) ? "__export" : ts.isExpressionStatement(s) ? "__expr" : nameOf(s)[0];
const isExported = (s) => s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

const startNames = new Map(CONF.modules.map(([m, n]) => [n, m]));
const modOf = new Map(); let cur = null;
for (const s of body) {
  const n = firstName(s);
  if (startNames.has(n)) cur = startNames.get(n);
  if (CONF.core.has(n)) modOf.set(s, "core"); else { if (!cur) throw new Error("instruction avant le premier module : " + n); modOf.set(s, cur); }
}
const letStmts = new Set(body.filter((s) => ts.isVariableStatement(s) && LETS.includes(firstName(s))));
const letInfo = [...letStmts].map((s) => { const d = s.declarationList.declarations[0]; return { name: d.name.getText(), type: d.type?.getText(), init: d.initializer?.getText() }; });

const declared = new Map();
for (const s of body) { if (letStmts.has(s)) continue; for (const n of nameOf(s)) { if (declared.has(n)) throw new Error("nom en double " + n); declared.set(n, { mod: modOf.get(s), type: isTypeDecl(s) }); } }
declared.set("V", { mod: CONF.file + "-variables" });

function rewrite(s) {
  const t0 = s.getFullStart(); let out = text.slice(t0, s.end); const reps = [];
  (function walk(n) {
    if (ts.isIdentifier(n) && LETS.includes(n.text)) {
      const p = n.parent;
      const isProp = (ts.isPropertyAccessExpression(p) && p.name === n) || (ts.isPropertyAssignment(p) && p.name === n);
      if (!isProp) { if ((ts.isParameter(p) || ts.isVariableDeclaration(p)) && p.name === n) throw new Error("ombre " + n); reps.push([n.getStart(), n.end, ts.isShorthandPropertyAssignment(p) ? n.text + ": V." + n.text : "V." + n.text]); }
    }
    ts.forEachChild(n, walk);
  })(s);
  reps.sort((a, b) => b[0] - a[0]); for (const [a, b, r] of reps) out = out.slice(0, a - t0) + r + out.slice(b - t0);
  return out;
}
function exportize(s, t) { if (isExported(s)) return t; const rel = s.getStart() - s.getFullStart(); return t.slice(0, rel) + "export " + t.slice(rel); }

const content = new Map();
for (const s of body) {
  if (letStmts.has(s)) continue;
  const mod = modOf.get(s);
  const t = rewrite(s);
  if (!content.has(mod)) content.set(mod, { texts: [], own: new Set() });
  const c = content.get(mod); c.texts.push(mod === "core" ? t : exportize(s, t)); for (const n of nameOf(s)) c.own.add(n);
}
const ext = [];
for (const d of importDecls) { const from = d.moduleSpecifier.text; for (const e of d.importClause?.namedBindings?.elements ?? []) ext.push({ from, name: e.name.text, prop: e.propertyName?.text, isType: e.isTypeOnly, whole: d.importClause.isTypeOnly }); }
const idsOf = (texts) => { const set = new Set(); for (const t of texts) { const sf = ts.createSourceFile("x.ts", t, ts.ScriptTarget.Latest, true); (function w(n) { if (ts.isIdentifier(n)) set.add(n.text); ts.forEachChild(n, w); })(sf); } return set; };
const files = new Map();
for (const [mod, c] of content) {
  const used = idsOf(c.texts); const lines = []; const byFrom = new Map();
  for (const e of ext) if (used.has(e.name)) { if (!byFrom.has(e.from)) byFrom.set(e.from, []); const a = byFrom.get(e.from); if (!a.some((x) => x.name === e.name)) a.push(e); }
  for (const [from, es] of byFrom) lines.push((es.every((e) => e.whole) ? "import type { " : "import { ") + es.map((e) => (e.isType && !e.whole ? "type " : "") + (e.prop ? e.prop + " as " : "") + e.name).join(", ") + " } from \"" + from + "\";");
  const need = new Map();
  for (const u of used) { const d = declared.get(u); if (!d || c.own.has(u) || d.mod === mod) continue; if (!need.has(d.mod)) need.set(d.mod, []); need.get(d.mod).push(u); }
  for (const [m, names] of need) lines.push("import { " + names.sort().map((n) => (declared.get(n)?.type ? "type " : "") + n).join(", ") + " } from \"./" + (m === "core" ? CONF.file : m) + ".js\";");
  files.set(mod, (mod === "core" ? header : "") + lines.join("\n") + "\n\n" + c.texts.join("\n").trimStart() + "\n");
}
if (LETS.length) files.set(CONF.file + "-variables", "/** État partagé (variables de module d'origine), réuni ici car lu et modifié depuis plusieurs modules. */\nexport const V: {\n" + letInfo.map((l) => "  " + l.name + ": " + (l.type ?? "boolean") + ";").join("\n") + "\n} = {\n" + letInfo.map((l) => "  " + l.name + ": " + (l.init ?? "undefined") + ",").join("\n") + "\n};\n");
// réexportations des noms exportés à l'origine
const reexp = new Map();
for (const s of body) { if (!isExported(s)) continue; const mod = modOf.get(s); if (mod === "core") continue; for (const n of nameOf(s)) { if (!reexp.has(mod)) reexp.set(mod, []); reexp.get(mod).push((isTypeDecl(s) ? "type " : "") + n); } }
let core = files.get("core") ?? header;
const reLines = [...reexp].map(([m, ns]) => "export { " + ns.join(", ") + " } from \"./" + m + ".js\";").join("\n");
const idx = core.indexOf("\n\n", core.indexOf("*/") > -1 && core.startsWith("/**") ? core.indexOf("*/") : 0);
files.set("core", core.replace(/\n\n/, "\n\n" + reLines + "\n\n"));
if (!content.has("core")) files.set("core", header + reLines + "\n");
for (const [m, t] of files) fs.writeFileSync(dir + (m === "core" ? CONF.file : m) + ".ts", t);
console.log([...files].map(([m, t]) => m + " " + t.split("\n").length).join("\n"));

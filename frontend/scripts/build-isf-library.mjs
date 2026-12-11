#!/usr/bin/env node
/**
 * Génère la bibliothèque ISF utilisée par QuiCut.
 *
 * Source : https://github.com/Vidvox/ISF-Files (MIT, par VIDVOX et contributeurs)
 * Usage   : node scripts/build-isf-library.mjs /chemin/vers/ISF-Files/ISF
 *
 * Le script copie uniquement les shaders utilisables comme effets de clip
 * (filtres avec un unique `inputImage`, sans audio ni import), puis écrit
 * `public/isf/library.json` (métadonnées + paramètres exposés).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "public", "isf");
const shadersOut = path.join(outDir, "shaders");

const srcDir = process.argv[2];
if (!srcDir) {
  console.error("Usage : node scripts/build-isf-library.mjs <dossier ISF-Files/ISF>");
  process.exit(1);
}

function parseHeader(source) {
  const start = source.indexOf("/*");
  if (start === -1) return null;
  const end = source.indexOf("*/", start + 2);
  if (end === -1) return null;
  const raw = source.slice(start + 2, end).trim();
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function defaultParamValue(input) {
  const type = input.TYPE;
  const fallback = input.DEFAULT;
  if (type === "float" || type === "long") {
    return typeof fallback === "number" ? fallback : 0;
  }
  if (type === "bool") return Boolean(fallback);
  if (type === "color") {
    return Array.isArray(fallback) && fallback.length >= 4 ? fallback.slice(0, 4) : [1, 1, 1, 1];
  }
  if (type === "point2D") {
    return Array.isArray(fallback) && fallback.length >= 2 ? fallback.slice(0, 2) : [0.5, 0.5];
  }
  return 0;
}

function mapParam(input) {
  const type = input.TYPE;
  const param = {
    name: input.NAME,
    type,
    label: input.LABEL || input.NAME,
    default: defaultParamValue(input),
  };
  if (typeof input.MIN === "number") param.min = input.MIN;
  if (typeof input.MAX === "number") param.max = input.MAX;
  if (Array.isArray(input.VALUES)) param.values = input.VALUES;
  return param;
}

const excludedTypes = new Set(["audio", "audioFFT", "event"]);
const entries = [];

for (const file of fs.readdirSync(srcDir)) {
  if (!file.endsWith(".fs")) continue;
  const source = fs.readFileSync(path.join(srcDir, file), "utf8");
  const header = parseHeader(source);
  if (!header) continue;

  const inputs = Array.isArray(header.INPUTS) ? header.INPUTS : [];
  const images = inputs.filter((i) => i.TYPE === "image");
  const hasUnsupported = inputs.some((i) => excludedTypes.has(i.TYPE));
  const onlyInputImage =
    images.length === 1 && images[0].NAME === "inputImage";
  if (!onlyInputImage || hasUnsupported || header.IMPORTED) continue;

  const passes = Array.isArray(header.PASSES) ? header.PASSES : [];
  const params = inputs.filter((i) => i.TYPE !== "image").map(mapParam);
  const base = file.replace(/\.fs$/i, "");
  const hasVertexShader = fs.existsSync(path.join(srcDir, `${base}.vs`));

  entries.push({
    name: base,
    description: (header.DESCRIPTION || "").trim(),
    credit: (header.CREDIT || "").trim(),
    categories: Array.isArray(header.CATEGORIES) ? header.CATEGORIES : [],
    passes: Math.max(1, passes.length),
    // Un vertex shader personnalisé ne peut pas être transposé en shader
    // libplacebo : ces effets restent donc réservés à l'aperçu.
    exportable: passes.length <= 1 && !hasVertexShader,
    hasVertexShader,
    params,
    file: `shaders/${file}`,
    _file: file,
  });
}

entries.sort((a, b) => a.name.localeCompare(b.name, "fr"));

fs.rmSync(shadersOut, { recursive: true, force: true });
fs.mkdirSync(shadersOut, { recursive: true });

for (const entry of entries) {
  fs.copyFileSync(path.join(srcDir, entry._file), path.join(shadersOut, entry._file));
  if (entry.hasVertexShader) {
    const base = entry._file.replace(/\.fs$/i, "");
    fs.copyFileSync(
      path.join(srcDir, `${base}.vs`),
      path.join(shadersOut, `${base}.vs`)
    );
  }
  delete entry._file;
}

const library = {
  version: 1,
  source: "https://github.com/Vidvox/ISF-Files",
  license: "MIT — VIDVOX & contributors",
  filtersOnly: true,
  shaders: entries,
};
fs.writeFileSync(path.join(outDir, "library.json"), JSON.stringify(library));

const licenseSrc = path.resolve(srcDir, "..", "LICENSE");
if (fs.existsSync(licenseSrc)) {
  fs.copyFileSync(licenseSrc, path.join(outDir, "LICENSE"));
}

const exportable = entries.filter((e) => e.exportable).length;
console.log(
  `ISF : ${entries.length} effets (${exportable} exportables, ${entries.length - exportable} multi-passes) → ${outDir}`
);

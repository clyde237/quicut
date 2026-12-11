/**
 * Bibliothèque d'effets ISF (Interactive Shader Format).
 *
 * Les shaders proviennent de https://github.com/Vidvox/ISF-Files (MIT).
 * Le manifeste `public/isf/library.json` est généré par
 * `scripts/build-isf-library.mjs` et ne contient que les filtres applicables
 * à un clip (image d'entrée `inputImage`).
 */
import type { IsfParamValue } from "../types/timeline";

export interface IsfParamDef {
  name: string;
  type: "float" | "bool" | "color" | "point2D" | "long" | string;
  label: string;
  default: IsfParamValue;
  min?: number;
  max?: number;
  values?: number[];
}

export interface IsfShaderMeta {
  name: string;
  description: string;
  credit: string;
  categories: string[];
  passes: number;
  exportable: boolean;
  hasVertexShader: boolean;
  params: IsfParamDef[];
  file: string;
}

export interface IsfHeader {
  DESCRIPTION?: string;
  CREDIT?: string;
  CATEGORIES?: string[];
  INPUTS?: {
    NAME: string;
    TYPE: string;
    LABEL?: string;
    DEFAULT?: IsfParamValue;
    MIN?: number;
    MAX?: number;
    VALUES?: number[];
  }[];
  PASSES?: {
    TARGET?: string;
    WIDTH?: number | string;
    HEIGHT?: number | string;
    FLOAT?: boolean;
    PERSISTENT?: boolean;
  }[];
  IMPORTED?: unknown;
}

const BASE = "/";

let manifest: IsfShaderMeta[] | null = null;
let manifestPromise: Promise<IsfShaderMeta[]> | null = null;
const index = new Map<string, IsfShaderMeta>();

const sourceCache = new Map<string, Promise<string>>();
const vertexCache = new Map<string, Promise<string | null>>();

/** Extrait l'en-tête JSON d'un shader ISF. */
export function parseIsfHeader(source: string): IsfHeader | null {
  const start = source.indexOf("/*");
  if (start === -1) return null;
  const end = source.indexOf("*/", start + 2);
  if (end === -1) return null;
  const inner = source.slice(start + 2, end);
  const firstBrace = inner.indexOf("{");
  const lastBrace = inner.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace <= firstBrace) return null;
  try {
    return JSON.parse(inner.slice(firstBrace, lastBrace + 1)) as IsfHeader;
  } catch {
    return null;
  }
}

export function loadIsfLibrary(): Promise<IsfShaderMeta[]> {
  if (manifest) return Promise.resolve(manifest);
  if (!manifestPromise) {
    manifestPromise = fetch(`${BASE}isf/library.json`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<{ shaders: IsfShaderMeta[] }>;
      })
      .then((data) => {
        const shaders = Array.isArray(data.shaders) ? data.shaders : [];
        index.clear();
        for (const shader of shaders) {
          index.set(shader.name, shader);
          index.set(shader.name.toLowerCase(), shader);
        }
        manifest = shaders;
        return shaders;
      })
      .catch((err) => {
        manifestPromise = null;
        throw err;
      });
  }
  return manifestPromise;
}

export function getLoadedIsfLibrary(): IsfShaderMeta[] | null {
  return manifest;
}

export function findIsfShader(name: string): IsfShaderMeta | undefined {
  return index.get(name) ?? index.get(name.toLowerCase());
}

/** Charge (et met en cache) le code source d'un shader ISF. */
export function loadIsfSource(meta: IsfShaderMeta): Promise<string> {
  const key = meta.file;
  let entry = sourceCache.get(key);
  if (!entry) {
    entry = fetch(`${BASE}isf/${meta.file}`).then((res) => {
      if (!res.ok) throw new Error(`ISF ${meta.name} : HTTP ${res.status}`);
      return res.text();
    });
    sourceCache.set(key, entry);
  }
  return entry;
}

/** Charge le vertex shader compagnon, s'il existe. */
export function loadIsfVertexSource(meta: IsfShaderMeta): Promise<string | null> {
  if (!meta.hasVertexShader) return Promise.resolve(null);
  const key = meta.file;
  let entry = vertexCache.get(key);
  if (!entry) {
    const vsPath = `${BASE}isf/${meta.file.replace(/\.fs$/i, ".vs")}`;
    entry = fetch(vsPath)
      .then((res) => (res.ok ? res.text() : null))
      .catch(() => null);
    vertexCache.set(key, entry);
  }
  return entry;
}

/** Valeurs par défaut des paramètres exposés par un shader. */
export function defaultIsfParams(
  shader: IsfShaderMeta | IsfHeader
): Record<string, IsfParamValue> {
  const inputs = "params" in shader ? null : shader.INPUTS ?? [];
  const params: Record<string, IsfParamValue> = {};
  if (inputs) {
    for (const input of inputs) {
      if (input.TYPE === "image" || input.TYPE === "audio" || input.TYPE === "audioFFT") {
        continue;
      }
      params[input.NAME] = cloneParamValue(input.DEFAULT ?? fallbackForType(input.TYPE));
    }
    return params;
  }
  for (const p of (shader as IsfShaderMeta).params) {
    params[p.name] = cloneParamValue(p.default);
  }
  return params;
}

function fallbackForType(type: string): IsfParamValue {
  if (type === "bool") return false;
  if (type === "color") return [1, 1, 1, 1];
  if (type === "point2D") return [0.5, 0.5];
  return 0;
}

function cloneParamValue(value: IsfParamValue): IsfParamValue {
  return Array.isArray(value) ? [...value] : value;
}

/** Paramètres exposés (hors image/audio) d'un shader, pour l'inspecteur. */
export function isfParamDefs(header: IsfHeader | null): IsfParamDef[] {
  if (!header?.INPUTS) return [];
  return header.INPUTS.filter(
    (i) =>
      i.TYPE !== "image" &&
      i.TYPE !== "audio" &&
      i.TYPE !== "audioFFT" &&
      i.TYPE !== "event"
  ).map((i) => ({
    name: i.NAME,
    type: i.TYPE,
    label: i.LABEL || i.NAME,
    default: i.DEFAULT ?? fallbackForType(i.TYPE),
    min: i.MIN,
    max: i.MAX,
    values: i.VALUES,
  }));
}

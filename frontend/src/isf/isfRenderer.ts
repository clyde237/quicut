/**
 * Runtime ISF (Interactive Shader Format) en WebGL2.
 *
 * Les shaders ISF sont des fragment shaders GLSL ES avec un en-tête JSON,
 * conçus pour un quad plein écran. On les compile en GLSL ES 3.00 (WebGL2)
 * afin de supporter les boucles dynamiques utilisées par de nombreux effets.
 *
 * Le rendu se fait hors écran puis est copié sur le canvas 2D de l'aperçu.
 */
import type { IsfParamValue } from "../types/timeline";
import { parseIsfHeader, type IsfHeader } from "./isfLibrary";

interface CompiledProgram {
  key: string;
  program: WebGLProgram;
  uniforms: Map<string, WebGLUniformLocation | null>;
}

interface RenderTarget {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  width: number;
  height: number;
}

let glCanvas: HTMLCanvasElement | null = null;
let gl: WebGL2RenderingContext | null = null;
let glUnavailable = false;
let quadBuffer: WebGLBuffer | null = null;
let inputTexture: WebGLTexture | null = null;
let copyProgram: WebGLProgram | null = null;
let copyTextureLoc: WebGLUniformLocation | null = null;

const programs = new Map<string, CompiledProgram | null>();
const targets = new Map<string, RenderTarget>();

function hashString(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) | 0;
  }
  return `${input.length}:${hash}`;
}

function ensureGl(width: number, height: number): WebGL2RenderingContext | null {
  if (glUnavailable) return null;
  if (!gl) {
    glCanvas = document.createElement("canvas");
    const ctx =
      glCanvas.getContext("webgl2", {
        alpha: true,
        premultipliedAlpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: true,
      }) || null;
    if (!ctx) {
      glUnavailable = true;
      return null;
    }
    gl = ctx;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);

    quadBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, -1, 4, 4, -1]),
      gl.STATIC_DRAW
    );
  }

  if (glCanvas!.width !== width || glCanvas!.height !== height) {
    glCanvas!.width = width;
    glCanvas!.height = height;
  }
  return gl;
}

function compileShader(
  context: WebGL2RenderingContext,
  type: number,
  source: string,
  label: string
): WebGLShader | null {
  const shader = context.createShader(type);
  if (!shader) return null;
  context.shaderSource(shader, source);
  context.compileShader(shader);
  if (!context.getShaderParameter(shader, context.COMPILE_STATUS)) {
    console.warn(
      `[ISF] compilation ${label} échouée :`,
      context.getShaderInfoLog(shader)?.slice(0, 400)
    );
    context.deleteShader(shader);
    return null;
  }
  return shader;
}

function inputUniformDecls(
  header: IsfHeader,
  includeSamplers: boolean
): string[] {
  const decls: string[] = [];
  const declared = new Set<string>();

  const add = (name: string, decl: string) => {
    if (declared.has(name)) return;
    declared.add(name);
    decls.push(decl);
  };

  for (const input of header.INPUTS ?? []) {
    const name = input.NAME;
    switch (input.TYPE) {
      case "image":
        if (includeSamplers) add(name, `uniform sampler2D ${name};`);
        break;
      case "bool":
      case "event":
        add(name, `uniform bool ${name};`);
        break;
      case "color":
        add(name, `uniform vec4 ${name};`);
        break;
      case "point2D":
        add(name, `uniform vec2 ${name};`);
        break;
      case "long":
        add(name, `uniform int ${name};`);
        break;
      case "audio":
      case "audioFFT":
        add(name, `uniform float ${name};`);
        break;
      default:
        add(name, `uniform float ${name};`);
    }
  }

  if (includeSamplers) {
    for (const pass of header.PASSES ?? []) {
      if (pass.TARGET) add(pass.TARGET, `uniform sampler2D ${pass.TARGET};`);
    }
    add("inputImage", "uniform sampler2D inputImage;");
  }

  return decls;
}

function stripHeader(source: string): string {
  const end = source.indexOf("*/");
  return end === -1 ? source : source.slice(end + 2);
}

/**
 * Correctifs de compatibilité ciblés pour les rares shaders ISF qui reposent
 * sur des conversions implicites tolérées par GLSL desktop mais refusées par
 * GLSL ES 3.00.
 */
const SOURCE_PATCHES: Record<string, [RegExp, string][]> = {
  "Tiny Date Time Overlay": [
    [/\bcharsFor4Digit\(int\(year\)/g, "charsFor4Digit(float(year)"],
    // `glyphSize` est comparé à des vec2 : entiers signés refusés par ES 3.00.
    [/\bivec2\s+glyphSize\s*=\s*ivec2\(8,\s*16\);/g, "vec2 glyphSize = vec2(8.0, 16.0);"],
  ],
};

function applySourcePatches(body: string, name?: string): string {
  const patches = name ? SOURCE_PATCHES[name] : undefined;
  if (!patches) return body;
  return patches.reduce((acc, [pattern, replacement]) => acc.replace(pattern, replacement), body);
}

/**
 * Ajustements de compatibilité GLSL ES 3.00 : certains shaders ISF redéfinissent
 * des fonctions intégrées (`sign`) ou utilisent des alias historiques, ce qui
 * était toléré en ES 1.00 mais refusé par les compilateurs stricts.
 */
function preprocessBody(body: string, header: IsfHeader): string {
  let out = body;

  // GLSL ES 3.00 refuse les mélanges int/uint implicites utilisés par
  // certains shaders ISF : on repasse ces types en entiers signés.
  out = out.replace(/\buvec([234])\b/g, "ivec$1").replace(/\buint\b/g, "int");

  // Redéfinition de fonctions intégrées (`sign`) : renommage local.
  if (/\b(?:float|vec2|vec3|vec4|bool|int)\s+sign\s*\(/.test(out)) {
    out = out.replace(/\bsign\s*\(/g, "isf_sign(");
  }

  // Comparaison d'une entrée float avec un littéral entier (`x > 0`).
  for (const input of header.INPUTS ?? []) {
    if (input.TYPE !== "float" || !/^[A-Za-z_]\w*$/.test(input.NAME)) continue;
    const re = new RegExp(
      `\\b${input.NAME}(\\s*)([<>]=?)(\\s*)(-?\\d+)(?![\\d.eE])`,
      "g"
    );
    out = out.replace(re, `${input.NAME}$1$2$3$4.0`);
  }

  return hoistGlobalInitializers(out, header);
}

/**
 * Déplace les initialisations globales qui dépendent d'un uniform dans
 * `isfMain` : GLSL ES 3.00 n'autorise que des expressions constantes au
 * niveau global (ex. `float divisions = 1.0 / sizeSpread;`).
 */
function hoistGlobalInitializers(body: string, header: IsfHeader): string {
  const uniforms = (header.INPUTS ?? [])
    .filter((input) => input.TYPE !== "image")
    .map((input) => input.NAME)
    .filter((name) => /^[A-Za-z_]\w*$/.test(name));
  if (uniforms.length === 0) return body;

  const lines = body.split("\n");
  const assignments: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const match = /^(float|int|bool|vec2|vec3|vec4)\s+([A-Za-z_]\w*)\s*=\s*([^;]+);\s*$/.exec(
      line
    );
    if (!match) continue;
    const rhs = match[3];
    const usesUniform = uniforms.some((name) =>
      new RegExp(`\\b${name}\\b`).test(rhs)
    );
    if (!usesUniform) continue;
    lines[i] = `${match[1]} ${match[2]};`;
    assignments.push(`${match[2]} = ${rhs};`);
  }

  if (assignments.length === 0) return body;

  const hoisted = lines.join("\n");
  const entry = hoisted.indexOf("void isfMain()");
  if (entry === -1) return body;
  const brace = hoisted.indexOf("{", entry);
  if (brace === -1) return body;

  return [
    hoisted.slice(0, brace + 1),
    assignments.map((line) => `  ${line}`).join("\n"),
    hoisted.slice(brace + 1),
  ].join("\n");
}

function renameMain(body: string): string {
  return body.replace(/\bvoid\s+main\s*\(\s*(?:void)?\s*\)/, "void isfMain()");
}

function buildFragmentSource(source: string, header: IsfHeader, name?: string): string {
  const body = applySourcePatches(
    preprocessBody(
      renameMain(stripHeader(source)).replace(/\bgl_FragColor\b/g, "isf_outColor"),
      header
    ),
    name
  );

  return [
    "#version 300 es",
    "precision highp float;",
    "precision highp int;",
    "uniform vec2 RENDERSIZE;",
    "uniform float TIME;",
    "uniform float TIMEDELTA;",
    "uniform int FRAMEINDEX;",
    "uniform int PASSINDEX;",
    "uniform vec4 DATE;",
    ...inputUniformDecls(header, true),
    "in vec2 isf_FragNormCoord;",
    "out vec4 isf_outColor;",
    "#define vv_FragNormCoord isf_FragNormCoord",
    "#define IMG_SIZE(t) RENDERSIZE",
    "#define IMG_THIS_PIXEL(t) texture(t, isf_FragNormCoord)",
    "#define IMG_THIS_NORM_PIXEL(t) texture(t, isf_FragNormCoord)",
    "#define IMG_NORM_PIXEL(t, uv) texture(t, (uv))",
    "#define IMG_PIXEL(t, px) texture(t, (px) / RENDERSIZE)",
    "#define _inputImage_imgRect vec4(0.0, 0.0, RENDERSIZE.x, RENDERSIZE.y)",
    body,
    "void main() { isfMain(); }",
  ].join("\n");
}

function buildDefaultVertexSource(): string {
  return [
    "#version 300 es",
    "precision highp float;",
    "in vec2 a_position;",
    "out vec2 isf_FragNormCoord;",
    "void main() {",
    "  isf_FragNormCoord = a_position * 0.5 + 0.5;",
    "  gl_Position = vec4(a_position, 0.0, 1.0);",
    "}",
  ].join("\n");
}

function buildCustomVertexSource(vertexSource: string, header: IsfHeader): string {
  const body = stripHeader(vertexSource);
  return [
    "#version 300 es",
    "precision highp float;",
    "uniform vec2 RENDERSIZE;",
    "uniform float TIME;",
    "uniform float TIMEDELTA;",
    "uniform int FRAMEINDEX;",
    "uniform int PASSINDEX;",
    ...inputUniformDecls(header, false),
    "in vec2 a_position;",
    "out vec2 isf_FragNormCoord;",
    "#define vv_FragNormCoord isf_FragNormCoord",
    "uniform vec4 DATE;",
    "void isf_vertShaderInit() {",
    "  isf_FragNormCoord = a_position * 0.5 + 0.5;",
    "  gl_Position = vec4(a_position, 0.0, 1.0);",
    "}",
    body,
  ].join("\n");
}

function getProgram(
  context: WebGL2RenderingContext,
  source: string,
  vertexSource: string | undefined,
  header: IsfHeader,
  name?: string
): CompiledProgram | null {
  const fragmentSource = buildFragmentSource(source, header, name);
  const vertSource = vertexSource
    ? buildCustomVertexSource(vertexSource, header)
    : buildDefaultVertexSource();
  const key = hashString(`${fragmentSource}\u0000${vertSource}`);

  const cached = programs.get(key);
  if (cached !== undefined) return cached;

  const fragment = compileShader(context, context.FRAGMENT_SHADER, fragmentSource, "fragment");
  const vertex = compileShader(context, context.VERTEX_SHADER, vertSource, "vertex");
  if (!fragment || !vertex) {
    if (fragment) context.deleteShader(fragment);
    if (vertex) context.deleteShader(vertex);
    programs.set(key, null);
    return null;
  }

  const program = context.createProgram();
  if (!program) {
    programs.set(key, null);
    return null;
  }
  context.attachShader(program, vertex);
  context.attachShader(program, fragment);
  context.linkProgram(program);
  context.deleteShader(vertex);
  context.deleteShader(fragment);

  if (!context.getProgramParameter(program, context.LINK_STATUS)) {
    console.warn(
      "[ISF] échec de liaison :",
      context.getProgramInfoLog(program)?.slice(0, 400)
    );
    context.deleteProgram(program);
    programs.set(key, null);
    return null;
  }

  const compiled: CompiledProgram = {
    key,
    program,
    uniforms: new Map(),
  };
  programs.set(key, compiled);
  return compiled;
}

function uniformLoc(
  context: WebGL2RenderingContext,
  compiled: CompiledProgram,
  name: string
): WebGLUniformLocation | null {
  if (compiled.uniforms.has(name)) return compiled.uniforms.get(name) ?? null;
  const loc = context.getUniformLocation(compiled.program, name);
  compiled.uniforms.set(name, loc);
  return loc;
}

function ensureInputTexture(context: WebGL2RenderingContext): WebGLTexture | null {
  if (!inputTexture) {
    inputTexture = context.createTexture();
    if (!inputTexture) return null;
    context.bindTexture(context.TEXTURE_2D, inputTexture);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.LINEAR);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, context.LINEAR);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_S, context.CLAMP_TO_EDGE);
    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_T, context.CLAMP_TO_EDGE);
  }
  return inputTexture;
}

function uploadInput(
  context: WebGL2RenderingContext,
  canvas: HTMLCanvasElement
): boolean {
  const texture = ensureInputTexture(context);
  if (!texture) return false;
  context.bindTexture(context.TEXTURE_2D, texture);
  context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, true);
  context.texImage2D(
    context.TEXTURE_2D,
    0,
    context.RGBA,
    context.RGBA,
    context.UNSIGNED_BYTE,
    canvas
  );
  return true;
}

function ensureTarget(
  context: WebGL2RenderingContext,
  name: string,
  width: number,
  height: number
): RenderTarget | null {
  const existing = targets.get(name);
  if (existing && existing.width === width && existing.height === height) {
    return existing;
  }
  if (existing) {
    context.deleteFramebuffer(existing.framebuffer);
    context.deleteTexture(existing.texture);
  }

  const texture = context.createTexture();
  const framebuffer = context.createFramebuffer();
  if (!texture || !framebuffer) return null;

  context.bindTexture(context.TEXTURE_2D, texture);
  context.texImage2D(
    context.TEXTURE_2D,
    0,
    context.RGBA,
    width,
    height,
    0,
    context.RGBA,
    context.UNSIGNED_BYTE,
    null
  );
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.LINEAR);
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, context.LINEAR);
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_S, context.CLAMP_TO_EDGE);
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_T, context.CLAMP_TO_EDGE);

  context.bindFramebuffer(context.FRAMEBUFFER, framebuffer);
  context.framebufferTexture2D(
    context.FRAMEBUFFER,
    context.COLOR_ATTACHMENT0,
    context.TEXTURE_2D,
    texture,
    0
  );
  const status = context.checkFramebufferStatus(context.FRAMEBUFFER);
  context.bindFramebuffer(context.FRAMEBUFFER, null);
  if (status !== context.FRAMEBUFFER_COMPLETE) {
    context.deleteFramebuffer(framebuffer);
    context.deleteTexture(texture);
    return null;
  }

  const target: RenderTarget = { texture, framebuffer, width, height };
  targets.set(name, target);
  return target;
}

function resolvePassSize(
  value: number | string | undefined,
  fallback: number,
  renderSize: number
): number {
  if (typeof value === "number" && value > 0) return Math.round(value);
  if (typeof value === "string") {
    if (value.includes("$WIDTH") || value.includes("$HEIGHT")) {
      return fallback;
    }
    const numeric = Number.parseFloat(value);
    if (Number.isFinite(numeric) && numeric > 0) return Math.round(numeric);
    if (value.includes("/2")) return Math.round(renderSize / 2);
    if (value.includes("/4")) return Math.round(renderSize / 4);
  }
  return fallback;
}

function setParamUniform(
  context: WebGL2RenderingContext,
  compiled: CompiledProgram,
  name: string,
  type: string,
  value: IsfParamValue | undefined
) {
  const loc = uniformLoc(context, compiled, name);
  if (!loc) return;
  switch (type) {
    case "bool":
    case "event":
      context.uniform1i(loc, value ? 1 : 0);
      break;
    case "color": {
      const rgba = Array.isArray(value) ? value : [1, 1, 1, 1];
      context.uniform4f(loc, rgba[0] ?? 1, rgba[1] ?? 1, rgba[2] ?? 1, rgba[3] ?? 1);
      break;
    }
    case "point2D": {
      const xy = Array.isArray(value) ? value : [0.5, 0.5];
      context.uniform2f(loc, xy[0] ?? 0.5, xy[1] ?? 0.5);
      break;
    }
    case "long":
      context.uniform1i(loc, Math.round(Number(value) || 0));
      break;
    default:
      context.uniform1f(loc, Number(value) || 0);
  }
}

// Programme de copie (cible finale -> canvas).
function ensureCopyProgram(context: WebGL2RenderingContext): boolean {
  if (copyProgram) return true;
  const vert = compileShader(
    context,
    context.VERTEX_SHADER,
    [
      "#version 300 es",
      "in vec2 a_position;",
      "out vec2 v_uv;",
      "void main() { v_uv = a_position * 0.5 + 0.5; gl_Position = vec4(a_position, 0.0, 1.0); }",
    ].join("\n"),
    "copy vertex"
  );
  const frag = compileShader(
    context,
    context.FRAGMENT_SHADER,
    [
      "#version 300 es",
      "precision highp float;",
      "in vec2 v_uv;",
      "uniform sampler2D u_texture;",
      "out vec4 outColor;",
      "void main() { outColor = texture(u_texture, v_uv); }",
    ].join("\n"),
    "copy fragment"
  );
  if (!vert || !frag) return false;
  const program = context.createProgram();
  if (!program) return false;
  context.attachShader(program, vert);
  context.attachShader(program, frag);
  context.linkProgram(program);
  context.deleteShader(vert);
  context.deleteShader(frag);
  if (!context.getProgramParameter(program, context.LINK_STATUS)) {
    context.deleteProgram(program);
    return false;
  }
  copyProgram = program;
  copyTextureLoc = context.getUniformLocation(program, "u_texture");
  return true;
}

function bindQuad(context: WebGL2RenderingContext, program: WebGLProgram) {
  const loc = context.getAttribLocation(program, "a_position");
  context.bindBuffer(context.ARRAY_BUFFER, quadBuffer);
  if (loc >= 0) {
    context.enableVertexAttribArray(loc);
    context.vertexAttribPointer(loc, 2, context.FLOAT, false, 0, 0);
  }
}

function drawQuad(context: WebGL2RenderingContext) {
  context.drawArrays(context.TRIANGLES, 0, 3);
}

export interface IsfRenderOptions {
  /** Nom du shader (sert aux correctifs de compatibilité ciblés). */
  name?: string;
  /** Code source complet du shader .fs. */
  source: string;
  /** Vertex shader compagnon (.vs), si présent. */
  vertexSource?: string | null;
  params: Record<string, IsfParamValue>;
  input: HTMLCanvasElement;
  width: number;
  height: number;
  /** Temps relatif au clip, en secondes. */
  timeSec: number;
  frameIndex?: number;
  /** Canvas 2D de l'aperçu (optionnel, pour debug). */
  target?: CanvasRenderingContext2D;
}

/**
 * Rend une frame ISF. Renvoie le canvas WebGL si le rendu a réussi, sinon null
 * (l'appelant retombe alors sur les effets classiques).
 */
export function renderIsfFrame(options: IsfRenderOptions): HTMLCanvasElement | null {
  const { source, vertexSource, params, input, width, height, timeSec } = options;

  const header = parseIsfHeader(source);
  if (!header) return null;

  const context = ensureGl(width, height);
  if (!context || !glCanvas) return null;

  const compiled = getProgram(context, source, vertexSource ?? undefined, header, options.name);
  if (!compiled) return null;

  if (!uploadInput(context, input)) return null;

  const passes = header.PASSES && header.PASSES.length > 0 ? header.PASSES : [{}];
  const usedTargets = new Set<string>();
  let lastTarget: string | null = null;

  for (let passIndex = 0; passIndex < passes.length; passIndex++) {
    const pass = passes[passIndex];
    const targetName = pass.TARGET || null;
    const passWidth = resolvePassSize(pass.WIDTH, width, width);
    const passHeight = resolvePassSize(pass.HEIGHT, height, height);

    let framebuffer: WebGLFramebuffer | null = null;
    let target: RenderTarget | null = null;
    if (targetName) {
      target = ensureTarget(context, targetName, passWidth, passHeight);
      if (!target) return null;
      framebuffer = target.framebuffer;
    }

    context.bindFramebuffer(context.FRAMEBUFFER, framebuffer);
    context.viewport(0, 0, passWidth, passHeight);
    if (!pass.PERSISTENT || !usedTargets.has(targetName ?? "")) {
      context.clearColor(0, 0, 0, 0);
      context.clear(context.COLOR_BUFFER_BIT);
    }

    context.useProgram(compiled.program);
    bindQuad(context, compiled.program);

    const setCommon = (name: string, type: string, value: IsfParamValue | undefined) =>
      setParamUniform(context, compiled, name, type, value);

    const loc = (name: string) => uniformLoc(context, compiled, name);
    const renderSizeLoc = loc("RENDERSIZE");
    if (renderSizeLoc) context.uniform2f(renderSizeLoc, passWidth, passHeight);
    const timeLoc = loc("TIME");
    if (timeLoc) context.uniform1f(timeLoc, timeSec);
    const deltaLoc = loc("TIMEDELTA");
    if (deltaLoc) context.uniform1f(deltaLoc, 0);
    const frameLoc = loc("FRAMEINDEX");
    if (frameLoc) context.uniform1i(frameLoc, options.frameIndex ?? 0);
    const passLoc = loc("PASSINDEX");
    if (passLoc) context.uniform1i(passLoc, passIndex);
    const dateLoc = loc("DATE");
    if (dateLoc) {
      const now = new Date();
      const secondsOfDay =
        now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
      context.uniform4f(
        dateLoc,
        now.getFullYear(),
        now.getMonth() + 1,
        now.getDate(),
        secondsOfDay
      );
    }

    // Entrée principale + entrées image secondaires : même texture.
    let unit = 0;
    context.activeTexture(context.TEXTURE0 + unit);
    context.bindTexture(context.TEXTURE_2D, inputTexture);
    for (const inputDef of header.INPUTS ?? []) {
      if (inputDef.TYPE !== "image") continue;
      const imageLoc = loc(inputDef.NAME);
      if (imageLoc) context.uniform1i(imageLoc, unit);
      unit++;
    }
    const mainLoc = loc("inputImage");
    if (mainLoc) context.uniform1i(mainLoc, 0);

    // Cibles de passes disponibles comme textures.
    for (const passDef of passes) {
      const name = passDef.TARGET;
      if (!name) continue;
      const targetLoc = loc(name);
      if (!targetLoc) continue;
      let sourceTarget = targets.get(name);
      if (!sourceTarget) {
        sourceTarget = ensureTarget(context, name, passWidth, passHeight) ?? undefined;
      }
      if (!sourceTarget) continue;
      context.activeTexture(context.TEXTURE0 + unit);
      context.bindTexture(context.TEXTURE_2D, sourceTarget.texture);
      context.uniform1i(targetLoc, unit);
      unit++;
    }

    for (const inputDef of header.INPUTS ?? []) {
      if (inputDef.TYPE === "image") continue;
      const value =
        params[inputDef.NAME] !== undefined
          ? params[inputDef.NAME]
          : inputDef.DEFAULT;
      setCommon(inputDef.NAME, inputDef.TYPE, value);
    }

    drawQuad(context);

    if (targetName) {
      lastTarget = targetName;
      usedTargets.add(targetName);
    } else {
      lastTarget = null;
    }
  }

  // La dernière passe a écrit dans une cible : on la copie sur le canvas.
  if (lastTarget) {
    const target = targets.get(lastTarget);
    if (!target || !ensureCopyProgram(context)) return null;
    context.bindFramebuffer(context.FRAMEBUFFER, null);
    context.viewport(0, 0, width, height);
    context.clearColor(0, 0, 0, 0);
    context.clear(context.COLOR_BUFFER_BIT);
    context.useProgram(copyProgram!);
    bindQuad(context, copyProgram!);
    context.activeTexture(context.TEXTURE0);
    context.bindTexture(context.TEXTURE_2D, target.texture);
    if (copyTextureLoc) context.uniform1i(copyTextureLoc, 0);
    drawQuad(context);
  }

  context.bindFramebuffer(context.FRAMEBUFFER, null);

  if (options.target) {
    options.target.drawImage(glCanvas, 0, 0, width, height);
  }

  return glCanvas;
}

/** Purge les ressources GPU (appelé quand la timeline est fermée). */
export function disposeIsfRenderer() {
  const context = gl;
  if (!context) return;
  for (const target of targets.values()) {
    context.deleteFramebuffer(target.framebuffer);
    context.deleteTexture(target.texture);
  }
  targets.clear();
  for (const compiled of programs.values()) {
    if (compiled) context.deleteProgram(compiled.program);
  }
  programs.clear();
  if (inputTexture) context.deleteTexture(inputTexture);
  inputTexture = null;
  if (quadBuffer) context.deleteBuffer(quadBuffer);
  quadBuffer = null;
  if (copyProgram) context.deleteProgram(copyProgram);
  copyProgram = null;
}

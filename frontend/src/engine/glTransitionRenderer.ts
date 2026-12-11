import createTransition from "gl-transition";
import { findGlTransition } from "./glTransitions";

type TransitionRenderer = ReturnType<typeof createTransition>;
type TransitionDrawParams = Parameters<TransitionRenderer["draw"]>[5];

interface GlTextureLike {
  bind: (unit: number) => number;
  shape: [number, number];
}

/** Texture WebGL alimentée par un canvas 2D (image déjà cadrée/effetée). */
class CanvasTexture implements GlTextureLike {
  shape: [number, number];
  private readonly texture: WebGLTexture;

  constructor(private readonly gl: WebGLRenderingContext, canvas: HTMLCanvasElement) {
    const texture = gl.createTexture();
    if (!texture) throw new Error("Impossible de créer une texture WebGL");
    this.texture = texture;
    this.shape = [canvas.width, canvas.height];

    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.upload(canvas);
  }

  private upload(canvas: HTMLCanvasElement) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      canvas
    );
    this.shape = [canvas.width, canvas.height];
  }

  update(canvas: HTMLCanvasElement) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    this.upload(canvas);
  }

  bind(unit: number): number {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.texture);
    return unit;
  }
}

let glCanvas: HTMLCanvasElement | null = null;
let gl: WebGLRenderingContext | null = null;
let glUnavailable = false;
let fromTexture: CanvasTexture | null = null;
let toTexture: CanvasTexture | null = null;
let bufferWidth = 0;
let bufferHeight = 0;

const programs = new Map<string, TransitionRenderer>();
const failedShaders = new Set<string>();

function ensureGl(width: number, height: number): WebGLRenderingContext | null {
  if (glUnavailable) return null;
  if (!glCanvas) {
    glCanvas = document.createElement("canvas");
    gl =
      (glCanvas.getContext("webgl", {
        alpha: true,
        premultipliedAlpha: false,
        antialias: true,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
      }) as WebGLRenderingContext | null) ??
      (glCanvas.getContext("experimental-webgl") as WebGLRenderingContext | null);
    if (!gl) {
      glUnavailable = true;
      return null;
    }

    // Les shaders gl-transitions utilisent l'origine en bas à gauche.
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

    // Grand triangle plein écran requis par gl-transition.
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, -1, 4, 4, -1]),
      gl.STATIC_DRAW
    );
  }

  if (!gl) return null;

  if (glCanvas.width !== width || glCanvas.height !== height) {
    glCanvas.width = width;
    glCanvas.height = height;
    bufferWidth = width;
    bufferHeight = height;
    gl.viewport(0, 0, width, height);
  } else if (bufferWidth !== width || bufferHeight !== height) {
    bufferWidth = width;
    bufferHeight = height;
    gl.viewport(0, 0, width, height);
  }

  return gl;
}

function getProgram(name: string): TransitionRenderer | null {
  const cached = programs.get(name);
  if (cached) return cached;
  if (failedShaders.has(name)) return null;

  const meta = findGlTransition(name);
  const context = gl;
  if (!meta || !context) return null;

  try {
    const program = createTransition(context, meta, { resizeMode: "stretch" });
    programs.set(meta.name, program);
    return program;
  } catch (err) {
    console.warn(`[gl-transitions] shader "${name}" indisponible`, err);
    failedShaders.add(name);
    failedShaders.add(meta.name);
    return null;
  }
}

export interface GlTransitionFrameOptions {
  /** Nom gl-transitions (ex. "CrossWarp"). */
  kind: string;
  /** Image de départ déjà composée. */
  from: HTMLCanvasElement;
  /** Image d'arrivée déjà composée. */
  to: HTMLCanvasElement;
  progress: number;
  width: number;
  height: number;
  /** Canvas 2D de destination (la frame GL y est copiée). */
  target: CanvasRenderingContext2D;
}

/**
 * Rend une frame de transition GPU et la copie sur le canvas 2D de prévisualisation.
 * Renvoie false si la transition n'existe pas / ne compile pas, afin que
 * l'appelant retombe sur le rendu classique.
 */
export function renderGlTransitionFrame(options: GlTransitionFrameOptions): boolean {
  const { kind, from, to, progress, width, height, target } = options;

  const context = ensureGl(width, height);
  if (!context) return false;

  const meta = findGlTransition(kind);
  if (!meta) return false;

  const program = getProgram(meta.name);
  if (!program) return false;

  try {
    if (!fromTexture) fromTexture = new CanvasTexture(context, from);
    else fromTexture.update(from);

    if (!toTexture) toTexture = new CanvasTexture(context, to);
    else toTexture.update(to);

    context.clearColor(0, 0, 0, 0);
    context.clear(context.COLOR_BUFFER_BIT);

    const p = Math.max(0, Math.min(1, progress));
    program.draw(
      p,
      fromTexture,
      toTexture,
      width,
      height,
      meta.defaultParams as TransitionDrawParams
    );

    if (glCanvas) target.drawImage(glCanvas, 0, 0, width, height);
    return true;
  } catch (err) {
    console.warn(`[gl-transitions] rendu "${kind}" impossible`, err);
    return false;
  }
}

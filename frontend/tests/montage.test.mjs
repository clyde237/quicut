import assert from "node:assert/strict";
import { test } from "node:test";
import { build, resolveConfig } from "vite";
import glTransitions from "gl-transitions";

// Use the same TS bundler as the editor, without writing files or listening on a port.
const output = await build({
  configFile: false, logLevel: "silent",
  build: { write: false, minify: false, lib: { entry: "src/agent/montage.ts", formats: ["es"] } },
});
const [{output:[chunk]}] = output;
const { buildMontage, availableMedia, describeProject } =
  await import("data:text/javascript;base64," + Buffer.from(chunk.code).toString("base64"));
const catalog = glTransitions.map((t) => t.name);
const media = ["video", "image", "audio"].map((mediaType, i) => ({
  id: "m" + i,
  mediaType,
  durationMs: i === 1 ? 0 : 9000,
  name: "media " + i,
  filePath: "private/file",
  createdAt: "2026-01-0" + (3 - i),
}));
const original = {
  version: 1,
  fps: 30,
  defaultRatio: "16:9",
  backgroundColor: "#000000",
  tracks: ["mainVideo", "audio"].map((kind) => ({
    id: kind,
    kind,
    clips: [],
    transitions: [],
    muted: false,
    locked: false,
  })),
};
const a = {
  op: "media",
  mediaId: "m0",
  ref: "opening",
  sourceStartMs: 1000,
  durationMs: 3000,
  speed: 2,
  filter: "sepia",
};
const b = { op: "media", mediaId: "m1", ref: "end", kenBurns: "zoom_in", durationMs: 3000 };
const title = {
  op: "text",
  content: "Voyage",
  startMs: 0,
  durationMs: 2000,
  preset: "title-clean",
  animationIn: "slide_up",
};
const transition = { op: "transition", from: "opening", to: "end", kind: "crosswarp", durationMs: 500 };
const apply = (actions, source = original) => buildMontage(source, media, actions, catalog).timeline;

test("assemble les extraits, la musique, deux textes superposés et la transition", () => {
  const timeline = apply([
    a,
    b,
    transition,
    title,
    { ...title, preset: "subtitle-classic", content: "Jour 1", startMs: 1000 },
    { op: "media", mediaId: "m2", durationMs: 6000, volume: 0.2, fadeOutMs: 600 },
  ]);
  const main = timeline.tracks[0];
  assert.equal(main.clips[0].sourceEndMs, 7000);
  assert.equal(main.clips[0].effects.filterPreset, "sepia");
  assert.equal(main.clips[1].startMs, 3000);
  assert.equal(main.clips[1].effects.kenBurns, "zoom_in");
  assert.equal(main.transitions[0].fromClipId, main.clips[0].id);
  assert.equal(main.transitions[0].toClipId, main.clips[1].id);
  assert.equal(main.transitions[0].kind, "CrossWarp");
  const texts = timeline.tracks.filter((t) => t.kind === "text");
  assert.equal(texts.length, 2);
  assert.equal(texts[0].clips[0].text.animationIn, "slide_up");
  assert.equal(texts[1].clips[0].transform.y, 0.84);
  assert.equal(timeline.tracks.find((t) => t.kind === "audio").clips[0].audio.volume, 0.2);
  assert.equal(original.tracks[0].clips.length, 0);
});

test("une demande de suivi modifie un clip sans en créer un deuxième", () => {
  const source = apply([a]);
  const next = apply(
    [{ op: "style", clipId: source.tracks[0].clips[0].id, filter: "grayscale" }],
    source,
  );
  assert.equal(next.tracks[0].clips.length, 1);
  assert.equal(next.tracks[0].clips[0].effects.filterPreset, "grayscale");
  assert.equal(source.tracks[0].clips[0].effects.filterPreset, "sepia");
});

test("pas d’écriture partielle en cas de référence, durée, option ou transition invalide", () => {
  for (const bad of [
    { ...a, mediaId: "inconnu" },
    { ...a, durationMs: 8000 },
    { ...a, ref: "c", startMs: 20 },
    { ...a, ref: "c", speed: 0 },
    { ...transition, kind: "invented" },
    { ...transition, durationMs: 2000 },
    { ...transition, to: "opening" },
    { ...title, preset: "missing" },
    { ...title, color: "red" },
    { ...title, content: " " },
    { ...a, shader: "code" },
    { op: "delete" },
    { op: "style", clipId: "end", volume: 1 },
    null,
  ]) {
    const before = structuredClone(original);
    assert.throws(() => apply([a, b, bad]), /Action 3/);
    assert.deepEqual(original, before);
  }
  assert.throws(() => apply(Array(151).fill(title)), /150/);
});

test("refuse les pistes verrouillées, les médias manquants et les transitions sur un trou", () => {
  const locked = apply([a]);
  locked.tracks[0].locked = true;
  assert.throws(() => apply([b], locked), /verrouillée/);
  assert.throws(
    () => apply([{ op: "style", clipId: locked.tracks[0].clips[0].id, filter: "sepia" }], locked),
    /verrouillée/,
  );
  assert.throws(() => apply([a, { ...b, startMs: 3020 }, transition]), /contigus/);
  assert.throws(() => buildMontage(original, [{ ...media[0], missing: true }], [a], catalog), /absent/);
});

test("le contexte est chronologique, sans chemins, formes d’onde, ni sources des shaders", () => {
  const source = apply([a]);
  source.tracks[0].clips[0].effects.isf = { name: "Film", source: "private/shader", params: {} };
  const context = describeProject("test", source, media, 0, catalog);
  assert.deepEqual(
    context.media.map((m) => m.id),
    ["m2", "m1", "m0"],
  );
  assert.ok(!JSON.stringify(context).includes("private/"));
  assert.deepEqual(
    availableMedia(media),
    availableMedia(media.map((m) => ({ ...m, proxyPath: "private/video", waveformJson: "[]" }))),
  );
});

test("le proxy garde le port local de l’éditeur pour la connexion ChatGPT", async () => {
  const config = await resolveConfig({ logLevel: "silent" }, "serve");
  for (const { proxy } of [config.server, config.preview]) {
    for (const path of ["/api/assistant/login", "/api/assistant/status", "/api/assistant/chat"]) {
      const match = Object.keys(proxy).find((prefix) => path.startsWith(prefix));
      assert.ok(match, path);
      assert.equal(proxy[match].target, "http://127.0.0.1:8080");
      assert.equal(proxy[match].changeOrigin, false, path);
    }
  }
});

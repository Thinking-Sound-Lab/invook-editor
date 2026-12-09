// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import {
  ALL_FORMATS,
  AudioSample,
  AudioSampleSink,
  AudioSampleSource,
  BufferTarget,
  Input,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  UrlSource,
  VideoSample,
  VideoSampleSink,
  VideoSampleSource,
  canEncodeAudio,
  canEncodeVideo,
  type AudioCodec,
} from "mediabunny";
import {
  momentIn,
  renderPlan,
  splitShift,
  zoomAt,
  type Framing,
  type LayerTrack,
  type PlayedSpan,
  type ShownSound,
} from "@invook/schema/layer-math";
import { captionFonts, drawOverlays, loadCaptionFonts } from "./caption-draw";
import { PictureCache } from "./sound-player";
import { MotionRunner } from "./motion-runner";
import {
  EDGE_FADE_SECONDS,
  SoundMixer,
  exportDimensions,
  exportFps,
  joinSides,
  planExport,
  shapeEnds,
  stretchSound,
  textureCoordinate,
  type ExportClip,
  type ExportSize,
  type Levels,
} from "./export-plan";

/**
 * Export the cut on this device. The browser's video decoder and encoder
 * (WebCodecs) use the hardware where there is some, and WebGL2 turns, scales
 * and letterboxes each frame on the GPU. Zooms move the frame in the same
 * pass, and the layers are drawn over it with the preview's own code (ADR 0045).
 * The finished mp4 stays in memory for the person to download; nothing is uploaded.
 */

export type ExportSource = {
  readonly id: string;
  /** A link that supports byte ranges, so only the parts the cut uses are read. */
  readonly url: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly fps: number | null;
};

export type ExportedFile = {
  readonly blob: Blob;
  readonly durationSeconds: number;
  readonly width: number;
  readonly height: number;
};

/** This browser cannot export here; the server should render instead. */
export class BrowserExportUnavailable extends Error {
  override readonly name = "BrowserExportUnavailable";
}

const CHANNELS = 2;

type OpenSource = {
  readonly input: Input;
  /** The upright picture size, after the file's rotation: 2160x3840 for a phone's portrait 4K. */
  readonly displayWidth: number;
  readonly displayHeight: number;
  readonly video: VideoSampleSink;
  readonly audio: AudioSampleSink | null;
  /** The file's first timestamp: source time 0 in the editor. */
  readonly offset: number;
};

export async function exportInBrowser(options: {
  readonly sources: readonly ExportSource[];
  readonly clips: readonly ExportClip[];
  readonly size: ExportSize;
  /** Layer tracks over the cut (ADR 0046), pinned to source time. */
  readonly tracks?: readonly LayerTrack[];
  /** Links to the pictures and sound files that image and audio items use, by asset id. */
  readonly media?: readonly { readonly assetId: string; readonly url: string }[];
  /** Each source's sound level, so the joins overlap over the quiet sound beside each cut. */
  readonly levels?: Readonly<Record<string, Levels | null>>;
  readonly onProgress: (fraction: number) => void;
  /** A motion item stopped (its code failed or hung); the export goes on without it. */
  readonly onWarning?: (message: string) => void;
  readonly signal?: AbortSignal;
}): Promise<ExportedFile> {
  if (typeof VideoEncoder === "undefined" || typeof VideoDecoder === "undefined") {
    throw new BrowserExportUnavailable("This browser has no video encoder.");
  }
  const lead = options.sources.find((source) => source.id === options.clips[0]?.sourceId);
  if (!lead) {
    throw new Error("There is nothing on the timeline to export.");
  }
  const fps = exportFps(lead.fps);
  const pieces = planExport(options.clips, fps);
  const totalFrames = pieces.reduce((total, piece) => total + piece.frames, 0);
  const sides = joinSides(pieces, (sourceId) => options.levels?.[sourceId] ?? null);
  if (totalFrames === 0) {
    throw new Error("Every piece is shorter than one frame, so there is nothing to export.");
  }
  // Layers land where the frame grid puts each clip, as drawn.
  const played: PlayedSpan[] = pieces.map((piece) => ({
    sourceId: piece.sourceId,
    in: piece.in,
    out: piece.out,
    outputStart: piece.outputStart,
    speed: piece.speed,
  }));
  const { zooms, overlays, sounds } = renderPlan(played, options.tracks ?? []);
  const fonts = captionFonts();
  if (overlays.length > 0) {
    await loadCaptionFonts(fonts);
  }
  const links = new Map((options.media ?? []).map((media) => [media.assetId, media.url]));
  const pictures = new PictureCache();

  const opened = new Map<string, OpenSource>();
  let output: Output | null = null;
  let compositor: Compositor | null = null;
  // Made on the first motion frame; a holder, because only a closure sets it.
  const motionRunner: { current: MotionRunner | null } = { current: null };
  try {
    for (const id of new Set(pieces.map((piece) => piece.sourceId))) {
      const source = options.sources.find((item) => item.id === id);
      if (!source) {
        throw new Error(`There is no source video called ${id}.`);
      }
      opened.set(id, await openSource(source));
    }
    // The shape comes from the first clip's file as this browser reads it, rotation
    // included, so a phone's portrait take exports as portrait (9:16).
    const leadFile = opened.get(pieces[0]!.sourceId)!;
    const { width, height } = exportDimensions(
      leadFile.displayWidth || lead.width || 1280,
      leadFile.displayHeight || lead.height || 720,
      options.size,
    );
    const sampleRate = (await firstSampleRate(opened)) ?? 48_000;
    const videoSettings = {
      width,
      height,
      frameRate: fps,
      quality: QUALITY_HIGH,
    };
    if (!(await canEncodeVideo("avc", videoSettings))) {
      throw new BrowserExportUnavailable(`This browser cannot encode ${width}x${height} H.264.`);
    }
    const audioCodec = await encodableAudio(sampleRate);
    // Every picture and sound file is read before the first frame, so none is left out.
    for (const overlay of overlays) {
      const url = overlay.kind === "image" ? links.get(overlay.item.assetId) : undefined;
      if (overlay.kind === "image" && (!url || !(await pictures.load(overlay.item.assetId, url)))) {
        throw new Error(`The picture ${overlay.item.name} could not be read.`);
      }
    }
    const soundFiles = new Map<string, AudioBuffer>();
    for (const sound of sounds) {
      if (soundFiles.has(sound.item.assetId)) {
        continue;
      }
      const url = links.get(sound.item.assetId);
      const decoded = url ? await decodeSound(url, sampleRate).catch(() => null) : null;
      if (!decoded) {
        throw new Error(`The sound file ${sound.item.name} could not be read.`);
      }
      soundFiles.set(sound.item.assetId, decoded);
    }

    const target = new BufferTarget();
    output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
    const videoOut = new VideoSampleSource({
      codec: "avc",
      quality: QUALITY_HIGH,
      keyFrameInterval: 2,
      // No preference: the browser takes the hardware encoder where there is one
      // (VideoToolbox on a Mac) and software elsewhere. Demanding hardware fails
      // outright on machines without it.
    });
    const audioOut = new AudioSampleSource({ codec: audioCodec, quality: QUALITY_HIGH });
    output.addVideoTrack(videoOut, { frameRate: fps });
    output.addAudioTrack(audioOut);
    await output.start();
    compositor = createCompositor(width, height);
    const overlay = overlays.length > 0 ? createOverlay(width, height) : null;
    const frameAt = async (time: number): Promise<OffscreenCanvas | HTMLCanvasElement> => {
      if (!overlay) {
        return compositor!.canvas;
      }
      const shift = splitShift(overlays, time);
      if (shift === null) {
        overlay.context.drawImage(compositor!.canvas, 0, 0);
      } else {
        // Under a 50/50 picture, the speaker moves into the bottom half.
        overlay.context.fillStyle = "#000";
        overlay.context.fillRect(0, 0, width, height);
        overlay.context.save();
        overlay.context.beginPath();
        overlay.context.rect(0, height / 2, width, height / 2);
        overlay.context.clip();
        overlay.context.drawImage(compositor!.canvas, 0, shift * height);
        overlay.context.restore();
      }
      // Motion code draws this exact moment in its worker before the frame is finished.
      const motion = new Map<string, ImageBitmap>();
      for (const item of overlays) {
        const moment = item.kind === "motion" ? momentIn(item.pieces, time) : null;
        if (item.kind === "motion" && moment) {
          motionRunner.current ??= new MotionRunner((id, reason) => {
            const failed = overlays.find((candidate) => candidate.item.id === id);
            options.onWarning?.(
              `${failed?.kind === "motion" ? failed.item.name : id} was left out: ${reason}`,
            );
          });
          const bitmap = await motionRunner.current.frame(item.item, moment, width, height);
          if (bitmap) {
            motion.set(item.item.id, bitmap);
          }
        }
      }
      drawOverlays(
        overlay.context,
        { width, height, time, fonts },
        overlays,
        motion,
        pictures.ready,
      );
      for (const bitmap of motion.values()) {
        bitmap.close();
      }
      return overlay.canvas;
    };

    let done = 0;
    const sound = new SoundMixer(CHANNELS);
    for (const [position, piece] of pieces.entries()) {
      options.signal?.throwIfAborted();
      const source = opened.get(piece.sourceId)!;
      // The piece's sound goes in first, so the file writer never waits on it.
      const length = Math.round((piece.frames * sampleRate) / fps);
      // The sound beyond each edge at a join, faded under the neighbour's own sound.
      const before = Math.round(sides[position]!.before * sampleRate);
      const after = Math.round(sides[position]!.after * sampleRate);
      const hold = Math.round((sides[position + 1]?.before ?? 0) * sampleRate);
      // A piece at another speed reads that much more or less sound, then keeps its pitch.
      const span = length + before + after;
      const read = await sourceSound(
        source,
        piece.in - (before / sampleRate) * piece.speed,
        piece.speed === 1 ? span : Math.round(span * piece.speed),
        sampleRate,
      );
      const stretch = piece.speed === 1 ? read : stretchSound(read, CHANNELS, span, sampleRate);
      shapeEnds(stretch, CHANNELS, before, after, Math.round(EDGE_FADE_SECONDS * sampleRate));
      const ready = sound.add(stretch, before, length, after, hold);
      if (ready) {
        mixSounds(ready.data, ready.start, sounds, soundFiles, sampleRate);
        const soundSample = new AudioSample({
          data: ready.data,
          format: "f32-planar",
          numberOfChannels: CHANNELS,
          sampleRate,
          timestamp: ready.start / sampleRate,
        });
        try {
          await audioOut.add(soundSample);
        } finally {
          soundSample.close();
        }
      }
      // One source frame per output frame: the one on screen at the middle of it.
      const times = Array.from(
        { length: piece.frames },
        (_, index) => source.offset + piece.in + ((index + 0.5) / fps) * piece.speed,
      );
      let index = 0;
      for await (const sample of source.video.samplesAtTimestamps(times)) {
        const time = piece.outputStart + index / fps;
        if (sample) {
          compositor.draw(sample, zoomAt(zooms, time));
          sample.close();
        }
        await addFrame(videoOut, await frameAt(time), time, fps);
        index += 1;
        done += 1;
        if (done % 6 === 0) {
          options.onProgress(done / totalFrames);
          options.signal?.throwIfAborted();
        }
      }
      // A source that ends early holds its last frame, as the server does.
      for (; index < piece.frames; index += 1) {
        const time = piece.outputStart + index / fps;
        await addFrame(videoOut, await frameAt(time), time, fps);
        done += 1;
      }
    }
    videoOut.close();
    audioOut.close();
    await output.finalize();
    options.onProgress(1);
    const buffer = target.buffer;
    if (!buffer) {
      throw new Error("The export finished without a file.");
    }
    return {
      blob: new Blob([buffer], { type: "video/mp4" }),
      durationSeconds: totalFrames / fps,
      width,
      height,
    };
  } catch (error) {
    await output?.cancel().catch(() => undefined);
    throw error;
  } finally {
    compositor?.dispose();
    motionRunner.current?.dispose();
    pictures.dispose();
    for (const source of opened.values()) {
      source.input.dispose();
    }
  }
}

async function openSource(source: ExportSource): Promise<OpenSource> {
  const input = new Input({ formats: ALL_FORMATS, source: new UrlSource(source.url) });
  const video = await input.getPrimaryVideoTrack();
  if (!video || !(await video.canDecode())) {
    input.dispose();
    throw new BrowserExportUnavailable(`This browser cannot decode ${source.id}.`);
  }
  const audio = await input.getPrimaryAudioTrack();
  const audioReadable = audio ? await audio.canDecode() : false;
  return {
    input,
    displayWidth: await video.getDisplayWidth(),
    displayHeight: await video.getDisplayHeight(),
    video: new VideoSampleSink(video),
    audio: audio && audioReadable ? new AudioSampleSink(audio) : null,
    offset: await input.getFirstTimestamp(),
  };
}

async function firstSampleRate(opened: ReadonlyMap<string, OpenSource>): Promise<number | null> {
  for (const source of opened.values()) {
    const track = await source.input.getPrimaryAudioTrack();
    if (source.audio && track) {
      return track.sampleRate;
    }
  }
  return null;
}

/** AAC when this browser can encode it, else Opus. */
async function encodableAudio(sampleRate: number): Promise<AudioCodec> {
  for (const codec of ["aac", "opus"] as const) {
    if (
      await canEncodeAudio(codec, { numberOfChannels: CHANNELS, sampleRate, quality: QUALITY_HIGH })
    ) {
      return codec;
    }
  }
  throw new BrowserExportUnavailable("This browser cannot encode AAC or Opus sound.");
}

async function addFrame(
  videoOut: VideoSampleSource,
  canvas: OffscreenCanvas | HTMLCanvasElement,
  timestamp: number,
  fps: number,
): Promise<void> {
  const frame = new VideoSample(canvas, { timestamp, duration: 1 / fps });
  try {
    await videoOut.add(frame);
  } finally {
    frame.close();
  }
}

/**
 * `frames` samples of a source's sound from source time `from`, as planar
 * stereo at the export's sample rate. Silence before the source starts, after
 * it ends, or when it has no sound.
 */
async function sourceSound(
  source: OpenSource,
  from: number,
  frames: number,
  sampleRate: number,
): Promise<Float32Array> {
  const out = new Float32Array(frames * CHANNELS);
  if (!source.audio) {
    return out;
  }
  const start = source.offset + from;
  const end = start + frames / sampleRate;
  // Gather the decoded sound around the piece, then read it at the export's rate.
  const chunks: { timestamp: number; rate: number; channels: Float32Array[] }[] = [];
  for await (const sample of source.audio.samples(Math.max(0, start), end + 0.05)) {
    const length = sample.numberOfFrames;
    const channels: Float32Array[] = [];
    for (let channel = 0; channel < Math.min(CHANNELS, sample.numberOfChannels); channel += 1) {
      const data = new Float32Array(length);
      sample.copyTo(data, { planeIndex: channel, format: "f32-planar" });
      channels.push(data);
    }
    if (channels.length === 1) {
      channels.push(channels[0]!);
    }
    chunks.push({ timestamp: sample.timestamp, rate: sample.sampleRate, channels });
    sample.close();
  }
  const first = chunks[0];
  if (!first) {
    return out;
  }
  const rate = first.rate;
  const total = chunks.reduce((sum, chunk) => sum + (chunk.channels[0]?.length ?? 0), 0);
  for (let channel = 0; channel < CHANNELS; channel += 1) {
    const joined = new Float32Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      const data = chunk.channels[channel]!;
      joined.set(data, offset);
      offset += data.length;
    }
    const plane = out.subarray(channel * frames, (channel + 1) * frames);
    for (let index = 0; index < frames; index += 1) {
      const position = (start + index / sampleRate - first.timestamp) * rate;
      const below = Math.floor(position);
      if (below < 0 || below >= total) {
        continue;
      }
      const above = Math.min(total - 1, below + 1);
      const mix = position - below;
      plane[index] = joined[below]! * (1 - mix) + joined[above]! * mix;
    }
  }
  return out;
}

/** A sound file decoded and resampled to the export's rate. */
async function decodeSound(url: string, sampleRate: number): Promise<AudioBuffer> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`The file answered ${response.status}.`);
  }
  // An offline context decodes at its own rate, which resamples the file to the export's.
  const context = new OfflineAudioContext(CHANNELS, 1, sampleRate);
  return context.decodeAudioData(await response.arrayBuffer());
}

/** How fast an audio item fades in and out at its ends, so it does not click. */
const SOUND_EDGE_SECONDS = 0.02;

/**
 * Add the audio items playing over a stretch of finished planar sound, in
 * place, at each one's volume. The sum is kept between -1 and 1.
 */
function mixSounds(
  planar: Float32Array,
  start: number,
  sounds: readonly ShownSound[],
  files: ReadonlyMap<string, AudioBuffer>,
  sampleRate: number,
): void {
  const count = planar.length / CHANNELS;
  const edge = Math.round(SOUND_EDGE_SECONDS * sampleRate);
  for (const sound of sounds) {
    const file = files.get(sound.item.assetId);
    if (!file || sound.item.volume <= 0) {
      continue;
    }
    // Export samples where the item plays, and where in the file it starts.
    const begin = Math.round(sound.outputStart * sampleRate);
    const playing = Math.round(sound.outputEnd * sampleRate) - begin;
    const offset = Math.round(sound.item.from * sampleRate);
    const first = Math.max(start, begin);
    const last = Math.min(start + count, begin + playing);
    for (let channel = 0; channel < CHANNELS; channel += 1) {
      const data = file.getChannelData(Math.min(channel, file.numberOfChannels - 1));
      const plane = planar.subarray(channel * count, (channel + 1) * count);
      for (let at = first; at < last; at += 1) {
        const into = at - begin;
        const fade = Math.min(1, into / edge, (playing - into) / edge);
        const mixed = plane[at - start]! + (data[offset + into] ?? 0) * sound.item.volume * fade;
        plane[at - start] = Math.max(-1, Math.min(1, mixed));
      }
    }
  }
}

type Compositor = {
  readonly canvas: OffscreenCanvas | HTMLCanvasElement;
  /** Draw a frame, zoomed in around `framing`'s point when its scale is over 1. */
  draw(sample: VideoSample, framing: Framing): void;
  dispose(): void;
};

/**
 * A 2D canvas to draw the layers over each finished frame. It is a page canvas,
 * so the text uses the page's loaded fonts.
 */
function createOverlay(
  width: number,
  height: number,
): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) {
    throw new BrowserExportUnavailable("This browser cannot draw captions.");
  }
  return { canvas, context };
}

/** A point of the picture moved away from the zoom's fixed point, in clip space (-1 to 1). */
function zoomed(position: number, focus: number, scale: number): number {
  return focus + (position - focus) * scale;
}

/** Draws frames upright and contained in the export's picture, black around them. WebGL2, or a 2D canvas without it. */
function createCompositor(width: number, height: number): Compositor {
  return createGlCompositor(width, height) ?? create2dCompositor(width, height);
}

function makeCanvas(width: number, height: number): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== "undefined") {
    return new OffscreenCanvas(width, height);
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** The picture a frame fills, contained in the export: half-sizes in clip space. */
function containedHalfSize(
  sample: VideoSample,
  width: number,
  height: number,
): readonly [number, number] {
  const sideways = sample.rotation === 90 || sample.rotation === 270;
  const shownWidth = sideways ? sample.squarePixelHeight : sample.squarePixelWidth;
  const shownHeight = sideways ? sample.squarePixelWidth : sample.squarePixelHeight;
  const scale = Math.min(width / shownWidth, height / shownHeight);
  return [(shownWidth * scale) / width, (shownHeight * scale) / height];
}

const VERTEX_SHADER = `#version 300 es
in vec2 position;
in vec2 coordinate;
out vec2 texel;
void main() {
  texel = coordinate;
  gl_Position = vec4(position, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision mediump float;
uniform sampler2D frame;
in vec2 texel;
out vec4 color;
void main() {
  color = vec4(texture(frame, texel).rgb, 1.0);
}`;

function createGlCompositor(width: number, height: number): Compositor | null {
  const canvas = makeCanvas(width, height);
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: true,
  }) as WebGL2RenderingContext | null;
  if (!gl) {
    return null;
  }
  const program = gl.createProgram();
  for (const [kind, text] of [
    [gl.VERTEX_SHADER, VERTEX_SHADER],
    [gl.FRAGMENT_SHADER, FRAGMENT_SHADER],
  ] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      return null;
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    return null;
  }
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  const position = gl.getAttribLocation(program, "position");
  const coordinate = gl.getAttribLocation(program, "coordinate");
  gl.enableVertexAttribArray(position);
  gl.enableVertexAttribArray(coordinate);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 16, 0);
  gl.vertexAttribPointer(coordinate, 2, gl.FLOAT, false, 16, 8);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  // Mipmaps give a clean downscale (4K to 1080p) instead of skipping pixels.
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.viewport(0, 0, width, height);
  gl.clearColor(0, 0, 0, 1);
  const vertices = new Float32Array(16);
  return {
    canvas,
    draw(sample, framing) {
      const frame = sample.toVideoFrame();
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame);
      } finally {
        frame.close();
      }
      gl.generateMipmap(gl.TEXTURE_2D);
      const [halfWidth, halfHeight] = containedHalfSize(sample, width, height);
      const focusX = framing.x * 2 - 1;
      const focusY = 1 - framing.y * 2;
      // Corners as a triangle strip: top-left, bottom-left, top-right, bottom-right.
      const corners: readonly (readonly [number, number])[] = [
        [0, 0],
        [0, 1],
        [1, 0],
        [1, 1],
      ];
      corners.forEach(([u, v], index) => {
        const [s, t] = textureCoordinate(u, v, sample.rotation, sample.flip);
        vertices.set(
          [
            zoomed((u * 2 - 1) * halfWidth, focusX, framing.scale),
            zoomed((1 - v * 2) * halfHeight, focusY, framing.scale),
            s,
            t,
          ],
          index * 4,
        );
      });
      gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.DYNAMIC_DRAW);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    dispose() {
      gl.deleteTexture(texture);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

function create2dCompositor(width: number, height: number): Compositor {
  const canvas = makeCanvas(width, height);
  const context = canvas.getContext("2d") as
    CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!context) {
    throw new BrowserExportUnavailable("This browser cannot draw frames.");
  }
  return {
    canvas,
    draw(sample, framing) {
      const [halfWidth, halfHeight] = containedHalfSize(sample, width, height);
      const drawWidth = halfWidth * width * framing.scale;
      const drawHeight = halfHeight * height * framing.scale;
      const focusX = framing.x * width;
      const focusY = framing.y * height;
      context.fillStyle = "#000";
      context.fillRect(0, 0, width, height);
      sample.draw(
        context,
        focusX + ((width - halfWidth * width) / 2 - focusX) * framing.scale,
        focusY + ((height - halfHeight * height) / 2 - focusY) * framing.scale,
        drawWidth,
        drawHeight,
      );
    },
    dispose() {},
  };
}

// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import {
  sourceTimeSeconds,
  type FrameRate,
  type SequenceLayer,
  type VideoLayer,
} from "@invook/timeline";

export type MediaMode = "render" | "preview";

export type MediaLayer = VideoLayer | SequenceLayer;

export type MediaMount = {
  id: string;
  video: HTMLVideoElement | null;
  expectedTime(frame: number): number;
  paint(frame: number, holdMedia: boolean): Promise<void>;
  /** Point the same element at a moved or restyled layer without reloading it. */
  setLayer(layer: MediaLayer): void;
};

const glByDocument = new WeakMap<Document, StackedGl>();

type StackedGl = {
  canvas: HTMLCanvasElement;
  gl: WebGLRenderingContext;
  program: WebGLProgram;
  buffer: WebGLBuffer;
  texture: WebGLTexture;
};

export function mountMedia(
  document: Document,
  element: HTMLElement,
  layer: MediaLayer,
  projectFps: FrameRate,
  mode: MediaMode,
  frameUrl: (clipId: string, frame: number) => string,
): MediaMount {
  const holder: { layer: MediaLayer } = { layer };
  const expectedTime = (frame: number) => {
    const current = holder.layer;
    return sourceTimeSeconds({
      timelineFrame: frame,
      start: current.start,
      speed: current.speed,
      sourceIn: current.sourceIn,
      projectFps,
      assetFps: current.assetFps,
    });
  };
  const setLayer = (next: MediaLayer): void => {
    holder.layer = next;
  };

  if (mode === "preview") {
    const video = document.createElement("video");
    video.src = layer.url;
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.crossOrigin = "anonymous";
    video.setAttribute("playsinline", "");
    video.style.width = "100%";
    video.style.height = "100%";
    video.style.display = "block";
    video.style.objectFit = "fill";
    element.append(video);
    if (!layer.hasAlpha) {
      return {
        id: layer.id,
        video,
        expectedTime,
        setLayer,
        paint: (frame, holdMedia) => presentVideo(video, expectedTime(frame), holdMedia),
      };
    }
    video.style.position = "absolute";
    video.style.opacity = "0";
    video.style.pointerEvents = "none";
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(layer.box.width));
    canvas.height = Math.max(1, Math.round(layer.box.height));
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";
    element.append(canvas);
    const context = canvas.getContext("2d");
    return {
      id: layer.id,
      video,
      expectedTime,
      setLayer: (next) => {
        setLayer(next);
        canvas.width = Math.max(1, Math.round(next.box.width));
        canvas.height = Math.max(1, Math.round(next.box.height));
      },
      async paint(frame, holdMedia) {
        await presentVideo(video, expectedTime(frame), holdMedia);
        paintStacked(document, video, canvas, context);
      },
    };
  }

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(layer.box.width * layer.box.scale));
  canvas.height = Math.max(1, Math.round(layer.box.height * layer.box.scale));
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.display = "block";
  element.append(canvas);
  const context = canvas.getContext("2d");
  return {
    id: layer.id,
    video: null,
    expectedTime,
    setLayer: (next) => {
      setLayer(next);
      canvas.width = Math.max(1, Math.round(next.box.width * next.box.scale));
      canvas.height = Math.max(1, Math.round(next.box.height * next.box.scale));
    },
    async paint(frame) {
      const current = holder.layer;
      if (!context) throw new Error(`Clip ${current.id} has no canvas.`);
      const image = new Image();
      image.src = frameUrl(current.id, frame);
      await image.decode();
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
    },
  };
}

async function presentVideo(
  video: HTMLVideoElement,
  seconds: number,
  holdMedia: boolean,
): Promise<void> {
  if (holdMedia) {
    if (video.paused) await video.play().catch(() => undefined);
    return;
  }
  video.pause();
  if (Math.abs(video.currentTime - seconds) < 0.0005) return;
  await new Promise<void>((resolve) => {
    const done = (): void => {
      video.removeEventListener("seeked", done);
      resolve();
    };
    video.addEventListener("seeked", done);
    video.currentTime = seconds;
  });
}

function paintStacked(
  document: Document,
  video: HTMLVideoElement,
  target: HTMLCanvasElement,
  context: CanvasRenderingContext2D | null,
): void {
  if (!context || video.readyState < 2) return;
  const stacked = stackedGl(document);
  const gl = stacked.gl;
  if (stacked.canvas.width !== target.width || stacked.canvas.height !== target.height) {
    stacked.canvas.width = target.width;
    stacked.canvas.height = target.height;
  }
  gl.viewport(0, 0, target.width, target.height);
  gl.useProgram(stacked.program);
  gl.bindBuffer(gl.ARRAY_BUFFER, stacked.buffer);
  const location = gl.getAttribLocation(stacked.program, "a");
  gl.enableVertexAttribArray(location);
  gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, stacked.texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  context.clearRect(0, 0, target.width, target.height);
  context.drawImage(stacked.canvas, 0, 0, target.width, target.height);
}

function stackedGl(document: Document): StackedGl {
  const existing = glByDocument.get(document);
  if (existing) return existing;
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl", { premultipliedAlpha: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error("Transparent clips need a WebGL context for the stacked-alpha proxy.");
  const program = link(gl, VERTEX, FRAGMENT);
  const buffer = gl.createBuffer();
  if (!buffer) throw new Error("WebGL could not allocate a buffer.");
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const location = gl.getAttribLocation(program, "a");
  gl.enableVertexAttribArray(location);
  gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
  const texture = gl.createTexture();
  if (!texture) throw new Error("WebGL could not allocate a texture.");
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
  gl.useProgram(program);
  const created = { canvas, gl, program, buffer, texture };
  glByDocument.set(document, created);
  return created;
}

function link(gl: WebGLRenderingContext, vertex: string, fragment: string): WebGLProgram {
  const program = gl.createProgram();
  if (!program) throw new Error("WebGL could not create a program.");
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertex));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? "WebGL link failed.");
  }
  return program;
}

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("WebGL could not create a shader.");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) ?? "WebGL compile failed.");
  }
  return shader;
}

const VERTEX = `attribute vec2 a;
varying vec2 vUv;
void main() {
  vUv = vec2(a.x * 0.5 + 0.5, a.y * 0.5 + 0.5);
  gl_Position = vec4(a, 0.0, 1.0);
}`;

const FRAGMENT = `precision mediump float;
varying vec2 vUv;
uniform sampler2D uFrame;
void main() {
  vec2 colorUv = vec2(vUv.x, vUv.y * 0.5);
  vec2 alphaUv = vec2(vUv.x, 0.5 + vUv.y * 0.5);
  vec4 color = texture2D(uFrame, colorUv);
  float alpha = texture2D(uFrame, alphaUv).r;
  vec3 straight = alpha > 0.001 ? color.rgb / alpha : vec3(0.0);
  gl_FragColor = vec4(min(straight, vec3(1.0)), alpha);
}`;

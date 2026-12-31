import { PCFShadowMap, WebGLRenderer, type PerspectiveCamera, type Scene } from "three";

/** A scene through a camera, from `from` to `to` across the picture (0 to 1). */
export interface Layer {
  scene: Scene;
  camera: PerspectiveCamera;
  from?: number;
  to?: number;
}

function smallCanvas() {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser has no 2D canvas");
  return { canvas, context };
}

/**
 * One WebGL canvas draws every picture on the page and copies it into the place it belongs. Many
 * WebGL contexts would each load the models again, and browsers allow only a few.
 */
export class Painter {
  readonly renderer: WebGLRenderer;
  #width = 0;
  #height = 0;
  readonly #bright = smallCanvas();
  readonly #blurred = smallCanvas();

  /** Throws where WebGL is missing. */
  constructor() {
    const canvas = document.createElement("canvas");
    // three.js would log an error for a browser without WebGL, which the page copes with.
    const context = canvas.getContext("webgl2", {
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    if (!context) throw new Error("This browser has no WebGL");
    this.renderer = new WebGLRenderer({ canvas, context, antialias: true, alpha: true });
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.autoClear = false;
    // Reading shader errors back makes the page wait for the graphics card.
    this.renderer.debug.checkShaderErrors = false;
    this.renderer.setClearColor(0, 0);
  }

  draw(
    context: CanvasRenderingContext2D,
    width: number,
    height: number,
    layers: readonly Layer[],
    glow = 0,
  ) {
    const { renderer } = this;
    if (width > this.#width || height > this.#height) {
      this.#width = Math.max(this.#width, width);
      this.#height = Math.max(this.#height, height);
      renderer.setSize(this.#width, this.#height, false);
    }
    renderer.setScissorTest(true);
    for (const { scene, camera, from = 0, to = 1 } of layers) {
      renderer.setViewport(0, 0, width, height);
      renderer.setScissor(Math.round(from * width), 0, Math.ceil((to - from) * width), height);
      renderer.clear();
      renderer.render(scene, camera);
    }
    context.globalCompositeOperation = "copy";
    const top = this.#height - height;
    context.drawImage(renderer.domElement, 0, top, width, height, 0, 0, width, height);
    if (glow > 0.02) this.#glow(context, width, height, glow);
    context.globalCompositeOperation = "source-over";
  }

  // A small copy, multiplied by itself so only the bright parts stay, then screened back.
  #glow(context: CanvasRenderingContext2D, width: number, height: number, strength: number) {
    const w = Math.max(2, width >> 3);
    const h = Math.max(2, height >> 3);
    for (const { canvas } of [this.#bright, this.#blurred])
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    const bright = this.#bright;
    const blurred = this.#blurred;
    bright.context.globalCompositeOperation = "copy";
    bright.context.drawImage(context.canvas, 0, 0, w, h);
    bright.context.globalCompositeOperation = "multiply";
    bright.context.drawImage(bright.canvas, 0, 0);
    blurred.context.globalCompositeOperation = "copy";
    blurred.context.filter = `blur(${Math.max(2, w / 60)}px)`;
    blurred.context.drawImage(bright.canvas, 0, 0);
    blurred.context.filter = "none";
    context.globalCompositeOperation = "screen";
    context.globalAlpha = strength;
    context.drawImage(blurred.canvas, 0, 0, width, height);
    context.globalAlpha = 1;
  }

  dispose() {
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

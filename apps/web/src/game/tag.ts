import { CanvasTexture, LinearFilter, SRGBColorSpace, Sprite, SpriteMaterial } from "three";

import { context2d } from "./canvas.ts";

const SIZE = 56;
const FONT = `700 ${SIZE}px "Plus Jakarta Sans Variable", 'Plus Jakarta Sans', system-ui, sans-serif`;
const LINE_HEIGHT = 1.2;
const INK = "#271e3e";

const STYLES = {
  name: { padX: 12, padY: 14, top: 8, tail: 0, maxWidth: Infinity },
  chat: { padX: 38, padY: 44, top: 24, tail: 30, maxWidth: 640 },
};

function wrap(context: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const longer = line ? `${line} ${word}` : word;
    if (line && context.measureText(longer).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = longer;
    }
  }
  lines.push(line);
  return lines;
}

/** Text that belongs to the game: names over heads and chat bubbles. */
export class Tag {
  readonly sprite: Sprite;
  readonly #kind: keyof typeof STYLES;
  readonly #canvas = document.createElement("canvas");
  readonly #context = context2d(this.#canvas);
  readonly #texture = new CanvasTexture(this.#canvas);
  #text: string | null = null;

  constructor(kind: keyof typeof STYLES = "name") {
    this.#kind = kind;
    this.#texture.colorSpace = SRGBColorSpace;
    this.#texture.generateMipmaps = false;
    this.#texture.minFilter = LinearFilter;
    const material = new SpriteMaterial({
      map: this.#texture,
      fog: false,
      depthTest: kind === "name",
      transparent: true,
    });
    this.sprite = new Sprite(material);
    this.sprite.center.set(0.5, 0);
    this.sprite.renderOrder = kind === "name" ? 5 : 6;
  }

  set(text: string): this {
    if (text === this.#text) return this;
    this.#text = text;
    const canvas = this.#canvas;
    const context = this.#context;
    const style = STYLES[this.#kind];

    context.font = FONT;
    const lines = wrap(context, text, style.maxWidth);
    const widest = Math.max(...lines.map((line) => context.measureText(line).width));
    const width = Math.ceil(widest) + style.padX * 2;
    const height = lines.length * SIZE * LINE_HEIGHT + style.padY;

    // Resizing the canvas resets its font.
    canvas.width = width;
    canvas.height = height + style.tail;
    context.font = FONT;
    context.textAlign = "center";
    context.textBaseline = "middle";
    const lineY = (index: number) => style.top + SIZE * (0.6 + index * LINE_HEIGHT);
    if (this.#kind === "chat") {
      this.#drawBubble(width, height, style.tail);
      context.fillStyle = INK;
    } else {
      context.lineJoin = "round";
      context.lineWidth = 11;
      context.strokeStyle = "rgba(39,30,62,.85)";
      for (const [i, line] of lines.entries()) context.strokeText(line, width / 2, lineY(i));
      context.fillStyle = "#fff";
    }
    for (const [i, line] of lines.entries()) context.fillText(line, width / 2, lineY(i));

    // The canvas changed size, so the texture on the graphics card cannot be reused.
    this.#texture.dispose();
    this.#texture.needsUpdate = true;
    return this;
  }

  /** `unit` is the size of one canvas pixel, `pop` scales the whole tag. */
  at(x: number, y: number, z: number, unit: number, pop = 1): void {
    this.sprite.position.set(x, y, z);
    this.sprite.scale.set(this.#canvas.width * unit * pop, this.#canvas.height * unit * pop, 1);
  }

  dispose(): void {
    this.#texture.dispose();
    this.sprite.material.dispose();
  }

  #drawBubble(width: number, height: number, tail: number): void {
    const context = this.#context;
    context.fillStyle = "#fff";
    context.beginPath();
    context.roundRect(0, 0, width, height, 34);
    context.fill();
    context.beginPath();
    context.moveTo(width / 2 - 26, height - 1);
    context.lineTo(width / 2 + 26, height - 1);
    context.lineTo(width / 2, height + tail);
    context.fill();
  }
}

import { lerp } from "./kit.ts";
import type { ModelName } from "./game.ts";
import type { Painter } from "./painter.ts";
import type { Stage } from "./stage.ts";

const size = 384;
const poses: readonly { name: ModelName; turn: number; light: string; deep: string }[] = [
  { name: "kart", turn: 0.75, light: "#ffd98a", deep: "#ff9f4a" },
  { name: "duck", turn: 0.6, light: "#8fd8ff", deep: "#4b8bff" },
  { name: "crystal", turn: 0.3, light: "#ffc2d4", deep: "#ff6186" },
  { name: "pine", turn: 0.4, light: "#ffe9a8", deep: "#ffc83d" },
  { name: "crown", turn: 0.4, light: "#c8a6ff", deep: "#7651d3" },
];

function sheet() {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser has no 2D canvas");
  return { canvas, context };
}

function tile(context: CanvasRenderingContext2D, light: string, deep: string) {
  const fade = context.createLinearGradient(0, 0, 0, size);
  fade.addColorStop(0, light);
  fade.addColorStop(1, deep);
  context.beginPath();
  context.roundRect(4, 14, size - 8, size - 18, 84);
  context.fillStyle = deep;
  context.fill();
  context.fillStyle = "rgb(30 15 60 / 0.28)";
  context.fill();
  context.beginPath();
  context.roundRect(4, 4, size - 8, size - 26, 84);
  context.fillStyle = fade;
  context.fill();
  context.save();
  context.clip();
  context.globalAlpha = 0.24;
  context.fillStyle = "#fff";
  for (let ray = 0; ray < 12; ray += 2) {
    context.beginPath();
    context.moveTo(size / 2, size * 0.52);
    context.arc(
      size / 2,
      size * 0.52,
      size,
      (ray / 12) * Math.PI * 2,
      ((ray + 1) / 12) * Math.PI * 2,
    );
    context.fill();
  }
  context.restore();
}

/** The icons are the same models, photographed, cut out and given a sticker edge. */
export function makeIcons(painter: Painter, stage: Stage): Map<ModelName, HTMLCanvasElement> {
  const before = { mode: stage.mode, name: stage.name, spin: stage.spin, tilt: stage.tilt };
  const photo = sheet();
  const icons = new Map<ModelName, HTMLCanvasElement>();
  stage.burst.mesh.visible = false;
  stage.mode = "model";
  for (const { name, turn, light, deep } of poses) {
    stage.show(name);
    stage.pop = 1;
    stage.spin = turn;
    stage.tilt = 0;
    stage.step(0, true);
    stage.base.visible = false;
    painter.draw(photo.context, size, size, [{ scene: stage.scene, camera: stage.frame(1) }]);
    const edge = sheet();
    edge.context.drawImage(photo.canvas, 0, 0);
    edge.context.globalCompositeOperation = "source-in";
    edge.context.fillStyle = "#fff";
    edge.context.fillRect(0, 0, size, size);
    const icon = sheet();
    tile(icon.context, light, deep);
    const width = size * 1.27;
    const left = (size - width) / 2;
    const top = left + 4;
    for (let step = 0; step < 24; step++) {
      const angle = (step / 24) * Math.PI * 2;
      const x = left + Math.cos(angle) * 10;
      icon.context.drawImage(edge.canvas, x, top + Math.sin(angle) * 10, width, width);
    }
    icon.context.drawImage(photo.canvas, left, top, width, width);
    icons.set(name, icon.canvas);
  }
  stage.show(before.name);
  stage.mode = before.mode;
  stage.spin = before.spin;
  stage.tilt = before.tilt;
  stage.pop = 1;
  stage.burst.mesh.visible = true;
  return icons;
}

/** The row of icons, with the chosen one in the middle. */
export class IconRow {
  #place: number | undefined;

  draw(
    context: CanvasRenderingContext2D,
    width: number,
    height: number,
    icons: ReadonlyMap<ModelName, HTMLCanvasElement>,
    chosen: ModelName,
    { time, still }: { time: number; still: boolean },
  ) {
    context.clearRect(0, 0, width, height);
    const names = [...icons.keys()];
    const goal = names.indexOf(chosen);
    this.#place = still ? goal : lerp(this.#place ?? goal, goal, 0.14);
    const place = this.#place;
    const big = Math.min(height * 0.52, width * (width < height * 1.1 ? 0.62 : 0.3));
    const row = names
      .map((name, index) => ({ icon: icons.get(name), away: index - place }))
      .toSorted((a, b) => Math.abs(b.away) - Math.abs(a.away));
    for (const { icon, away } of row) {
      if (!icon) continue;
      const far = Math.abs(away);
      const across = big * (1 - Math.min(0.62, far * 0.3));
      const shift = Math.min(1, far) * 0.86 + Math.max(0, far - 1) * 0.62;
      const x = width / 2 + Math.sign(away) * shift * big;
      const bob = still ? 0 : Math.sin(time * 1.6 + away * 1.3) * height * 0.008;
      const y = height * 0.47 + bob;
      context.drawImage(icon, x - across / 2, y - across / 2, across, across);
    }
  }
}

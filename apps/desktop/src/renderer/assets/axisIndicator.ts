import type { Camera } from "three";
export function axisIndicator(canvas: HTMLCanvasElement) {
  const axes = canvas.parentElement?.querySelector("[data-slot=studio-axes]")?.children;
  if (!axes) return undefined;
  let lastRotation: Camera["quaternion"] | undefined;
  return (camera: Camera) => {
    if (lastRotation?.equals(camera.quaternion)) return;
    lastRotation = camera.quaternion.clone();
    const m = camera.matrixWorldInverse.elements;
    for (let i = 0; i < 3; i++) {
      const [line, end, label] = axes[i]!.children;
      const x = 25 * m[4 * i]!,
        y = -25 * m[4 * i + 1]!;
      line!.setAttribute("x1", String(-x));
      line!.setAttribute("y1", String(-y));
      line!.setAttribute("x2", String(x));
      line!.setAttribute("y2", String(y));
      end!.setAttribute("cx", String(-x));
      end!.setAttribute("cy", String(-y));
      label!.setAttribute("transform", "translate(" + x + " " + y + ")");
    }
  };
}

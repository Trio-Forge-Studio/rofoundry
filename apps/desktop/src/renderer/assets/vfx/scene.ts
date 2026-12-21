import type { Vfx } from "@rofoundry/contracts";
import {
  Box3,
  Color,
  Fog,
  GridHelper,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { layerMesh } from "./geometry.ts";
import { simulate, visitParticleBounds } from "./simulation.ts";

export function effectBounds(effect: Vfx) {
  const box = new Box3();
  const point = new Vector3();
  function include(position: readonly [number, number, number], radius: number) {
    box.expandByPoint(point.fromArray(position).addScalar(radius));
    box.expandByPoint(point.fromArray(position).subScalar(radius));
  }
  visitParticleBounds(effect, include);
  for (const layer of effect.layers) {
    if (layer.kind === "beam") {
      include(layer.from, layer.width0 / 2);
      include(layer.to, layer.width1 / 2);
    } else if (layer.kind === "trail") {
      const radius = Math.max(...layer.width.map(([, width]) => width)) / 2;
      for (const [, p] of layer.path) include(p, radius);
    }
  }
  return box;
}

export function mountVfx(canvas: HTMLCanvasElement, effect: Vfx) {
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new Scene();
  const camera = new PerspectiveCamera(38, 1, 0.01, 10000);
  const orbit = new OrbitControls(camera, canvas);
  const grid = new GridHelper(100, 100, 0x75859e, 0x64748b);
  grid.material.transparent = true;
  grid.material.opacity = 0.25;
  grid.material.depthWrite = false;
  grid.renderOrder = -1;
  scene.add(grid);
  const background = new Color(0x101521);
  scene.background = background;
  const fog = new Fog(background, 10, 35);
  scene.fog = fog;

  let current = effect;
  let sample = simulate(effect);
  let frame = sample(0);
  let hidden: ReadonlySet<string> = new Set();
  let layers = effect.layers.map(layerMesh);
  let bounds = effectBounds(effect);
  let initialized = false;
  for (const { mesh } of layers) scene.add(mesh);

  function render() {
    grid.visible = camera.position.y > 0;
    const budget = { screens: 12, limited: false };
    for (const [index, layer] of layers.entries()) {
      layer.mesh.renderOrder = index;
      if (hidden.has(current.layers[index]!.name)) layer.mesh.visible = false;
      else layer.update(frame[index]!, camera, budget);
    }
    canvas.toggleAttribute("data-limited", budget.limited);
    renderer.render(scene, camera);
  }

  function reset() {
    initialized = true;
    const size = bounds.getSize(new Vector3());
    const radius = Math.max(0.5, size.x / 2, size.y / 2, size.z / 2);
    const distance =
      (radius * 1.14) / (Math.tan((camera.fov * Math.PI) / 360) * Math.min(camera.aspect, 1));
    bounds.getCenter(orbit.target);
    camera.position.set(0.45, 0.33, 1).setLength(distance).add(orbit.target);
    camera.near = Math.max(0.005, radius / 1000);
    camera.far = Math.max(2000, distance * 100);
    orbit.minDistance = radius * 0.05;
    orbit.maxDistance = distance * 12;
    grid.scale.setScalar(10 ** Math.round(Math.log10(radius / 4)));
    grid.position.set(
      Math.round(orbit.target.x / grid.scale.x) * grid.scale.x,
      0,
      Math.round(orbit.target.z / grid.scale.z) * grid.scale.z,
    );
    fog.near = distance;
    fog.far = distance * 2.7;
    camera.updateProjectionMatrix();
    orbit.update();
    render();
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    camera.aspect = w / h;
    renderer.setSize(w, h, false);
    camera.updateProjectionMatrix();
    if (initialized) render();
    else reset();
  }

  function zoom(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "+" || event.key === "=") orbit.dollyIn(0.85);
    else if (event.key === "-") orbit.dollyOut(0.85);
    else return;
    event.preventDefault();
  }
  function release() {
    for (const layer of layers) {
      scene.remove(layer.mesh);
      layer.dispose();
    }
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  orbit.listenToKeyEvents(canvas);
  canvas.addEventListener("keydown", zoom);
  orbit.addEventListener("change", render);
  return {
    reset,
    draw(time: number, hiddenLayers: ReadonlySet<string>) {
      hidden = hiddenLayers;
      frame = sample(time);
      render();
    },
    setLight(light: boolean) {
      background.setHex(light ? 0xcad3e1 : 0x101521);
      fog.color.copy(background);
      render();
    },
    setEffect(next: Vfx) {
      release();
      current = next;
      sample = simulate(next);
      bounds = effectBounds(next);
      frame = sample(0);
      layers = next.layers.map(layerMesh);
      for (const { mesh } of layers) scene.add(mesh);
      render();
    },
    dispose() {
      observer.disconnect();
      canvas.removeEventListener("keydown", zoom);
      orbit.removeEventListener("change", render);
      orbit.dispose();
      release();
      grid.dispose();
      renderer.dispose();
    },
  };
}

import {
  AnimationMixer,
  Bone,
  Box3,
  BufferAttribute,
  BufferGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Light,
  LineBasicMaterial,
  LineSegments,
  OrthographicCamera,
  Scene,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { disposeGlb } from "./glb.ts";

type GlbScene = Pick<GLTF, "scene" | "scenes" | "animations">;

function skeleton(model: Group, jointNames: readonly string[]) {
  const named = new Set(jointNames);
  const joints = new Set<Object3D>();
  model.traverse((node) => {
    if (node instanceof Bone || named.has(node.userData.name ?? node.name)) joints.add(node);
  });
  const links: [Object3D, Object3D][] = [];
  for (const joint of joints) {
    let parent = joint.parent;
    while (parent && !joints.has(parent)) parent = parent.parent;
    if (parent) links.push([parent, joint]);
  }
  const geometry = new BufferGeometry();
  const positions = new BufferAttribute(new Float32Array(links.length * 6), 3);
  geometry.setAttribute("position", positions);
  const material = new LineBasicMaterial({ color: 0xffb565, depthTest: false, depthWrite: false });
  const lines = new LineSegments(geometry, material);
  lines.frustumCulled = false;
  lines.renderOrder = 1;
  return {
    joints,
    lines,
    available: links.length > 0,
    update() {
      const point = new Vector3();
      links.forEach(([parent, child], index) => {
        point.setFromMatrixPosition(parent.matrixWorld);
        positions.setXYZ(index * 2, point.x, point.y, point.z);
        point.setFromMatrixPosition(child.matrixWorld);
        positions.setXYZ(index * 2 + 1, point.x, point.y, point.z);
      });
      positions.needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

function stageAsset(gltf: GlbScene, animated: boolean, joints: readonly string[], loop?: boolean) {
  const model = gltf.scene;
  const clip = animated ? gltf.animations[0] : undefined;
  if (animated && (!clip || !Number.isFinite(clip.duration) || clip.duration <= 0))
    throw new Error("GLB has no playable animation");

  model.traverse((node) => {
    if (node instanceof Light) node.visible = false;
  });
  const bounds = new Box3().setFromObject(model, true);
  const bones = skeleton(model, joints);
  if (bounds.isEmpty())
    for (const joint of bones.joints) bounds.expandByPoint(joint.getWorldPosition(new Vector3()));
  if (bounds.isEmpty()) {
    bones.dispose();
    throw new Error("GLB has no geometry or joints");
  }
  const center = bounds.getCenter(new Vector3());
  const size = bounds.getSize(new Vector3());
  const radius = size.length() / 2;
  if (!Number.isFinite(radius) || !Number.isFinite(center.lengthSq())) {
    bones.dispose();
    throw new Error("GLB has invalid bounds");
  }
  const scale = radius > 0 ? 2 / Math.max(size.x, size.y, size.z) : 1;
  const root = new Group();
  root.position.copy(center).multiplyScalar(-scale);
  root.scale.setScalar(scale);
  root.add(model);
  const mixer = clip && new AnimationMixer(model);
  const action = clip && mixer?.clipAction(clip);
  const duration = clip?.duration ?? 0;
  return {
    root,
    bones,
    duration,
    loop,
    pose(time: number, rest: boolean) {
      if (rest) action?.stop();
      else if (action) {
        action.play().paused = true;
        action.time = time;
        mixer?.update(0);
      }
    },
    dispose() {
      mixer?.stopAllAction();
      mixer?.uncacheRoot(model);
      bones.dispose();
      disposeGlb(gltf.scenes);
    },
  };
}

export type PlaybackState = {
  time: number;
  duration: number;
  playing: boolean;
  rest: boolean;
  bones: boolean;
  hasBones: boolean;
};

export function mountArt(canvas: HTMLCanvasElement, changed: (state: PlaybackState) => void) {
  const scene = new Scene();
  const key = new DirectionalLight(0xfff0de, 2.2);
  key.position.set(-3, 5, -4);
  const rim = new DirectionalLight(0xbad8ff, 2);
  rim.position.set(3, 3, 4);
  scene.add(new HemisphereLight(0xffffff, 0xadc2ef, 1.65), key, rim);

  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 30);
  camera.position.set(3, 1.65, -5);
  const orbit = new OrbitControls(camera, canvas);
  orbit.minZoom = 0.4;
  orbit.maxZoom = 8;
  orbit.rotateSpeed = 0.65;
  orbit.saveState();

  let asset: ReturnType<typeof stageAsset> | undefined;
  let time = 0;
  let speed = 1;
  let playing = false;
  let rest = false;
  let bones = false;
  let previous: number | undefined;
  let frame = 0;
  let disposed = false;

  function draw() {
    if (!asset || disposed) return;
    asset.pose(time, rest);
    asset.bones.lines.visible = bones;
    if (bones) {
      asset.root.updateMatrixWorld(true);
      asset.bones.update();
    }
    renderer.render(scene, camera);
  }

  function publish() {
    changed({
      time,
      duration: asset?.duration ?? 0,
      playing,
      rest,
      bones,
      hasBones: asset?.bones.available ?? false,
    });
  }

  function tick(now: number) {
    if (disposed || !playing || !asset?.duration) return;
    const delta = previous === undefined ? 0 : Math.min((now - previous) / 1000, 0.1);
    previous = now;
    time += delta * speed;
    if (time >= asset.duration) {
      if (asset.loop ?? true) time %= asset.duration;
      else {
        time = asset.duration;
        playing = false;
      }
    }
    draw();
    publish();
    if (playing) frame = requestAnimationFrame(tick);
  }

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const unit = 1.12 / Math.min(w, h);
    camera.left = -w * unit;
    camera.right = w * unit;
    camera.top = h * unit;
    camera.bottom = -h * unit;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    draw();
  }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  orbit.addEventListener("change", draw);
  resize();

  return {
    orbit,
    replace(gltf: GlbScene, animated: boolean, joints: readonly string[], loop?: boolean) {
      let next: ReturnType<typeof stageAsset>;
      try {
        next = stageAsset(gltf, animated, joints, loop);
      } catch (error) {
        disposeGlb(gltf.scenes);
        throw error;
      }
      const last = asset;
      const lastTime = time;
      if (last) scene.remove(last.root, last.bones.lines);
      asset = next;
      if (next.duration) time = Math.min(time, next.duration);
      scene.add(next.root, next.bones.lines);
      try {
        draw();
      } catch (error) {
        scene.remove(next.root, next.bones.lines);
        next.dispose();
        asset = last;
        time = lastTime;
        if (last) scene.add(last.root, last.bones.lines);
        throw error;
      }
      last?.dispose();
      if (!next.duration) {
        playing = false;
        cancelAnimationFrame(frame);
      }
      previous = undefined;
      publish();
    },
    async video(signal: AbortSignal) {
      const current = asset;
      if (!current?.duration || current.duration > 60)
        throw new Error("Choose a clip up to 60 seconds.");
      const view = camera.clone();
      const ratio = canvas.width / canvas.height;
      const overlay = bones;
      const { recordMotion } = await import("./recordMotion.ts");
      const output = new WebGLRenderer({ antialias: true });
      try {
        output.setSize(
          2 * Math.round(640 * Math.min(1, ratio)),
          2 * Math.round(640 * Math.min(1, 1 / ratio)),
        );
        output.setClearColor(0x171b26);
        return await recordMotion(output.domElement, current.duration, (at) => {
          signal.throwIfAborted();
          if (disposed || asset !== current) throw new Error("Preview changed.");
          current.pose(at, false);
          current.bones.lines.visible = overlay;
          if (overlay) {
            current.root.updateMatrixWorld(true);
            current.bones.update();
          }
          output.render(scene, view);
        });
      } finally {
        output.dispose();
        output.forceContextLoss();
        draw();
      }
    },
    toggle() {
      if (!asset?.duration) return;
      playing = !playing;
      cancelAnimationFrame(frame);
      if (playing) {
        rest = false;
        if (time >= asset.duration) time = 0;
        previous = undefined;
        frame = requestAnimationFrame(tick);
      }
      draw();
      publish();
    },
    seek(value: number) {
      if (!asset?.duration) return;
      rest = false;
      time = Math.min(Math.max(0, value), asset.duration);
      draw();
      publish();
    },
    speed(value: number) {
      speed = value;
    },
    restPose() {
      rest = !rest;
      playing = false;
      cancelAnimationFrame(frame);
      draw();
      publish();
    },
    showBones() {
      bones = !bones;
      draw();
      publish();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      orbit.dispose();
      asset?.dispose();
      renderer.dispose();
    },
  };
}

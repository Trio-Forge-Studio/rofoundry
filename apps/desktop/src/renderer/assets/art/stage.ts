import {
  AnimationMixer,
  Bone,
  Box3,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  InstancedMesh,
  LatheGeometry,
  Light,
  LineBasicMaterial,
  LineSegments,
  LoopOnce,
  LoopRepeat,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Quaternion,
  Raycaster,
  Scene,
  SkinnedMesh,
  Vector2,
  Vector3,
  WebGLRenderer,
  type AnimationAction,
  type Object3D,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { disposeGlb, retarget } from "./glb.ts";
import { nameOf, splitParts, type Part } from "./parts.ts";

export type Glb = Pick<GLTF, "scene" | "scenes" | "animations">;
/** Roblox characters look along -Z, so the camera starts in front of them. */
const front = new Vector3(3, 1.75, -5).normalize();
const up = new Vector3(0, 1, 0);
const blend = 0.2;
const longestVideo = 60;

function skeleton(model: Object3D, jointNames: readonly string[]) {
  const named = new Set(jointNames);
  const joints = new Set<Object3D>();
  model.traverse((node) => {
    if (node instanceof Bone || named.has(nameOf(node))) joints.add(node);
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
  lines.renderOrder = 2;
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

function jointBox(joints: Iterable<Object3D>) {
  const box = new Box3();
  for (const joint of joints) box.expandByPoint(joint.getWorldPosition(new Vector3()));
  return box;
}

function measure(model: Object3D, joints: Iterable<Object3D>) {
  const box = new Box3().setFromObject(model, true);
  if (box.isEmpty()) box.copy(jointBox(joints));
  if (box.isEmpty()) throw new Error("GLB has no geometry or joints");
  if (!Number.isFinite(box.getSize(new Vector3()).length() + box.min.lengthSq()))
    throw new Error("GLB has invalid bounds");
  return box;
}

function prepare(model: Object3D) {
  model.traverse((node) => {
    if (node instanceof Light) node.visible = false;
    if (!(node instanceof Mesh)) return;
    node.castShadow = true;
    node.receiveShadow = true;
    // The bounds of a skinned mesh are those of its rest pose.
    if (node instanceof SkinnedMesh) node.frustumCulled = false;
  });
}

function lights() {
  const key = new DirectionalLight(0xfff0de, 2.3);
  key.position.set(-3, 7, -4);
  const rim = new DirectionalLight(0xbad8ff, 1.6);
  rim.position.set(3, 3, 4);
  return { key, all: [new HemisphereLight(0xffffff, 0xadc2ef, 1.65), key, rim] };
}

/** A round plinth of radius 1 with a ring of marks. The large mark shows the front. */
function plinth() {
  const depth = 0.07;
  const profile = [
    [0, -depth],
    [0.975, -depth],
    [0.99, -depth + 0.01],
    [1, -0.02],
    [0.985, -0.005],
    [0.97, 0],
    [0, 0],
  ].map(([x, y]) => new Vector2(x, y));
  const stone = new MeshStandardMaterial({ roughness: 0.95 });
  const base = new Mesh(new LatheGeometry(profile, 96), stone);
  base.receiveShadow = true;
  const count = 32;
  const accent = new MeshBasicMaterial();
  const marks = new InstancedMesh(new BoxGeometry(0.03, 0.012, 0.022), accent, count);
  const turn = new Quaternion();
  for (let mark = 0; mark < count; mark++) {
    const angle = (mark / count) * Math.PI * 2;
    const large = mark === 0 ? 2.6 : 1;
    marks.setMatrixAt(
      mark,
      new Matrix4().compose(
        new Vector3(-Math.sin(angle) * 0.9, 0, -Math.cos(angle) * 0.9),
        turn.setFromAxisAngle(up, angle),
        new Vector3(large, 1, mark === 0 ? 1.5 : 1),
      ),
    );
  }
  const root = new Group().add(base, marks);
  return {
    root,
    stone,
    accent,
    dispose() {
      base.geometry.dispose();
      marks.geometry.dispose();
      marks.dispose();
      stone.dispose();
      accent.dispose();
    },
  };
}

/** Moves the camera back along one direction until every corner of the box is visible. */
function distanceTo(box: Box3, target: Vector3, direction: Vector3, camera: PerspectiveCamera) {
  const right = new Vector3().crossVectors(up, direction).normalize();
  const top = new Vector3().crossVectors(direction, right);
  const vertical = Math.tan((camera.fov * Math.PI) / 360);
  const corner = new Vector3();
  let distance = 0;
  for (let index = 0; index < 8; index++) {
    corner
      .set(
        index & 1 ? box.max.x : box.min.x,
        index & 2 ? box.max.y : box.min.y,
        index & 4 ? box.max.z : box.min.z,
      )
      .sub(target);
    distance = Math.max(
      distance,
      corner.dot(direction) +
        Math.max(
          Math.abs(corner.dot(top)) / vertical,
          Math.abs(corner.dot(right)) / (vertical * camera.aspect),
        ),
    );
  }
  return distance * 1.08;
}

let still: { canvas: HTMLCanvasElement; renderer: WebGLRenderer } | undefined;
/** Draws one small picture of a model, seen from the front. */
export function snapshotGlb(gltf: Glb) {
  still ??= (() => {
    const canvas = document.createElement("canvas");
    const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setSize(192, 192, false);
    return { canvas, renderer };
  })();
  try {
    prepare(gltf.scene);
    const box = measure(gltf.scene, []);
    const camera = new PerspectiveCamera(28, 1, 0.01, 10_000);
    const target = box.getCenter(new Vector3());
    camera.position
      .copy(target)
      .addScaledVector(front, distanceTo(box, target, front, camera) * 0.94);
    camera.lookAt(target);
    still.renderer.render(new Scene().add(...lights().all, gltf.scene), camera);
    return still.canvas.toDataURL("image/webp", 0.9);
  } finally {
    disposeGlb(gltf.scenes);
  }
}

type Subject = {
  model: Group;
  root: Group;
  gltf: Glb;
  mixer: AnimationMixer;
  parts: ReturnType<typeof splitParts>;
  bones: ReturnType<typeof skeleton>;
  /** At rest, in studs. */
  box: Box3;
  /** How far the body goes beyond its joints at rest. */
  flesh: { min: Vector3; max: Vector3 };
  scale: number;
  clips: Map<string, { action: AnimationAction; box: Box3 }>;
};

export type StageState = {
  /** The clip on stage. Without one, the model is in its rest pose. */
  clip: string | undefined;
  time: number;
  duration: number;
  playing: boolean;
};
export type StageInfo = {
  parts: readonly Part[];
  triangles: number;
  size: readonly [number, number, number];
  hasBones: boolean;
};
export const atRest: StageState = { clip: undefined, time: 0, duration: 0, playing: false };

export type Stage = ReturnType<typeof mountStage>;
export function mountStage(canvas: HTMLCanvasElement) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  const scene = new Scene();
  const { key, all: lamps } = lights();
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 3;
  const floor = plinth();
  scene.add(...lamps, floor.root);

  const camera = new PerspectiveCamera(32, 1, 0.05, 100);
  camera.position.copy(front).multiplyScalar(6);
  const orbit = new OrbitControls(camera, canvas);
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.14;
  orbit.rotateSpeed = 0.75;
  orbit.maxPolarAngle = Math.PI * 0.62;
  orbit.minDistance = 0.4;
  orbit.maxDistance = 30;

  const tint = new MeshBasicMaterial({
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const listeners = new Set<() => void>();
  let state = atRest;
  let subject: Subject | undefined;
  /** `own` holds the bounds of the character by itself, `box` those next to the model. */
  let compared: { root: Group; gltf: Glb; own: Box3; box: Box3 } | undefined;
  let action: AnimationAction | undefined;
  let speed = 1;
  let showBones = false;
  let backdrop = 0x232136;
  let untint: (() => void) | undefined;
  let marked: string | undefined;
  let blending = 0;
  /** Where the camera goes by itself. The person takes over as soon as they touch it. */
  let goal: { position: Vector3; target: Vector3 } | undefined;
  let framed = true;
  let filming = false;
  let frame = 0;
  let previous: number | undefined;
  let disposed = false;

  function publish(change: Partial<StageState>) {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }

  function draw() {
    if (!subject || disposed || filming) return;
    subject.bones.lines.visible = showBones;
    if (showBones) {
      subject.root.updateMatrixWorld(true);
      subject.bones.update();
    }
    renderer.render(scene, camera);
  }

  function tick(now: number) {
    frame = 0;
    if (disposed) return;
    const delta = previous === undefined ? 0 : Math.min((now - previous) / 1000, 0.1);
    previous = now;
    if (subject && !filming && (state.playing || blending > 0)) {
      blending = Math.max(0, blending - delta);
      subject.mixer.update(delta);
      if (action) publish({ time: action.time });
    }
    let moving = false;
    if (goal) {
      const step = 1 - Math.exp(-delta * 11);
      camera.position.lerp(goal.position, step);
      orbit.target.lerp(goal.target, step);
      moving = camera.position.distanceTo(goal.position) > 0.002;
      if (!moving) goal = undefined;
    }
    moving = orbit.update() || moving;
    draw();
    if (moving || state.playing || blending > 0) wake();
    else previous = undefined;
  }
  function wake() {
    if (!frame && !disposed) frame = requestAnimationFrame(tick);
  }

  /** What the camera must show, in the units of the scene. */
  function view() {
    const { box, scale, clips } = subject!;
    const clip = state.clip === undefined ? undefined : clips.get(state.clip);
    // Wings can be wide open at rest and folded in the clip.
    const all = (clip?.box ?? box).clone();
    if (compared) all.union(compared.box);
    const center = box.getCenter(new Vector3());
    all.min.sub(center).multiplyScalar(scale);
    all.max.sub(center).multiplyScalar(scale);
    const radius = floor.root.scale.x;
    const level = floor.root.position.y;
    all.expandByPoint(new Vector3(-radius * 0.56, level, -radius * 0.56));
    all.expandByPoint(new Vector3(radius * 0.56, level, radius * 0.56));
    return all;
  }
  function home(glide = true) {
    if (!subject) return;
    const box = view();
    const target = box.getCenter(new Vector3());
    const position = front
      .clone()
      .multiplyScalar(distanceTo(box, target, front, camera))
      .add(target);
    framed = true;
    if (glide) goal = { position, target };
    else {
      goal = undefined;
      camera.position.copy(position);
      orbit.target.copy(target);
    }
    wake();
  }

  function layout() {
    const { box, scale, root } = subject!;
    const size = box.getSize(new Vector3()).multiplyScalar(scale);
    const center = box.getCenter(new Vector3());
    root.scale.setScalar(scale);
    root.position.copy(center).multiplyScalar(-scale);
    let radius = Math.max(Math.hypot(size.x, size.z) * 0.42, size.y * 0.42);
    const level = (box.min.y - center.y) * scale;
    if (compared) {
      const guest = compared.own.getSize(new Vector3());
      const feet = compared.own.getCenter(new Vector3());
      const x = box.max.x + guest.x / 2 + Math.max(0.6, guest.x * 0.3);
      const shift = new Vector3(x - feet.x, box.min.y - compared.own.min.y, center.z - feet.z);
      compared.box = compared.own.clone().translate(shift);
      compared.root.position.copy(shift);
      radius = Math.max(radius, (compared.box.max.x - center.x) * scale * 1.1);
      root.add(compared.root);
    }
    floor.root.scale.setScalar(radius);
    floor.root.position.y = level;
    const reach = Math.max(radius, size.y) * 1.25;
    Object.assign(key.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach });
    key.shadow.camera.updateProjectionMatrix();
  }

  function resize() {
    const { clientWidth, clientHeight } = canvas;
    if (!clientWidth || !clientHeight) return;
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(clientWidth, clientHeight, false);
    if (framed) home(false);
    draw();
  }

  /** Stops a blend at its end, so that a time shows the exact pose of the clip. */
  function settle() {
    if (!subject || !action) return;
    blending = 0;
    for (const { action: other } of subject.clips.values()) if (other !== action) other.stop();
    const { time } = action;
    action.stopFading().setEffectiveWeight(1);
    action.enabled = true;
    action.paused = false;
    action.play();
    action.time = time;
  }
  function pose(time: number) {
    settle();
    if (!action || !subject) return;
    action.time = time;
    subject.mixer.update(0);
  }

  function mark(name: string | undefined) {
    if (name === marked && untint) return;
    untint?.();
    marked = name;
    untint = name === undefined ? undefined : subject?.parts.tint(name, tint);
    wake();
  }

  function clear() {
    if (!subject) return;
    untint?.();
    untint = undefined;
    marked = undefined;
    if (compared) subject.root.remove(compared.root);
    scene.remove(subject.root, subject.bones.lines);
    subject.mixer.stopAllAction();
    subject.mixer.uncacheRoot(subject.model);
    subject.bones.dispose();
    disposeGlb(subject.gltf.scenes);
    subject = undefined;
    action = undefined;
    blending = 0;
  }

  const ray = new Raycaster();
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  orbit.addEventListener("start", () => {
    goal = undefined;
    framed = false;
  });
  orbit.addEventListener("change", wake);

  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    state: () => state,

    /** Replaces the model. `keep` is for a new revision: the view and the moment stay. */
    show(gltf: Glb, joints: readonly string[], keep: boolean): StageInfo {
      let next: Subject;
      try {
        const model = gltf.scene;
        prepare(model);
        const bones = skeleton(model, joints);
        const box = measure(model, bones.joints);
        const size = box.getSize(new Vector3());
        const joined = jointBox(bones.joints);
        next = {
          flesh: joined.isEmpty()
            ? { min: new Vector3(), max: new Vector3() }
            : { min: box.min.clone().sub(joined.min), max: box.max.clone().sub(joined.max) },
          gltf,
          model,
          bones,
          box,
          root: new Group().add(model),
          parts: splitParts(model),
          mixer: new AnimationMixer(model),
          scale: 2 / (Math.max(size.x, size.y, size.z) || 2),
          clips: new Map(),
        };
      } catch (error) {
        disposeGlb(gltf.scenes);
        throw error;
      }
      clear();
      subject = next;
      next.mixer.addEventListener("finished", (event) => {
        if (event.action === action) publish({ playing: false });
      });
      scene.add(next.root, next.bones.lines);
      layout();
      if (!keep) {
        publish(atRest);
        home(false);
      }
      wake();
      const size = next.box.getSize(new Vector3());
      return {
        parts: next.parts.list,
        triangles: next.parts.list.reduce((sum, part) => sum + part.triangles, 0),
        size: [size.x, size.y, size.z],
        hasBones: next.bones.available,
      };
    },
    has: (id: string) => subject?.clips.has(id) ?? false,
    /** Gives the model a clip from another file with the same skeleton. */
    add(id: string, gltf: Glb, loop: boolean) {
      try {
        if (!subject || subject.clips.has(id)) return;
        const [clip] = retarget(gltf, subject.model);
        if (!clip || !Number.isFinite(clip.duration) || clip.duration <= 0)
          throw new Error("GLB has no playable animation");
        const { mixer, model, bones } = subject;
        const next = mixer.clipAction(clip);
        next.setLoop(loop ? LoopRepeat : LoopOnce, loop ? Infinity : 1);
        next.clampWhenFinished = true;
        // The joints show how far the clip goes, which the camera needs. A second mixer keeps the
        // pose on stage.
        const box = new Box3();
        const probe = new AnimationMixer(model);
        probe.clipAction(clip).play();
        const { parent } = model;
        parent?.remove(model);
        for (let step = 0; step < 8; step++) {
          probe.setTime((clip.duration * step) / 8);
          model.updateMatrixWorld(true);
          box.union(jointBox(bones.joints));
        }
        box.min.add(subject.flesh.min);
        box.max.add(subject.flesh.max);
        probe.stopAllAction();
        probe.uncacheRoot(model);
        parent?.add(model);
        subject.clips.set(id, { action: next, box });
      } finally {
        disposeGlb(gltf.scenes);
      }
    },
    /** Shows a clip, or the rest pose without one. `resume` keeps the moment and the pause. */
    play(id: string | undefined, resume = false) {
      if (!subject) return;
      const next = id === undefined ? undefined : subject.clips.get(id)?.action;
      if (id !== undefined && !next) return;
      const last = action;
      action = next;
      const { time, playing } = state;
      if (!next) {
        last?.fadeOut(blend);
        blending = last ? blend + 0.05 : 0;
        publish(atRest);
      } else {
        const { duration } = next.getClip();
        next.reset().setEffectiveTimeScale(speed).setEffectiveWeight(1).play();
        if (resume) {
          publish({ clip: id, duration, playing, time: Math.min(time, duration) });
          pose(state.time);
        } else {
          blending = blend;
          if (last !== next) last?.fadeOut(blend);
          next.fadeIn(blend);
          publish({ clip: id, duration, playing: true, time: 0 });
        }
      }
      if (framed) home();
      wake();
    },
    toggle() {
      if (!action || !subject) return;
      const playing = !state.playing;
      if (playing && state.time >= state.duration) {
        settle();
        action.reset();
      }
      publish({ playing, time: action.time });
      wake();
    },
    seek(time: number) {
      if (!action) return;
      pose(Math.min(Math.max(0, time), state.duration));
      publish({ time: action.time, playing: false });
      wake();
    },
    speed(value: number) {
      speed = value;
      action?.setEffectiveTimeScale(value);
    },
    home,
    zoom(factor: number) {
      const target = goal?.target ?? orbit.target.clone();
      const offset = (goal?.position ?? camera.position).clone().sub(target);
      offset.setLength(
        Math.min(Math.max(offset.length() * factor, orbit.minDistance), orbit.maxDistance),
      );
      goal = { target, position: offset.add(target) };
      framed = false;
      wake();
    },
    turn(horizontal: number, vertical: number) {
      goal = undefined;
      framed = false;
      orbit.rotateLeft(horizontal);
      orbit.rotateUp(vertical);
      wake();
    },
    bones(shown: boolean) {
      showBones = shown;
      wake();
    },
    /** Follows the light of the stage and the accent color of the canvas. */
    look(light: boolean) {
      backdrop = light ? 0xdcd8ee : 0x232136;
      const accent = getComputedStyle(canvas).color || "#ff789b";
      floor.stone.color.set(light ? 0xcfc9e4 : 0x9d92c4);
      floor.accent.color.setStyle(accent);
      tint.color.setStyle(accent);
      wake();
    },
    /** Stands a player character next to the model, to compare their sizes. */
    compare(gltf: Glb | undefined) {
      if (compared) {
        compared.root.removeFromParent();
        disposeGlb(compared.gltf.scenes);
        compared = undefined;
      }
      if (gltf) {
        prepare(gltf.scene);
        const own = new Box3().setFromObject(gltf.scene, true);
        compared = { gltf, own, box: own, root: new Group().add(gltf.scene) };
      }
      if (!subject) return;
      layout();
      home();
    },
    hide(names: ReadonlySet<string>) {
      subject?.parts.hide(names);
      wake();
    },
    mark,
    partAt(clientX: number, clientY: number) {
      if (!subject) return undefined;
      const area = canvas.getBoundingClientRect();
      ray.setFromCamera(
        new Vector2(
          ((clientX - area.left) / area.width) * 2 - 1,
          1 - ((clientY - area.top) / area.height) * 2,
        ),
        camera,
      );
      for (const mesh of subject.parts.meshes)
        if (mesh instanceof SkinnedMesh) {
          // Without this, a ray tests the pose of the last hit.
          mesh.computeBoundingSphere();
          mesh.computeBoundingBox();
        }
      const [hit] = ray.intersectObjects(subject.parts.meshes, false);
      return hit && subject.parts.at(hit);
    },
    /** The model alone, on a transparent background. */
    async photo() {
      const name = marked;
      mark(undefined);
      floor.root.visible = false;
      if (compared) compared.root.visible = false;
      draw();
      const blob = new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      floor.root.visible = true;
      if (compared) compared.root.visible = true;
      mark(name);
      draw();
      return blob;
    },
    async video(signal: AbortSignal) {
      const { clip, time, duration, playing } = state;
      const current = subject;
      if (!current || !action || duration > longestVideo) throw new Error("Nothing to film.");
      const name = marked;
      mark(undefined);
      const angle = camera.clone();
      const ratio = canvas.width / canvas.height;
      const { recordMotion } = await import("./recordMotion.ts");
      const output = new WebGLRenderer({ antialias: true });
      filming = true;
      try {
        output.shadowMap.enabled = true;
        output.setSize(
          2 * Math.round(640 * Math.min(1, ratio)),
          2 * Math.round(640 * Math.min(1, 1 / ratio)),
        );
        output.setClearColor(backdrop);
        return await recordMotion(output.domElement, duration, (at) => {
          signal.throwIfAborted();
          if (disposed || subject !== current || state.clip !== clip)
            throw new Error("Preview changed.");
          pose(at);
          if (showBones) {
            current.root.updateMatrixWorld(true);
            current.bones.update();
          }
          output.render(scene, angle);
        });
      } finally {
        filming = false;
        output.dispose();
        output.forceContextLoss();
        if (subject === current && state.clip === clip) {
          pose(time);
          publish({ playing, time });
          mark(name);
        }
        wake();
      }
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      orbit.dispose();
      clear();
      if (compared) disposeGlb(compared.gltf.scenes);
      floor.dispose();
      tint.dispose();
      key.dispose();
      renderer.dispose();
    },
  };
}

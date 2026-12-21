import {
  ACESFilmicToneMapping,
  Box3,
  BoxGeometry,
  CircleGeometry,
  Color,
  DirectionalLight,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  RingGeometry,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createMannequin } from "./mannequin.ts";
import type { PlaybackClip } from "@rofoundry/contracts/motion";
import { createRigGeometry, partBounds, type PartVolume } from "./rigGeometry.ts";
import { createSampler, skeleton } from "@rofoundry/contracts/motion";

const darkStage = {
  horizon: 0x141c29,
  floor: 0x2d3b50,
  grid: 0x7d99bd,
  shadow: 0x0b121e,
  marker: 0x8febee,
  markerCore: 0x1b2b3c,
  selected: 0xffc362,
};
const lightStage = {
  horizon: 0xd5dfe9,
  floor: 0xeff4f7,
  grid: 0x6b87a4,
  shadow: 0x334762,
  marker: 0x03677a,
  markerCore: 0xf1f8fc,
  selected: 0xa54200,
};

function createFloor(background: Color) {
  const uniforms = {
    horizon: { value: background },
    floor: { value: new Color() },
    grid: { value: new Color() },
  };
  const surface = new Mesh(
    new PlaneGeometry(400, 400),
    new ShaderMaterial({
      uniforms,
      toneMapped: false,
      vertexShader: `
        varying vec2 level;
        void main() {
          level = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 level;
        uniform vec3 horizon;
        uniform vec3 floor;
        uniform vec3 grid;

        float ruled(vec2 level, float spacing) {
          vec2 offset = abs(fract(level / spacing + 0.5) - 0.5) * spacing;
          vec2 width = max(fwidth(level), vec2(0.0001));
          vec2 lines = 1.0 - smoothstep(width * 0.15, width * 1.2, offset);
          lines *= 1.0 - smoothstep(spacing * 0.2, spacing * 0.6, width);
          return max(lines.x, lines.y);
        }

        void main() {
          float radius = length(level);
          float stage = 1.0 - smoothstep(0.0, 25.0, radius);
          float gridFade = 1.0 - smoothstep(5.5, 16.0, radius);
          float ring = 1.0 - smoothstep(0.0, max(0.035, fwidth(radius)), abs(radius - 3.25));
          float centerLine = min(abs(level.x), abs(level.y));
          float tick = 1.0 - smoothstep(0.015, 0.048, centerLine);
          tick *= smoothstep(3.13, 3.2, radius) * (1.0 - smoothstep(3.53, 3.65, radius));
          vec3 color = mix(horizon, floor, stage);
          float guide = (ruled(level, 1.0) * 0.24 + ruled(level, 0.25) * 0.045) * gridFade;
          color = mix(color, grid, clamp(guide + ring * 0.44 + tick * 0.5, 0.0, 0.8));
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }
      `,
    }),
  );
  surface.rotation.x = -Math.PI / 2;
  surface.position.y = -0.015;
  return { surface, uniforms };
}

function contactShadow(geometry: PlaneGeometry, color: Color) {
  const strength = { value: 0 };
  const mesh = new Mesh(
    geometry,
    new ShaderMaterial({
      uniforms: { ink: { value: color }, strength },
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      vertexShader: `
        varying vec2 brush;
        void main() {
          brush = 2.0 * uv - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 brush;
        uniform vec3 ink;
        uniform float strength;
        void main() {
          float edge = 1.0 - smoothstep(0.0, 1.0, dot(brush, brush));
          gl_FragColor = vec4(ink, strength * edge * edge);
          #include <colorspace_fragment>
        }
      `,
    }),
  );
  mesh.rotation.x = -Math.PI / 2;
  return { mesh, strength };
}

export function mountAnimation(canvas: HTMLCanvasElement, initialClip: PlaybackClip) {
  const gpu = new WebGLRenderer({ canvas, antialias: true });
  gpu.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  gpu.toneMapping = ACESFilmicToneMapping;
  gpu.toneMappingExposure = 1.08;

  const camera = new PerspectiveCamera(37, 1, 0.05, 1000);
  const orbit = new OrbitControls(camera, canvas);
  orbit.rotateSpeed = 0.78;
  orbit.minDistance = 0.65;
  orbit.maxDistance = 120;
  orbit.listenToKeyEvents(canvas);

  const scene = new Scene();
  const background = new Color();
  scene.background = background;
  const { surface, uniforms: floor } = createFloor(background);
  const key = new DirectionalLight(0xffeed9, 2.6);
  key.position.set(-3.8, 7, -5.3);
  const fill = new DirectionalLight(0xd0e6ff, 1.25);
  fill.position.set(5, 3, -0.6);
  const rim = new DirectionalLight(0xb7d8ff, 2.5);
  rim.position.set(1, 5, 5);
  scene.add(surface, key, fill, rim, new HemisphereLight(0xe4eeff, 0x8397bc, 1.8));

  const shadows = new Group();
  const shadowGeometry = new PlaneGeometry(2, 2);
  const shadowColor = new Color();
  const markerRing = new RingGeometry(0.68, 0.96, 32);
  const markerDot = new CircleGeometry(0.32, 24);
  const markerDisc = new CircleGeometry(1.13, 32);
  const markerMaterial = new MeshBasicMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const discMaterial = markerMaterial.clone();
  const selectedMaterial = markerMaterial.clone();
  const linksMaterial = new LineBasicMaterial({
    transparent: true,
    opacity: 0.45,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const box = new BoxGeometry(1.045, 1.045, 1.045);
  const outline = new LineSegments(
    new EdgesGeometry(box),
    new LineBasicMaterial({ depthWrite: false, toneMapped: false }),
  );
  box.dispose();
  outline.matrixAutoUpdate = false;
  outline.renderOrder = 2;
  scene.add(shadows, outline);

  function createAvatar(rig: "R6" | "R15") {
    const mannequin = createMannequin();
    const joints = skeleton(rig).map(({ joint, parent, size }) => {
      const half = size.clone().multiplyScalar(0.5);
      const volumes: readonly PartVolume[] = [{ shape: "Block", frame: new Matrix4().scale(size) }];
      return {
        joint,
        parent,
        body: mannequin.part(joint, size),
        bounds: new Box3(half.clone().negate(), half),
        volumes,
      };
    });
    return { ...mannequin, joints, bindBounds: undefined };
  }

  function createRig(clip: PlaybackClip) {
    const model = clip.rig === "Custom" ? createRigGeometry(clip.model) : createAvatar(clip.rig);
    const { bindBounds } = model;
    const center = bindBounds?.getCenter(new Vector3()) ?? new Vector3();
    const size = bindBounds?.getSize(new Vector3());
    const scale = size ? Math.max(size.x, size.y, size.z) / 5 : 1;
    const ground = Math.min(0, bindBounds?.min.y ?? 0);
    surface.position.set(center.x, ground - 0.015 * scale, center.z);
    surface.scale.setScalar(scale);
    // Keep an animated rig visible if it dips beneath its bind-pose floor.
    surface.material.depthWrite = clip.rig !== "Custom";
    surface.renderOrder = clip.rig === "Custom" ? -1 : 0;

    const markers = new Group();
    const parts = model.joints.map((part) => {
      const marker = new Group();
      const ring = new Mesh(markerRing, markerMaterial);
      const dot = new Mesh(markerDot, markerMaterial);
      const disc = new Mesh(markerDisc, discMaterial);
      marker.add(disc, ring, dot);
      markers.add(marker);
      const volumes = part.volumes.map((volume) => {
        const shadow = contactShadow(shadowGeometry, shadowColor);
        shadows.add(shadow.mesh);
        return { ...volume, shadow };
      });
      return {
        ...part,
        marker,
        ring,
        dot,
        disc,
        volumes,
      };
    });
    const links = new LineSegments(undefined, linksMaterial);
    const positions = new Float32BufferAttribute(new Float32Array(parts.length * 6), 3);
    links.geometry.setAttribute("position", positions);
    links.frustumCulled = false;
    links.renderOrder = 3;
    markers.add(links);
    scene.add(model.root, markers);
    return {
      root: model.root,
      markers,
      parts,
      links,
      positions,
      ground,
      scale,
      dispose() {
        model.dispose();
        markers.removeFromParent();
        links.geometry.dispose();
        for (const { volumes } of parts) {
          for (const { shadow } of volumes) {
            shadow.mesh.removeFromParent();
            shadow.mesh.material.dispose();
          }
        }
      },
    };
  }

  let current = initialClip;
  let rig = createRig(initialClip);
  let sample = createSampler(initialClip);
  let time = 0;
  let joints = false;
  let selected: string | null = null;
  let fitted = false;
  let hasSize = false;
  const world = new Vector3();
  const forward = new Vector3();
  const volumeWorld = new Matrix4();
  const volumeBounds = new Box3();
  const posedBounds = new Box3();

  function render() {
    if (!hasSize) return;
    surface.visible = shadows.visible = camera.position.y >= rig.ground;
    const worldPerPixel =
      (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, canvas.clientHeight);
    camera.getWorldDirection(forward);
    for (const { marker } of rig.parts) {
      if (!marker.visible) continue;
      const depth = world.subVectors(marker.position, camera.position).dot(forward);
      marker.scale.setScalar(Math.max(camera.near, depth) * worldPerPixel * 5);
      marker.quaternion.copy(camera.quaternion);
    }
    gpu.render(scene, camera);
  }

  function pose() {
    const samples = sample(time);
    rig.markers.visible = joints || selected !== null;
    rig.links.visible = joints;
    outline.visible = false;
    posedBounds.makeEmpty();
    let vertex = 0;
    for (const part of rig.parts) {
      const { joint, parent, body, marker, ring, dot, disc, volumes } = part;
      const frame = samples.get(joint)!;
      const active = joint === selected;
      body.matrix.copy(frame.world);
      body.matrixWorldNeedsUpdate = true;
      marker.position.copy(frame.pivot);
      marker.visible = joints || active;
      ring.material = dot.material = active ? selectedMaterial : markerMaterial;
      disc.scale.setScalar(active ? 1.65 : 1);
      ring.scale.copy(disc.scale);
      dot.scale.setScalar(active ? 1.36 : 1);
      disc.renderOrder = active ? 6 : 4;
      ring.renderOrder = dot.renderOrder = disc.renderOrder + 1;
      if (active && !part.bounds.isEmpty()) {
        outline.visible = true;
        outline.matrix
          .makeTranslation(part.bounds.getCenter(world))
          .scale(part.bounds.getSize(world))
          .premultiply(frame.world);
        outline.matrixWorldNeedsUpdate = true;
      }

      const parentFrame = parent === "HumanoidRootPart" ? undefined : samples.get(parent);
      if (joints && parentFrame) {
        rig.positions.setXYZ(
          vertex++,
          parentFrame.pivot.x,
          parentFrame.pivot.y,
          parentFrame.pivot.z,
        );
        rig.positions.setXYZ(vertex++, frame.pivot.x, frame.pivot.y, frame.pivot.z);
      }

      for (const { shape, frame: local, shadow } of volumes) {
        volumeWorld.multiplyMatrices(frame.world, local);
        partBounds(volumeBounds, shape, volumeWorld);
        posedBounds.union(volumeBounds);
        volumeBounds.getCenter(world);
        const lift = Math.max(0, volumeBounds.min.y - rig.ground);
        const spread = 0.32 * rig.scale + 0.2 * lift;
        shadow.mesh.visible = volumeBounds.max.y > rig.ground;
        shadow.mesh.position.set(
          world.x + 0.13 * lift,
          rig.ground - 0.01 * rig.scale,
          world.z + 0.19 * lift,
        );
        shadow.mesh.scale.set(
          (volumeBounds.max.x - volumeBounds.min.x) / 2 + spread,
          (volumeBounds.max.z - volumeBounds.min.z) / 2 + spread,
          1,
        );
        const height = lift / rig.scale;
        const opacity = 0.19 * Math.exp(-height * 0.49) + 0.25 * Math.exp(-height * 5);
        shadow.strength.value = opacity / Math.sqrt(volumes.length);
      }
    }
    rig.links.geometry.setDrawRange(0, vertex);
    rig.positions.needsUpdate = joints;
  }

  function setLight(light: boolean) {
    const colors = light ? lightStage : darkStage;
    background.setHex(colors.horizon);
    floor.floor.value.setHex(colors.floor);
    floor.grid.value.setHex(colors.grid);
    shadowColor.setHex(colors.shadow);
    markerMaterial.color.setHex(colors.marker);
    discMaterial.color.setHex(colors.markerCore);
    linksMaterial.color.setHex(colors.marker);
    selectedMaterial.color.setHex(colors.selected);
    outline.material.color.setHex(colors.selected);
    render();
  }

  function reset() {
    if (!hasSize) return;
    fitted = true;
    const custom = current.rig === "Custom";
    const bounds = custom ? posedBounds : new Box3().setFromObject(rig.root);
    bounds.getCenter(orbit.target);
    const direction = new Vector3(0.43, 0.26, -1).normalize();
    camera.position.copy(orbit.target).add(direction);
    camera.lookAt(orbit.target);
    const toView = camera.quaternion.clone().invert();
    const slope = Math.tan((camera.fov * Math.PI) / 360);
    const point = new Vector3();
    orbit.minDistance = custom ? Math.min(0.65, 0.65 * rig.scale) : 0.65;
    camera.near = custom ? Math.min(0.05, 0.05 * rig.scale) : 0.05;
    let distance = custom ? orbit.minDistance : 2;
    for (const x of [bounds.min.x, bounds.max.x]) {
      for (const y of [bounds.min.y, bounds.max.y]) {
        for (const z of [bounds.min.z, bounds.max.z]) {
          point.set(x, y, z).sub(orbit.target).applyQuaternion(toView);
          const fit = Math.max(Math.abs(point.x) / camera.aspect, Math.abs(point.y)) / slope;
          distance = Math.max(distance, point.z + Math.max(fit * 1.16, camera.near));
        }
      }
    }
    camera.position.copy(orbit.target).addScaledVector(direction, distance);
    camera.far = Math.max(1000, distance * 10);
    camera.updateProjectionMatrix();
    orbit.maxDistance = Math.max(120, distance * 5);
    if (!orbit.update()) render();
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = canvas;
    hasSize = width > 0 && height > 0;
    if (!hasSize) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    gpu.setSize(width, height, false);
    if (fitted) render();
    else reset();
  }

  function zoom(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "+" || event.key === "=") orbit.dollyIn(0.85);
    else if (event.key === "-") orbit.dollyOut(0.85);
    else return;
    event.preventDefault();
  }

  pose();
  setLight(false);
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  canvas.addEventListener("keydown", zoom);
  orbit.addEventListener("change", render);
  resize();

  return {
    draw(next: number, joint: string | null, showJoints: boolean) {
      time = next;
      selected = joint;
      joints = showJoints;
      pose();
      render();
    },
    setClip(next: PlaybackClip) {
      if (next === current) return;
      if (
        next.rig !== current.rig ||
        (next.rig === "Custom" && current.rig === "Custom" && next.model !== current.model)
      ) {
        rig.dispose();
        rig = createRig(next);
      }
      current = next;
      sample = createSampler(next);
      time = Math.min(time, next.duration);
      pose();
      render();
    },
    setLight,
    reset,
    dispose() {
      observer.disconnect();
      canvas.removeEventListener("keydown", zoom);
      orbit.removeEventListener("change", render);
      orbit.dispose();
      rig.dispose();
      for (const geometry of [
        surface.geometry,
        shadowGeometry,
        markerRing,
        markerDot,
        markerDisc,
        outline.geometry,
      ]) {
        geometry.dispose();
      }
      for (const material of [
        surface.material,
        markerMaterial,
        discMaterial,
        selectedMaterial,
        linksMaterial,
        outline.material,
      ]) {
        material.dispose();
      }
      gpu.dispose();
    },
  };
}

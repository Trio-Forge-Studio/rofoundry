import type { VfxLayer } from "@rofoundry/contracts";
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Mesh,
  ShaderMaterial,
  Vector3,
  type PerspectiveCamera,
} from "three";
import type { LayerFrame, FramePoint } from "@rofoundry/contracts/vfx";

const vertexShader = `
  attribute vec4 tint;
  varying vec4 pigment;
  varying vec2 coord;
  void main() {
    pigment = tint;
    coord = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }`;

const fragmentShader = `
  varying vec4 pigment;
  varying vec2 coord;
  uniform float emission;
  uniform int shape;

  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * .1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = smoothstep(vec2(0.), vec2(1.), fract(p));
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
               mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
  }
  float mask() {
    float r = length(coord);
    if (shape == 0) return 1. - smoothstep(.72, 1., abs(coord.x));
    if (shape == 1) return pow(max(1.-r,0.),2.6);
    if (shape == 2) return 1. - smoothstep(.05,1.,abs(coord.x)*5.+abs(coord.y));
    if (shape == 3) {
      float cloud = .55*noise(coord*3.) + .3*noise(coord*7.) + .15*noise(coord*15.);
      return (1.-smoothstep(.15,1.,r)) * smoothstep(.08,.75,cloud);
    }
    if (shape == 4) return exp(-48.*abs(r-.85)) + .2*exp(-12.*abs(r-.85));
    return 1.-smoothstep(.91,1.,r);
  }
  void main() {
    float a = pigment.a * min(1., mask());
    gl_FragColor = vec4(pigment.rgb * a, a * (1.-emission));
  }`;

const textureIds = { glow: 1, spark: 2, smoke: 3, ring: 4, disc: 5 };

function attribute(count: number, width: number) {
  return new BufferAttribute(new Float32Array(count * width), width).setUsage(DynamicDrawUsage);
}

// Adjacent left/right pairs form a strip. Each billboard starts its own strip.
function buffers(pairs: number, particles: boolean) {
  const geometry = new BufferGeometry();
  const position = attribute(pairs * 2, 3);
  const uv = attribute(pairs * 2, 2);
  const tint = attribute(pairs * 2, 4);
  geometry.setAttribute("position", position);
  geometry.setAttribute("uv", uv);
  geometry.setAttribute("tint", tint);
  const indices = [];
  for (let i = 0; i + 1 < pairs; i += particles ? 2 : 1) {
    const n = i * 2;
    indices.push(n, n + 1, n + 2, n + 2, n + 1, n + 3);
  }
  geometry.setIndex(indices);
  return { geometry, position, uv, tint };
}

// Charge a rotated sprite's projected area against a budget shared by the whole frame.
export function visibleParticles(
  points: LayerFrame,
  camera: PerspectiveCamera,
  budget: { screens: number; limited: boolean },
) {
  const delta = new Vector3();
  const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  const up = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
  const forward = new Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  const slope = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom;
  const visible: { point: FramePoint; depth: number }[] = [];
  for (const point of points) {
    if (!point.size || !point.opacity) continue;
    delta.fromArray(point.position).sub(camera.position);
    const depth = delta.dot(forward);
    if (depth < camera.near || depth > camera.far) continue;
    const height = depth * slope;
    if (
      Math.abs(delta.dot(right)) > height * camera.aspect + point.size / 2 ||
      Math.abs(delta.dot(up)) > height + point.size / 2
    )
      continue;
    const cost = Math.min(1, (point.size / (2 * height)) ** 2 / camera.aspect);
    if (cost > budget.screens) {
      budget.limited = true;
      continue;
    }
    budget.screens -= cost;
    visible.push({ point, depth });
  }
  return visible.toSorted((a, b) => b.depth - a.depth).map(({ point }) => point);
}

export function layerMesh(layer: VfxLayer) {
  const particles = layer.kind === "particles";
  const material = new ShaderMaterial({
    uniforms: {
      emission: { value: layer.lightEmission ?? 0 },
      shape: { value: particles ? textureIds[layer.texture] : 0 },
    },
    vertexShader,
    fragmentShader,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: DoubleSide,
  });
  material.forceSinglePass = true;
  let data = buffers(2, particles);
  const mesh = new Mesh(data.geometry, material);
  mesh.frustumCulled = false;
  const center = new Vector3(),
    across = new Vector3(),
    along = new Vector3();
  const right = new Vector3(),
    up = new Vector3(),
    view = new Vector3();

  function pair(index: number, point: FramePoint, y: number) {
    const rgb = Number.parseInt(point.color.slice(1), 16);
    for (const sign of [-1, 1]) {
      const vertex = index * 2 + (sign === 1 ? 1 : 0);
      data.position.setXYZ(
        vertex,
        center.x + sign * across.x,
        center.y + sign * across.y,
        center.z + sign * across.z,
      );
      data.uv.setXY(vertex, sign, y);
      data.tint.setXYZW(
        vertex,
        (rgb >> 16) / 255,
        ((rgb >> 8) & 255) / 255,
        (rgb & 255) / 255,
        point.opacity,
      );
    }
  }

  const previous = new Vector3();
  function update(
    frame: LayerFrame,
    camera: PerspectiveCamera,
    budget = { screens: 12, limited: false },
  ) {
    const points = particles ? visibleParticles(frame, camera, budget) : frame;
    const pairs = particles ? points.length * 2 : points.length;
    mesh.visible = pairs >= 2;
    if (!mesh.visible) return;
    if (pairs * 2 > data.position.count) {
      data.geometry.dispose();
      data = buffers(2 ** Math.ceil(Math.log2(pairs)), particles);
      mesh.geometry = data.geometry;
    }
    right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    previous.set(0, 0, 0);
    for (let i = 0; i < points.length; i++) {
      const point = points[i]!;
      center.fromArray(point.position);
      const radius = point.size / 2;
      if (particles) {
        const c = Math.cos(point.rotation) * radius,
          s = Math.sin(point.rotation) * radius;
        across.copy(right).multiplyScalar(c).addScaledVector(up, s);
        along.copy(up).multiplyScalar(c).addScaledVector(right, -s);
        center.sub(along);
        pair(i * 2, point, -1);
        center.addScaledVector(along, 2);
        pair(i * 2 + 1, point, 1);
      } else {
        across
          .fromArray((points[i + 1] ?? point).position)
          .sub(along.fromArray((points[i - 1] ?? point).position));
        across.cross(view.subVectors(camera.position, center)).normalize();
        if (across.lengthSq() === 0) across.copy(previous);
        if (across.dot(previous) < 0) across.negate();
        previous.copy(across);
        across.multiplyScalar(radius);
        pair(i, point, 0);
      }
    }
    data.geometry.setDrawRange(0, 6 * (particles ? points.length : pairs - 1));
    data.position.needsUpdate = data.tint.needsUpdate = data.uv.needsUpdate = true;
  }
  return {
    mesh,
    update,
    dispose() {
      data.geometry.dispose();
      material.dispose();
    },
  };
}

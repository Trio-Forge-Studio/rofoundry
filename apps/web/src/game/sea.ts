import { Color, Mesh, PlaneGeometry, ShaderMaterial, Vector2 } from "three";

import { lerp, type PaletteColors } from "./kit.ts";

const VERTEX = `
varying vec3 vWorld;
varying float vDepth;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vec4 eye = viewMatrix * world;
  vDepth = -eye.z;
  gl_Position = projectionMatrix * eye;
}`;

const FRAGMENT = `
varying vec3 vWorld;
varying float vDepth;
uniform vec3 uA, uB, uC, uD, uFog, uTint;
uniform float uTime, uTintAmount, uScale;
uniform vec2 uFogRange;

float random(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(random(i), random(i + vec2(1, 0)), f.x),
    mix(random(i + vec2(0, 1)), random(i + vec2(1, 1)), f.x),
    f.y);
}

float layers(vec2 p) {
  float sum = 0.0, weight = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += weight * noise(p);
    p = p * 2.03 + 17.1;
    weight *= 0.5;
  }
  return sum;
}

vec3 molten(float v) {
  vec3 c = mix(uA, uB, smoothstep(0.34, 0.50, v));
  c = mix(c, uC, smoothstep(0.52, 0.60, v));
  return mix(c, uD, smoothstep(0.65, 0.69, v));
}

void main() {
  vec2 p = vWorld.xz * vec2(0.045, 0.10) / uScale;
  p.x += uTime * 0.02;
  vec2 swirl = vec2(layers(p * 1.3 + uTime * 0.05), layers(p * 1.1 - uTime * 0.04 + 9.0));
  vec3 c = molten(layers(p + 1.7 * swirl));
  c = mix(c, uTint * (0.55 + 0.75 * dot(c, vec3(0.33))), uTintAmount);
  c = mix(c, uFog, smoothstep(uFogRange.x, uFogRange.y, vDepth));
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

/** The sea: flat bands of colour that flow like molten metal. `scale` is the size of the bands. */
export class Sea {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  readonly #uniforms = {
    uA: { value: new Color() },
    uB: { value: new Color() },
    uC: { value: new Color() },
    uD: { value: new Color() },
    uFog: { value: new Color() },
    uTime: { value: 0 },
    uFogRange: { value: new Vector2(40, 190) },
    uTint: { value: new Color("#fff") },
    uTintAmount: { value: 0 },
    uScale: { value: 1 },
  };

  constructor({ w = 700, h = 420, scale = 1 } = {}) {
    this.#uniforms.uScale.value = scale;
    const material = new ShaderMaterial({
      uniforms: this.#uniforms,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
    });
    this.mesh = new Mesh(new PlaneGeometry(w, h).rotateX(-Math.PI / 2), material);
    this.mesh.frustumCulled = false;
  }

  paint(colors: PaletteColors, time: number): void {
    const u = this.#uniforms;
    u.uA.value.copy(colors.seaA);
    u.uB.value.copy(colors.seaB);
    u.uC.value.copy(colors.seaC);
    u.uD.value.copy(colors.seaD);
    u.uFog.value.copy(colors.fog);
    u.uTime.value = time;
  }

  /** Moves the sea towards a colour of its own, or back to the palette when there is none. */
  tint(color: string | null, amount: number): void {
    const { uTint, uTintAmount } = this.#uniforms;
    if (color) uTint.value.set(color);

    uTintAmount.value = lerp(uTintAmount.value, color ? 0.9 : 0, amount);
  }

  fogRange(near: number, far: number): void {
    this.#uniforms.uFogRange.value.set(near, far);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

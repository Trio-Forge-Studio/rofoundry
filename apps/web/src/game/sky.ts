import { Color, Mesh, PlaneGeometry, ShaderMaterial, Vector2 } from "three";

import type { PaletteColors } from "./kit.ts";

const VERTEX = `
varying vec2 v;
void main() {
  v = uv;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`;

const FRAGMENT = `
varying vec2 v;
uniform vec3 uTop, uHorizon, uFog, uSun, uHalo;
uniform vec2 uSunAt;
uniform float uHorizonY, uSunRadius, uAspect, uStars, uTime;

float random(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  float k = smoothstep(1.0, uHorizonY, v.y);
  vec3 c = mix(uTop, uHorizon, k * k * 0.95);

  float d = length((v - uSunAt) * vec2(uAspect, 1.0));
  c = mix(c, uHalo, 0.75 * exp(-d * d / (uSunRadius * uSunRadius * 6.0)));
  c = mix(c, uSun, smoothstep(uSunRadius + 0.002, uSunRadius - 0.002, d));

  vec2 grid = v * vec2(uAspect, 1.0) * 46.0;
  vec2 id = floor(grid);
  float r = random(id);
  vec2 offset = 0.3 * (vec2(random(id + 3.0), random(id + 7.0)) - 0.5);
  float star = smoothstep(0.09, 0.03, length(fract(grid) - 0.5 - offset));
  float twinkle = 0.55 + 0.45 * sin(uTime * 1.7 + r * 90.0);
  c += uStars * step(0.93, r) * star * twinkle * smoothstep(0.4, 0.8, v.y);

  c = mix(c, uFog, smoothstep(uHorizonY + 0.13, uHorizonY, v.y));
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

/** The sky, its sun and its stars, painted behind everything. Places on it are 0 to 1 across the frame. */
export class Sky {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  readonly uniforms = {
    uTop: { value: new Color() },
    uHorizon: { value: new Color() },
    uFog: { value: new Color() },
    uSun: { value: new Color() },
    uHalo: { value: new Color() },
    uHorizonY: { value: 0.4 },
    uSunAt: { value: new Vector2(0.6, 0.5) },
    uSunRadius: { value: 0.16 },
    uAspect: { value: 1.6 },
    uStars: { value: 0 },
    uTime: { value: 0 },
  };

  constructor() {
    const material = new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      depthTest: false,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new Mesh(new PlaneGeometry(2, 2), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
  }

  paint(colors: PaletteColors, time: number): void {
    const u = this.uniforms;
    u.uTop.value.copy(colors.top);
    u.uHorizon.value.copy(colors.horizon);
    u.uFog.value.copy(colors.fog);
    u.uSun.value.copy(colors.sun);
    u.uHalo.value.copy(colors.halo);
    u.uTime.value = time;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

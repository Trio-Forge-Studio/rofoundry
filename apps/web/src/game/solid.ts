import { type Color, MeshStandardMaterial, type MeshStandardMaterialParameters } from "three";

interface SolidOptions {
  /** Lets each instance glow by its `aHeat` attribute, in this colour. The colour may change later. */
  heat?: Color;
  /** The heights where the mist starts and where it is thickest. */
  mist?: readonly [number, number];
}

/** The material of nearly everything: it sinks into coloured mist near the sea, and can carry heat. */
export function solid(
  parameters: MeshStandardMaterialParameters = {},
  { heat, mist = [-2, -13] }: SolidOptions = {},
): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 0.62, metalness: 0, ...parameters });
  const [mistTop, mistBottom] = mist;

  material.onBeforeCompile = (shader) => {
    if (heat) shader.uniforms.uHeat = { value: heat };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying float vWorldY;
        ${heat ? "attribute float aHeat; varying float vHeat;" : ""}`,
      )
      .replace(
        "#include <skinning_vertex>",
        `#include <skinning_vertex>
        vec4 mistPosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          mistPosition = instanceMatrix * mistPosition;
        #endif
        vWorldY = (modelMatrix * mistPosition).y;
        ${heat ? "vHeat = aHeat;" : ""}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying float vWorldY;
        ${heat ? "varying float vHeat; uniform vec3 uHeat;" : ""}`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        heat
          ? `totalEmissiveRadiance += mix(uHeat, vec3(1.0, 0.62, 0.72), smoothstep(0.7, 0.9, vHeat)) * vHeat * 0.8;
        diffuseColor.rgb = mix(diffuseColor.rgb, uHeat * 0.45, vHeat * 0.85);`
          : "",
      )
      .replace(
        "#include <fog_fragment>",
        `#ifdef USE_FOG
          float mistFactor = smoothstep(fogNear, fogFar, vFogDepth);
          mistFactor = max(mistFactor, 0.86 * smoothstep(${mistTop.toFixed(1)}, ${mistBottom.toFixed(1)}, vWorldY));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, mistFactor);
        #endif`,
      );
  };
  // three only tells materials apart by their parameters, not by what was replaced above.
  material.customProgramCacheKey = () => `solid ${heat !== undefined} ${mist.join()}`;
  return material;
}

import { DirectionalLight, type OrthographicCamera } from "three";

interface ShadowBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
  near?: number;
  far?: number;
}

/** A light from far away that casts shadows on a map of `size` by `size` pixels. */
export function sunlight(color: string, intensity: number, size: number): DirectionalLight {
  const light = new DirectionalLight(color, intensity);
  light.castShadow = true;
  light.shadow.mapSize.set(size, size);
  return light;
}

/** Sets which part of the scene the shadows of a light cover. */
export function shadowBox(light: DirectionalLight, box: ShadowBox): void {
  const camera: OrthographicCamera = light.shadow.camera;
  Object.assign(camera, box);
  camera.updateProjectionMatrix();
}

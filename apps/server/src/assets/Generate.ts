import type { AssetKind, AssetMime } from "@rofoundry/contracts";
export interface Input {
  readonly kind: AssetKind;
  readonly prompt: string;
  readonly seed: number;
  readonly reference?: {
    readonly bytes: Buffer;
    readonly mime: AssetMime;
    readonly prompt: string;
    readonly seed: number;
  };
  /** The script behind the 3D model that this one revises. */
  readonly previous?: string;
  /** The script that the thread's own agent wrote for a 3D model. */
  readonly script?: string;
}
export interface Output {
  readonly bytes: Buffer;
  readonly mime: AssetMime;
  readonly preview: string;
  readonly model: string;
  readonly name: string;
  /** The script that built a 3D model, kept so a revision can edit it. */
  readonly script?: string;
}

import type { AnimationClip, RigModel, RigMotion } from "@rofoundry/contracts";

export type RigPlayback = RigMotion & {
  readonly rig: "Custom";
  readonly model: RigModel;
  readonly bindPose: boolean;
};

export type PlaybackClip = AnimationClip | RigPlayback;

export function rigPlayback(model: RigModel, motion?: RigMotion): RigPlayback {
  return {
    rig: "Custom",
    model,
    bindPose: motion === undefined,
    name: motion?.name ?? model.name,
    duration: motion?.duration ?? 1,
    loop: motion?.loop ?? false,
    tracks: motion?.tracks ?? [],
  };
}

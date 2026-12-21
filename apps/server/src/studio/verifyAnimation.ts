import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { decodeAnimation, type AnimationClip } from "@rofoundry/contracts";
import { createSampler, rootHeight } from "@rofoundry/contracts/motion";
import { animationSheet, sheetTimes } from "../assets/AnimationSheet.ts";
import { type Take, verifyInGame } from "./verifyGame.ts";

// Plays clips in a real Studio, compares every joint with the preview and films them from its camera.
// Usage: node apps/server/src/studio/verifyAnimation.ts <output folder> [folder of .animation.json files]
const [output = "", source] = process.argv.slice(2);
const lead = 0.5;

const wave = (rig: AnimationClip["rig"], joints: AnimationClip["tracks"][number]["joint"][]) => ({
  version: 1 as const,
  name: `Wave ${rig}`,
  rig,
  duration: 1.2,
  loop: false,
  tracks: joints.map((joint, index) => ({
    joint,
    // Every joint turns on all three axes, so a wrong axis or order shows on each of them.
    keys: [
      { time: 0, rotation: [0, 0, 0] as const },
      {
        time: 0.4 + index / 50,
        rotation: [20 + index * 3, 15 - index * 4, index % 2 ? 40 : -35] as const,
        position: [0.1, index === 0 ? -0.3 : 0, 0.05] as const,
      },
      { time: 1.2, rotation: [0, 0, 0] as const },
    ],
  })),
});
const examples: Record<string, AnimationClip> = {
  "wave-r6": wave("R6", ["Torso", "Head", "Left Arm", "Right Arm", "Left Leg", "Right Leg"]),
  "wave-r15": wave("R15", [
    "LowerTorso",
    "UpperTorso",
    "Head",
    "LeftUpperArm",
    "RightUpperArm",
    "RightLowerArm",
    "RightHand",
    "LeftUpperLeg",
    "RightLowerLeg",
    "RightFoot",
  ]),
};

/** Where the preview puts every joint, relative to the root part, as CFrame components. */
function expected(clip: AnimationClip) {
  const sample = createSampler(clip);
  const height = rootHeight(clip.rig);
  // A looping clip is back at its start at the last moment.
  const times = sheetTimes(clip).slice(0, clip.loop ? -1 : undefined);
  return times.map((time) => ({
    time,
    joints: Object.fromEntries(
      [...sample(time)].map(
        ([
          joint,
          {
            world: { elements: m },
          },
        ]) => [
          joint,
          [m[12], m[13] - height, m[14], m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]],
        ],
      ),
    ),
  }));
}

async function take(slug: string, clip: AnimationClip): Promise<Take> {
  const { png, camera } = await animationSheet(clip);
  const scenario = `format = 1
summary = "Play ${slug} and compare it with the preview."

[[step]]
id = "ready"
timeout = 25
wait_for = [{ client = 'game.Players.LocalPlayer.Character ~= nil' }]

[[step]]
id = "compare"
arrange = { client = '''
task.spawn(function()
  local ok, message = pcall(function()
    local description = Instance.new("HumanoidDescription")
    description.HeadColor = Color3.fromRGB(240, 205, 120)
    description.TorsoColor = Color3.fromRGB(176, 184, 198)
    for _, limb in { "Arm", "Leg" } do
      description["Left" .. limb .. "Color"] = Color3.fromRGB(88, 152, 240)
      description["Right" .. limb .. "Color"] = Color3.fromRGB(240, 128, 72)
    end
    local rig = game.Players:CreateHumanoidModelFromDescription(description, Enum.HumanoidRigType.${clip.rig})
    rig.Name = "Rig"
    rig.HumanoidRootPart.Anchored = true
    rig:PivotTo(CFrame.new(0, 200, 0))
    rig.Parent = workspace
    if not rig.Humanoid:FindFirstChildOfClass("Animator") then Instance.new("Animator", rig.Humanoid) end
    local track = require(game.ReplicatedStorage.TS.animation).playAnimation("${slug}", rig)
    local deadline = os.clock() + 15
    while (track.Length == 0 or track.WeightCurrent < 0.999) and os.clock() < deadline do task.wait() end
    track:AdjustSpeed(0)
    local moments = game:GetService("HttpService"):JSONDecode([==[${JSON.stringify(expected(clip))}]==])
    local turned, moved, worst = 0, 0, "none"
    for _, moment in moments do
      track.TimePosition = math.min(moment.time, track.Length - 0.0001)
      for _ = 1, 3 do game:GetService("RunService").PreSimulation:Wait() end
      for joint, components in moment.joints do
        local real = rig.HumanoidRootPart.CFrame:ToObjectSpace(rig[joint].CFrame)
        local offset = real:ToObjectSpace(CFrame.new(table.unpack(components)))
        local _, angle = offset:ToAxisAngle()
        if math.deg(math.abs(angle)) > turned then
          turned, worst = math.deg(math.abs(angle)), joint .. " at " .. moment.time
        end
        moved = math.max(moved, offset.Position.Magnitude)
      end
    end
    workspace:SetAttribute("length", math.round(track.Length * 1000) / 1000)
    workspace:SetAttribute("turned", turned)
    workspace:SetAttribute("report", string.format("%.3f degrees off (%s), %.3f studs off", turned, worst, moved))
    print("VERIFY " .. workspace:GetAttribute("report"))
    track:Stop(0)
  end)
  if not ok then workspace:SetAttribute("failure", tostring(message)) end
  workspace:SetAttribute("finished", true)
end)
''' }

[[step]]
id = "check"
timeout = 60
wait_for = [{ client = 'workspace:GetAttribute("finished") == true' }]
expect = [
  { client = 'workspace:GetAttribute("failure") or "none"', equals = "none" },
  { client = 'workspace:GetAttribute("length")', equals = ${clip.duration} },
  { client = 'if workspace:GetAttribute("turned") < 0.5 then "matches" else workspace:GetAttribute("report")', equals = "matches" },
]

[[step]]
id = "play"
arrange = { client = '''
local rig = workspace.Rig
local origin = rig.HumanoidRootPart.Position
local camera = workspace.CurrentCamera
camera.CameraType = Enum.CameraType.Scriptable
camera.FieldOfView = ${camera.fieldOfView}
camera.CFrame = CFrame.lookAt(origin + Vector3.new(${camera.from.join()}), origin + Vector3.new(${camera.at.join()}))
for _, gui in game.Players.LocalPlayer.PlayerGui:GetChildren() do
  if gui:IsA("ScreenGui") then gui.Enabled = false end
end
local animation = require(game.ReplicatedStorage.TS.animation)
task.delay(${lead}, function() animation.playAnimation("${slug}", rig) end)
''' }

[[step]]
id = "take"
film = { seconds = ${Math.ceil(clip.duration + lead)} }
`;
  const file = `animations/${slug}.animation.json`;
  return { slug, preview: png, file, document: clip, scenario };
}

const takes = source
  ? (await readdir(source))
      .filter((file) => file.endsWith(".animation.json"))
      .map(async (file) =>
        take(
          file.slice(0, -".animation.json".length),
          decodeAnimation(await readFile(join(source, file), "utf8")),
        ),
      )
  : Object.entries(examples).map(([slug, clip]) => take(slug, clip));
await verifyInGame(output, await Promise.all(takes));

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { promisify } from "node:util";
import * as Schema from "effect/Schema";
import { AnimationMixer, LoopOnce, Matrix4, type Object3D, Quaternion, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { isSlug } from "../playtest/Scenario.ts";
import { type Take, verifyInGame } from "./verifyGame.ts";

// Usage: vp run verify:animation <output folder> [folder containing completed Blender jobs]
const [output = "", source] = process.argv.slice(2);
const blenderPackage = resolve("packages/art-blender");
const rootName = "HumanoidRootPart";
const rotationLimit = 0.5;
const translationLimit = 0.01;
const durationLimit = 0.001;
const lead = 0.5;

const rigType = Schema.Literals(["R6", "R15"]);
const n = Schema.Finite;
const frame = Schema.Tuple([n, n, n, n, n, n, n, n, n, n, n, n]);
const infoSchema = Schema.Struct({
  rig: rigType,
  duration: Schema.Finite,
  joints: Schema.NonEmptyArray(Schema.NonEmptyString),
  skeleton: Schema.Array(Schema.Struct({ name: Schema.NonEmptyString, rest: frame, part: frame })),
});
const jobSchema = Schema.Struct({ loop: Schema.Boolean });
const posesSchema = Schema.Array(
  Schema.Struct({ time: n, joints: Schema.Record(Schema.String, frame) }),
);

type Rig = typeof rigType.Type;
type Info = typeof infoSchema.Type;
type Poses = typeof posesSchema.Type;

function frameMatrix([x, y, z, r00, r01, r02, r10, r11, r12, r20, r21, r22]: typeof frame.Type) {
  return new Matrix4().set(r00, r01, r02, x, r10, r11, r12, y, r20, r21, r22, z, 0, 0, 0, 1);
}

async function json<T, E>(job: string, file: string, schema: Schema.Codec<T, E>) {
  return Schema.decodeSync(Schema.fromJsonString(schema))(await readFile(join(job, file), "utf8"));
}

async function generate(job: string, rig: Rig, loop: boolean) {
  await mkdir(job);
  await Promise.all([
    writeFile(
      join(job, "job.json"),
      JSON.stringify({ kind: "animation", preset: rig, name: basename(job), loop, seed: 1 }),
    ),
    cp(join(blenderPackage, "examples", `${rig}.py`), join(job, "edit.py")),
  ]);
  console.log("Building", basename(job), "in Blender");
  await promisify(execFile)(
    process.env.ROFOUNDRY_VERIFY_BLENDER ?? "blender",
    [
      "--background",
      "--factory-startup",
      "--disable-autoexec",
      "--python-exit-code",
      "1",
      "--python",
      join(blenderPackage, "runner.py"),
      "--",
      job,
    ],
    { windowsHide: true, timeout: 240_000, maxBuffer: 8 * 1024 * 1024 },
  );
}

function validatePoses({ duration, joints }: Info, poses: Poses) {
  assert(duration > 0 && duration + lead <= 30, "Invalid duration for the verification film.");
  assert.equal(new Set(joints).size, joints.length, "Duplicate joint names in info.json.");
  assert(poses.length >= 3, "Blender must provide the start, intermediate poses and the end.");
  assert.equal(poses[0]?.time, 0, "Missing the initial reference pose.");
  assert(Math.abs(poses.at(-1)!.time - duration) <= 1e-6, "Missing the final reference pose.");
  let previous = -1;
  for (const pose of poses) {
    assert(pose.time > previous, `Invalid reference time at ${pose.time} s.`);
    assert.equal(
      Object.keys(pose.joints).length,
      joints.length,
      `Wrong joint count at ${pose.time} s.`,
    );
    for (const joint of joints)
      assert(Object.hasOwn(pose.joints, joint), `Missing ${joint} at ${pose.time} s.`);
    previous = pose.time;
  }
}

async function compareGlb(bytes: Buffer, info: Info, poses: Poses) {
  const { animations, scene, parser } = await new GLTFLoader().parseAsync(
    Uint8Array.from(bytes).buffer,
    "",
  );
  const [clip] = animations;
  assert(animations.length === 1 && clip, "Expected exactly one animation in preview.glb.");

  // Three sanitizes spaces for animation tracks. Resolve the original exported names.
  const names = new Set([rootName, ...info.joints]);
  const nodes = new Map<string, Object3D>();
  scene.traverse((node) => {
    const index = parser.associations.get(node)?.nodes;
    if (index === undefined) return;
    const name: unknown = parser.json.nodes[index]?.name;
    if (typeof name !== "string" || !names.has(name)) return;
    assert(!nodes.has(name), `Duplicate GLB node for ${name}.`);
    nodes.set(name, node);
  });
  for (const name of names) assert(nodes.has(name), `No GLB node named ${name}.`);
  // The glTF exporter retains Blender's bone-local basis. Convert it before applying the part offset.
  const boneToRoblox = new Matrix4().makeRotationX(Math.PI / 2);
  const partOffsets = new Map(
    info.skeleton.map(({ name, rest, part }) => [
      name,
      boneToRoblox.clone().multiply(frameMatrix(rest).invert()).multiply(frameMatrix(part)),
    ]),
  );
  for (const name of info.joints) assert(partOffsets.has(name), `No bind frame for ${name}.`);
  const root = nodes.get(rootName)!;
  const mixer = new AnimationMixer(scene);
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const rootInverse = new Matrix4();
  const actual = new Matrix4();
  const position = new Vector3();
  const rotation = new Quaternion();
  const scale = new Vector3();
  const referenceRotation = new Quaternion();
  let worstRotation = { degrees: 0, joint: info.joints[0], time: 0 };
  let worstTranslation = { studs: 0, joint: info.joints[0], time: 0 };
  for (const { time, joints } of poses) {
    mixer.setTime(time);
    scene.updateMatrixWorld(true);
    rootInverse.copy(root.matrixWorld).multiply(boneToRoblox).invert();
    for (const joint of info.joints) {
      const reference = joints[joint]!;
      const [x, y, z] = reference;
      // The GLB animates skeleton pivots. Apply the bind offset to measure Roblox part centers.
      actual
        .multiplyMatrices(rootInverse, nodes.get(joint)!.matrixWorld)
        .multiply(partOffsets.get(joint)!);
      actual.decompose(position, rotation, scale);
      referenceRotation.setFromRotationMatrix(frameMatrix(reference)).normalize();
      const degrees = rotation.normalize().angleTo(referenceRotation) * (180 / Math.PI);
      const studs = Math.hypot(position.x - x, position.y - y, position.z - z);
      assert(
        Number.isFinite(degrees) && Number.isFinite(studs),
        `Invalid GLB pose for ${joint} at ${time} s.`,
      );
      if (degrees > worstRotation.degrees) worstRotation = { degrees, joint, time };
      if (studs > worstTranslation.studs) worstTranslation = { studs, joint, time };
    }
  }
  const pass =
    Math.abs(clip.duration - info.duration) <= durationLimit &&
    worstRotation.degrees <= rotationLimit &&
    worstTranslation.studs <= translationLimit;
  return {
    pass,
    duration: clip.duration,
    expectedDuration: info.duration,
    samples: poses.length,
    worstRotation,
    worstTranslation,
  };
}

function scenarioFor(slug: string, { rig, duration }: Info, loop: boolean) {
  return `format = 1
summary = "Compare ${slug} with Blender's evaluated poses and film the Roblox animation."

[[step]]
id = "ready"
timeout = 25
wait_for = [{ client = 'game.Players.LocalPlayer.Character ~= nil' }]

[[step]]
id = "compare"
arrange = { client = '''
task.spawn(function()
  local ok, message = pcall(function()
    local players = game:GetService("Players")
    local run = game:GetService("RunService")
    local description = Instance.new("HumanoidDescription")
    description.HeadColor = Color3.fromRGB(240, 205, 120)
    description.TorsoColor = Color3.fromRGB(176, 184, 198)
    for _, limb in { "Arm", "Leg" } do
      description["Left" .. limb .. "Color"] = Color3.fromRGB(88, 152, 240)
      description["Right" .. limb .. "Color"] = Color3.fromRGB(240, 128, 72)
    end
    local rig = players:CreateHumanoidModelFromDescription(description, Enum.HumanoidRigType.${rig})
    rig.Name = "Rig"
    rig.HumanoidRootPart.Anchored = true
    rig:PivotTo(CFrame.new(0, 200, 0))
    rig.Parent = workspace
    if not rig.Humanoid:FindFirstChildOfClass("Animator") then Instance.new("Animator", rig.Humanoid) end
    local track = assert(require(game.ReplicatedStorage.TS.animation).playAnimation("${slug}", rig))
    local deadline = os.clock() + 15
    while (track.Length == 0 or track.WeightCurrent < 0.999) and os.clock() < deadline do task.wait() end
    assert(track.Length > 0 and track.WeightCurrent >= 0.999, "Animation never loaded at full weight")
    assert(math.abs(track.Length - ${duration}) <= ${durationLimit}, "Unexpected Roblox duration: " .. track.Length)
    assert(track.Looped == ${loop}, "Unexpected Roblox loop flag: " .. tostring(track.Looped))
    track:AdjustSpeed(0)
    local fixture = require(game.ReplicatedStorage.Animations["${slug}.poses"])
    local moments = game:GetService("HttpService"):JSONDecode(fixture.data)
    for _, motor in rig:GetDescendants() do
      if motor:IsA("Motor6D") and motor.Part1 then
        assert(moments[1].joints[motor.Part1.Name], "Missing native joint " .. motor.Part1.Name)
      end
    end
    local turned, moved = 0, 0
    local worstTurn, worstMove = "none", "none"
    for _, moment in moments do
      track.TimePosition = math.min(moment.time, track.Length - 0.00001)
      for _ = 1, 2 do run.PreSimulation:Wait() end
      for joint, components in moment.joints do
        local real = rig.HumanoidRootPart.CFrame:ToObjectSpace(rig[joint].CFrame)
        local _, angle = real:ToObjectSpace(CFrame.new(table.unpack(components))):ToAxisAngle()
        local degrees = math.deg(math.abs(angle))
        local studs = (real.Position - Vector3.new(components[1], components[2], components[3])).Magnitude
        if degrees > turned then
          turned, worstTurn = degrees, joint .. " at " .. moment.time .. " s"
        end
        if studs > moved then
          moved, worstMove = studs, joint .. " at " .. moment.time .. " s"
        end
      end
    end
    local report = string.format("%.6f degrees (%s), %.6f studs (%s), %.6f seconds, %d poses",
      turned, worstTurn, moved, worstMove, track.Length, #moments)
    print("VERIFY " .. report)
    if track.Looped then
      local looped = false
      local connection = track.DidLoop:Connect(function() looped = true end)
      track.TimePosition = math.max(0, track.Length - 0.01)
      track:AdjustSpeed(1)
      deadline = os.clock() + 2
      while not looped and os.clock() < deadline do task.wait() end
      connection:Disconnect()
      assert(looped, "Looping track did not restart")
    end
    track:Stop(0)
    assert(turned <= ${rotationLimit} and moved <= ${translationLimit}, report)
  end)
  workspace:SetAttribute("result", if ok then "matches" else tostring(message))
end)
''' }

[[step]]
id = "check"
timeout = 60
wait_for = [{ client = 'workspace:GetAttribute("result") ~= nil' }]
expect = [{ client = 'workspace:GetAttribute("result")', equals = "matches" }]

[[step]]
id = "play"
arrange = { client = '''
local rig = workspace.Rig
local origin = rig.HumanoidRootPart.Position
local camera = workspace.CurrentCamera
camera.CameraType = Enum.CameraType.Scriptable
camera.FieldOfView = 35
camera.CFrame = CFrame.lookAt(origin + Vector3.new(5, 2, -11), origin + Vector3.new(0, -0.5, 0))
for _, gui in game.Players.LocalPlayer.PlayerGui:GetChildren() do
  if gui:IsA("ScreenGui") then gui.Enabled = false end
end
task.delay(${lead}, function() require(game.ReplicatedStorage.TS.animation).playAnimation("${slug}", rig) end)
''' }

[[step]]
id = "take"
film = { seconds = ${Math.ceil(duration + lead)} }
`;
}

async function prepareTake(job: string): Promise<{ take: Take; pass: boolean }> {
  const slug = basename(job);
  assert(isSlug(slug), `Use a scenario slug for the Blender job folder: ${slug}`);
  const [info, { loop }, poses, preview, glb, bytes] = await Promise.all([
    json(job, "info.json", infoSchema),
    json(job, "job.json", jobSchema),
    json(job, "poses.json", posesSchema),
    readFile(join(job, "sheet.png")),
    readFile(join(job, "preview.glb")),
    readFile(join(job, "export.rbxmx")),
  ]);
  validatePoses(info, poses);
  const report = await compareGlb(glb, info, poses).catch((error: unknown) => ({
    pass: false,
    error: String(error),
  }));
  console.log(slug, report.pass ? "Three PASS" : "Three FAIL", JSON.stringify(report));
  await writeFile(join(output, `${slug}-three.json`), JSON.stringify(report, null, 2));
  return {
    pass: report.pass,
    take: {
      slug,
      preview,
      file: `animations/${slug}.rbxmx`,
      bytes,
      fixtures: {
        [`animations/${slug}.poses.json`]: JSON.stringify({ data: JSON.stringify(poses) }),
      },
      syncCheck: `local animations = game.ReplicatedStorage.Animations
local sequence = animations:WaitForChild("${slug}", 3)
local poses = animations:WaitForChild("${slug}.poses", 3)
return sequence ~= nil and sequence:IsA("KeyframeSequence") and poses ~= nil and poses:IsA("ModuleScript")`,
      scenario: scenarioFor(slug, info, loop),
    },
  };
}

assert(output, "Pass an output folder outside the repository.");
await mkdir(output, { recursive: true });
const jobs = source ? undefined : await mkdtemp(join(tmpdir(), "rofoundry-blender-proof-"));
try {
  const takes: Awaited<ReturnType<typeof prepareTake>>[] = [];
  if (jobs) {
    const defaults = [
      { slug: "blender-r6", rig: "R6", loop: false },
      { slug: "blender-r15", rig: "R15", loop: false },
      { slug: "blender-r6-loop", rig: "R6", loop: true },
    ] as const;
    for (const { slug, rig, loop } of defaults) {
      const job = join(jobs, slug);
      // eslint-disable-next-line no-await-in-loop -- Keep each Blender render on its own.
      takes.push(await generate(job, rig, loop).then(() => prepareTake(job)));
    }
  } else {
    assert(source);
    const entries = await readdir(source, { withFileTypes: true });
    takes.push(
      ...(await Promise.all(
        entries
          .filter((entry) => entry.isDirectory())
          .map((entry) => prepareTake(resolve(source, entry.name))),
      )),
    );
  }
  assert(takes.length > 0, "No Blender job folders to verify.");
  await verifyInGame(
    output,
    takes.map((result) => result.take),
  );
  assert.deepEqual(
    takes.filter(({ pass }) => !pass).map(({ take }) => take.slug),
    [],
    "Three.js pose verification failed.",
  );
} finally {
  if (jobs) await rm(jobs, { recursive: true, force: true });
}

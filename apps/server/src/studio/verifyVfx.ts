import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { decodeVfx, exampleVfx, type Vfx } from "@rofoundry/contracts";
import { vfxSheet } from "../assets/VfxSheet.ts";
import { type Take, verifyInGame } from "./verifyGame.ts";

// Plays effects in a real Studio from the preview's camera and saves both sheets side by side.
// Usage: node apps/server/src/studio/verifyVfx.ts <output folder> [folder of .vfx.json files]
const [output = "", source] = process.argv.slice(2);
const lead = 0.5;

async function take(slug: string, effect: Vfx): Promise<Take> {
  const { png, camera } = await vfxSheet(effect);
  const scenario = `format = 1
summary = "Play ${slug} from the preview's camera."

[[step]]
id = "ready"
timeout = 25
wait_for = [{ client = 'game.Players.LocalPlayer.Character ~= nil' }]

[[step]]
id = "play"
arrange = { client = '''
local lighting = game:GetService("Lighting")
lighting.ClockTime = 0
lighting.Ambient = Color3.new()
local origin = Vector3.new(0, 200, 0)
local camera = workspace.CurrentCamera
camera.CameraType = Enum.CameraType.Scriptable
camera.FieldOfView = ${camera.fieldOfView}
camera.CFrame = CFrame.lookAt(origin + Vector3.new(${camera.from.join()}), origin + Vector3.new(${camera.at.join()}))
for _, gui in game.Players.LocalPlayer.PlayerGui:GetChildren() do
  if gui:IsA("ScreenGui") then gui.Enabled = false end
end
local vfx = require(game.ReplicatedStorage.TS.vfx)
task.delay(${lead}, function() vfx.playVfx("${slug}", origin) end)
''' }

[[step]]
id = "take"
film = { seconds = ${Math.ceil(effect.duration + lead)} }
`;
  return { slug, preview: png, file: `vfx/${slug}.vfx.json`, document: effect, scenario };
}

const takes = source
  ? (await readdir(source))
      .filter((file) => file.endsWith(".vfx.json"))
      .map(async (file) =>
        take(
          file.slice(0, -".vfx.json".length),
          decodeVfx(await readFile(join(source, file), "utf8")),
        ),
      )
  : [take("binary-star", exampleVfx)];
await verifyInGame(output, await Promise.all(takes));

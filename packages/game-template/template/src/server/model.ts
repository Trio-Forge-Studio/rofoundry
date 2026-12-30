import { InsertService, ServerStorage } from "@rbxts/services";

interface AcceptedModel {
  readonly modelId: string;
  readonly sha256: string;
}

/** Loads the accepted Roblox model by slug. Parent the returned model to place it in the game. */
export function loadModel(name: string): Model | undefined {
  const source = ServerStorage.WaitForChild("Models").FindFirstChild(`${name}.roblox`);
  if (!source?.IsA("ModuleScript")) {
    warn(`No accepted Roblox model at models/${name}.roblox.json`);
    return undefined;
  }
  const { modelId } = require(source) as AcceptedModel;
  const id = tonumber(modelId);
  assert(
    id !== undefined && id > 0 && string.format("%.0f", id) === modelId,
    `Invalid model ID for ${name}`,
  );
  const container = InsertService.LoadAsset(id);
  const children = container.GetChildren();
  const model = children[0];
  // The FBX model owns the AnimationController. LoadAsset wraps it in another Model.
  if (children.size() === 1 && model?.IsA("Model")) {
    model.Parent = undefined;
    container.Destroy();
    return model;
  }
  return container;
}

/** Attach a rigid prop by its pivot. The offset is relative to the chosen avatar part. */
export function equipModel(
  name: string,
  character: Model,
  partName: string,
  offset = new CFrame(),
) {
  const part = character.FindFirstChild(partName);
  assert(part?.IsA("BasePart"), `Missing avatar part ${partName}`);
  const model = loadModel(name);
  if (!model) return undefined;
  if (!part.IsDescendantOf(character)) {
    model.Destroy();
    return undefined;
  }
  model.PivotTo(part.CFrame.mul(offset));
  for (const piece of model.GetDescendants()) {
    if (!piece.IsA("BasePart")) continue;
    piece.Anchored = false;
    piece.Massless = true;
    piece.CanCollide = false;
    piece.CanTouch = false;
    piece.CanQuery = false;
    const weld = new Instance("WeldConstraint");
    weld.Part0 = part;
    weld.Part1 = piece;
    weld.Parent = piece;
  }
  model.Parent = character;
  return model;
}

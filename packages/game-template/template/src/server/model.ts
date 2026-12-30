import { AssetService, InsertService, RunService, ServerStorage } from "@rbxts/services";

/** The upload that the hub records at models/<slug>.roblox.json when it publishes. */
interface UploadedModel {
  readonly modelId: string;
  readonly sha256: string;
}
type Triple = [number, number, number];
type Frame = [...Triple, ...Triple, ...Triple, ...Triple];
/** The geometry that the hub writes to models/<slug>.draft.json for Studio. Git ignores it. */
interface DraftModel {
  readonly bones: ReadonlyArray<{
    readonly name: string;
    /** The index of the parent bone, or -1 for the root part. */
    readonly parent: number;
    readonly frame: Frame;
  }>;
  readonly textures: ReadonlyArray<{
    readonly width: number;
    readonly height: number;
    readonly pixels: string;
  }>;
  readonly parts: ReadonlyArray<{
    readonly name: string;
    readonly rigged: boolean;
    readonly texture?: number;
    readonly mesh: string;
  }>;
}

const EncodingService = game.GetService("EncodingService");
const decode = (text: string) => EncodingService.Base64Decode(buffer.fromstring(text));

/** Makes edited content visible to every player in a playtest. */
function freeze(object: EditableMesh | EditableImage): Content {
  const [result, content] = AssetService.CreateDataModelContentAsync(
    Content.fromObject(object),
  ) as LuaTuple<[Enum.CreateContentResult, Content]>;
  assert(result === Enum.CreateContentResult.Success, `Studio refused a mesh: ${result.Name}`);
  (object as EditableMesh).Destroy();
  return content;
}

function draftPart(draft: DraftModel, source: DraftModel["parts"][number], frames: CFrame[]) {
  const mesh = AssetService.CreateEditableMesh();
  const bones = new Array<number>();
  if (source.rigged)
    draft.bones.forEach(({ name, parent }, index) =>
      bones.push(
        mesh.AddBone({
          Name: name,
          ParentId: parent >= 0 ? bones[parent] : undefined,
          CFrame: frames[index],
          Virtual: false,
        }),
      ),
    );
  const data = decode(source.mesh);
  let at = 0;
  const u32 = () => {
    at += 4;
    return buffer.readu32(data, at - 4);
  };
  const u16 = () => {
    at += 2;
    return buffer.readu16(data, at - 2);
  };
  const u8 = () => {
    at += 1;
    return buffer.readu8(data, at - 1);
  };
  const f32 = () => {
    at += 4;
    return buffer.readf32(data, at - 4);
  };
  const read = <T extends defined>(count: number, item: () => T) => {
    const items = new Array<T>();
    for (let i = 0; i < count; i++) items.push(item());
    return items;
  };
  const counts = read(5, u32);
  let low = new Vector3(math.huge, math.huge, math.huge);
  let high = low.mul(-1);
  const vertices = read(counts[0], () => {
    const position = new Vector3(f32(), f32(), f32());
    low = low.Min(position);
    high = high.Max(position);
    const vertex = mesh.AddVertex(position);
    if (source.rigged) {
      const joints = read(4, u16);
      const weights = read(4, u16);
      const used = [0, 1, 2, 3].filter((slot) => weights[slot] > 0);
      mesh.SetVertexBones(
        vertex,
        used.map((slot) => bones[joints[slot]]),
      );
      mesh.SetVertexBoneWeights(
        vertex,
        used.map((slot) => weights[slot] / 65535),
      );
    }
    return vertex;
  });
  const normals = read(counts[1], () => mesh.AddNormal(new Vector3(f32(), f32(), f32())));
  const uvs = read(counts[2], () => mesh.AddUV(new Vector2(f32(), f32())));
  const colors = read(counts[3], () => mesh.AddColor(Color3.fromRGB(u8(), u8(), u8()), 1));
  for (let i = 0; i < counts[4]; i++) {
    const [a, b, c] = [read(4, u16), read(4, u16), read(4, u16)];
    const face = mesh.AddTriangle(vertices[a[0]], vertices[b[0]], vertices[c[0]]);
    mesh.SetFaceNormals(face, [normals[a[1]], normals[b[1]], normals[c[1]]]);
    mesh.SetFaceUVs(face, [uvs[a[2]], uvs[b[2]], uvs[c[2]]]);
    mesh.SetFaceColors(face, [colors[a[3]], colors[b[3]], colors[c[3]]]);
  }
  const part = AssetService.CreateMeshPartAsync(freeze(mesh));
  part.Name = source.name;
  part.CFrame = new CFrame(low.add(high).div(2));
  return part;
}

/** Builds the Model that Roblox makes from the same upload, with the same names, joints and pivot. */
function buildDraft(name: string, draft: DraftModel) {
  const model = new Instance("Model");
  model.Name = name;
  const frames = draft.bones.map(({ frame }) => new CFrame(...frame));
  const textures = draft.textures.map(({ width, height, pixels }) => {
    const size = new Vector2(width, height);
    const image = AssetService.CreateEditableImage({ Size: size });
    image.WritePixelsBuffer(Vector2.zero, size, decode(pixels));
    return freeze(image);
  });
  let root: Part | undefined;
  if (!draft.bones.isEmpty()) {
    root = new Instance("Part");
    root.Name = "RootPart";
    root.Size = new Vector3(2, 2, 1);
    root.Transparency = 1;
    root.Parent = model;
    model.PrimaryPart = root;
    const bones = new Array<Bone>();
    draft.bones.forEach((source, index) => {
      const bone = new Instance("Bone");
      bone.Name = source.name;
      bone.CFrame =
        source.parent >= 0 ? frames[source.parent].ToObjectSpace(frames[index]) : frames[index];
      bone.Parent = source.parent >= 0 ? bones[source.parent] : root;
      bones.push(bone);
    });
    new Instance("AnimationController").Parent = model;
  }
  for (const source of draft.parts) {
    const part = draftPart(draft, source, frames);
    if (source.texture !== undefined) part.TextureContent = textures[source.texture];
    if (root) {
      const joint = new Instance("Motor6D");
      joint.Name = `${source.name}Motor6D`;
      joint.Part0 = root;
      joint.Part1 = part;
      joint.C0 = part.CFrame;
      joint.Parent = part;
    }
    part.Parent = model;
  }
  // The importer keeps the origin of the scene as the pivot.
  if (!root) model.WorldPivot = new CFrame();
  return model;
}

function uploadedModel(name: string, { modelId }: UploadedModel) {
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

const prototypes = new Map<string, Model>();

/**
 * Returns a new copy of a model by slug. Studio builds the file of this worktree and a published
 * game loads its upload. The first call for a slug yields. Parent the copy to place it in the game.
 */
export function loadModel(name: string): Model | undefined {
  let prototype = prototypes.get(name);
  if (!prototype) {
    const folder = ServerStorage.WaitForChild("Models");
    const draft = RunService.IsStudio() ? folder.FindFirstChild(`${name}.draft`) : undefined;
    const upload = folder.FindFirstChild(`${name}.roblox`);
    if (draft?.IsA("ModuleScript")) prototype = buildDraft(name, require(draft) as DraftModel);
    else if (upload?.IsA("ModuleScript"))
      prototype = uploadedModel(name, require(upload) as UploadedModel);
    else {
      warn(`No model named ${name}. Build it with art_build.`);
      return undefined;
    }
    // A part tints its mesh colors, and new parts are gray.
    for (const piece of prototype.GetDescendants())
      if (piece.IsA("MeshPart")) piece.Color = new Color3(1, 1, 1);
    // A clip starts at HumanoidRootPart. Without that name, Roblox skips the poses of the first bone.
    const root = prototype.PrimaryPart;
    if (root && !prototype.FindFirstChild("HumanoidRootPart", true)) root.Name = "HumanoidRootPart";
    prototypes.set(name, prototype);
  }
  return prototype.Clone();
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

import { registry, messagesAtom } from "../i18n/runtime.ts";
import type {
  Asset,
  AssetGenerator,
  AssetKind,
  AssetRef,
  AssetRequest,
  AssetRevision,
  AssetSample,
  AssetSave,
  ProjectId,
  TextModel,
} from "@rofoundry/contracts";
import * as Atom from "effect/reactivity/Atom";

export type CreatorStart = { nonce: number; kind: AssetKind; asset?: Asset };

export const batchSizes = [1, 2, 4, 8] as const;
export const maxKept = 64;
export const generators = {
  thumbnail: ["chatgpt", "openai", "google"],
  icon: ["chatgpt", "openai", "google"],
  image: ["chatgpt", "openai", "google"],
  model: ["agent"],
  sound: ["elevenlabs"],
  music: ["elevenlabs"],
} as const satisfies Record<AssetKind, readonly [AssetGenerator, ...AssetGenerator[]]>;
export type SessionGenerator = (typeof generators)[AssetKind][number];

type Revision = { previous: AssetRef; source: AssetRevision; name: string };
type Batch = { prompt: string; results: readonly AssetSample[] };

export type CreationSession = {
  prompt: string;
  generator: SessionGenerator;
  count: AssetRequest["count"];
  reference: AssetSample | null;
  batches: readonly Batch[];
  selected: string | null;
  kept: readonly AssetSample[];
  saved: readonly string[];
  board: boolean;
  pending: "generate" | "save" | null;
  error: string;
};

type Creation = {
  kind: AssetKind;
  start: CreatorStart | null;
  completed: { start: CreatorStart | null; saved: readonly Asset[] } | null;
  tray: boolean;
  revision: Revision | null;
  sessions: Readonly<Record<string, CreationSession | undefined>>;
};

export const creatorState = Atom.family((_id: ProjectId) =>
  Atom.make<Creation>({
    kind: "thumbnail",
    start: null,
    completed: null,
    tray: false,
    revision: null,
    sessions: {},
  }).pipe(Atom.keepAlive),
);

export function canReference(kind: AssetKind, generator: AssetGenerator) {
  if (kind === "model" || kind === "sound" || kind === "music") return false;
  return generator === "chatgpt" || generator === "openai" || generator === "google";
}

export async function generateBatch(
  request: AssetRequest,
  generate: (request: AssetRequest) => Promise<readonly AssetSample[]>,
) {
  const results: AssetSample[] = [];
  try {
    await Array.fromAsync({ length: request.count }, async () => {
      results.push(...(await generate({ ...request, count: 1 })));
    });
    return { results, error: results.length ? "" : registry.get(messagesAtom).assets.noVariations };
  } catch (cause) {
    const reason =
      cause instanceof Error ? cause.message : registry.get(messagesAtom).assets.generationFailed;
    return {
      results,
      error: results.length
        ? registry.get(messagesAtom).assets.received(results.length, request.count, reason)
        : reason,
    };
  }
}

export function sessionKey({ kind, revision }: Creation) {
  return revision ? `${revision.previous.assetId}:${revision.previous.version}` : kind;
}

export function sessionFor(state: Creation, key = sessionKey(state)): CreationSession {
  const { kind, revision } = state;
  const source = revision?.source;
  const choices: readonly SessionGenerator[] = generators[kind];
  const generator = choices.find((choice) => choice === source?.generator) ?? generators[kind][0];
  return (
    state.sessions[key] ?? {
      prompt: source?.prompt ?? "",
      generator,
      count: 1,
      reference: null,
      batches: [],
      selected: source?.id ?? null,
      kept: [],
      saved: [],
      board: false,
      pending: null,
      error: "",
    }
  );
}

export function startCreation(state: Creation, start: CreatorStart): Creation {
  const asset = start.asset;
  if (!asset) return { ...state, start, completed: null, kind: start.kind, revision: null };
  const source = asset.revisions[0];
  return {
    ...state,
    start,
    completed: null,
    kind: asset.kind,
    tray: false,
    revision: {
      previous: { assetId: asset.id, version: source.version },
      source,
      name: asset.name,
    },
  };
}

export function makeRequest(
  kind: AssetKind,
  session: CreationSession,
  model?: TextModel,
): AssetRequest {
  const selection =
    kind === "model" || session.generator === "agent"
      ? { kind: "model" as const, generator: "agent" as const, ...(model && { model }) }
      : { kind, generator: session.generator };
  return {
    ...selection,
    prompt: session.prompt.trim(),
    count: session.count,
    ...(session.reference &&
    session.reference.kind === kind &&
    canReference(kind, session.generator)
      ? { reference: session.reference.id }
      : {}),
  };
}

export function toggleKept(session: CreationSession, sample: AssetSample, revision: boolean) {
  if (session.saved.includes(sample.id)) return session.kept;
  const existing = session.kept.some(({ id }) => id === sample.id);
  if (existing) return session.kept.filter(({ id }) => id !== sample.id);
  if (revision) return [sample];
  return session.kept.length < maxKept ? [...session.kept, sample] : session.kept;
}

export function saveItems(
  kept: readonly AssetSample[],
  catalog: readonly Asset[],
  revision: Revision | null,
): readonly AssetSave[] {
  if (revision) {
    const sample = kept[0];
    return sample
      ? [{ sampleId: sample.id, name: revision.name, previous: revision.previous }]
      : [];
  }
  const used = new Set(catalog.map(({ name }) => name.toLowerCase()));
  return kept.map((sample) => {
    let name = sample.name;
    for (let copy = 2; used.has(name.toLowerCase()); copy++) {
      const suffix = ` ${copy}`;
      name = sample.name.slice(0, 96 - suffix.length).trimEnd() + suffix;
    }
    used.add(name.toLowerCase());
    return { sampleId: sample.id, name };
  });
}

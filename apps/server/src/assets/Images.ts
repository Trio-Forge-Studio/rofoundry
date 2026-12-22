import * as Schema from "effect/Schema";
import { problem } from "../threads/Conversation.ts";
import { assetBlob } from "./AssetBlob.ts";
import { codexImage } from "./CodexImage.ts";
import type { Input, Output } from "./Generate.ts";
import { decodePng, encodePng, imagePreview, maxImageBytes, type Raster } from "./ImagePng.ts";

const openAIModel = "gpt-image-2.5-flare-2026-09-08";
const googleModel = "gemini-nano-banana-3";
const maxEncodedBytes = 4 * Math.ceil(maxImageBytes / 3);
const maxResponseBytes = maxEncodedBytes + 64 * 1024;
const composition = {
  thumbnail: "Create a 16:9 game thumbnail with a readable silhouette and a clear focal point.",
  icon: "Create a square game icon with one bold, legible subject and room around the edges.",
  image: "Create a square standalone game illustration.",
} as const;

function imageKind(kind: Input["kind"]) {
  if (kind === "image" || kind === "icon" || kind === "thumbnail") return kind;
  throw problem("Choose image, icon or thumbnail for image generation.");
}

function checkCancelled(signal: AbortSignal | undefined) {
  if (signal?.aborted) throw problem("Image generation was cancelled.");
}

function output(input: Input, model: string, bytes: Buffer, raster: Raster): Output {
  if (bytes.length > maxImageBytes) throw problem("The generated image exceeds 32 MiB.");
  const label = input.prompt
    .replace(/[<>:"/\\|?*\p{Cc}]/gu, " ")
    .trim()
    .replace(/\s+/gu, " ");
  const prefix = Array.from(label).slice(0, 40).join("");
  const boundary = prefix.lastIndexOf(" ");
  const name = (
    boundary > 0 && label.length > prefix.length && label[prefix.length] !== " "
      ? prefix.slice(0, boundary)
      : prefix
  )
    .trimEnd()
    .replace(/\.+$/u, "")
    .trimEnd();
  return {
    bytes,
    mime: "image/png",
    model,
    name: name || input.kind,
    preview: imagePreview(raster),
  };
}

function referenceImage(reference: NonNullable<Input["reference"]>) {
  const raster = reference.mime === "image/png" ? decodePng(reference.bytes) : undefined;
  if (!raster) throw problem("Choose a valid PNG image as the reference.");
  return raster;
}

function artBrief(kind: keyof typeof composition, input: Input) {
  return [
    composition[kind],
    input.reference ? "Use the attached image as a visual reference." : "",
    input.prompt,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Crops around the center when the provider chose another aspect ratio. Never stretches. */
function fitted(input: Input, model: string, bytes: Buffer, raster: Raster) {
  const [x, y] = input.kind === "thumbnail" ? ([16, 9] as const) : ([1, 1] as const);
  const units = Math.floor(Math.min(raster.width / x, raster.height / y));
  if (!units) throw problem("The generated image is too small.");
  const width = units * x;
  const height = units * y;
  if (width === raster.width && height === raster.height)
    return output(input, model, bytes, raster);
  const left = Math.floor((raster.width - width) / 2);
  const top = Math.floor((raster.height - height) / 2);
  const pixels = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    const offset = ((top + row) * raster.width + left) * 4;
    pixels.set(raster.pixels.subarray(offset, offset + width * 4), row * width * 4);
  }
  const cropped = { width, height, pixels };
  return output(input, model, encodePng(cropped), cropped);
}

export async function chatGPTImage(input: Input, signal: AbortSignal): Promise<Output> {
  const kind = imageKind(input.kind);
  checkCancelled(signal);
  if (input.reference) referenceImage(input.reference);
  const bytes = await codexImage(artBrief(kind, input), input.reference?.bytes, signal);
  checkCancelled(signal);
  const raster = decodePng(bytes);
  if (!raster) throw problem("Codex did not return a supported PNG.");
  return fitted(input, "codex-image-generation", bytes, raster);
}

async function readJson(response: Response): Promise<unknown> {
  if (!response.body) return undefined;
  const parts: Uint8Array[] = [];
  let length = 0;
  for await (const part of response.body) {
    length += part.length;
    if (length > maxResponseBytes) return undefined;
    parts.push(part);
  }
  return JSON.parse(Buffer.concat(parts, length).toString("utf8"));
}

const invalidKey = Schema.is(
  Schema.Struct({
    error: Schema.Struct({
      message: Schema.String.check(Schema.isStartingWith("API key not valid")),
    }),
  }),
);

/** Posts one image request and returns its JSON, or undefined when the body is unreadable. */
async function requestImage(
  provider: "OpenAI" | "Google",
  url: string,
  init: { headers: Record<string, string>; body: string | FormData },
  signal: AbortSignal | undefined,
) {
  const deadline = AbortSignal.timeout(180_000);
  const requestSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      ...init,
      signal: requestSignal,
      redirect: "error",
    });
  } catch {
    checkCancelled(signal);
    if (deadline.aborted) throw problem(`${provider} image generation timed out.`);
    throw problem(`Could not reach ${provider} image generation.`);
  }
  const { ok, status } = response;
  // Google answers an invalid key with 400, so that body has to be read.
  if (!ok && status !== 400) void response.body?.cancel().catch(() => undefined);
  const body = ok || status === 400 ? await readJson(response).catch(() => undefined) : undefined;
  checkCancelled(signal);
  if (deadline.aborted) throw problem(`${provider} image generation timed out.`);
  if (ok) return body;
  if (status === 401 || status === 403 || invalidKey(body))
    throw problem(`${provider} rejected the API key or model access.`);
  if (status === 429) throw problem(`${provider} reached its image API rate or quota limit.`);
  throw problem(`${provider} image generation failed (HTTP ${status}).`);
}

function providerRaster(provider: "OpenAI" | "Google", encoded: string | undefined) {
  if (!encoded || encoded.length > maxEncodedBytes)
    throw problem(`${provider} did not return valid PNG image data within 32 MiB.`);
  const bytes = Buffer.from(encoded, "base64");
  return { bytes, raster: decodePng(bytes) };
}

const isOpenAIReply = Schema.is(
  Schema.Struct({ data: Schema.NonEmptyArray(Schema.Struct({ b64_json: Schema.String })) }),
);

export async function openAIImage(
  key: string,
  input: Input,
  signal?: AbortSignal,
): Promise<Output> {
  const kind = imageKind(input.kind);
  checkCancelled(signal);
  if (!key)
    throw problem(
      "Add an OpenAI API key in Settings → Connectors or override it in Settings → Projects.",
    );
  const width = kind === "thumbnail" ? 1536 : 1024;
  const height = kind === "thumbnail" ? 864 : 1024;
  const fields = {
    model: openAIModel,
    prompt: `${composition[kind]}\n\n${input.prompt}`,
    n: 1,
    size: `${width}x${height}`,
    quality: "medium",
    output_format: "png",
  };
  const reference = input.reference;
  const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
  let body: string | FormData;
  if (reference) {
    referenceImage(reference);
    body = new FormData();
    for (const [field, value] of Object.entries(fields)) body.set(field, String(value));
    body.append("image[]", assetBlob(reference.bytes, "image/png"), "reference.png");
  } else {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(fields);
  }
  const endpoint = reference ? "edits" : "generations";
  const reply = await requestImage(
    "OpenAI",
    `https://api.openai.com/v1/images/${endpoint}`,
    { headers, body },
    signal,
  );
  const encoded = isOpenAIReply(reply) ? reply.data[0].b64_json : undefined;
  const { bytes, raster } = providerRaster("OpenAI", encoded);
  if (!raster || raster.width !== width || raster.height !== height)
    throw problem("OpenAI did not return a PNG at the requested size.");
  return output(input, openAIModel, bytes, raster);
}

const isGoogleReply = Schema.is(
  Schema.Struct({
    promptFeedback: Schema.optional(Schema.Struct({ blockReason: Schema.optional(Schema.String) })),
    candidates: Schema.optional(
      Schema.Array(
        Schema.Struct({
          finishReason: Schema.optional(Schema.String),
          content: Schema.optional(
            Schema.Struct({
              parts: Schema.optional(
                Schema.Array(
                  Schema.Struct({
                    thought: Schema.optional(Schema.Boolean),
                    inlineData: Schema.optional(Schema.Struct({ data: Schema.String })),
                  }),
                ),
              ),
            }),
          ),
        }),
      ),
    ),
  }),
);

/** Generates with Nano Banana. Only v1beta can return an opaque image as PNG. */
export async function googleImage(
  key: string,
  input: Input,
  signal?: AbortSignal,
): Promise<Output> {
  const kind = imageKind(input.kind);
  checkCancelled(signal);
  if (!key)
    throw problem(
      "Add a Google Gemini API key in Settings → Connectors or override it in Settings → Projects.",
    );
  const { reference } = input;
  if (reference) referenceImage(reference);
  const reply = await requestImage(
    "Google",
    `https://generativelanguage.googleapis.com/v1beta/models/${googleModel}:generateContent`,
    {
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { text: artBrief(kind, input) },
              ...(reference
                ? [
                    {
                      inlineData: {
                        mimeType: "image/png",
                        data: reference.bytes.toString("base64"),
                      },
                    },
                  ]
                : []),
            ],
          },
        ],
        generationConfig: {
          responseModalities: ["TEXT", "IMAGE"],
          imageConfig: { aspectRatio: kind === "thumbnail" ? "16:9" : "1:1", imageSize: "1K" },
          responseFormat: { image: { mimeType: "IMAGE_PNG" } },
        },
      }),
    },
    signal,
  );
  const { candidates, promptFeedback } = isGoogleReply(reply) ? reply : {};
  const candidate = candidates?.[0];
  const image = candidate?.content?.parts?.find((part) => part.inlineData && !part.thought);
  const refusal = promptFeedback?.blockReason ?? candidate?.finishReason;
  if (!image && refusal && refusal !== "STOP")
    throw problem(`Google returned no image (${refusal}). Change the prompt and try again.`);
  const { bytes, raster } = providerRaster("Google", image?.inlineData?.data);
  if (!raster) throw problem("Google did not return a supported PNG.");
  return fitted(input, googleModel, bytes, raster);
}

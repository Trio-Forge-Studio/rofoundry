import { createHash, createHmac } from "node:crypto";
import { join } from "node:path";
import { downloadsUrl } from "@rofoundry/contracts/release";
import { desktopDirectory } from "./electron.ts";

// Packaged builds download the story renderer on first use. The key carries the digest, so a
// new archive gets a new address and every installed build keeps the archive it was built with.
export const storyArchive = {
  file: join(desktopDirectory, "resources/r-interface-0.32.0.tar.gz"),
  sha256: "07a4a774b75a06c816adf713ad7a8ab9a6fb60df5d06f9f2aa32e5c9012ee6e2",
  key: "tools/r-interface-0.32.0-07a4a774b75a06c8.tar.gz",
};

export const downloadUrl = (key: string) => `${downloadsUrl}/${key}`;

export type Credentials = { accessKeyId: string; secretAccessKey: string };

const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) =>
  createHmac("sha256", key).update(data).digest();
const encodeSegment = (segment: string) =>
  encodeURIComponent(segment).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** Signs an S3 request with AWS Signature Version 4. R2 signs with the region `auto`. */
export function signRequest(input: {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: string | Uint8Array;
  credentials: Credentials;
  region: string;
  service: string;
  now: Date;
}) {
  const stamp = input.now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = stamp.slice(0, 8);
  const headers: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(input.headers).map(([name, value]) => [name.toLowerCase(), value.trim()]),
    ),
    host: input.url.host,
    "x-amz-date": stamp,
  };
  if (input.service === "s3") headers["x-amz-content-sha256"] = sha256(input.body);
  const names = Object.keys(headers).toSorted();
  const path = input.url.pathname
    .split("/")
    .map((segment) =>
      input.service === "s3" ? encodeSegment(decodeURIComponent(segment)) : segment,
    )
    .join("/");
  const query = [...input.url.searchParams]
    .map(([key, value]) => [encodeSegment(key), encodeSegment(value)] as const)
    .toSorted(([a, x], [b, y]) => (a === b ? (x < y ? -1 : 1) : a < b ? -1 : 1))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
  const canonical = [
    input.method,
    path || "/",
    query,
    names.map((name) => `${name}:${headers[name]}\n`).join(""),
    names.join(";"),
    headers["x-amz-content-sha256"] ?? sha256(input.body),
  ].join("\n");
  const scope = `${day}/${input.region}/${input.service}/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256(canonical)].join("\n");
  let key = hmac(`AWS4${input.credentials.secretAccessKey}`, day);
  for (const part of [input.region, input.service, "aws4_request"]) key = hmac(key, part);
  const signature = createHmac("sha256", key).update(toSign).digest("hex");
  headers["authorization"] =
    `AWS4-HMAC-SHA256 Credential=${input.credentials.accessKeyId}/${scope}, ` +
    `SignedHeaders=${names.join(";")}, Signature=${signature}`;
  delete headers["host"];
  return headers;
}

const origin = "https://rofoundry.invalid";

// A `next` search parameter must be a path on this site. Anything that could leave it, such as
// `//evil.example`, `/\evil.example` or a path with a tab the URL parser drops, is ignored.
export function safeNext(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.startsWith("/") || value.includes("\\")) return undefined;
  return URL.parse(value, origin)?.origin === origin && !value.startsWith("//") ? value : undefined;
}

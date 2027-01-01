// The site reads the cloud Worker's JSON field by field, so a page never holds a wrong type.
export const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value)) : {};
export const list = (value: unknown) => (Array.isArray(value) ? value.map(record) : []);
export const text = (value: unknown) => (typeof value === "string" ? value : "");
export const textOrNull = (value: unknown) => (typeof value === "string" ? value : null);
export const count = (value: unknown) => (typeof value === "number" ? value : 0);
export const countOrNull = (value: unknown) => (typeof value === "number" ? value : null);
export const oneOf = <T extends string>(options: readonly T[], value: unknown, fallback: T): T =>
  options.find((option) => option === value) ?? fallback;

/** The page number in a URL, whose search values are strings. The first page needs none. */
export function pageNumber(value: unknown) {
  const page = Math.floor(Number(value));
  return page > 1 && Number.isSafeInteger(page) ? page : undefined;
}

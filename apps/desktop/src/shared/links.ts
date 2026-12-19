/**
 * The address of a web page as the browser receives it, or undefined when the hub must not open it.
 * Every scheme but `http` and `https` is refused: the operating system would start whatever program
 * handles it. An address with a user name is refused too: `https://roblox.com@example.com` reads as
 * Roblox and opens example.com.
 */
export function webAddress(value: unknown): string | undefined {
  const url = typeof value === "string" ? URL.parse(value) : null;
  if (!url || (url.protocol !== "http:" && url.protocol !== "https:")) return undefined;
  return url.username || url.password ? undefined : url.href;
}

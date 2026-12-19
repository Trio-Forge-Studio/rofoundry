// The site Worker's bindings, declared in wrangler.jsonc. The full Workers runtime types would
// clash with the DOM types that the client code uses.
declare module "cloudflare:workers" {
  export const env: { API_ORIGIN: string };
}

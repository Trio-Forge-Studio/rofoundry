const id = "virtual:phosphor-catalog";
const weights = /-(thin|light|bold|fill|duotone)$/;

/** Serves the drawings of the regular weight by name, without the five other weights. */
export const phosphorCatalog = () => ({
  name: "rofoundry:phosphor-catalog",
  resolveId: (source: string) => (source === id ? "\0" + id : undefined),
  async load(source: string) {
    if (source !== "\0" + id) return undefined;
    const { icons: phosphor } = await import("@iconify-json/ph");
    const catalog = Object.fromEntries(
      Object.entries(phosphor.icons)
        .filter(([name]) => !weights.test(name))
        .map(([name, glyph]) => [name, glyph.body]),
    );
    return `export default JSON.parse(${JSON.stringify(JSON.stringify(catalog))})`;
  },
});

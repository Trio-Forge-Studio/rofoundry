declare module "virtual:phosphor-catalog" {
  /** SVG markup by icon name, drawn on a 256 by 256 grid. */
  const catalog: Readonly<Record<string, string>>;
  export default catalog;
}

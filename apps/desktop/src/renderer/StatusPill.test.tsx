import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { type PillFace, StatusPill } from "./StatusPill.tsx";

const face = (kind: PillFace["kind"], extra: Partial<PillFace> = {}): PillFace => ({
  kind,
  key: kind,
  icon: null,
  title: `the ${kind}`,
  ...extra,
});
const render = (...faces: (PillFace | undefined)[]) =>
  renderToStaticMarkup(<StatusPill faces={faces} />);

it("shows the most pressing face alone, whatever the order it was given", () => {
  const html = render(face("notice"), face("working"), undefined, face("problem"));
  expect(html).toContain("the problem");
  expect(html).not.toContain("the working");
  expect(html).not.toContain("the notice");
  expect(render(face("problem"), face("voice"), face("permission"))).toContain("the permission");
  expect(render(face("subagent"), face("voice"))).toContain("the voice");
  expect(render(face("working"), face("failed"), face("problem"))).toContain("the problem");
  expect(render(face("finished"), face("working"), face("failed"))).toContain("the failed");
});

it("opens a request on its own and keeps other details closed", () => {
  const detail = <p>rm -rf build</p>;
  for (const kind of ["permission", "subagent"] as const)
    expect(render(face(kind, { detail }))).toContain("rm -rf build");
  for (const kind of ["working", "problem"] as const) {
    const html = render(face(kind, { detail }));
    expect(html).not.toContain("rm -rf build");
    expect(html).toContain('aria-expanded="false"');
  }
});

it("draws nothing without a face", () => {
  expect(render(undefined)).not.toContain("pill-face");
});

import { useState } from "react";
import { useMode } from "../appearance.ts";

export function useStudioLight() {
  const mode = useMode();
  const [override, setOverride] = useState<boolean>();
  return [override ?? mode === "light", setOverride] as const;
}

export function StudioAxes() {
  return (
    <svg
      data-slot="studio-axes"
      className="pointer-events-none absolute top-2.5 right-2.5 size-[74px]"
      viewBox="-38 -38 76 76"
      aria-hidden="true"
    >
      {(["X", "Y", "Z"] as const).map((axis, i) => (
        <g key={axis} className={["text-axis-x", "text-axis-y", "text-axis-z"][i]}>
          <line stroke="currentColor" strokeWidth="2" />
          <circle r="3" fill="currentColor" opacity=".6" />
          <g>
            <circle r="8" fill="currentColor" />
            <text
              textAnchor="middle"
              y="3.5"
              fontSize="10"
              fontWeight="800"
              className="fill-on-ember"
            >
              {axis}
            </text>
          </g>
        </g>
      ))}
    </svg>
  );
}

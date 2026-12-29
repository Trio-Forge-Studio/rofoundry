import { useState } from "react";
import { useMode } from "../appearance.ts";

export function useStudioLight() {
  const mode = useMode();
  const [override, setOverride] = useState<boolean>();
  return [override ?? mode === "light", setOverride] as const;
}

export function StudioAxes() {
  return (
    <svg className="studio-axes" viewBox="-38 -38 76 76" aria-hidden="true">
      {(["X", "Y", "Z"] as const).map((axis, i) => (
        <g key={axis} color={["#ff718d", "#52dfab", "#7da4ff"][i]}>
          <line stroke="currentColor" strokeWidth="2" />
          <circle r="3" fill="currentColor" opacity=".6" />
          <g>
            <circle r="8" fill="currentColor" />
            <text textAnchor="middle" y="3.5" fontSize="10" fontWeight="800" fill="#171627">
              {axis}
            </text>
          </g>
        </g>
      ))}
    </svg>
  );
}

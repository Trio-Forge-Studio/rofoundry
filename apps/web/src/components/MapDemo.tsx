import { useMemo, type WheelEvent } from "react";

import { FeatureMap } from "../../../desktop/src/renderer/assets/FeatureMap.tsx";
import type { Messages as AppMessages } from "../../../desktop/src/renderer/i18n/en/index.ts";
import { projects as enProjects } from "../../../desktop/src/renderer/i18n/en/projects.ts";
import { projects as frProjects } from "../../../desktop/src/renderer/i18n/fr/projects.ts";
import { locales, useLocale, useMessages, type Locale, type Messages } from "@/i18n";
import { cn } from "@/lib/utils";

// The map shows the desktop app's own labels.
const appProjects: Record<Locale, AppMessages["projects"]> = { en: enProjects, fr: frProjects };

// A node is 36 pixels wide at full scale. A narrow map opens zoomed in, so each stays at least 24 wide.
const NODE_SCALE = 25 / 36;

type Text = Messages["demos"]["map"];
type Group = keyof Text["groups"];

/** Each feature of the Crystal Rush starter game, by its id, with its group. */
const FEATURES: Record<string, { key: keyof Text["features"]; group: Group }> = {
  "starting-score": { key: "startingScore", group: "progression" },
  "saved-progress": { key: "savedProgress", group: "progression" },
  "duplicate-protection": { key: "duplicateProtection", group: "economy" },
  "purchase-rewards": { key: "purchaseRewards", group: "economy" },
  "animated-numbers": { key: "animatedNumbers", group: "interface" },
  "score-display": { key: "scoreDisplay", group: "interface" },
  "tap-to-count": { key: "tapToCount", group: "gameplay" },
  "points-per-tap": { key: "pointsPerTap", group: "gameplay" },
};

/** The map the hub draws for the Crystal Rush starter game. */
const crystalRush = (text: Text) => ({
  incomplete: false,
  features: Object.entries(FEATURES).map(([id, { key, group }]) => ({
    id,
    name: text.features[key].name,
    group: text.groups[group],
    description: text.features[key].description,
  })),
  links: [
    { from: "saved-progress", to: "starting-score" },
    { from: "score-display", to: "saved-progress" },
    { from: "score-display", to: "animated-numbers" },
    { from: "tap-to-count", to: "saved-progress" },
    { from: "tap-to-count", to: "points-per-tap" },
    { from: "duplicate-protection", to: "saved-progress" },
    { from: "purchase-rewards", to: "duplicate-protection" },
  ],
});

/** The hub's game map, drawn by its own component. */
export function MapDemo({ className }: { className?: string }) {
  const locale = useLocale();
  const text = useMessages().demos.map;
  const map = useMemo(() => crystalRush(text), [text]);
  const t = { projects: appProjects[locale], tag: locales[locale].tag };
  // The page scrolls under the wheel. The zoom buttons zoom the map.
  const keepScroll = (event: WheelEvent) => event.stopPropagation();
  return (
    <section
      aria-label={t.projects.gameMap}
      onWheelCapture={keepScroll}
      className={cn(
        "desktop-app feature-map map-demo rounded-lg border border-[#ffffff26]",
        "h-[clamp(27rem,40vw,34rem)] text-left max-md:h-[32rem]",
        className,
      )}
    >
      <FeatureMap name={text.game} map={map} t={t} minScale={NODE_SCALE} />
    </section>
  );
}

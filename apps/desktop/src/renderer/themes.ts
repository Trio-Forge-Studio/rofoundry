import * as Schema from "effect/Schema";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

export const hex = Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/i));
export const Palette = Schema.Struct({
  canvas: hex,
  sidebar: hex,
  panel: hex,
  selection: hex,
  bubble: hex,
  text: hex,
  accent: hex,
  code: hex,
  success: hex,
  danger: hex,
  tones: Schema.optionalKey(
    Schema.Struct({
      chrome: Schema.optionalKey(hex),
      raised: Schema.optionalKey(hex),
      edge: Schema.optionalKey(hex),
      muted: hex,
      border: hex,
      input: hex,
      sidebarText: hex,
      sidebarMuted: hex,
      sidebarControl: hex,
      sidebarHover: hex,
      sidebarBorder: hex,
      warning: hex,
    }),
  ),
});
export type Palette = typeof Palette.Type;
export const modes = ["light", "dark"] as const;
export type Mode = (typeof modes)[number];
export const Theme = Schema.Struct({
  name: Schema.NonEmptyString.check(Schema.isTrimmed(), Schema.isMaxLength(32)),
  light: Palette,
  dark: Palette,
});
export type Theme = typeof Theme.Type;

const lilac: Palette = {
  canvas: "#ede8f8",
  sidebar: "#f9f7ff",
  panel: "#f9f7ff",
  selection: "#e5dcff",
  bubble: "#e8e2fa",
  text: "#271e3e",
  accent: "#7651d3",
  code: "#5544ac",
  success: "#087859",
  danger: "#ba264e",
  tones: {
    chrome: "#e5dff2",
    raised: "#ffffff",
    edge: "#d0c6e6",
    muted: "#746b87",
    border: "#ded7eb",
    input: "#ffffff",
    sidebarText: "#271e3e",
    sidebarMuted: "#746b87",
    sidebarControl: "#ffffff",
    sidebarHover: "#eee9fb",
    sidebarBorder: "#ded7eb",
    warning: "#915416",
  },
};
const midnight: Palette = {
  canvas: "#11111d",
  sidebar: "#202031",
  panel: "#202031",
  selection: "#443769",
  bubble: "#343252",
  text: "#f1effe",
  accent: "#bc9aff",
  code: "#c4b4ff",
  success: "#6ed8ab",
  danger: "#ff91a2",
  tones: {
    chrome: "#191926",
    raised: "#29293e",
    edge: "#48465f",
    muted: "#b1afc9",
    border: "#39384e",
    input: "#191928",
    sidebarText: "#f1effe",
    sidebarMuted: "#b1afc9",
    sidebarControl: "#191928",
    sidebarHover: "#29293e",
    sidebarBorder: "#39384e",
    warning: "#f9ca75",
  },
};
export const builtins = [
  { id: "default", name: "Lilas / Minuit", light: lilac, dark: midnight },
  {
    id: "prune",
    name: "Prune",
    light: {
      ...lilac,
      canvas: "#f6eafa",
      sidebar: "#fef7ff",
      panel: "#fef7ff",
      bubble: "#f2dff4",
      selection: "#f2d0ff",
      accent: "#8a41b3",
      tones: { ...lilac.tones!, chrome: "#f1def6", border: "#e6cfe9" },
    },
    dark: {
      ...midnight,
      canvas: "#1a1122",
      sidebar: "#302039",
      panel: "#302039",
      bubble: "#52305a",
      selection: "#5b3772",
      text: "#fff2ff",
      accent: "#d2a4ff",
      tones: {
        ...midnight.tones!,
        chrome: "#21172d",
        raised: "#412c4d",
        edge: "#61466e",
        muted: "#d0b4d7",
        border: "#4e385a",
        input: "#251a2d",
        sidebarControl: "#251a2d",
        sidebarHover: "#412c4d",
        sidebarBorder: "#4e385a",
      },
    },
  },
  {
    id: "graphite",
    name: "Graphite",
    light: {
      ...lilac,
      canvas: "#eaeaec",
      sidebar: "#fafafa",
      panel: "#fafafa",
      bubble: "#e8e7ed",
      selection: "#ddd9e8",
      text: "#28272d",
      accent: "#65558c",
      tones: { ...lilac.tones!, chrome: "#e1e1e5", border: "#d7d6de", edge: "#c8c7d0" },
    },
    dark: {
      ...midnight,
      canvas: "#0e0f11",
      sidebar: "#202124",
      panel: "#202124",
      bubble: "#36333e",
      selection: "#423957",
      text: "#f6f5f8",
      accent: "#c5acf7",
      tones: {
        ...midnight.tones!,
        chrome: "#191a1d",
        raised: "#2c2d31",
        edge: "#4a4b50",
        muted: "#b6b5bc",
        border: "#393a3f",
        input: "#18191c",
        sidebarControl: "#18191c",
        sidebarHover: "#2c2d31",
        sidebarBorder: "#393a3f",
      },
    },
  },
  {
    id: "classic",
    name: "Classic",
    light: {
      canvas: "#FFFFFF",
      sidebar: "#F5F5F5",
      panel: "#FAFAFA",
      selection: "#E5E5E5",
      bubble: "#F0F0F0",
      text: "#181818",
      accent: "#FF8A4C",
      code: "#285893",
      success: "#187351",
      danger: "#B53C40",
    },
    dark: {
      canvas: "#000000",
      sidebar: "#000000",
      panel: "#111111",
      selection: "#111111",
      bubble: "#1E1E1E",
      text: "#F5F5F5",
      accent: "#FF8A4C",
      code: "#F5F5F5",
      success: "#6ED8AB",
      danger: "#FF6467",
      tones: {
        muted: "#818181",
        border: "#191919",
        input: "#1E1E1E",
        sidebarText: "#F1F3F7",
        sidebarMuted: "#A3A3A3",
        sidebarControl: "#0A0A0A",
        sidebarHover: "#131313",
        sidebarBorder: "#141414",
        warning: "#FFB900",
      },
    },
  },
  {
    id: "indigo",
    name: "Indigo",
    light: {
      canvas: "#FBFBFF",
      sidebar: "#E9E9FB",
      panel: "#F3F3FD",
      selection: "#CDCCF7",
      bubble: "#E9E7FF",
      text: "#24233D",
      accent: "#574BC6",
      code: "#5345B4",
      success: "#11745B",
      danger: "#B42F56",
    },
    dark: {
      canvas: "#131522",
      sidebar: "#25254C",
      panel: "#1C2032",
      selection: "#454581",
      bubble: "#302F58",
      text: "#F3F3FC",
      accent: "#A9A1F4",
      code: "#B4ADFF",
      success: "#68DBB3",
      danger: "#FF91A2",
    },
  },
  {
    id: "paper",
    name: "Paper",
    light: {
      canvas: "#FAF6EE",
      sidebar: "#422B3B",
      panel: "#FFFDFA",
      selection: "#704353",
      bubble: "#F5E5D8",
      text: "#342632",
      accent: "#914C60",
      code: "#88442F",
      success: "#227457",
      danger: "#B64045",
    },
    dark: {
      canvas: "#20191D",
      sidebar: "#352531",
      panel: "#30242B",
      selection: "#60414E",
      bubble: "#462F37",
      text: "#FFF1E2",
      accent: "#E9A5AD",
      code: "#F3B788",
      success: "#8FDFB7",
      danger: "#FF9692",
    },
  },
] as const satisfies readonly (Theme & { id: string })[];

const SavedTheme = Schema.Struct({ id: Schema.String.check(Schema.isUUID()), ...Theme.fields });
export type SavedTheme = typeof SavedTheme.Type;
export const widths = { Focused: "36rem", Comfortable: "46rem", Wide: "72rem", Full: "100%" };
export const rowHeights = { Compact: 28, Standard: 32, Spacious: 40 };
export const chatWidths = ["Focused", "Comfortable", "Wide", "Full"] as const;
export const rowSizes = ["Compact", "Standard", "Spacious"] as const;
export const fonts = [
  "Plus Jakarta Sans",
  "Inter",
  "System",
  "Segoe UI",
  "Arial",
  "Georgia",
] as const;
export const monoFonts = ["Cascadia Mono", "Consolas", "Courier New", "Lucida Console"] as const;
export const iconFamilies = ["Duo", "Solar", "MingCute", "Phosphor"] as const;
export const stages = ["studio", "neutral", "customColor"] as const;
export const accents = ["themeAccent", "lilac", "sky", "mint", "pink", "gold"] as const;
export const focusColors = {
  lilac: ["#7651d3", "#bc9aff"],
  sky: ["#1a69b0", "#80caff"],
  mint: ["#06785f", "#6ae0b9"],
  pink: ["#b62862", "#ff91b9"],
  gold: ["#895500", "#f7c560"],
};
const Appearance = Schema.Struct({
  icons: Schema.Literals(iconFamilies).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed("Duo" as const)),
  ),
  focus: Schema.Literals(accents).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed("themeAccent" as const)),
  ),
  stage: Schema.Literals(stages).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed("studio" as const)),
  ),
  stageColor: hex.pipe(Schema.withDecodingDefaultKey(Effect.succeed("#34405e"))),
  scheme: Schema.Literals(["system", ...modes]),
  light: Schema.String,
  dark: Schema.String,
  custom: Schema.Array(SavedTheme),
  contrast: Schema.Int.check(Schema.isBetween({ minimum: 80, maximum: 145 })),
  opacity: Schema.Int.check(Schema.isBetween({ minimum: 40, maximum: 100 })),
  width: Schema.Literals(chatWidths),
  rows: Schema.Literals(rowSizes),
  branch: Schema.Boolean,
  stats: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  wrap: Schema.Boolean,
  font: Schema.Literals(fonts),
  fontSize: Schema.Int.check(Schema.isBetween({ minimum: 12, maximum: 18 })),
  mono: Schema.Literals(monoFonts),
  monoSize: Schema.Int.check(Schema.isBetween({ minimum: 11, maximum: 16 })),
});
export type Appearance = typeof Appearance.Type;
export const layoutDefaults = {
  contrast: 100,
  opacity: 40,
  width: "Comfortable",
  rows: "Compact",
  icons: "Duo",
  focus: "themeAccent",
  stage: "studio",
  stageColor: "#34405e",
  branch: true,
  stats: false,
} as const;
export const typeDefaults = {
  font: fonts[0],
  fontSize: 15,
  mono: monoFonts[0],
  monoSize: 13,
  wrap: true,
} as const;
export const defaults: Appearance = {
  scheme: "system",
  light: "default",
  dark: "default",
  custom: [],
  ...layoutDefaults,
  ...typeDefaults,
};

const decodeSettings = Schema.decodeOption(Schema.fromJsonString(Appearance));
export function readAppearance(raw: string | null): Appearance {
  return Option.getOrElse(decodeSettings(raw ?? ""), () => defaults);
}

const decodeTheme = Schema.decodeOption(Schema.fromJsonString(Theme));
export function readTheme(raw: string) {
  return Option.getOrUndefined(decodeTheme(raw));
}

export function themeFile({ name, light, dark }: Theme) {
  return JSON.stringify({ name, light, dark }, null, 2) + "\n";
}

export function themeFor(prefs: Appearance, mode: Mode): SavedTheme {
  const id = prefs[mode];
  return builtins.find((t) => t.id === id) ?? prefs.custom.find((t) => t.id === id) ?? builtins[0];
}

export function resolveMode(prefs: Appearance, systemDark: boolean): Mode {
  return prefs.scheme === "system" ? (systemDark ? "dark" : "light") : prefs.scheme;
}

export function saveTheme(prefs: Appearance, theme: SavedTheme): Appearance {
  if (prefs.custom.some((t) => t.id === theme.id)) {
    return { ...prefs, custom: prefs.custom.map((t) => (t.id === theme.id ? theme : t)) };
  }
  return { ...prefs, light: theme.id, dark: theme.id, custom: [...prefs.custom, theme] };
}

export function removeTheme(prefs: Appearance, id: string): Appearance {
  return {
    ...prefs,
    custom: prefs.custom.filter((t) => t.id !== id),
    light: prefs.light === id ? "default" : prefs.light,
    dark: prefs.dark === id ? "default" : prefs.dark,
  };
}

/** What a visitor can change about the game on the site. Each request sets some of these. */
export interface GameState {
  time: "day" | "sunset" | "night";
  gravity: number;
  speed: number;
  size: number;
  ride: "kart" | null;
  dragon: boolean;
  pet: boolean;
  friends: boolean;
  trees: boolean;
  hat: "crown" | null;
  rain: "pizza" | "donut" | "flake" | "star" | "heart" | null;
  gems: boolean;
  /** A CSS colour for the platforms, or "rainbow". */
  bridge: string | null;
  scarf: string | null;
  sea: string | null;
  /** Words to build out of blocks behind the platforms. */
  sign: string | null;
  fireworks: boolean;
  hard: boolean;
}

export const BASE: GameState = {
  time: "day",
  gravity: 1,
  speed: 1,
  size: 1,
  ride: null,
  dragon: false,
  pet: false,
  friends: false,
  trees: false,
  hat: null,
  rain: null,
  gems: false,
  bridge: null,
  scarf: null,
  sea: null,
  sign: null,
  fireworks: false,
  hard: false,
};

/** The three players who join when a visitor asks for friends. */
export const FRIENDS = ["Bea", "Tom", "Ada"] as const;

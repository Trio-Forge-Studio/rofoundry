export const demos = {
  composer: {
    label: "Rofoundry composer demo",
    // The request starts with `prefix`, which the demo types before it dictates the rest.
    prefix: "Make each stone fall",
    request: "Make each stone fall one second after I step on it.",
    example: (request: string) => `Example request in Rofoundry. ${request}`,
    listening: "Listening…",
    effort: "Low",
    mode: "Supervised",
    typing: "Typing",
    showTyping: "Show typing",
    voice: "Voice",
    showVoice: "Show voice input",
    replay: "Replay demo",
    resume: "Resume",
    pause: "Pause",
  },
  model: {
    label: "Rofoundry 3D model demo",
    name: "Crystal cluster",
    prompt: "Purple crystal cluster on a rock base",
    drag: "Drag to rotate",
  },
  map: {
    game: "Crystal Rush",
    groups: {
      progression: "Progression",
      economy: "Economy",
      interface: "Interface",
      gameplay: "Gameplay",
    },
    features: {
      startingScore: {
        name: "Starting score",
        description: "Every new player starts with 0 crystals.",
      },
      savedProgress: {
        name: "Saved progress",
        description:
          "Saves each player’s crystals when they leave and loads them when they return.",
      },
      duplicateProtection: {
        name: "Duplicate protection",
        description: "Grants each purchase once, even when Roblox retries it.",
      },
      purchaseRewards: {
        name: "Purchase rewards",
        description: "Gives crystals for each developer product a player buys.",
      },
      animatedNumbers: {
        name: "Animated numbers",
        description: "Counts a number up to its new value instead of jumping.",
      },
      scoreDisplay: {
        name: "Score display",
        description: "Shows the player’s crystals at the top of the screen.",
      },
      tapToCount: {
        name: "Tap to count",
        description: "Adds crystals each time the player taps a crystal.",
      },
      pointsPerTap: {
        name: "Points per tap",
        description: "Each tap is worth 1 crystal.",
      },
    },
  },
  interface: {
    label: "Racing interface preview",
    screen: "Screen",
    devices: { Desktop: "Desktop", Tablet: "Tablet", Phone: "Phone" },
    picture: "A blocky kart racer on a tropical track.",
    // The racing game's own lettering.
    lap: "LAP",
    ordinal: "rd",
    boost: "Boost",
    note: "Make this bigger so it’s easier to tap.",
  },
};

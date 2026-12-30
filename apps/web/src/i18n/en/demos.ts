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

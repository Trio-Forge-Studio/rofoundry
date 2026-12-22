const count = (n: number, one: string) =>
  n.toLocaleString("en-US") + " " + one + (n === 1 ? "" : "s");

export const performance = {
  title: "Performance",
  terms: "cpu memory ram resources preset economy pause",
  preset: "Resource preset",
  presets: { automatic: "Automatic", economy: "Economy", performance: "Performance" },
  cpu: "CPU",
  memory: "Memory",
  percent: (value: string) => value + "%",
  gib: (size: string) => size + " GiB",
  used: (used: string, total: string) => used + " / " + total + " GiB",
  name: "Name",
  pause: "Pause",
  resume: "Resume",
  pauseProject: (name: string) => "Pause " + name,
  resumeProject: (name: string) => "Resume " + name,
  confirm: (name: string) => "Pause " + name + "?",
  agents: (n: number) => count(n, "agent"),
  studios: (n: number) => count(n, "Studio"),
  projectPaused: "Project paused",
  failed: "Could not read the computer’s activity.",
  presetFailed: "Could not save the preset.",
};

import { GlobeIcon, MonitorIcon, SmartphoneIcon, type LucideIcon } from "lucide-react";

import type { Messages } from "@/i18n";

// Names a session's device from its user agent, for the account page and the admin dashboard.
const browsers = [
  ["Edg/", "Edge"],
  ["OPR/", "Opera"],
  ["Firefox/", "Firefox"],
  ["Chrome/", "Chrome"],
  ["Safari/", "Safari"],
] as const;
const systems = [
  ["iPhone", "iPhone"],
  ["iPad", "iPad"],
  ["Android", "Android"],
  ["Windows", "Windows"],
  ["Mac OS X", "macOS"],
  ["CrOS", "ChromeOS"],
  ["Linux", "Linux"],
] as const;

export function describe(
  userAgent: string | null | undefined,
  t: Messages["account"]["devices"],
): {
  name: string;
  version?: string;
  icon: LucideIcon;
  app?: boolean;
} {
  const agent = userAgent ?? "";
  const app = /^Rofoundry\/(\S+)/.exec(agent);
  if (app) return { name: t.desktop, version: "v" + app[1], icon: MonitorIcon, app: true };
  // Earlier desktop builds sent the default user agent of Node's fetch.
  if (agent === "node") return { name: t.desktop, icon: MonitorIcon, app: true };
  const browser = browsers.find(([token]) => agent.includes(token))?.[1];
  const system = systems.find(([token]) => agent.includes(token))?.[1];
  const icon = /iPhone|Android.*Mobile/.test(agent) ? SmartphoneIcon : GlobeIcon;
  if (browser && system) return { name: t.browserOn(browser, system), icon };
  return { name: browser ?? system ?? t.unknown, icon };
}

const units = [
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
] as const;

export function lastActive(date: Date, tag: string, t: Messages["account"]["devices"]) {
  const seconds = (date.getTime() - Date.now()) / 1000;
  const unit = units.find(([, size]) => -seconds >= size);
  if (!unit || (unit[0] === "minute" && seconds > -120)) return t.activeNow;
  const relative = new Intl.RelativeTimeFormat(tag, { numeric: "auto" });
  return t.active(relative.format(Math.round(seconds / unit[1]), unit[0]));
}

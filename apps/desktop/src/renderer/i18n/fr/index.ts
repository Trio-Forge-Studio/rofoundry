import { settings } from "./settings.ts";
import { appearance } from "./appearance.ts";
import { models } from "./models.ts";
import { assets } from "./assets.ts";
import { animation } from "./animation.ts";
import { rigs } from "./rigs.ts";
import { workspace } from "./workspace.ts";
import { threads } from "./threads.ts";
import { commands } from "./commands.ts";
import { projects } from "./projects.ts";
import { performance } from "./performance.ts";
import type { Messages } from "../en/index.ts";
import { locales } from "../locales.ts";
export default {
  settings,
  appearance,
  models,
  assets,
  animation,
  rigs,
  workspace,
  threads,
  commands,
  projects,
  performance,
  tag: locales.fr.tag,
} satisfies Messages;

import type { Messages } from "../en/index.ts";
import { locales } from "../locales.ts";
import { account } from "./account.ts";
import { admin } from "./admin.ts";
import { auth } from "./auth.ts";
import { common } from "./common.ts";
import { demos } from "./demos.ts";
import { home } from "./home.ts";
import { invite } from "./invite.ts";
import { legal } from "./legal.ts";
import { site } from "./site.ts";

export default {
  tag: locales.fr.tag,
  common,
  site,
  home,
  demos,
  legal,
  auth,
  account,
  admin,
  invite,
} satisfies Messages;

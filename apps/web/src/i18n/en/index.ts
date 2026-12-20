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

export const en = {
  tag: locales.en.tag,
  common,
  site,
  home,
  demos,
  legal,
  auth,
  account,
  admin,
  invite,
};

type Widen<T> = T extends string
  ? string
  : T extends (...args: never[]) => unknown
    ? T
    : { readonly [K in keyof T]: Widen<T[K]> };
export type Messages = Widen<typeof en>;

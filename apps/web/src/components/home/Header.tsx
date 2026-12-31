import { Link, useRouteContext } from "@tanstack/react-router";
import { MenuIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Score } from "@/components/home/Score";
import { Logo } from "@/components/Logo";
import { useLocaleParams, useMessages } from "@/i18n";

export function Header() {
  const { session } = useRouteContext({ from: "__root__" });
  const m = useMessages().site;
  const params = useLocaleParams();
  const [open, setOpen] = useState(false);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const scrolled = () => setStuck(scrollY > innerHeight * 0.55);
    scrolled();
    addEventListener("scroll", scrolled, { passive: true });
    return () => removeEventListener("scroll", scrolled);
  }, []);
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const press = ({ target }: PointerEvent) => {
      if (target instanceof Node && !header.current?.contains(target)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    addEventListener("pointerdown", press);
    addEventListener("keydown", key);
    return () => {
      removeEventListener("pointerdown", press);
      removeEventListener("keydown", key);
    };
  }, [open]);
  const account = (className: string) => (
    <Link
      className={className}
      to={session ? "/{-$locale}/account" : "/{-$locale}/sign-in"}
      params={params}
    >
      {session ? m.account : m.signIn}
    </Link>
  );
  return (
    <header ref={header} className="top" data-stuck={stuck || undefined}>
      <a href="#top" aria-label={m.home}>
        <Logo />
      </a>
      <Score />
      <nav
        id="menu"
        aria-label={m.mainNav}
        data-open={open || undefined}
        onClick={({ target }) => {
          if (target instanceof HTMLAnchorElement) setOpen(false);
        }}
      >
        <a href="#talk">{m.asking}</a>
        <a href="#make">{m.making}</a>
        <a href="#publish">{m.publishing}</a>
        <a href="#license">{m.price}</a>
        <a href="#faq">{m.faq}</a>
        {account("in-menu")}
      </nav>
      {account("sign-in")}
      <a className="key key-pink" href="#license">
        {m.getRofoundry}
      </a>
      <button
        type="button"
        className="menu"
        aria-expanded={open}
        aria-controls="menu"
        aria-label={m.menu}
        onClick={() => setOpen(!open)}
      >
        <MenuIcon aria-hidden="true" />
      </button>
    </header>
  );
}

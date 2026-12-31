import { useEffect, useState } from "react";

import { GameProvider, useGame, useGameState } from "@/components/home/context";
import { End } from "@/components/home/End";
import { Faq } from "@/components/home/Faq";
import { Header } from "@/components/home/Header";
import { Hero } from "@/components/home/Hero";
import { Ideas } from "@/components/home/Ideas";
import { Make } from "@/components/home/Make";
import { Point } from "@/components/home/Point";
import { Price } from "@/components/home/Price";
import { Publish } from "@/components/home/Publish";
import { Talk } from "@/components/home/Talk";
import { Test } from "@/components/home/Test";
import { SiteFooter } from "@/components/SiteFooter";
import { compose } from "@/game/ask";
import { Game } from "@/game/game";
import { useLocale, useMessages } from "@/i18n";
import { lifetimePrice, money } from "@/price";

/** The home page is one small game, from the first picture to the last. */
export function Home() {
  const locale = useLocale();
  const messages = useMessages();
  const [game] = useState(
    () => new Game(locale, messages.home, money(messages.tag, lifetimePrice, "EUR")),
  );
  return (
    <GameProvider value={game}>
      <Page />
    </GameProvider>
  );
}

function Page() {
  const m = useMessages().site;
  const picture = useGameState((state) => state.picture);
  const playing = useGameState((state) => state.playing);
  const reading = useGameState((state) => state.reading);
  useEngine();
  useKeys();
  useStage();
  useDaylight();
  return (
    <div
      className="home"
      data-picture={picture}
      data-playing={playing || undefined}
      data-reading={reading || undefined}
    >
      <a className="skip" href="#main">
        {m.skipToContent}
      </a>
      <Header />
      <main id="main">
        <Hero />
        <Talk />
        <Ideas />
        <Make />
        <Point />
        <Test />
        <Publish />
        <Price />
        <Faq />
        <End />
      </main>
      <SiteFooter />
    </div>
  );
}

/** Loads the 3D engine after the page shows, and starts the page's first request. */
function useEngine() {
  const game = useGame();
  useEffect(() => {
    const stop = new AbortController();
    const { signal } = stop;
    const { matches: still } = matchMedia("(prefers-reduced-motion: reduce)");
    const start = async () => {
      // Keeps three.js out of the Worker, which never runs this.
      if (import.meta.env.SSR) return;
      const { startEngine } = await import("@/game/engine");
      game.prefer({ still });
      const engine = await startEngine(game, signal);
      if (signal.aborted) return engine?.dispose();
      game.connect(engine);
      signal.addEventListener("abort", () => engine?.dispose());
      void game.introduce(signal);
      await engine?.finish();
    };
    start().catch((error: unknown) => {
      if (signal.aborted) return;
      console.warn("The 3D pictures could not load", error);
      if (!game.engine) game.set({ picture: "off" });
    });
    return () => {
      stop.abort();
      game.dispose();
    };
  }, [game]);
}

function useKeys() {
  const game = useGame();
  useEffect(() => {
    const typing = () =>
      document.activeElement instanceof HTMLInputElement && document.activeElement.type !== "range";
    const down = (event: KeyboardEvent) => {
      if (event.code === "ControlRight" && !event.repeat) void game.talk(true);
      if (!game.state.playing) return;
      if (event.code === "Escape") game.play(false);
      if ((event.code === "Space" || event.code === "ArrowUp") && !typing()) {
        // Space also presses the focused button, which here is the one that stops the game.
        event.preventDefault();
        if (!event.repeat) game.engine?.jump();
      }
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === "ControlRight") void game.talk(false);
      if (game.state.playing && event.code === "Space" && !typing()) event.preventDefault();
    };
    addEventListener("keydown", down);
    addEventListener("keyup", up);
    return () => {
      removeEventListener("keydown", down);
      removeEventListener("keyup", up);
    };
  }, [game]);
}

/** Counts the sections the visitor has reached, as an obby counts its checkpoints. */
function useStage() {
  const game = useGame();
  useEffect(() => {
    const sections = [...document.querySelectorAll("[data-stage]")];
    const count = () => {
      const line = innerHeight * 0.55;
      const reached = sections.filter((section) => section.getBoundingClientRect().top < line);
      game.set({ stage: Math.max(1, reached.length) });
    };
    count();
    addEventListener("scroll", count, { passive: true });
    return () => removeEventListener("scroll", count);
  }, [game]);
}

/** Night in the game darkens the page around it. */
function useDaylight() {
  const night = useGameState(
    ({ picture, changes }) => picture === "live" && compose(changes).time === "night",
  );
  useEffect(() => {
    const { dataset } = document.documentElement;
    if (night) dataset.theme = "dark";
    return () => {
      delete dataset.theme;
    };
  }, [night]);
}

import { createContext, use, useEffect, useRef, useSyncExternalStore } from "react";

import type { Game, PageState, ViewName } from "@/game/game";
import { cn } from "@/lib/utils";

const GameContext = createContext<Game | null>(null);
export const GameProvider = GameContext.Provider;

export function useGame(): Game {
  const game = use(GameContext);
  if (!game) throw new Error("The home page's game is missing");
  return game;
}

/** One value of the game's state. The component renders again when it changes. */
export function useGameState<Value>(select: (state: PageState) => Value): Value {
  const game = useGame();
  const read = () => select(game.state);
  return useSyncExternalStore(game.subscribe, read, read);
}

/** A window onto the game. It shows a still picture until the 3D engine draws in it. */
export function View({
  name,
  label,
  className,
}: {
  name: ViewName;
  /** What the picture shows. A view without it only decorates. */
  label?: string;
  className?: string;
}) {
  const game = useGame();
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) game.views.set(name, canvas.current);
    return () => {
      game.views.delete(name);
    };
  }, [game, name]);
  return (
    <canvas
      ref={canvas}
      className={cn("view", `view-${name.replace(/\d$/, "")}`, className)}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    />
  );
}

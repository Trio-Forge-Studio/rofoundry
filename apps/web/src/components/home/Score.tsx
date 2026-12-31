import { FlagIcon } from "lucide-react";

import { useGame, useGameState } from "@/components/home/context";

export function Coin() {
  return (
    <svg className="coin" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" fill="#d98a00" />
      <circle cx="12" cy="12" r="8.500" fill="#ffc21f" />
      <path
        fill="#fff3b8"
        d="M6.500 10h4V8.500h7v3.300l-2.300.9c-1.500.6-1.500 1.600-.2 2.200l.8.400v1.200H8.900v-1.200l1-.5c1-.5 1-1.300.3-1.700-2-.1-3.200-1.200-3.700-3.100z"
      />
    </svg>
  );
}

/** The score in the page's bar. The stage counts the sections the visitor has reached. */
export function Score() {
  const { play } = useGame().text;
  const stage = useGameState((state) => state.stage);
  const coins = useGameState((state) => state.coins);
  return (
    <span className="score" key={stage} aria-hidden="true">
      <FlagIcon fill="currentColor" />
      {play.stage} <b>{stage}</b>
      <Coin />
      <b>{coins}</b>
    </span>
  );
}

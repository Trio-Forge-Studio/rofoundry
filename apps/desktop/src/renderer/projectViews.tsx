import { Boxes, Gamepad2, MessagesSquare } from "./icons.tsx";

export const projectViews = [
  { id: "game", Icon: Gamepad2 },
  { id: "agents", Icon: MessagesSquare },
  { id: "assets", Icon: Boxes },
] as const;

export type ProjectView = (typeof projectViews)[number]["id"];

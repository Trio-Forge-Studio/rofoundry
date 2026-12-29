import { Boxes, Gamepad2, MessagesSquare, Waypoints } from "./icons.tsx";

export const projectViews = [
  { id: "game", icon: <Gamepad2 size={16} /> },
  { id: "agents", icon: <MessagesSquare size={16} /> },
  { id: "map", icon: <Waypoints size={16} /> },
  { id: "assets", icon: <Boxes size={16} /> },
] as const;

export type ProjectView = (typeof projectViews)[number]["id"];

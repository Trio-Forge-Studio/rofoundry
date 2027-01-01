import { Connection, ServerInfo } from "@rofoundry/contracts/ipc";
import * as Schema from "effect/Schema";

export const DesktopBootstrap = Schema.Struct({
  connection: Connection,
  distro: Schema.NullOr(Schema.String),
  engineError: Schema.NullOr(Schema.String),
  appVersion: Schema.String,
});
export type DesktopBootstrap = typeof DesktopBootstrap.Type;

export const AppInfo = Schema.Struct({
  ...ServerInfo.fields,
  appVersion: Schema.String,
  electronVersion: Schema.String,
});
export type AppInfo = typeof AppInfo.Type;

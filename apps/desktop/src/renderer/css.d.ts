import "react";

declare module "react" {
  interface CSSProperties {
    /** A value computed at run time, which a class such as `w-(--progress)` reads. */
    [name: `--${string}`]: string | number | undefined;
  }
}

import type { ComponentProps, ReactNode } from "react";

import { cn } from "./cn.ts";

/** The bar at the top of a settings or usage page, with the place on the left and the actions on the right. */
export function SettingsHeader({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="settings-header"
      className={cn(
        "flex h-12 shrink-0 items-center gap-2 border-b border-line px-4 text-sm",
        className,
      )}
      {...props}
    />
  );
}

/** The column that holds the content of a settings page. */
export function SettingsPage({
  narrow = false,
  dense = false,
  className,
  ...props
}: ComponentProps<"div"> & {
  /** For a page of short rows, which would leave a wide gap before their controls. */
  narrow?: boolean;
  /** Starts closer to the header, for a page that opens with a control and not with a title. */
  dense?: boolean;
}) {
  return (
    <div
      data-slot="settings-page"
      className={cn(
        "mx-auto px-8 max-lg:px-5",
        narrow ? "max-w-[calc(740px+4rem)]" : "max-w-[920px]",
        dense ? "py-5" : "py-8",
        className,
      )}
      {...props}
    />
  );
}

/** The title of a group. `children` holds the actions on its right. */
export function SettingsTitle({
  title,
  className,
  children,
}: {
  title: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={cn("mb-3 flex flex-wrap items-center gap-2", className)}>
      <h2 className="mr-auto text-base font-semibold tracking-tight">{title}</h2>
      {children}
    </div>
  );
}

/** A bordered box of `SettingsRow`, with a line between them. */
export function SettingsGroup({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="settings-group"
      className={cn("divide-y divide-line rounded-2xl border border-line bg-panel/45", className)}
      {...props}
    />
  );
}

/**
 * A setting: its title, what it does, and its control as `children`. A row without a `title` holds
 * only its children.
 */
export function SettingsRow({
  title,
  description,
  wrap = false,
  className,
  children,
  ...props
}: Omit<ComponentProps<"div">, "title"> & {
  title?: ReactNode;
  /** A text, or a `SettingsDescription` when it needs attributes. */
  description?: ReactNode;
  /** Moves the control below the title when both do not fit on one line. */
  wrap?: boolean;
}) {
  const name = title !== undefined && <strong className="font-semibold">{title}</strong>;
  return (
    <div
      data-slot="settings-row"
      className={cn(
        "flex items-center justify-between gap-4 px-4 py-3",
        wrap && "flex-wrap gap-y-2",
        className,
      )}
      {...props}
    >
      {description ? (
        <div className={cn("min-w-0", wrap && "flex-1 basis-52")}>
          {name}
          {typeof description === "string" ? (
            <SettingsDescription>{description}</SettingsDescription>
          ) : (
            description
          )}
        </div>
      ) : (
        name
      )}
      {children}
    </div>
  );
}

export function SettingsDescription({
  mono = false,
  className,
  ...props
}: ComponentProps<"p"> & {
  /** For a path, a version or an address, which the user can select. */
  mono?: boolean;
}) {
  return (
    <p
      className={cn(
        "mt-0.5 text-sm text-muted",
        mono && "font-mono break-all select-text",
        className,
      )}
      {...props}
    />
  );
}

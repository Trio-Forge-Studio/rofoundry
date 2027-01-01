import type { ReactNode } from "react";

import { Anvil } from "./Anvil.tsx";

/**
 * The window's own title bar. It drags the window, except over its controls and while a dialog is
 * open. Next to the project rail, which shows the mark and the settings itself, it drops its own.
 */
export function TitleBar({ children }: { readonly children: ReactNode }) {
  return (
    <header
      data-slot="titlebar"
      className="drag flex h-[max(44px,env(titlebar-area-height,0px))] shrink-0 items-center gap-1.5 border-b border-line bg-chrome pr-(--caption-inset) text-chrome-ink select-none group-has-data-[slot=project-rail]/shell:pl-1.5 in-[body:has([role=dialog],dialog[open])]:no-drag [&_button]:no-drag"
    >
      <div className="flex h-full shrink-0 items-center gap-2 px-4 text-sm font-semibold tracking-tight group-has-data-[slot=project-rail]/shell:hidden">
        <Anvil dev={import.meta.env.DEV} size={20} />
        <span>Rofoundry</span>
      </div>
      {children}
    </header>
  );
}

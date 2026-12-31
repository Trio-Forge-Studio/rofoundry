import { createContext, useContext, useMemo, type ComponentProps, type ReactNode } from "react";
import { Pressable } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import type { kindIcons, TypeFilter } from "./catalogModel.ts";

/** The strip of filters and tools above a catalog view. */
export function CatalogBar({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex flex-none flex-wrap items-center justify-between gap-1.5 rounded-2xl border border-line bg-panel px-2.5 py-2 shadow-lift",
        className,
      )}
      {...props}
    />
  );
}

export function CatalogScroll(props: ComponentProps<"div">) {
  return (
    <div
      className="min-h-0 flex-1 overflow-auto p-4 has-[>[data-slot=catalog-empty]]:flex has-[>[data-slot=catalog-empty]]:flex-col has-[>[data-slot=catalog-empty]]:items-start min-[1120px]:p-5.5"
      {...props}
    />
  );
}

/** Fills a view that has nothing to show, or not yet. */
export function EmptyState(props: ComponentProps<"div">) {
  return (
    <div
      data-slot="catalog-empty"
      className="grid flex-1 place-content-center justify-items-center gap-3 self-stretch px-2.5 py-6.5 text-center text-sm text-muted"
      {...props}
    />
  );
}

export function Notice({
  tone = "danger",
  ...props
}: ComponentProps<"div"> & { tone?: "danger" | "success" }) {
  return (
    <div
      className={cn(
        "mb-3 flex items-center justify-between gap-2 rounded-sm bg-current/10 px-2.5 py-1.5 text-xs wrap-anywhere",
        tone === "danger" ? "text-danger" : "text-success",
      )}
      {...props}
    />
  );
}

type Kind = keyof typeof kindIcons;
type Layout = "grid" | "list";
type CoverShape = "wide" | "standard" | "square";
/** Null outside a gallery, such as in the upload dialog. */
const GalleryContext = createContext<{ layout: Layout; cover: CoverShape } | null>(null);

function coverShape(filter: TypeFilter | Kind): CoverShape {
  switch (filter) {
    case "thumbnail":
    case "ui":
      return "wide";
    case "icon":
    case "image":
    case "model":
      return "square";
    default:
      return "standard";
  }
}

/** The cards of a catalog. With one kind of asset in view, the covers take its shape. */
export function Gallery({
  layout,
  filter,
  children,
}: {
  layout: Layout;
  filter: TypeFilter | Kind;
  children: ReactNode;
}) {
  const cover = layout === "list" ? "wide" : coverShape(filter);
  const gallery = useMemo(() => ({ layout, cover }), [layout, cover]);
  return (
    <GalleryContext value={gallery}>
      <ul
        className={
          layout === "grid"
            ? "grid grid-cols-[repeat(auto-fill,minmax(min(100%,210px),1fr))] content-start gap-4"
            : undefined
        }
      >
        {children}
      </ul>
    </GalleryContext>
  );
}

const useList = () => useContext(GalleryContext)?.layout === "list";

export function Card(props: ComponentProps<"li">) {
  const list = useList();
  return (
    <li
      className={cn("group/card relative min-w-0", list && "border-b border-line py-1")}
      {...props}
    />
  );
}

export function CardButton(props: Omit<ComponentProps<"button">, "className">) {
  const list = useList();
  return (
    <Pressable
      type="button"
      className={cn(
        "w-full text-left",
        list
          ? "flex items-center gap-2.5 rounded-md py-1 pr-16 pl-1.5 hover:bg-panel"
          : "block rounded-xl border border-edge bg-panel p-2 text-panel-ink hover:border-ember/65",
      )}
      {...props}
    />
  );
}

export function Cover({ kind, className, ...props }: ComponentProps<"span"> & { kind?: Kind }) {
  const { layout, cover } = useContext(GalleryContext) ?? { cover: "wide" };
  return (
    <span
      className={cn(
        "relative grid place-items-center overflow-hidden rounded-md border border-line text-panel-muted",
        { wide: "aspect-video", standard: "aspect-4/3", square: "aspect-square" }[cover],
        layout === "list" && "w-22.5 flex-none",
        kind === "sound" || kind === "music"
          ? "bg-panel bg-radial from-ember/16 to-transparent"
          : "bg-panel-ink/5",
        className,
      )}
      {...props}
    />
  );
}

/** Fits a cover, a revision preview or another positioned frame. */
export function CoverImage({ alt, ...props }: Omit<ComponentProps<"img">, "className">) {
  return (
    <img
      alt={alt}
      decoding="async"
      className="absolute inset-0 size-full object-contain"
      {...props}
    />
  );
}

export function CardTitle(props: ComponentProps<"span">) {
  const list = useList();
  return (
    <span
      className={cn(
        "flex items-center gap-1.5 text-sm leading-snug font-medium [&>svg]:text-muted",
        list ? "min-w-0 flex-1" : "mt-2.5 px-1",
      )}
      {...props}
    />
  );
}

export function CardMeta({
  wide = false,
  ...props
}: ComponentProps<"span"> & {
  /** Leaves room for a path in a list. */
  wide?: boolean;
}) {
  const list = useList();
  return (
    <span
      className={cn(
        "flex items-center gap-2.5 text-2xs whitespace-nowrap text-muted",
        list ? (wide ? "w-[46%]" : "w-45") : "mt-1 px-1 pb-1",
      )}
      {...props}
    />
  );
}

export function CardFormat({ children }: { children: ReactNode }) {
  return <span className="ml-auto tracking-wide tabular-nums">{children}</span>;
}

/** Frames the large preview of one revision. */
export function RevisionFrame({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "relative grid aspect-video place-items-center overflow-hidden rounded-xl border border-line bg-panel text-panel-muted",
        className,
      )}
      {...props}
    />
  );
}

export function Field({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <label className="grid min-w-0 gap-1">
      {label}
      {children}
    </label>
  );
}

/** The buttons that end a dialog. */
export function DialogActions(props: ComponentProps<"div">) {
  return <div className="flex items-center justify-end gap-2.5" {...props} />;
}

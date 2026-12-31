import { Menu } from "@base-ui/react/menu";
import { RegistryContext, useAtom, useAtomValue } from "@effect/atom-react";
import { maxTurnFiles, maxTurnImages, type TurnFile } from "@rofoundry/contracts";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { File as FileIcon, Folder, ImageOff, LoaderCircle, Paperclip, X } from "./icons.tsx";
import {
  useContext,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type HTMLAttributes,
  type ReactNode,
} from "react";

import { attachFiles, draftFiles, fileName, unsentFiles } from "./draftFiles.ts";
import {
  attachImages,
  draftImages,
  imageProblem,
  imageType,
  preparingImages,
} from "./draftImages.ts";
import type { DraftKey } from "./drafts.ts";
import { FileTypeIcon } from "./FileChip.tsx";
import { ImageViewer, ViewedImage } from "./ImageViewer.tsx";
import { useMessages } from "./i18n/runtime.ts";
import type { PillFace } from "./StatusPill.tsx";
import { IconButton, Pressable } from "./ui/button.tsx";
import { cn } from "./ui/cn.ts";
import { Input } from "./ui/input.tsx";
import { menuItemVariants, popupVariants } from "./ui/menu.tsx";
import { Hint } from "./ui/tooltip.tsx";

const isImage = (file: { readonly name: string; readonly type: string }) =>
  file.type.startsWith("image/") || !!imageType(file);

/**
 * Sorts files into images, which the agent sees, and files and folders on disk, which it is
 * pointed to. A file with no path on disk is left out.
 */
function sortFiles(entries: ReadonlyArray<{ readonly file: File; readonly folder: boolean }>) {
  const images: File[] = [];
  const paths: TurnFile[] = [];
  for (const { file, folder } of entries) {
    if (!folder && isImage(file)) {
      images.push(file);
      continue;
    }
    const path = window.rofoundry.pathForFile(file);
    if (path) paths.push({ kind: folder ? "folder" : "file", path });
  }
  return { images, paths };
}

/** The files of a paste or a drop. They must be read before its event ends. */
const transferred = (transfer: DataTransfer) =>
  sortFiles(
    [...transfer.items].flatMap((item) => {
      const file = item.kind === "file" ? item.getAsFile() : null;
      return file ? [{ file, folder: !!item.webkitGetAsEntry()?.isDirectory }] : [];
    }),
  );

function attach(
  registry: AtomRegistry.AtomRegistry,
  draftKey: DraftKey,
  { images, paths }: ReturnType<typeof sortFiles>,
) {
  attachFiles(registry, draftKey, paths);
  if (images.length) void attachImages(registry, draftKey, images);
}

/**
 * Props for the composer box that take pasted and dropped files, images and folders. They act in
 * the capture phase, before the editor inserts a dropped file as text.
 */
export function useFileIntake(draftKey: DraftKey) {
  const registry = useContext(RegistryContext);
  const [dropping, setDropping] = useState(false);
  const carriesFile = (event: DragEvent) =>
    [...event.dataTransfer.items].some((item) => item.kind === "file");
  return {
    "data-dropping": dropping || undefined,
    onPasteCapture(event: ClipboardEvent) {
      // An office document copies its text with a picture of it. The text wins.
      if (event.clipboardData.getData("text/plain")) return;
      const files = transferred(event.clipboardData);
      if (!files.images.length && !files.paths.length) return;
      event.preventDefault();
      event.stopPropagation();
      attach(registry, draftKey, files);
    },
    onDragOverCapture(event: DragEvent) {
      if (!carriesFile(event)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "copy";
      setDropping(true);
    },
    onDragLeave(event: DragEvent) {
      if (!(
        event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)
      ))
        setDropping(false);
    },
    onDropCapture(event: DragEvent) {
      setDropping(false);
      if (!carriesFile(event)) return;
      event.preventDefault();
      event.stopPropagation();
      attach(registry, draftKey, transferred(event.dataTransfer));
    },
  } satisfies HTMLAttributes<HTMLDivElement> & { "data-dropping": true | undefined };
}

export function AttachFiles({
  draftKey,
  disabled,
}: {
  readonly draftKey: DraftKey;
  readonly disabled: boolean;
}) {
  const t = useMessages().workspace;
  const registry = useContext(RegistryContext);
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Input
        ref={input}
        type="file"
        hidden
        multiple
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])];
          attach(registry, draftKey, sortFiles(files.map((file) => ({ file, folder: false }))));
          event.currentTarget.value = "";
        }}
      />
      <Menu.Root>
        <Hint side="top" label={t.attachFiles}>
          <Menu.Trigger
            render={
              <IconButton
                tone="soft"
                size="lg"
                shape="round"
                className="ml-auto chat-compact:size-7.5"
              />
            }
            aria-label={t.attachFiles}
            disabled={disabled}
          >
            <Paperclip size={17} />
          </Menu.Trigger>
        </Hint>
        <Menu.Portal>
          <Menu.Positioner side="top" align="end" sideOffset={6} className="z-50">
            <Menu.Popup className={popupVariants()}>
              <Menu.Item className={menuItemVariants()} onClick={() => input.current?.click()}>
                <FileIcon size={15} />
                {t.chooseFiles}
              </Menu.Item>
              <Menu.Item
                className={menuItemVariants()}
                onClick={() =>
                  void window.rofoundry.chooseAttachedFolders().then((paths) =>
                    attachFiles(
                      registry,
                      draftKey,
                      paths.map((path) => ({ kind: "folder", path })),
                    ),
                  )
                }
              >
                <Folder size={15} />
                {t.chooseFolders}
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </>
  );
}

function AttachedFile({
  file,
  sent = false,
  children,
}: {
  readonly file: TurnFile;
  readonly sent?: boolean;
  readonly children?: ReactNode;
}) {
  return (
    <li
      className={cn(
        "inline-flex h-7.5 max-w-64 items-center gap-1.5 rounded-md border border-current/14 pl-2 text-sm",
        sent ? "bg-bubble pr-2 text-bubble-ink" : "pr-1",
      )}
      title={file.path}
    >
      {file.kind === "folder" ? (
        <Folder size={14} className="text-muted" />
      ) : (
        <FileTypeIcon
          path={file.path}
          className="size-3.75 text-(--file-color,var(--color-muted))"
        />
      )}
      <span className="truncate">{fileName(file.path)}</span>
      {children}
    </li>
  );
}

/** The files and folders of a draft, which the user can take out before sending. */
export function ComposerFiles({ draftKey }: { readonly draftKey: DraftKey }) {
  const t = useMessages().workspace;
  const [files, setFiles] = useAtom(draftFiles(draftKey));
  if (!files?.length) return null;
  return (
    <ul className="flex flex-wrap gap-1.5 px-1.5 pt-1 pb-0.5" aria-label={t.attachedFiles}>
      {files.map((file) => (
        <AttachedFile key={file.path} file={file}>
          <IconButton
            type="button"
            size="xs"
            aria-label={t.removeFile(fileName(file.path))}
            onClick={() => setFiles(unsentFiles(files, [file]))}
          >
            <X size={12} />
          </IconButton>
        </AttachedFile>
      ))}
    </ul>
  );
}

/** The files and folders a sent message pointed the agent to. */
export function TurnFiles({ files }: { readonly files: readonly TurnFile[] }) {
  const t = useMessages().workspace;
  return (
    <ul
      className="mb-1.5 ml-auto flex max-w-4/5 flex-wrap justify-end gap-1.5"
      aria-label={t.attachedFiles}
    >
      {files.map((file) => (
        <AttachedFile key={file.path} file={file} sent />
      ))}
    </ul>
  );
}

export function useImageProblemFace(draftKey: DraftKey): PillFace | undefined {
  const t = useMessages().workspace;
  const [problem, setProblem] = useAtom(imageProblem(draftKey));
  return problem
    ? {
        kind: "problem",
        key: "image:" + problem,
        icon: <ImageOff size={15} />,
        title:
          problem === "count"
            ? t.imageProblems.count(maxTurnImages)
            : problem === "fileCount"
              ? t.fileLimit(maxTurnFiles)
              : t.imageProblems[problem],
        dismiss: () => setProblem(undefined),
      }
    : undefined;
}

export function ComposerImages({ draftKey }: { readonly draftKey: DraftKey }) {
  const t = useMessages().workspace;
  const [images, setImages] = useAtom(draftImages(draftKey));
  const preparing = useAtomValue(preparingImages(draftKey));
  const [open, setOpen] = useState<string>();
  const index = images.findIndex((image) => image.id === open);
  const shown = images[index];
  if (!images.length && !preparing) return null;
  return (
    <ul
      className="flex flex-wrap gap-2 px-1.5 pt-1 pb-0.5"
      aria-label={t.attachedImages}
      aria-busy={preparing > 0}
    >
      {images.map((image) => (
        <li key={image.id} className="relative">
          <Pressable
            type="button"
            className="block size-15 cursor-zoom-in overflow-hidden rounded-lg border border-current/14"
            aria-label={t.openImage(image.name)}
            title={image.name}
            onClick={() => setOpen(image.id)}
          >
            <img
              src={image.thumbnail ?? image.url}
              alt=""
              draggable={false}
              className="size-full object-cover"
            />
          </Pressable>
          <Pressable
            type="button"
            className="absolute -top-1.5 -right-1.5 grid size-4.75 place-items-center rounded-full bg-ink text-canvas ring-2 ring-panel"
            aria-label={t.removeImage(image.name)}
            onClick={() => setImages((current) => current.filter((other) => other.id !== image.id))}
          >
            <X size={11} />
          </Pressable>
        </li>
      ))}
      {Array.from({ length: preparing }, (_, at) => (
        <li
          key={at}
          className="grid size-15 place-items-center rounded-lg border border-current/14 bg-current/8 text-muted"
          aria-hidden
        >
          <LoaderCircle size={16} className="animate-spin" />
        </li>
      ))}
      {shown && (
        <ImageViewer
          name={shown.name}
          index={index}
          count={images.length}
          onIndex={(next) => setOpen(images[next]?.id)}
          dismiss={() => setOpen(undefined)}
        >
          <ViewedImage src={shown.url} alt={shown.name} />
        </ImageViewer>
      )}
    </ul>
  );
}

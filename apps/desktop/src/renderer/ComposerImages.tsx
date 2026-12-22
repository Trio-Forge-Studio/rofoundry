import { Menu } from "@base-ui/react/menu";
import { RegistryContext, useAtom, useAtomValue } from "@effect/atom-react";
import { maxTurnFiles, maxTurnImages, type TurnFile } from "@rofoundry/contracts";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { File as FileIcon, Folder, ImageOff, LoaderCircle, Paperclip, X } from "lucide-react";
import {
  useContext,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type HTMLAttributes,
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
import { ImageViewer } from "./ImageViewer.tsx";
import { useMessages } from "./i18n/runtime.ts";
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
      <input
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
          <Menu.Trigger className="thread-attach" aria-label={t.attachFiles} disabled={disabled}>
            <Paperclip size={17} />
          </Menu.Trigger>
        </Hint>
        <Menu.Portal>
          <Menu.Positioner side="top" align="end" sideOffset={6} className="z-50">
            <Menu.Popup className="dropdown-glass min-w-36 rounded-lg p-1">
              <Menu.Item className={itemClass} onClick={() => input.current?.click()}>
                <FileIcon size={15} />
                {t.chooseFiles}
              </Menu.Item>
              <Menu.Item
                className={itemClass}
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

const itemClass =
  "row cursor-pointer gap-2 text-sm outline-none data-highlighted:bg-raised data-highlighted:text-ink";

/** The files and folders of a draft, which the user can take out before sending. */
export function ComposerFiles({ draftKey }: { readonly draftKey: DraftKey }) {
  const t = useMessages().workspace;
  const [files, setFiles] = useAtom(draftFiles(draftKey));
  if (!files?.length) return null;
  return (
    <ul className="composer-files" aria-label={t.attachedFiles}>
      {files.map((file) => {
        const name = fileName(file.path);
        return (
          <li key={file.path} className="composer-file" title={file.path}>
            {file.kind === "folder" ? <Folder size={14} /> : <FileTypeIcon path={file.path} />}
            <span className="truncate">{name}</span>
            <button
              type="button"
              className="composer-file-remove"
              aria-label={t.removeFile(name)}
              onClick={() => setFiles(unsentFiles(files, [file]))}
            >
              <X size={12} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** The files and folders a sent message pointed the agent to. */
export function TurnFiles({ files }: { readonly files: readonly TurnFile[] }) {
  const t = useMessages().workspace;
  return (
    <ul className="composer-files turn-files" aria-label={t.attachedFiles}>
      {files.map((file) => (
        <li key={file.path} className="composer-file" title={file.path}>
          {file.kind === "folder" ? <Folder size={14} /> : <FileTypeIcon path={file.path} />}
          <span className="truncate">{fileName(file.path)}</span>
        </li>
      ))}
    </ul>
  );
}

export function ImageAlert({ draftKey }: { readonly draftKey: DraftKey }) {
  const t = useMessages().workspace;
  const [problem, setProblem] = useAtom(imageProblem(draftKey));
  if (!problem) return null;
  return (
    <div role="alert" className="surface-glass flex items-center gap-2 text-sm text-danger">
      <ImageOff size={15} className="shrink-0" />
      <span className="min-w-0 flex-1 wrap-anywhere">
        {problem === "count"
          ? t.imageProblems.count(maxTurnImages)
          : problem === "fileCount"
            ? t.fileLimit(maxTurnFiles)
            : t.imageProblems[problem]}
      </span>
      <button
        type="button"
        className="icon"
        aria-label={t.dismiss}
        onClick={() => setProblem(undefined)}
      >
        <X size={14} />
      </button>
    </div>
  );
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
    <ul className="composer-images" aria-label={t.attachedImages} aria-busy={preparing > 0}>
      {images.map((image) => (
        <li key={image.id}>
          <button
            type="button"
            className="composer-image"
            aria-label={t.openImage(image.name)}
            title={image.name}
            onClick={() => setOpen(image.id)}
          >
            <img src={image.thumbnail ?? image.url} alt="" draggable={false} />
          </button>
          <button
            type="button"
            className="composer-image-remove"
            aria-label={t.removeImage(image.name)}
            onClick={() => setImages((current) => current.filter((other) => other.id !== image.id))}
          >
            <X size={11} strokeWidth={2.5} />
          </button>
        </li>
      ))}
      {Array.from({ length: preparing }, (_, at) => (
        <li key={at} className="composer-image composer-image-pending" aria-hidden>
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
          <img src={shown.url} alt={shown.name} />
        </ImageViewer>
      )}
    </ul>
  );
}

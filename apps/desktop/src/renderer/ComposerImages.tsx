import { RegistryContext, useAtom, useAtomValue } from "@effect/atom-react";
import { maxTurnImages, turnImageTypes } from "@rofoundry/contracts";
import { ImageOff, ImagePlus, LoaderCircle, X } from "lucide-react";
import {
  useContext,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type HTMLAttributes,
} from "react";

import {
  attachImages,
  draftImages,
  imageProblem,
  imageType,
  preparingImages,
} from "./draftImages.ts";
import type { DraftKey } from "./drafts.ts";
import { ImageViewer } from "./ImageViewer.tsx";
import { useMessages } from "./i18n/runtime.ts";
import { Hint } from "./ui/tooltip.tsx";

const isImage = (file: { readonly name: string; readonly type: string }) =>
  file.type.startsWith("image/") || !!imageType(file);

/**
 * Props for the composer box that take pasted and dropped images. They act in
 * the capture phase, before the editor inserts a dropped file as text.
 */
export function useImageIntake(draftKey: DraftKey) {
  const registry = useContext(RegistryContext);
  const [dropping, setDropping] = useState(false);
  const carriesImage = (event: DragEvent) =>
    [...event.dataTransfer.items].some(
      (item) => item.kind === "file" && item.type.startsWith("image/"),
    );
  return {
    "data-dropping": dropping || undefined,
    onPasteCapture(event: ClipboardEvent) {
      const files = [...event.clipboardData.files].filter(isImage);
      // An office document copies its text with a picture of it. The text wins.
      if (!files.length || event.clipboardData.getData("text/plain")) return;
      event.preventDefault();
      event.stopPropagation();
      void attachImages(registry, draftKey, files);
    },
    onDragOverCapture(event: DragEvent) {
      if (!carriesImage(event)) return;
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
      const files = [...event.dataTransfer.files].filter(isImage);
      if (!files.length) return;
      event.preventDefault();
      event.stopPropagation();
      void attachImages(registry, draftKey, files);
    },
  } satisfies HTMLAttributes<HTMLDivElement> & { "data-dropping": true | undefined };
}

export function AttachImages({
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
        accept={turnImageTypes.join(",")}
        onChange={(event) => {
          void attachImages(registry, draftKey, [...(event.currentTarget.files ?? [])]);
          event.currentTarget.value = "";
        }}
      />
      <Hint side="top" label={t.attachImages}>
        <button
          type="button"
          className="thread-attach"
          aria-label={t.attachImages}
          disabled={disabled}
          onClick={() => input.current?.click()}
        >
          <ImagePlus size={17} />
        </button>
      </Hint>
    </>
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
        {problem === "count" ? t.imageProblems.count(maxTurnImages) : t.imageProblems[problem]}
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

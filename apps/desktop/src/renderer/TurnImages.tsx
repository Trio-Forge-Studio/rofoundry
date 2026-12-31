import { useAtomValue } from "@effect/atom-react";
import type { ThreadId, TurnImage } from "@rofoundry/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { ImageOff } from "./icons.tsx";
import { type ComponentProps, useState } from "react";

import { turnImageAtom } from "./atoms.ts";
import { type DraftImage, fitWithin } from "./draftImages.ts";
import { ImageViewer, MissingImage, ViewedImage, viewedMissing } from "./ImageViewer.tsx";
import { useMessages } from "./i18n/runtime.ts";
import { Pressable } from "./ui/button.tsx";

type Size = Pick<TurnImage, "width" | "height">;

const square = "size-28 object-cover";
/** A lone image keeps its shape. */
const lone = "max-h-48 max-w-full object-contain";
/** A lone image of a known size keeps its box while it loads, so the row does not jump. */
const reserved =
  "aspect-(--image-ratio) w-[calc(min(12rem,var(--image-height))*var(--image-ratio))] max-w-full object-contain";

/** The look of each thumbnail of a message, and of what shows while one loads. */
function thumbnailClasses(images: readonly Size[]) {
  const [image] = images;
  if (images.length !== 1 || !image) return { shown: square, missing: square };
  return image.width && image.height
    ? { shown: reserved, missing: reserved }
    : { shown: lone, missing: square };
}

/** The timeline shows the thumbnail. Only the viewer loads the image itself. */
function StoredImage({
  threadId,
  image,
  alt,
  classes,
}: {
  readonly threadId: ThreadId;
  readonly image: TurnImage;
  readonly alt: string;
  /** Absent in the viewer. */
  readonly classes?: ReturnType<typeof thumbnailClasses>;
}) {
  const t = useMessages().workspace;
  const data = useAtomValue(turnImageAtom(`${threadId}/${image.id}${classes ? "/thumbnail" : ""}`));
  if (AsyncResult.isSuccess(data)) {
    const source = { src: data.value, alt, draggable: false, decoding: "async" } as const;
    return classes ? <img className={classes.shown} {...source} /> : <ViewedImage {...source} />;
  }
  return (
    <MissingImage
      className={classes?.missing ?? viewedMissing}
      role={AsyncResult.isFailure(data) ? "img" : "status"}
    >
      {AsyncResult.isFailure(data) && (
        <>
          <ImageOff size={15} />
          {t.imageUnavailable}
        </>
      )}
    </MissingImage>
  );
}

function Thumbnail({ image, ...props }: ComponentProps<"button"> & { readonly image: Size }) {
  const { width, height } = image;
  // A thumbnail is at most 512 pixels wide or high.
  const box = width && height ? fitWithin(width, height, 512) : undefined;
  return (
    <Pressable
      type="button"
      className="block min-w-0 cursor-zoom-in overflow-hidden rounded-2xl border border-current/10 bg-bubble"
      style={
        box && { "--image-height": `${box.height}px`, "--image-ratio": box.width / box.height }
      }
      {...props}
    />
  );
}

const rowClass = "mb-1.5 ml-auto flex max-w-4/5 flex-wrap justify-end gap-1.5";

/** The images of a message on its way to the server, from the composer's copies. */
export function SendingImages({ images }: { readonly images: readonly DraftImage[] }) {
  const { shown } = thumbnailClasses(images);
  return (
    <div data-message className={rowClass}>
      {images.map((image) => (
        <Thumbnail key={image.id} image={image} disabled title={image.name}>
          <img
            className={shown}
            src={image.thumbnail ?? image.url}
            alt={image.name}
            draggable={false}
          />
        </Thumbnail>
      ))}
    </div>
  );
}

/** The images a user sent with a message. A click opens one at full size. */
export function TurnImages({
  threadId,
  images,
}: {
  readonly threadId: ThreadId;
  readonly images: readonly TurnImage[];
}) {
  const t = useMessages().workspace;
  const [open, setOpen] = useState<number>();
  const shown = open === undefined ? undefined : images[open];
  const classes = thumbnailClasses(images);
  return (
    <div data-message className={rowClass}>
      {images.map((image, index) => (
        <Thumbnail
          key={image.id}
          image={image}
          aria-label={t.openImage(image.name)}
          title={image.name}
          onClick={() => setOpen(index)}
        >
          <StoredImage threadId={threadId} image={image} alt="" classes={classes} />
        </Thumbnail>
      ))}
      {shown && open !== undefined && (
        <ImageViewer
          name={shown.name}
          index={open}
          count={images.length}
          onIndex={setOpen}
          dismiss={() => setOpen(undefined)}
        >
          <StoredImage threadId={threadId} image={shown} alt={shown.name} />
        </ImageViewer>
      )}
    </div>
  );
}

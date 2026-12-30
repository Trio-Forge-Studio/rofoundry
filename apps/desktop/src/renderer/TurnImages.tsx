import { useAtomValue } from "@effect/atom-react";
import type { ThreadId, TurnImage } from "@rofoundry/contracts";
import type { CSSProperties } from "react";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { ImageOff } from "./icons.tsx";
import { useState } from "react";

import { turnImageAtom } from "./atoms.ts";
import { type DraftImage, fitWithin } from "./draftImages.ts";
import { ImageViewer } from "./ImageViewer.tsx";
import { useMessages } from "./i18n/runtime.ts";

/** The timeline shows the thumbnail. Only the viewer loads the image itself. */
function StoredImage({
  threadId,
  image,
  alt,
  full,
}: {
  readonly threadId: ThreadId;
  readonly image: TurnImage;
  readonly alt: string;
  readonly full?: boolean;
}) {
  const t = useMessages().workspace;
  const data = useAtomValue(turnImageAtom(`${threadId}/${image.id}${full ? "" : "/thumbnail"}`));
  if (AsyncResult.isSuccess(data))
    return <img src={data.value} alt={alt} draggable={false} decoding="async" />;
  return (
    <span className="thread-image-missing" role={AsyncResult.isFailure(data) ? "img" : "status"}>
      {AsyncResult.isFailure(data) && (
        <>
          <ImageOff size={15} />
          {t.imageUnavailable}
        </>
      )}
    </span>
  );
}

/** The box of an image's thumbnail, which is at most 512 pixels wide or high. */
function reserved({ width, height }: Pick<TurnImage, "width" | "height">) {
  if (!width || !height) return undefined;
  const shown = fitWithin(width, height, 512);
  const style: CSSProperties & Record<`--${string}`, string> = {
    "--image-height": `${shown.height}px`,
    "--image-ratio": String(shown.width / shown.height),
  };
  return { "data-sized": true, style };
}

/** The images of a message on its way to the server, from the composer's copies. */
export function SendingImages({ images }: { readonly images: readonly DraftImage[] }) {
  return (
    <div data-message className="thread-images" data-count={images.length}>
      {images.map((image) => (
        <button key={image.id} type="button" disabled title={image.name} {...reserved(image)}>
          <img src={image.thumbnail ?? image.url} alt={image.name} draggable={false} />
        </button>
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
  return (
    <div data-message className="thread-images" data-count={images.length}>
      {images.map((image, index) => (
        <button
          key={image.id}
          type="button"
          aria-label={t.openImage(image.name)}
          title={image.name}
          onClick={() => setOpen(index)}
          {...reserved(image)}
        >
          <StoredImage threadId={threadId} image={image} alt="" />
        </button>
      ))}
      {shown && open !== undefined && (
        <ImageViewer
          name={shown.name}
          index={open}
          count={images.length}
          onIndex={setOpen}
          dismiss={() => setOpen(undefined)}
        >
          <StoredImage threadId={threadId} image={shown} alt={shown.name} full />
        </ImageViewer>
      )}
    </div>
  );
}

import { useAtomValue } from "@effect/atom-react";
import type { ThreadId } from "@rofoundry/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { FileX } from "./icons.tsx";
import { lazy, Suspense, useCallback, useRef, useState, type ReactNode } from "react";

import { filePreviewAtom } from "./atoms.ts";
import { fileIcon, mentionedFolders, OpenFile } from "./FileChip.tsx";
import { ImageViewer, MissingImage, ViewedImage, viewedMissing } from "./ImageViewer.tsx";
import { useMessages } from "./i18n/runtime.ts";

const HighlightedCode = lazy(() => import("./HighlightedCode.tsx"));
/** Coloring a longer file would hold up the window. */
const maxHighlighted = 100_000;

const isImage = (path: string) => fileIcon(path).token === "image" || /\.svg$/i.test(path);

function Preview({
  threadId,
  path,
  folders,
}: {
  readonly threadId: ThreadId;
  readonly path: string;
  readonly folders: readonly string[];
}) {
  const t = useMessages().workspace;
  const file = useAtomValue(filePreviewAtom(JSON.stringify([threadId, path, folders])));
  if (!AsyncResult.isSuccess(file))
    return (
      <MissingImage className={viewedMissing} role="status">
        {AsyncResult.isFailure(file) && (
          <>
            <FileX size={15} />
            {t.previewUnavailable}
          </>
        )}
      </MissingImage>
    );
  if (file.value.kind === "image") return <ViewedImage src={file.value.url} alt={path} />;
  const { text } = file.value;
  return (
    <pre
      className="max-h-full w-full max-w-240 self-start overflow-auto rounded-lg border border-line bg-panel px-4 py-3.5 text-panel-ink shadow-2xl shadow-black/65"
      tabIndex={0}
    >
      <code>
        {text.length > maxHighlighted ? (
          text
        ) : (
          <Suspense fallback={text}>
            <HighlightedCode
              code={text}
              language={path.slice(path.lastIndexOf(".") + 1).toLowerCase()}
              streaming={false}
            />
          </Suspense>
        )}
      </code>
    </pre>
  );
}

/** Makes the files a reply names open in the viewer. The arrow keys move through its images. */
export function ReplyFiles({
  threadId,
  text,
  children,
}: {
  readonly threadId: ThreadId;
  readonly text: string;
  readonly children: ReactNode;
}) {
  const reply = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<{ readonly files: readonly string[]; index: number }>();
  const open = useCallback((path: string) => {
    const chips = reply.current?.querySelectorAll<HTMLElement>("[data-file]") ?? [];
    const images = new Set(Array.from(chips, (chip) => chip.dataset.file ?? "").filter(isImage));
    const files = images.has(path) ? [...images] : [path];
    setShown({ files, index: files.indexOf(path) });
  }, []);
  const path = shown?.files[shown.index];
  return (
    <div ref={reply}>
      <OpenFile value={open}>{children}</OpenFile>
      {shown && path && (
        <ImageViewer
          name={path}
          index={shown.index}
          count={shown.files.length}
          onIndex={(index) => setShown({ ...shown, index })}
          dismiss={() => setShown(undefined)}
        >
          <Preview key={path} threadId={threadId} path={path} folders={mentionedFolders(text)} />
        </ImageViewer>
      )}
    </div>
  );
}

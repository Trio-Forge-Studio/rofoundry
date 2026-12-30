import type { ArtEntry, ThreadId } from "@rofoundry/contracts";
import { CircleCheck } from "../../icons.tsx";
import { useMessages } from "../../i18n/runtime.ts";
import { CommentForm } from "../Review.tsx";
import type { AssetsApi } from "../useAssets.ts";

/** Shows where an asset stands on Roblox. Publishing uploads the new and changed ones. */
export function ArtReview({
  threadId,
  entry: { file, roblox },
  api,
}: {
  threadId: ThreadId;
  entry: ArtEntry;
  api: Pick<AssetsApi, "commentArt">;
}) {
  const t = useMessages();
  return (
    <div className="art-review">
      <p className="art-status" role="status">
        {roblox?.current ? (
          <>
            <CircleCheck size={14} /> {t.art.status.current} <span>{roblox.id}</span>
          </>
        ) : roblox ? (
          t.art.status.changed
        ) : (
          t.art.status.new
        )}
      </p>
      <CommentForm send={(comment) => api.commentArt(threadId, file, comment)} />
    </div>
  );
}

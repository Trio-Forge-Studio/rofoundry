import type { ThreadId } from "@rofoundry/contracts";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { runtime, Session } from "../atoms.ts";

export type Story = { threadId: ThreadId; story: string };

const catalog = Atom.family((threadId: ThreadId) =>
  runtime
    .atom(Session.use(({ client }) => client.listStories({ threadId })))
    .pipe(Atom.setIdleTTL("5 minutes")),
);

export const storyCatalog = Atom.family((threadId: ThreadId) =>
  catalog(threadId).pipe(Atom.swr({ staleTime: 0 })),
);

const revision = Atom.family((threadId: ThreadId) =>
  catalog(threadId).pipe(
    Atom.map((result) => AsyncResult.getOrElse(result, () => undefined)?.revision),
  ),
);

class StoryKey extends Data.Class<Story> {}
type Thumbnail = { catalogRevision: string | undefined; image: string };
const thumbnails = Atom.family(({ threadId, story }: Story) =>
  runtime
    .atom((get) => {
      const catalogRevision = get(revision(threadId));
      // Only a manual refresh requests the same revision twice.
      const previous = get
        .self<AsyncResult.AsyncResult<Thumbnail>>()
        .pipe(Option.flatMap(AsyncResult.value));
      const force = Option.exists(previous, (value) => value.catalogRevision === catalogRevision);
      return Session.use(({ client }) =>
        client.storyThumbnail({
          threadId,
          story,
          ...(catalogRevision && { catalogRevision }),
          force,
        }),
      ).pipe(Effect.map((image) => ({ catalogRevision, image })));
    })
    .pipe(
      Atom.mapResult(({ image }) => image),
      Atom.setIdleTTL("5 minutes"),
    ),
);

export const storyThumbnail = (threadId: ThreadId, story: string) =>
  thumbnails(new StoryKey({ threadId, story }));

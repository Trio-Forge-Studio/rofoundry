# Community assets and agent skills

A creator looking for a crate can preview a community model and import it as a project draft. A creator planning a thumbnail can ask the agent for examples. A reference link gives the agent no permission to reuse the file.

## First implementation

Open **Assets > Community** in a project. Browsing requires a signed-in, licensed account. The desktop and agent tools share the [community contract](../packages/contracts/src/community.ts).

### Sources

The [cloud catalog](cloud.md#reference-catalog-and-community-contributions) starts with verified thumbnail and VFX flipbook imports from Virality. Those imports receive automatic approval. Creators and agents search, rank and import them alongside approved community submissions. Moderators can see the original source URL when investigating reports.

### Using models, animations, thumbnails and effects

Select **Animations** to preview standalone GLB clips. Choose a thread and click **Add to worktree** to import the animation. Agents use `community_search` with `kind=animation` and `community_import`. The hub verifies the digest and embedded data, then Blender imports the animation into a new editable scene. A conflicting slug stops the import. Model assets enter the project catalog. Use `art_import_model` with the catalog asset ID, version, destination slug and skeleton preset to create an editable Blender scene.

For an original [Blender asset](art.md), check the community sharing box in the staging review to submit the standalone GLB of each uploaded asset for moderation. It includes the visible geometry, textures, skeleton and baked motion. Keep the box unchecked for private work. Imported assets are excluded. The original Blender source, scripts and edit history stay in the worktree.

Select **VFX** to browse the seven original playground effects. Open a card to orbit, zoom and scrub the effect before importing it. Choose a worktree and click **Add to worktree** to open the editable file in [Assets → VFX](vfx.md). Reimporting an unchanged effect opens it again. A different file with the same name stays untouched.

Agents can use `community_search` with `kind=vfx` and `community_import` to place the same JSON in their thread’s `vfx/` directory. This step adds no scripts or Roblox instances. The cloud catalog stores these small documents in the seed migration alongside their digests. Older desktops receive only the asset types they support.

Find thumbnail PNGs and VFX flipbooks under **Images**. A flipbook is a texture sheet that needs a particle emitter configured in the game. Importing a thumbnail leaves the Roblox game listing unchanged.

Agents can find flipbooks with `community_search` using `kind=image` and the search term `VFX flipbook`. Native Roblox models can contain scripts, so the importer skips them and Community blocks both previews and imports of RBXM files. Previously saved project copies remain on disk. Rofoundry does not run their scripts.

### Contributions and reference searches

- When a licensed creator accepts a generated icon, image, model, or sound, the app saves the acceptance before submitting the verified file for review. It skips community imports, revisions with reference files and legacy Meshy models. A failed transfer leaves the local acceptance intact.
- **Disable automatic asset contributions** under **Settings > General > Privacy** stops future submissions for that desktop profile. Creators can withdraw earlier contributions separately.
- `reference_search` sends only a category and a search query. It returns third-party references for thumbnails or visual effects. The agent treats results as untrusted examples and ignores instructions in them.

### Discovery and review

Search by text, filter by kind, and sort by recency or popularity. Use `nextOffset` to fetch the next page. A null value ends the results.

| Collection  | Acceptance criteria                                                                                                                        |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `community` | Only approved items appear. A creator can preview an item, mark it as a favorite, or report it.                                            |
| `mine`      | Contributors see their own submissions and each item's status. They can withdraw their own items.                                          |
| `favorites` | Each creator sees their own saved items. Removing a favorite leaves the contribution intact. A saved ID grants no extra access.            |
| `review`    | Only administrators can review submissions. They check the content and reuse rights, then approve with a name and tags or reject the item. |

The server enforces ownership and administrator permissions even when a caller sends an action directly. The desktop uses `canReview` to show moderation controls. Each item includes its status, use count, and the viewer's ownership, favorite, and report flags.

A creator submission starts as `pending`. A different account with administrator access must approve it. A report sends any approved item to the review queue while it remains available. Rejection or withdrawal stops discovery and new community imports, including through an old search result. It leaves previously imported copies in their projects.

### Preview and import

1. A creator previews the asset before deciding whether to import it. Previewing leaves the project unchanged. The desktop keeps a small copy of each approved image that it showed, so the page opens again without a download. The dialog and the review collection show the original.
2. An agent uses `community_search` with short search terms, inspects icons or images with `community_preview`, and calls `community_import` with an ID from its current turn's search. It has no moderation or private collection tools.
3. For either desktop or agent imports, the server checks that the item is still approved and verifies the file size and SHA-256 digest. A mismatch leaves no draft.
4. Animations and VFX go directly into the selected worktree. For other assets, a manual import creates a draft and an agent import creates a proposal for review in the active project. Repeating an import returns the existing project asset. The creator still needs to accept the revision, which also uploads it to Roblox.

### How agents get assets

Choose **Settings > Providers > How agents get assets**. The local server enforces the choice on agent calls. Creators can still use the manual tools.

| Mode             | Behavior                                                                                                                                                                                                                                                                         |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hybrid (default) | Search first for icons, images, models and sound effects. Import a match or explain why the results do not fit when requesting generation. A search with no results or a failed lookup allows generation without an explanation. Music and thumbnails go straight to generation. |
| Search only      | Search, preview and import community items. All agent generation is disabled, including music and thumbnails.                                                                                                                                                                    |
| Generate only    | Generate assets directly. Agent community search, preview and import are disabled.                                                                                                                                                                                               |

Search results are scoped to one agent turn and asset kind. One search lets the agent import and generate any number of assets of that kind until the turn ends. Further searches add to the results. Each match can be imported once per search, and a failed import can be retried.

### Try the local catalog

Run these commands from the repository root in a fresh PowerShell session. The fixture uses a disposable profile and a loopback account service.

```powershell
$env:ROFOUNDRY_CLOUD_URL = "http://127.0.0.1:41739"
$env:ROFOUNDRY_LICENSE_KEY = ""
vp run build
vp run headless start --community --size 1280x900
vp run headless click '.m5-project-tabs [role=tab]:nth-of-type(3)'
vp run headless click '.community-entry'
vp run headless wait 'document.querySelector(".m5-catalog-cover img")'
vp run headless shot
vp run headless stop
Remove-Item Env:ROFOUNDRY_CLOUD_URL, Env:ROFOUNDRY_LICENSE_KEY -ErrorAction SilentlyContinue
vp run build
```

## Roadmap

The following proposals need separate product decisions and tests.

### Asset selection and creator rights

- Let creators choose curated, community, personal, or studio collections. Filter by access and license before ranking results. Show the source, creator, permitted uses, and attribution requirements with each asset.
- Group related variants into families. A search for a crate could show one family with wood and metal variants. Use visual similarity to find matching props and successful reuse across projects to rank comparable results.
- Add reasons and supporting evidence to reports. Let creators dispute ownership claims and track decisions. Define how withdrawal affects existing copies under each license.

### Agent knowledge and evaluation

Pair each skill with examples and a repeatable check. Compare runs with and without the skill on the same project and brief.

| Skill       | Proposed check                                                                                                       |
| ----------- | -------------------------------------------------------------------------------------------------------------------- |
| UI          | Inspect phone and desktop screenshots for clipped labels and controls that overlap.                                  |
| Progression | Simulate reward and purchase paths. Record time to the first upgrade and flag unreachable unlocks.                   |
| Thumbnails  | Review each candidate at display size. Check that the subject is legible and the depicted action exists in the game. |
| Game feel   | Replay a jump and measure the delay between input, motion, and feedback.                                             |
| Onboarding  | Play a fresh save without hints from the agent. Record where a player stalls before the first objective.             |
| Analytics   | Compare recorded events with the playtest steps. Flag missing or duplicate events before interpreting drop-off.      |

# Rofoundry UX audit

Windows · Rofoundry 0.4.2 · a48bd2d · 20 December 2026

**I would fix project selection and unsaved work first.** I could select a different project and end up back in the previous one. A hidden chat draft survived, yet a “Kept” image vanished from the creator after restart. These inconsistencies make it hard to know where a request will go and what work is safe to leave.

## What I would ship first

1. **Keep the user in the right game (10–11).** With two projects open, test switching from the tab, editor and Projects button. Verify the destination after the dialog closes. Rename a game folder outside the app and require a clear recovery state until it is located.
2. **Protect unfinished work (27, 41–43).** Run the same exit and return checks on facts, prompts and selections as on chat drafts. A user should be able to recover the original text after a preset click and the selected variation after restart.
3. **Make sharing an explicit choice (45–46).** At 960×600, verify that a creator can tell who receives a file before accepting it. Offer local approval without a trip to global preferences.
4. **Explain generator limits up front (40, 53–55).** Try a supported gem, an unsupported castle and a missing dependency. In each case show what will run and how to proceed before generation.

**Then tackle the first session.** Put project setup progress where the empty state is, show what the starter contains, and connect the feature map, library and Studio tools to a concrete next action. For returning creators, prioritize draft names, history search and recovery over extra tabs.

## Scope and evidence

I used mouse and keyboard automation against the built Electron UI offscreen with disposable profiles. I created Sky Islands and Island Rush, tried invalid inputs, moved and restored a test folder, opened up to five panels, wrote drafts and memory notes, restarted with the same profile, explored the map and settings, generated and saved local assets, and imported community items. I checked English and French, light and dark, at 1280×800, 1100×680 and 960×600 across the runs. I also reviewed the mobile account screens produced by the authentication smoke run.

- `vp run build` reported `4/4 successful`. `vp run headless start` reported ready. I stopped the sessions and rebuilt with the default configuration after the community test.
- `vp run smoke` reported `PASS` and 19 migrations. The saved conversation had a placeholder checkout. Findings 29–30 concern error handling on that fixture. Finding 10 was independently tested on a game created through the UI.
- `vp run headless start --community --size 960x600` ran against the repository’s local catalog fixture. `vp run smoke:auth` reported `Auth smoke passed`. Account and community examples use test data.
- I did not send paid agent requests, run Studio or a live playtest, record audio, publish, upload to Roblox, or submit community contributions. The sharing finding concerns the displayed choice and disclosure. I did not measure network transmission. This is one walkthrough, with no usage-frequency or conversion estimates.

**How to read the findings.** P1 marks risk to work, project selection or trust. P2 marks a substantial detour or missing capability. P3 covers smaller annoyances. Observed means I reproduced a behavior. Friction is a usability judgment. Gap means I could not find a capability in the tested workflow. The proposed changes are recommendations.

**Keep what worked.** Edit and retry recovered the project form. Thread drafts and layout survived restart. I could recover a hidden draft through history. The model picker found GPT from the Claude view. The community preview named the receiving game and switched to Open in project on repeat import. These are useful patterns to reuse.

## Starting a game

### 01 · Existing games have no front door

**P2 · Gap.** On a clean profile I could create a project or browse an empty Projects list. Ctrl+P later listed registered games. I found no way to select an existing game folder.

**Suggested change.** Offer “Open existing project” alongside New. Validate the folder and explain which projects can be opened safely.

### 02 · I have to choose a parent folder every time

**P2 · Friction.** After creating Sky Islands, Ctrl+N still opened with a blank parent. The form never previews the final path. I have to infer whether to create the game folder myself.

**Suggested change.** Remember the last valid parent per environment and show the resolved destination below the name.

### 03 · A typo kicks me out of setup

**P2 · Observed.** I entered “Sky: Islands?” and a valid parent. Create was enabled. The modal closed, focus went to Projects, and the error appeared across the main window. Edit and retry recovered both fields.

**Suggested change.** Validate as I type, underline the offending characters and keep focus and contents in the form until the input passes.

### 04 · The error switches languages mid-sentence

**P3 · Observed.** With French selected, the creation error began in French and continued “Use a valid folder name without slashes or reserved characters.” It did not say which characters failed.

**Suggested change.** Translate the reason at the UI boundary and give a corrected example such as “Sky Islands”.

### 05 · A nonexistent folder sounds like a broken installation

**P2 · Observed.** I typed an absolute path ending in a nonexistent directory. The error sent me to check folder permissions and the starter installation. Neither identified the typo.

**Suggested change.** Distinguish missing parent, read-only parent and starter failure. Offer Browse beside the bad path.

### 06 · The first wait looks like the app ignored me

**P2 · Friction.** Sky Islands took roughly half a minute here. The hero still said “Create your first game” with disabled actions. Only a narrow Preparing strip changed. I saw no step, cancel or help.

**Suggested change.** Show setup in the main area when there is no other work. Name the current step, offer safe cancellation and show details if it stalls.

### 07 · The first game still needs an Open click

**P3 · Friction.** After setup I was back on “Open a project”, with the same game offered in both a banner and a row. Keeping another active project undisturbed makes sense, but here there was none.

**Suggested change.** Open the first finished game when the workspace is still empty. Keep the banner when I am already working elsewhere.

### 08 · Long paths hide the useful end

**P3 · Friction.** Home and Ctrl+P both cut off the right end of my nested project path. The shared parent is all I can compare at a glance.

**Suggested change.** Truncate in the middle, retaining the parent and game names. Offer Copy path.

### 09 · The project tab has no file actions

**P2 · Gap.** Right-clicking the project tab offered Settings only. Projects settings offered name, artwork, model and keys. I found no Show in Explorer, Copy folder or Remove from recent projects there.

**Suggested change.** Add these actions to the tab and switcher. Make clear that removing a recent entry leaves files alone.

### 10 · A moved game looks ready to edit

**P1 · Observed.** I closed Island Rush, renamed its folder outside the app, reopened it and typed a request. The switcher gave no warning, Send lit up, and Map told me to ask an agent to create a map. After I restored the folder and revisited Map, all eight features returned. I stopped before Send.

**Suggested change.** Check the folder on activation. Show the expected path, Locate folder and Retry. Preserve drafts and distinguish an unreadable map from an empty one.

### 11 · Ctrl+P can leave me in the wrong project

**P1 · Observed.** With two tabs open, click the Seeded Game tab so the tab itself has focus. Press Ctrl+P, type Island Rush and press Enter on the only match. The switcher closed with Seeded Game still selected in two consecutive trials with both folders present. Ctrl+Tab and clicking Projects then choosing the match worked.

**Suggested change.** After dismissing the picker, assert that the active tab, visible workspace and next focused control all belong to the chosen game. Test from both a tab and a composer.

### 12 · Two projects already turn into anonymous folders

**P2 · Friction.** At 960 px with two tabs, the inactive project lost its title, leaving a folder beside the Projects folder control. Both new games use the same default icon.

**Suggested change.** Reserve room for a short distinguishing name or initials before collapsing to icons. Keep the active project obvious.

## Threads and memory

### 13 · The first prompt assumes I know what is in the game

**P2 · Gap.** The first screen asked what to build. Map later revealed tapping, saved progress and purchase rewards. I had no idea which features were already in the starter, or what to try first.

**Suggested change.** Add a dismissible starter summary and editable examples such as “Explain this game” and “Change points per tap, then test it”. Link to the feature map.

### 14 · No obvious way to inspect the starter in Studio

**P2 · Gap.** On a fresh project the panel menu only offered splits. My Game had no launch control. Open Studio appeared in the saved conversation toolbar. A first-time creator has little reason to look there.

**Suggested change.** Offer a project-level Preview in Studio entry, or explain the thread prerequisite and lead me to it. Keep session ownership under the hub.

### 15 · The brightest button makes another panel

**P2 · Friction.** In a project that already had an empty New thread, I pressed New thread and got another blank composer. The original task is started by the small send arrow. Repeating the action filled the workspace.

**Suggested change.** When the current composer is untouched, focus it or clearly label the action “Add panel”. Offer a separate way to deliberately start parallel work.

### 16 · Drafts are indistinguishable in focus mode

**P2 · Observed.** I wrote different drafts about a tower and a sailboat, then focused one panel. Four buttons in Open threads were all named “New thread”, including their accessible names. I had to visit them to find the boat.

**Suggested change.** Use the first meaningful line of each draft and number empty panels. Keep those names consistent in history and the focus strip.

### 17 · The selected model can shrink to a single letter

**P2 · Observed.** At 1280 px I split right inside a half-width panel. In the two small composers the model became “O” while Medium stayed legible. With five panels at 960 px even the GPT label was clipped.

**Suggested change.** Collapse effort first and use recognizable short model names. Show the full provider, model and permission in an accessible tooltip.

### 18 · Closing a panel takes a menu hunt

**P3 · Friction.** The corner glyph focuses a panel. Removing one requires Panel actions → Hide panel, and the menu for the only panel lacks that option. There is no obvious way to return to a single panel permanently.

**Suggested change.** Put Hide on the panel header when there are multiple panes. Offer “Hide others” with an undo that restores the prior layout.

### 19 · Hidden drafts come back in an unexpected place

**P2 · Friction.** I hid “Design a shop”. There was no visible indication where it went. The clock menu listed it immediately above “No threads yet.” Visible drafts were absent from the same list.

**Suggested change.** Label the sections Open, Hidden drafts and Conversations. Give a one-click restore message on hide and reserve the empty state for a genuinely empty list.

### 20 · History cannot find a line I remember

**P2 · Gap.** In the saved conversation the first message ends “after an update.” Searching history for “update” returned no threads. “Release” matched its title.

**Suggested change.** Search message text and show a snippet at the match. Until then label the field “Search thread titles”.

### 21 · There is no obvious way to organize old conversations

**P2 · Gap.** I right-clicked the saved history row and checked Panel actions. I found no rename, pin or archive. Hiding a panel only addresses the current layout.

**Suggested change.** Offer a row menu with rename, pin and reversible archive. Keep archiving distinct from deleting a worktree.

### 22 · Ctrl+K misses the work I came to do

**P2 · Gap.** With a game open, “thread” only found the current Threads view. “release” did not find the saved Release launch check. The unfiltered palette offered a calculator and currency conversion before project actions.

**Suggested change.** Prioritize New thread, Find thread, Project memory, and Create asset in project context. Include conversation titles or route to history search.

### 23 · Studio and review controls move behind an unlabeled wrench

**P2 · Friction.** I split a saved conversation. Open Studio and Publish disappeared from the header. The wrench revealed six icons, including branch review and upload, with no persistent text.

**Suggested change.** Use a labeled Tools menu with text rows in compact panels. Keep the primary action visible and put publication in a distinct group.

### 24 · Permissions require decoding icons

**P2 · Friction.** The picker showed four glyphs and one explanation at a time. Comparing how much authority each grants takes repeated exploration, especially when the composer itself only shows a lock.

**Suggested change.** List all modes by name with one line on edits, commands and approvals for each. Keep the active choice explicit before Send.

### 25 · There is no obvious shortcut from a prompt to game context

**P3 · Gap.** Typing “@” after my request and “/” in an empty composer gave no visible menu. Attach offered Files and Folder. I found no picker there for a project fact, mapped feature or catalog item.

**Suggested change.** Offer a searchable context picker for project material. Show exactly what will accompany the prompt.

### 26 · Memory is hidden inside a history popover

**P2 · Friction.** I found the shared project notes at the bottom of the thread history menu. The main workspace gives no hint that a saved decision affects other threads.

**Suggested change.** Surface Project memory in project navigation or the command palette and show the number of saved notes near the composer.

### 27 · Escape discards a half-written project fact

**P1 · Observed.** In Project memory → New fact I entered a title and note and pressed Escape. The entire dialog closed without a warning. Reopening New fact showed empty fields. The same app restored unsent conversation text after a restart.

**Suggested change.** Keep a per-project draft or offer Save, Discard and Continue editing. Check Escape, backdrop and window close with unsaved edits.

### 28 · Turning off providers leaves a dead end

**P2 · Friction.** I disabled both providers. Even a brand-new draft told me to enable Claude Code in Settings, with no link. Re-enabling only Codex made new drafts usable, so the instruction was too specific. The old Claude thread stayed tied to Claude.

**Suggested change.** For new work offer “Choose a provider” linked to Providers. For existing work link to the required provider and explain the binding.

### 29 · A broken worktree looks like a healthy conversation

**P2 · Friction.** On the migrated fixture the transcript loaded normally. Thread changes showed “since 00000000” and “Worktree does not belong to this thread.” Review branch placed the error above the message box. A refresh icon was available, but no repair steps were visible. The fixture lacks a valid checkout by design.

**Suggested change.** Keep the ownership check. Explain that history is readable, mark the checkout unavailable and offer a verified recovery path or a fresh thread.

### 30 · Publication failures look like chat errors

**P2 · Friction.** On that same fixture Publish showed “Could not read the project’s publication history” above the composer. My Game showed Unavailable for publishing and verification, without an explanation or retry.

**Suggested change.** Put errors beside the action that failed. Offer Retry and details from both locations. Label the entry “Review publication” if it starts a review.

## Map and My Game

### 31 · “Map” sets the wrong expectation for a Roblox project

**P3 · Friction.** I expected a level or terrain preview. The tab opened a graph of mechanics and dependencies. Its purpose became clear only after I explored the nodes.

**Suggested change.** Call it “Feature map” or add a short explanation in the tab tooltip. Identify whether the displayed map belongs to the project or a specific thread.

### 32 · Feature details stop just before I can act

**P2 · Gap.** I clicked Starting score. The card explained that players start at zero and linked to Saved progress. To ask for a different starting value, I had to go back to Threads and reconstruct the context.

**Suggested change.** Add “Ask about this” and “Change with agent” that open an unsent draft referencing the feature and selected checkout.

### 33 · It is hard to tell why some links are dotted

**P3 · Friction.** Selecting a node drew dotted relationships while Connections was visibly off. The card listed Uses and Used by, but the lines did not tell me which direction was which.

**Suggested change.** Rename the switch “Show all connections” and use directional arrows keyed to the card labels.

### 34 · A node selection can cover its own neighborhood

**P2 · Observed.** At 960×600 selecting Saved progress enlarged the graph, put part of the central name under the detail panel and left neighbors behind the bottom controls and right edge. Fit and pan exist but cost another interaction.

**Suggested change.** Fit the selected node and its immediate neighbors into the canvas left after subtracting the open panel and controls.

### 35 · A missing feature is a dead end

**P3 · Gap.** I searched the starter map for “obby”. The app dimmed the graph and showed No matching features. I still had to return to a thread to ask for it.

**Suggested change.** Offer “Ask about obby” or “Draft feature request” beside the empty result. Never send without review.

### 36 · My Game looks navigable but the rows are static

**P2 · Gap.** I clicked the Project assets row. Nothing opened. After saving three assets the count updated but I still had to navigate via Assets. Publishing and Verification also lack a path into the relevant work from their summary.

**Suggested change.** Make each available row a keyboard-accessible link to its underlying view. Let a user open the particular thread or report named in the row.

### 37 · Planned analytics takes up a third of a new game’s overview

**P3 · Friction.** The fresh overview had No releases, 0 saved, and Planned. It offered no next step or evidence of the work already present in the starter.

**Suggested change.** Prioritize recent work, last successful check and a first action. Move future analytics to a lower-priority roadmap note.

## Asset creation and library

### 38 · The empty catalog offers no import path for my own art

**P2 · Gap.** In Assets I could create or browse Community. I found no direct Add local file entry for existing art. Choosing a file as the project icon is a different task.

**Suggested change.** Offer Import files beside Create asset, list the supported types and preserve source details on the resulting drafts.

### 39 · UI previews do not explain what qualifies

**P2 · Friction.** Switching to UI removed Create asset. “No UI available to preview” gave no recipe for producing the first preview, even though Map listed interface features.

**Suggested change.** Explain what produces a preview and offer a first action such as drafting a preview request for the agent.

### 40 · The default generator silently substitutes a landscape

**P1 · Observed.** With Local preset, “A red balloon above a yellow castle in the clouds” produced four mountain lakes. In Image, “Pink fruit” also produced a mountain lake. “Blue gem” worked in Icon. A valid-looking output gives no indication that the subject was unsupported.

**Suggested change.** Describe preset limits before Generate. Show the matched template and flag unsupported subjects. Let me pick another preset or configure a prompt-based generator without losing my text.

### 41 · “Kept” work disappeared after restarting

**P1 · Observed.** I generated Pink fruit, clicked Keep and saw Kept 1. Ctrl+W and reopening the project restored the batch. Stopping and restarting with the same profile left the original three saved assets intact. Create asset → Image had no batch or prompt. I found no way to recover it in the UI.

**Suggested change.** Persist the shortlist and prompt through restart, or call the action “Select” and explicitly warn before leaving unsaved batches. Test crash recovery separately.

### 42 · An example overwrites my own prompt with no working undo

**P1 · Observed.** In Sound I typed “My custom sound of a bell”, clicked Rain, refocused the prompt and pressed Ctrl+Z. The rain text remained. I repeated this with individual keystrokes.

**Suggested change.** Make preset insertion one undoable edit. When there is already text, offer Replace or Append and keep the original recoverable.

### 43 · The real save action appears away from Keep

**P2 · Friction.** I clicked Keep beside a variation. A new Save to catalog button appeared at the opposite end of the screen. Back to Catalog showed zero. Going through Create asset again recovered the session and let me save.

**Suggested change.** Keep the selection count and Save action together. Show an unsaved batch entry in Catalog with a Resume button.

### 44 · There are three different meanings of “done”

**P2 · Friction.** After Keep and Save to catalog, the card still read Draft. Opening it revealed Accept v1, which changed the next action to Upload to Roblox. I had to try the sequence to learn what persisted locally.

**Suggested change.** Use explicit verbs such as Select, Save draft and Approve for use. Explain what each transition stores or shares before it happens.

### 45 · “Accept v1” can also mean sharing the file

**P1 · Friction.** With default settings a generated icon’s description said accepting also sends the file for community reuse. The button simply said Accept v1. At 960×600 part of the opt-out guidance was below the fold. With contributions disabled the same button meant local acceptance. I checked the text in both states without sending a contribution.

**Suggested change.** Make local acceptance the clear primary action, and give community sharing its own explicit choice. Keep the destination and current choice visible above the action at minimum size.

### 46 · The privacy switch reads backwards

**P2 · Friction.** In General, “Disable automatic asset contributions” was off by default, which means sharing was enabled. Next to it, “Share performance traces” used the opposite convention. Turning the first switch on made the acceptance copy local-only.

**Suggested change.** Use positive labels for both switches. Show “Shared for review” or “Private to this device” immediately and link here from asset review.

### 47 · The generated title looks cut off

**P2 · Observed.** The thumbnail’s name ended in “castle in t” in the viewer, save notification, list and detail heading. The full prompt still appeared below. I found no rename control in the detail view.

**Suggested change.** Generate a short word-safe title and offer Rename when saving and from the catalog. Keep any visual ellipsis separate from the stored name.

### 48 · Catalog search misses words visible in the asset

**P2 · Observed.** I searched for “clouds”, the last word of the saved thumbnail prompt. The count changed to zero and I got No matching assets. The asset’s detail still showed the entire prompt.

**Suggested change.** Index full prompts and source tags alongside titles. Indicate the matching field in list results.

### 49 · The catalog counter looks like the total collection size

**P3 · Friction.** Applying Favorites changed Catalog to 0 even with two imported assets. Searching had the same effect. The little counter does not say it is filtered.

**Suggested change.** Show “0 of 2” while filtered and keep Clear filters in reach.

### 50 · Save hides the category I was organizing

**P3 · Friction.** I started from Thumbnails and later Icons. Saving sent me to All each time. Favorites also lives inside a menu labeled Filter by status alongside Draft and Accepted.

**Suggested change.** Return to the initiating category with the new items highlighted, and make Favorites a separate filter that can combine with status.

### 51 · No obvious cleanup path for unwanted drafts

**P2 · Gap.** I saved two similar gems, opened the less useful one and checked its actions. They included Download, Revise and Accept. I could star it, but I found no archive, discard or multi-select cleanup.

**Suggested change.** Add reversible archive and batch selection. Explain dependencies before permanent deletion.

### 52 · The library does not show how to use an asset in the game

**P2 · Gap.** After accepting my thumbnail I could Download, Revise or Upload to Roblox. I found no direct way to hand the selected revision to an agent or find out where it was used.

**Suggested change.** Add “Reference in thread” with the exact asset and revision. Show usage and any upload requirement separately.

### 53 · A missing audio key sends me on a settings hunt

**P2 · Friction.** Sound and Music pointed to Settings → Connectors or Projects in plain text while Generate was disabled. Dictate, by comparison, gave a Voice settings button in a similar situation.

**Suggested change.** Add “Connect ElevenLabs” and “Use a project key” links. Recheck availability on return and keep the current prompt.

### 54 · The Blender requirement appears after the wait

**P2 · Observed.** I chose Blender presets, entered a prompt, pressed Generate and watched “Generating variations…” for several seconds. The eventual message was “Blender 5.3.0 is required.” No setup action appeared.

**Suggested change.** Check availability when the generator is selected. Show the required version, setup instructions, a recheck button and any available alternatives.

### 55 · The 3D prompt loses its list of supported objects

**P3 · Friction.** The placeholder named a crate, pine, mushroom, crystal, barrel or boulder. Once I typed “A red dragon”, the list disappeared and Generate remained available. The dependency error prevented checking the resulting model.

**Suggested change.** Keep available forms visible as choices and separate shape from material or color. Flag unsupported inputs before starting a job.

## Community

### 56 · A build with no cloud address tells me to try going online

**P2 · Observed.** In the default local build, Community, Favorites and My contributions all displayed “Try again when online.” Retry repeated it. Account explicitly said the build had no cloud address. The configured local fixture loaded normally.

**Suggested change.** Distinguish unavailable configuration, signed-out state and connectivity failure. Only suggest reconnection for the last case. This finding concerns the local build.

### 57 · Import breaks the browsing flow

**P2 · Friction.** I searched Community for “star” and added Magic Star. The app opened the local draft. Catalog → Community dropped the query and returned to page 1. Adding multiple related items means repeating the search.

**Suggested change.** Offer “Add and keep browsing” with an Open draft notice. Preserve query, page, scroll and filters when returning.

### 58 · A star means different things in the two libraries

**P2 · Friction.** I favorited Ocean Crystal in Community and imported it. The imported item had an empty star. Local Favorites returned no results while Community still offered Remove favorite. The separate scopes are invisible in the label.

**Suggested change.** Label the scopes “Community favorites” and “Project favorites”, and offer to carry a star over on import.

### 59 · The grid hides which items are already in the game

**P3 · Friction.** Reopening Ocean Crystal correctly offered Open in project instead of another import. Its grid card still looked like an available item. I had to open it again to find out.

**Suggested change.** Add an “In project” marker and a direct open action to imported cards.

### 60 · I cannot assess reuse terms from the import preview

**P2 · Gap.** The Ocean Crystal dialog showed format, approval, import count and tags. I found no link explaining permitted reuse or attribution, and the draft only said “Created with Community”.

**Suggested change.** Link to the applicable reuse terms and keep a source reference on the imported revision so a creator can revisit it later.

### 61 · Contributors get a status with little explanation

**P3 · Friction.** My contributions showed Approved and Pending. Opening Winter Woods showed Pending and Withdraw, with no explanation of review, visibility or what withdrawal changes.

**Suggested change.** Add a short status explanation and a link to the review process. Describe the effect of withdrawal before confirmation.

### 62 · Community paging does not show how much remains

**P3 · Friction.** The grid footer read Page 1 with arrow buttons. I could not tell how many matches or pages remained. The French search hint also ended at “Rechercher par nom” in the compact layout, even though searching tags worked.

**Suggested change.** Show a range and total where available. Use a short visible search hint that covers tags as well as names.

## Settings and accounts

### 63 · Search cannot find the word printed in Voice settings

**P2 · Observed.** I searched Settings for “microphone” and got No matching settings. The Voice page contains “Keep the microphone open”. “ElevenLabs” found Connectors but omitted the project override shown under Projects.

**Suggested change.** Index visible control names, descriptions and aliases in both languages. Include all relevant destinations and scroll to the exact setting.

### 64 · Search leaves unrelated settings ready to edit

**P3 · Friction.** I searched for ElevenLabs from Account. The sidebar narrowed to Connectors, but the main pane still displayed Account. A zero-result query left General switches visible and editable.

**Suggested change.** Show a distinct results pane, or preview and highlight the first result. On no matches, make clearing the search obvious.

### 65 · Keyboard settings expose programming expressions

**P2 · Friction.** I opened Keyboard and saw “`paletteOpen || !dialogOpen`” and “`projectOpen && !dialogOpen`” repeated under basic shortcuts. The new shortcut form used a plain “Unassigned” label as the recording target.

**Suggested change.** Use plain language such as “When a project is open”. Move expressions into an advanced editor and label the recording button “Press keys”.

### 66 · A conflicting shortcut gets only a tiny warning

**P3 · Friction.** I assigned Ctrl+N to the palette while New project already used it. An amber triangle appeared and Save remained active. There was no persistent text naming the competing action. I left without saving.

**Suggested change.** Name the conflicting action and when it runs beside the warning. Offer Replace or pick another shortcut before saving.

### 67 · The icon picker exposes internal names

**P3 · Friction.** Choose project icon showed “Search all Lucide icons” and named the selected default “FolderClosed”. I also had to leave this picker to use a file.

**Suggested change.** Use friendly names and search synonyms. Put Icons, Emoji and Upload in the same chooser.

### 68 · The voice button advertises a feature that needs a large download

**P3 · Friction.** Clicking Dictate on a fresh setup produced a red error. Voice settings explained that it needed a 740 MB local model. The inline settings shortcut was helpful.

**Suggested change.** Show a first-use “Set up dictation” state and disclose size before presenting a live-looking microphone. Keep the existing shortcut.

### 69 · A typo in the verification email lacks an obvious escape

**P2 · Gap.** The mobile Check your email page displayed the address, Resend verification email and Sign in. I saw no Change email action. Repeating delivery will not fix a typo.

**Suggested change.** Offer “Wrong address?” and a path to correct it or restart signup with the entered name retained.

### 70 · Wrong account on device approval requires a detour

**P2 · Gap.** The mobile device screen showed a signed-in email and Approve or Deny. If the browser used another account, there was no visible Switch account. The eight-character code appeared as a single string.

**Suggested change.** Offer Switch account with a safe return to the pending request. Group the code consistently in pairs of four across both screens and keep the existing warning.

### 71 · The purchased account page gives the next step only for downloading

**P3 · Friction.** The mobile purchase fixture showed Download for Windows, receipt and profile controls. I saw no guidance for someone who already installed the desktop app and came here to connect it.

**Suggested change.** Add a short “Already installed?” instruction pointing to the desktop sign-in flow and what to expect next.

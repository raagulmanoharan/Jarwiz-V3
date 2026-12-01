# Jarwiz lean product pivot

**Current planning direction** The [ideation canvas plan](IDEATION-CANVAS-PLAN.md) builds on this foundation with board-wide context, collaborative decisions, research, visuals, prototypes, and universal variation branches. The implementation status below applies to the original lean foundation.

**Status** Implemented in the Jarwiz-Lean checkout. The execution record follows the plan.

**Baseline** Jarwiz-V3 at a7e7daf7e9ab7b9f7cf2ee77850cf92543a152a7. The separate Jarwiz-Lean checkout starts at that commit. Chopin was reviewed at 199f07e84601b37f82d43c12f7a8c8452c83a771.

**Agent Teams follow-up** The original plan below describes the first lean release. Jarwiz now serves as the Agent Manager in the same board chat. Builder, Research, and Design hand off their work to Jarwiz. The read-only Workspace Channel makes progress and decisions visible, and people apply card proposals after review. See the [project Kanban](jarwiz-project-kanban.json) for implementation and validation tasks.

## 1. Product strategy

Jarwiz is a desktop web workspace where people arrange ideas and code on a canvas, discuss the work beside it, and bring Jarwiz into the conversation when they need help. The board is the durable artifact. Board chat is where people think together. Comments keep feedback attached to the card it concerns.

The core loop takes one screen and one board.

1. Open a board from a workspace.
2. Put down a **Text** card or a **Code** card and arrange the work spatially.
3. Discuss the board in the right-side **Chat**. Reference a card when it matters.
4. Ask **@Jarwiz** for an answer or a suggestion. Review any proposed card change and apply it yourself.
5. Leave a comment on a card so someone can act on it later. Reopen the board and find the work and its conversation in place.

**The product contract**

| Surface | Owns | First release |
| --- | --- | --- |
| Canvas | The spatial arrangement of the work | Pan, zoom, select, move, resize, duplicate, delete, undo and redo, and fit board. |
| Composer | One board conversation, docked on the right | Send messages, reference a card, explicitly address Jarwiz, review a proposed card addition or edit. |
| Workspaces → boards | How people find and return to their work | Create, rename, switch, and reopen boards in named workspaces. Share an individual board. |
| Cards | What people author on the canvas | **Text** for prose, short notes, lists, checklists, and tables. **Code** for editable source as text. |
| Comments | What people discuss about a particular card | Start a card-level thread, reply, resolve, and reopen. |

The release covers desktop browsers with a keyboard and pointer. Design at 1440 × 900 and verify at 1280 × 800 and 1024 × 768. The minimum target is a desktop viewport, with keyboard and mouse behavior checked at browser zoom as well. At 1024, the left navigation can collapse and the right panel remains usable beside the canvas. The desktop layout has one interaction model.

**What counts as lean.** A primary workflow has one entry point per job. Features cut from the product leave the normal entry point, the client bundle, the first-party API, and the dependency tree after data and caller checks. Compatibility belongs in a migration or a clearly bounded legacy path with an exit criterion. The existing clone history is the archive for removed code.

## 2. Jobs to be done

| Job | Trigger and desired progress | UI contract | Success evidence |
| --- | --- | --- | --- |
| Start thinking visibly | When I have a rough idea, I want to put it somewhere editable and arrange it so I can make sense of it. | Empty board opens directly. Text and Code are the only create actions. A new card opens ready to type. | From the first board, one click creates a card. Moving and editing it requires no setup. |
| Find the right place | When I come back to a project, I want to know which workspace and board I am in and resume there. | The left rail groups boards under workspaces. The header shows the active workspace and board. Stable IDs survive renames. | Reload returns to the right board. Renaming preserves the board URL and canvas data. |
| Work together in context | When a teammate opens my board, I want both of us to see what changes and have one place to talk about it. | Shared card changes and the right-side transcript reach both people. Presence identifies who is on the board. | Two isolated browser profiles see each other, edit on the board, and exchange attributed messages. |
| Point at the specific thing | When a question is about a particular card, I want to refer to the card and avoid re-explaining it. | A visible card attachment in the composer becomes a navigable reference in the sent message. | Clicking a sent reference selects and frames the exact card, including after a rename or move. |
| Get help while keeping authorship | When I need a draft or a revision, I want Jarwiz to see the relevant work so I can evaluate a concrete suggestion. | Calling @Jarwiz can produce a reply and one proposal. A person reviews and applies it. | A proposal waits in chat. Applying it changes the intended card once. A newer human edit triggers a conflict. |
| Leave feedback someone can act on | When I notice an issue on a card, I want the comment to stay with it so the team can return to it later. | The card shows open threads, with author, replies, and resolution in the right panel. | A thread stays attached through moves, edits, renames, reloads, and reconnects. Its history survives resolution. |
| Keep working across interruptions | When a tab reloads or a connection drops, I want the work that was saved and a way to recover my unfinished input. | Local boards reopen from the existing database. Shared boards restore from the server. Unsent input is retained per board and per thread. | A refresh, connection loss, or server restart causes no cross-board write, duplicate message, or silent replacement. |

## 3. Chopin study and design translation

The review covered the repository README, GitHub Next project post, architecture, storage, channels, turn-taking, comments and decision documentation, the collaboration and attachment browser tests, and the source for presence, references, and comments. These are the patterns to carry forward.

| What Chopin does | Jarwiz decision | Scope boundary |
| --- | --- | --- |
| Keeps the shared document and its conversation visible together. The Planner works on a named artifact. | Keep the canvas centered, the workspace tree left, and **Board chat** docked right. One conversation per board and one composer. | A single panel serves the board and the active card thread. Comments take that panel temporarily and returning to chat restores the draft and scroll. |
| Uses a durable channel and live collaboration room. Its browser tests exercise both directions, new joiners, and departing peers. | Keep board identity stable and map each shared board to one tldraw room. Reuse native cursor presence and show people by identity in the header. | A single deployment and one live document per board. No Yjs, Lexical, repository mapping, or alternate editor engine. |
| Stores chat beyond reload and uses typed references that survive renames. It reads the current document or reference at turn time. | Store transcript entries with author, timestamp, message ID, and stable card references. Snapshot the current card content when Jarwiz starts a turn. Clicking a reference navigates without retargeting the draft or assistant. | Card references are scoped to this board. The first version supports one explicit reference per message. |
| Has a deliberate participation model. Solo prompts go straight to the Planner. Group conversations use mentions and a pacing layer. | Start with explicit @Jarwiz in solo and shared boards. People can have a conversation without an assistant turn, and the send control shows when the message addresses Jarwiz. | One understandable rule. No automatic reply judge, typing telemetry, follow-up agent loop, or proactive prompts. |
| Anchors feedback to a passage, persists replies beside the document, and supports resolution without changing the prose. | Use the smallest stable anchor available in Jarwiz, the card ID. Keep thread messages separate from card content and retain their author, timestamp, and resolution. | No text-range rebasing or floating passage-comment geometry in this release. A card can host multiple separate topics. |
| Separates a human decision from a recommendation and uses revision checks when committing drafts. Some Planner operations can also directly edit the document. | Use human-reviewed proposals for both adding and editing cards. Record who applied a proposal and when. Highlight the applied change briefly. | This is Jarwiz’s stricter first-release rule. No Decisions tab, decision card kind, questionnaire, or workflow engine. |
| Restricts its MDX dialect and scopes the hosted Planner. Model context and storage are separate responsibilities. | Retain Jarwiz’s Markdown editor, treat code and model output as data, and use the existing server model adapter for one bounded turn. | No executable widgets, tool access, GitHub repository reads, web research, shell, or agent connections. |
| Commits shared state before acknowledging it and restores a reconnecting client from durable data. | Persist acknowledged canvas changes, chat, comments, and adoption records. Keep presence ephemeral. Reuse the tldraw sync protocol for canvas deltas. | Single-instance persistence with the existing Node stack. No separate worker, PostgreSQL cluster, or job orchestration. |

**Jarwiz chat history.** The July decision in [docs/DECISIONS.md](./DECISIONS.md) removed the right-edge “Claude” drawer. It described an assistant conversation disconnected from the artifact. The old panel at b085703^ confirms that closing it discarded its React transcript and that it supplied canvas context only on the first message. The proposed Board chat is durable and board-scoped, with attributed human messages and attached card IDs. The current PromptBar already understands card references, so the adaptation can carry that context pattern into the new panel.

**Chopin sources**

- Product framing and three-view model. [GitHub Next project](https://githubnext.com/projects/chopin/) · [Chopin README](https://github.com/githubnext/chopin/blob/199f07e84601b37f82d43c12f7a8c8452c83a771/README.md)
- Live room lifecycle, stable IDs, and durable acknowledgements. [Channels](https://github.com/githubnext/chopin/blob/199f07e84601b37f82d43c12f7a8c8452c83a771/docs/channels.md) · [Storage](https://github.com/githubnext/chopin/blob/199f07e84601b37f82d43c12f7a8c8452c83a771/docs/storage.md) · [Two-person browser tests](https://github.com/githubnext/chopin/blob/199f07e84601b37f82d43c12f7a8c8452c83a771/e2e/collab.e2e.ts)
- Participation, model context, and references. [Chat initiative](https://github.com/githubnext/chopin/blob/199f07e84601b37f82d43c12f7a8c8452c83a771/docs/conversation-initiative.md) · [Planner chat context](https://github.com/githubnext/chopin/blob/199f07e84601b37f82d43c12f7a8c8452c83a771/docs/hosted-agent.md#chat-context) · [Reference model](https://github.com/githubnext/chopin/blob/199f07e84601b37f82d43c12f7a8c8452c83a771/apps/web/src/chat/references.ts)
- Anchored feedback and human ownership. [Comment service](https://github.com/githubnext/chopin/blob/199f07e84601b37f82d43c12f7a8c8452c83a771/apps/server/src/comments/service.ts) · [Decisions](https://github.com/githubnext/chopin/blob/199f07e84601b37f82d43c12f7a8c8452c83a771/docs/decisions.md) · [Architecture](https://github.com/githubnext/chopin/blob/199f07e84601b37f82d43c12f7a8c8452c83a771/docs/architecture.md)

## 4. Reuse Jarwiz in place

Keep the React, TypeScript, Vite, Hono, tldraw, and npm workspace architecture. Keep the Jarwiz typography, colors, assets, and familiar canvas interactions. The work changes how those pieces are composed and which capabilities are present.

| Existing piece | Reuse | Work needed |
| --- | --- | --- |
| [App.tsx](../apps/web/src/App.tsx), tldraw, asset URLs, error boundary | Keep the mounted tldraw editor, existing board keying and resource path, error boundary, and resize-aware shell. | Replace the overlay stack with the board header, minimal tool rail and selected-card actions. Place React panel state in the shell and expose the active editor to the dock. Scope it to the current board and clean up on switch. |
| [ToolRail.tsx](../apps/web/src/ui/ToolRail.tsx), [Topbar.tsx](../apps/web/src/ui/Topbar.tsx), [bringIntoView.ts](../apps/web/src/ui/bringIntoView.ts) | Reuse placement that avoids existing cards, editing focus, select and pan controls, board-title editing, and zoom controls. Use the same framing helper for references. | Remove extra tools, overlays, and canvas keyboard paths that create other kinds. Retain zoom to fit and legible framing after the panel opens. |
| [boardStore.ts](../apps/web/src/boards/boardStore.ts), [boardDb.ts](../apps/web/src/boards/boardDb.ts), [SidePanel.tsx](../apps/web/src/ui/SidePanel.tsx) | Keep board IDs, title data, the legacy IndexedDB key, and the navigation shell and controls. | Add workspace metadata and nesting. The current workspace row is a stub. Keep the backup reader as a migration seam and put round-trip conversion in one place. |
| [DocCardShapeUtil.tsx](../apps/web/src/shapes/DocCardShapeUtil.tsx), [RichDocEditor.tsx](../apps/web/src/ui/RichDocEditor.tsx), [docBridge.ts](../apps/web/src/ui/docBridge.ts), [DocMarkdown.tsx](../apps/web/src/ui/DocMarkdown.tsx) | Make the existing doc-card the backing record for **Text**. Reuse the editable Markdown dialect, renderer, checklist toggles, and layout. The existing doc shape name can remain for persistence compatibility. | Remove doc-source, special widget/map rendering, generation, and analysis plumbing from the normal Text path. Keep the formatting commands and a safe way to edit Markdown the rich editor cannot round-trip. |
| [CardShapeUtil.ts](../apps/web/src/shapes/CardShapeUtil.ts), geometry and title helpers | Use the same shape foundation for **Code**, plus existing selection, resize, keyboard focus, and framing. | Add one shared Code validator and one ShapeUtil. Preserve text as entered. Give it an optional plain language label and copy action. |
| [MentionInput.tsx](../apps/web/src/ask/MentionInput.tsx), [SSE reader](../apps/web/src/agents/sse.ts), [text streamer](../apps/server/src/textStream.ts), [model adapter](../apps/server/src/model.ts) | Reuse chip selection and caret handling where it stays small, and share the existing SSE parsing and request-scoped model plumbing. Use the historic drawer as a reference for focus and stream behavior. | Make card references explicit. Replace historic client-only transcript and old Ask pipelines with one board chat flow and a bounded proposal schema. Extract the relevant interaction behavior and use the existing server primitives. |
| [CommentLayer.tsx](../apps/web/src/ask/CommentLayer.tsx), [useCardAnchor.ts](../apps/web/src/ask/useCardAnchor.ts), [CardTitleTag.tsx](../apps/web/src/ui/CardTitleTag.tsx) | Reuse placement and “jump to card” behavior if it fits a small marker. | The current comments store holds proactive AI review findings and dismissals. Replace it with authored, persistent threads indexed by board and card. Keep chrome state separate from card content. |
| [sync.ts](../apps/server/src/sync.ts), [cardSchemas.ts](../packages/shared/src/cardSchemas.ts), [App’s existing synced board](../apps/web/src/App.tsx) | Reuse tldraw’s client provider, server room, presence, and shape schemas. Keep shared card validators in one place used by client and server. | The current room route is parked, unauthenticated, and in-memory. Known schema divergence remains. Verify origin, guest membership, bounded sessions, persistence, and a common Text/Code schema before enabling a shared board. |

For every deletion, inspect imports, registered routes, workers, test entry points, and stored record formats. Remove the producers first. Migrate saved consumers. Delete the unreachable implementation and dependencies. Measure reduction across entry points, reachable code, and the shipped bundle.

### Cut inventory and exit criteria

| Leave the lean product | Concrete removal | Safe treatment of prior work |
| --- | --- | --- |
| Central PromptBar, command menus, context chips, starter prompts, persona screens, ambient onboarding, agent offers, “Refine,” “Ask selection,” and proactive notices | Remove primary mounts and shortcuts. Keep one reference affordance and one @Jarwiz action in Board chat. | Extract useful formatting and reference primitives before deleting the owning feature. |
| Thinking Machines, proactive/autopilot/debrief/compose, multi-agent actions, research, source discovery, image search, and enrichment | Remove tool routes, prompt pipelines, models that served only those routes, and unused providers. Keep the single chat turn. | Preserve existing output through text conversion or backup. |
| Sticky, standalone table, map, dashboard, diagram, prototype, image, PDF, sheet, video, machine and link card creation | Remove tool buttons, hidden native creation accelerators, special paste/drop routing, and generation paths. | Convert recoverable content to Text or Code. Retain original bytes in the legacy workspace or backup. |
| Image/PDF/YouTube/sheet ingestion, OCR and uploads, generated maps/widgets/prototypes, executable embeds | Remove runtime renderers, iframe execution and loaders, network endpoints, imported assets, and tests for removed routes after migration. | Surface a title and a safe textual description or source URL only where the source exists. No source URL is fetched automatically. |
| Timeline, provenance display, tidy palettes, exports, demo gates, pilot dashboard, and duplicate chrome | Remove the live UI and unused APIs. Keep canvas undo and redo, “fit board,” and import/export only as a bounded recovery path. | Retire product routes after matching their callers. Marketing deployments and feature-specific embedded demos need a separate cutover decision before their legacy callers are removed. |
| Mobile layouts, touch-only tools, native clients, Git integrations, agent connectors, research jobs, and shell access | Exclude these entry points from the lean release. | The focus is the desktop writing and collaboration loop. |

After the cut, the normal app can create only Text or Code through the toolbar, keyboard, paste, duplication, and proposal application. A legacy import adapter may read older types as input. The editor and server must reject unsupported shared record writes. Product-specific dependencies such as map, PDF, OCR, diagram, spreadsheet, and prototype runtimes leave the lean build once the call graph and migration fixtures pass. Evaluate each dependency by its remaining uses in both workspaces, including build-time and server-only users.

## 5. SDK decisions and adoption gates

Jarwiz owns board identity, permissions, durable history, and what happens when a person applies a change. Reuse SDKs for rendering, editor mechanics, and canvas synchronization. Each addition needs to replace meaningful app code or solve a tested interaction problem. Compare an SDK against the lean existing path before adding it to the release.

### 5.1 First-release SDK choices

| Layer | Direction | What Jarwiz still owns |
| --- | --- | --- |
| Chat transcript, input and streaming UX | **Spike assistant-ui’s headless React primitives** with its external-store runtime during the composer slice. Retain the existing dock layout and Jarwiz tokens. AI Elements’ registry announced a move to shadcn/ui and deprecation at the end of November 2026, which makes its original registry a poor starting point. | The board store owns the transcript, multiple human authors, stable IDs, server order, drafts, delivery, and Apply permissions. The SDK renders that state and calls existing commands. Use message, viewport and composer primitives only. Keep the existing drawer patterns and a native textarea if the integration requires a second history, obscures authors, or adds too much glue. |
| Markdown replies | **Use react-markdown for committed replies.** Start with plain-text streaming deltas, then spike Streamdown in basic Markdown mode if partial replies need smoother rendering. | Test incomplete fences and tables, links, long code lines, stable final render after reload, scroll behavior, and external images and rejected URL schemes. Disable raw HTML execution, automatic image fetches, diagrams, math, and highlighting extras in the transcript. Retain the existing Markdown dialect and TipTap bridge for Text cards until round-trip tests prove a replacement. |
| @Jarwiz and card chips | **Reuse TipTap for Text cards.** Start the composer with an explicit @Jarwiz action and a removable card reference. Spike the Mention and Suggestion extensions if inline chips are needed for the agreed workflow. | The store owns card IDs and assistant targeting separately. Jarwiz’s editor resolves TipTap 2.27.2, while tldraw 5.1.0 brings TipTap 3.26.1. Test a matching extension in the intended editor, avoiding another major version. The existing MentionInput is a source for interaction cases. Keep one input implementation after selection. |
| Presence, cursors and canvas sync | **Reuse @tldraw/sync and @tldraw/sync-core.** They are already installed and integrated with the board. Use their presence and supported persistent storage seam. | Jarwiz supplies board admission, authenticated identities, durable disk, schema alignment, and reconnect UX. The existing room is parked and needs hardening. Evaluate Hocuspocus/Yjs only if simultaneous same-card text editing becomes essential, or evaluate a managed alternative if it solves a concrete hosting blocker. |
| Comments and durable feed | **Start with card IDs, thread records, and a small Hono feed.** Evaluate Liveblocks Comments if reducing hosted operations or maintaining thread features becomes a priority. | Comments follow the board’s permission boundary. Liveblocks gives hosted thread primitives but adds a second room and data boundary alongside tldraw. Hocuspocus provides Yjs sync and awareness, with comment anchoring, permissions and resolution still requiring a design. Keep one authoritative store per datum. |
| Applying edits | **Use a plain before/after card preview in chat.** The first release reviews Markdown and code source stored on cards. | Approve one addition or edit at a time, with version checks and attribution. If line navigation or larger diffs become an active need, test a lazy-loaded CodeMirror merge viewer. Monaco makes more sense for a fuller code editor. |
| Agent-to-UI events | **Reuse Hono SSE, Jarwiz’s SSE reader and request-scoped model adapter.** Define a small typed lifecycle, text delta, proposal and error contract. | Durable board events and ephemeral generation events have different replay rules. Borrow lifecycle terminology from AG-UI. Introduce an AG-UI adapter when a real external producer or consumer needs it. No tool-step, task-card, or reasoning UI is needed for one bounded turn. |

### 5.2 How to evaluate the chat SDK

1. Feed one board-scoped view into the SDK and the simplest existing React version. Include two human authors, a streaming Jarwiz turn, a failed send and retry, and a proposed card edit. The store owns the transcript in both cases.
2. Exercise Enter, Shift+Enter, IME, focus, Escape, send during a reply, stable reference chips, scrolling while reading history, and draft restoration on board switch. Verify that a peer message keeps its own author and that an SDK retry cannot duplicate a committed send.
3. Exercise the renderer with partial tables and fences, code strings containing HTML characters, unsafe URL schemes, external images, and high-frequency deltas. Verify the final reply is identical after reload. Keep the stable Markdown renderer and optional streaming path only if the distinction is needed.
4. Test inline references with ordinary prose, mentions at the caret, paste, delete, undo, and board switch. If the TipTap extension is adopted, keep the existing editor integration isolated and use its suggestion plugin instead of maintaining two mention parsers.
5. Record initial bundle and dependency deltas under the same Vite build. Check maintenance, license, peer ranges, and adapter size. Adopt a library when it reduces meaningful code or materially improves the tested interaction. Use lazy loading when the dependency serves an optional view.

### 5.3 SDK candidates for a later engineering workflow

| Later job | Candidates | Stage that would justify it |
| --- | --- | --- |
| Point to an element in a running app and locate its source | Stagewise, LocatorJS, or react-dev-inspector | A reviewed product feature links a rendered application to source. Jarwiz canvas cards already have stable IDs. |
| Review real repository changes | CodeMirror merge, Monaco diff, and simple-git for trusted server-side Git operations | There is a workflow with actual file diffs and an authorized repository. |
| Send work to Engineering | Octokit | There is an approved payload that should create or update a GitHub issue or PR with the intended permissions. |
| Run code or agent tasks in isolation | E2B, Daytona, Vercel Sandbox, or WebContainers subject to licensing | Running Code has an approved user job and specified isolation, cost, and lifecycle requirements. The first Code primitive displays source. |
| Connect outside agents to the UI | AG-UI | There is an external agent client or backend to interoperate with. |

The inspected Jarwiz checkouts contain the TipTap Markdown adapter docBridge.ts. The two filenames in the comparison table, bridge.js and workspace.ts, need a source checkout before their reuse can be evaluated.

**SDK references**

- [AI Elements migration notice](https://elements.ai-sdk.dev/) · [assistant-ui external-store runtime](https://github.com/assistant-ui/assistant-ui/blob/main/apps/docs/content/docs/runtimes/custom/external-store.mdx)
- [react-markdown](https://github.com/remarkjs/react-markdown) · [Streamdown](https://streamdown.ai/docs) · [TipTap Mention](https://tiptap.dev/docs/editor/extensions/nodes/mention)
- [tldraw sync](https://tldraw.dev/docs/sync) · [Hocuspocus](https://tiptap.dev/docs/hocuspocus/getting-started/overview) · [Liveblocks Comments](https://liveblocks.io/docs/products/comments)
- [AG-UI events](https://docs.ag-ui.com/concepts/events) · [CodeMirror merge](https://codemirror.net/docs/ref/#merge) · [Monaco](https://microsoft.github.io/monaco-editor/) · [Octokit](https://github.com/octokit/octokit.js)

## 6. Desktop interaction and user flows

### 6.1 Workspace and board navigation

1. First open lands in a personal workspace on a blank board. A returning browser opens its last board, subject to an explicit valid board link taking precedence. A link that is missing or inaccessible shows a board-specific error and an explicit way to return.
2. The left panel shows **Workspaces** and each workspace’s boards. Expand or collapse a workspace without switching the active board. Indent board rows beneath their workspace. Each row shows only a name and the existing board icon. Active and keyboard focus states are distinct.
3. **New workspace** opens an inline or simple modal name field. Enter saves and Escape cancels. A new empty workspace shows **New board**. A named workspace starts empty. Workspace names are trimmed, 1–80 characters. Empty or duplicate names in the same local collection get an inline error.
4. **New board** creates a named blank board in the workspace it was invoked from and opens it. Default to “Untitled board” when the user deliberately accepts the default. A duplicate board name should be disambiguated in that workspace or rejected in the naming UI. Names may repeat across workspaces. Rename leaves the board ID, IndexedDB key, cards, chat, threads, and URL intact.
5. Board switching unloads only the former board’s view. It retains that board’s pending local draft, camera, selection if useful, and transcript scroll. It clears the active comment panel and subscribes to the new board. Incoming replies or mutations are applied by their board ID, even when another board is active.
6. Direct board links use a stable board ID in the query string to work under the current Vite base and static paths. A shared board has a canonical recipient-safe URL. A local board URL refers to that browser’s data and leaves the UI with an explicit **Share board** action for inviting someone.
7. Archive and board-level deletion can stay outside the first cut. Keep old deletion behavior out of the lean panel until cleanup of chat, threads and shared access has an explicit retention design.

### 6.2 Canvas and card creation

- **Header** uses the existing Jarwiz identity, workspace and board name, zoom, and board share when that phase lands. A small presence row appears on shared boards. Keep workspace navigation and chat toggles labeled.
- **Initial canvas** opens at a familiar legible scale. The eye goes to the work or to a single empty-board line, “Add a text or code card.” No personas, starter cards, demo transcript, or suggested tasks in a real new board.
- **Tools** show Select, Pan, Text, and Code. Include accessible names, tooltip labels, and keyboard equivalents for Select and Pan. Use the existing tldraw pan and zoom gestures. Provide explicit zoom in, zoom out, reset and fit through the existing zoom control. Disable native shortcuts that would insert retired shapes or media. Canvas shortcuts are scoped to the editor and never consume keys inside a title, card, chat, or comment input.
- **Create** inserts a card in free space near the viewport center or selected card, switches to Select, and focuses the body. Place it clear of other cards and edit in place. Keep creation and initial placement in one undo step. An empty Text card has a legible placeholder. Escape exits the active card editor and returns focus to the canvas.
- **Manipulate** preserves click-selection, multi-selection, drag, resize, duplication, delete, undo, redo, and framing. Retain the existing tldraw selection when panning. Tab can reach actionable controls. Selected-card actions should appear only as needed and use the existing visual language.
- **Paste** into an editor inserts text. Pasting plain text onto the canvas creates Text. The explicit Code tool is how a user specifies that a paste is source code. File and media drops should show a short supported-input notice. No implicit attachment cards or network processing.
- **Detail** preserves the current card position while giving room to edit. For long content prefer an expanded editor affordance only if the existing editing experience requires it. Keep one edit path per kind. Long lines and code scroll horizontally where needed.

### 6.3 Text and Code behavior

| Requirement | Text | Code |
| --- | --- | --- |
| Data | Title and Markdown body. | Title, source, and optional language label. |
| Edit | Reuse the current TipTap editor and Markdown bridge. Preserve plain pasted text and line breaks. Provide only useful formatting, such as headings, emphasis, bullets, checklists, and table insertion. | Multiline editing with a monospace font. Preserve leading whitespace, Unicode, blank lines, and the final newline. Tab-to-indent only while editing, with Shift+Tab or an explicit escape route to leave the field. |
| Read | Render Markdown as editorial text with links, lists, tables, and checkboxes. Use the existing task toggle. A sticky is a short Text card and a table is a block in a Text card. | Display source and allow copying it. Render code as escaped text with an optional language label. |
| Title | Derive from the first meaningful line until a person names it. Explicit name wins. | Use “Code” until named. Language labels are descriptive metadata. |
| Safety | Escape unsupported HTML and special fences. Allow safe link schemes. Open external links with opener isolation. | Source stays inert even if it contains script tags, terminal commands, or HTML. The same representation applies to model-created Code. |
| Shared editing | Enter edit mode from the latest saved version. Show a teammate’s cursor and selection on the canvas. Other cards and positions may change in parallel. | Same commit and conflict rules as Text. Preserve the draft if a peer saves first. |

The Text editor round-trip requirement is explicit. Editing a paragraph before a table must preserve table cells, checklist states and comments. Existing text that the rich editor cannot represent should use a plain source editor for that session. Escape from an unmodified editor leaves the stored content byte-for-byte unchanged.

### 6.4 Right-side chat and composer

**Panel layout.** A persistent desktop column around 340 px on an ordinary viewport, with a bounded 300–400 px width as the layout grows or contracts. It is part of the app shell beside tldraw, so it pushes the viewport. It has a short **Board chat** header, scrolling transcript, and pinned composer. Collapse and reopen from the board header. Closing or switching views saves drafts and lets the server finish its reply. The canvas keeps its camera and recalculates viewport bounds after the resize.

**Sending one message**

1. Click the field. Ordinary text is a human board message. Enter sends, Shift+Enter adds a newline, and IME composition is allowed to finish before Enter sends. Blank whitespace cannot send. Show a short character-limit error close to the composer.
2. **Reference card** attaches the current explicitly chosen card. A reference is visible before send and can be removed. The picker can find a card by title. An attached reference stays fixed across changes in canvas selection. The same icon and title in a sent reference click through to the card.
3. **@Jarwiz** addresses Jarwiz deliberately. Reuse the mention field if it stays manageable with a separate assistant target and a card reference. Prefer a textarea with a visible attachment chip if adapting the existing contenteditable would reintroduce unrelated controls. Keep one composer either way. Use the explicit leading mention or button to set the target. Quoted or pasted names inside prose remain ordinary message text.
4. On send, a client-generated operation ID ties the pending row to the committed message. Text and reference are captured from this board. Clear the acknowledged draft only if it is still the draft that was sent. Keep any text entered while a send is in flight.
5. A peer sees the authored message once, ordered by the server sequence. When the user is reading history, preserve scroll and offer “New messages” to return to the bottom. While following the conversation, scroll within the transcript only. Mark pending and failed delivery in place. Retry with the same operation ID.
6. The reference stores the card’s stable ID and its title at send. When a card is renamed, reveal uses the stable ID and shows the current title where appropriate. When deleted, the chip remains readable as “Card removed” with the original title. Resolve only the original ID inside the current board, even when two cards share a name.

**Asking Jarwiz**

1. Save the human message first. Show a small “Jarwiz is replying…” state. Other people can still send ordinary messages and edit cards. Allow one active generation per board. An explicit invocation during an active generation stores its human message and can be retried after the active turn. Never start or bill a duplicate turn for the same message.
2. Supply the triggering message, recent conversation, and bounded current card context. The attached card can be supplied at its current revision and optionally its open comment text within the context budget. The model receives only the scoped chat and card context described here.
3. A reply is a concise message. A card action is **one** structured proposal. Supported actions are add Text, add Code, or edit the specifically referenced Text or Code card. A proposal has a visible title and proposed body. Show what changed for a replacement, with the existing and proposed text available for review. Model output cannot mutate the board or change the proposal target.
4. **Add to board** inserts the reviewed card once in nearby free space. **Apply edit** updates the same card ID in place and preserves geometry, comments, title policy, and unrelated metadata. **View card** selects and frames it. Briefly highlight the applied card without hijacking a peer’s viewport. Keep the applied author and timestamp with the chat entry.
5. Recheck the target’s title/body version and kind on Apply. Geometry changes and comments preserve the text revision. Content and title changes advance it. Leave the human work intact and show “This card has changed. Ask for a new suggestion.” A deleted target ends the edit proposal with a removed state.
6. On generation failure, leave the human message in place. Show the error in chat and offer Retry when the provider or connection recovers. Partial text can remain clearly transient while generating. It cannot appear as a completed reply or apply action before its record is committed. Stop, if exposed by the existing stream controls, ends only that active turn. It preserves saved messages and applied changes.
7. Without a model, human chat and comments still work. Display the current demo or unavailable state accurately. A deterministic test/demo reply may exercise the pipeline when demo mode is explicit. A normal production build with no model never presents scripted advice as live assistance.

### 6.5 Card comments

1. Select a card or click its open-thread count. **Comment** opens the right panel with the card title and a back action to Board chat. The canvas remains visible. Highlight the card when entering the thread and preserve its position during work.
2. The panel lists that card’s threads, opens the newest or explicitly selected thread, and offers a plain **New thread** action. A thread starts when its first note saves. It has a single ordered reply stream. Use the existing composer treatment for the **Comment** or **Reply** field, with no assistant or attachment controls.
3. Store the target card ID, author, time, thread ID and text. Replies update the same thread. Following a stable thread link opens the intended board and card. If the card was deleted, history remains available with its original card title and a removed state.
4. **Resolve** records who resolved the thread and when, reduces the card’s open-thread count, and keeps replies visible under the resolved state. **Reopen** restores it and records the transition. A resolved thread is read-only until reopened. Concurrent resolve/reopen uses the thread’s last known revision and displays the refreshed state on conflict.
5. Comments remain attached when the card moves, resizes, changes title or changes body. Duplicating a card makes a new card without copying its threads. Undoing a card deletion restores the original card ID and its existing threads. A separate board-wide comment inbox and notifications are outside this release.

### 6.6 Sharing and the two-person flow

Sharing is part of the collaboration behavior. It is a board action and requires no new workspace management screen.

1. A local board is private to that browser. **Share board** explains that this board’s cards, chat, and comments become visible to the invited person. The share flow uses one unguessable board-scoped edit link and one guest identity per browser session. Use a display name on first join. The shared link grants access only to that board.
2. Create the shared board from the committed local snapshot and conversation. Preserve card IDs, thread references, and layout. After confirmation, keep one active navigation entry pointing to the shared copy. Keep the original local snapshot as a recovery point. Show the invite only after the server commits the shared board metadata and content. If the upload fails, the original board stays editable and retry uses the same creation operation.
3. Guest joins the board and it appears in that browser’s **Shared with me** workspace. Personal workspace organization stays local. The shared board title and content come from the server. Stable board URLs work for admitted guests. Renaming the board updates both views without changing the URL.
4. Two peers see ephemeral names and cursors. Duplicate tabs for one identity count as one person in the roster. Leaving clears presence within the sync timeout. Chat and comments arrive with author attribution and survive reconnect and restart. The provider can synchronize independent card edits and moves without carrying chat text in the canvas.
5. A board owner can revoke the board invite and outstanding guest sessions through the same Share panel. Recheck access for existing sessions and close revoked connections. Guests can finish copying their unsent text after removal. One invite class and one edit role are sufficient for the private first release. Rotate the invite with the same Share action when admitting a new guest after revocation.
6. Local boards keep working when the API is unavailable. Shared boards with a lost connection remain viewable as cached in that tab, with explicit reconnect status and draft preservation. Block further shared writes while the UI knows it is disconnected. A retry or reconnect must never create a second local or remote board.

The first release targets private collaboration between invited editors. A public account system, multi-tenant enterprise governance, open publishing, and a full offline-first co-editing system would expand the scope materially.

## 7. Data and engineering contract

### 7.1 Ownership and durable storage

| Data | Key fields | Authoritative location |
| --- | --- | --- |
| Workspace | Opaque ID, name, order, timestamps. A built-in personal workspace and recipient “Shared with me” group. | Existing browser metadata store extended with a version and workspace assignments. A collection update writes a consistent workspace/board index. |
| Board directory | Stable board ID, name, workspace ID, storage mode, optional shared ID, timestamps. | Local directory for organization and personal boards. Shared room metadata owns the shared title and access. |
| Canvas | Board ID plus tldraw records and the existing session camera. A Text record retains its doc-compatible shape. Code gains one registered schema. | Existing per-board IndexedDB for local boards. tldraw’s persistent sync storage for shared rooms. |
| Message | Board ID, message ID, sequence, author ID/display name, body, optional reference and assistant target, created time, operation ID. | Board collaboration storage. Local mode uses a versioned browser store keyed by board. Shared mode uses durable server rows. |
| Thread and reply | Board ID, card ID, thread ID, original card title, state, revision, resolver data, ordered author-attributed replies. | Same board collaboration storage, separate from canvas records. |
| Proposal | Parent message ID, action, target card ID and content revision if any, proposed title/body, state, applied card ID/person/time. | Stored with the committed assistant response and reviewed through the same board scope. A deterministic creation ID prevents duplicate additions. |
| Presence | Session and participant IDs, display name, cursor, selection, and last activity. | Ephemeral tldraw room state. Reload, timeout and leave reconcile the roster. |
| Draft and view | Per-board chat draft/reference/scroll, per-thread comment draft, local camera/panel preferences. | Browser-local. A side panel visibility change never writes shared content. |

Use one board data interface in the UI for local and shared boards. A private local board writes IndexedDB and a board-scoped sidecar store. A shared board consumes the same types through the server. A shared board has one editable copy, owned by the server. Store conversation independently of tldraw geometry and undo.

Persist shared data on a durable directory in the existing Node process. The current tldraw version exposes SQLiteSyncStorage and NodeSqliteWrapper, so the first implementation should spike the built-in Node SQLite path at the existing validated Node 24 runtime. Keep the baseline Node requirement until the sync milestone proves this dependency and its deployment/runtime pins. A workspace deploy with ephemeral disk is unsuitable for shared boards. Protect access records, room state, and chat at rest. Use database migrations and one active writer instance.

### 7.2 Operations and sync

- Keep the existing Hono transport and Vite proxy. In dev, add the same-origin WebSocket proxy path and test that server origin validation works there as well as behind a production HTTPS reverse proxy. The canvas retains its tldraw WebSocket. Use one board-scoped feed for durable conversation changes and the existing SSE parsing conventions. Presence continues to use tldraw’s built-in mechanism.
- A small room boundary handles board admission, board metadata, share creation/join/revoke, chat messages, comments, and proposal actions. Route each operation through board permission. Keep session cookies secure in hosted mode, HTTP-only, and origin-scoped. Carry the invite token in a URL fragment and promptly remove it from browser history. Exchange it in a request body for an authenticated guest session. Exclude invite tokens from logs, WebSocket URLs, drafts, and model context. Use one reusable link per board with explicit revocation and rotation.
- Before assigning a WebSocket session, establish the server-authenticated identity, board access, expected origin, valid board ID, and bounded session ID. Never use a user-supplied cursor profile for chat or comments attribution. Keep client/server shape validators aligned and rate/size-limit write requests. Idle rooms close only after durable writes. Cold restart must rehydrate the room from its own records. Reject unsupported record types before they reach shared storage.
- Board chat and thread writes commit first. Return an explicit ack, broadcast per-board ordered events, and replay missing events by sequence on reconnect. A stale or unknown cursor can request a fresh board-scoped conversation snapshot. Retry a message, reply, or Add to board with the same operation ID. Repeating a completed operation with the same payload returns its stored result. Reusing an operation ID for unrelated content is a conflict.
- On shared boards, geometry and presence use tldraw sync. Save rich-text/code body edits through a version-checked content commit using the same tldraw storage record as the canvas. Keep an edit buffer, load its base on entering edit mode, and save on an explicit commit or normal exit. A conflict keeps the draft visible and offers copy/reload. Keep content writes subject to the same version check through the sync boundary. A short spike must prove this with the current library, or the sync implementation stops at the design gate for a supported conflict mechanism. This is card-level collaboration. Character-by-character merging within the same card is out of scope.
- Accept a proposal on a local board in one tldraw operation with an idempotency marker carried in the mutated record and a reconciled application record. On a shared board, validate current record, apply the mutation, and record the result in one server transaction where possible. If the tldraw storage adapter requires separate writes, use a deterministic result ID and a durable operation marker that can reconcile an interrupted acknowledgment. Inspect library storage callbacks and prove that peers never see an “Applied” acknowledgment for a write that did not commit.
- Treat stale edits, missing cards, moved cards, and old clients as ordinary product states. Applying an edit with a missing target returns a clear error. A recently created card reference that has not reached the server waits for sync or reports a retryable error. A long-running model request keeps the original board and target IDs even when the browser switches boards.
- Model calls use the existing request-scoped adapter and current service configuration. For the shared build, retain one supported and gated provider path and explicit demo fixtures. Render model-authored source and command text as inert data. Set a small context ceiling, response schema and output size limit. Validate body/title/reply lengths at the server and treat model output as plain untrusted data.
- Scope retention by environment and board. Conversation data follows board access. Board discovery is limited to the current browser and its admitted shared boards. Externally served shared boards require origin and session checks, output escaping, and the two-browser access cases to pass.

**Engineering spike questions to answer with real fixtures**

1. Can the existing tldraw client and Hono proxy negotiate the same Text/Code schema under authenticated dev and production-like origins?
2. Does the SDK preserve independent geometry operations while a version-checked content write is committed? Can unsupported writes be rejected using supported storage or transport hooks?
3. Can a persisted room close and restart while chat, comments, and the applied proposal remain consistent with its document clock?
4. Can the current Markdown bridge round-trip checklist toggles, tables with empty cells and escaped punctuation, and legacy rich content without starting any old feature?
5. Does the backup reader retain assets and old board IDs across normal upgrades and restored backups, and can it import when the corresponding legacy API is unavailable?

## 8. Existing board migration and removal strategy

Make the changes in the current clone and its existing app entry point. Use the original checkout and historical deployment as comparison and recovery sources.

**Before moving data**

1. Record representative existing local boards with a Markdown doc, legacy sticky, editable table, code or prototype, old native shape, media card, generated rich blocks, and missing server asset. Add a legacy backup fixture and a corrupt/unrecognized fixture. Capture failing and successful behavior and the pre-change production build.
2. Keep the old board directory key and legacy IndexedDB database name readable. Import untitled boards and all legacy flat boards into the default workspace without rewriting their IDs. Store workspace assignment separately or add a backward-compatible field. Backup parsing accepts the prior format.
3. Preserve legacy snapshots and embedded sources before any conversion. Prepare and validate a lean snapshot off the active board; then write to a versioned destination and atomically update the directory pointer. Retry an incomplete migration from the old data. Show the available legacy snapshot and recovery action while conversion is incomplete.
4. After conversion, keep the original snapshot available for recovery through an existing backup/export path or the original app in the same browser profile. Show a short status and explicit recovery option for unreadable or unconvertible boards. Account for every fixture shape.

### Mapping rules

| Prior record | Lean representation | Preserve and handle |
| --- | --- | --- |
| Doc, note, native text or sticky | Text card backing record. | Preserve ID, canvas position, title and body when possible. Keep native rich text as Markdown to the extent supported by a tested converter. Carry the original unknown runs in the archived snapshot. |
| Checklist or native/standalone table | Text card with Markdown list or table. | Preserve completion, headers, row order, empty cells, and meaningful values. Escape pipes and line breaks consistently with the current or updated parser. |
| Existing generated rich doc | Text card from stored Markdown or a small block-to-Markdown adapter. | Keep headings, paragraphs, main factual text, checklist, and table fields. Preserve the original structured blocks on the recovery copy. Render a static summary for legacy widget and chart blocks. |
| Diagram/prototype with source | Code card with stored source bytes. | Keep title and optional language label. Preserve code characters and whitespace. The previous visual rendering stays available only through the archived original. |
| Link, media, map, dashboard, or machine | Text summary using already stored text, safe URL if present, and a short recovery indicator when necessary. | No new fetch or inference. If a migration has only a binary or unsupported spec, preserve the original reference and show a readable placeholder with backup access. |
| Freehand, connector, frame, or other native decoration | Preserve source geometry in the recovery snapshot. Preserve textual labels where available. | Unlabeled marks remain in the recovery snapshot. Preserve child card text within group records. Flatten the parent transform before conversion where needed to keep card positions. |
| Proactive AI notices | No automatic conversion to human comments. | Keep authors and targets for any supported older authored threads. The proactive dismissal cache has no human author to carry forward. |
| Historical right drawer chat | No data source in the currently inspected historical implementation. | The old component state had no durable transcript to migrate. |

Migration reruns are idempotent. The main migration path must handle a board reopened in another tab during the change and avoid writing under the old key. Test rollback with multiple boards and a server error midway through promotion. Measure how much legacy content changes representation and disclose anything preserved only in the backup during release review.

**Dependency and endpoint deletion**

- First preserve the working archive and record actual callers. Then delete frontend modules for out-of-scope features and their CSS. After confirming that neither supported migration nor marketing entry points require the retired path, remove server endpoints and npm packages. In historical documents, update the current roadmap links and retain prior decisions as history.
- Treat legacy marketing flags such as embed, demo, and use-case canvas modes as separate existing callers of the current build. Point intended app entry links to the lean board. Replace a feature-dependent demo with a separate static artifact or retire it with release approval. The lean route serves a single board application.
- Re-run build, API calls, and asset audit. Removing a feature means no visible action, hidden shortcut, module imported by the entry bundle, background request, or alternate new-card producer. Leave the deploy and original app untouched during the plan and clone review.

## 9. Implementation order and handoff gates

Each slice is reviewable in the existing clone. Land it only after the observable flow passes. Prefer one feature branch or commits by feature boundary per Jarwiz’s review workflow. Tests for removed workflows are retired with their scope after recording replacement coverage. Clone validation ends with local review. Publication and production cutover follow a separate release decision.

| Slice | Build | Gate before the next slice |
| --- | --- | --- |
| **0. Baseline and preservation** | Confirm clone commit. Record current bundle, normal routes, create paths, and shared-state blockers. Save the fixtures and migration/recovery policy. | Existing app builds and fixtures load. Review the five-surface scope, desktop layout, local vs shared policy and archive design. |
| **1. Canvas focus** | Simplify App’s normal composition, Topbar and ToolRail. Preserve real tldraw pan, zoom, selection, resizing, camera and undo. Remove first-run overlays and shortcuts for retired tools. Keep legacy readers while migrating. | A fresh desktop tab opens straight onto an editable board. Existing snapshot still opens. At 1024 and 1440 no clipped chrome, dead controls, or feature menu remains. |
| **2. Workspaces → boards** | Extend the existing board store with a workspace association and hierarchy. Implement create, rename and switch. Add old-index migration and stable URLs. | Move among two workspaces and three boards, reload and use browser Back. Names, IDs, per-board canvases, and camera state survive. Old backup and legacy ID work. |
| **3. Two card primitives** | Finish Text as the existing doc with lean actions. Add Code ShapeUtil and schema. Convert legacy records, centralize shape creation and cut alternate producers. | Browser creates only Text and Code by all supported paths. Table and checklist live in Text. Code never executes. Converted boards preserve content and IDs and old bytes can be recovered. |
| **4. Right-side composer** | Run the chat and renderer SDK spike. Replace the PromptBar with Board chat. Add attributed local messages, card reference, per-board draft/history, one bounded model turn, and human-reviewed proposals. | Send, reference, retry, rename, apply, handle stale edits, and switch boards during a reply. Network failure leaves the board usable. No center composer or legacy Ask actions remain. |
| **5. Card comments** | Add human-created threads, replies, resolve/reopen, card markers and use the right-side panel for review. | Multiple threads on one card, persistence after edit/move/reload, correct counts, deletion/undo behavior, no model calls for comments. |
| **6. Shared boards** | Make one room per board durable, add invite admission and session checks, add real live peer presence and committed chat/thread feed. Promote only one local board when sharing. | Two independent browsers and a third reconnecting invited editor pass the full collaboration flow. Revoked or cross-board clients lose access. Server restart restores acknowledged data. |
| **7. Remove legacy payload** | Delete orphaned UI, routes, CSS, app assets and packages by the cut list. Update the quickstart and app entry link. Record the new decision in Jarwiz’s docs. | Full build, lean browser journey, compatibility backstop, accessibility checks, absence of retired routes in the lean runtime, and before/after artifact sizes. |

## 10. Acceptance and release evidence

### Required scenarios

| Area | Evidence |
| --- | --- |
| Creation and navigation | First open has exactly two creation choices. Create Text and Code, arrange both, add content, reload, zoom, duplicate, undo and redo, and switch workspace without losing state. Fresh local boards start blank. |
| Text fidelity | Round-trip Markdown headings, paragraphs, checklist toggle, table, safe link, punctuation and unknown legacy syntax. No body rewrite on entering/exiting unchanged edit mode. |
| Code fidelity | Create, edit, copy and reload multiline source with indentation and a final newline. Display an HTML script string with no side effect. |
| Desktop and keyboard | Chromium and Firefox at the three desktop viewports, plus current Safari if an available desktop runner supports it. Visual capture at 1440 and 1024. Verify focus order, keyboard access to controls, Escape behavior, IME Enter, chat/Ctrl+Z vs canvas undo, contrast, and reduced motion. Record any browser not exercised. |
| Shared conversation | Two separate storage profiles send messages, reference and rename cards, join midway, disconnect and reconnect. Verify author, stable order, duplicate suppression, retained drafts and visible failures. |
| Shared artifact | Both peers see movement and changes to different cards. Competing saves on one card produce a conflict with the draft intact. Presence deduplicates tabs and expires on leave. Layout and history survive a server restart. |
| Jarwiz | With a controlled provider fixture, verify the latest board/card context, ordinary chat without an assistant call, a real error state, bounded output, one addition or edit proposal, conflict handling, and one successful application. Distinguish fixture-backed results from a live provider smoke test. |
| Comments | Create and reply as both peers, move and edit the card, resolve and reopen, delete and undo. Ensure past authors, previous replies, correct open count, and original card identity survive. |
| Data isolation | Random board ID and revoked access fail. An admitted guest cannot use a different board’s card or thread ID. Post or stream from an untrusted origin is denied. Switching boards during a send keeps its context and writes scoped to the originating board. |
| Migration and rollback | Run old fixtures and new data through one upgrade, interrupted upgrade, repeated upgrade, and restore. Compare IDs and representative text. Confirm unsupported assets have a recovery path and the original snapshots are intact. |
| Lean runtime | Build and typecheck all workspaces. Compare real fetched JS/CSS and runtime requests under the same build and cache conditions, plus the lockfile’s direct dependencies. Check that retired tools, routes and adapters are absent from the lean path. |

### Success measures

- A first-time user can create a Text card in one click from the canvas and send a board message without a tutorial.
- At desktop widths the shared artifact and conversation are visible together, with the chat composer confined to the right.
- The five product surfaces are canvas, navigation, Text/Code, composer, and comments. Verify the complete two-person workflow on a shared board.
- Saved work and attribution survive board switching, reload, and server restart for every supported shared operation. Duplicate retries never duplicate cards, replies, or model runs.
- Every retired feature is accounted for by removal or a time-bounded migration dependency. Capture the largest entry bundle, total initial network transfer and package counts for the baseline and release. The baseline production entry JS was 2,581.48 kB, 803.27 kB gzip, under the existing Vite build. Set the numeric budget after separating the retained tldraw and editorial code from the removable feature load and compare the same desktop workflow before claiming improvement.
- The clone can be reviewed without overwriting or publishing the original Jarwiz checkout or its boards.

## 11. Decisions for plan review

| Decision | Proposed default and reason |
| --- | --- |
| Workspace ownership | A workspace organizes this browser’s boards. Share individual boards through a board-scoped invite. This gives real team editing without an account product or workspace-wide permissions. |
| Same-card concurrent typing | Keep live board state and presence. Save card content by revision with a clear conflict flow. This matches the existing editor’s card-level Markdown record and leaves a clear path to future character-level merging. |
| Assistant initiative | Explicit @Jarwiz throughout the first release. The human group conversation should stay usable by default, and the same rule works on a solo board. |
| Authority to edit | Jarwiz proposes one card addition or edit in chat. An editor applies it. This creates a direct bridge between conversation and the canvas with clear human control. |
| Comment anchor | Card ID. Stable through a rename or move, simple to render and recover. No comment-range model to maintain. |
| Legacy data | Convert to the two primitives when fidelity is testable. Keep the source snapshot and intake for recovery. Strip old runtime surfaces after this safety path is proven. |
| Share persistence | The existing server gets a bounded, private single-instance mode with durable storage. Validate it at the sync spike before enabling live invites. |

The first implementation slice after review is the existing canvas shell. Prove a one-screen desktop board with the simplified tools and preserved data before touching multiplayer or deep deletion.

## 12. Execution record

The clone retains the npm workspace entry points. React mounts tldraw’s editor, selection and pan tools directly. Text uses the existing TipTap editor and Markdown bridge. Code uses the same tldraw card base. tldraw sync owns the shared canvas, cursors, and presence. Its SQLite storage adapter commits document and conversation mutations through the same database transaction when a shared proposal is applied.

Hono serves the existing API boundary and the built web app. The Anthropic SDK powers one bounded conversational turn. The chat pane uses native editing controls and renders committed assistant Markdown through a lazy-loaded react-markdown component. The assistant-ui external-store design was reviewed against Jarwiz’s shared transcript. This iteration uses the existing React and dock patterns to keep authors, references, delivery and proposal state within the board model. TipTap Mention, Streamdown, Yjs, Liveblocks and AG-UI remain adoption options for the specific triggers listed above. Replies display a pending state and publish the validated response when it commits.

| Verification | Result |
| --- | --- |
| Clean installation and compilation | Committed dependency resolution reproduced with npm ci. Workspace typecheck and production build passed on Node 24. |
| Domain and text | Three conversation tests passed. The existing Markdown bridge eval passed all 25 cases. |
| Browser collaboration | Chromium exercised desktop viewports at 1440 × 900 and 1280 × 800, two invited profiles, live presence, card editing, chat, comment links, stale edit recovery, atomic proposal retries, durable server restart and guest revocation. Assistant tests used explicit deterministic demo replies. |
| Existing data | Chromium exercised the legacy IndexedDB and backup paths at 1024 × 768, including sticky and table conversion, escaped table data, checklist editing, inert source, malformed backup rejection, original snapshot recovery, browser history and offline local conversation. |
| Browser coverage | Firefox was installed but the runner could not initialize a profile. Safari and the live Anthropic provider were outside the verified execution. |
| Bundle | The initial entry JS moved from 803.27 kB to 681.94 kB gzipped, a 15% reduction. The assistant Markdown renderer adds 51.08 kB gzipped when first requested. Built web output went from about 12 MB to 5.2 MB. |

The implementation is local to this checkout. The earlier marketing deployment remains the historical live version.

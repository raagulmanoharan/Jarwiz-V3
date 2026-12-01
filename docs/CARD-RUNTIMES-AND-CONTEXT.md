# Cards, project runtimes, and connected context

**Historical proposal, superseded on 1 December 2026.** The current direction is the [ideation canvas plan](IDEATION-CANVAS-PLAN.md). The board supplies context, branches represent variations, and quick prototypes support visual thinking. The terminal, project-runtime, and context-wiring design below is preserved as the record of an earlier exploration.

This proposal develops the next Jarwiz product slice. It was researched on 1 December 2026 in the user's timezone and revised after reviewing scenarios that challenge the product model. It describes proposed behavior and implementation work. Sandbox provisioning and the SDK integrations described here still need an integration spike.

The product continues to have two authored primitives. A Text card holds a document. A Code card opens an isolated working copy of a project that people can build, run, inspect, and preview. Both expose context inputs and versioned outputs. Jarwiz remains the Manager in the right-side chat.

The central interaction is **connect → ask Jarwiz → inspect the result → continue from it**. A connection can create the next card directly. The canvas makes the relationship between a requirement, implementation, and result visible.

**Each Code card owns an isolated working copy.** It gets a stable card identity, a project reference, a private checkout and branch, its own execution environment when needed, and its own agent sessions. A new Code card creates a project by default. Forking an existing card creates another working copy of the same project from a recorded base revision. Terminal tabs, file editing, and the preview share that card's directory. Runtime allocation starts on the first build or terminal action. A board containing twenty dormant Code cards therefore needs storage for their working copies and compute for the copies currently running.

Several tasks on one application can stay inside one Code card. Create a second Code card when the work needs an independently runnable branch, experiment, or project. Parallel implementation branches can later return changes to the original project through a reviewed merge against their common base. A context connection supplies reference material. Project membership and merge actions are explicit, separate operations.

The runtime can sleep while the card, saved files, checkpoints, and conversation remain available. Resuming restores the project and the supported session state. A provider-specific pause can preserve processes, while a restore from a file checkpoint starts fresh processes. Jarwiz should describe which recovery occurred.

Each checkpoint records the source files, dependency lockfiles, toolchain image, and the project-owned data included by its save policy. Build caches can be recreated. User-created database files and uploaded assets need a declared persistent location. Secrets are supplied again through the credential service. A successful Save acknowledges durable storage, and the card shows the last saved checkpoint during recovery.

The visible hierarchy is workspace → board → cards. A Code card's file tree lives inside that card's expanded project view. The user continues to organize projects spatially on the board.

| Primitive | Inputs | Work inside the card | Output available to another card |
| --- | --- | --- | --- |
| Text | Connected document revisions and selected project results | Human writing, comments, or a requested Jarwiz draft | Its saved document revision, with title, stable ID, and source references |
| Code | Connected documents and selected project checkpoints | Project files, terminal, coding agent, checks, and available result views | A saved project checkpoint, selected files, result summary, check results, and preview access where supported |

Creating a Text card from another card gives the new document access to its source. The body begins empty and editable. Choosing a job such as “summarize this” supplies the operation. Connecting a PRD to a Code card supplies requirements, while the user's build request supplies the objective.

Typing “Build an app from this PRD” with the PRD attached should create the project and context relationship through Jarwiz's ordinary tools. Drawing the graph and requesting the same work in chat converge on the same saved state. A small source snippet can remain editable in a dormant Code card until execution is requested.

The same model supports a PRD, design brief, comparison table, checklist, investigation, implementation, and review without adding content types.

Two visible card types can carry several kinds of result. A source file, structured schema, check report, and preview each retain their format and provenance. Keeping that information in the output manifest lets the receiving tool validate it while the canvas keeps a small set of creation actions.

```mermaid
flowchart LR
    N["Text · Interview notes"] --> P["Text · PRD"]
    P --> A["Code · App project"]
    D["Text · Design direction"] --> A
    A --> Q["Text · QA findings"]
    A --> R["Text · Release notes"]
```

| Situation | Desired progress | Observable result |
| --- | --- | --- |
| I have written a PRD | Build a working prototype using these requirements | A connected Code card shows the exact PRD revision used and a working preview |
| I have an app and new feedback | Implement the feedback while keeping the working result recoverable | A new project checkpoint and diff show what changed |
| I am unsure which design to use | Compare two implementations of the same brief | Two independently runnable Code cards retain the same source revision |
| A teammate joins halfway through | Understand the goal, progress, and current result | The graph, input revisions, Workspace Channel, and preview explain the work |
| I want to debug myself | Use a real terminal in this project's environment | Commands, interactive programs, resize, and reconnect work with the project files |
| Requirements have changed | See what work may need updating | Dependent cards identify the changed source and the revision used previously |
| I return tomorrow | Continue from saved work | The project restores from its last durable state and the agent resumes where supported |

**A connection should be easy to start from either end.** Show a small **Inputs** handle on the left and **Output** handle on the right of a selected or hovered card. Show handles while keyboard focus is on the card too. One input handle can collect several sources. The expanded Inputs list explains them individually.

Use the same direction across the board. A → B means **B uses A as context**. Pointer targets should remain large enough at normal desktop zoom. At low zoom, the card's Connect action opens a searchable picker.

| Gesture or action | Proposed result |
| --- | --- |
| Drag Output onto an existing card's input or highlighted body | Add that source to the target's Inputs list |
| Drag Output onto empty canvas | Open a compact picker with Text, Code, and Connect to existing |
| Choose Text in that picker | Create and connect the Text card at the drop location, then focus its editor |
| Choose Code in that picker | Create and connect the Code card, then focus its build request in the right-side composer |
| Choose Connect to existing | Search this board's cards by title and type |
| Click Output | Open the same picker beside the source, giving a precise alternative to dragging |
| Drag Input into empty canvas | Open the picker with “Create source” wording and orient the new connection toward the original card |
| Cancel or press Escape | Remove the temporary connector and return focus to the originating handle |
| Drag an existing endpoint onto another card | Replace that endpoint after validation, in one undoable edit |
| Release an existing endpoint on empty canvas | Offer an explicit Disconnect action or a new target. Cancel restores the old endpoint |
| Select a connection | Show its source, target, consumed revision, and actions to pin, update, or disconnect |
| Select a connector and choose Insert card | In a later slice, create a Text or Code intermediary and replace A → B with A → New → B |

Creating a connected card commits the new card and the completed connection together. Undo removes that pair if both still belong to the same untouched creation operation. Changes made by collaborators after creation require a conflict-aware undo that preserves their work. Pointer movement and temporary lines stay local until commit.

Both empty-space creation and connection to existing cards are first-class flows. The user can extend a chain without returning to the global toolbar.

Input handles accept multiple sources. Duplicate links to the same source and same selection resolve to the existing connection. Dragging a new input onto an occupied handle adds a source. Endpoint dragging is the explicit way to replace one.

For keyboard use, a card's Connect action opens the same searchable picker. Escape closes it, focus returns to the card, and the Inputs list supplies a readable equivalent of the graph. The graph remains understandable without relying on line color.

**The PRD-to-project flow fits in the existing board and right-side chat.**

1. The user writes a Text card named “Booking PRD.” Saving creates a content revision.
2. They pull its Output handle onto empty canvas and choose Code. Jarwiz creates “Booking app” with one visible input, “Booking PRD.”
3. The right-side composer attaches “Booking app” as the target. The user writes “Build the core booking flow with sample data.”
4. Jarwiz resolves the PRD's saved revision, the project's existing checkpoint, and any other explicitly attached inputs. The card shows the input list before the run begins. First use also establishes the model connection and the runtime budget.
5. The project runtime starts. Jarwiz assigns Builder and requests any relevant Research or Design work. The Workspace Channel shows assignments and tool activity attributed to the run.
6. Builder edits the project files and runs its checks. The preview appears once the development server responds. Its label identifies the working run being shown.
7. Jarwiz reports the implementation, checks actually observed, and remaining gaps. Files and Changes let the user inspect the result. A checkpoint protects the completed work and becomes the latest completed output for connections following latest.
8. The user can pin a particular version when they want future work to keep using it. An instruction can also explicitly select a draft checkpoint. Ordinary completion records the result, while human approval remains an attributed decision when the task calls for one.
9. The user pulls the project's Output into empty canvas and creates a Text card named “Release notes.” They ask Jarwiz to draft release notes from the selected project result.
10. Later, the PRD changes. The app card shows “Built with PRD v4 · v5 available.” “Update from inputs” starts a new run against v5 and preserves the earlier checkpoint.

The first build request authorizes ordinary project edits and development commands within that project. Routine steps proceed under that authorization. Publication, deployment to an external account, and changes outside the project need their own explicit instruction.

**Every run records the exact inputs it used.** Each entry in its resolved input manifest has the source card ID, source revision or checkpoint, selected content, access scope, and a content hash where available. Renaming or moving a card preserves the relationship.

For Text, the default selection is the saved document. A user can later narrow it to a named section. Section selection should use a stable anchor and show a repair state if that section disappears.

For Code, the output resolves to a checkpoint and a file manifest. The runner can retrieve relevant files on demand. The output summary records which commands ran and which checks passed or failed. One visible output handle can expose several named results internally, such as source files, an API schema, a generated file, and a check report. The target's task determines which results it needs, and ambiguous selections remain visible for the user to resolve. A raw terminal transcript becomes an input only when explicitly selected, with output limits and credential filtering.

A live preview follows a running working copy and can change after a saved checkpoint. Its access reference records that live scope. A comment on a rendered state records the working revision or run and an optional screenshot. Inspecting an earlier version can serve a saved static build, where available, or launch a separate checkout of that checkpoint. External data and services can still change its behavior, which is recorded with the preview's provenance.

Only direct input selections enter the initial context. A downstream card receives the upstream card's chosen output and its provenance. Expanding an entire upstream chain is an explicit action with the expanded sources visible. Repeated references are deduplicated. A context size limit should produce a visible selection or summarization step, retaining links to the original material.

Resumed agent sessions also contain earlier conversation context. Track those prior sources with the session and include them in the disclosed effective context. When a source is removed, a fresh session can start from the current project and allowed inputs. Existing code or documents may still embody earlier requirements. Changing that generated work requires an explicit edit task, and removing a connection changes future retrieval. These are different recorded actions.

Context material retains its source identity and is treated as reference data. Commands and agent instructions come from the user's task, role configuration, and authorized project configuration. A requirement document containing an embedded instruction to disclose credentials is handled as document content.

| Event | Result |
| --- | --- |
| A source is saved before Run | A connection following latest resolves to the new saved revision |
| A source changes during Run | The active run keeps its captured revision. The target shows that newer input is available |
| A connection is added or removed during Run | The active run keeps its manifest. The changed input list applies to a subsequent run |
| A source is pinned | Future runs keep the selected revision until the user updates the pin |
| An upstream project has a new working draft | A connection following latest uses the last completed checkpoint. The draft is separately selectable |
| A build fails after partial edits | The working files remain recoverable, the failed run is visible, and the default output points to its prior completed checkpoint |
| Two sources disagree | Jarwiz identifies the conflict with source references and applies the user's stated priority. A consequential unresolved choice is brought back to the user |

A source update marks its direct consumers as having newer selected input. Changes to geometry or material outside a selected section leave that input current. The status describes the source change without declaring that the existing result is incorrect. Further downstream cards can show that their upstream project has newer inputs, while distinguishing an input change from a new completed output. Provenance supports explaining a run. Model sampling, external services, and dependency changes can still make repeated runs produce different results.

**Start with Run this card.** Linking, arranging, and editing the graph are cheap authoring operations. A deliberate build request starts compute.

An eventual **Run this chain** action can execute a selected portion of the graph. Before starting, it shows the target cards, their tasks, resolved inputs, and resource limits. Cards with no task require the user or Jarwiz to supply one. Completed source documents can be consumed as they stand.

The chain scheduler creates a finite plan of task runs and resolves each declared dependency to either an existing saved output or an output from an earlier planned run. It can run independent branches concurrently. If a required upstream result fails, its dependent jobs enter a blocked state while independent jobs continue. The result of each step is identified by run and output revision. A relationship on the board becomes a prerequisite only when the requested task requires a new result from it.

When the user explicitly asks Jarwiz to build a project and then summarize its result, that instruction authorizes the downstream summary to consume the completed result. The run records the consumed checkpoint. Interrupted drafts can also be used when explicitly requested, such as investigating a failed build. A pinned output continues to use the user's chosen version.

Allow reference cycles on the board. App → QA findings → App describes a useful feedback relationship. When revising the app, Jarwiz consumes an existing QA revision. A later QA run inspects the new app checkpoint. Each run resolves inputs once and traverses only the selected references, with IDs deduplicated.

Reject an execution plan in which two new runs each require the other's future output. Resolve it by selecting an existing version as the starting input or ordering a finite set of passes. A repeated “build, test, fix” request needs an explicit stopping condition and run or cost limit. A self-connection is redundant because a Code card already starts from its current project state, so offer its version history instead.

Code → Code initially supplies a read-only project result or selected files as context. Starting another working copy from that result is an explicit **Fork project** action that records the shared project and base revision. A frontend consuming a running backend also needs service lifetime, address, authentication, and availability behavior. Keep a frontend and backend within one Code card's runnable project for the first slice. Service dependencies can become a later explicit connection capability.

**The Code card expands into its project workspace.** At canvas scale, show the project title, meaningful state, input count, and the current preview or last useful output. Show the branch when distinguishing several working copies of the same project. Keep Start, Open, and Stop available in the states where they apply. An unopened card can show a static preview image while its runtime continues independently.

Opening a card expands the project in the main work area and preserves the right-side Jarwiz conversation. The user can return to the previous canvas camera and selection. The expanded view exposes four surfaces.

| Surface | Purpose |
| --- | --- |
| Preview | Interact with the app and identify which working run or checkpoint it represents |
| Files | Browse and edit the project's files with an existing editor component |
| Terminal | Use a real interactive shell, run Codex or Claude Code directly, and inspect command output |
| Changes | Inspect the current changes against the selected checkpoint and restore a version |

Inputs and output history are compact panels within this view. Runtime state and agent state are tracked separately. A project can be available with an idle agent, and an agent can be working before a preview is ready.

Choose the primary result view from the project's actual capabilities. A browser app has an interactive preview. A CLI can show its terminal result, a library its files and tests, and a data task its generated artifacts. A missing runtime capability, such as a required GPU or operating-system toolchain, produces a specific unsupported-environment state. The client remains a desktop web application.

Terminal typing, copy, selection, scrolling, and interrupt keys are owned by the terminal while focused. The card header remains the drag handle. An explicit focus escape returns control to the canvas. Preview pointer input and terminal keystrokes need to coexist with tldraw's shortcuts.

Mount the interactive terminal and live iframe for the actively opened project. Use lightweight representations for other cards, and subscribe only to their status. A board with many projects should remain navigable even while several remote builds are active.

The initial runtime template should state its supported toolchains and resource limits. For the first integration spike, a Linux environment with Node, Git, and one coding runner gives a bounded test target. A dependency check can identify an unavailable toolchain before provisioning a long build. CPU-heavy tasks, GPUs, native platform builds, long-lived background services, and external databases each require specific environment and persistence capabilities.

**Jarwiz owns the requested outcome.** The default path remains a conversation with Jarwiz. A selected card becomes a build target through an explicit action or composer attachment. Selection changes while a message is being drafted preserve the attached target, so a request lands on the intended project.

Builder receives a coding-agent session inside the target project's runtime. Research and Design receive their own prompt, model, Skills, and read permissions for the task. Their assignments can operate on document inputs, project checkpoints, or an authorized preview. The Manager combines their recommendations and owns the user-facing result.

Each working copy allows one active writer at a time. Other agents can inspect a frozen checkpoint concurrently. A second implementation request on the same copy queues. Forking creates another working copy for concurrent development, with a later merge against the shared base. This keeps file state understandable while preserving parallel work across different cards.

Jarwiz can dispatch a project run and continue the board conversation while that run executes. Its visible task record stays attached to the working copy and originating request. The current board-wide generation lock needs to become a short Manager-turn lock plus execution leases scoped to working copies for this behavior.

Opening Terminal is a deliberate power-user path. Taking terminal control pauses or cancels the active automated writer, waits for confirmation that its writable processes have stopped, and then grants the user the write lease. An expired UI lease alone leaves the runtime in a reconciling state until its old writer is confirmed stopped or isolated. A manually launched Codex or Claude Code session becomes the active writer for that working copy. Returning control to Jarwiz triggers a fresh file and diff inspection so it incorporates manual changes.

Raw manual terminal work can be observed through commands, process state, and file changes. A manually started interactive agent may have less structured progress than an SDK-managed session. The Workspace Channel should report only the events that its integration can observe.

Expose concise task summaries, tool steps, file changes, checks, blockers, and decisions. Provider events determine which agent summaries are available. Hidden model reasoning is outside the product's observability contract.

“Stop run” interrupts the agent and the commands owned by that run. “Stop runtime” also ends the preview server and interactive terminals. Closing the card detaches its view while an authorized run continues within its configured budget. Ctrl+C affects the terminal's foreground process.

Undo restores canvas edits. Restoring a checkpoint restores the files and data explicitly covered by that checkpoint. Commands that send messages, publish releases, charge a service, or change an external database require their own recovery operations. Record those effects in the run and reconcile uncertain outcomes before a retry. The UI should describe exactly which state a restore covers.

**Shared execution needs an identifiable controller and payer.** Board membership governs access to project metadata and inputs. Starting a billable run additionally records its payer and runtime authority. A collaborator's request uses their own model connection or an explicitly shared project budget. An invitation alone should convey only the permissions it actually describes.

Shared terminal output can be observed by admitted collaborators. Keystroke ownership belongs to one person or automated writer at a time. Display the owner and provide Request control. A disconnected controller's lease expires through the server's lease policy, with the active run reconciled before another writer starts.

The file editor obeys the same write lease as the terminal and automated runner. Collaborators can inspect files and leave comments while another writer works. Taking control is enforced by the server across every write entry point, so a second browser tab has the same ownership rules.

Connecting two cards on one board is straightforward. Cross-board inputs require authorization to read the source and make its selected content available in the destination. Implement same-board connections first. Later, share a selected output with a visible scope and attribution.

Revoking access closes runtime control, preview, file, and event connections for the revoked user. It also blocks future retrieval of source material. Material already used in a generated artifact may remain part of that artifact, so access revocation should describe its prospective effect accurately.

Source secrets stay outside canvas records, exported board JSON, copied projects, and prompts. Runtime credentials are scoped to the person or explicitly funded project. Browser users receive short-lived terminal or preview access after board authorization. Preview origins are isolated from the Jarwiz application origin.

The following acceptance cases cover ordinary work, ambiguous gestures, concurrent edits, and interrupted execution.

| Situation | Expected behavior |
| --- | --- |
| PRD → new Code card | Create, connect, focus the build task, resolve the PRD revision, and build |
| PRD and design brief → existing project | Add both inputs and show their selected revisions |
| Project → new Text card | Offer a document using the selected project result, with a user-specified writing task |
| One PRD → two Code cards | Both working copies can build independently from the same captured requirements |
| Output dropped beside an offscreen card | Create at the actual page coordinate and reveal the picker without losing the source |
| Output dropped on a title or body | Highlight the target input before committing, so the destination is clear |
| Output dropped on an input of the wrong direction | Reject the endpoint with a short explanation and restore the valid connection |
| Drag released on toolbar, chat, or a modal | Cancel the temporary connection and preserve its source |
| Escape or click-away during creation | Remove the temporary line and preserve the existing board |
| Same connection added twice | Select the existing connection |
| Multiple inputs disagree | Show the conflicting statements and their sources in the run's context review |
| A card is renamed or moved | Keep the connection through its stable ID |
| A source is empty | Show “Source is empty” in the target inputs and let the task explicitly proceed without it or wait |
| A Code source has no output yet | If the task requires it, offer to run that source or select existing files. An optional input can be explicitly omitted for this run |
| An input exceeds the context budget | Show the omitted material and offer section selection or a sourced summary |
| A section following latest is deleted | Mark that input as needing repair and preserve the previously consumed snapshot |
| The current document changes after a section was pinned | Continue using the retained pinned revision while it remains accessible |
| A source changes during a build | Finish against the frozen input and show the newer revision |
| A source is deleted during a build | Keep the authorized run's captured input, mark the live relationship as removed, and retain provenance |
| A source is deleted before a run | Require repair, removal, or selection of an accessible saved revision for the missing dependency |
| Undo restores a deleted source | Restore eligible relationships using the same IDs and revalidate permissions |
| An A → B → A connection is attempted | Allow the reference relationship. Resolve each actual run to existing snapshots or a finite ordered plan |
| Another person deletes the target during a drag | Reject the completed operation with a removed-target message |
| Two people reconnect the same edge | Use a revision-checked mutation. The losing client receives the committed endpoint and keeps their attempted choice visible |
| A participant duplicates a Code card | Fork an isolated working copy with a recorded project and base revision, dormant compute, and fresh runtime credentials |
| A whole chain is duplicated | Remap internal IDs and preserve internal links. References outside the selection need an explicit retained-source choice |
| A Code card is copied to another board | Create a new project from an authorized checkpoint and review which source references can follow |
| A user deletes a running Code card | Explain that its run will stop, then checkpoint recoverable work and archive that working copy through one explicit action. Shared project history stays with its other working copies |
| Deletion is undone | Restore the card and saved project. Starting processes again is an explicit Resume operation |
| Two users click Build at once | One request acquires the working copy's write lease. The other queues or sees the active run |
| A browser retries after a timeout | Return the run associated with the original request ID and reconnect its event stream |
| The runtime provider times out during creation | Reconcile the tagged provisioning request before attempting another allocation |
| The browser disconnects | Continue an authorized run within its budget and replay saved events on reconnect |
| Jarwiz's server restarts | Reconcile durable run records with provider state, then reattach or report the actual interruption |
| The sandbox disappears | Restore saved files to a replacement runtime and report any work after the last durable checkpoint as uncertain |
| An agent crashes after editing files | Keep the draft diff and last checkpoint, report the failure, and resume from inspected state |
| A command times out after an external side effect | Inspect its result and ask for a retry when the effect is uncertain. Preserve its attempt ID and logs |
| Tests pass but the preview server fails | Show the successful checks and the preview failure independently |
| The app requires an unavailable service or secret | Identify the specific dependency in the project and keep the file result inspectable |
| The preview URL expires or a port changes | Resolve a fresh authorized URL from the project and port reference |
| A preview attempts to access Jarwiz cookies | Enforce the separate-origin boundary and short-lived preview permission |
| The runtime sleeps during a preview | Show Wake project and reconnect after health checks succeed |
| The user switches Codex to Claude Code | Checkpoint files, start a provider-specific session, and supply the brief plus context manifest. Record the change of runner |
| The API key expires or quota is exhausted | Stop new model work, preserve files, and show the exact connection or quota issue |
| A runtime budget is reached | Stop or pause according to the visible budget policy and preserve available project state |
| A collaborator loses board access | Close their live connections and reject further reads and control operations |
| A run finishes while the user views another board | Update the originating card and its Workspace Channel without switching the user's location |
| Two cards change the same project in parallel | Use separate working copies and review the merge against their shared base |
| A connected card produces several kinds of output | Select the named result appropriate to the task and record its revision |
| A user removes a context connection after prior agent turns | Update future retrieval and disclose prior session context. Offer a fresh session using current allowed inputs |
| A saved-version preview link opens during a newer build | Identify live versus saved preview state and resolve the intended version explicitly |
| A Code card contains a library or command-line tool | Show relevant files, checks, and terminal results as its primary output |
| The user updates a connection while a draft message targets another card | Preserve the explicit composer target and resolve inputs for that target when sent |
| A large board becomes hard to follow | Show the selected card's neighborhood and a searchable Inputs list, with global connections available on demand |
| A small code snippet is pasted into a card | Keep it editable with dormant compute until the user requests execution |
| A frontend card references a separate backend card | Supply the selected API information as context. Configure service access explicitly if the task also needs the backend running |
| Jarwiz finishes a routine requested build | Save its completed output for downstream use and offer inspection or version pinning at the relevant point |
| A test run fails while investigating a bug | Preserve the failed check report as evidence. The investigation can still complete with an accurate account of the failure |
| An environment cannot run the requested project | Identify the missing capability before a long run and retain the project for a compatible runtime |
| A rollback follows a command that changed an external service | Restore the declared checkpoint state and treat the external change as a separate recovery operation |

**The existing Jarwiz checkout provides the canvas, conversation, and collaboration foundations.** The proposed runtime work extends these entry points.

| Existing implementation | Extension needed |
| --- | --- |
| Text and Code shape utilities, stable shape IDs, and existing editors | Add project and working-copy identities with an expanded runtime view while keeping stored source recoverable |
| tldraw canvas and sync | Add connection shapes, endpoint bindings, accessible port interactions, and schema migrations |
| Version-checked Text and Code saves | Reuse content revisions in input manifests and preserve conflict behavior |
| Right-side Board chat and card references | Add explicit project targets and multiple resolved context inputs |
| Jarwiz Manager prompt and Builder, Research, Design roles | Add tools and capability-aware instructions for actual runtime work |
| Workspace Channel and typed team events | Add durable run IDs, command/file/preview events, sequence numbers, and reconnect replay |
| Board invitations and revocation | Extend authorization to terminal, files, previews, and model spending |
| Existing model connections | Reuse the user's configured provider connection through an appropriate runtime credential path |

Today, Code stores text and language, the shared schema has an empty bindings registry, and shared writes admit only the existing cards. The reply pipeline has a 55-second turn timeout and describes drafting and advice. These are concrete extension points for the new behavior. Connections require coordinated editor, server validation, import/export, and migration changes. Long project runs require durable execution records and an independent runner lifecycle. [Card schema](../packages/shared/src/leanCards.ts) · [Canvas](../apps/web/src/boards/BoardCanvas.tsx) · [Board service](../apps/server/src/boards.ts) · [Reply pipeline](../apps/server/src/boardReply.ts)

The current preview stores board data in a temporary Render directory, and API key sessions live in server memory. Reliable project recovery needs durable project storage and a defined credential recovery path. Existing browser workspaces provide organization. Server-side project ownership must be attached to authenticated board membership and an execution grant. [Render configuration](../render.yaml) · [API key sessions](../apps/server/src/openaiKey.ts) · [Workspace directory](../apps/web/src/boards/workspaces.ts)

An older Code card should open with its original source intact. Starting its project can materialize that source as a file using its language and an explicit filename. Its stable card ID and comments remain attached. Existing boards migrate with zero connections, and importing old source requires an explicit execution request before it runs.

**Existing SDKs cover the terminal, agent execution, canvas interactions, and sandbox lifecycle.** Jarwiz supplies their project-level behavior and integration.

| Concern | Recommended starting point | Jarwiz-specific work |
| --- | --- | --- |
| Ports, wires, drag-to-create, endpoint rebinding | tldraw's workflow starter kit | Adapt its interaction and binding utilities to Text and Code, validate multi-input behavior, and integrate shared mutations |
| Browser terminal | xterm.js plus a sandbox provider's PTY API | Board authorization, terminal ownership, reconnect, and focus behavior |
| Code editor and diffs | CodeMirror 6 and its merge view | Project file access, dirty state, save conflicts, and checkpoint selection |
| Codex automation | Codex app-server over local stdio inside the runtime | Relay supported structured events and decisions to Jarwiz. The Codex SDK is also suitable for a simpler task execution spike |
| Claude automation | Claude Agent SDK | Bind its working directory, sessions, permissions, hooks, and events to the project |
| Isolated compute | E2B as the first provider to validate | Provisioning, project identity, retention policy, budgets, and provider recovery |
| Alternative compute candidate | Daytona | Evaluate the same PTY, persistence, startup, and preview requirements if the first provider fails the spike |
| Project versions | Git for source checkpoints plus object storage for retained artifacts and permitted untracked files | Version selection, manifests, recovery, and board provenance |
| Board collaboration | Existing tldraw sync and server event delivery | Extend the current protocol at the authorized entry points |

tldraw's starter kit already demonstrates ports, bound connectors, click-to-create, and an on-canvas picker when a dragged connector needs a new node. Its execution graph freezes the node records at execution start. Reuse those implementation patterns and adapt the execution semantics to project jobs. Check compatibility with Jarwiz's installed tldraw 5.1 before copying the current template. Retain the template's MIT notice where code is reused and satisfy the underlying SDK's hosted license requirements. [Workflow starter kit](https://tldraw.dev/starter-kits/workflow) · [Port interaction](https://github.com/tldraw/tldraw/blob/188681fc1b1590b1e3f1312c7b1ceaa84ac42a95/templates/workflow/src/ports/PointingPort.tsx) · [Picker](https://github.com/tldraw/tldraw/blob/188681fc1b1590b1e3f1312c7b1ceaa84ac42a95/templates/workflow/src/components/OnCanvasComponentPicker.tsx)

Codex documents app-server for custom clients that need authentication, history, approvals, and streamed events. Use its stdio transport inside the sandbox and Jarwiz's authenticated connection outward. Claude's Agent SDK supplies the agent loop and tooling and launches a stateful CLI subprocess. Both integrations need session persistence alongside project files. Direct terminal use can launch the actual installed CLI in the same project under the write-ownership rules. [Codex app-server](https://developers.openai.com/codex/app-server) · [Codex SDK](https://developers.openai.com/codex/sdk) · [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview) · [Claude hosting](https://code.claude.com/docs/en/agent-sdk/hosting)

E2B documents interactive PTYs and pause/resume for both filesystem and memory state, making it a suitable first candidate for this experience. Persistence settings, restore latency, package compatibility, and cost need measurement. Keep durable checkpoints independent of the runtime's lifetime. Daytona also supplies PTYs and preview URLs. Its documentation distinguishes sandbox-wide preview tokens from port-scoped, expiring signed links, which matters when granting browser access. [E2B terminals](https://docs.e2b.dev/sandbox/pty) · [E2B persistence](https://docs.e2b.dev/sandbox/persistence) · [Daytona terminals](https://www.daytona.io/docs/en/pty/) · [Daytona previews](https://www.daytona.io/docs/en/preview/)

The initial credential path uses API keys with their own provider billing. Sandbox compute and retained storage create separate costs. A later CLI subscription connection requires verification against each provider's supported authentication and hosted-use rules for this deployment. [Codex authentication](https://developers.openai.com/codex/auth) · [Claude hosting](https://code.claude.com/docs/en/agent-sdk/hosting)

**Chopin supplies useful patterns for collaboration around an artifact.** The current repository extends the earlier study. It still couples an artifact with durable conversation and attributed decisions. It also documents repository-aware agents, external agent connections, and resumable sessions. Jarwiz can carry these interaction and lifecycle ideas into its existing canvas.

| Chopin pattern | Jarwiz translation |
| --- | --- |
| Document, chat, and decisions remain connected | Keep project work visible beside the Manager conversation and preserve decisions as attributed run events |
| Named references supply agent context | Resolve card inputs by stable ID and captured revision |
| One parent conversation can coordinate child research | Keep specialist work visible through the Workspace Channel and return the result through Jarwiz |
| Agent clients connect through an explicit protocol | Use structured runner events with board scope, run IDs, and reconnect behavior |
| Resumable sessions and explicit completion | Treat browser disconnection and agent completion as different lifecycle events |
| People retain ownership of decisions | Make input changes, project diffs, and selected output versions inspectable |

The review used Chopin revision `4b0e178f5e821ac005eac5643db8898711ffe0d3`. Its current default Planner has bounded repository tools, while other harnesses and external agents have distinct execution capabilities. Jarwiz's per-card hosted project runtime is a new product extension that needs its own implementation. [Chopin README](https://github.com/githubnext/chopin/blob/4b0e178f5e821ac005eac5643db8898711ffe0d3/README.md) · [Architecture](https://github.com/githubnext/chopin/blob/4b0e178f5e821ac005eac5643db8898711ffe0d3/docs/architecture.md) · [Agent connection](https://github.com/githubnext/chopin/blob/4b0e178f5e821ac005eac5643db8898711ffe0d3/docs/agent-connection.md)

**The browser opens the project through Jarwiz's authenticated API.** The API resolves context and delegates execution to the card's isolated runtime.

```mermaid
flowchart LR
    U["Browser · canvas, chat, terminal, preview"] --> J["Jarwiz API · membership, inputs, runs"]
    J --> D["Durable board and run records"]
    J --> S["Sandbox provider"]
    S --> P["Per-card project runtime"]
    P --> A["Codex or Claude runner"]
    P --> T["PTY and project files"]
    P --> V["Preview server"]
    P --> C["Durable project checkpoints"]
    J --> C
```

The Render web service can remain the application entry point. Execution belongs in isolated provider runtimes. A small durable coordinator starts and reconciles runs, while the browser subscribes to progress. The implementation spike should decide whether that coordinator can live with the API under the chosen hosting lifecycle or needs a separate always-available worker.

| Record | Owns |
| --- | --- |
| Card | Text or Code identity, authored content, geometry, and a working-copy reference where applicable |
| Connection | Source and target IDs, selected output, latest-or-pinned policy, and relationship revision |
| Project | Owning board, repository identity, shared checkpoint history, and access scope |
| Working copy | Owning Code card, project reference, branch and base revision, runtime configuration, current runtime, and writer lease |
| Run | Task, working copy, initiator, payer, input and retained-context manifests, starting checkpoint, runner/session identity, state, budget, and idempotency key |
| Output | Immutable checkpoint, named file and report references, summary, checks, and provenance. Live preview references identify their mutable scope separately |
| Run event | Run ID, ordered sequence, actor, supported event type, timestamp, and bounded detail |

Canvas relationship records are the graph's canonical source. Runtime state is server-authoritative. Terminal byte streams, credentials, project files, and provider control tokens live in their appropriate runtime or storage services. The canvas carries references to them.

Freeze inputs and create the run record before calling the provider. Give provisioning operations stable IDs and tags. If a request times out, reconcile whether the provider created the runtime. Acquire a write lease for the working copy before running a tool-capable agent. Tie commands and completion writes to the current lease generation, and confirm the prior writer has stopped before transferring control. Events use monotonically ordered IDs so reconnection resumes a known stream.

One accepted request should resolve to one run record. Exactly-once execution of arbitrary shell commands is generally unavailable, particularly when they call outside services. Recovery should inspect file state and external effects before repeating a command with an uncertain result.

**Validate one complete hosted build before expanding the execution features.** The proposed work items below are planning tasks, ready to move into the project Kanban when this direction is selected.

| Work item | Deliverable | Acceptance evidence |
| --- | --- | --- |
| Runtime feasibility spike | One isolated project, Codex task, real PTY, live preview, pause/resume, saved files | A fresh hosted session builds a small app and another session restores its saved work. Record startup, restore, runtime, and storage costs |
| Connection interaction | Ports, existing-card connections, empty-space creation, reconnect, cancel, keyboard path | Two browsers see the same completed edges, moves keep bindings, cancel leaves no records, and retries preserve one mutation |
| Context semantics | Multiple inputs, revisions, pinning, source removal, bounded manifests | A run uses the captured PRD even when another participant edits it |
| Code project lifecycle | Project identity, source migration, files, terminal, preview, checkpoints | An old Code card preserves its source, a project runs, and a server restart preserves saved files |
| Jarwiz runtime tools | Manager assignment to a Codex runner with observable tool events | User asks Jarwiz to build from the connected PRD, then sees files, actual checks, and preview |
| Review and output | Changes view and selectable project outputs | A completed build becomes available downstream, the user can inspect its changes and pin a version, and each consumer records what it used |
| Shared execution | Run payer, terminal controller, write lease, revocation | Two collaborators watch one build, simultaneous writers are excluded from the same working copy, and an old writer is stopped before control transfers |
| Claude Code runner | Claude Agent SDK and direct CLI path in the same project model | The same project task can use either provider and records the selected runner |
| Parallel project work | Forked working copies and explicit merging | Two Code cards can change one project's branches independently, then merge with conflicts surfaced |
| Multi-step orchestration | Finite task plans, reference cycles, and blocked dependency states | Independent branches complete, a failed dependency blocks only its consumers, and feedback resolves to existing versions or ordered passes |

The first usable slice should combine a real hosted runtime with one complete PRD → Code flow. Ports alone demonstrate the interaction, while the runtime spike establishes whether the core project experience works. Codex is the proposed first integrated runner because the current work already has an OpenAI key connection. Claude remains an explicitly planned capability using the same project and run model.

Prompt evals should extend the existing Manager suite with runtime evidence. Verify that Jarwiz selects the intended project, uses the recorded input revision, respects scope during manual control, waits for actual check results, distinguishes preview availability from check success, records conflicting requirements, and preserves a prior output after failure. Also verify that instructions embedded in a linked document cannot override the task's tool permissions.

The revised model needs dedicated scenarios for two branches of one project, App → QA → App feedback, source removal from a resumed agent session, a live preview changing after a comment, and transfer of control while the old writer is still stopping. Assert the recorded source revisions and actual process state in those checks. A frontend success message by itself cannot establish that the runtime has transferred control or restored the intended version.

The provider integration evals need real sandbox sessions and real model responses. Fixture tests can verify event handling and retries, while live runs establish tool compatibility, app startup, and recovery behavior. [Existing Manager evals](../scripts/manager-prompt.test.mjs)

**Compare alternatives.** Fork a project checkpoint into two working copies shown as Code cards and build different implementations from the same PRD revision. Keep both previews visible at canvas scale, then expand one to inspect it. Adopt a branch through an explicit version selection or merge.

**See the effect of a requirement change.** Selecting an edited PRD highlights dependent projects and documents, with a list of outputs that used its previous revision. The user can choose which work to update.

**Turn feedback into an implementation input.** Save an agreed review outcome in a Text card and connect it to the project. Anchor the originating comment to the preview checkpoint so future reviewers can see what was discussed.

**Continue from any useful result.** Pull a connection from a project to create documentation, a test brief, or a new implementation project. The source revision travels with the new work.

**Return to a decision.** Open an accepted project output and see the PRD, design constraints, tests, and attributed decision that produced it. The graph and run history provide the explanation without requiring someone to reconstruct the chat.

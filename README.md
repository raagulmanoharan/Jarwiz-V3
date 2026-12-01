# Jarwiz

Jarwiz is a desktop web canvas for developing ideas together. Write a thought, ask Jarwiz to expand it, work through a decision, and try a visual or clickable prototype. Open a variation branch when you want to explore alternatives. The board holds the team's context and chosen work.

[Ideation canvas plan](docs/IDEATION-CANVAS-PLAN.md) · [Verification](docs/IDEATION-VALIDATION.md) · [Hosted setup](docs/IDEATION-DEPLOYMENT.md)

## Run locally

Use Node 22.13 or later. This checkout was validated on Node 24.

~~~sh
npm ci
npm run build:packages
npm run dev
~~~

Open the Vite URL shown in the terminal, normally http://localhost:5173. The existing Vite proxy connects to the Hono server on port 3001. Writing, workspace navigation and local conversation stay available if the server is stopped.

For a production build on the same origin, run:

~~~sh
npm run build
npm start
~~~

The server serves the built client and API on port 3001. When hosting for a team, put it behind your private HTTPS ingress, set the exact browser origin in JARWIZ_ORIGIN, and point JARWIZ_BOARD_DIR at durable storage. Run one server process per storage directory. See the example environment settings in [apps/server/.env.example](apps/server/.env.example).

Hosted HTTPS builds require a tldraw license for the deployed domain. Supply it as `VITE_TLDRAW_LICENSE_KEY` at build time. The Render Blueprint prompts for this setting during deployment and enables demo replies.

## Work on a board

The shell uses the named CSS properties from the supplied design brief. [Linear tokens](apps/web/src/styles/linear-tokens.css)

- **Write** opens the Markdown editor for notes, lists, checklists and tables. Double-click a card to edit and use **Done** or Ctrl/⌘+Enter to save.
- **Reference** adds images and documents. **Prototype** opens an editable request for a clickable preview in the right-hand Jarwiz chat.
- The collapsible sidebar holds workspaces, boards, and **Jarwiz settings**.
- **Chat** opens the conversation beside the canvas. A selected card or section can give a request a specific target. Jarwiz also reads relevant work from the board.
- **Activity** opens the **Workspace Channel** beside chat. It records assignments, handoffs, failures, and Jarwiz’s decisions across accessible boards in the workspace. Both panels can collapse independently and remember their state per board in the browser tab.
- **Comment** opens the card’s threads in the same panel. Replies and resolution history stay with the card’s ID.
- The first ideation task, variation, or upload saves the board to the server. **Share** creates a collaborator invitation. The owner can revoke guest access. tldraw sync shares the canvas and Tiptap with Yjs shares text edits.
- **Import legacy backup** in Workspaces adds older boards. Existing browser boards are converted in place in the directory and copied into a new IndexedDB database. Unsupported visuals remain available through **Download legacy board**. The lean app renders text and source from those boards without loading the legacy runtimes.

## Ask Jarwiz

Open **OpenAI API key** in **Jarwiz settings** to connect your API project. In a solo board, chat goes to Jarwiz by default while the API is connected. On a team board, use **@Jarwiz** or **Ask Jarwiz** on a card or selected passage. Writing, Research, Design, and Builder have separate prompts, Skills, and model settings. Jarwiz keeps the conversation in one voice and records progress in Workspace Channel.

Try “Expand this idea,” “Research both audiences,” “Make this section more visual,” “Create a clickable prototype,” or “Give me three variations.” The Reference button and drag and drop accept PNG, JPEG, WebP, PDF, Markdown, and plain text up to 8 MB.

Opening **Variations** is personal. **Use this variation** changes the board for everyone. An explicit tweak saves a new revision of the focused variation. Comments remain attached to the exact version family member they discuss. Use **Done** to close the editor after changes are synced.

Your OpenAI API project pays for API usage. Jarwiz keeps the connected key in memory for this browser for up to eight hours. Use **Disconnect** to end the connection. Reconnect after an app restart to resume any interrupted tasks. A labeled demo is available without a provider key.

[OpenAI API keys](https://platform.openai.com/api-keys) · [Provider setup](apps/server/.env.example)

## Project Kanban

Use **Import legacy backup** in Workspaces to open [Jarwiz Project Kanban](docs/jarwiz-project-kanban.json). Each task is an editable Text card you can move between columns. The board tracks the lean foundation and the ideation implementation, including prompt and hosted evaluation gates.

## Checks

~~~sh
npm run typecheck
npm run build
npm test
JARWIZ_CHROMIUM=/path/to/chromium npm run test:ideation
~~~

The tests exercise the Manager’s tool contracts, scoped changes, provider citations, and variation behavior. `test:ideation` runs a two-browser session with demo outputs and verifies persistence after a restart. With a configured `ANTHROPIC_API_KEY`, run `JARWIZ_LIVE_PROMPT_EVAL=1 npm run test:prompt` to also evaluate real model responses.

To run those evals against a deployed instance, set `JARWIZ_PROMPT_EVAL_URL` to its URL and run `npm run test:prompt`. Supply `JARWIZ_PROMPT_EVAL_API_KEY` through your environment to run them with an OpenAI API key session. The runner disconnects that session after the evals.

For browser checks, install Chromium with npx playwright install chromium, or set JARWIZ_CHROMIUM to an existing browser executable. Start the app with JARWIZ_CHAT_DEMO=1 and run:

~~~sh
npm run test:e2e
npm run test:migration
~~~

The browser checks use a clean profile and two invited collaborators. After building, JARWIZ_TEST_MANAGED=1 npm run test:e2e launches an isolated production server and exercises restart recovery. Use a scratch JARWIZ_BOARD_DIR when testing sharing. JARWIZ_TEST_URL overrides the default dev URL.

The product scope and SDK decisions are in the [lean pivot plan](docs/LEAN-PIVOT-PLAN.md).

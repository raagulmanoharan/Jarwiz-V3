# Chopin source used by Jarwiz

Jarwiz vendors selected modules from [Chopin revision 0831be8](https://github.com/githubnext/chopin/tree/0831be81b69aa0af9b186abff9ebc6ff39a4a329).

| Upstream | Use |
| --- | --- |
| `packages/question/src` and types from `packages/protocol/question.d.ts` | Decision normalization, validation, and answer derivation |
| `packages/draft/src/index.ts` | Shared decision rationale |
| `packages/diagrams/src` and `packages/icons/src/{line,icon}.tsx` | Diagram and wireframe validation, rendering, and controls |
| `packages/editor/src/trail.ts` | Keep change markers until an updated card comes into view |

Local adaptations resolve Node ESM imports, extract the question types used here, and copy runtime assets into the build output. The source retains its upstream license notices. `json-joy` uses the version pinned by Chopin. Jarwiz uses its own board, storage, and permission adapters. The task and research lifecycles follow Chopin’s acceptance and publication contracts through Jarwiz’s existing SQLite rooms.

Run `npm run typecheck`, `npm test`, and `npm run test:ideation` from the repository root to verify the integrations. Review the source diff and these checks before changing the pinned revision.

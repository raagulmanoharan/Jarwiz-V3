# Ideation release verification

The implementation was checked on 1 December 2026 with Node 24 and Chromium. The evaluation data is a sample board about booking home repairs.

| Check | Result |
| --- | --- |
| Clean `npm ci`, TypeScript, and production build | Passed in a fresh checkout based on the Render preview branch |
| `npm test` | 14 passed. Two live provider evaluations skipped because no eval API key was configured |
| `test:ideation` | Passed at 1440 × 900 and 1024 × 768. Covers shared editing, decisions, references, visual output, prototype interaction, comparison, selection, and comments |
| Task recovery | A process exit interrupted an accepted task. The service restarted the task and published one result |
| Live SQLite backup and restore | The restored board retained its tasks, chosen variant, discussion, and assets |
| Existing lean and migration browser suites | Passed, including existing shared board links, server restart, guest revocation, and old Text, table, and source content |
| Larger board fixture | One desktop run rendered 100 cards and opened a 20-variation family via keyboard. Approximate local times were 650 ms for load and 450 ms for opening the comparison list. The test mounted no prototype frames |

The browser journey uses labeled demo outputs. Provider fixtures exercise the real SDK call contracts, including web search and citation handling. Live output quality and provider capabilities still need a configured API project. Run the live cases by supplying `JARWIZ_PROMPT_EVAL_API_KEY` for `npm test`.

The reachable Render service was serving the earlier demo when checked. Its `/api/capabilities` response did not yet advertise ideation. The host configuration and persistent disk remain deployment gates. [Hosted setup](IDEATION-DEPLOYMENT.md)

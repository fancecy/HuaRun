# Broken source links and reviewer tasks

During review of the [preparation difficulty and source links](preparation-difficulty.md) on 5 December 2026, the owner asked to exclude all old addresses returning HTTP 404 and put them in the reviewer's tasks. Implement this alongside the difficulty change on the existing local version based on `00c138b`. The earlier decisions on difficulty, pathway membership and review authority still apply. The following describes how the team will implement the new request.

## What visitors see

Check the public source addresses used by the 190 pathways, including original links, additional research and published evidence. Record the result of a bounded HTTPS GET, the time checked and the final address after redirects. A final HTTP 404 places the requested link on the exclusion list. A timeout, TLS failure, rate limit, access denial or page-reader error has a distinct outcome. Report the coverage and unresolved responses. Use the recorded audit when displaying sources so an ordinary visitor does not trigger outbound checks.

Remove excluded links from all visitor actions, including cards, pathway browsing, details, evidence, comparison and reopened plans. Match equivalent URLs even when they differ by a fragment. Keep meaningful query parameters and distinct documents on the same host separate. Retain originals in the immutable baseline and historical evidence. If a historical citation must display its original address, it is plain text. Provide a working alternative for the same pathway when one can be substantiated, with its own source type and attribution. Otherwise show **Source under review** in place of the link. Keep the pathway, restrictions, classification and existing reviewed evidence unchanged. A replacement link cannot inherit the removed link's approval.

## What reviewers see

Add **Source repairs** to the existing authenticated [Policy review workbench](../DESIGN.md). Show one pending task per distinct excluded URL and list all affected pathway names and identifiers. Include the original URL as selectable text, observed HTTP 404, check time, a different redirect destination if applicable, and any relevant candidate replacement. Limit this list to genuine sources and keep it available on reload. A replacement on a public card leaves the affected source on the reviewer's list until the repair itself is reviewed.

The reviewer can inspect the task, consult the candidate where available and verify that the document covers the affected pathway and condition. Reuse the existing source registration and evidence review workflow where applicable. For an unsupported source, state the check still needed. Do not present an action that has no effect. This list neither changes rules nor approves or publishes any replacement. Only authenticated reviewers can read the task list through the service. This amendment adds no scheduled monitoring or separate dashboard.

## Checks on the local build

1. Reconcile the audited inventory with the queue. Every distinct observed 404 appears once with its affected paths. Duplicate fragments share a task. A redirect to 404 qualifies, and a redirect to a valid page does not. Test 403, 429 and timeout separately.
2. Examine all 190 pathways and public links after pagination, including source drawers and a planning session saved before the update. No excluded URL is actionable. Verify both a relevant fallback and the state with no alternative, using fixtures where needed.
3. Check that an anonymous request cannot read the queue. Sign in as a reviewer, inspect a task and its suggested next step, then refresh. Both the original failure and the affected paths remain available. Existing review and publication permissions still apply.
4. Recheck the three groups, difficulty ordering, mobile layout and source attribution. Report audited URLs, dated 404 observations, unique tasks, affected paths and fallback coverage separately. A successful HTTP response establishes reachability at check time only.

Use the existing local independent test and integration workflow. Preserve original source snapshots, stored conversations and decision history. Deployment, paid calls and policy publication remain outside this amendment.

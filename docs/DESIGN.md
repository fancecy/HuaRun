# HuaRun interface design

The implemented interface is English and follows the owner-approved warm Safari design. The existing landing composition, authorized imagery, editorial typography and three scroll sections carry over from the approved Safari implementation. Source evidence preserves the original language and reports unavailable dates explicitly.

| Route | Main actions |
| --- | --- |
| `/` | Both Start planning and Explore your path open the Assistant. Explore pathways opens its live catalogue. The menu includes Foundation workbench and Credits. Reviewer mode adds Policy review. |
| `/assistant` | Send a planning message, confirm or edit extracted facts, respond to a targeted follow-up, and inspect recommendations, conditions, evidence and a multi-path comparison. |
| `/workspace.html` | Open the legacy fixed-engine replay and original catalogue. The link to the User Agent leads to the real comparison workflow. |
| `/policy` | Sign in as a reviewer, register and capture sources, inspect diffs, analyze and decide, validate, publish separately, restore, or download a selected research export. |
| `/credits` | Access run-abroad attribution and the license texts for bundled fonts and the original project. |

## Workspace navigation

Assistant, Policy, Credits and standalone Foundation share the same top navigation. The HuaRun wordmark opens the Safari cover. User Agent home opens planning. Reviewer mode adds Policy review to the header, cover menu and embedded navigation. Browse pathways sits beside Recommendations.

The User and Reviewer switch remembers the selected view in the current tab. Selecting Reviewer opens the Policy review sign-in page. Private reads and decisions require a reviewer session validated by the server. Returning to User opens the saved planning conversation.

## Planning workspace

Above 600px, Conversation occupies the left column and Your profile occupies the right. Recommendations span both columns below. At 600px and below the panels stack in that reading order. The skip link targets Conversation.

Assistant replies and active questions follow the conversation language. Labels, profile controls, the three recommendation groups, reasons, actions and comparisons use English. User quotations and policy excerpts keep their original language.

The workspace heading leads directly to the planning panels. The recommendation list shows its actual destination scope and count, and evidence carries review and version details. Replay instructions appear beside the input. Synthetic examples and simulated policy changes remain identified where they are used. Provider information stays out of the workspace heading.

Clear session beside Conversation starts a fresh planning session in one click. It deletes the current session's messages, profile, suggestions and saved results, clears the draft and comparison selection, and returns focus to Message. Reloading reopens the empty session. The control is disabled during planning. If deletion succeeds and starting a new session fails, Reconnect starts a fresh session. The visitor keeps the same anonymous owner and usage limits. Other sessions and shared policies remain untouched.

Refine your paths appears below the latest reply in Conversation. Clicking a choice confirms it. Multiple selections and typed amounts require Apply answer. Available funds require an amount and currency. Prefer not to answer records a declined field. Each confirmed answer or decline updates the profile and recalculates the groups. Reloading restores the saved conversation and its applicable questions.

Preparation needed orders paths by estimated effort for the next step. Easy uses green text, Moderate uses orange and Hard uses red. Not rated appears at the end in neutral text when the evidence cannot support a rating. Each label sits beside the reason. The other groups carry no difficulty labels. The order holds across pages and updates when a confirmed fact changes.

Each pathway has a Compare checkbox. The Easy, Moderate and Hard buttons above the preparation cards select or clear a tier across all pages. Select all acts on all three rated tiers. Unrated paths and paths in other groups can be checked individually. Solid buttons indicate a complete selection, and dashed outlines indicate a partial selection. Compare selected pathways shows the total and opens a comparison once two or more paths are checked.

The comparison opens with All destinations. Expand Destinations to choose one or more countries or regions represented by the checked pathways, including paths on later pages. Matching paths stay in selection order, and each filter change starts at the first page. Previous and Next step through a larger selection. A single match keeps its column and evidence visible. All destinations, clearing the last destination or reopening the comparison restores the full view. The original pathway checkboxes keep their state.

Load more expands one recommendation group. Show less restores its initial cards, keeps hidden paths checked and returns focus to Load more. Selection leaves the result order intact. Reloading in the same tab restores the selected IDs for this plan. A new plan or profile revision starts a fresh selection.

Exploratory and historical paths carry short labels, as do reviewed checks. A pathway can open its primary source in a new tab from the recommendation, catalogue, details, evidence and comparison. The link text describes the kind of source. The evidence drawer identifies the review state of the source and keeps the full attribution, dates, restrictions and version. A recorded HTTP 404 removes the link from visitor actions. The path displays a relevant alternative if one is available, or Source under review otherwise.

Cards show modeled condition outcomes and rule/source identity. The comparison matrix scrolls inside its drawer at narrow widths. Details and evidence drawers return keyboard focus to the originating button. Review/audit dates, policy dates, and unavailable values retain separate labels. Results from older profiles or versions remain visible with a stale marker. Failed requests retain the preceding results and show their failure state separately. The owner can check for newer reviewed rules, explicitly update the pinned version and recalculate. An invalid or unknown age cannot convert into a satisfying condition, and unrelated policies remain independently evaluable.

## Policy review

Source repairs lists each distinct document that returned HTTP 404, its observation time and the affected paths. Reviewers can select the original address as text and inspect suggested alternatives. Prepare registration starts a draft in the existing source registration workflow. Tasks remain pending until the audited inventory is updated. A working link alone carries no approval.

The Policy page groups work by sources, changes and proposals, versions, and the authorized export. Reviewers choose Genuine policy or Synthetic course scenario in the change panel. Snapshot evidence, before/after passages, and exact citations are laid out beside the corresponding review context. Decisions require a reason. Approval, validation and publication remain separate visual and API actions. Publish and Restore show a confirmation dialog with its namespace and return focus. Initial genuine review requires at least two destinations, with all modeled bindings selected from traceable registered snapshots.

The authenticated review workspace retains an isolated simulation for fictional policy changes. Bookmarks for the retired standalone simulation page open the Assistant.

## Style and responsive behavior

Shared workbench styles use warm parchment, clay and burgundy accents on readable bordered panels. Normal controls use moderate 6–8 px corners and panels use 8–12 px corners; intentional round icons and the scenic orbital button retain their geometry. Review and source panels wrap long identifiers and use bounded scrolling for original policy text. Focus states use outlines. Status, evidence and error meaning is supplied in text in addition to color.

Operational states, result counts and source classifications use plain text. The cover footer provides the Credits link. The local visual-source record identifies the current runtime files and retains the original home and panel digests. The original design panel remains in the local prototype archive.

The homepage uses local authorized media and local fonts. Its optional GSAP and Lenis scripts support the existing full-motion visual. When the animation libraries or WebGL are unavailable, the native cover photograph, original still imagery and striped wordmark remain visible with ordinary scrolling. Reduced-motion mode uses the same still composition without an animation loop. Application workflows, dropdowns, dialogue and direct page routes do not need those optional libraries.

Forward links from the homepage to User Agent use a native [cross-document view transition](https://developer.chrome.com/docs/web-platform/view-transitions/cross-document) when supported. The cover fades out as the workspace fades in and rises 6 px over 300 ms. The link starts navigation immediately. Reduced motion, history traversal and other routes use ordinary navigation.

See the [public engineering guide](public/guide.md), [asset credits](asset-credits.md) and [operating modes](OPERATIONS.md).

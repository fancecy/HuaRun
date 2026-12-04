# HuaRun interface design

The implemented interface is English and follows the owner-approved warm Safari design. The existing landing composition, authorized imagery, editorial typography and three scroll sections carry over from the approved Safari implementation. Source evidence preserves the original language and reports unavailable dates explicitly.

| Route | Main actions |
| --- | --- |
| `/` | Both Start planning and Explore your path open the Assistant. Explore pathways opens its live catalogue. The menu exposes the explicitly labeled Foundation workbench, Policy review, Course scenario and Credits. |
| `/assistant` | Send a planning message, confirm or edit extracted facts, respond to a targeted follow-up, and inspect recommendations, conditions, evidence and a multi-path comparison. |
| `/workspace.html` | Open the legacy fixed-engine replay and original catalogue. The link to the User Agent leads to the real comparison workflow. |
| `/policy` | Sign in as a reviewer, register and capture sources, inspect diffs, analyze and decide, validate, publish separately, restore, or download a selected research export. |
| `/course-demo` | Screen the selected synthetic profile against the first version, select the current demo release, recalculate and compare the same profile. |
| `/credits` | Access run-abroad attribution and the license texts for bundled fonts and the original project. |

## Workspace navigation

Assistant, Policy, Course, Credits and standalone Foundation share the same top navigation. The HuaRun wordmark leads to the Safari cover and User Agent home opens the planning workspace directly. Policy review and Course scenario are the remaining destinations. Browse pathways sits beside Recommendations. The cover menu retains the Foundation and Credits entries. Embedded Foundation keeps its own replay controls without rendering the shared bar inside the cover dialog.

The keyboard-accessible mode picker provides User and Reviewer destinations. The selected mode reflects the current workspace and carries into Course when opened from Policy. A direct Course visit starts in User mode. Course stays public and switching modes leaves the saved Assistant session intact. Reviewer access and Sign out use the existing server session.

## Planning workspace

Conversation and its current controls occupy the primary column on wide screens. Confirmed facts, pending suggestions, and structured recommendations sit beside it. At narrow widths the sections appear in normal reading order. An explicit skip link targets the conversation. The composer, confirmation controls and contextual follow-up remain visible within the normal flow.

Cards show modeled condition outcomes and rule/source identity. The comparison matrix scrolls inside its drawer at narrow widths. Details and evidence drawers return keyboard focus to the originating button. Review/audit dates, policy dates, and unavailable values retain separate labels. Results from older profiles or versions remain visible with a stale marker. Failed requests retain the preceding results and show their failure state separately. The owner can check for newer reviewed rules, explicitly update the pinned version and recalculate. An invalid or unknown age cannot convert into a satisfying condition, and unrelated policies remain independently evaluable.

## Policy and course workspaces

The Policy page groups work by sources, changes and proposals, versions, and the authorized export. Reviewers choose Genuine policy or Synthetic course scenario in the change panel. Snapshot evidence, before/after passages, and exact citations are laid out beside the corresponding review context. Decisions require a reason. Approval, validation and publication remain separate visual and API actions. Publish and Restore show a confirmation dialog with its namespace and return focus. Initial genuine review requires at least two destinations, with all modeled bindings selected from traceable registered snapshots.

The public course page presents its fictional status inline and identifies the provider and version used in each card. Initial profile selection and rule-version selection are explicit. A version race prompts the visitor to select the latest again. No audit or authority controls are present in the public course page.

## Style and responsive behavior

Shared workbench styles use warm parchment, clay and burgundy accents on readable bordered panels. Normal controls use moderate 6–8 px corners and panels use 8–12 px corners; intentional round icons and the scenic orbital button retain their geometry. Review and source panels wrap long identifiers and use bounded scrolling for original policy text. Focus states use outlines. Status, evidence and error meaning is supplied in text in addition to color.

Operational states, result counts and source classifications use plain text. The cover footer provides the Credits link. The local visual-source record identifies the current runtime files and retains the original home and panel digests. The original design panel remains in the local prototype archive.

The homepage uses local authorized media and local fonts. Its optional GSAP and Lenis scripts support the existing full-motion visual. When the animation libraries or WebGL are unavailable, the native cover photograph, original still imagery and striped wordmark remain visible with ordinary scrolling. Reduced-motion mode uses the same still composition without an animation loop. Application workflows, dropdowns, dialogue and direct page routes do not need those optional libraries.

See the [public engineering guide](public/guide.md), [asset credits](asset-credits.md) and [operating modes](OPERATIONS.md).

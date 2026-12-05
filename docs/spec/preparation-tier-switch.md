# Select pathways for comparison

## Current direction

Revision 4 applies to the local build `0e790768d653de2f1655fd0fb1ca284c252a32cb`. The owner requests a country and region filter inside **Compare pathways**, with choices drawn from the paths selected for comparison. Direct comparison selection, collapsible results and removal of the visible `· Unreviewed` suffix remain in scope. The [difficulty rules](preparation-difficulty.md) and [workspace design](../DESIGN.md) still apply.

## One selection for Compare

Use a single **Compare** checkbox per pathway. Remove **Candidate**, its separate count and its independent selection state. Above **Preparation needed**, keep **Easy**, **Moderate**, **Hard** and **Select all**. Each tier button checks every matching pathway in the current plan, including those on later pages. Clicking a fully checked tier clears it. Clicking a partly checked tier completes it. **Select all** toggles the union of the three rated tiers using the same behavior. Users can combine any tiers and individually adjust any checkbox. Bulk actions leave manually selected unrated paths and paths in other groups untouched.

Show the total on **Compare selected pathways** and enable it from two selections. Preserve list order, colors, keyboard operation, partial selection indicators and disabled empty tiers. Keep selections on refresh in the same tab for the same plan. Reset on a profile revision or new run. Ignore outdated responses. Selection and expansion make no model calls.

## Comparing larger selections

Pagination is a design decision to retain the existing comparison API contract of 2–6 IDs per request. The comparison opens directly with the selected paths. For larger sets, show the first page and provide **Previous** and **Next** with a range and total. Read pages on demand from the same plan, profile revision and policy version. Include each selected ID exactly once in a stable order. If the final page would contain one path, move one path from the preceding page so that seven paths produce pages of five and two. Retain the selection on close or failure and allow retry on the failed page. Users can adjust checkboxes to compare specific paths together.

## Filter the comparison by destination

Place a compact **Destinations** control above the comparison. Each time the dialog opens, start at **All destinations**. Build the list from destination metadata for every selected pathway in the current plan, including off-page selections and paths from other groups. List each represented country or region once by its English name. Use the existing destination identity to keep distinct regions separate. Keep the full list of choices available as the user narrows the view.

Users may check one or more destinations. Show paths matching any of those choices in their original comparison order. Apply the filter to the entire selection before pagination. Each change returns to page one and updates the range and total to reflect the matches. **All destinations** or clearing the last checked destination restores the complete set. Keep the underlying comparison checkboxes, their count, the profile, the plan and its policy version intact. Filtering makes no model call.

When just one pathway matches, show its single column with its conditions and evidence, without pagination or an instruction to select another path. Use the existing 2–6 ID comparison contract if a read is needed. Only the matching column may appear in the rendered result. Discard stale responses when the filter changes or the dialog closes. Keep the filter available on a failed read so users can change it or retry.

## Expand and collapse

After a successful **Load more** in any recommendation group, show **Show less** beside the remaining load action. Keep **Show less** available on the last page. It restores the group's original number of visible cards, preserves every selection including hidden cards, and leaves other groups unchanged. Expanding again resumes at the first hidden card without duplicates. Keep keyboard focus inside the group after collapse.

## Source labels

Remove the literal `· Unreviewed` suffix from user-facing labels and source links, including cards, details and comparison. Preserve **Exploratory**, **Historical**, source destinations and missing-source notices. Keep the actual review state, review date when present and provenance accessible in evidence details. Retain the distinction between the status of a modeled check and the status of its individual sources. This copy edit grants no rule or source approval.

## Independent checks

1. Batch-select across pages, combine two tiers, then select all. Verify exact checkbox IDs, count and partial state after a manual change. Include manual selections from another group and an unrated path. Verify no Candidate control remains.
2. Test 0, 1, 2, 6, 7 and 13 selections and the full rated set. Walk all comparison pages and check ID coverage, ordering, request sizes, profile and policy version. Check back navigation, close, retry and stale responses.
3. Load one more page, then all pages, and collapse from each state. Re-expand and check order, counts, focus and selection. Check same-plan refresh and reset after a new run.
4. Inspect cards, source links, details and comparison for the suffix. Check that evidence still exposes accurate review metadata. Check keyboard and phone layouts. Verify selection and navigation make no model calls.
5. Select paths from multiple groups across pages. Choose a country represented only on a later page. Verify that the options equal the distinct destinations of the full selection and the visible columns equal the matching IDs. Check a country with a single match and add a second destination. Walk all filtered pages and verify order, counts and evidence. Clear the filter, close and reopen, then change the comparison selection and check the refreshed options. Verify page reset, unchanged underlying checkboxes, keyboard access and recovery after a failed or stale response.

## Revision history

Revision 1 described a view switch at `6b68c00`. Revision 2 introduced separate candidate and comparison selections on that base (specification SHA-256 `23625e4b8cda18a8aece6cd4afedc26ce79d617274eff101165fc1ebd4cd38ce`). Revision 3 superseded both with direct Compare selection, collapsible results and source label cleanup at `fac89bed` (specification SHA-256 `316e594e3269d6397599a12501d77143b667249c18bad8e129e435ca19553a50`). Revision 4 adds destination filtering inside the comparison. This amendment covers local development and independent verification. Deployment and paid calls remain outside its scope.

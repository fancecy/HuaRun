# Batch selection of candidate pathways

The owner confirmed that selecting a difficulty marks all matching pathways as candidates. Users choose their own 2–6 pathways for **Compare**. This amendment replaces the earlier interpretation as a view switch and extends the [preparation difficulty specification](preparation-difficulty.md) for the local build `6b68c0021eb1df34ac6b692165f554f89823ad17`. The [workspace design](../DESIGN.md) still applies.

## Controls and scope

Place four buttons above the **Preparation needed** cards in this order. Use **Easy**, **Moderate**, **Hard** and **Select all**. Give each preparation card a **Candidate** checkbox distinct from **Compare**. Keep all cards in their existing order and preserve normal pagination.

- Clicking a difficulty checks every candidate in the tier, including cards on later pages of the current plan and destination scope. If the entire tier is checked, clicking it again clears that tier. Other tiers keep their selections. Any pair or all three can be selected together.
- **Select all** checks the union of the three rated tiers. If that entire set is checked, clicking it again clears the rated candidates. **Not rated** cards can be checked individually and remain untouched by all four buttons. Both other recommendation groups remain untouched.
- A card checkbox changes only that candidate. Reflect empty, partial and complete selections in the corresponding controls, with keyboard support and accessible state. Disable a control when its target set is empty. Keep difficulty text with the existing colors.
- **Compare** retains its own checkboxes and existing 2–6 limit. Users can choose a pathway for comparison regardless of its candidate state. Batch actions leave comparison choices intact, and comparison actions leave candidates intact.

## Selection lifetime

Keep candidate IDs in this tab for the current plan. Restore the checked state after refresh of the same plan. Clear it on a profile revision or a new planning run. A fresh plan starts without candidates. Resolve the entire target set by pathway ID from that plan before applying a batch. If reading later pages fails, preserve the prior selection and allow retry. Ignore responses from an outdated plan. Selection does not write to the backend, start a planning turn, call a model or change review status.

## Independent checks

1. Use a plan with a tier spanning several pages. Click the tier once, then load later pages. Verify that the checked candidate IDs exactly match the complete tier and that other cards, order and group counts remain intact.
2. Check each tier, each pair and all three. Toggle one tier off while preserving the others. Manually clear one candidate in a selected tier, verify partial state, then click its tier to reselect it. Check **Select all** from partial and complete states with a manually selected unrated card.
3. With more than six candidates, manually choose two pathways for comparison. Change candidates and verify that the same two remain selected for comparison. Check the existing comparison bounds and verify that changing comparison choices leaves candidates intact.
4. Refresh within the same tab and plan, then change the profile or start a new run. Verify restoration and reset respectively. Check empty tiers, a failed later page, retry and stale responses. Verify keyboard operation, narrow layouts and the absence of selection writes or model requests.

The scope covers local development and independent verification. This amendment grants no deployment or paid call authorization.

# Preparation difficulty and pathway sources

On 5 December 2026, while reviewing `00c138bd601ecb4d8009f344ae5bb50510a504ef`, the owner requested an easy-to-hard ordering in **Preparation needed**, green, orange and red labels, less repetitive text and a policy link for each pathway. This amends the [triage](user-agent-pathway-triage.md), [catalogue](policy-catalogue-recommendations.md) and [workspace](conversation-workspace.md) specifications. The owner requested implementation. The rubric and treatment of missing evidence below are product decisions for this local build.

## How to read the label

The label estimates the effort of the next preparation step for the confirmed profile and the branch used to explain the result. It does not predict approval, time or cost. Explain the scope once in the group. Keep the three existing groups, totals and meanings. Attach a difficulty label only to a **Preparation needed** result.

| Label | Meaning | Example |
| --- | --- | --- |
| **Easy**, green | A single fact to confirm or a straightforward evidence check, with no known substantive shortfall. | Confirm whether you already hold a qualifying offer. The answer can change the rating. |
| **Moderate**, orange | Several distinct facts to establish or a bounded preparation task supported by the modeled checks. | Confirm your experience and language level. |
| **Hard**, red | A confirmed shortfall involves a substantial external requirement or a significant change to the person's circumstances. | You confirmed you have no offer and this branch requires a qualifying employer. |
| **Not rated**, neutral | The available rule or evidence does not support a meaningful effort estimate. | A directory has no modeled condition, sources disagree on the requirement, or an intake is closed with no established reopening. |

Use material conditions, deduplicate repeated factors and respect alternative branches. Missing or declined information alone cannot justify a red label. A green label for a missing fact must identify the check the person can perform. Preserve eligibility uncertainty and restrictions. Use a short English reason that names the action or the specific uncertainty. Reuse the existing reason or next step where possible.

Compute the label and its basis on the server from the same profile and rule version as the classification. Order the entire preparation group Easy, Moderate, Hard, then unrated **before pagination**. Preserve existing relevance ordering within a tier, counts, unique IDs and pagination consistency. Other groups and follow-up selection retain their behavior. Recompute after a confirmed edit. Older saved results must remain usable and never display an invented rating or silently make a model request.

## Sources and concise cards

Remove **Baseline reference · Current eligibility unverified** and repeated generic warnings from cards. Keep a concise indication of review status, the concrete reason, next action, and any material closure or restriction. Details and evidence retain the exact source, scope, review status, dates where known and rule version. A reviewed condition only establishes its documented scope. Follow the existing English interface and moderate corners. Use legible text as well as color.

Provide a directly clickable external source for each pathway across all three groups. Use the matching published evidence where present, then the relevant source in the existing research register for that canonical ID. Prefer corrected sources over mismatched upstream URLs. Label a programme, platform or directory according to its actual role. Use **Policy source** only for a relevant policy page. A recorded government link alone does not establish human review of the modeled conditions. Preserve additional evidence in the existing drawer. Use validated URLs and keep the planning session open. If no defensible URL exists, identify the missing source and report the ID. Never invent an address. The [register](../reports/policy-review-register.md) and the published package together cover the source inventory. The 188 research records each contain at least one recorded HTTPS URL, which establishes neither current reachability nor exact applicability.

## Local acceptance

1. Use fixtures to exercise all three colored levels and an unrated case. Confirm explanations agree with the chosen branch and profile. Change an unknown offer into a confirmed missing offer and check the next action and difficulty. Unknown information alone must not count as a failed prerequisite.
2. Screen a broad profile and page through the complete group. Check global tier order, stable ties, unique IDs and unchanged group totals. Verify that an edit, refresh and a comparison retain consistent results, and that a saved older session can be reopened.
3. Audit the actual link and label for all 190 canonical records, including both published checks, the corrected New Zealand working holiday source and a platform. Report any exception. Distinguish stored URL coverage from tests of external reachability.
4. In a browser, inspect cards, links and details on desktop and mobile. Each label remains readable without color. The quoted boilerplate is absent. A user can open a pathway source directly without losing their plan. Verify specific restrictions and review status remain discoverable, and Chinese conversation still coexists with English cards.

Reuse the existing API, source register, components and [design](../DESIGN.md). No new rules, review decisions, paid requests, deployment or publication are part of this change. Independent verification and authorized local integration follow the existing process.

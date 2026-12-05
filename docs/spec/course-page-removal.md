# Retire the Course scenario page

On 5 December 2026 the owner asked what the linked Course scenario page does and explicitly requested its removal while reviewing local commit `e63b4e39b0864ba3484b890c24b5eb559c210c4b`. This amends the navigation in the [workspace specification](conversation-workspace.md) and the public course demonstration requirement. The removal request is the authorization. This document records the implementation scope after that request.

The page let a visitor compare a fictional Singapore Work Holiday Pass rule before and after an age threshold changed, using the same synthetic profile. It helped demonstrate how a rule revision affects screening. The ordinary User Agent uses a separate catalogue and policy package. The authenticated Policy review workspace has its own tools for testing changes against isolated sample rules.

## Scope

Remove the standalone HTML page, its client module, build entry and every link to it in both roles. Keep the existing Safari cover, User Agent home and role switch. Policy review remains visible in Reviewer mode. Leave the vacated navigation space free. Update the current design, start instructions and hosting checks so they describe the remaining pages.

For existing bookmarks, route visitors to `/assistant` in the same tab. Handle `/course-demo`, `/course-demo/` and `/course-demo.html`, including the former reviewer query. This redirect is an implementation choice for continuity. It must not create a reviewer session, change the user's saved profile or submit a planning turn.

Retain the separately authenticated review UI, genuine rules, existing stored sessions and the isolated simulation fixtures and APIs used by regression tests. Preserve explicit simulation labels in the reviewer workflow. No data purge, production deployment or paid request is included.

## Acceptance on the fixed commit

| Check | Expected result |
| --- | --- |
| Navigation | Inspect the cover menu and shared navigation on desktop and mobile in both modes. No Course scenario entry remains. Home, planning and the reviewer switch still work. |
| Old links | Open each former page address directly and refresh. The visitor reaches the working Assistant without a course screen or login prompt. A saved conversation survives. |
| Build | The client build contains no standalone course page or page bundle. Development, local serving and Vercel routing handle the retired page consistently. No redirect affects the API namespace. |
| User Agent | Confirm a background, answer a follow-up inside Conversation and obtain three groups. Check that broad planning still spans 190 paths, required labels remain English and Chinese answers are supported. |
| Reviewer | Verify that switching to Reviewer still opens Policy review and requires authentication. Keep regression coverage of genuine review and the isolated simulation through their remaining UI or APIs, with no change to genuine recommendations. |

Use the existing local integration and independent verification process. The remaining requirements in the workspace and pathway specifications stand.

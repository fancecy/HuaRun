# Preliminary policy review: Student and Hong Kong catalogue records

Date: 2026-12-05 (UTC+08:00). Prepared by Product for the owner's substantive review. **No record in this report is approved or published.** This is an evidence-led first review of fourteen Student records and four Hong Kong records excluding the separately handled `hk:ttps-a`.

## Method and authority

Read the immutable baseline `29ce96e5cbf0f702e697bf7381fd7d3244fd7194`, especially `source/js/student-data.js`, `hk-data.js` and `hk.js`, and the deployed-code adapter/review sources in the Coordinator-supplied runtime tree. The baseline's `verifiedAt: 2026-09` and `HK_VERIFIED: 2026-08` are upstream labels, not this review's approval dates. Actual web reads/searches were performed on 2026-12-05; the final research checkpoint was 05:18 UTC. No application source snapshots, paragraph IDs or policy-registry hashes were created. Browsing evidence must later be captured through the authenticated workflow before being bound to a proposal.

**Body read** means readable primary content was opened. **Indexed primary** means actual web search returned substantive text from the government/organizer URL but direct opening failed or returned only a shell. It is useful preliminary evidence, not a successful application capture. **Unresolved** means the relevant current conditions were not verified. These statuses never mean current applications are open or that an individual qualifies. Page update dates are stated only where observed; otherwise publication/effective dates remain unknown.

The present catalogue is 190 module records: Main 171, Student 14, HK 5. The engineering inventory relayed by the Coordinator for `ee6e06df6a9ade25cb90c6f6dad21a5ad12cb93f` counts **473 noninformational conditions**, not 473 policies: Main 425, Student 37, HK 11. It identifies 188 records with evaluable conditions. The two without them are `main:ge-visafree` and `student:georgia-long-stay`. After the two existing recommendable records, the remaining 188 catalogue records contain 186 records with predicates. This document covers only the assigned 18 records; it does not re-review those two published records or assert live registry state.

## Student: specific education, training and immigration arrangements

### 1. `student:jp-language-school` — Japanese language institution / Student status

- **Evidence:** body read, JASSO [Japanese language institutes](https://www.studyinjapan.go.jp/en/planning/learn-about-schools/japanese-language-schools/) and [part-time work](https://www.studyinjapan.go.jp/en/work-in-japan/part-time-jobs/). Government-approved information; no page-level effective date established.
- **Supported narrow meaning:** language study and immigration status are separate; an institution must be appropriately designated for Student status. Schools request educational records and financial support evidence and set their own admission conditions. Part-time work requires separate permission and restrictions.
- **Limits/conflict:** no universal 18–35 rule, N5/150-hour rule or CNY 30,000–50,000 financial threshold was established by these pages. Baseline predicates test a generic school offer, cash band and willingness to study, not designation, visa conditions or actual affordability. Chinese nationality is not itself a verified admission decision.
- **Next:** choose an actual designated school/intake and primary admissions requirements. Retain education-route/catalogue identity; do not approve the generic financial predicate as statutory eligibility.

### 2. `student:ca-coop` — Canadian study with compulsory work placement

- **Evidence:** body read, IRCC [student work placements](https://www.canada.ca/en/immigration-refugees-citizenship/services/study-canada/work/intern.html).
- **Supported narrow meaning/current change:** the page states that from **1 April 2026** post-secondary international students no longer need a separate co-op work permit. Eligibility still requires an appropriate study permit, full-time qualifying Canadian DLI program, required placement and institutional letter; placement must be no more than half the program. Secondary students retain a different permit process. Language-only/general-interest preparatory study is excluded.
- **Limits/conflict:** a college offer, CNY tuition band, IELTS-like category and willingness to study are not those requirements. The record's older separate-permit wording needs revision. Co-op does not prove PGWP eligibility; no particular college/course or current PGWP entitlement was reviewed.
- **Next:** select a DLI and exact course, bind its required placement, and review PGWP separately. Do not equate any public-college admission with work or immigration approval.

### 3. `student:de-ausbildung` — German vocational training

- **Evidence:** body read, official [vocational-training visa](https://www.make-it-in-germany.com/en/visa-recognition/visa-types/training), replacing the older `/visa-residence/types/training` URL.
- **Supported narrow meaning:** a specific German school/company training place, normally B1 German subject to listed exceptions, and secured livelihood are relevant. The page separates training with a place from seeking a place; the **under-35** limit belongs to the latter. It labels financial figures as 2026 values.
- **Limits/conflict:** do not apply a generic 18–35 admission cap to the contracted-training route. A generic training offer and B1 category do not establish the actual contract, assessed language or livelihood. Tuition-free does not mean cost-free. Visa need depends on nationality/status.
- **Next:** review an actual occupation, training contract and funding evidence. Keep training versus job search distinct; do not import the latter's age rule into this record.

### 4. `student:au-whv-462` — Australian Work and Holiday 462

- **Evidence:** [Home Affairs 462](https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/work-holiday-462) opened as a shell. **Indexed primary** [2026–27 ballot information](https://immi.homeaffairs.gov.au/what-we-do/whm-program/latest-news/new-work-and-holiday-subclass-462-visa-pre-application-process?hl=zh-CN) and [Australian Embassy China notice](https://china.embassy.gov.au/bjng/WHV2026-27EN.html) returned substantive text; direct ballot opening was also a shell.
- **Supported narrow meaning:** the indexed government material distinguishes passport-specific first-visa ballots for China, India and Vietnam; ballot registration is 18–30. It reports 2026–27 registration closed, with selection and visa application separate.
- **Limits/conflict:** a baseline `true` ballot check is not evidence that a person registered, was selected or can apply now. The CNY startup band and broad English category do not establish actual visa finances/accepted English evidence. Ballot age is not a full visa eligibility review.
- **Next:** obtain a readable current country-specific checklist and actual registration/invitation facts. Leave application availability unresolved pending fresh capture; preserve the distinction from `main:au-whv462`.

### 5. `student:nz-whv` — China Working Holiday Visa

- **Evidence:** body read, Immigration New Zealand [current China-specific page](https://www.immigration.govt.nz/visas/china-working-holiday-visa/); the old baseline URL did not open.
- **Supported narrow meaning:** PRC citizenship, residence/application in China, age 18–30, senior-secondary education, English, NZD 4,200 living funds, insurance and other criteria apply. No job offer is required. The page explicitly displayed **Closed** at this read; it describes 1,000 annual places, temporary work and employer/study limits.
- **Limits/conflict:** refusing manual work is a preference, not general visa ineligibility; a CNY cash band does not prove NZD funds. Nationality, location, prior New Zealand working holiday and reopening are not checked by the three native predicates. Do not merge this with the conflicting Main record.
- **Next:** keep the age assertion narrowly source-linked, but review all missing conditions and actual reopening before enabling application-oriented recommendations.

### 6. `student:ie-whv` — Irish Working Holiday Authorisation

- **Evidence:** **indexed primary**, Irish Immigration [working holidays](https://www.irishimmigration.ie/coming-to-work-in-ireland/what-are-my-options-for-working-in-ireland/coming-to-work-for-more-than-90-days/working-holidays-in-ireland/) and DFA [scheme directory](https://api.ireland.ie/en/dfa/visas-for-ireland/working-holiday-authorisation/). Direct opening of the baseline and immigration page failed.
- **Supported narrow meaning:** arrangements are reciprocal and nationality/territory-specific; the official indexed list includes Hong Kong and a separate Taiwan process, not Mainland China. Its 2027 Taiwan notice specifies a dated application process. It also distinguishes Canadian duration.
- **Limits/conflict:** the native age 18–30, broad English and cash checks can incorrectly suggest a Mainland Chinese user qualifies. One universal age, educational condition, quota or application period cannot represent every partner arrangement.
- **Next:** obtain the applicant's actual eligible passport and current responsible mission's scheme. Until then retain a restricted scheme directory, not a China-wide employment route; record direct-capture failure honestly.

### 7. `student:au-vet` — Australian vocational education

- **Evidence:** body read, government [VET/TAFE explanation](https://www.studyaustralia.gov.au/en/plan-your-studies/vocational-education-and-training) and [Student visa 500 overview](https://www.studyaustralia.gov.au/en/plan-your-move/your-guide-to-visas/student-visa-subclass-500). Home Affairs baseline visa URL was not used as a readable eligibility capture.
- **Supported narrow meaning:** VET describes education/training, not a guaranteed employment visa. Study requires an appropriate course/enrolment and the relevant student visa conditions; work rights are conditional rather than unlimited.
- **Limits/conflict:** the generic school-offer, annual CNY tuition band and study preference cannot establish course registration, visa eligibility or total costs. No individual CRICOS course, provider intake, language score or graduate-work entitlement was verified. Nationality and visa history may change documentation requirements.
- **Next:** select an actual registered course/provider, verify admission and current visa evidence separately, and keep subsequent skilled/graduate employment conditional. Do not classify willingness to study as a legal test.

### 8. `student:us-j1-itp` — BridgeUSA Intern and Trainee

- **Evidence:** **indexed primary**, US Department of State [Intern](https://j1visa.state.gov/programs/intern) and [Trainee](https://j1visa.state.gov/programs/trainee); direct opens of both trailing-slash and canonical paths failed.
- **Supported narrow meaning:** Intern concerns foreign post-secondary students or graduates within 12 months of program start. Trainee requires a foreign post-secondary degree/certificate plus at least one related year abroad, or five relevant years abroad. Training is not ordinary employment; sponsor/host and training safeguards matter.
- **Limits/conflict:** native Trainee checks merely test recent/alumni status and education above high school; they do not measure either experience alternative. `employer` or `sponsor` alone does not establish a designated sponsor, host and approved plan. A generic 18–40 rule was not established. Visa issuance/nationality restrictions were not comprehensively reviewed.
- **Next:** retain two explicit branches, capture designated-sponsor and plan evidence and correct experience modeling under a confirmed repair SPEC before approval.

### 9. `student:nl-aupair` — Netherlands au pair residence permit

- **Evidence:** body read, IND [current permit page](https://ind.nl/en/residence-permits/au-pair-and-exchange/residence-permit-au-pair), last update **13 October 2026**, and [recognized exchange sponsors](https://ind.nl/en/public-register-recognised-sponsors/public-register-exchange), indexed register update **1 December 2026**.
- **Supported narrow meaning:** application age **18–25**, recognized sponsor agency, qualifying host household, insurance and personal conditions apply. Light housekeeping has daily/weekly limits; outside employment is prohibited and the permit lasts at most one year. Nationality affects MVV/general requirements.
- **Conflict:** native age `18 <= age <= 30` admits unsupported ages 26–30. A school offer or mere absence of a host-family objection is not a recognized sponsor/host. Marital/children, previous residence and host safeguards are absent.
- **Next:** block promotion of the existing age predicate; confirm and implement the corrected model, sponsor validation and boundary tests before a genuine approval. Do not change immutable baseline bytes.

## Student: employment aggregates, stay aggregates and platforms

### 10. `student:ship-crew` — Seafarer employment aggregate

- **Evidence:** body read, PRC Ministry of Transport [2026 consolidated seagoing certification rules](https://xxgk.mot.gov.cn/jigou/fgs/202607/t20260715_4209687.html), public page dated **15 July 2026**; the instrument states effect on promulgation. Its scope is PRC seagoing competency certification, not all cruise hiring worldwide.
- **Supported narrow meaning:** relevant certification requires age/health/training/examination conditions; Article 11 states 18 (16 for specified trainees) and first application no older than 60. International-voyage certification adds professional-language requirements.
- **Conflict:** there is no verified universal 18–45 international-employment rule. A training/employer offer and acceptance of manual work do not establish certificates, medical fitness, lawful recruitment, flag-state compliance or transit/work permission.
- **Next:** preserve an employment-information aggregate. Choose a particular occupation, flag state, recruiter and contract before modeling qualification; do not label it a global visa or approve the current age cap.

### 11. `student:georgia-long-stay` — Georgian entry/residence aggregate

- **Evidence:** body read, [PRC Embassy treaty explanation](https://ge.china-embassy.gov.cn/eng/xwdt/202405/t20240527_11312569.htm), published 27 May 2024, agreement effective **28 May 2024**. Baseline GeoConsul deep link failed.
- **Supported narrow meaning:** the bilateral ordinary-passport waiver allows at most 30 days per stay and 90 in 180; residence, employment, study and other prior-approval activities require the appropriate permission. This supports that defined passport arrangement, not all nationalities or indefinite residence.
- **Limits/conflict:** native `legal status => true` has no evaluable eligibility input and is informational in the adapter. No 2026 work/residence procedure or current amendment was established by this older treaty explanation.
- **Next:** remain an entry/stay directory with verified limits and date qualification. Recheck current Georgian legislation and the actual purpose/passport; do not turn an informational placeholder into an approved eligibility condition.

### 12. `student:thailand-long-stay` — Thai stay-options aggregate

- **Evidence:** the baseline [Thai e-Visa portal](https://www.thaievisa.go.th/) redirected to maintenance. Body read of [Royal Thai Embassy Vienna notice](https://www.thaiembassy.at/en/coe.html) describes measures from **15 September 2026** and separately lists exemption, DTV and Non-ED Plus. The [Thai government DTV explainer](https://thailand.go.th/issue-focus-detail/3---destination-thailand-visa-dtv?hl=en) is dated **2 October 2024**, not a current all-purpose eligibility determination.
- **Supported narrow meaning:** these are different entry/stay categories; DTV and visa exemption are not interchangeable. The older DTV explanation has category-specific supporting evidence and funding requirements.
- **Limits/conflict:** nationality lists, applicable mission, current DTV criteria and permitted work were not fully verified. Native `true` category plus a CNY cash band cannot establish any particular visa or stay length.
- **Next:** retain a dated category directory; select one exact route and current mission evidence before modeling. Do not silently substitute DTV for the whole aggregate or treat tourism as local work permission.

### 13. `student:wwoof-global` — WWOOF organizer/platform

- **Evidence:** body read, [WWOOF organizer](https://wwoof.net/) and [official visa FAQ](https://help.wwoof.net/hc/en-us/articles/16654279384221-What-visa-do-I-need), FAQ indexed update **17 March 2026**.
- **Supported narrow meaning:** educational/cultural farm exchange with meals/accommodation is the organizer's service. WWOOF and hosts do not obtain visas or supply immigration sponsorship; destination law and individual plans must be checked separately.
- **Limits/conflict:** accepting farm tasks and host acceptance do not establish legal entry/work rights. Platform/national-organization age, insurance and host rules vary. The native `false` identity-verification placeholder is informational, not proof of legal ineligibility or completed review.
- **Next:** retain **platform, not visa** classification and explicit government-law handoff. Review the chosen national organization/host and actual lawful activity; do not publish a universal immigration match.

### 14. `student:helpx-workaway` — Two work-exchange platforms

- **Evidence:** body read, [HelpX](https://www.helpx.net/) (returned substantive home content alongside a script-error banner; FAQ opening failed) and [Workaway participation guidance](https://www.workaway.info/en/info/how-it-works/workawayer).
- **Supported narrow meaning:** hosts offer cultural exchanges/arrangements, not immigration authorization. Workaway specifies age 18 to register a profile and separately allows some accompanied family participation; it requires the correct visa and distinguishes paid business help. HelpX describes short-term host listings and typical food/accommodation exchange.
- **Limits/conflict:** these are separate organizers with separate terms; a single native no-manual-work preference cannot verify membership, host suitability, lawful volunteering or employment. The constant identity placeholder cannot clear immigration.
- **Next:** keep one clearly labeled aggregate or split only under a confirmed product change. Capture each platform's current terms and destination government rules; do not imply a common visa or a work permit supplied by membership.

## Hong Kong topical records (TTPS-A excluded)

Shared TTPS evidence below is body-read [Immigration Department TTPS](https://www.immd.gov.hk/eng/services/visas/TTPS.html), including its eligibility notes. The page excludes nationals of Afghanistan, Cuba and DPRK and contains additional overseas-PRC conditions and normal immigration requirements. Use the actual [aggregate university list](https://www.immd.gov.hk/pdf/aggregate_list.pdf), opened as a government PDF; no individual institution/award or effective-list edition was adjudicated here. A ranking shorthand is not list membership. No blanket nationality clearance is given.

### 15. `hk:ttps-b` — TTPS Category B

- **Supported narrow meaning:** recognized bachelor's-equivalent award from an eligible university and at least three years of qualifying post-graduation work in the preceding five years. Employment need not already be secured. B is not subject to C's quota.
- **Conflict/uncertainty:** baseline B facts incorrectly say a shared B/C quota. Native `hk`/`listed` degree location plus full-time answer is not individual list/award verification; the adapter already treats `hk` as uncertain. The QS100-only explanation is incomplete. Native work categories do not capture all official self-employment/timing details; general full-time-degree shorthand was not completely supported by this page.
- **Next:** correct quota/list descriptions and bind the actual award plus experience period. Leave unsupported checks unresolved; do not approve from location or rank alone.

### 16. `hk:ttps-c` — TTPS Category C

- **Supported narrow meaning:** eligible-university graduate within the preceding five years, less than three years' relevant work experience, and available annual first-come quota. The page excludes the specified non-local graduates of full-time locally accredited Hong Kong undergraduate programs from C.
- **Conflict/uncertainty:** the native C evaluator omits its graduation window; the adapter explicitly marks that check informational/not evaluated. A generic `hk` answer cannot establish either eligibility or the exclusion. The baseline note that C lacks a top-tier extension path is also unsupported by the page's TTPS-wide extension criteria. No numeric annual quota or live available-place count was verified.
- **Next:** model precise graduation/award/exclusion and work facts before promotion. Separate quota availability from a person's educational criteria. Common TTPS nationality/normal-requirement caveats above still apply.

### 17. `hk:iang` — Immigration Arrangements for Non-local Graduates

- **Evidence:** body read, [IANG eligibility](https://www.immd.gov.hk/eng/services/visas/IANG.html), including education definitions and nationality restrictions. No page-level commencement date established.
- **Supported narrow meaning:** qualifying non-local Hong Kong or defined jointly established GBA-campus graduates may apply. Recent means application **within six months of graduation**; those graduates need no job offer, while non-recent applicants need an appropriate offer. The page also defines qualifying full-time awards and specified QF5+/120-credit programs and restricts certain nationalities/institutions.
- **Conflict:** native `within1` treats up to one year as recent, and `studying` is grouped with graduates. A degree-location enum does not establish full-time accredited/authorized program, actual graduation or the defined GBA institution. The adapter exposes some study uncertainty but retains the coarse band.
- **Next:** correct graduation-date precision and award/program verification before release. Distinguish waiting for results/extension from already qualifying as a graduate; do not reject all postgraduate graduates merely because the questionnaire asks about undergraduate location.

### 18. `hk:asmtp` — Admission Scheme for Mainland Talents and Professionals

- **Evidence:** body read, [ASMTP English eligibility](https://www.immd.gov.hk/eng/services/visas/ASMTP.html), an official alternative to the baseline Traditional Chinese link.
- **Supported narrow meaning:** this ordinary professional scheme concerns Chinese Mainland residents, a genuine relevant job vacancy/confirmed offer, appropriate qualifications or evidenced experience, market remuneration and other immigration criteria. It is quota-free; the page distinguishes a separate age-limited/quota-controlled Technical Professionals stream and overseas-PRC GEP cases.
- **Conflict:** native eligibility tests only `hasOffer === yes`, omitting residence, vacancy, qualification, local-workforce and remuneration conditions. Its source note that an employer must submit and an individual cannot apply is not established by the eligibility text reviewed. Generalized “has offer” cannot approve a person worldwide.
- **Next:** retain ordinary versus technical-stream separation, bind relevant Mainland residence/job/qualification evidence, and verify current application/employer-document process. Do not import technical-stream age caps into the ordinary scheme.

## Product and engineering decision required

1. **Review all does not mean approve all.** Preserve all catalogue IDs, module distinctions and upstream material. Each record needs a reasoned human disposition: supported narrow scope, conflict requiring repair, missing/current-source evidence, aggregate, or non-visa platform. Do not mark the entire record current, complete or recommendable just because one source exists.
2. **Existing operational limits matter.** The inspected application has five source definitions mapping eight pathways. It has no Student source mappings. Bootstrap only accepts generation zero and two-to-five paths across two destinations. Current analysis publication cannot add a previously non-recommendable target. Existing typed executable overlays are limited to Main age/available-USD fields; they cannot fix the Student au-pair age or IANG graduation model by editing a citation.
3. **Proposed smallest next step:** confirm the separate `docs/spec/policy-coverage-expansion.md` before engineering an authenticated incremental coverage proposal. Add exact primary source mappings, per-condition semantic review and explicit blocked dispositions while preserving the existing active package. Predicate/model corrections require their own explicit scoped implementation and independent regression evidence; this report cannot turn them into data-only approvals.
4. **No automated legal inference from preferences.** Willingness to study/manual work, startup/tuition affordability bands and constant placeholder predicates are not government eligibility assertions. Label them correctly or revise their semantics under confirmed SPEC; do not attach official citations to make an inaccurate native meaning appear supported.

No business code, Git branch, original reference, rule registry, reviewer decision, cloud state or paid API was modified. Current scheme availability and applicant-specific eligibility remain for the responsible authority and the owner's actual evidence-bound review.

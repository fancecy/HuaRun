# Main catalogue policy review: Pacific and assigned destinations

Status: preliminary Product source review, **not human approval or publication**. Research date: 2026-12-05 (UTC+08:00). The country grouping is a work allocation; it includes the assigned UK/Ireland records.

## Scope and reproducibility

This report covers exactly the **44 Main records and 123 noninformational condition descriptors** whose `research_status` was `condition_evidence_outstanding` and whose ID country prefix was one of `jp/kr/sg/au/nz/us/ca/hk/uk/ie/th/my/ph` in [policy-review-register.json](policy-review-register.json). Register SHA-256 at extraction: `de283f7af4bcd7f44af6981f820f4e1c480d9f62d40414b1db25f5d144c3a773`.

The register identifies application commit `ee6e06df6a9ade25cb90c6f6dad21a5ad12cb93f`, immutable baseline commit `29ce96e5cbf0f702e697bf7381fd7d3244fd7194`, published release `policy-a69e93026584145f19830bc8ea767e` and package SHA-256 `6e2fdb5622842b470ac971cbccdb1ac62e108ca25041e0aff1a985d69781383a`. The two published targets remain `main:se-work` and `hk:ttps-a`; neither is reviewed or changed by this report. `main:hk-ttps` is a separate aggregate record.

The catalogue has 190 records and 473 noninformational descriptors; **473 is a condition count, not a pathway count**. This subset does not cover the separately assigned countries or duplicate the Student/HK specialist report. The shared register, frozen SPEC, native records, runtime, registry and production were not edited.

## Method and decision boundary

Actual web searches and direct opens were used against issuing authorities, primary legislation and government agencies. Each item names the section or document and the achieved retrieval level. “Body retrieved” means readable page/PDF text was available; “indexed primary” means official search-result text was recovered but the complete source was not. Both are research evidence, **not an application evidence snapshot or an authenticated review**. Failed captures need manual retrieval before any claim of complete validation. No date/hash of an uncreated policy snapshot, no policy review date and no human decision is invented. Source effective/version dates are stated only where observed; otherwise they remain unestablished. Retrieval does not prove that intake is open or that a rule has not since changed.

Native condition IDs, kinds, values and units below are copied from the register. A `soft` descriptor remains soft; this report does not relabel it as a hard admission gate. Numeric degree/language enums, broad skills, worldwide `hasOffer`, study country and USD cash approximations are not automatically legal equivalents. “Unsupported universal minimum” means the source does not establish that reading, not that no institution, employer or branch can impose it. An omitted condition is unknown, not satisfied. Technical age ceilings such as 99 are not official policy maxima without evidence, and no policy age factor becomes a product-wide user admission cap.

Every item is **pending an actual human decision**. Supported fragments do not make an entire record eligible or recommendable. Where the source meaning conflicts with the native evaluator, keep the target blocked/catalogue-only and route a scoped model/SPEC repair through the Coordinator. The approved [incremental coverage SPEC](../spec/policy-coverage-expansion.md) and its [approval record](../spec/policy-coverage-expansion-approval.md) allow software development; they do not approve these records. A future proposal must bind the active package/hash and generation, preserve prior coverage, carry source/condition evidence, pass backend validation and receive explicit authenticated human publication.

## Per-pathway findings

### 1. `main:hk-ttps` — Top Talent Pass Scheme

Retrieval: Body retrieved; aggregate-university list PDF also retrieved.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:hk-ttps/req.minDeg` | soft | `{"minimumDegree":3}` | — |
| `main:hk-ttps/req.ugRank` | hard | `100` | — |

Official evidence and locator: [ImmD TTPS — eligibility and categories](https://www.immd.gov.hk/eng/services/visas/TTPS.html); [official aggregate list](https://www.immd.gov.hk/pdf/aggregate_list.pdf).

Supported facts, limits and differences: The scheme has distinct A/B/C categories. A is an income route, not a universal bachelor's-plus-ranking route. B/C require the actual qualifying bachelor's award and the applicable work/graduation window. The aggregate list combines specified rankings and additional institutions; a generic undergraduate top-100 number does not prove listed-university eligibility. The native degree/rank pair therefore cannot represent the whole scheme.

Next action: Select the exact category; verify awarding institution, award, graduation/work window or qualifying income and territorial/nationality rules. Reuse no approval from the separately published hk:ttps-a. Resolve the rank-proxy semantic mismatch before a genuine proposal.

### 2. `main:hk-qmas` — QMAS

Retrieval: Body retrieved.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:hk-qmas/req.age` | hard | `[18,50]` | years |
| `main:hk-qmas/req.minDeg` | soft | `{"minimumDegree":3}` | — |
| `main:hk-qmas/req.minEng` | soft | `1` | — |

Official evidence and locator: [ImmD QMAS — prerequisites and selection mechanism](https://www.immd.gov.hk/eng/services/visas/quality_migrant_admission_scheme.html).

Supported facts, limits and differences: The prerequisite is age 18 or above, with resources and good character; normally a recognized first degree, with documented exceptional alternatives. Current selection uses General Points Test criteria or the achievement route and is discretionary. A 50-year ceiling is not the common admission prerequisite. The displayed prerequisite section does not establish a universal English-band minimum; the native age, degree and English predicates cannot be treated as the full selection test. The scheme excludes specified nationalities.

Next action: Bind age to the prerequisite, separate assessment factors from admission, inspect the selected assessment route and official guidance notes, and model resources/selection plus any language criterion with its actual alternatives. Do not silently narrow all applicants to age 50.

### 3. `main:kr-d10` — D-10 Job Seeking Visa

Retrieval: Indexed primary text only; direct consular-page retrieval failed.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:kr-d10/req.minDeg` | soft | `{"minimumDegree":3}` | — |
| `main:kr-d10/req.fundsUSD` | soft | `3000` | USD_available |

Official evidence and locator: [Korean Embassy in Malaysia — D-10 checklist, 16 April 2026](https://overseas.mofa.go.kr/my-en/brd/m_26576/view.do?page=1&seq=11); [government Study in Korea residence guidance](https://www.gks.go.kr/ko/life/residenceAndStayInfo.do).

Supported facts, limits and differences: The consular D-10 checklist is scheme-specific and the government study guidance discusses the job-seeking plan. Neither recovered extract establishes the exact native combination of degree level and USD 3,000 available cash, its measurement period, or applicable points/exemptions. This is a capture/qualification gap, not evidence that any graduate with that balance qualifies. Nationality, applying post and D-10 subtype remain unresolved.

Next action: Manually capture the current D-10-1 eligibility/points and financial-support checklist from the competent consular post or ISA; identify applicant residence/nationality and any graduate exemptions. Keep both native predicates unverified pending that evidence.

### 4. `main:jp-tokutei-katsudo` — Designated Activities for Job Hunting

Retrieval: JASSO body retrieved; ISA explanatory material available as indexed primary text.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:jp-tokutei-katsudo/req.minDeg` | soft | `{"minimumDegree":2}` | — |
| `main:jp-tokutei-katsudo/req.studyIn` | soft | `"jp"` | — |

Official evidence and locator: [JASSO Study in Japan — continuing job hunting](https://www.studyinjapan.go.jp/en/work-in-japan/employment/); [ISA application Q&A](https://www.moj.go.jp/isa/applications/guide/kanri_qa.html).

Supported facts, limits and differences: The graduate job-hunting route concerns qualifying graduates continuing job hunting after Student status, with institutional support/recommendation and the relevant Japanese qualification. Six-month permission with a possible renewal is described; it is not an unlimited graduate work authorization. Native degree level and merely having studied in Japan omit completed qualifying graduation, previous status and recommendation. Not every vocational or other college record fits.

Next action: Fix the record to the continued-job-hunting subtype; capture the ISA checklist in full and establish institution/course, completed award, Student history, recommendation and timing before deciding the two predicates.

### 5. `main:sg-ltvp` — Long Term Visit Pass for graduates

Retrieval: Body retrieved.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:sg-ltvp/req.minDeg` | soft | `{"minimumDegree":3}` | — |
| `main:sg-ltvp/req.minEng` | soft | `2` | — |
| `main:sg-ltvp/req.studyIn` | soft | `"sg"` | — |

Official evidence and locator: [ICA — graduate from an Institute of Higher Learning seeking employment](https://www.ica.gov.sg/reside/LTVP/apply/graduate-from-an-institute-of-higher-learning-seeking-employment-in-singapore).

Supported facts, limits and differences: ICA identifies graduates of the listed Institutes of Higher Learning seeking employment. Country-of-study alone does not establish an approved institution or completed qualification. The recovered eligibility section does not make the baseline generic English level or degree number a standalone universal pass test. This graduate LTVP is not an employment-pass approval and does not itself justify a work entitlement.

Next action: Check the linked approved-IHL list and actual completed award, Student's Pass/residence context and application documents. Retain the study-country assertion only at its literal narrow meaning; do not infer graduation, English proof or right to work from it.

### 6. `main:ca-ee` — Express Entry

Retrieval: Body retrieved.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:ca-ee/req.age` | hard | `[18,45]` | years |
| `main:ca-ee/req.minDeg` | soft | `{"minimumDegree":3}` | — |
| `main:ca-ee/req.minEng` | soft | `3` | — |
| `main:ca-ee/req.workExp` | soft | `1` | years |
| `main:ca-ee/req.skills` | soft | `["tech","engineering","healthcare","trades","science"]` | — |

Official evidence and locator: [IRCC — Federal Skilled Worker minimum requirements](https://www.canada.ca/en/immigration-refugees-citizenship/services/immigrate-canada/express-entry/who-can-apply/federal-skilled-workers.html).

Supported facts, limits and differences: Express Entry is a system covering several programmes. For the FSW branch, the source specifies continuous qualifying paid TEER 0–3 work, approved English or French testing at CLB/NCLC 7 in all four abilities, and recognized education/ECA; secondary education can qualify. One year has detailed hours, recency and duties rules. Age earns selection/ranking points rather than creating a universal 45-year admission cap. Broad skill labels do not establish an eligible occupation.

Next action: Choose an EE programme rather than approve the aggregate. Model its work, language-test, education/ECA, selection points, settlement-funds exceptions and invitation stages; audit each of the six native predicates against that branch.

### 7. `main:ca-ee-french` — Express Entry — French-language proficiency category

Retrieval: Body retrieved.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:ca-ee-french/req.age` | hard | `[18,45]` | years |
| `main:ca-ee-french/req.minDeg` | soft | `{"minimumDegree":3}` | — |
| `main:ca-ee-french/req.minFrench` | soft | `3` | — |
| `main:ca-ee-french/req.workExp` | soft | `1` | years |

Official evidence and locator: [IRCC — French-language category eligibility](https://www.canada.ca/en/immigration-refugees-citizenship/services/immigrate-canada/express-entry/rounds-invitations/category-based-selection.html).

Supported facts, limits and differences: The French-language category requires French test results of at least NCLC 7 in each of four abilities, eligibility under an Express Entry programme and the round's instructions. Category selection is not an independent residence programme or automatic invitation. The native degree minimum, 18–45 range and one-year work minimum are not established as universal French-category requirements by this section; a generic French band is not certified test equivalence.

Next action: Pair the category with the actual EE programme and current round; collect approved tests and programme-specific evidence. Separate category eligibility, CRS ranking and invitation. Do not use the age ceiling as a product admission restriction.

### 8. `main:au-skilled` — Skilled Migration

Retrieval: Indexed primary condition text; full current subclass body not captured.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:au-skilled/req.age` | hard | `[18,44]` | years |
| `main:au-skilled/req.minDeg` | soft | `{"minimumDegree":3}` | — |
| `main:au-skilled/req.minEng` | soft | `3` | — |
| `main:au-skilled/req.workExp` | soft | `3` | years |
| `main:au-skilled/req.skills` | soft | `["tech","engineering","healthcare","trades","science","education"]` | — |

Official evidence and locator: [Home Affairs — SkillSelect expression of interest](https://immi.homeaffairs.gov.au/visas/working-in-australia/skillselect/expression-of-interest); [189 points table](https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/skilled-independent-189/points-table).

Supported facts, limits and differences: SkillSelect covers multiple subclasses. The official EOI material distinguishes minimum points from an invitation and requires occupation/skills assessment and English evidence for the relevant route. Points for age, education and experience are not all universal minimum qualifications; a native three-year experience or bachelor's minimum cannot be inferred merely from the points table. Broad skill categories are not the official occupation list. The under-45 invitation rule must be tied to a specific subclass.

Next action: Select 189, 190 or 491 and capture its live eligibility plus points and occupation/assessment documents. Check age at the legally relevant date, formal English standard, invitation and nomination conditions; leave the aggregate unapproved.

### 9. `main:nz-smc` — Skilled Migrant Category

Retrieval: Body retrieved.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:nz-smc/req.age` | hard | `[18,55]` | years |
| `main:nz-smc/req.minDeg` | soft | `{"minimumDegree":3}` | — |
| `main:nz-smc/req.minEng` | soft | `3` | — |
| `main:nz-smc/req.workExp` | soft | `3` | years |
| `main:nz-smc/req.jobOffer` | soft | `true` | — |
| `main:nz-smc/req.skills` | soft | `["tech","engineering","healthcare","trades","science","education"]` | — |

Official evidence and locator: [INZ — Skilled Migrant Category Resident Visa, eligibility pathways](https://www.immigration.govt.nz/visas/skilled-migrant-category-resident-visa/).

Supported facts, limits and differences: The current page specifies age 55 or younger, qualifying skilled employment with an accredited employer, English and an invitation process. It offers distinct qualification/income/registration points and skilled-experience/trades pathways with different New Zealand experience requirements. Bachelor's-plus-three-years is not a universal route; a bare job-offer Boolean and broad skills do not establish pay, occupation, employer or pathway eligibility. The native lower age of 18 is not separately verified here.

Next action: Choose the current SMC pathway; capture its occupation, remuneration, qualification/registration and NZ-experience rules and actual job terms. Verify age at the required event and formal language proof. Keep unknown branch information unknown.

### 10. `main:jp-gijinkoku` — Engineer / Specialist in Humanities / International Services

Retrieval: Indexed primary ISA and JETRO text; direct ISA body not recovered.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:jp-gijinkoku/req.minDeg` | soft | `{"minimumDegree":2}` | — |
| `main:jp-gijinkoku/req.jobOffer` | soft | `true` | — |

Official evidence and locator: [ISA — Engineer/Specialist in Humanities/International Services](https://www.moj.go.jp/isa/applications/status/gijinkoku); [JETRO — working status requirements, section 2.4](https://www.jetro.go.jp/en/invest/setting_up/section2/page4.html).

Supported facts, limits and differences: Relevant education, qualifying vocational study or specified experience/IT exceptions are alternative routes, not any generic college award. The work must fall within the status, with a contract with a Japanese organization and applicable remuneration conditions. A native degree threshold and worldwide job-offer flag do not establish duties/education relation, the experience alternative or employer/contract requirements. The international-services branch also needs its own conditions.

Next action: Capture the current ISA subsection for the intended activity, select its education/experience branch, and verify duties, qualification, contract and remuneration. Do not discard experience-qualified applicants through a universal degree predicate.

### 11. `main:jp-ssw` — Specified Skilled Worker

Retrieval: SSW support body retrieved; age requirement corroborated by indexed ISA primary guidance.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:jp-ssw/req.age` | hard | `[18,99]` | years |
| `main:jp-ssw/req.otherLang` | soft | `{"code":"ja","label":"日语 N4 / JFT-Basic"}` | — |
| `main:jp-ssw/req.jobOffer` | soft | `true` | — |
| `main:jp-ssw/req.skills` | soft | `["trades","healthcare","engineering"]` | — |

Official evidence and locator: [ISA SSW — tests and obtaining status](https://www.ssw.go.jp/en/about/sswv/); [ISA SSW FAQ](https://www.ssw.go.jp/en/faq/); [ISA standards, age section](https://www.moj.go.jp/isa/content/930004452.pdf#page=39).

Supported facts, limits and differences: Age 18 or above has primary support; no official 99 maximum was established. SSW(i) normally needs the field skills examination and JLPT N4/JFT-Basic or a qualifying training exemption; nursing care has an additional Japanese test. Language self-report is not a test result. An accepting-company contract and field-specific eligibility are required. The three broad native skill labels neither identify a permitted field nor prove examination/support compliance.

Next action: Choose SSW(i) or (ii), field and current intake; capture the current field rules and any test exemption, company contract and support plan. Verify nationality procedures. Do not generalize one field's Japanese level to all fields or both status types.

### 12. `main:jp-hsp` — Highly Skilled Professional

Retrieval: Indexed primary ISA text; full current points-table body not captured.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:jp-hsp/req.minDeg` | soft | `{"minimumDegree":3}` | — |
| `main:jp-hsp/req.workExp` | soft | `1` | years |
| `main:jp-hsp/req.jobOffer` | soft | `true` | — |

Official evidence and locator: [ISA — highly skilled professional points system](https://www.moj.go.jp/isa/applications/status/designatedactivities02_00004.html).

Supported facts, limits and differences: The HSP system uses activity-specific points, ordinarily a 70-point threshold, rather than a universal bachelor's degree plus one year's work. Education, experience, remuneration and age contribute differently by category. The native job-offer flag omits actual qualifying activity/employer and compensation; a generic experience minimum is not itself proof of the required points. No complete individual points calculation or current category conditions were verified.

Next action: Capture the current HSP(i) activity-specific requirements and official points table; establish award, career, salary, age and bonuses at the proper date. Calculate with evidence and preserve alternative qualification paths instead of approving the three-field shortcut.

### 13. `main:uk-skilled` — Skilled Worker visa

Retrieval: Body retrieved.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:uk-skilled/req.minDeg` | soft | `{"minimumDegree":3}` | — |
| `main:uk-skilled/req.minEng` | soft | `2` | — |
| `main:uk-skilled/req.jobOffer` | soft | `true` | — |

Official evidence and locator: [GOV.UK — Skilled Worker eligibility](https://www.gov.uk/skilled-worker-visa); [English proof and transitional rules](https://www.gov.uk/skilled-worker-visa/knowledge-of-english).

Supported facts, limits and differences: The route requires a confirmed eligible job with an approved sponsor, Certificate of Sponsorship and applicable salary/occupation conditions. The job's skill level is not a universal personal bachelor's requirement. The English page currently specifies B2 in all four abilities for the relevant new applications, with B1 transitional cases for qualifying earlier permissions and recognized proof/exemptions. The native English number and bare offer do not encode those distinctions.

Next action: Verify sponsor, CoS, occupation, pay and applicant's application/permission history, then map actual formal English evidence and exemptions. Do not turn the degree heuristic into a route-wide legal prerequisite.

### 14. `main:uk-globaltalent` — Global Talent visa

Retrieval: Overview body retrieved; current Immigration Rules also returned as indexed primary text.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:uk-globaltalent/req.minDeg` | soft | `{"minimumDegree":3}` | — |
| `main:uk-globaltalent/req.minEng` | soft | `2` | — |
| `main:uk-globaltalent/req.skills` | soft | `["tech","science","arts","engineering"]` | — |

Official evidence and locator: [GOV.UK — Global Talent](https://www.gov.uk/global-talent); [Immigration Rules Appendix Global Talent](https://www.gov.uk/guidance/immigration-rules/immigration-rules-appendix-global-talent).

Supported facts, limits and differences: The route is for adults with exceptional talent/promise in specified fields, normally evidenced by endorsement or a listed prestigious prize. Generic degree and skill labels do not prove this standard. The Rules distinguish initial permission from later settlement language requirements; an undifferentiated English minimum must not be copied between those stages. The current native degree/English/skills combination omits the decisive endorsement/prize route.

Next action: Select field and endorsement/prize basis; capture the current corresponding evidence rules and distinguish entry from settlement. Review the broad skill categories and unsupported universal degree/language assumptions before a proposal.

### 15. `main:sg-ep` — Employment Pass

Retrieval: Body retrieved.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:sg-ep/req.minDeg` | soft | `{"minimumDegree":3}` | — |
| `main:sg-ep/req.minEng` | soft | `2` | — |
| `main:sg-ep/req.jobOffer` | soft | `true` | — |

Official evidence and locator: [MOM — Employment Pass eligibility, qualifying salary and COMPASS](https://www.mom.gov.sg/passes-and-permits/employment-pass/eligibility).

Supported facts, limits and differences: EP combines an age/sector-sensitive qualifying salary with COMPASS unless exempt. Qualification points do not make a degree a universal pass prerequisite. A job offer alone does not encode salary, employer conditions or COMPASS; the recovered eligibility section does not establish the baseline generic English band as an independent universal test. The page also distinguishes application/renewal dates and announced future salary thresholds.

Next action: Record application date, sector, salary, age, employer and applicable COMPASS/exemption evidence. Treat degree only within its actual qualification criterion and verify any language statement separately. Do not collapse COMPASS into three native profile fields.

### 16. `main:sg-onepass` — Overseas Networks & Expertise Pass

Retrieval: Body retrieved.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:sg-onepass/req.minDeg` | soft | `{"minimumDegree":3}` | — |
| `main:sg-onepass/req.minEng` | soft | `3` | — |
| `main:sg-onepass/req.workExp` | soft | `5` | years |

Official evidence and locator: [MOM — ONE Pass eligibility](https://www.mom.gov.sg/passes-and-permits/overseas-networks-expertise-pass/eligibility).

Supported facts, limits and differences: The salary route specifies S$30,000 fixed monthly pay and qualifying employment/company history or prospective employment; an outstanding-achievements route is separate. The five-year requirement found in a specialist branch cannot be generalized to all applicants. The generic degree, English and five-year work fields omit the route's actual income, company or achievement evidence and do not establish eligibility.

Next action: Select salary, achievement or the specifically applicable specialist branch, including its effective application date; capture company/history and qualifying remuneration or achievement evidence. Do not approve a universal five-year/degree/English shortcut.

### 17. `main:us-h1b` — H-1B

Retrieval: Indexed primary DOS Foreign Affairs Manual text; direct USCIS and FAM body retrieval failed.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:us-h1b/req.minDeg` | soft | `{"minimumDegree":3}` | — |
| `main:us-h1b/req.minEng` | soft | `3` | — |
| `main:us-h1b/req.jobOffer` | soft | `true` | — |

Official evidence and locator: [DOS 9 FAM 402.10 — temporary workers and H-1B specialty occupations](https://fam.state.gov/fam/09FAM/09FAM040210.html).

Supported facts, limits and differences: The recovered official material ties H-1B to specialty-occupation work and the related specific specialty degree or accepted equivalent, with petition/employer requirements. Any bachelor's plus a generic offer is insufficient. A universal English-band minimum was not established by the recovered text. Petition approval, labor-condition requirements, cap/exemption and visa-admissibility stages were not fully captured.

Next action: Obtain the current USCIS eligibility and petition/LCA evidence for the exact employer and role; verify specialty/degree equivalence and cap branch. Keep current capture limits explicit rather than approve three generic predicates.

### 18. `main:us-niw` — EB-2 National Interest Waiver

Retrieval: DOS body retrieved; USCIS policy update returned as indexed primary text.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:us-niw/req.minDeg` | soft | `{"minimumDegree":4}` | — |
| `main:us-niw/req.minEng` | soft | `3` | — |
| `main:us-niw/req.skills` | soft | `["science","tech","engineering","healthcare"]` | — |

Official evidence and locator: [DOS — employment second preference, NIW](https://travel.state.gov/content/travel/en/us-visas/immigrate/employment-based-immigrant-visas.html); [USCIS NIW policy update, 15 January 2025](https://www.uscis.gov/sites/default/files/document/policy-manual-updates/20250115-Employment-BasedNationalInterestWaivers.pdf).

Supported facts, limits and differences: EB-2 includes advanced-degree/equivalent and exceptional-ability alternatives; NIW separately requires the national-interest showing and can waive job offer/labor certification. Native master's level, English band and broad STEM labels neither cover the alternatives nor prove the NIW factors. A profession label is not evidence that the proposed endeavor or waiver meets the legal standard.

Next action: Capture the current policy-manual criteria, select the underlying EB-2 branch and document the proposed endeavor and NIW factors. Do not classify all master's STEM holders as qualified or exclude documented exceptional-ability alternatives.

### 19. `main:us-o1` — O-1A / O-1B

Retrieval: Indexed primary DOS FAM text; direct current FAM/USCIS body capture failed.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:us-o1/req.minDeg` | soft | `{"minimumDegree":3}` | — |
| `main:us-o1/req.minEng` | soft | `3` | — |
| `main:us-o1/req.workExp` | soft | `3` | years |

Official evidence and locator: [DOS 9 FAM 402.13 — O extraordinary ability/achievement](https://fam.state.gov/fam/09FAM/09FAM040213.html).

Supported facts, limits and differences: O classification depends on extraordinary ability or the relevant motion-picture/television achievement standard and an approved employer/agent petition. The native bachelor's degree, English band and three generic work years do not establish the acclaim/evidence standard. Three years in another employment category must not be imported as an O-1 rule. The intended O-1A/O-1B branch remains unspecified.

Next action: Select the actual branch and capture the current evidentiary, petition, contract/itinerary and consultation requirements from USCIS/DOS. Leave the generic experience, degree and English thresholds unsupported as universal substitutes.

### 20. `main:uk-graduate` — Graduate Route

Retrieval: Body retrieved.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:uk-graduate/req.minDeg` | soft | `{"minimumDegree":3}` | — |
| `main:uk-graduate/req.minEng` | soft | `3` | — |
| `main:uk-graduate/req.studyIn` | soft | `"uk"` | — |

Official evidence and locator: [GOV.UK — Graduate visa](https://www.gov.uk/graduate-visa); [eligible course and completion](https://www.gov.uk/graduate-visa/course-you-studied).

Supported facts, limits and differences: The route requires presence in the UK with qualifying Student/Tier 4 permission, successful completion of an eligible course, provider notification and timely application. The course list includes specified professional qualifications, so a generic degree threshold is not the full rule. Merely studying in the UK is insufficient, and a new generic English-band test was not established here. Duration changes depend on application date, distinct from eligibility.

Next action: Verify current permission, course/provider, award completion, required UK study time and application date. Preserve professional-course alternatives; do not infer completed eligibility or language proof from country-of-study.

### 21. `main:ca-pgwp` — Post-Graduation Work Permit

Retrieval: Body retrieved.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:ca-pgwp/req.minDeg` | soft | `{"minimumDegree":2}` | — |
| `main:ca-pgwp/req.minEng` | soft | `2` | — |
| `main:ca-pgwp/req.studyIn` | soft | `"ca"` | — |

Official evidence and locator: [IRCC — PGWP eligibility, language and field-of-study branches](https://www.canada.ca/en/immigration-refugees-citizenship/services/study-canada/work/after-graduation/eligibility.html).

Supported facts, limits and differences: Eligibility depends on an eligible institution/programme, completion, study status and the application window. Language requirements differ by credential/programme, with CLB/NCLC 7 and 5 branches and exceptions; field-of-study requirements also depend on programme and study-permit application date. The native education/English/country trio does not capture those branches or prove a qualifying Canadian programme. Non-degree programmes are not automatically excluded.

Next action: Capture the exact credential, DLI/programme eligibility, dates, status and formal language test; check applicable field-of-study and exemptions. Map the real branch before judging the three native conditions.

### 22. `main:nz-psw` — Post Study Work Visa

Retrieval: Body retrieved.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:nz-psw/req.minDeg` | soft | `{"minimumDegree":3}` | — |
| `main:nz-psw/req.minEng` | soft | `2` | — |
| `main:nz-psw/req.studyIn` | soft | `"nz"` | — |

Official evidence and locator: [INZ — Post Study Work Visa, qualifications and funds](https://www.immigration.govt.nz/visas/post-study-work-visa/).

Supported facts, limits and differences: The source distinguishes qualifying degrees and eligible non-degree/other qualification branches, required New Zealand study, completion/application deadlines and NZD 5,000 support. Degree-only plus study-country does not establish an eligible qualification or timing. An independent generic English-band minimum was not established from this route page. Eligible non-degree applicants must not be removed by assuming every route requires the native degree threshold.

Next action: Choose the actual qualification branch, capture its current qualification list and study-duration rules, and verify completion, deadline and funds. Do not borrow English rules from student admission as a universal PSW legal condition.

### 23. `main:ie-graduate` — Third Level Graduate Programme

Retrieval: Indexed primary text only; direct ISD page retrieval failed.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:ie-graduate/req.minDeg` | soft | `{"minimumDegree":3}` | — |
| `main:ie-graduate/req.minEng` | soft | `3` | — |
| `main:ie-graduate/req.studyIn` | soft | `"ie"` | — |

Official evidence and locator: [Irish ISD — Third Level Graduate Programme](https://www.irishimmigration.ie/my-situation-has-changed-since-i-arrived-in-ireland/third-level-graduate-programme/).

Supported facts, limits and differences: The recovered programme text concerns qualifying non-EEA graduates with a recognized Irish level 8/9 award, lawful Student/Stamp 2 context and application within six months of award notification, with residence limits. A generic Irish study-country and degree value omit actual award recognition, current permission and timing. A separate generic English-band requirement was not established as a programme-wide prerequisite.

Next action: Capture the current full programme page and recognized awarding-body list; verify applicant nationality, award, notification date, Stamp 2 and prior residence. Keep institutional language admission distinct from immigration extension eligibility.

### 24. `main:hk-iang` — IANG

Retrieval: Body retrieved.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:hk-iang/req.minDeg` | soft | `{"minimumDegree":3}` | — |
| `main:hk-iang/req.studyIn` | soft | `"hk"` | — |

Official evidence and locator: [ImmD — IANG, eligible graduates and recent/non-recent branches](https://www.immd.gov.hk/eng/services/visas/IANG.html).

Supported facts, limits and differences: IANG covers qualifying non-local graduates of specified Hong Kong awards and defined GBA-campus arrangements. The current page includes specified QF5+ programmes as well as degrees. Recent graduates apply within six months after graduation; non-recent applicants need the qualifying employment branch. Native degree level and having studied in Hong Kong omit qualifying award, graduation, timing and job conditions and can exclude a valid non-degree route.

Next action: Identify the eligible award/institution/campus and recent/non-recent branch, capture its current checklist and verify nationality/status restrictions. Do not transfer a generic HK study record into a completed IANG qualification.

### 25. `main:ie-language` — English Language Student / Stamp 2

Retrieval: Indexed primary ISD text; full current course/finance pages not captured.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:ie-language/req.age` | hard | `[18,99]` | years |
| `main:ie-language/req.minDeg` | soft | `{"minimumDegree":1}` | — |
| `main:ie-language/req.fundsUSD` | soft | `9000` | USD_available |

Official evidence and locator: [ISD — language/third-level study options](https://www.irishimmigration.ie/coming-to-study-in-ireland/what-are-my-study-options/a-third-level-course-or-a-language-course/); [ISD — student finance update](https://www.irishimmigration.ie/reminder-on-student-finance-requirements-from-30-june-2025/); [ISD — registration documents](https://www.irishimmigration.ie/registering-your-immigration-permission/how-to-register-your-immigration-permission-for-the-first-time/required-documents/).

Supported facts, limits and differences: Approved language-programme and study-duration requirements matter, including the qualifying programme list/transition. Current official finance text differentiates €10,000 for longer study from €833/month or €6,665 for up to eight months, with visa versus registration proof stages. USD 9,000 is not the legal currency/period rule. The native high-school minimum and 18–99 range were not established as universal immigration conditions.

Next action: Capture the currently approved course/provider, duration and applicable programme-list regime, nationality/visa branch, tuition and financial-proof instructions. Verify any course age/education admissions separately; do not present a USD cash estimate as the official threshold.

### 26. `main:jp-language-school` — Japanese Language School

Retrieval: JASSO official education guidance body retrieved; current ISA school-specific immigration finance conditions not captured.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:jp-language-school/req.age` | hard | `[18,99]` | years |
| `main:jp-language-school/req.minDeg` | soft | `{"minimumDegree":1}` | — |
| `main:jp-language-school/req.fundsUSD` | soft | `28000` | USD_available |

Official evidence and locator: [JASSO — Japanese language institutions](https://www.studyinjapan.go.jp/en/planning/learn-about-schools/japanese-language-schools/).

Supported facts, limits and differences: The official guidance distinguishes designated institutions/courses and schooling backgrounds for the intended further-study path. It does not establish one USD 28,000 available-cash threshold or a universal 18–99 immigration age interval. Institutional admission, completion of prior education and immigration expense-support proof are different questions. A generic high-school value cannot substitute for the actual institution/course and sponsor evidence.

Next action: Choose the designated school and Student-status course; obtain its current admissions and ISA/consular financial-support checklist for the applicant. Record exact currency, period and supporter/tuition basis; leave the numeric baseline approximation unapproved.

### 27. `main:th-dtv` — Destination Thailand Visa

Retrieval: Official government explanation retrieved/indexed; current applying-post DTV condition capture remains incomplete.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:th-dtv/req.fundsUSD` | soft | `14000` | USD_available |

Official evidence and locator: [Thailand government — DTV explanation, 2 October 2024](https://thailand.go.th/issue-focus-detail/3---destination-thailand-visa-dtv?hl=en); [Thai Embassy Vienna — current visa notices](https://www.thaiembassy.at/en/coe.html).

Supported facts, limits and differences: The government DTV explanation specifies financial evidence in THB 500,000 and distinguishes qualifying DTV activities; it does not define a universal USD 14,000 available-cash test. The current embassy notice contains additional material not fully extracted, and a historic national explanation is not proof of today's document/holding-period requirements at every post. Nationality, legal residence, DTV purpose and family basis remain unresolved.

Next action: Use the competent applying embassy/e-Visa DTV category to capture the current activity and finance checklist, including account-holder, statement history and family rules. Do not rely on exchange-rate approximation or claim current intake/document completeness from the 2024 page alone.

### 28. `main:my-derantau` — DE Rantau Nomad Pass

Retrieval: Current linked MDEC FAQ PDF body retrieved: version 11.0, dated 1 November 2026.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:my-derantau/req.skills` | soft | `["tech","business","arts"]` | — |
| `main:my-derantau/req.income` | soft | `{"mode":"remote","minMonthlyUSD":2000,"foreignSource":true}` | USD_monthly_native_band |

Official evidence and locator: [MDEC DE Rantau FAQ v11, Section A Q3/Q7/Q8 and required documents](https://www.mdec.my/api/media/file/DE-Rantau_Pass_FAQ_Version-11_%2029102026.pdf); [current programme page](https://www.mdec.my/md-programmes/digital-nomad-pass).

Supported facts, limits and differences: FAQ v11 sets annual income by actual occupation: technology USD 36,000 and non-technology USD 60,000, not the native USD 2,000 monthly default. It distinguishes remote-employment/freelance evidence and eligible work; broad business/arts labels are insufficient. Main applicants must be over 18; Israeli citizens are excluded. The summary and document text use potentially different boundary wording, so equality must not be guessed. Foreign-source income alone does not prove qualifying contracts.

Next action: Capture the applicable occupation and contract branch, current annual income evidence and exact inclusion boundary, age/nationality and contract history. Mark older USD 24,000-per-year assumptions as outdated for this observed FAQ; retain evidence version/date without editing upstream records.

### 29. `main:nz-seasonal` — Seasonal Work Visas

Retrieval: Body retrieved for the RSE route; the aggregate title does not select all seasonal visas.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:nz-seasonal/req.age` | hard | `[18,99]` | years |
| `main:nz-seasonal/req.jobOffer` | soft | `true` | — |
| `main:nz-seasonal/req.skills` | soft | `["trades","none"]` | — |

Official evidence and locator: [INZ — Recognised Seasonal Employer Limited Visa](https://www.immigration.govt.nz/visas/recognised-seasonal-employer-limited-visa/).

Supported facts, limits and differences: RSE requires age 18+, a qualifying seasonal contract with an approved RSE employer and normally nationality of specified Pacific countries unless INZ agrees an exception. It is not any trades/no-skills offer for any nationality. The native 99 ceiling was not established, and the offer/skills fields omit sector, employer, nationality and temporary-work restrictions. Other seasonal visas cannot inherit RSE evidence automatically.

Next action: Decide which seasonal visa this record actually represents. For RSE capture employer, contract, nationality/exception and sector; for another scheme obtain its separate source and predicates. Keep the aggregate catalogue-only until scope is unambiguous.

### 30. `main:uk-innovator` — Innovator Founder visa

Retrieval: Body retrieved.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:uk-innovator/req.minEng` | soft | `2` | — |
| `main:uk-innovator/req.fundsUSD` | soft | `30000` | USD_available |

Official evidence and locator: [GOV.UK — Innovator Founder eligibility](https://www.gov.uk/innovator-founder-visa/eligibility); [English requirement](https://www.gov.uk/innovator-founder-visa/knowledge-of-english).

Supported facts, limits and differences: The route requires an endorsed innovative, viable and scalable business, age 18+, and applicable personal-maintenance evidence, normally £1,270 held for 28 days. Business funding is distinct from maintenance. The native USD 30,000 cash amount is not this legal threshold or proof of endorsement. The current English requirement is B2 with specified proof/exemptions; a generic band requires a justified mapping.

Next action: Verify endorsement, business proposition/funding and maintenance exception/holding period; map actual English evidence. Separate personal living funds from enterprise capital and remove no condition by silent conversion.

### 31. `main:jp-business` — Business Manager Visa

Retrieval: Indexed primary ISA amendment, Q&A and official document text; direct full ISA capture failed.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:jp-business/req.minDeg` | soft | `{"minimumDegree":4}` | — |
| `main:jp-business/req.otherLang` | soft | `{"code":"ja","label":"日语 N2"}` | — |
| `main:jp-business/req.fundsUSD` | soft | `200000` | USD_available |

Official evidence and locator: [ISA — Business Manager amendments, effective 16 October 2025](https://www.moj.go.jp/isa/applications/resources/10_00237.html); [official amendment explanation](https://www.moj.go.jp/isa/content/001448070.pdf); [current document checklist](https://www.moj.go.jp/isa/applications/status/businessmanager).

Supported facts, limits and differences: The amended criteria include JPY 30 million business scale/capital, a qualifying full-time employee and premises. Relevant postgraduate qualification or three years of qualifying management experience are alternatives; the native degree-only test omits that alternative. Required Japanese B2 can be evidenced through the applicant or a qualifying employee, so an applicant-only N2 proxy changes meaning. USD 200,000 available cash is neither the legal currency nor proof of invested business scale. Transitional residents require separate date handling.

Next action: Capture the current complete criteria and applicant/renewal transition; verify business plan, qualifying employee, invested scale, office and chosen experience/education/language branches. Block semantic promotion until these alternatives and units are represented faithfully.

### 32. `main:us-eb5` — EB-5 Immigrant Investor Program

Retrieval: Indexed primary statutory text; direct current USCIS body capture failed.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:us-eb5/req.fundsUSD` | soft | `800000` | USD_available |

Official evidence and locator: [U.S. Code 8 USC 1153(b)(5) — investment amounts and jobs](https://uscode.house.gov/us/usc/119-136/t8/s1153/).

Supported facts, limits and differences: The statute distinguishes USD 1,050,000 general investment from USD 800,000 for qualifying targeted-employment-area/infrastructure cases, with statutory adjustment dates. The amount concerns a qualifying investment, not ordinary available cash; job creation and lawful-source/at-risk requirements also matter. The native USD 800,000 field therefore cannot serve as a universal EB-5 minimum or a sufficient eligibility test.

Next action: Capture current USCIS implementation and statutory effective amounts for the planned filing date; identify TEA/infrastructure status, actual qualifying investment, source/path of funds and jobs. Check visa availability separately. No finding here validates an individual project or investment.

### 33. `main:ie-step` — Start-up Entrepreneur Programme

Retrieval: Indexed primary ISD programme text; direct full page retrieval failed.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:ie-step/req.minEng` | soft | `3` | — |
| `main:ie-step/req.fundsUSD` | soft | `54000` | USD_available |

Official evidence and locator: [ISD — Start-up Entrepreneur Programme](https://www.irishimmigration.ie/coming-to-work-in-ireland/what-are-my-options-for-working-in-ireland/coming-to-work-for-more-than-90-days/start-up-entrepreneur-programme-step/).

Supported facts, limits and differences: The official programme specifies €50,000 funding, its provenance and an innovative business proposal, with good-character and programme restrictions. A USD 54,000 cash approximation is not the legal euro funding rule or evidence of an acceptable enterprise. The recovered text does not establish the native generic English-band minimum. The page excludes new applications from Russian and Belarusian citizens, a restriction missing from the native pair.

Next action: Capture the complete current STEP guidelines and funds/source/ownership requirements, then evaluate the actual proposal and nationality/application branch. Keep English admission assumptions separate; do not treat any funded ordinary business as STEP-eligible.

### 34. `main:au-sid482` — Skills in Demand visa (subclass 482)

Retrieval: Indexed primary Core Skills stream condition text; full current subclass body not captured.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:au-sid482/req.minEng` | soft | `2` | — |
| `main:au-sid482/req.workExp` | soft | `1` | years |
| `main:au-sid482/req.jobOffer` | soft | `true` | — |

Official evidence and locator: [Home Affairs — Skills in Demand 482 Core Skills stream](https://immi.homeaffairs.gov.au/Visa-subsite/Pages/work/482-core-skills-stream.aspx).

Supported facts, limits and differences: One year of work in the nominated occupation or a related field has narrow source support. The route also needs an approved sponsor/nomination and the selected stream's occupation, pay, skills and English rules/exemptions. The native generic work years, job-offer Boolean and English band do not establish nominated relevant experience, formal English proof or a qualifying sponsor. Other 482 streams require their own conditions.

Next action: Select the stream and capture its current full eligibility and legislative English instrument. Verify employer/nomination, occupation, remuneration, relevant experience timing and skills assessment; do not approve the whole subclass from the Core Skills excerpt.

### 35. `main:au-858` — National Innovation visa (subclass 858)

Retrieval: Indexed primary Home Affairs and legislation text; full current individual eligibility body not captured.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:au-858/req.minDeg` | soft | `{"minimumDegree":4}` | — |
| `main:au-858/req.minEng` | soft | `3` | — |
| `main:au-858/req.skills` | soft | `["tech","science","engineering","healthcare","arts","business"]` | — |

Official evidence and locator: [Home Affairs — National Innovation Visa invitation rounds](https://immi.homeaffairs.gov.au/visas/working-in-australia/visas-for-innovation/national-innovation-visa/current-invitation-round); [Migration Regulations, official 22 January 2026 compilation](https://www.legislation.gov.au/F1996B03551/2026-01-22/2026-01-22/text/original/epub/OEBPS/document_3/document_3.html).

Supported facts, limits and differences: National Innovation subclass 858 involves invitation and an exceptional-achievement evidentiary standard. An EOI or an invitation-round priority is not a personal eligibility assessment. A generic postgraduate degree, English band and broad skill field do not establish internationally recognized achievement, nomination or the applicable English treatment. The captured legislative compilation is dated and must be checked against the filing date.

Next action: Capture the current 858 eligibility/nomination and English provisions and the actual invitation requirements, distinguish EOI priorities from grant criteria, and document achievement/recognition. Do not assume a master's STEM applicant satisfies NIV.

### 36. `main:ca-pnp` — Provincial Nominee Program

Retrieval: Body retrieved.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:ca-pnp/req.minEng` | soft | `2` | — |
| `main:ca-pnp/req.workExp` | soft | `1` | years |
| `main:ca-pnp/req.jobOffer` | soft | `true` | — |

Official evidence and locator: [IRCC — Provincial Nominee Program routes](https://www.canada.ca/en/immigration-refugees-citizenship/services/immigrate-canada/provincial-nominees.html).

Supported facts, limits and differences: PNP is an aggregate of province/territory streams with Express Entry and non-Express Entry processes, not one national English-plus-one-year-plus-offer rule. Actual provincial nomination and the selected stream's criteria matter; a generic offer does not prove them. Some stream conditions differ materially, so evidence for one province cannot validate every catalogue route under this ID.

Next action: Select province and currently open stream; obtain its issuing-authority requirements and nomination path plus applicable federal requirements. Verify language, work and offer only within that branch. Retain the aggregate as a discovery pointer until its evaluable meaning is defined.

### 37. `main:my-mm2h` — Malaysia My Second Home

Retrieval: Official programme body retrieved.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:my-mm2h/req.age` | hard | `[18,99]` | years |
| `main:my-mm2h/req.fundsUSD` | soft | `150000` | USD_available |

Official evidence and locator: [Malaysia MM2H official tier overview](https://www.mm2h.gov.my/category/overview).

Supported facts, limits and differences: The federal programme distinguishes Silver, Gold, Platinum and SEZ/SFZ arrangements. Silver's USD 150,000 is a fixed deposit, not uncommitted available cash, and accompanies property purchase/stay and other conditions. Standard tiers use a 25+ main-applicant age, while special-zone arrangements differ; the native 18–99 range is not a faithful general threshold. A single deposit number does not establish all tier eligibility.

Next action: Select the tier and jurisdiction, capture the complete current terms, deposit ownership/placement/withdrawal and property/stay obligations, and verify applicant age/nationality. Do not merge federal and state/special-zone programmes or infer an official 99 ceiling.

### 38. `main:nz-aip` — Active Investor Plus Visa

Retrieval: Body retrieved.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:nz-aip/req.age` | hard | `[18,99]` | years |
| `main:nz-aip/req.fundsUSD` | soft | `3000000` | USD_available |

Official evidence and locator: [INZ — Active Investor Plus, Growth and Balanced categories](https://www.immigration.govt.nz/visas/active-investor-plus-visa/).

Supported facts, limits and differences: The official categories specify NZD 5 million Growth or NZD 10 million Balanced, qualifying investments and different investment/residence periods. Available USD 3 million does not encode the legal amount, category, ownership/source or actual acceptable investment. The native 18–99 age interval was not established as the route's legal admission rule. Holding cash alone cannot demonstrate investment completion or ongoing conditions.

Next action: Select Growth/Balanced and verify funds ownership, lawful source, transfer and acceptable invested assets, timing and residence obligations. Capture applicable family/admissibility requirements; do not approve by exchange-rate or portfolio-label approximation.

### 39. `main:ph-srrv` — Special Resident Retiree's Visa

Retrieval: Current PRA scheme/table body retrieved; a separate effective-date instrument was not established.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:ph-srrv/req.age` | hard | `[40,99]` | years |
| `main:ph-srrv/req.fundsUSD` | soft | `30000` | USD_available |

Official evidence and locator: [Philippine Retirement Authority — SRRV Classic deposit table](https://www.pra.gov.ph/SRRVisa).

Supported facts, limits and differences: The current table separates ages 40–49 and 50+, and pensioner from non-pensioner. Classic non-pensioner deposits are USD 50,000 versus USD 30,000; pensioner deposits are USD 25,000 versus USD 15,000, with qualifying pension evidence. Thus age 40+ plus USD 30,000 cash does not represent every route, especially a non-pensioner aged 40–49. These are visa deposits, not a general cash balance; the 99 maximum has no established source.

Next action: Choose SRRV category, exact age and pension/dependant basis; capture current deposit placement, pension and nationality/admissibility rules and confirm intake/effective applicability with PRA. Keep the current table distinct from an approval of an applicant.

### 40. `main:ph-sirv` — Special Investor's Resident Visa

Retrieval: Indexed primary BOI Citizen's Charter text; full current live SIRV condition capture not obtained.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:ph-sirv/req.age` | hard | `[21,99]` | years |
| `main:ph-sirv/req.fundsUSD` | soft | `75000` | USD_available |

Official evidence and locator: [BOI official Citizen's Charter, 2024 edition published 2025, SIRV section](https://www.boi.gov.ph/wp-content/uploads/2025/01/2nd-Edition-2024-Citizens-Charter.pdf#page=44).

Supported facts, limits and differences: The charter supports foreign nationals aged at least 21 with the capacity to invest USD 75,000 under the programme. This is a qualifying investment/retention process, not merely USD 75,000 in available savings. The record's 99-year ceiling has no established official basis. Current permitted investment forms, holding/renewal and admissibility rules were not fully recovered, and a 2024 charter is not proof that no 2026 change exists.

Next action: Obtain BOI's current SIRV rules/checklist and any amendments, confirm current intake and eligible investment instruments, source/transfer/retention and applicant nationality. Do not use the charter excerpt as complete present-day approval evidence.

### 41. `main:kr-f1d` — Workation Visa (F-1-D)

Retrieval: Indexed primary Korean consular text; direct current page capture failed.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:kr-f1d/req.workExp` | soft | `1` | years |
| `main:kr-f1d/req.income` | soft | `{"mode":"remote","minMonthlyUSD":6000,"foreignSource":true}` | USD_monthly_native_band |

Official evidence and locator: [Korean Embassy in the Philippines — Digital Nomad/Workation visa guidance](https://overseas.mofa.go.kr/ph-en/brd/m_3277/view.do?seq=738705).

Supported facts, limits and differences: The official extract describes foreign remote work, at least one year in the relevant industry and income linked to twice the previous year's Korean GNI, alongside insurance and other requirements. A fixed USD 6,000 monthly threshold is not that annually updated KRW/reference-year test. Generic work years and foreign-source remote income omit employer/industry context and the relevant annual evidence. A valid 2026 amount was not established from a complete current notice.

Next action: Capture the competent consulate's current F-1-D checklist and the applicable GNI reference/amount, industry experience, overseas contract and insurance. Do not copy a stale USD conversion or ambiguous extracted unit into a genuine assertion.

### 42. `main:kr-toptier` — Top-Tier Visa

Retrieval: Official Ministry of Justice announcement body retrieved; later 2026 expansion material only partly recovered.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:kr-toptier/req.minDeg` | soft | `{"minimumDegree":4}` | — |
| `main:kr-toptier/req.uniRank` | hard | `100` | — |
| `main:kr-toptier/req.jobOffer` | soft | `true` | — |
| `main:kr-toptier/req.skills` | soft | `["tech","science","engineering"]` | — |

Official evidence and locator: [Korean MOJ — Top-Tier visa announcement, 3 April 2025](https://www.immigration.go.kr/bbs/immigration/220/593819/artclView.do); [official later expansion announcement](https://www.moj.go.kr/bbs/immigration/214/607306/artclView.do).

Supported facts, limits and differences: The 2025 announcement ties a top-100 master's/doctorate to substantial branch-specific career/research evidence and high remuneration, not just degree, rank and job offer. It describes experience alternatives, including eight years with specified leading-company history or a doctoral/research branch, and a multiple-of-GNI income requirement. Later field expansion needs full current capture. The native three broad skills neither select the authorized sector nor prove the institution/rank reference and qualifying employment.

Next action: Capture the current consolidated programme/2026 sector rules, ranking source/date, actual degree, career/employer/research history, salary and recommendation requirements. Do not approve from the older announcement or a top-100 Boolean alone.

### 43. `main:th-ltr` — Long-Term Resident Visa

Retrieval: Current BOI programme body retrieved.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:th-ltr/req.income` | soft | `{"mode":"either","minMonthlyUSD":6700,"foreignSource":true}` | USD_monthly_native_band |

Official evidence and locator: [Thailand BOI — LTR types and criteria](https://ltr.boi.go.th/); [BOI 2025 programme brochure](https://ltr.boi.go.th/documents/BOI-brochure%202025-LTR.pdf).

Supported facts, limits and differences: LTR has four materially different applicant groups. Work-from-Thailand professionals use annual/history-based income and qualifying overseas-employer conditions; the page distinguishes USD 80,000 from a USD 40,000 route with additional qualifications. Pensioner and highly skilled categories have different age/income/employment rules. The native USD 6,700 monthly active-or-passive foreign-income predicate is not a universal LTR test or proof of the required history, employer and insurance.

Next action: Select an LTR group and capture its current annual income, history, employer/investment/qualification, age and insurance conditions. Separate active remote work from pension/passive income rather than approving the aggregate through a monthly conversion.

### 44. `main:us-eb1a` — EB-1A Extraordinary Ability

Retrieval: DOS body retrieved; USCIS evidence clarification available as an official bulletin.

| Native rule ID | Kind | Native value | Unit |
| --- | --- | --- | --- |
| `main:us-eb1a/req.minDeg` | soft | `{"minimumDegree":4}` | — |
| `main:us-eb1a/req.minEng` | soft | `3` | — |
| `main:us-eb1a/req.skills` | soft | `["science","tech","engineering","healthcare","arts","business"]` | — |

Official evidence and locator: [DOS — first preference extraordinary ability](https://travel.state.gov/content/travel/en/us-visas/immigrate/employment-based-immigrant-visas.html); [USCIS official evidence clarification, 2 October 2024](https://content.govdelivery.com/accounts/USDHSCIS/bulletins/3b985b1).

Supported facts, limits and differences: EB-1A concerns extraordinary ability evidenced by sustained national/international acclaim and continued work in the field; self-petition does not mean evidence-free eligibility. Native postgraduate degree, English band and broad skill labels do not prove the legal standard. The listed fields include athletics, so the baseline skill list is not the legal scope. Do not borrow the separate outstanding-professor/researcher experience test.

Next action: Capture the current USCIS extraordinary-ability evidence and final-merits rules, distinguish EB-1A from other EB-1 categories, and bind actual acclaim/continued-field evidence. Keep visa availability and admissibility separate from a preliminary field match.

## Handoff

All 44 IDs are accounted for individually; none is marked human-reviewed, approved, newly published or fully cleared. Twenty-nine entries have body or mixed body/indexed evidence; fifteen have indexed-primary evidence only. Mixed entries can still lack the decisive full current rule and must follow their stated next action. These counts describe retrieval, not policy readiness.

The recurring repair issues are concrete: category/stream aggregates, score-versus-prerequisite confusion, formal language proof versus enum, destination/employer scope of offers, actual graduation versus study location, and currency/purpose/history of money. Preserve work and study opportunity kinds and existing published coverage. Do not copy one country's or programme branch's evidence into another record.

Coordinator receives this source-research report for staged evidence capture and actual owner/reviewer decisions. Developer receives only an independently confirmed scoped semantic change through the normal workflow; Tester later verifies fixed software commits, not the truth of an unreviewed policy. Current retrieval gaps and filing-date applicability must be closed before the respective policy can be proposed as genuinely reviewed.


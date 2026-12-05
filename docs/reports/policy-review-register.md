# Policy review register

Prepared on 5 December 2026 for the HuaRun reviewer. Public recommendations currently cover the Hong Kong TTPS-A qualifying income check and Sweden’s signed employment agreement check. The remaining records are listed below. No new human approvals, publication events or changes to the immutable baseline are recorded by this audit. [Active Production release](https://huarun-gamma.vercel.app/api/v1/releases/active).

| Scope | Catalogue records | Already published | Remaining records | Remaining non-informational checks |
| --- | ---: | ---: | ---: | ---: |
| main | 171 | 1 | 170 | 424 |
| student | 14 | 0 | 14 | 37 |
| hk | 5 | 1 | 4 | 10 |
| **Total** | **190** | **2** | **188** | **471** |

186 of the remaining records have an executable predicate. Both Georgia entries need a scoped model before any eligibility screening. The public release is `policy-a69e93026584145f19830bc8ea767e`. The original dataset is `29ce96e5cbf0f702e697bf7381fd7d3244fd7194`. Of the 188, only 6 currently have any mapping in the application’s source registry. An existing mapping does not resolve a mismatch. All prior genuine bindings must be preserved.

## How to read the review

The [machine-readable register](policy-review-register.json) identifies every record, original file and line, candidate URL, actual adapter predicate, profile field, unit, verification question and next action. Each of the 184 distinct upstream-labelled URLs was submitted to a public page reader. It returned 121 page results, including possible JavaScript shells, and 63 unavailable or error results. Neither outcome decides policy validity. New and corrected sources appear in the evidence packets.

Read the [24 country-specific Blue Card checks](policy-review-blue-cards.md) and [14 Student and 4 Hong Kong checks](policy-review-student-hong-kong.md) by record ID. The 17 Main records below have individual evidence findings. The other 129 Main records each have an individual source finding or identified evidence gap in the [85-record regional packet](policy-review-main-regional.md) and [44-record Pacific and partner countries packet](policy-review-main-pacific.md). These are preliminary checks. Records still need exact source passages, evidence of model equivalence and a reviewer decision before promotion. Retrieval date, official effective date and actual reviewer decision are three separate facts.

## Main records with individual findings

The ordinary Hong Kong ASMTP record is a first candidate for a narrowly scoped, local-employer offer check. Its other entry conditions remain subject to review. For a first additional destination, Malta offers a concrete employer question. Singapore offers a directly sourced age check and an explicit school and study-status gap. These cases are ready for a reviewer to examine the stated scope. The service must bind every retained eligibility condition before the pathway becomes publicly recommendable.

### Single Permit (main:mt-singlepermit)

Identità describes a job offer from a company registered and operating in Malta. The prospective employer must be registered with Jobsplus and submits the application. This is a useful first candidate for a destination-specific follow-up. The existing hasOffer can be satisfied by an offer anywhere. Ask about the Maltese employer and applicant category. Keep employer registration, filing location, role, documents and other conditions visible. A passing offer check only establishes that one condition. [Issuer](https://identita.gov.mt/expatriates-unit-main-page/noneu-nationals/employment-related-permits/single-permit/who-is-eligible/).

### Work Holiday Pass (main:sg-whp)

MOM lists age 18–25 at application. It also specifies recognized universities in ten places, full-time study and residence. Undergraduates need at least three months of residence and full-time study before applying. The age interval has a direct citation. The country of study and degree/in-study fallback do not establish all university and residence requirements. Correct or explicitly delimit the mapped predicates before submitting the pathway. [Issuer](https://www.mom.gov.sg/passes-and-permits/work-holiday-programme/eligibility).

### High Potential Individual visa (main:uk-hpi)

GOV.UK ties eligibility to a qualification awarded by a university on the applicable official list, within the previous five years. Maintenance is normally denominated in GBP, with holding-period rules and exemptions. Replace the generic top-50 band with the list for the award date and confirm award, English evidence and maintenance rules. A fixed USD 1,800 threshold is not the official GBP test. [Source 1](https://www.gov.uk/high-potential-individual-visa/eligibility) · [Source 2](https://www.gov.uk/high-potential-individual-visa/how-much-it-costs).

### Working Holiday Visa (main:nz-whv)

Immigration New Zealand's China Working Holiday Visa page showed closed and specifies China-specific eligibility and NZD 4,200 in living funds. The Main baseline links to China Special Work Visa, a different pathway. Correct the source and verify the reopening notice before recommending a new application. Keep nationality, residence, education, language, return travel and original-currency funds separate from the Student record. [Source 1](https://www.immigration.govt.nz/visas/china-working-holiday-visa/) · [Source 2](https://www.immigration.govt.nz/visas/china-special-work-visa/).

### Work and Holiday visa (subclass 462) (main:au-whv462)

For PRC passport holders seeking a first 462 visa, Home Affairs distinguishes ballot registration, selection and the visa application. Published 2026–27 ballot information says new registrations for China have closed. Ask which passport, whether this is a first visa and whether the applicant was already selected. Do not mark the entire subclass closed. Check country-specific education, language, funds, age and the current invitation window separately. [Source 1](https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/work-holiday-462/first-work-holiday-462) · [Source 2](https://immi.homeaffairs.gov.au/what-we-do/whm-program/latest-news/new-work-and-holiday-subclass-462-visa-pre-application-process?hl=zh-CN).

### Establishment Card (main:dk-establishment)

SIRI's changes effective 1 April 2023 abolished the Establishment Card scheme for first applications. SIRI separately describes extensions for existing holders. Exclude from first-time job-search recommendations. A separate extension or graduate job-seeking proposition would need its own eligibility and source mapping. [Source 1](https://nyidanmark.dk/en-GB/News-Front-Page/2023/03/L46-news-2) · [Source 2](https://www.nyidanmark.dk/en-GB/You-want-to-extend/Work---extension/Establishment-card).

### Start-up Visa (main:ca-suv)

IRCC labels the Start-up Visa Program paused. The exception for holders of valid 2025 commitment certificates required applying by 30 June 2026. Exclude from new applicant recommendations at this checkpoint. The baseline's English band and USD savings cannot establish sponsorship, settlement funds by family size, or an active intake. [Issuer](https://www.canada.ca/en/immigration-refugees-citizenship/services/immigrate-canada/start-visa.html).

### Programme de l'expérience québécoise (main:ca-peq)

Québec reports that the PEQ application period closed on 31 October 2026. Its programme page says a new intake period had not been decided. Distinguish a closed intake from processing existing files. Broad skills, age and language bands do not represent the two Quebec streams or their cutoff dates. Recheck the official programme page before any change. [Issuer](https://www.quebec.ca/immigration/permanente/travailleurs-qualifies/programme-experience-quebecoise).

### Employee Card (main:cz-employeecard)

The Czech Interior Ministry lists acceptable proof of the work relationship, including a qualifying contract, work-activity agreement or preliminary agreement. It distinguishes an excluded agreement type. Offer=true cannot differentiate documents, issuer or jurisdiction. Enumerate accepted forms, vacancy/exception and dates. The signed contract rule for Sweden cannot be reused as a Czech rule. [Issuer](https://ipc.gov.cz/en/forms-and-documents/documents/proof-of-work-relation/).

### Stay and Work Permit (main:hr-work)

Croatia's Ministry of the Interior describes permits for specific work and employer, labour-market procedure and defined exceptions. A generic offer supplies neither employer and job identity nor the applicable permit branch. Bind an exact section for the intended application rather than transferring another country's threshold. [Issuer](https://mup.gov.hr/aliens-281621/stay-and-work/work-of-third-country-nationals/281663).

### Temporary Residence and Work Permit (main:pl-work)

Poland's Office for Foreigners distinguishes employer-provided application information and remuneration conditions for temporary residence and work. Identify the actual permit and employer first. Bind the relevant annex and wage condition and their effective period. A general offer for an unspecified country supplies neither. [Issuer](https://www.mos.cudzoziemcy.gov.pl/en/question-and-answer-database/permits-residence-and-work/).

### J-Find / Future Creation Individual (main:jp-jfind)

Japan's Ministry of Foreign Affairs refers to its eligible-university list, the qualification award in the last five years and personal savings in yen. Validate the listed institution and the applicant branch, award date and savings evidence. The baseline's single top-100 band and fixed USD figure cannot prove the listed-school or native-currency conditions. [Issuer](https://www.mofa.go.jp/ca/fna/page22e_001037.html).

### Orientation Year / Zoekjaar (main:nl-orientation)

The Dutch IND lists multiple eligible activities within three years. One foreign-diploma route checks rankings from at least two publishers and additional requirements. Distinguish local graduation, Erasmus and designated foreign-institution branches. A universal master's/one-ranking/English test would misclassify applicants. [Issuer](https://ind.nl/en/residence-permits/work/residence-permit-for-orientation-year).

### Opportunity Card (main:de-chancenkarte)

Germany's official skilled-immigration portal distinguishes recognition and points-system options and requires financial support for the job search. Model the alternatives, evidence and support in its official currency. The baseline's degree, broad English band and flat USD savings cannot identify both branches. [Issuer](https://www.make-it-in-germany.com/en/visa-recognition/opportunity-card/job-search).

### Critical Skills Employment Permit (main:ie-critical)

Ireland's enterprise department identifies eligible occupations using detailed occupation codes and specialisms and sets different conditions for permit categories. Five broad baseline skill tags, degree, English band and generic offer cannot identify the actual occupation, employer, offer term or applicable remuneration. Bind the specific applicable branch. [Source 1](https://www.enterprise.gov.ie/en/what-we-do/workplace-and-skills/employment-permits/permit-types/critical-skills-employment-permit/) · [Source 2](https://enterprise.gov.ie/en/what-we-do/workplace-and-skills/employment-permits/employment-permit-eligibility/highly-skilled-eligible-occupations-list/critical%20skills%20occupations%20list.html).

### Optional Practical Training (main:us-opt)

USCIS describes optional practical training as connected to the F-1 student's major and distinguishes pre-completion and post-completion participation. Record actual F-1 status, programme stage and employment authorization evidence. The baseline's degree, US study and English checks cannot establish lawful employment. Refresh the application-specific USCIS guidance before binding. [Issuer](https://www.uscis.gov/sites/default/files/document/policy-manual-updates/20240827-STEMOPT.pdf).

### Visa-free stay (main:ge-visafree)

Georgia's Foreign Ministry identifies a bilateral visa-exemption agreement for ordinary passport holders. Visa-free entry by itself does not establish an employment pathway. Confirm the direction of travel, applicable passport, purpose and permitted duration, then obtain a separate work-authorization source before any employment claim. The current Main adapter returns no evaluable conditions. [Issuer](https://www.mfa.gov.ge/en/news/425297-28-misidan-saqartvelosa-da-chinetis-sakhalkho-respublikas-shoris-uvizo-mimosvlis-shesakheb-shetankhm).

## Full review index

Use the module-qualified ID to distinguish records with a similar name. Each packet includes its own confidence or retrieval limitations. An individual policy decision is outstanding for every row in the table. Each registry row provides the specific original conditions to check.

| Record | Destination and pathway | Native checks | Review material |
| --- | --- | ---: | --- |
| `main:nz-whv` | New Zealand — Working Holiday Visa | 4 | Individual finding above |
| `main:au-whv462` | Australia — Work and Holiday visa (subclass 462) | 4 | Individual finding above |
| `main:sg-whp` | Singapore — Work Holiday Pass | 3 | Individual finding above |
| `main:ge-visafree` | Georgia — Visa-free stay | 0 | Individual finding above |
| `main:uk-hpi` | United Kingdom — High Potential Individual visa | 5 | Individual finding above |
| `main:jp-jfind` | Japan — J-Find / Future Creation Individual | 4 | Individual finding above |
| `main:nl-orientation` | Netherlands — Orientation Year / Zoekjaar | 4 | Individual finding above |
| `main:hk-ttps` | Hong Kong — Top Talent Pass Scheme | 2 | [Source review](policy-review-main-pacific.md) |
| `main:hk-qmas` | Hong Kong — QMAS | 3 | [Source review](policy-review-main-pacific.md) |
| `main:kr-d10` | South Korea — D-10 Job Seeking Visa | 2 | [Source review](policy-review-main-pacific.md) |
| `main:de-chancenkarte` | Germany — Opportunity Card | 3 | Individual finding above |
| `main:fr-rece` | France — Recherche d'emploi ou création d'entreprise | 4 | [Source review](policy-review-main-regional.md) |
| `main:de-jobsearch` | Germany — Residence permit to seek employment | 3 | [Source review](policy-review-main-regional.md) |
| `main:fi-jobsearch` | Finland — Residence permit to look for work | 3 | [Source review](policy-review-main-regional.md) |
| `main:se-jobsearch` | Sweden — Residence permit to seek work | 3 | [Source review](policy-review-main-regional.md) |
| `main:dk-establishment` | Denmark — Establishment Card | 3 | Individual finding above |
| `main:be-searchyear` | Belgium — Search Year Residence Permit | 3 | [Source review](policy-review-main-regional.md) |
| `main:at-jobseeker` | Austria — Red-White-Red Card / Job Seeker Visa | 3 | [Source review](policy-review-main-regional.md) |
| `main:it-attesa` | Italy — Permesso di soggiorno per attesa occupazione | 3 | [Source review](policy-review-main-regional.md) |
| `main:es-jobseeker` | Spain — Job Seeker Visa for Graduates | 3 | [Source review](policy-review-main-regional.md) |
| `main:no-jobseeker` | Norway — Job seeker permit for skilled workers | 4 | [Source review](policy-review-main-regional.md) |
| `main:jp-tokutei-katsudo` | Japan — Designated Activities for Job Hunting | 2 | [Source review](policy-review-main-pacific.md) |
| `main:us-opt` | United States — Optional Practical Training | 3 | Individual finding above |
| `main:sg-ltvp` | Singapore — Long Term Visit Pass for graduates | 3 | [Source review](policy-review-main-pacific.md) |
| `main:ca-ee` | Canada — Express Entry | 5 | [Source review](policy-review-main-pacific.md) |
| `main:ca-ee-french` | Canada — Express Entry — French-language proficiency category | 4 | [Source review](policy-review-main-pacific.md) |
| `main:au-skilled` | Australia — Skilled Migration | 5 | [Source review](policy-review-main-pacific.md) |
| `main:nz-smc` | New Zealand — Skilled Migrant Category | 6 | [Source review](policy-review-main-pacific.md) |
| `main:jp-gijinkoku` | Japan — Engineer / Specialist in Humanities / International Services | 2 | [Source review](policy-review-main-pacific.md) |
| `main:jp-ssw` | Japan — Specified Skilled Worker | 4 | [Source review](policy-review-main-pacific.md) |
| `main:jp-hsp` | Japan — Highly Skilled Professional | 3 | [Source review](policy-review-main-pacific.md) |
| `main:nl-hsm` | Netherlands — Highly Skilled Migrant | 3 | [Source review](policy-review-main-regional.md) |
| `main:uk-skilled` | United Kingdom — Skilled Worker visa | 3 | [Source review](policy-review-main-pacific.md) |
| `main:uk-globaltalent` | United Kingdom — Global Talent visa | 3 | [Source review](policy-review-main-pacific.md) |
| `main:sg-ep` | Singapore — Employment Pass | 3 | [Source review](policy-review-main-pacific.md) |
| `main:sg-onepass` | Singapore — Overseas Networks & Expertise Pass | 3 | [Source review](policy-review-main-pacific.md) |
| `main:ie-critical` | Ireland — Critical Skills Employment Permit | 4 | Individual finding above |
| `main:us-h1b` | United States — H-1B | 3 | [Source review](policy-review-main-pacific.md) |
| `main:us-niw` | United States — EB-2 National Interest Waiver | 3 | [Source review](policy-review-main-pacific.md) |
| `main:us-o1` | United States — O-1A / O-1B | 3 | [Source review](policy-review-main-pacific.md) |
| `main:uk-graduate` | United Kingdom — Graduate Route | 3 | [Source review](policy-review-main-pacific.md) |
| `main:ca-pgwp` | Canada — Post-Graduation Work Permit | 3 | [Source review](policy-review-main-pacific.md) |
| `main:ca-peq` | Canada — Programme de l'expérience québécoise | 4 | Individual finding above |
| `main:nz-psw` | New Zealand — Post Study Work Visa | 3 | [Source review](policy-review-main-pacific.md) |
| `main:ie-graduate` | Ireland — Third Level Graduate Programme | 3 | [Source review](policy-review-main-pacific.md) |
| `main:hk-iang` | Hong Kong — IANG | 2 | [Source review](policy-review-main-pacific.md) |
| `main:ie-language` | Ireland — English Language Student / Stamp 2 | 3 | [Source review](policy-review-main-pacific.md) |
| `main:dk-positivelist` | Denmark — Positive List & Pay Limit Scheme | 4 | [Source review](policy-review-main-regional.md) |
| `main:it-study` | Italy — Study in Italy | 4 | [Source review](policy-review-main-regional.md) |
| `main:jp-language-school` | Japan — Japanese Language School | 3 | [Source review](policy-review-main-pacific.md) |
| `main:eu-erasmus` | European Union (aggregate) — Erasmus Mundus Joint Masters | 2 | [Source review](policy-review-main-regional.md) |
| `main:de-study` | Germany — Student visa → Job seeker | 3 | [Source review](policy-review-main-regional.md) |
| `main:de-ausbildung` | Germany — Duale Ausbildung | 4 | [Source review](policy-review-main-regional.md) |
| `main:fi-vet` | Finland — Vocational Education and Training | 4 | [Source review](policy-review-main-regional.md) |
| `main:pt-d8` | Portugal — Digital Nomad Visa (D8) | 2 | [Source review](policy-review-main-regional.md) |
| `main:pt-d7` | Portugal — D7 Passive Income Visa | 3 | [Source review](policy-review-main-regional.md) |
| `main:es-dnv` | Spain — Digital Nomad Visa | 3 | [Source review](policy-review-main-regional.md) |
| `main:th-dtv` | Thailand — Destination Thailand Visa | 1 | [Source review](policy-review-main-pacific.md) |
| `main:my-derantau` | Malaysia — DE Rantau Nomad Pass | 2 | [Source review](policy-review-main-pacific.md) |
| `main:no-selfemployed` | Norway — Residence permit for self-employed persons | 3 | [Source review](policy-review-main-regional.md) |
| `main:hr-nomad` | Croatia — Digital Nomad Residence Permit | 3 | [Source review](policy-review-main-regional.md) |
| `main:si-nomad` | Slovenia — Digital Nomad Permit | 3 | [Source review](policy-review-main-regional.md) |
| `main:eu-seasonal` | European Union (aggregate) — Seasonal Work Permit | 4 | [Source review](policy-review-main-regional.md) |
| `main:pl-study` | Poland — Study in Poland | 3 | [Source review](policy-review-main-regional.md) |
| `main:uy-rentista` | Uruguay — Residencia por medios de vida propios | 2 | [Source review](policy-review-main-regional.md) |
| `main:nz-seasonal` | New Zealand — Seasonal Work Visas | 3 | [Source review](policy-review-main-pacific.md) |
| `main:ec-deposit` | Ecuador — Investor Residency | 2 | [Source review](policy-review-main-regional.md) |
| `main:ca-suv` | Canada — Start-up Visa | 2 | Individual finding above |
| `main:uk-innovator` | United Kingdom — Innovator Founder visa | 2 | [Source review](policy-review-main-pacific.md) |
| `main:jp-business` | Japan — Business Manager Visa | 3 | [Source review](policy-review-main-pacific.md) |
| `main:us-eb5` | United States — EB-5 Immigrant Investor Program | 1 | [Source review](policy-review-main-pacific.md) |
| `main:ae-golden` | United Arab Emirates — UAE Golden Visa | 1 | [Source review](policy-review-main-regional.md) |
| `main:al-nomad` | Albania — Unique Permit for Digital Nomads | 1 | [Source review](policy-review-main-regional.md) |
| `main:ad-passive` | Andorra — Passive Residence | 2 | [Source review](policy-review-main-regional.md) |
| `main:at-bluecard` | Austria — EU Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:at-selfemployed` | Austria — Self-employed Key Worker / Start-up Founder | 3 | [Source review](policy-review-main-regional.md) |
| `main:be-bluecard` | Belgium — EU Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:be-singlepermit` | Belgium — Single Permit | 2 | [Source review](policy-review-main-regional.md) |
| `main:be-profcard` | Belgium — Professional Card | 2 | [Source review](policy-review-main-regional.md) |
| `main:bg-bluecard` | Bulgaria — EU Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:bg-singlepermit` | Bulgaria — Single Permit | 1 | [Source review](policy-review-main-regional.md) |
| `main:bg-startup` | Bulgaria — Startup Visa Certificate | 1 | [Source review](policy-review-main-regional.md) |
| `main:hr-bluecard` | Croatia — EU Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:hr-work` | Croatia — Stay and Work Permit | 1 | Individual finding above |
| `main:cy-nomad` | Cyprus — Digital Nomad Visa | 1 | [Source review](policy-review-main-regional.md) |
| `main:cy-bluecard` | Cyprus — EU Blue Card | 4 | [Country packet](policy-review-blue-cards.md) |
| `main:cy-singlepermit` | Cyprus — Single Permit (Employment) | 1 | [Source review](policy-review-main-regional.md) |
| `main:cy-invest-pr` | Cyprus — Permanent Residence by Investment | 3 | [Source review](policy-review-main-regional.md) |
| `main:cz-employeecard` | Czechia — Employee Card | 1 | Individual finding above |
| `main:cz-bluecard` | Czechia — EU Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:dk-startup` | Denmark — Start-up Denmark | 2 | [Source review](policy-review-main-regional.md) |
| `main:ee-nomad` | Estonia — Digital Nomad Visa | 1 | [Source review](policy-review-main-regional.md) |
| `main:ee-bluecard` | Estonia — EU Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:ee-employment` | Estonia — Temporary Residence Permit for Employment | 1 | [Source review](policy-review-main-regional.md) |
| `main:ee-startup` | Estonia — Startup Visa | 2 | [Source review](policy-review-main-regional.md) |
| `main:fi-bluecard` | Finland — EU Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:fi-specialist` | Finland — Residence Permit for a Specialist | 2 | [Source review](policy-review-main-regional.md) |
| `main:fi-entrepreneur` | Finland — Entrepreneur / Start-up Entrepreneur Permit | 2 | [Source review](policy-review-main-regional.md) |
| `main:fr-bluecard` | France — Talent Passport – EU Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:fr-talent-employee` | France — Talent Passport – Qualified Employee | 2 | [Source review](policy-review-main-regional.md) |
| `main:fr-entrepreneur` | France — Entrepreneur / Liberal Profession | 1 | [Source review](policy-review-main-regional.md) |
| `main:de-bluecard` | Germany — EU Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:de-skilled` | Germany — Residence Permit for Skilled Workers | 2 | [Source review](policy-review-main-regional.md) |
| `main:de-freelance` | Germany — Freelance / Self-employment Visa | 2 | [Source review](policy-review-main-regional.md) |
| `main:gr-nomad` | Greece — Digital Nomad Visa | 1 | [Source review](policy-review-main-regional.md) |
| `main:gr-employment` | Greece — Residence Permit for Dependent Employment | 1 | [Source review](policy-review-main-regional.md) |
| `main:gr-bluecard` | Greece — EU Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:gr-fip` | Greece — Financially Independent Person Permit | 2 | [Source review](policy-review-main-regional.md) |
| `main:gr-golden` | Greece — Golden Visa | 2 | [Source review](policy-review-main-regional.md) |
| `main:hu-whitecard` | Hungary — White Card | 1 | [Source review](policy-review-main-regional.md) |
| `main:hu-bluecard` | Hungary — EU Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:hu-card` | Hungary — Hungarian Card | 1 | [Source review](policy-review-main-regional.md) |
| `main:hu-guestinvestor` | Hungary — Guest Investor Residence Permit | 2 | [Source review](policy-review-main-regional.md) |
| `main:ie-step` | Ireland — Start-up Entrepreneur Programme | 2 | [Source review](policy-review-main-pacific.md) |
| `main:it-nomad` | Italy — Digital Nomad / Remote Worker Visa | 2 | [Source review](policy-review-main-regional.md) |
| `main:it-bluecard` | Italy — EU Blue Card | 2 | [Country packet](policy-review-blue-cards.md) |
| `main:it-elective` | Italy — Elective Residence Visa | 2 | [Source review](policy-review-main-regional.md) |
| `main:it-investor` | Italy — Investor Visa for Italy | 2 | [Source review](policy-review-main-regional.md) |
| `main:lv-remote` | Latvia — Long-term Visa for Remote Work | 1 | [Source review](policy-review-main-regional.md) |
| `main:lv-bluecard` | Latvia — EU Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:lv-employment` | Latvia — Residence Permit for Employment | 1 | [Source review](policy-review-main-regional.md) |
| `main:lv-investor` | Latvia — Residence Permit for Share Capital Investors | 2 | [Source review](policy-review-main-regional.md) |
| `main:lt-bluecard` | Lithuania — EU Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:lt-employment` | Lithuania — Temporary Residence Permit for Employment | 1 | [Source review](policy-review-main-regional.md) |
| `main:lt-startup` | Lithuania — Startup Visa Lithuania | 2 | [Source review](policy-review-main-regional.md) |
| `main:lu-bluecard` | Luxembourg — EU Blue Card | 4 | [Country packet](policy-review-blue-cards.md) |
| `main:lu-selfemployed` | Luxembourg — Residence Permit for Self-employed Workers | 2 | [Source review](policy-review-main-regional.md) |
| `main:mt-nomad` | Malta — Nomad Residence Permit | 2 | [Source review](policy-review-main-regional.md) |
| `main:mt-bluecard` | Malta — EU Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:mt-kei` | Malta — Key Employee Initiative | 3 | [Source review](policy-review-main-regional.md) |
| `main:mt-sei` | Malta — Specialist Employee Initiative | 3 | [Source review](policy-review-main-regional.md) |
| `main:mt-singlepermit` | Malta — Single Permit | 1 | Individual finding above |
| `main:mt-mprp` | Malta — Malta Permanent Residence Programme | 2 | [Source review](policy-review-main-regional.md) |
| `main:mt-grp` | Malta — Global Residence Programme | 2 | [Source review](policy-review-main-regional.md) |
| `main:me-nomad` | Montenegro — Temporary Residence for Digital Nomads | 1 | [Source review](policy-review-main-regional.md) |
| `main:nl-bluecard` | Netherlands — European Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:nl-selfemployed` | Netherlands — Self-employed / Start-up Permit | 3 | [Source review](policy-review-main-regional.md) |
| `main:pl-bluecard` | Poland — EU Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:pl-work` | Poland — Temporary Residence and Work Permit | 1 | Individual finding above |
| `main:pl-business` | Poland — Temporary Residence for Business Activity | 1 | [Source review](policy-review-main-regional.md) |
| `main:pt-bluecard` | Portugal — EU Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:pt-highlyqualified` | Portugal — Highly Qualified Activity Permit | 2 | [Source review](policy-review-main-regional.md) |
| `main:pt-employment` | Portugal — Residence Permit for Employment | 1 | [Source review](policy-review-main-regional.md) |
| `main:pt-ari` | Portugal — Golden Visa (ARI) | 2 | [Source review](policy-review-main-regional.md) |
| `main:ro-nomad` | Romania — Digital Nomad Visa | 1 | [Source review](policy-review-main-regional.md) |
| `main:ro-bluecard` | Romania — EU Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:ro-work` | Romania — Work Visa and Residence Permit | 1 | [Source review](policy-review-main-regional.md) |
| `main:sk-bluecard` | Slovakia — EU Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:sk-employment` | Slovakia — Temporary Residence for Employment | 1 | [Source review](policy-review-main-regional.md) |
| `main:sk-business` | Slovakia — Temporary Residence for Business | 1 | [Source review](policy-review-main-regional.md) |
| `main:si-bluecard` | Slovenia — EU Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:si-singlepermit` | Slovenia — Single Permit | 1 | [Source review](policy-review-main-regional.md) |
| `main:es-nlv` | Spain — Non-Lucrative Residence | 2 | [Source review](policy-review-main-regional.md) |
| `main:se-bluecard` | Sweden — EU Blue Card | 3 | [Country packet](policy-review-blue-cards.md) |
| `main:se-selfemployed` | Sweden — Residence Permit for Self-employed People | 2 | [Source review](policy-review-main-regional.md) |
| `main:ch-selfemployed` | Switzerland — Self-employment Permit (Third-country Nationals) | 3 | [Source review](policy-review-main-regional.md) |
| `main:tr-cbi` | Türkiye — Citizenship by Investment | 2 | [Source review](policy-review-main-regional.md) |
| `main:au-sid482` | Australia — Skills in Demand visa (subclass 482) | 3 | [Source review](policy-review-main-pacific.md) |
| `main:au-858` | Australia — National Innovation visa (subclass 858) | 3 | [Source review](policy-review-main-pacific.md) |
| `main:ca-pnp` | Canada — Provincial Nominee Program | 3 | [Source review](policy-review-main-pacific.md) |
| `main:mx-temporary` | Mexico — Temporary Residence (Economic Solvency) | 2 | [Source review](policy-review-main-regional.md) |
| `main:pa-investor` | Panama — Qualified Investor Residency | 2 | [Source review](policy-review-main-regional.md) |
| `main:my-mm2h` | Malaysia — Malaysia My Second Home | 2 | [Source review](policy-review-main-pacific.md) |
| `main:nz-aip` | New Zealand — Active Investor Plus Visa | 2 | [Source review](policy-review-main-pacific.md) |
| `main:ph-srrv` | Philippines — Special Resident Retiree's Visa | 2 | [Source review](policy-review-main-pacific.md) |
| `main:ph-sirv` | Philippines — Special Investor's Resident Visa | 2 | [Source review](policy-review-main-pacific.md) |
| `main:kr-f1d` | South Korea — Workation Visa (F-1-D) | 2 | [Source review](policy-review-main-pacific.md) |
| `main:kr-toptier` | South Korea — Top-Tier Visa | 4 | [Source review](policy-review-main-pacific.md) |
| `main:th-ltr` | Thailand — Long-Term Resident Visa | 1 | [Source review](policy-review-main-pacific.md) |
| `main:us-eb1a` | United States — EB-1A Extraordinary Ability | 3 | [Source review](policy-review-main-pacific.md) |
| `student:jp-language-school` | Japan — Student status · Japanese language school | 3 | [Module packet](policy-review-student-hong-kong.md) |
| `student:ca-coop` | Canada — Study permit with co-op placement | 4 | [Module packet](policy-review-student-hong-kong.md) |
| `student:de-ausbildung` | Germany — Duale Berufsausbildung | 3 | [Module packet](policy-review-student-hong-kong.md) |
| `student:au-whv-462` | Australia — Work and Holiday visa (subclass 462) | 3 | [Module packet](policy-review-student-hong-kong.md) |
| `student:nz-whv` | New Zealand — China Working Holiday Visa | 3 | [Module packet](policy-review-student-hong-kong.md) |
| `student:ie-whv` | Ireland — Working Holiday Authorisation | 3 | [Module packet](policy-review-student-hong-kong.md) |
| `student:au-vet` | Australia — Vocational Education and Training | 3 | [Module packet](policy-review-student-hong-kong.md) |
| `student:us-j1-itp` | United States — Exchange Visitor Program · Intern / Trainee | 6 | [Module packet](policy-review-student-hong-kong.md) |
| `student:nl-aupair` | Netherlands — Au pair residence permit | 3 | [Module packet](policy-review-student-hong-kong.md) |
| `student:ship-crew` | Global / multiple countries — Seafarer employment | 3 | [Module packet](policy-review-student-hong-kong.md) |
| `student:georgia-long-stay` | Georgia — Visa-free / residence options | 0 | [Module packet](policy-review-student-hong-kong.md) |
| `student:thailand-long-stay` | Thailand — Long-stay options | 1 | [Module packet](policy-review-student-hong-kong.md) |
| `student:wwoof-global` | Global / multiple countries — World Wide Opportunities on Organic Farms | 1 | [Module packet](policy-review-student-hong-kong.md) |
| `student:helpx-workaway` | Global / multiple countries — Work exchange platforms | 1 | [Module packet](policy-review-student-hong-kong.md) |
| `hk:ttps-b` | Hong Kong — TTPS Category B | 3 | [Module packet](policy-review-student-hong-kong.md) |
| `hk:ttps-c` | Hong Kong — TTPS Category C | 3 | [Module packet](policy-review-student-hong-kong.md) |
| `hk:iang` | Hong Kong — IANG | 3 | [Module packet](policy-review-student-hong-kong.md) |
| `hk:asmtp` | Hong Kong — ASMTP | 1 | [Module packet](policy-review-student-hong-kong.md) |

## Decision record

The current application can bootstrap only an empty release history. Its later change workflow updates existing bindings. The [confirmed coverage expansion specification](../spec/policy-coverage-expansion.md) ([owner confirmation](../spec/policy-coverage-expansion-approval.md)) describes the additive review action needed for the third and subsequent pathways. For each proposal, record its parent release, actual authorized reviewer decision and validated publication outcome. A documented hold, retirement or catalogue-only decision remains visible to reviewers.

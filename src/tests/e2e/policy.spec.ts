import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";

const passphraseFile = process.env.E2E_POLICY_PASSWORD_FILE;
test.skip(
  !passphraseFile,
  "Start the isolated local Mock demo and supply its generated reviewer passphrase file.",
);

test("reviewer registers a source and adds one evidence-bound pathway from the mobile workspace", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/policy");
  await page
    .getByLabel("Reviewer passphrase")
    .fill(readFileSync(passphraseFile!, "utf8").trim());
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: "Official sources" }),
  ).toBeVisible();
  const api = "/api/v1/internal/policy";
  const access = (await (await page.request.get(`${api}/me`)).json()).data;
  const origin = new URL(page.url()).origin;
  const post = async (path: string, data: object, key?: string) => {
    const response = await page.request.post(api + path, {
      data,
      headers: {
        origin,
        "X-CSRF-Token": access.csrf_token,
        ...(key ? { "Idempotency-Key": key } : {}),
      },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return (await response.json()).data;
  };
  const bindings = [];
  for (const [source, url, rule_id, excerpt] of [
    [
      "hk-ttps-official",
      "https://www.immd.gov.hk/eng/services/visas/TTPS.html",
      "hk:ttps-a/branch.eligibility/check.income",
      "Isolated browser fixture for the existing reviewed Hong Kong income condition.",
    ],
    [
      "se-work-official",
      "https://www.migrationsverket.se/en/you-want-to-apply/work/employee-or-self-employed/employees.html",
      "main:se-work/req.jobOffer",
      "The employment contract must be signed by both you and your employer.",
    ],
  ]) {
    await post(`/sources/${source}/register`, { url, rule_ids: [rule_id] });
    const { snapshot } = await post(`/sources/${source}/import`, {
      url,
      kind: "real_current",
      text: excerpt,
      language: "en",
      source_locator: "Private browser fixture",
    });
    bindings.push({
      rule_id,
      locators: [
        {
          snapshot_id: snapshot.snapshot_id,
          paragraph_id: snapshot.paragraphs[0].id,
          excerpt,
        },
      ],
    });
  }
  const baseline = await post("/bootstrap", {
    pathway_ids: ["hk:ttps-a", "main:se-work"],
    bindings,
  });
  const baselinePath = `/proposals/${baseline.proposal_id}`;
  const baselineHash = { proposal_hash: baseline.proposal_hash };
  await post(baselinePath + "/review-start", baselineHash);
  await post(baselinePath + "/decision", {
    ...baselineHash,
    decision: "approve",
    reason: "Private browser setup approval",
  });
  expect((await post(baselinePath + "/validate", baselineHash)).status).toBe(
    "passed",
  );
  const parent = await post(
    baselinePath + "/publish",
    baselineHash,
    "coverage-browser-setup",
  );
  await page.reload();

  const offerRule = "hk:asmtp/branch.eligibility/check.hasOffer";
  const sourceTitle = "Admission Scheme for Mainland Talents and Professionals";
  const sourceForm = page.locator("#additional-source");
  await sourceForm
    .getByText("Register an additional source", { exact: true })
    .click();
  await sourceForm.getByLabel("Source ID").fill("immd-asmtp-browser");
  await sourceForm.getByLabel("Source title").fill(sourceTitle);
  await sourceForm.getByLabel("Publisher").fill("Immigration Department");
  await sourceForm
    .getByLabel("Exact HTTPS URL")
    .fill("https://www.immd.gov.hk/eng/services/visas/ASMTP.html");
  const mappedPathway = sourceForm.getByLabel("Mapped pathway");
  const jurisdiction = sourceForm.getByLabel("Jurisdiction");
  const applicable = sourceForm.getByLabel("Applicant or program scope");
  await mappedPathway.selectOption("hk:asmtp");
  await expect(jurisdiction).toHaveValue("HK");
  await expect(applicable).toHaveValue("mainland_chinese_residents");
  await mappedPathway.selectOption("main:mt-singlepermit");
  await expect(jurisdiction).toHaveValue("MT");
  await expect(applicable).toHaveValue("third_country_workers");
  await jurisdiction.fill("Manual scope");
  await mappedPathway.selectOption("hk:asmtp");
  await expect(jurisdiction).toHaveValue("Manual scope");
  await expect(applicable).toHaveValue("mainland_chinese_residents");
  await jurisdiction.fill("HK");
  await sourceForm.getByRole("checkbox", { name: offerRule }).check();
  await sourceForm
    .getByRole("button", { name: "Register additional source" })
    .click();
  await expect(page.getByRole("status")).toContainText("Source registered.");

  const source = page
    .locator("#source-list article")
    .filter({ has: page.getByRole("heading", { name: sourceTitle }) });
  await source.getByText("Import original text", { exact: true }).click();
  const offer = "the applicant has a confirmed offer of employment";
  const offerLine =
    offer +
    " and is employed in a job relevant to their academic qualifications or work experience that cannot be readily taken up by the local work force; and";
  const original = [
    sourceTitle,
    "Chinese residents of the Mainland who possess the specified experience may apply to come to work under the ASMTP.",
    offerLine,
  ].join("\n\n");
  await source
    .getByLabel("Original document or section locator")
    .fill("Private browser evidence fixture");
  await source.getByLabel("Exact source text").fill(original);
  await source.getByRole("button", { name: "Import snapshot" }).click();
  await expect(page.getByRole("status")).toContainText("Snapshot imported");

  const coverage = page.locator("#coverage-review");
  await coverage
    .getByText("Prepare an incremental coverage review", { exact: true })
    .click();
  await coverage.getByLabel("Catalogue pathway").selectOption("hk:asmtp");
  await coverage
    .getByRole("button", { name: "Add pathway to proposal" })
    .click();
  await coverage
    .getByLabel("Reason and limitations")
    .fill(
      "Review the confirmed Hong Kong offer condition only. Mainland residence status and other requirements remain unverified.",
    );
  await coverage
    .getByRole("combobox", { name: "Snapshot", exact: true })
    .selectOption({ index: 1 });
  const passage = coverage.getByRole("combobox", {
    name: "Paragraph",
    exact: true,
  });
  await expect(passage.locator("option")).toHaveCount(4);
  await passage.selectOption({ index: 3 });
  await expect(coverage.getByLabel("Exact excerpt")).toHaveValue(offerLine);
  await coverage.getByLabel("Exact excerpt").fill(offer);
  await coverage
    .getByRole("button", { name: "Prepare coverage proposal" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Incremental coverage proposal" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.getByRole("button", { name: "Start review" }).click();
  await page
    .getByLabel("Decision reason")
    .fill("Private browser review of a single source-bound condition.");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("button", { name: "Validate candidate" }).click();
  await page.getByRole("button", { name: "Publish validated version" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Publish", exact: true })
    .click();
  await expect(page.getByRole("status")).toHaveText("Rule version published.");
  const refreshed = (await (await page.request.get(`${api}/coverage`)).json())
    .data;
  expect(refreshed.parent.generation).toBe(parent.generation + 1);
  expect(
    refreshed.pathways.filter(
      (path: { recommendable: boolean }) => path.recommendable,
    ),
  ).toHaveLength(3);
  expect((await page.request.get("/api/v1/course-demo")).ok()).toBe(true);
  await page.getByRole("button", { name: "Sign out" }).click();
  expect((await page.request.get(`${api}/coverage`)).status()).toBe(401);
});

test("workspace mode preserves planning state and routes through server-authenticated review", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.goto("/assistant");
  const nav = page.locator(".workspace-header nav");
  const mode = nav.locator("summary");
  const home = nav.getByRole("link", { name: "User Agent home", exact: true });
  const course = page.locator('a[href^="/course-demo"]');
  await expect(course).toHaveCount(0);
  const exportUrl = "/api/v1/internal/policy/experiment/selection";
  const signIn = page.getByRole("heading", { name: "Reviewer sign in" });
  await expect(home).toHaveAttribute("href", "/assistant");
  await expect(nav.getByRole("link")).toHaveCount(2);
  await expect(
    nav.getByRole("link", { name: "Policy review", exact: true }),
  ).toHaveCount(0);
  await expect(mode).toHaveAccessibleName("Workspace mode: User");
  await expect(home).toHaveAttribute("aria-current", "page");
  await expect(
    page.getByRole("button", { name: "Browse pathways" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Load synthetic example" }).click();
  const profile = page.locator("#profile-summary");
  const message = "I am 28 years old.";
  await expect(
    page.getByRole("textbox", { name: "Message", exact: true }),
  ).toHaveValue(message);
  await page.getByRole("button", { name: "Send message" }).click();
  await page
    .getByRole("group", { name: "Suggestion for Age" })
    .getByRole("button", { name: "Accept suggestion" })
    .click();
  await expect(profile).toContainText("Age");
  const profileText = await profile.innerText();
  const planningSession = await page.evaluate(() =>
    sessionStorage.getItem("huarun.assistant.session"),
  );
  expect(planningSession).toBeTruthy();
  expect((await page.request.get(exportUrl)).status()).toBe(401);

  for (const retired of [
    "/course-demo",
    "/course-demo/",
    "/course-demo.html",
    "/course-demo?mode=reviewer",
  ]) {
    await page.goto(retired);
    await expect(page).toHaveURL(/\/assistant$/);
    await expect(profile).toHaveText(profileText, { useInnerText: true });
    await expect(page.locator("#messages")).toContainText(message);
    await expect(course).toHaveCount(0);
  }
  await expect(mode).toHaveAccessibleName("Workspace mode: User");
  await page.reload();
  await expect(mode).toHaveAccessibleName("Workspace mode: User");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(home).toBeVisible();
  await expect(mode).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await mode.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(
    nav.getByRole("link", { name: "User", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(mode).toBeFocused();
  await expect(
    nav.getByRole("link", { name: "User", exact: true }),
  ).toBeHidden();
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "User Agent", exact: true }).click();
  await expect(
    nav.getByRole("link", { name: "User", exact: true }),
  ).toBeHidden();
  await expect(mode).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(
    nav.getByRole("link", { name: "User", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    nav.getByRole("link", { name: "Reviewer", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/policy$/);
  await expect(signIn).toBeVisible();
  await expect(mode).toHaveAccessibleName("Workspace mode: Reviewer");
  await expect(
    nav.getByRole("link", { name: "Policy review", exact: true }),
  ).toHaveAttribute("aria-current", "page");

  await expect(course).toHaveCount(0);
  await page.goto("/course-demo?mode=reviewer");
  await expect(page).toHaveURL(/\/assistant$/);
  await page.reload();
  await expect(mode).toHaveAccessibleName("Workspace mode: Reviewer");
  expect((await page.request.get(exportUrl)).status()).toBe(401);
  await mode.click();
  await nav.getByRole("link", { name: "Reviewer", exact: true }).click();
  await expect(signIn).toBeVisible();
  await page
    .getByLabel("Reviewer passphrase")
    .fill(readFileSync(passphraseFile!, "utf8").trim());
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: "Official sources" }),
  ).toBeVisible();

  await home.click();
  await expect(page).toHaveURL(/\/assistant$/);
  await page.reload();
  await expect(mode).toHaveAccessibleName("Workspace mode: Reviewer");
  await mode.click();
  await nav.getByRole("link", { name: "Reviewer", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Official sources" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(signIn).toBeVisible();
  expect((await page.request.get(exportUrl)).status()).toBe(401);

  await mode.click();
  await nav.getByRole("link", { name: "User", exact: true }).click();
  await expect(page).toHaveURL(/\/assistant$/);
  await expect(profile).toHaveText(profileText, { useInnerText: true });
  await expect(page.locator("#messages")).toContainText(message);
  expect(
    await page.evaluate(() =>
      sessionStorage.getItem("huarun.assistant.session"),
    ),
  ).toBe(planningSession);
  await expect(mode).toHaveAccessibleName("Workspace mode: User");
  await expect(home).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
});

test("reviewer publishes an isolated simulation version, exports the review and restores the baseline", async ({
  page,
}) => {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" ||
      ["data:", "blob:"].includes(url.protocol)
      ? route.continue()
      : route.abort("blockedbyclient");
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?media=unavailable");
  await page.keyboard.press("Tab");
  await expect(page.locator("a.skip")).toBeFocused();
  await page.getByRole("button", { name: "Open menu" }).click();
  const menu = page.getByRole("dialog", { name: "HUARUN", exact: true });
  await expect(
    menu.getByRole("link", { name: "Policy review", exact: true }),
  ).toHaveCount(0);
  await menu.locator(".workspace-mode summary").click();
  await menu.getByRole("link", { name: "Reviewer", exact: true }).click();
  await expect(page).toHaveURL(/\/policy$/);
  await expect(
    page.getByRole("heading", { name: "Reviewer sign in" }),
  ).toBeVisible();
  expect(
    (
      await page.request.get("/api/v1/internal/policy/experiment/selection")
    ).status(),
  ).toBe(401);

  const password = readFileSync(passphraseFile!, "utf8").trim();
  await page.getByLabel("Reviewer passphrase").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: "Official sources" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Work permit for employees" }),
  ).toBeVisible();
  await expect(
    page.getByText("Sweden · Swedish Migration Agency"),
  ).toBeVisible();
  const sourceState = page.locator("#source-list .status-label").first();
  await expect(sourceState).toHaveText(/\S/);
  await expect(sourceState).toHaveCSS("border-top-style", "none");
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.getByLabel("Review scope").selectOption("demo");
  await page
    .getByRole("button", { name: "Initialize course scenario" })
    .click();
  await expect(
    page.getByText("The first synthetic course version is ready."),
  ).toBeVisible();

  const simulation = async (path: string) => {
    const response = await page.request.get("/api/v1/course-demo/" + path);
    expect(response.ok()).toBe(true);
    const { data } = await response.json();
    expect(data.mode).toBe("course_demo");
    return data;
  };
  const before = await simulation("screen?version=before&profile=target");
  expect(before.result.condition_states).toContainEqual(
    expect.objectContaining({
      rule_id: "main:sg-whp/req.age",
      status: "unmet",
    }),
  );

  await page
    .getByRole("button", { name: "Load Singapore age threshold" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Change · Singapore age threshold" }),
  ).toBeVisible();
  await expect(
    page
      .locator("#review-content .policy-diff > div")
      .last()
      .getByText(/Simulated eligibility: the modeled age is from 18 to 30/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Analyze change" }).click();
  await expect(
    page.getByRole("heading", { name: "Policy proposal" }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Start review" }).click();
  await page
    .getByLabel("Decision reason")
    .fill("Test review of the synthetic scenario.");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Publish validated version" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Validate candidate" }).click();
  await expect(
    page.getByText("Validation passed", { exact: true }).last(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Publish validated version" }).click();
  const publish = page.getByRole("dialog", { name: "Publish rule version?" });
  await publish.getByRole("button", { name: "Publish" }).click();
  await expect(
    page.getByText("Rule version published.", { exact: true }),
  ).toBeVisible();
  if (process.env.HUARUN_SCREENSHOTS) {
    await page.screenshot({
      path: process.env.HUARUN_SCREENSHOTS + "/policy-mobile.png",
      fullPage: true,
    });
    await page.setViewportSize({ width: 1360, height: 900 });
    await page.screenshot({
      path: process.env.HUARUN_SCREENSHOTS + "/policy-desktop.png",
      fullPage: true,
    });
  }

  const target = await simulation("compare?profile=target");
  expect(target.before.release_id).toBe(before.release_id);
  expect(target.after.release_id).not.toBe(before.release_id);
  expect(target.after.result.condition_states).toContainEqual(
    expect.objectContaining({ rule_id: "main:sg-whp/req.age", status: "met" }),
  );
  expect(target.changed_rule_ids).toEqual(["main:sg-whp/req.age"]);
  const control = await simulation("compare?profile=control");
  expect(control.changed_rule_ids).toEqual([]);

  await page.getByRole("button", { name: "Load export selections" }).click();
  await page
    .getByRole("group", { name: "Policy proposals", exact: true })
    .getByRole("checkbox")
    .first()
    .check();
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download selected JSON" }).click();
  const data = JSON.parse(
    readFileSync((await (await downloaded).path())!, "utf8"),
  );
  expect(data.policy_proposals[0].sample_id).toBe("sg-age-threshold");
  expect(data.policy_proposals[0].publication.release_id).toBeTruthy();
  expect(data.policy_proposals[0].snapshots[0].kind).toBe("synthetic");
  expect(JSON.stringify(data)).not.toContain(
    "Test review of the synthetic scenario.",
  );

  const completed = page
    .getByRole("group", { name: "Anonymous user tasks" })
    .getByRole("checkbox", { name: / · Completed$/ });
  if (await completed.count()) {
    await completed.first().check();
    const combined = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download selected JSON" }).click();
    const exported = JSON.parse(
      readFileSync((await (await combined).path())!, "utf8"),
    );
    expect(exported.user_tasks[0].status).toBe("completed");
    expect(
      exported.user_tasks[0].events.some(
        (event: { event_type: string }) =>
          event.event_type === "task_completed",
      ),
    ).toBe(true);
    expect(exported.policy_proposals[0].sample_id).toBe("sg-age-threshold");
  }
  await page
    .getByLabel("Restore reason")
    .fill("Restore the prior synthetic classroom version.");
  await page.getByRole("button", { name: "Restore this version" }).click();
  await page
    .getByRole("dialog", { name: "Restore rule version?" })
    .getByRole("button", { name: "Restore" })
    .click();
  await expect(page.getByText("Rule version restored.")).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("heading", { name: "Reviewer sign in" }),
  ).toBeVisible();
});

test("the initial genuine review UI binds original snapshots and leaves the decision pending", async ({
  page,
}) => {
  await page.goto("/policy");
  await page
    .getByLabel("Reviewer passphrase")
    .fill(readFileSync(passphraseFile!, "utf8").trim());
  await page.getByRole("button", { name: "Sign in" }).click();
  for (const [source, text] of [
    [
      "Top Talent Pass Scheme",
      "Private local test evidence. Category A checks the specified taxable employment or business income threshold for the preceding year.",
    ],
    [
      "Work permit for employees",
      "Private local test evidence. The employment contract must be signed by both you and your employer.",
    ],
  ] as const) {
    const card = page.locator("#source-list article").filter({
      has: page.getByRole("heading", { name: source, exact: true }),
    });
    await card.getByText("Register source", { exact: true }).click();
    await card.getByRole("button", { name: "Save registration" }).click();
    await expect(
      card.getByRole("button", { name: "Check source" }),
    ).toBeVisible();
    await card.getByText("Import original text", { exact: true }).click();
    await card
      .getByLabel("Original document or section locator")
      .fill("Private browser fixture only");
    await card.getByLabel("Exact source text").fill(text);
    await card.getByRole("button", { name: "Import snapshot" }).click();
    await expect(
      page.getByText(
        "Snapshot imported with its original text and supplied dates.",
      ),
    ).toBeVisible();
  }
  await page
    .getByText("Prepare first genuine publication", { exact: true })
    .click();
  const bootstrap = page.locator("#initial-review");
  await bootstrap
    .getByRole("checkbox", { name: /^Hong Kong · hk:ttps-a$/ })
    .check();
  await bootstrap
    .getByRole("checkbox", { name: /^Sweden · main:se-work$/ })
    .check();
  const snapshots = bootstrap.getByRole("combobox", {
    name: "Snapshot",
    exact: true,
  });
  const paragraphs = bootstrap.getByRole("combobox", {
    name: "Paragraph",
    exact: true,
  });
  await expect(snapshots).toHaveCount(2);
  await expect(paragraphs).toHaveCount(2);
  for (let index = 0; index < 2; index++) {
    await snapshots.nth(index).selectOption({ index: 1 });
    await expect(paragraphs.nth(index).locator("option")).toHaveCount(2);
    await paragraphs.nth(index).selectOption({ index: 1 });
  }
  await bootstrap
    .getByRole("button", { name: "Prepare initial review", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Initial publication proposal" }),
  ).toBeVisible();
  await expect(page.getByText("Pending review", { exact: true })).toBeVisible();
  await expect(
    page
      .locator("#review-content")
      .getByText(/Personal investment income and savings/),
  ).toBeVisible();
  await expect(
    page
      .locator("#review-content blockquote")
      .filter({ hasText: /employment contract must be signed by both/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Publish validated version" }),
  ).toHaveCount(0);
  expect((await page.request.get("/api/v1/releases/active")).status()).toBe(
    409,
  );
});

test("credits fit 390 pixels with the complete baseline hash and license links", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/credits");
  await expect(page.getByRole("heading", { name: "Credits" })).toBeVisible();
  await expect(
    page.getByText("29ce96e5cbf0f702e697bf7381fd7d3244fd7194", { exact: true }),
  ).toBeVisible();
  const dimensions = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  expect(dimensions.page).toBeLessThanOrEqual(dimensions.viewport);
  const link = page.getByRole("link", {
    name: "Apache License 2.0",
    exact: true,
  });
  await expect(link).toHaveAttribute("href", "/licenses/syncopate-apache.txt");
  expect(
    (await page.request.get("/licenses/syncopate-apache.txt")).status(),
  ).toBe(200);
});

test("a reviewer can inspect source repairs and prepare a registration without publishing", async ({
  page,
}) => {
  const url = "/api/v1/internal/policy/source-repairs";
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/policy#source-repairs");
  expect((await page.request.get(url)).status()).toBe(401);
  const panel = page.locator("#source-repairs");
  await expect(panel).not.toBeVisible();
  await page
    .getByLabel("Reviewer passphrase")
    .fill(readFileSync(passphraseFile!, "utf8").trim());
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(panel).toBeVisible();
  const { tasks } = (await (await page.request.get(url)).json())
    .data as import("../../shared/source-repair-queue.js").SourceRepairQueue;
  expect(tasks.length).toBeGreaterThan(0);
  const task = tasks.find((item) => item.pathways[0].candidate) ?? tasks[0];
  const path = task.pathways[0];
  const detail = panel.locator(`details[data-repair-id="${task.task_id}"]`);
  const inspect = async () => {
    const summary = panel.locator("#repair-list > details > summary");
    await expect(summary).toContainText(`Pending repairs (${tasks.length})`);
    await summary.click();
    await expect(panel.locator("[data-repair-id]")).toHaveCount(tasks.length);
    await detail.locator(":scope > summary").click();
    await expect(detail.getByText("HTTP 404", { exact: true })).toBeVisible();
    await expect(
      detail.getByText(task.observed_at, { exact: true }),
    ).toBeVisible();
    const broken = detail.getByText(task.url, { exact: true });
    await expect(broken).toBeVisible();
    expect(await broken.evaluate((node) => node.closest("a"))).toBeNull();
    for (const affected of task.pathways) {
      await expect(
        detail.getByText(affected.pathway_id, { exact: true }),
      ).toBeVisible();
      if (affected.candidate) {
        const candidate = detail
          .locator(`[data-pathway-id="${affected.pathway_id}"]`)
          .getByRole("link", { name: /Candidate/ });
        await expect(candidate).toHaveAttribute("href", affected.candidate.url);
        await expect(candidate).toHaveAttribute("target", "_blank");
      }
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  };
  await inspect();
  await page.reload();
  await inspect();
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") writes.push(r.url());
  });
  const prepare = detail
    .getByRole("button", { name: "Prepare registration" })
    .first();
  await prepare.click();
  const registration = page.locator("#additional-source");
  await expect(registration.getByLabel("Mapped pathway")).toHaveValue(
    path.pathway_id,
  );
  const address = registration.getByLabel("Exact HTTPS URL");
  await expect(address).toHaveValue(path.candidate?.url ?? "");
  await address.fill("https://example.test/draft");
  await prepare.click();
  await expect(address).toHaveValue("https://example.test/draft");
  expect(writes).toHaveLength(0);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(panel).not.toBeVisible();
  await expect(panel.locator("[data-repair-id]")).toHaveCount(0);
  expect((await page.request.get(url)).status()).toBe(401);
});

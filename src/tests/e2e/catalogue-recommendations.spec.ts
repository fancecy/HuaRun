import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test as base, type Page } from "@playwright/test";

// The default suite hosts a private replay. These cases use a separate built
// public app with an empty review history and a temporary local database.
const test = base.extend<{ publicUrl: string }>({
  publicUrl: async ({}, use) => {
    const { loadConfig } = await import("../../dist/server/server/config.js");
    const { createApp } = await import("../../dist/server/server/app.js");
    const dir = await mkdtemp(join(tmpdir(), "huarun-public-catalogue-"));
    try {
      const config = loadConfig({
        APP_ENV: "test",
        DATA_MODE: "published_only",
        LLM_PROVIDER: "mock",
        PUBLIC_CATALOGUE_RECOMMENDATIONS: "true",
        RUNTIME_DATA_DIR: dir,
      });
      const { app } = await createApp(config);
      try {
        config.origin = await app.listen({ host: "127.0.0.1", port: 0 });
        await use(config.origin);
      } finally {
        await app.close();
      }
    } finally {
      await rm(dir, { force: true, recursive: true });
    }
  },
});
const baseline = "Unreviewed";
const nzSource =
  "https://www.immigration.govt.nz/visas/china-working-holiday-visa/";
const headings = [
  "Ready now",
  "Preparation needed",
  "Not feasible under current rules",
];

test("reopening a saved global plan retires a local contract question without rerunning planning", async ({
  page,
  publicUrl,
}) => {
  const message = "我今年28岁，本科学历。我住在加拿大。";
  await plan(page, publicUrl, message, ["Age"], "zh");
  const transcript = page.locator("#messages .assistant p").last();
  const panel = page.locator(".triage-questions");
  const good = await panel.locator("p").first().innerText();
  const text = await transcript.innerText();
  expect(text).not.toContain(good);
  const prefix = text;
  const legacy = {
    field: "swedenSignedEmploymentAgreement",
    question: "请问，您和雇主是否都已签署在瑞典工作的雇佣合同？",
  };
  expect(text).not.toContain("瑞典");
  let keepGood = true;
  let newTurns = 0;
  page.on("request", (req) => {
    if (
      req.method() === "POST" &&
      new URL(req.url()).pathname.endsWith("/turns")
    )
      newTurns++;
  });
  const restore = /\/api\/v1\/sessions\/[^/?]+(?:\/turns\/[^/?]+)?(?:\?.*)?$/;
  // Simulate the old saved reply on read. All session, planning and update
  // operations still use the isolated public Mock app.
  await page.route(restore, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const json = await response.json();
    if (json.data?.conversation) {
      const last = json.data.conversation.messages.at(-1);
      if (last?.role === "assistant")
        last.text = prefix + legacy.question + (keepGood ? good : "");
    }
    if (json.data?.result?.triage) {
      const result = json.data.result;
      delete result.follow_up_policy_version;
      result.questions = keepGood ? [legacy, result.questions[0]] : [legacy];
    }
    await route.fulfill({ response, json });
  });
  await page.reload();
  await expect(page.locator("#messages .user p").last()).toHaveText(message);
  await expect(transcript).toHaveText(prefix);
  await expect(panel).toContainText(good);
  await expect(panel).not.toContainText("瑞典");
  const update = page.getByRole("button", {
    name: "Update follow-up questions",
  });
  await expect(update).toHaveCount(0);
  keepGood = false;
  await page.reload();
  await expect(update).toBeVisible();
  await expect(transcript).toHaveText(prefix);
  await expect(panel).toHaveCount(0);
  await expect(page.locator(".triage-scope")).toContainText("190 pathways");
  expect(newTurns).toBe(0);
  await page.unroute(restore);
  await update.click();
  await expect(panel).toBeVisible();
  const current = await panel.locator("p").first().innerText();
  await expect(transcript).not.toContainText(current);
  await expect(page.locator("#conversation")).toContainText(current);
  await expect(transcript).not.toContainText("瑞典");
  await expect(page.locator("#profile-summary")).toContainText("28");
  expect(newTurns).toBe(1);
});
const confirmText = "Confirm background and view paths";
async function plan(
  page: Page,
  url: string,
  message: string,
  fields: string[],
  lang: "en" | "zh",
) {
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === url
      ? route.continue()
      : route.abort("blockedbyclient"),
  );
  await page.goto(url + "/?motion=reduce&media=unavailable");
  await page.getByRole("link", { name: /^Start planning$/i }).click();
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill(message);
  await page.getByRole("button", { name: "Send message" }).click();
  for (const field of fields) {
    await expect(page.locator("#candidate-list")).toContainText(field);
  }
  const prompt = page.locator("#messages .assistant p").filter({
    hasText: lang === "zh" ? /请先确认/ : /Review the suggested profile/,
  });
  await expect(prompt).toHaveCount(1);
  await expect(prompt).toHaveAttribute("lang", lang);
  if (lang === "zh") {
    await page.reload();
    await expect(prompt).toHaveCount(1);
    await expect(page.locator("#messages .user p")).toHaveText(message);
  }
  await page.getByRole("button", { name: confirmText }).click();
  await expect(page.locator(".triage-group h3")).toHaveText(headings);
  await expect(prompt).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Show conditional results" }),
  ).toHaveCount(0);
  await expect(page.locator("#recommendations .triage-questions")).toHaveCount(
    0,
  );
  await expect(page.locator("#conversation .triage-questions h3")).toHaveText(
    "Refine your paths",
  );
  await expect(page.locator("#messages .assistant p").last()).toContainText(
    lang === "zh" ? "立即可行" : "Ready now",
  );
  await expect(page.locator("#conversation .triage-questions")).toContainText(
    lang === "en" ? /\?/ : /？/,
  );
  expect(
    await page.locator(".triage-questions > form").count(),
  ).toBeLessThanOrEqual(2);
  await expect(page.locator("#candidate-list .candidate")).toHaveCount(0);
  await expect(page.locator(".result-card").first()).toBeVisible();
  await expect(page.getByLabel("Model and data mode")).toHaveCount(0);
  await expect(
    page.getByText(/Mock model|DeepSeek ·|Full catalogue/i),
  ).toHaveCount(0);
  await expect(page.locator("#replay-hint")).toBeHidden();
  await expect(page.locator(".triage-scope")).toContainText(/\d+ pathways/);
}
async function expandSelection(page: Page, total: number) {
  const regions = page.locator(".triage-group");
  let count = 0;
  for (let i = 0; i < 3; i++) {
    const group = regions.nth(i);
    const expected = Number(await group.locator(".triage-count").innerText());
    count += expected;
    const rows = group.locator(".result-card");
    await expect(rows).toHaveCount(Math.min(2, expected));
    for (let n = 2; n < expected; n += 8) {
      await group.getByRole("button", { name: /Load more/ }).click();
      await expect(rows).toHaveCount(Math.min(n + 8, expected));
    }
    if (!expected) await expect(group.locator(".empty")).toBeVisible();
  }
  expect(count).toBe(total);
  const ids = await page
    .locator(".result-card")
    .evaluateAll((items) =>
      items.map((item) => item.getAttribute("data-pathway-id")),
    );
  expect(new Set(ids).size).toBe(total);
}

test("an English visitor compares New Zealand pathways and sees closure scope and sources", async ({
  page,
  publicUrl,
}) => {
  await page.setViewportSize({ width: 1360, height: 900 });
  await plan(
    page,
    publicUrl,
    "I am 28 years old. I have a bachelor's degree. I want to work in New Zealand.",
    ["Age", "Highest education", "Destinations of interest"],
    "en",
  );
  await expandSelection(page, 6);
  const cards = page.locator(".result-card");
  const historical = cards.filter({
    has: page.getByRole("heading", {
      name: "China Working Holiday Visa",
      exact: true,
    }),
  });
  await expect(historical).toContainText("Student opportunities");
  await expect(page.locator('[data-group="preparation_needed"]')).toContainText(
    "China Working Holiday Visa",
  );
  await expect(historical).toContainText(/closed when checked/i);
  await expect(historical.locator(".preparation-difficulty")).toHaveText(
    "Not rated",
  );
  await expect(historical.locator(".primary-source")).toHaveAttribute(
    "href",
    nzSource,
  );
  const candidate = page.locator('.result-card[data-pathway-id="main:nz-smc"]');
  await expect(candidate).toContainText("New Zealand");
  const url = (await candidate
    .locator(".primary-source")
    .getAttribute("href"))!;
  const level = await candidate.locator(".preparation-difficulty").innerText();
  await candidate.getByRole("button", { name: /Pathway details/ }).click();
  const dialog = page.locator("#resource-dialog");
  await expect(dialog).toContainText(baseline);
  await expect(dialog.locator(".primary-source")).toHaveAttribute("href", url);
  await expect(dialog.locator(".preparation-difficulty")).toHaveText(level);
  await expect(dialog.locator(".triage-reason")).toContainText("Next step");
  await expect(dialog).toContainText("Baseline factors");
  await dialog.getByRole("button", { name: "View policy evidence" }).click();
  await expect(dialog).toContainText(baseline);
  await expect(dialog.locator(".primary-source")).toHaveAttribute("href", url);
  await expect(dialog.locator(".preparation-difficulty")).toHaveText(level);
  await expect(
    dialog.getByRole("heading", { name: "Reviewed evidence" }),
  ).toHaveCount(0);
  await dialog.getByText("Version details").click();
  await expect(
    dialog.getByText("Catalogue commit", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByText("No reviewed release", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await candidate.getByRole("checkbox", { name: /for comparison$/ }).check();
  await historical.getByRole("checkbox", { name: /for comparison$/ }).check();
  await page
    .getByRole("button", { name: "Compare selected pathways (2)" })
    .click();
  await expect(dialog.getByRole("table")).not.toContainText("· Unreviewed");
  await expect(dialog.getByRole("table")).toContainText("Preparation needed");
  await expect(dialog.getByRole("table")).toContainText(/closed when checked/i);
  await expect(dialog.locator(".primary-source")).toHaveCount(2);
  const column = dialog
    .getByRole("columnheader")
    .filter({ hasText: "Skilled Migrant Category" });
  await expect(column.locator(".primary-source")).toHaveAttribute("href", url);
  await expect(column.locator(".preparation-difficulty")).toHaveText(level);
  await dialog
    .getByRole("columnheader")
    .filter({ hasText: "China Working Holiday Visa" })
    .getByRole("button", { name: "View evidence" })
    .click();
  await expect(
    dialog.getByRole("link", { name: "Source for this restriction" }).first(),
  ).toHaveAttribute("href", /^https:\/\/www\.immigration\.govt\.nz\//);
});

test("Chinese planning on mobile keeps a paginated, unverified public catalogue", async ({
  page,
  publicUrl,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await plan(
    page,
    publicUrl,
    "我今年28岁，本科学历。我住在加拿大，希望比较日本和德国。",
    ["Age", "Destinations of interest"],
    "zh",
  );
  const cards = page.locator(".result-card");
  await expandSelection(page, 18);
  await expect(page.locator(".triage-layout")).not.toContainText(
    "· Unreviewed",
  );
  await expect(page.locator(".triage-layout")).toContainText("Japan");
  await expect(page.locator(".triage-layout")).toContainText("Germany");
  await expect(page.locator("#results")).not.toContainText(
    "Meets modeled conditions",
  );
  const candidate = cards.first();
  await candidate.getByRole("button", { name: /Pathway details/ }).click();
  await expect(page.locator("#resource-dialog")).not.toContainText(
    "· Unreviewed",
  );
  await expect(page.locator("#resource-dialog .triage-reason")).toContainText(
    "Next step",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Search all destinations" }).click();
  await expect(page.locator(".triage-scope")).toContainText(
    "All destinations · 190 pathways",
  );
  await page.reload();
  await expect(page.locator(".triage-group h3")).toHaveText(headings);
  expect(
    (await page.locator(".triage-count").allTextContents()).reduce(
      (sum, n) => sum + Number(n),
      0,
    ),
  ).toBe(190);
  await expect(cards.first()).toBeVisible();
  expect(await cards.count()).toBeLessThanOrEqual(6);
  const prep = page
    .locator('[data-group="preparation_needed"] .result-card')
    .first();
  const closed = page
    .locator('[data-group="not_feasible"] .result-card')
    .first();
  await expect(closed.locator(".primary-source")).toHaveAttribute(
    "href",
    /^https:\/\//,
  );
  await prep.getByRole("checkbox", { name: /for comparison$/ }).check();
  await closed.getByRole("checkbox", { name: /for comparison$/ }).check();
  await page
    .getByRole("button", { name: "Compare selected pathways (2)" })
    .click();
  const compare = page.locator("#resource-dialog").getByRole("table");
  await expect(compare).toContainText("Preparation needed");
  await expect(compare).toContainText("Not feasible under current rules");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("preparation tiers select Compare across pages and retain checks after collapse", async ({
  page,
  publicUrl,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await plan(
    page,
    publicUrl,
    "I am 28 years old. I have a bachelor's degree.",
    ["Age"],
    "en",
  );
  const prep = page.locator('[data-group="preparation_needed"]');
  const toolbar = prep.getByRole("group", {
    name: "Select pathways for comparison by difficulty",
  });
  const control = (name: string) =>
    toolbar.getByRole("button", { name, exact: true });
  const selected = prep.locator("input[data-compare-pathway]:checked");
  const inputs = (tier: string) =>
    prep
      .locator(".result-card")
      .filter({
        has: page.locator(`.preparation-difficulty[data-level="${tier}"]`),
      })
      .getByRole("checkbox");
  const ids = (nodes: Element[]) =>
    nodes.map((n) => n.getAttribute("data-compare-pathway"));
  const selectedIds = () => selected.evaluateAll(ids);
  const compare = page.getByRole("button", {
    name: /Compare selected pathways/,
  });
  const count = (n: number) =>
    expect(compare).toHaveText(`Compare selected pathways (${n})`);
  const cards = prep.locator(".result-card");
  const more = prep.getByRole("button", { name: /Load more/ });
  const less = prep.getByRole("button", { name: "Show less" });
  await expect(toolbar.getByRole("button")).toHaveText([
    "Easy",
    "Moderate",
    "Hard",
    "Select all",
  ]);
  await expect(
    page.locator("#results").getByRole("checkbox", { name: /Candidate/ }),
  ).toHaveCount(0);
  await count(0);
  await expect(compare).toBeDisabled();
  let newTurns = 0;
  page.on("request", (req) => {
    if (req.method() === "POST" && req.url().endsWith("/turns")) newTurns++;
  });
  await expect(prep).toHaveAttribute("aria-busy", "false");
  await control("Hard").focus();
  await page.keyboard.press("Enter");
  await expect(control("Hard")).toBeFocused();
  await expect(control("Hard")).toHaveAttribute("aria-pressed", "true");
  await expect(compare).toBeEnabled();
  await expect(cards).toHaveCount(2);
  await expandSelection(page, 190);
  const hardIds = await inputs("hard").evaluateAll(ids);
  expect(hardIds.length).toBeGreaterThan(6);
  expect(await selectedIds()).toEqual(hardIds);
  await count(hardIds.length);
  const totalRated =
    (await inputs("easy").count()) +
    (await inputs("moderate").count()) +
    hardIds.length;
  await control("Moderate").click();
  await expect(selected).toHaveCount(
    hardIds.length + (await inputs("moderate").count()),
  );
  await control("Easy").click();
  await expect(control("Select all")).toHaveAttribute("aria-pressed", "true");
  await inputs("easy").first().uncheck();
  await expect(control("Easy")).toHaveAttribute("aria-pressed", "mixed");
  await expect(control("Select all")).toHaveAttribute("aria-pressed", "mixed");
  await control("Select all").click();
  await count(totalRated);
  const manual = inputs("not_rated").first();
  const other = page
    .locator('[data-group="not_feasible"]')
    .getByRole("checkbox")
    .first();
  await manual.check();
  await other.check();
  await control("Select all").click();
  await expect(selected).toHaveCount(1);
  await expect(manual).toBeChecked();
  await expect(other).toBeChecked();
  await count(2);
  await control("Hard").click();
  const pinned = await selectedIds();
  await expect(more).toHaveCount(0);
  await less.click();
  await expect(cards).toHaveCount(2);
  await expect(more).toBeFocused();
  await expect(other).toBeChecked();
  await count(pinned.length + 1);
  await more.click();
  await expect(cards).toHaveCount(10);
  const added = cards.nth(3).getByRole("checkbox");
  await added.check();
  await less.click();
  await count(pinned.length + 2);
  await more.click();
  await expect(added).toBeChecked();
  await added.uncheck();
  await page.reload();
  await expect(control("Hard")).toHaveAttribute("aria-pressed", "true");
  await count(pinned.length + 1);
  await expandSelection(page, 190);
  expect(await selectedIds()).toEqual(pinned);
  expect(newTurns).toBe(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("What next?");
  await page.getByRole("button", { name: "Send message" }).click();
  await count(0);
  await expect(control("Hard")).toHaveAttribute("aria-pressed", "false");
});

test("one-click clear retains the plan on failure and reconnects empty after deletion", async ({
  page,
  publicUrl,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const background = "I am 28 years old. I have a bachelor's degree.";
  await plan(page, publicUrl, background, ["Age"], "en");
  await page.getByRole("button", { name: "Hard", exact: true }).click();
  const compare = page.locator("[data-compare]");
  await expect(compare).toBeEnabled();
  const total = await compare.innerText();
  const editor = page.locator("#message");
  await editor.fill("My draft");
  const pointer = () =>
    page.evaluate(() => sessionStorage.getItem("huarun.assistant.session"));
  const old = await pointer();
  const clear = page
    .locator("#conversation")
    .getByRole("button", { name: "Clear session", exact: true });
  const fail = {
    status: 503,
    json: {
      error: { code: "SERVICE_UNAVAILABLE", message: "Please try again." },
    },
  };
  let deletes = 0,
    posts = 0,
    model = 0;
  await page.route(/\/api\/v1\/sessions(?:\/|$)/, async (route) => {
    const request = route.request();
    if (request.method() === "DELETE" && ++deletes === 1)
      return route.fulfill(fail);
    if (
      request.method() === "POST" &&
      request.url().endsWith("/sessions") &&
      ++posts === 1
    )
      return route.fulfill(fail);
    if (request.method() === "POST" && request.url().endsWith("/turns"))
      model++;
    return route.fallback();
  });
  await clear.click();
  await expect(page.locator("#notice-text")).toHaveText("Please try again.");
  expect(await pointer()).toBe(old);
  await expect(editor).toHaveValue("My draft");
  await expect(compare).toHaveText(total);
  await expect(page.locator("#messages")).toContainText(background);
  await clear.evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
  });
  const reconnect = page.getByRole("button", { name: "Reconnect" });
  await expect(reconnect).toBeVisible();
  await expect(clear).toBeDisabled();
  const empty = async () => {
    await expect(editor).toHaveValue("");
    await expect(
      page.locator(
        "#messages .user, #messages .assistant, .triage-questions, #profile-summary dt, .result-card, [data-compare]",
      ),
    ).toHaveCount(0);
    expect(
      await page.evaluate(() =>
        sessionStorage.getItem("huarun.assistant.pathwayCandidates"),
      ),
    ).toBeNull();
  };
  await empty();
  expect(await pointer()).toBeNull();
  await reconnect.click();
  await expect(clear).toBeEnabled();
  await expect(editor).toBeFocused();
  await expect(page.locator("#notice-text")).toHaveText("Session cleared.");
  const replacement = await pointer();
  expect(replacement).toBeTruthy();
  expect(replacement).not.toBe(old);
  expect(
    (await page.request.get(publicUrl + "/api/v1/sessions/" + old)).status(),
  ).toBe(404);
  await page.reload();
  await expect(clear).toBeEnabled();
  await empty();
  expect(await pointer()).toBe(replacement);
  expect([deletes, posts, model]).toEqual([2, 2, 0]);
  await editor.fill("I am 31 years old");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator("#candidate-list")).toContainText("31");
});

test("seven checked paths compare in pages of five and two even after their group collapses", async ({
  page,
  publicUrl,
}) => {
  await plan(
    page,
    publicUrl,
    "I am 28 years old. I have a bachelor's degree.",
    ["Age"],
    "en",
  );
  const prep = page.locator('[data-group="preparation_needed"]');
  await prep.getByRole("button", { name: /Load more/ }).click();
  const check = prep.getByRole("checkbox");
  await expect(check).toHaveCount(10);
  const expected = await check.evaluateAll((nodes) =>
    nodes.slice(0, 7).map((el) => el.getAttribute("data-compare-pathway")),
  );
  for (let i = 0; i < 7; i++) await check.nth(i).check();
  await prep.getByRole("button", { name: "Show less" }).click();
  const open = page.getByRole("button", {
    name: "Compare selected pathways (7)",
  });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Compare pathways" });
  const columns = dialog.locator("thead [data-pathway-id]");
  const previous = dialog.getByRole("button", { name: "Previous" });
  const next = dialog.getByRole("button", { name: "Next" });
  const actual = () =>
    columns.evaluateAll((nodes) =>
      nodes.map((n) => n.getAttribute("data-pathway-id")),
    );
  await expect(columns).toHaveCount(5);
  expect(await actual()).toEqual(expected.slice(0, 5));
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(columns).toHaveCount(2);
  expect(await actual()).toEqual(expected.slice(5));
  await expect(next).toBeDisabled();
  await previous.click();
  await expect(columns).toHaveCount(5);
  expect(await actual()).toEqual(expected.slice(0, 5));
  await expect(dialog).not.toContainText("· Unreviewed");
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
});

test("filtering a comparison uses destinations from its complete selection before pagination", async ({
  page,
  publicUrl,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await plan(
    page,
    publicUrl,
    "I am 28 years old. I have a bachelor's degree.",
    ["Age"],
    "en",
  );
  await expandSelection(page, 190);
  // Record the visible destination names and IDs independently of the filter.
  const paths = await page.locator(".result-card").evaluateAll((cards) =>
    cards.map((card) => ({
      id: card.getAttribute("data-pathway-id")!,
      label: card.querySelector("h4 + p")!.textContent!.split(" · ")[0],
    })),
  );
  const labels = [...new Set(paths.map((p) => p.label))];
  const same = labels.find(
    (label) => paths.filter((p) => p.label === label).length >= 7,
  )!;
  expect(same).toBeTruthy();
  const group = paths.filter((p) => p.label === same).slice(0, 7);
  const lone = paths.find((p) => p.label !== same)!;
  const third = paths.find((p) => p.label !== same && p.label !== lone.label)!;
  const selected = [...group, lone, third];
  for (const path of selected)
    await page.locator(`[data-compare-pathway="${path.id}"]`).check();
  const less = page
    .locator("#results")
    .getByRole("button", { name: "Show less" });
  while (await less.count()) await less.first().click();
  let newTurns = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/turns"))
      newTurns++;
  });
  const compare = page.getByRole("button", {
    name: "Compare selected pathways (9)",
  });
  await compare.click();
  const dialog = page.getByRole("dialog", { name: "Compare pathways" });
  const summary = dialog.locator(".comparison-destinations summary");
  const choice = (name: string) =>
    dialog.getByRole("checkbox", { name, exact: true });
  const reset = dialog.getByRole("button", {
    name: "All destinations",
    exact: true,
  });
  const nav = dialog.getByRole("navigation", { name: "Comparison pages" });
  const next = nav.getByRole("button", { name: "Next" });
  const columns = async (expected: typeof paths) => {
    await expect
      .poll(() =>
        dialog
          .locator("thead th[data-pathway-id]")
          .evaluateAll((nodes) =>
            nodes.map((n) => n.getAttribute("data-pathway-id")),
          ),
      )
      .toEqual(expected.map((p) => p.id));
  };
  await columns(selected.slice(0, 6));
  await expect(summary).toContainText("All destinations");
  await next.click();
  await columns(selected.slice(6));
  await summary.click();
  await expect(dialog.getByRole("checkbox")).toHaveCount(3);
  let failed = false;
  await page.route(/\/sessions\/[^/]+\/comparisons$/, async (route) => {
    if (
      !failed &&
      route.request().postDataJSON()?.display_pathway_id === lone.id
    ) {
      failed = true;
      return route.fulfill({
        status: 503,
        json: { error: { code: "SERVICE_UNAVAILABLE", message: "Try again." } },
      });
    }
    return route.fallback();
  });
  await choice(lone.label).focus();
  await page.keyboard.press("Space");
  await expect(choice(lone.label)).toBeFocused();
  await dialog.getByRole("button", { name: "Retry comparison" }).click();
  await columns([lone]);
  await expect(nav).toHaveCount(0);
  await expect(
    dialog.getByRole("rowheader", { name: "Language", exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "View evidence" }),
  ).toHaveCount(1);
  await expect(dialog.getByRole("checkbox")).toHaveCount(3);
  await choice(third.label).check();
  await columns([lone, third]);
  await reset.click();
  await columns(selected.slice(0, 6));
  await choice(same).check();
  await columns(group.slice(0, 5));
  await expect(nav).toContainText("of 7 · Page 1 of 2");
  await next.click();
  await columns(group.slice(5));
  await choice(same).uncheck();
  await columns(selected.slice(0, 6));
  await choice(third.label).check();
  await columns([third]);
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await page.keyboard.press("Escape");
  await expect(compare).toBeFocused();
  await compare.click();
  await expect(summary).toContainText("All destinations");
  await columns(selected.slice(0, 6));
  expect(newTurns).toBe(0);
});

test("catalogue expansion can be collapsed and resumed within the active filter", async ({
  page,
  publicUrl,
}) => {
  await page.goto(publicUrl + "/assistant");
  await page.getByRole("button", { name: "Browse pathways" }).click();
  const modal = page.getByRole("dialog", { name: "Browse pathways" });
  const module = modal.getByRole("combobox", { name: "Catalogue module" });
  await module.selectOption("main");
  const cards = modal.locator(".catalogue-card");
  const more = modal.getByRole("button", { name: /Load more/ });
  await more.click();
  await expect(cards).toHaveCount(24);
  const titles = await cards.locator("h3").allTextContents();
  await modal.getByRole("button", { name: "Show less" }).click();
  await expect(cards).toHaveCount(12);
  await expect(module).toHaveValue("main");
  await expect(more).toBeFocused();
  await more.click();
  await expect(cards.locator("h3")).toHaveText(titles);
  await expect(modal).not.toContainText("· Unreviewed");
});

test("preparation effort stays ordered across pages and pathways exclude broken links", async ({
  page,
  publicUrl,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await plan(
    page,
    publicUrl,
    "我今年28岁，本科学历。我住在加拿大。",
    ["Age"],
    "zh",
  );
  await expandSelection(page, 190);
  await expect(page.locator("#results")).not.toContainText(
    "Baseline reference · Current eligibility unverified",
  );
  const rows = await page.locator(".result-card").evaluateAll((cards) =>
    cards.map((card) => {
      const source = card.querySelector<HTMLAnchorElement>(".primary-source");
      return {
        id: card.getAttribute("data-pathway-id"),
        prepared: !!card.closest('[data-group="preparation_needed"]'),
        difficulty: card.querySelector(".preparation-difficulty")?.textContent,
        actionCount: card.querySelectorAll(".triage-reason > p").length,
        url: source?.href,
        sourceStatus: card.querySelector(".source-under-review")?.textContent,
        target: source?.target,
        rel: source?.rel,
      };
    }),
  );
  const levels = ["Easy", "Moderate", "Hard", "Not rated"];
  const failures: { url: string; final_url: string; pathway_ids: string[] }[] =
    JSON.parse(
      await readFile(
        new URL("../../shared/source-quarantine.json", import.meta.url),
        "utf8",
      ),
    );
  const address = (link: string) => {
    const url = new URL(link);
    url.hash = "";
    return url.href;
  };
  const denied = new Set(
    failures.flatMap((f) => [address(f.url), address(f.final_url)]),
  );
  const affected = new Set(failures.flatMap((f) => f.pathway_ids));
  const checkLinks = async (selector: string) => {
    const links = await page
      .locator(selector + " a[href]")
      .evaluateAll((anchors) =>
        anchors.map((a) => (a as HTMLAnchorElement).href),
      );
    for (const link of links)
      expect(denied.has(address(link)), link).toBe(false);
  };
  await checkLinks("#results");
  let previous = 0;
  for (const row of rows) {
    if (!row.url) {
      expect(affected.has(row.id!), row.id!).toBe(true);
      expect(row.sourceStatus).toBe("Source under review");
    } else {
      expect(row.url, row.id!).toMatch(/^https:\/\//);
      expect(row.target).toBe("_blank");
      expect(row.rel).toBe("noopener noreferrer");
    }
    if (row.prepared) {
      if (row.difficulty !== "Not rated")
        expect(row.actionCount, row.id!).toBe(1);
      const tier = levels.indexOf(row.difficulty!);
      expect(tier, row.id!).toBeGreaterThanOrEqual(previous);
      previous = tier;
    } else expect(row.difficulty).toBeUndefined();
  }
  const source = page.locator(
    '[data-pathway-id="main:nz-whv"] .primary-source',
  );
  await expect(source).toHaveAttribute("href", nzSource);
  // Intercept the destination to test the new tab without relying on the external site.
  await page
    .context()
    .route(nzSource, (route) =>
      route.fulfill({ status: 200, body: "Link opened" }),
    );
  const opened = page.context().waitForEvent("page");
  await source.click();
  const tab = await opened;
  await expect(tab).toHaveURL(nzSource);
  await tab.close();
  await expect(page.locator(".result-card")).toHaveCount(190);
  const impacted = rows.find((row) => affected.has(row.id!))!;
  expect(impacted).toBeDefined();
  const card = page.locator(`[data-pathway-id="${impacted.id}"]`);
  await card.getByRole("button", { name: /Pathway details/ }).click();
  await expect(page.locator("#resource-dialog .triage-reason")).toBeVisible();
  await checkLinks("#resource-dialog");
  await page.getByRole("button", { name: "View policy evidence" }).click();
  await expect(page.locator("#resource-dialog .triage-reason")).toBeVisible();
  await checkLinks("#resource-dialog");
  await page.keyboard.press("Escape");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  let planningTurns = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/turns"))
      planningTurns++;
  });
  await page.reload();
  const first = rows.find((row) => row.prepared)!;
  const saved = page
    .locator('[data-group="preparation_needed"] .result-card')
    .first();
  await expect(saved).toHaveAttribute("data-pathway-id", first.id!);
  await expect(saved.locator(".preparation-difficulty")).toHaveText(
    first.difficulty!,
  );
  await expect(saved.locator(".primary-source")).toHaveAttribute(
    "href",
    first.url!,
  );
  expect(planningTurns).toBe(0);
  // Simulate a missing alternative and a previously saved document with a fragment.
  await page.route(/\/api\/v1\/pathways\?/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.data.items[1].primary_source = null;
    json.data.items[2].primary_source = {
      url: failures[0].url + "#details",
      label: "Policy source",
    };
    await route.fulfill({ response, json });
  });
  await page.getByRole("button", { name: "Browse pathways" }).click();
  for (const index of [1, 2]) {
    const unresolved = page.locator(".catalogue-card").nth(index);
    await expect(unresolved).toContainText("Source under review");
    await expect(unresolved.locator("a")).toHaveCount(0);
  }
  await checkLinks("#resource-dialog");
  const entry = page.locator(".catalogue-card").first();
  const href = (await entry.locator(".primary-source").getAttribute("href"))!;
  await entry.getByRole("button", { name: "Catalogue details" }).click();
  await expect(
    page.locator("#resource-dialog .primary-source"),
  ).toHaveAttribute("href", href);
});

test("a visitor answers offer, skills and funds directly in Conversation", async ({
  page,
  publicUrl,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await plan(
    page,
    publicUrl,
    "I am 28 years old. I have a bachelor's degree. I want to work in New Zealand.",
    ["Age"],
    "en",
  );
  const panel = page.locator("#conversation .triage-questions");
  const profile = page.locator("#profile-summary");
  const answer = (field: string) =>
    panel.locator(`form[data-field="${field}"]`);
  const offer = answer("hasOffer");
  const question = await offer.locator(".follow-up-prompt").innerText();
  await expect(page.locator("#messages .assistant").last()).not.toContainText(
    question,
  );
  await expect(
    offer.getByRole("button", { name: "Yes", exact: true }),
  ).toBeVisible();
  await offer.getByRole("button", { name: "No", exact: true }).click();
  await expect(
    profile.getByText("Work or training offer", { exact: true }),
  ).toBeVisible();
  await expect(profile.getByText("No", { exact: true })).toBeVisible();
  await expect(offer).toHaveCount(0);
  const skills = answer("skills");
  await skills.getByLabel("Technology", { exact: true }).check();
  await skills.getByLabel("Engineering", { exact: true }).check();
  await expect(profile).not.toContainText("Technology");
  await skills.getByRole("button", { name: "Apply answer" }).click();
  await expect(profile).toContainText("Technology, Engineering");
  const funds = answer("funds");
  await funds.getByLabel("Amount").fill("18000");
  await funds.getByRole("button", { name: "Apply answer" }).click();
  await expect(funds.getByRole("alert")).toContainText("Check your answer");
  await expect(profile).not.toContainText("18000");
  await funds.getByLabel("Currency").selectOption({ label: "USD" });
  await funds.getByRole("button", { name: "Apply answer" }).click();
  await expect(profile).toContainText("USD 18000");
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeEnabled();
  await expect(page.locator("#results .stale")).toHaveCount(0);
  await expect(page.locator("#results .triage-scope")).toContainText(
    "New Zealand · 6 pathways",
  );
  await expect(page.locator("#profile-dialog")).not.toBeVisible();
  await page.reload();
  await expect(profile).toContainText("USD 18000");
  await expect(profile).toContainText("Technology, Engineering");
  await expect(funds).toHaveCount(0);
  await expect(page.locator(".triage-group h3")).toHaveText(headings);
});

test("short language switches affect only assistant replies and prompts", async ({
  page,
  publicUrl,
}) => {
  await plan(
    page,
    publicUrl,
    "我今年28岁，本科学历。我住在加拿大。",
    ["Age"],
    "zh",
  );
  const dialogue = page.locator("#messages .assistant").last();
  for (const [input, caption] of [
    ["What next?", "Ready now"],
    ["还有呢？", "立即可行"],
  ]) {
    await page
      .getByRole("textbox", { name: "Message", exact: true })
      .fill(input);
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(dialogue).toContainText(caption);
    await expect(page.locator(".triage-group h3")).toHaveText(headings);
    await expect(page.locator(".triage-reason").first()).toContainText(
      /Next step|Easy|Moderate|Hard/,
    );
    await expect(page.locator("#profile-summary")).toContainText("Age");
    if (input === "What next?")
      await expect(
        page.locator("#conversation .follow-up-prompt").first(),
      ).toContainText(/\?/);
  }
});

test("only visible suggestions enter broad planning and one declined answer keeps paths available", async ({
  page,
  publicUrl,
}) => {
  await page.goto(publicUrl + "/assistant");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("I am 28 years old. I have a bachelor's degree.");
  await page.getByRole("button", { name: "Send message" }).click();
  const age = page.getByRole("group", {
    name: "Suggestion for Age",
    exact: true,
  });
  await age.getByRole("button", { name: "Discard suggestion" }).click();
  await expect(age).toHaveCount(0);
  await expect(page.locator(".triage-group")).toHaveCount(0);
  await page.getByRole("button", { name: confirmText }).click();
  await expect(page.locator("#profile-summary")).toContainText("Bachelor");
  await expect(page.locator("#profile-summary")).not.toContainText("28");
  const scope = page.locator(".triage-scope");
  await expect(scope).toContainText("All destinations · 190 pathways");
  const question = page.locator(".triage-questions > form").first();
  await expect(question).toBeVisible();
  const previous = await question.locator("p").innerText();
  await question.getByRole("button", { name: "Prefer not to answer" }).click();
  await expect(page.locator("#profile-summary")).toContainText(
    "Prefer not to answer",
  );
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeEnabled();
  await expect(page.locator("#results .stale")).toHaveCount(0);
  await expect(
    page.locator(".triage-questions").getByText(previous, { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".triage-group h3")).toHaveText(headings);
  await expect(scope).toContainText("190 pathways");
});

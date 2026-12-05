import { mkdtemp, rm } from "node:fs/promises";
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
const baseline = "Baseline reference · Current eligibility unverified";
const zhBaseline = "基线参考 · 当前资格未经核实";
const headings = {
  en: ["Ready now", "Preparation needed", "Not feasible under current rules"],
  zh: ["立即可行", "需要准备", "已经不可能"],
};
const confirmText = {
  en: "Confirm background and view paths",
  zh: "确认背景并查看路径",
};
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
  await page.getByRole("button", { name: confirmText[lang] }).click();
  await expect(page.locator(".triage-group h3")).toHaveText(headings[lang]);
  await expect(
    page.getByRole("button", { name: "Show conditional results" }),
  ).toHaveCount(0);
  await expect(page.locator(".triage-questions")).toContainText(
    lang === "en" ? /\?/ : /？/,
  );
  expect(
    await page.locator(".triage-questions > div").count(),
  ).toBeLessThanOrEqual(2);
  await expect(page.locator("#candidate-list .candidate")).toHaveCount(0);
  await expect(page.locator(".result-card").first()).toBeVisible();
  await expect(page.locator("#mode")).toContainText("Full catalogue");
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
      await group.getByRole("button", { name: /Load more|加载更多/ }).click();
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
  await expect(historical).toContainText(
    "Applications closed within the following scope",
  );
  const candidate = cards.filter({ hasText: baseline }).first();
  await expect(candidate).toContainText("New Zealand");
  await candidate.getByRole("button", { name: /Pathway details/ }).click();
  const dialog = page.locator("#resource-dialog");
  await expect(dialog).toContainText(baseline);
  await expect(dialog.locator(".triage-reason")).toContainText("Next step");
  await expect(dialog).toContainText("Baseline factors");
  await dialog.getByRole("button", { name: "View policy evidence" }).click();
  await expect(dialog).toContainText(baseline);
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
  await candidate.getByRole("checkbox").check();
  await historical.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "Compare selected pathways (2)" })
    .click();
  await expect(dialog.getByRole("table")).toContainText(baseline);
  await expect(dialog.getByRole("table")).toContainText("Preparation needed");
  await expect(dialog.getByRole("table")).toContainText(
    "Applications closed within the following scope",
  );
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
    ["年龄", "意向目的地"],
    "zh",
  );
  const cards = page.locator(".result-card");
  await expandSelection(page, 18);
  await expect(page.locator(".triage-layout")).toContainText(zhBaseline);
  await expect(page.locator(".triage-layout")).toContainText("日本");
  await expect(page.locator(".triage-layout")).toContainText("德国");
  await expect(page.locator("#results")).not.toContainText(
    "Meets modeled conditions",
  );
  const candidate = cards.filter({ hasText: zhBaseline }).first();
  await candidate.getByRole("button", { name: /路径详情/ }).click();
  await expect(page.locator("#resource-dialog")).toContainText(zhBaseline);
  await expect(page.locator("#resource-dialog .triage-reason")).toContainText(
    "下一步",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "查看所有目的地" }).click();
  await expect(page.locator(".triage-scope")).toContainText(
    "所有目的地 · 190 条路径",
  );
  await page.reload();
  await expect(page.locator(".triage-group h3")).toHaveText(headings.zh);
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
  await expect(closed.locator(".triage-reason a").first()).toHaveAttribute(
    "href",
    /^https:\/\//,
  );
  await prep.getByRole("checkbox").check();
  await closed.getByRole("checkbox").check();
  await page.getByRole("button", { name: "比较已选路径（2）" }).click();
  const compare = page.locator("#resource-dialog").getByRole("table");
  await expect(compare).toContainText("需要准备");
  await expect(compare).toContainText("已经不可能");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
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
  await page.getByRole("button", { name: confirmText.en }).click();
  await expect(page.locator("#profile-summary")).toContainText("Bachelor");
  await expect(page.locator("#profile-summary")).not.toContainText("28");
  const scope = page.locator(".triage-scope");
  await expect(scope).toContainText("All destinations · 190 pathways");
  const question = page.locator(".triage-questions > div").first();
  await expect(question).toBeVisible();
  const previous = await question.locator("p").innerText();
  await question.getByRole("button", { name: "Answer", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Save answer and update paths" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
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
  await expect(page.locator(".triage-group h3")).toHaveText(headings.en);
  await expect(scope).toContainText("190 pathways");
});

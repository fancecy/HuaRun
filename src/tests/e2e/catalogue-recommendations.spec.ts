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
async function plan(
  page: Page,
  url: string,
  message: string,
  fields: string[],
  question: RegExp,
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
    const group = page.getByRole("group", {
      name: `Suggestion for ${field}`,
      exact: true,
    });
    await group.getByRole("button", { name: "Accept suggestion" }).click();
    await expect(group).toHaveCount(0);
  }
  await page.getByRole("button", { name: "Continue planning" }).click();
  await expect(page.locator("#messages .assistant").last()).toContainText(
    question,
  );
  await page.getByRole("button", { name: "Show conditional results" }).click();
  await expect(page.locator(".result-card").first()).toBeVisible();
  await expect(page.locator("#mode")).toContainText("Full catalogue");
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
    /\?/,
  );
  const cards = page.locator(".result-card");
  const historical = cards.filter({
    has: page.getByRole("heading", {
      name: "China Working Holiday Visa",
      exact: true,
    }),
  });
  await expect(historical).toContainText("Student opportunities");
  await expect(historical).toContainText(
    "Applications closed within the following scope",
  );
  const candidate = cards.filter({ hasText: baseline }).first();
  await expect(candidate).toContainText("New Zealand");
  await candidate.getByRole("button", { name: /Pathway details/ }).click();
  const dialog = page.locator("#resource-dialog");
  await expect(dialog).toContainText(baseline);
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
    "我住在加拿大，希望比较日本和德国。",
    ["Destinations of interest"],
    /[？]/,
  );
  const cards = page.locator(".result-card");
  await expect(cards).toHaveCount(8);
  await expect(page.locator("#results")).toContainText(baseline);
  await page.getByRole("button", { name: "Load more recommendations" }).click();
  await expect(cards).toHaveCount(16);
  await expect(page.locator("#results")).toContainText("Japan");
  await expect(page.locator("#results")).toContainText("Germany");
  await expect(page.locator("#results")).not.toContainText(
    "Meets modeled conditions",
  );
  const candidate = cards.filter({ hasText: baseline }).first();
  await candidate.getByRole("button", { name: /Pathway details/ }).click();
  await expect(page.locator("#resource-dialog")).toContainText(baseline);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

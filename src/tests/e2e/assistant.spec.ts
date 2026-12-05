import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" ||
      url.protocol === "data:" ||
      url.protocol === "blob:"
      ? route.continue()
      : route.abort("blockedbyclient");
  });
});

test("Conversation stays left of a populated profile at 624px and stacks first at 390px", async ({
  page,
}) => {
  await page.goto("/assistant");
  await page
    .getByRole("button", { name: "Load synthetic example", exact: true })
    .click();
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await page
    .getByRole("group", { name: "Suggestion for Age", exact: true })
    .getByRole("button", { name: "Accept suggestion", exact: true })
    .click();
  await expect(page.locator("#profile-summary")).toContainText(
    "Highest education",
  );
  await expect(page.locator("#profile-summary")).toContainText("28");
  for (const width of [1360, 820, 624, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const conversation = await page.locator("#conversation").boundingBox();
    const profile = await page.locator("#profile").boundingBox();
    expect(conversation).toBeTruthy();
    expect(profile).toBeTruthy();
    if (width > 600) {
      expect(conversation!.x + conversation!.width).toBeLessThanOrEqual(
        profile!.x,
      );
      expect(Math.abs(conversation!.y - profile!.y)).toBeLessThan(2);
      expect(conversation!.width).toBeGreaterThan(280);
      expect(profile!.width).toBeGreaterThanOrEqual(256);
    } else
      expect(profile!.y).toBeGreaterThan(
        conversation!.y + conversation!.height,
      );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});

test("Safari assistant restores a confirmed profile and compares two actual recommendations", async ({
  page,
}) => {
  await page.goto("/?motion=reduce&media=unavailable");
  await page.getByRole("link", { name: /^Start planning$/i }).click();
  await expect(page).toHaveURL(/\/assistant$/);
  await expect(
    page.getByRole("heading", { name: "Conversation", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Model and data mode")).toContainText(
    "Synthetic inputs only",
  );
  await expect(page.getByLabel("Model and data mode")).toHaveCSS(
    "border-top-style",
    "none",
  );
  await page.getByRole("button", { name: "Load synthetic example" }).click();
  await expect(
    page.getByRole("textbox", { name: "Message", exact: true }),
  ).toHaveValue("I am 28 years old.");
  await page.getByRole("button", { name: "Send message" }).click();
  const age = page.getByRole("group", { name: "Suggestion for Age" });
  await expect(
    age.getByRole("button", { name: "Accept suggestion" }),
  ).toBeFocused();
  await page.reload();
  await age.getByRole("button", { name: "Accept suggestion" }).click();
  const resume = page.getByRole("button", { name: "Continue planning" });
  await expect(resume).toBeFocused();
  await resume.click();
  await expect(page.locator("#messages")).toContainText(
    "available funds and their currency",
  );
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("I have saved USD 30,000 as my available funds.");
  await page.getByRole("button", { name: "Send message" }).click();
  await page
    .getByRole("group", { name: "Suggestion for Available funds" })
    .getByRole("button", { name: "Accept suggestion" })
    .click();
  await resume.click();
  await expect(page.getByText("Showing 2 of 2 pathways")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send message" })).toHaveCSS(
    "border-radius",
    "7px",
  );
  await expect(
    page.getByRole("textbox", { name: "Message", exact: true }),
  ).toHaveCSS("border-radius", "7px");
  await expect(page.locator(".result-card").first()).toHaveCSS(
    "border-radius",
    "10px",
  );
  if (process.env.HUARUN_SCREENSHOTS) {
    const evidence = process.env.HUARUN_SCREENSHOTS;
    const original = page.viewportSize()!;
    await page.setViewportSize({ width: 1360, height: 900 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(
      page.getByRole("heading", { name: "User Agent", exact: true }),
    ).toBeVisible();
    await page.screenshot({ path: evidence + "/assistant-desktop-top.png" });
    await page
      .locator("#results")
      .getByRole("heading", { level: 3 })
      .first()
      .scrollIntoViewIfNeeded();
    await expect(
      page.locator("#results").getByRole("heading", { level: 3 }).first(),
    ).toBeInViewport();
    await page.screenshot({
      path: evidence + "/assistant-desktop-results.png",
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page
      .locator("#results")
      .getByRole("heading", { level: 3 })
      .first()
      .scrollIntoViewIfNeeded();
    await page.screenshot({ path: evidence + "/assistant-mobile-results.png" });
    await page.setViewportSize(original);
  }
  await expect(
    page
      .locator("#results")
      .getByRole("button", { name: "Mark task complete" }),
  ).toBeVisible();
  const selectors = page.getByRole("checkbox", {
    name: /^Select .* for comparison$/,
  });
  await expect(selectors).toHaveCount(2);
  await selectors.nth(0).check();
  await selectors.nth(1).check();
  await page
    .getByRole("button", { name: "Compare selected pathways (2)", exact: true })
    .click();
  const comparison = page.getByRole("dialog", { name: "Compare pathways" });
  await expect(
    comparison.getByRole("table").getByRole("columnheader"),
  ).toHaveCount(3);
  await expect(
    comparison.getByRole("rowheader", { name: "Language", exact: true }),
  ).toBeVisible();
  await expect(
    comparison.getByText("Available balance", { exact: true }),
  ).toHaveCount(0);
  await expect(comparison.getByText("Task marked complete.")).toHaveCount(0);
  const completed = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith("/experiment/events") &&
      response.request().method() === "POST" &&
      response.request().postDataJSON().event_type === "task_completed",
  );
  await comparison.getByRole("button", { name: "Mark task complete" }).click();
  const completion = await completed;
  expect(completion.status()).toBe(200);
  expect(completion.request().postDataJSON().target).toBe("comparison");
  expect((await completion.json()).data.completed_at).toBeTruthy();
  await expect(comparison.getByText("Task marked complete.")).toBeFocused();
  await page.keyboard.press("Escape");
  const sourceButton = page
    .getByRole("button", { name: /^View evidence for / })
    .first();
  await sourceButton.click();
  const evidence = page.getByRole("dialog", { name: "Policy evidence" });
  await expect(
    evidence.getByRole("heading", { name: "Rule-to-source mapping" }),
  ).toBeVisible();
  await expect(evidence.getByText(/Unreviewed baseline/).first()).toBeVisible();
  await expect(
    evidence.locator(".source-row").first().getByRole("link"),
  ).toBeVisible();
  await expect(
    evidence
      .locator(".source-row")
      .getByText(/· Unreviewed baseline$/)
      .first(),
  ).toBeVisible();
  await expect(
    evidence.getByText(
      /Unreviewed baseline · Not reviewed|Reviewed · Reviewed/,
    ),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(sourceButton).toBeFocused();

  const results = page.locator("#results");
  const originalTitles = await results
    .getByRole("heading", { level: 3 })
    .allTextContents();
  const version = await results
    .getByText(/^Baseline .* · As of /)
    .textContent();
  const draft = "I have 90 years of experience.";
  const message = page.getByRole("textbox", { name: "Message", exact: true });
  await message.fill(draft);
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator("#notice")).toContainText(
    "The response could not be validated.",
  );
  await expect(message).toHaveValue(draft);
  const previous = results.getByText(
    "Showing previous results. The latest request failed.",
  );
  await expect(previous).toBeVisible();
  expect(
    await results.getByRole("heading", { level: 3 }).allTextContents(),
  ).toEqual(originalTitles);
  await expect(results.getByText(version!, { exact: true })).toBeVisible();

  await page.reload();
  await expect(results.getByText("Task marked complete.")).toBeVisible();
  await expect(
    results.getByRole("button", { name: "Mark task complete" }),
  ).toHaveCount(0);
  await expect(previous).toBeVisible();
  expect(
    await results.getByRole("heading", { level: 3 }).allTextContents(),
  ).toEqual(originalTitles);
  await expect(results.getByText(version!, { exact: true })).toBeVisible();
  await expect(sourceButton).toBeEnabled();
});

test("direct mobile entry has a keyboard skip target and a working Foundation return", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/assistant");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to conversation" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("region", { name: "Conversation", exact: true }),
  ).toBeFocused();
  expect(
    await page
      .locator("body")
      .evaluate(
        (body) => body.scrollWidth <= document.documentElement.clientWidth,
      ),
  ).toBe(true);
  await page.goto("/workspace.html");
  await expect(
    page.getByRole("navigation", { name: "Main navigation", exact: true }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("link", { name: "User Agent home", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Close workspace/ }).click();
  await expect(page).toHaveURL(/\/assistant$/);
  await expect(
    page.getByRole("heading", { name: "Conversation", exact: true }),
  ).toBeVisible();
});

test("clearing the conversation deletes the saved session and refresh restores only its replacement", async ({
  page,
}) => {
  const waitForSession = () =>
    page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v1/sessions" &&
        response.request().method() === "POST" &&
        response.status() === 201,
    );
  const initial = waitForSession();
  await page.goto("/assistant");
  const original = (await (await initial).json()).data.session_id;
  await page.getByRole("button", { name: "Load synthetic example" }).click();
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByRole("group", { name: "Suggestion for Age" }),
  ).toBeVisible();

  await page
    .getByRole("button", { name: "Clear conversation", exact: true })
    .click();
  const cleared = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/sessions/" + original &&
      response.request().method() === "DELETE",
  );
  const replacement = waitForSession();
  await page
    .getByRole("dialog", { name: "Clear this conversation?" })
    .getByRole("button", { name: "Clear conversation", exact: true })
    .click();
  const deletion = await cleared;
  expect(deletion.status()).toBe(204);
  const headers = deletion.request().headers();
  expect(headers["x-csrf-token"]).toBeTruthy();
  expect(headers["if-match"]).toBeTruthy();
  const next = (await (await replacement).json()).data.session_id;
  expect(next).not.toBe(original);
  expect(
    (await page.request.get("/api/v1/sessions/" + original)).status(),
  ).toBe(404);

  await page.reload();
  await expect
    .poll(() =>
      page.evaluate(() => sessionStorage.getItem("huarun.assistant.session")),
    )
    .toBe(next);
  await expect(
    page.getByRole("button", { name: "Edit profile" }),
  ).toBeEnabled();
  await expect(page.getByText("No confirmed information yet.")).toBeVisible();
  await expect(page.locator("#messages")).not.toContainText(
    "I am 28 years old.",
  );
});

test("normal Assistant editor saves exact and ranged ages outside the old limits", async ({
  page,
}) => {
  await page.goto("/assistant");
  const open = page.getByRole("button", { name: "Edit profile" });
  const drawer = page.getByRole("dialog", { name: "Edit profile" });
  for (const value of [14, 81]) {
    await open.click();
    await drawer.getByLabel("Profile field").selectOption("age");
    await drawer.getByLabel("Information status").selectOption("known");
    const age = drawer.getByRole("spinbutton");
    expect(await age.getAttribute("max")).toBeNull();
    await age.fill(String(value));
    await drawer.getByRole("button", { name: "Save profile" }).click();
    await expect(drawer).toBeHidden();
    await page.reload();
    await expect(page.locator("#profile-summary")).toContainText(String(value));
  }
  await open.click();
  await drawer.getByLabel("Profile field").selectOption("age");
  await drawer.getByLabel("Value format").selectOption({ label: "Range" });
  const fields = drawer.getByRole("spinbutton");
  await fields.nth(0).fill("14");
  await fields.nth(1).fill("81");
  await drawer.getByRole("button", { name: "Save profile" }).click();
  await expect(drawer).toBeHidden();
  await page.reload();
  await expect(page.locator("#profile-summary")).toContainText(
    /14\s*[–-]\s*81/,
  );
});

import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page }) => {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (
      url.hostname === "127.0.0.1" ||
      url.protocol === "data:" ||
      url.protocol === "blob:"
    )
      return route.continue();
    return route.abort("blockedbyclient");
  });
});
for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`planning entry respects ${reducedMotion} and browser history`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await page.addInitScript(() => {
      window.addEventListener("pagereveal", async ({ viewTransition }) => {
        const data = document.documentElement.dataset;
        data.entryAnimation = "none";
        if (viewTransition) {
          data.entryAnimation = "pending";
          try {
            await viewTransition.ready;
            data.entryAnimation = document
              .getAnimations()
              .filter((a): a is CSSAnimation => a instanceof CSSAnimation)
              .map((a) => a.animationName)
              .join(" ");
          } catch {
            data.entryAnimation = "none";
          }
        }
      });
    });
    await page.goto("/");
    const canObserve = await page.evaluate(
      () => "onpagereveal" in window && "onpageswap" in window,
    );
    const animation = page.locator("html");
    const start = page.getByRole("link", { name: /^Start planning$/i });
    await start.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/assistant$/);
    if (canObserve)
      await expect(animation).toHaveAttribute(
        "data-entry-animation",
        reducedMotion === "reduce" ? "none" : /planning-enter/,
      );
    await expect(
      page.getByRole("button", { name: "Send message" }),
    ).toBeEnabled();
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    if (canObserve)
      await expect(animation).toHaveAttribute("data-entry-animation", "none");
    await page.goForward();
    await expect(page).toHaveURL(/\/assistant$/);
    if (canObserve)
      await expect(animation).toHaveAttribute("data-entry-animation", "none");
  });
}

test("User navigation hides Policy review until Reviewer mode is explicitly selected across cover and workspace", async ({
  page,
}) => {
  for (const width of [1360, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/assistant");
    const nav = page.locator(".workspace-header nav");
    await expect(nav.locator("summary")).toHaveAccessibleName(
      "Workspace mode: User",
    );
    await expect(
      nav.getByRole("link", { name: "Policy review", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Send message", exact: true }),
    ).toBeEnabled();
    const session = await page.evaluate(() =>
      sessionStorage.getItem("huarun.assistant.session"),
    );
    expect(session).toBeTruthy();
    expect(
      (
        await page.request.get("/api/v1/internal/policy/experiment/selection")
      ).status(),
    ).toBe(401);
    await nav.locator("summary").click();
    await nav.getByRole("link", { name: "Reviewer", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Reviewer sign in", exact: true }),
    ).toBeVisible();
    await expect(
      nav.getByRole("link", { name: "Policy review", exact: true }),
    ).toBeVisible();
    expect(
      (
        await page.request.get("/api/v1/internal/policy/experiment/selection")
      ).status(),
    ).toBe(401);
    await nav.getByRole("link", { name: "HuaRun home", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute(
      "data-workspace-mode",
      "reviewer",
    );
    await page.getByRole("button", { name: "Open menu", exact: true }).click();
    const menu = page.locator("#menu-layer");
    await expect(
      menu.getByRole("link", { name: "Policy review", exact: true }),
    ).toBeVisible();
    await menu.locator(".workspace-mode summary").click();
    await menu.getByRole("link", { name: "User", exact: true }).click();
    await expect(nav.locator("summary")).toHaveAccessibleName(
      "Workspace mode: User",
    );
    expect(
      await page.evaluate(() =>
        sessionStorage.getItem("huarun.assistant.session"),
      ),
    ).toBe(session);
    await page.goto("/");
    await expect(page.locator("[data-reviewer-only]:visible")).toHaveCount(0);
    await page.getByRole("button", { name: "Open menu", exact: true }).click();
    await expect(
      menu.getByRole("link", { name: "Policy review", exact: true }),
    ).toHaveCount(0);
    await menu
      .getByRole("button", { name: "Foundation workbench", exact: true })
      .click();
    const frame = page.frameLocator("#app-frame");
    await expect(
      frame.getByRole("heading", { name: "Foundation workbench", exact: true }),
    ).toBeVisible();
    await expect(
      frame.getByRole("link", { name: "Policy review", exact: true }),
    ).toHaveCount(0);
    await frame.locator("#close-workspace").click();
    await expect(page.locator("#app-layer")).not.toBeVisible();
  }
});
test("Safari homepage, keyboard/Escape, real HTTP mock pipeline and full catalogue", async ({
  page,
}) => {
  await page.goto("/?motion=reduce");
  await expect(page.locator("#hero")).toBeVisible();
  await expect(page.locator("#journey")).toBeAttached();
  await expect(page.locator("#pathways")).toBeAttached();
  const entry = page.getByRole("button", { name: "Open menu" });
  await expect(
    page.getByRole("link", { name: "Explore your path", exact: true }),
  ).toHaveAttribute("href", "/assistant");
  await entry.focus();
  await page.keyboard.press("Enter");
  await page
    .getByRole("button", { name: "Foundation workbench", exact: true })
    .click();
  const frame = page.frameLocator("#app-frame");
  await expect(frame.locator(".workspace-header")).toBeHidden();
  await expect(
    frame.getByRole("heading", { name: "Foundation workbench" }),
  ).toBeVisible();
  await expect(frame.locator("#mode")).toHaveCount(0);
  await expect(
    frame.getByText("Baseline replay · Synthetic inputs only"),
  ).toBeVisible();
  await expect(frame.locator(".catalogue-total")).toHaveText("(190)");
  await expect(frame.locator(".catalogue-total")).toHaveCSS(
    "border-radius",
    "0px",
  );
  await frame.getByRole("button", { name: "Load synthetic profile" }).click();
  await expect(
    frame.getByRole("dialog", { name: "Edit your profile" }),
  ).toBeVisible();
  await frame
    .getByRole("button", { name: "Save profile", exact: true })
    .click();
  await expect(frame.locator("#saved")).toContainText("Saved");
  await frame
    .getByRole("textbox", { name: "What would you like to explore?" })
    .fill("Compare fixed main routes for this synthetic profile.");
  await frame.locator("#synthetic-declaration").check();
  await frame
    .getByRole("button", { name: "Explore pathways", exact: true })
    .click();
  await expect(frame.locator("#status")).toContainText("Completed");
  await expect(frame.locator("#summary")).toContainText("171 pathways");
  await expect(frame.locator("#summary .counts")).toContainText(" · ");
  await expect(frame.locator("#summary .counts > span")).toHaveCount(0);
  await expect(frame.locator(".path-card")).toHaveCount(20);
  await expect(
    frame.locator(".path-card .foundation-status").first(),
  ).toHaveCSS("border-top-style", "none");
  await frame.locator(".path-card details").first().locator("summary").click();
  await expect(frame.locator(".path-card").first()).toContainText(
    "unreviewed_baseline",
  );
  await expect(frame.locator(".path-card").first()).not.toContainText(
    "Reviewed at: not reviewed",
  );
  await frame.locator("#cataloguetab").click();
  await frame.locator("#module").selectOption("student");
  await expect(frame.locator("#summary")).toContainText("14 module pathways");
  await expect(frame.locator(".path-card")).toHaveCount(14);
  await expect(frame.locator(".path-card").first()).toContainText(
    "not_integrated",
  );
  await expect(
    frame.getByRole("link", { name: "Compare in User Agent" }),
  ).toHaveAttribute("href", "/assistant#recommendations");
  await expect(frame.getByRole("link", { name: "Policy review" })).toHaveCount(
    0,
  );
  expect((await page.request.get("/demo.html")).status()).toBe(404);
  await frame.locator("#close-workspace").click();
  await expect(page.locator("#app-layer")).not.toBeVisible();
  await expect(entry).toBeFocused();
  await entry.click();
  await page
    .getByRole("button", { name: "Foundation workbench", exact: true })
    .click();
  await expect(page.locator("#app-layer")).toBeVisible();
  await frame.locator("#close-workspace").focus();
  await page.keyboard.press("Escape");
  await expect(page.locator("#app-layer")).not.toBeVisible();
  await page.screenshot({
    path: "test-results/safari-home-desktop.png",
    fullPage: false,
  });
});

test("Safari footer leads to credits and the application pages keep plain status text", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator('a[href^="/course-demo"]')).toHaveCount(0);
  const footer = page.locator(".footer-actions");
  await expect(footer).toHaveText(/^Credits$/i);
  await expect(footer.getByRole("link")).toHaveCount(1);
  const credits = footer.getByRole("link", { name: /^Credits$/i });
  await expect(credits).toHaveAttribute("href", "/credits");
  await credits.click();
  await expect(page).toHaveURL(/\/credits$/);
  await expect(
    page.getByRole("heading", { name: "Credits", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "MIT license", exact: true }).first(),
  ).toBeVisible();

  for (const [route, heading] of [
    ["/assistant", "User Agent"],
    ["/policy", "Policy review"],
    ["/workspace.html", "Foundation workbench"],
  ]) {
    await page.goto(route);
    await expect(page.locator('a[href^="/course-demo"]')).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: heading, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "User Agent home", exact: true }),
    ).toBeVisible();
    await expect(
      page.locator(".badge, .chip, .policy-badge, .demo-mark"),
    ).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText(
      /demo\s*[·•]\s*fictional/i,
    );
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
  }
  const browse = page.getByRole("button", {
    name: "Browse pathways",
    exact: true,
  });
  await expect(page.locator(".catalogue-total")).toHaveText("(190)");
  await browse.click();
  await expect(page.locator(".path-card").first()).toBeVisible();
});
test("mobile workspace and media/CDN failure remain operable without horizontal overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?motion=reduce&media=unavailable");
  await page.getByRole("button", { name: "Open menu" }).click();
  await page
    .getByRole("button", { name: "Foundation workbench", exact: true })
    .click();
  const frame = page.frameLocator("#app-frame");
  await expect(frame.locator("#fixture")).toBeEnabled();
  await frame
    .getByRole("button", { name: "Edit your profile", exact: true })
    .click();
  await expect(frame.locator("#profile-editor")).toBeVisible();
  const measurement = await frame.locator("body").evaluate((el) => ({
    width: el.clientWidth,
    scroll: el.scrollWidth,
    viewport: window.innerWidth,
    rootWidth: document.documentElement.clientWidth,
    rootScroll: document.documentElement.scrollWidth,
    bodyStyle: {
      margin: getComputedStyle(el).margin,
      overflow: getComputedStyle(el).overflow,
      position: getComputedStyle(el).position,
    },
    scrollContributors: [...el.querySelectorAll("*")]
      .filter((e) => e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0)
      .map((e) => ({
        tag: e.tagName,
        id: e.id,
        class: e.className,
        client: e.clientWidth,
        scroll: e.scrollWidth,
        left: e.getBoundingClientRect().left,
        right: e.getBoundingClientRect().right,
        overflow: getComputedStyle(e).overflowX,
        whiteSpace: getComputedStyle(e).whiteSpace,
        before: {
          content: getComputedStyle(e, "::before").content,
          position: getComputedStyle(e, "::before").position,
          width: getComputedStyle(e, "::before").width,
        },
        after: {
          content: getComputedStyle(e, "::after").content,
          position: getComputedStyle(e, "::after").position,
          width: getComputedStyle(e, "::after").width,
        },
      })),
    overflowing: [...el.querySelectorAll("*")]
      .map((e) => ({
        tag: e.tagName,
        id: e.id,
        class: e.className,
        right: e.getBoundingClientRect().right,
        width: e.getBoundingClientRect().width,
        scroll: e.scrollWidth,
        client: e.clientWidth,
      }))
      .filter((e) => e.right > el.clientWidth + 1 && e.width > 0)
      .slice(0, 30),
  }));
  console.log("Mobile layout measurement", JSON.stringify(measurement));
  expect(measurement.scroll <= measurement.width + 1).toBe(true);
  await frame.locator("#close-profile").click();
  await frame
    .getByRole("textbox", { name: "What would you like to explore?" })
    .fill("Synthetic missing profile check.");
  await frame.locator("#synthetic-declaration").check();
  await frame
    .getByRole("button", { name: "Explore pathways", exact: true })
    .click();
  await expect(frame.locator("#status")).toHaveText(
    "No model requests were made.",
  );
  await expect(frame.locator("#summary")).toContainText(
    "More information needed",
  );
  await page.screenshot({ path: "test-results/safari-workspace-mobile.png" });
});

test("lost accepted 202 retries the exact operation, while completed/new input/new revision are new operations", async ({
  page,
}) => {
  await page.goto("/workspace.html");
  await expect(page.locator("#fixture")).toBeEnabled();
  await page.locator("#fixture").click();
  await page.getByRole("button", { name: "Save profile", exact: true }).click();
  await expect(page.locator("#saved")).toContainText("Saved");
  await page.locator("#synthetic-declaration").check();
  await page.locator("#message").fill("Synthetic lost accepted response.");
  const attempts: Array<{
    key: string;
    url: string;
    body: string;
    turnId: string;
  }> = [];
  await page.route("**/api/v1/sessions/*/turns", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const response = await route.fetch();
    const json = await response.json();
    attempts.push({
      key: route.request().headers()["idempotency-key"],
      url: route.request().url(),
      body: route.request().postData()!,
      turnId: json.data.turn_id,
    });
    if (attempts.length === 1) return route.abort("failed");
    return route.fulfill({ response });
  });
  await page.locator("#run").click();
  await expect(page.locator("#status")).toContainText("Request status unknown");
  await expect(page.locator("#message")).toHaveValue(
    "Synthetic lost accepted response.",
  );
  await expect(page.locator("#run")).toHaveText("Retry request");
  await page.locator("#run").click();
  await expect(page.locator("#status")).toContainText("Completed");
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toEqual(attempts[0]);
  const original = await page.request.get(
    attempts[0].url + "/" + attempts[0].turnId,
  );
  const originalTurn = (await original.json()).data;
  expect(originalTurn.state).toBe("succeeded");
  expect(originalTurn.trace.invocations).toHaveLength(2);
  expect(originalTurn.trace.tools).toHaveLength(1);
  await page.locator("#run").click();
  await expect(page.locator("#status")).toContainText("Completed");
  expect(attempts).toHaveLength(3);
  expect(attempts[2].key).not.toBe(attempts[1].key);
  expect(attempts[2].turnId).not.toBe(attempts[1].turnId);
  await page
    .locator("#message")
    .fill("A clearly different synthetic operation.");
  await page.locator("#run").click();
  await expect(page.locator("#status")).toContainText("Completed");
  expect(attempts).toHaveLength(4);
  expect(attempts[3].key).not.toBe(attempts[2].key);
  expect(attempts[3].body).not.toBe(attempts[2].body);
  await page.locator("#edit-profile").click();
  await page.locator("[data-value=age]").fill("29");
  await page.getByRole("button", { name: "Save profile", exact: true }).click();
  await page.locator("#run").click();
  await expect(page.locator("#status")).toContainText("Completed");
  expect(attempts).toHaveLength(5);
  expect(attempts[4].key).not.toBe(attempts[3].key);
  expect(JSON.parse(attempts[4].body).expected_profile_revision_id).not.toBe(
    JSON.parse(attempts[3].body).expected_profile_revision_id,
  );
});

test("failed later run retains and labels previous successful cards and their original versions", async ({
  page,
}) => {
  await page.goto("/workspace.html");
  await expect(page.locator("#fixture")).toBeEnabled();
  await page.locator("#fixture").click();
  await page.getByRole("button", { name: "Save profile", exact: true }).click();
  await page.locator("#synthetic-declaration").check();
  await page.locator("#message").fill("Synthetic first successful run.");
  await page.locator("#run").click();
  await expect(page.locator("#status")).toContainText("Completed");
  const before = await page.locator(".pathid").allTextContents();
  const provenance = JSON.parse(
    (await page.locator("#metadata").textContent()) || "{}",
  );
  await page.route("**/api/v1/sessions/*/turns/*", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const json = await response.json();
    json.data = {
      ...json.data,
      state: "failed",
      stage: "failed",
      result: null,
      error: {
        code: "PROVIDER_AUTH_ERROR",
        message: "Provider authentication failed.",
        retryable: false,
        details: {},
      },
    };
    return route.fulfill({ response, json });
  });
  await page
    .locator("#message")
    .fill("Synthetic forced failure after prior results.");
  await page.locator("#run").click();
  await expect(page.locator("#status")).toContainText("PROVIDER_AUTH_ERROR");
  await expect(page.locator("#message")).toHaveValue(
    "Synthetic forced failure after prior results.",
  );
  expect(await page.locator(".pathid").allTextContents()).toEqual(before);
  await expect(page.locator("#result-history")).toBeVisible();
  await expect(page.locator("#result-history")).toContainText("Previous run");
  await expect(page.locator("#result-history")).toContainText(
    "This run failed",
  );
  await page.locator("#result-history summary").click();
  const previousMeta = JSON.parse(
    (await page.locator("#result-history pre").textContent()) || "{}",
  );
  expect(previousMeta).toEqual(provenance);
  await expect(page.locator("#cards")).toHaveAttribute(
    "aria-label",
    "Previous run pathways",
  );
});

test("the approved Safari cover shows its local photograph and leads to the current Assistant", async ({
  page,
}) => {
  for (const [mode, width, height] of [
    ["desktop", 1360, 900],
    ["mobile", 390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({
      reducedMotion: mode === "mobile" ? "reduce" : "no-preference",
    });
    await page.goto("/");
    const hero = page.locator("#hero-photo");
    await expect(hero).toBeInViewport();
    await expect
      .poll(() =>
        hero.evaluate(
          (image: HTMLImageElement) => image.complete && image.naturalWidth > 0,
        ),
      )
      .toBe(true);
    await expect(hero).toHaveAttribute("src", "/assets/media/plate.webp");
    await expect(page.locator("body")).toHaveAttribute(
      "data-visual-fallback",
      mode === "mobile" ? "reduced-motion" : "animation-unavailable",
    );
    await expect(page.locator(".hero-word")).toBeVisible();
    await expect(page.locator(".hero-word")).toHaveCSS(
      "background-clip",
      "text",
    );
    await expect(page.getByText("Some artwork could not load.")).toHaveCount(0);
    await expect(page.getByText(/demo\s*[:·•].*fictional/i)).toHaveCount(0);
    const start = page.getByRole("link", { name: /^Start planning$/i });
    const explore = page.getByRole("link", {
      name: "Explore your path",
      exact: true,
    });
    await expect(start).toBeInViewport();
    await expect(explore).toBeInViewport();
    await expect(start).toHaveCSS("border-radius", "8px");
    if (process.env.HUARUN_SCREENSHOTS) {
      await page.screenshot({
        path: process.env.HUARUN_SCREENSHOTS + "/cover-" + mode + ".png",
      });
      if (mode === "desktop") {
        await page.locator("#journey-title").scrollIntoViewIfNeeded();
        await expect(page.locator(".journey-still")).toBeVisible();
        await page.screenshot({
          path: process.env.HUARUN_SCREENSHOTS + "/cover-journey-still.png",
        });
        await page.locator("#pathways-title").scrollIntoViewIfNeeded();
        await page.screenshot({
          path: process.env.HUARUN_SCREENSHOTS + "/cover-pathways.png",
        });
      }
    }
    await (mode === "desktop" ? explore : start).click();
    await expect(page).toHaveURL(/\/assistant$/);
    await expect(
      page.getByRole("heading", { name: "Conversation", exact: true }),
    ).toBeVisible();
    if (mode === "desktop") {
      const savedSession = () =>
        page.evaluate(() => sessionStorage.getItem("huarun.assistant.session"));
      await expect.poll(savedSession).toBeTruthy();
      const session = await savedSession();
      await page.getByRole("link", { name: "HuaRun home" }).click();
      await expect(page).toHaveURL(/\/$/);
      await page
        .getByRole("link", { name: "Explore pathways", exact: true })
        .click();
      await expect(
        page.getByRole("dialog", { name: "Browse pathways" }),
      ).toBeVisible();
      expect(
        await page.evaluate(() =>
          sessionStorage.getItem("huarun.assistant.session"),
        ),
      ).toBe(session);
    }
  }
});

test("a missing WebGL context leaves a photographic cover and usable navigation", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      gsap: {},
      ScrollTrigger: {},
      CustomEase: {},
      SplitText: {},
    });
    const actual = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      mode: string,
      ...args: unknown[]
    ) {
      return mode === "webgl" || mode === "webgl2"
        ? null
        : Reflect.apply(actual, this, [mode, ...args]);
    } as typeof actual;
  });
  await page.goto("/");
  await expect(page.locator("body")).toHaveAttribute(
    "data-visual-fallback",
    "webgl-unavailable",
  );
  await expect
    .poll(() =>
      page
        .locator("#hero-photo")
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  await expect(page.locator(".hero-word")).toBeVisible();
  await expect(page.locator(".hero-word")).toHaveCSS("background-clip", "text");
  await expect(
    page.getByRole("link", { name: /^Start planning$/i }),
  ).toBeInViewport();
  if (process.env.HUARUN_SCREENSHOTS)
    await page.screenshot({
      path: process.env.HUARUN_SCREENSHOTS + "/cover-no-webgl.png",
    });
});

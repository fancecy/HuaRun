import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import {
  maltaEvidenceUrl,
  maltaOfferRule,
  maltaPathwayId,
} from "../../shared/malta-offer.js";

const passphraseFile = process.env.E2E_POLICY_PASSWORD_FILE;
test.skip(
  !passphraseFile || process.env.E2E_MALTA_REVIEWED_FIXTURE !== "true",
  "Requires an isolated loopback published-only Mock fixture.",
);

test("Malta offer and separate Jobsplus condition are visible on mobile and desktop", async ({
  page,
}) => {
  await page.goto("/policy");
  const origin = new URL(page.url()).origin;
  expect(new URL(origin).hostname).toBe("127.0.0.1");
  const config = (await (await page.request.get("/api/v1/config")).json()).data;
  expect(config.provider).toBe("mock");
  expect(config.replay).toBe(false);
  await page
    .getByLabel("Reviewer passphrase")
    .fill(readFileSync(passphraseFile!, "utf8").trim());
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: "Official sources" }),
  ).toBeVisible();
  const api = "/api/v1/internal/policy";
  const access = (await (await page.request.get(`${api}/me`)).json()).data;
  const post = async (target: string, data: object, key?: string) => {
    const response = await page.request.post(api + target, {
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
  const publish = async (
    {
      proposal_id,
      proposal_hash,
    }: { proposal_id: string; proposal_hash: string },
    key: string,
  ) => {
    const base = `/proposals/${proposal_id}`;
    const payload = { proposal_hash };
    await post(base + "/review-start", payload);
    await post(base + "/decision", {
      ...payload,
      decision: "approve",
      reason: "Isolated browser fixture approval",
    });
    expect((await post(base + "/validate", payload)).status).toBe("passed");
    return post(base + "/publish", payload, key);
  };
  const register = async (
    id: string,
    url: string,
    rule_id: string,
    excerpt: string,
  ) => {
    const { snapshot } = await post(`/sources/${id}/import`, {
      url,
      text: excerpt,
      language: "en",
      kind: "real_current",
      source_locator: "Isolated browser fixture",
    });
    return {
      rule_id,
      locators: [
        {
          snapshot_id: snapshot.snapshot_id,
          paragraph_id: snapshot.paragraphs[0].id,
          excerpt,
        },
      ],
    };
  };
  const seed = [
    [
      "hk-ttps-official",
      "https://www.immd.gov.hk/eng/services/visas/TTPS.html",
      "hk:ttps-a/branch.eligibility/check.income",
      "Private fixture for the existing Hong Kong income rule.",
    ],
    [
      "se-work-official",
      "https://www.migrationsverket.se/en/you-want-to-apply/work/employee-or-self-employed/employees.html",
      "main:se-work/req.jobOffer",
      "The employment contract must be signed by both you and your employer.",
    ],
  ];
  const bindings = [];
  for (const [id, url, rule_id, excerpt] of seed) {
    await post(`/sources/${id}/register`, { url, rule_ids: [rule_id] });
    bindings.push(await register(id, url, rule_id, excerpt));
  }
  await publish(
    await post("/bootstrap", {
      pathway_ids: ["hk:ttps-a", "main:se-work"],
      bindings,
    }),
    "malta-browser-existing-parent",
  );
  const parent = (await (await page.request.get(api + "/coverage")).json()).data
    .parent;
  const source_id = "identita-eligibility-browser-fixture";
  await post("/sources/register", {
    source_id,
    url: maltaEvidenceUrl,
    title: "Single Permit: Who is eligible",
    publisher: "Identità",
    scope: {
      authority: "government",
      jurisdiction: "MT",
      applicability: "third_country_workers",
    },
    rule_ids: [maltaOfferRule],
    pathway_ids: [maltaPathwayId],
  });
  const sourceText =
    "Third-country nationals who receive a job offer from a company registered and operating in Malta are eligible to apply for a Single Permit that enables them to be employed in the job specified on the application. The employer must also be registered with Jobsplus.";
  const binding = await register(
    source_id,
    maltaEvidenceUrl,
    maltaOfferRule,
    sourceText,
  );
  const released = await publish(
    await post(
      "/coverage/proposals",
      {
        parent,
        targets: [
          {
            pathway_id: maltaPathwayId,
            disposition: "add",
            reason:
              "Local employer offer only; other statutory requirements remain unverified.",
            bindings: [binding],
          },
        ],
      },
      "malta-browser-coverage-proposal",
    ),
    "malta-browser-publish",
  );
  await page.getByRole("button", { name: "Sign out" }).click();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/assistant");
  const message = page.getByRole("textbox", { name: "Message", exact: true });
  await message.fill(
    "I want to work in Malta. I received a job offer to work in Malta from a company registered and operating in Malta. I am applying as a third-country worker under Malta's Single Permit.",
  );
  await page.getByRole("button", { name: "Send message" }).click();
  for (const label of [
    "Jurisdiction of the current employment offer",
    "Employer registered and operating in Malta",
    "Malta Single Permit applicant category",
    "Destinations of interest",
  ]) {
    await page
      .getByRole("group", { name: `Suggestion for ${label}`, exact: true })
      .getByRole("button", { name: "Accept suggestion" })
      .click();
  }
  await page.getByRole("button", { name: "Continue planning" }).click();
  await expect(page.locator("#messages")).toContainText("Jobsplus");
  await page.getByRole("button", { name: "Show conditional results" }).click();
  const card = page
    .locator(".result-card")
    .filter({ hasText: "Single Permit" });
  const selfReport = "The offer and Jobsplus answers are self-reported.";
  const limitations = "other permit requirements remain unverified.";
  await expect(card).toContainText(selfReport);
  await expect(card).toContainText(limitations);
  await card.getByRole("button", { name: /Pathway details/ }).click();
  const details = page.getByRole("dialog", {
    name: "Pathway details",
    exact: true,
  });
  await expect(
    details.getByText(
      "Offer from a company registered and operating in Malta: Met",
    ),
  ).toBeVisible();
  await expect(details.getByText(/Jobsplus.*Unknown/)).toBeVisible();
  await expect(
    details.getByRole("list", { name: "Scope and limitations" }),
  ).toContainText(selfReport);
  await expect(details.getByText(released.release_id)).toBeVisible();
  await details.getByRole("button", { name: "View policy evidence" }).click();
  const evidence = page.getByRole("dialog", {
    name: "Policy evidence",
    exact: true,
  });
  await expect(evidence.locator(`a[href="${maltaEvidenceUrl}"]`)).toBeVisible();
  await expect(
    evidence.getByRole("list", { name: "Scope and limitations" }),
  ).toContainText(selfReport);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1360, height: 900 });
  await expect(evidence).toBeVisible();
  await page.keyboard.press("Escape");
  await message.fill("我的马耳他雇主已在 Jobsplus 登记。");
  await page.getByRole("button", { name: "Send message" }).click();
  await page
    .getByRole("group", {
      name: "Suggestion for Employer registered with Jobsplus (self-reported)",
      exact: true,
    })
    .getByRole("button", { name: "Accept suggestion" })
    .click();
  await page.getByRole("button", { name: "Continue planning" }).click();
  await card.getByRole("button", { name: /Pathway details/ }).click();
  await expect(
    details.getByText(/Jobsplus \(self-reported\): Met/),
  ).toBeVisible();
  await expect(
    details.getByRole("list", { name: "Scope and limitations" }),
  ).toContainText(limitations);
  await page.keyboard.press("Escape");

  const sessionId = await page.evaluate(() =>
    sessionStorage.getItem("huarun.assistant.session"),
  );
  expect(sessionId).toBeTruthy();
  const assistantSession = `/api/v1/sessions/${sessionId}`;
  const current = (await (await page.request.get(assistantSession)).json())
    .data;
  const scope = await page.request.patch(assistantSession + "/profile", {
    headers: {
      origin,
      "X-CSRF-Token": current.csrf_token,
      "If-Match": String(current.revision),
    },
    data: {
      profile: {
        destinationPreferences: { state: "known", value: ["马耳他", "瑞典"] },
        swedenSignedEmploymentAgreement: { state: "known", value: true },
      },
    },
  });
  expect(scope.ok(), await scope.text()).toBe(true);
  await page.reload();
  await page.getByRole("button", { name: "Continue planning" }).click();
  await page
    .getByRole("checkbox", {
      name: "Select Single Permit for comparison",
      exact: true,
    })
    .check();
  await page
    .getByRole("checkbox", {
      name: "Select Work Permit for comparison",
      exact: true,
    })
    .check();
  await page
    .getByRole("button", { name: "Compare selected pathways (2)", exact: true })
    .click();
  const comparison = page.getByRole("dialog", { name: "Compare pathways" });
  await expect(
    comparison.getByText(/Jobsplus \(self-reported\): Met/),
  ).toBeVisible();
  await expect(
    comparison.getByText(selfReport, { exact: false }),
  ).toBeVisible();
  await expect(
    comparison.getByText(limitations, { exact: false }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  await message.fill(
    "我换了一家马耳他公司，收到一份在马耳他工作的录用。雇主是否在马耳他注册经营我还不清楚。",
  );
  await page.getByRole("button", { name: "Send message" }).click();
  await page
    .getByRole("group", {
      name: "Suggestion for Jurisdiction of the current employment offer",
    })
    .getByRole("button", { name: "Accept suggestion" })
    .click();
  await page.getByRole("button", { name: "Continue planning" }).click();
  await expect(page.locator("#messages")).toContainText(/马耳他.*注册.*经营/);
});

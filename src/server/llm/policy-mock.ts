import type { ProviderRequest, ProviderResult } from "./provider.js";
import type { SemanticDraft } from "../policy/semantic.js";

export function mockPolicyCompletion(
  request: ProviderRequest,
  scenario: string,
  usage: ProviderResult["usage"],
): ProviderResult {
  const input = JSON.parse(request.messages.at(-1)?.content ?? "{}");
  const expectedId = "main:sg-whp/req.age";
  const quoted = input.excerpts?.find((item: { text: string }) =>
    item.text.includes("18 to 30 inclusive"),
  );
  const known =
    input.sample_id === "sg-age-threshold" &&
    quoted &&
    input.rules?.some(
      (item: { rule_id: string; before: unknown }) =>
        item.rule_id === expectedId &&
        JSON.stringify(item.before) === "[18,25]",
    );
  const answer: SemanticDraft = {
    sample_id: input.sample_id,
    source_id: input.source_id,
    diff_id: input.diff_id,
    materiality: known ? "substantive" : "uncertain",
    summary: known
      ? "The synthetic modeled upper age bound changes from 25 to 30."
      : "The supplied evidence needs manual interpretation.",
    changes: known
      ? [
          {
            rule_id: expectedId,
            before: scenario === "wrong_before" ? [18, 24] : [18, 25],
            after: scenario === "invented_threshold" ? [18, 35] : [18, 30],
            evidence: [
              {
                snapshot_id: input.after_snapshot_id,
                paragraph_id: quoted.id,
                excerpt:
                  scenario === "invented_evidence"
                    ? "Invented source sentence"
                    : "Simulated eligibility: the modeled age is from 18 to 30 inclusive.",
              },
            ],
          },
        ]
      : [],
    published_at: input.published_at,
    effective_on: input.effective_on,
    mapping_incomplete: !known,
    requires_code_change: false,
  };
  return {
    message: {
      role: "assistant",
      content: scenario === "invalid_json" ? "{" : JSON.stringify(answer),
    },
    usage,
    finishReason: "stop",
  };
}

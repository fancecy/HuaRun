import { AppError } from "../../shared/types.js";
import {
  followUpFieldAllowed,
  followUpPolicyVersion,
} from "../../shared/user-agent-follow-up-scope.js";
import {
  currentOfferFields,
  maltaPathwayId,
} from "../../shared/malta-offer.js";
import {
  isUserAgentFieldId,
  userAgentValueSchemas,
  type UserAgentFieldId,
  type UserAgentProfile,
} from "../../shared/user-agent-profile.js";
import {
  describePathwayRequirements,
  type PathwayId,
  type PathwayScope,
} from "../adapters/module-adapters.js";
import { COUNTRY_EN } from "../adapters/main.js";
import type {
  Message,
  Provider,
  UserAgentProviderPhase,
} from "../llm/provider.js";
import type { UserAgentRules } from "../rules/user-agent-rules.js";
import { canonicalJson } from "../rules/replay-fixtures.js";
import type { BoundPathway } from "../rules/rule-types.js";
import type { Config } from "../config.js";
import type { Session, Store, Turn } from "../storage/store.js";
import type {
  CandidateProposal,
  UserAgentContext,
  UserAgentSessions,
} from "../storage/user-agent-sessions.js";
import type { AgentInvoke } from "./orchestrator.js";
import {
  userAgentPrompt,
  userAgentPromptVersion,
} from "./prompts/user-agent.js";
import {
  chineseQuestionLabels,
  conversationLanguage,
  type ConversationLanguage,
} from "./user-agent-language.js";
import { groundProfileEvidence } from "./user-agent-chinese-profile.js";
import { groundMaltaCandidates } from "./malta-offer-evidence.js";
import {
  evidenceToolFor,
  readToolCall,
  readJsonOutput,
  toolsFor,
  toolsetVersion,
  validateQuestionChoice,
  validateFinalChoice,
  type UserAgentTool,
} from "./user-agent-tools.js";

type RulesContext = Awaited<ReturnType<UserAgentRules["bind"]>>;
type Screening = Awaited<ReturnType<UserAgentRules["evaluatePathways"]>>;
type Requirements = Awaited<ReturnType<UserAgentRules["profileRequirements"]>>;
type Snapshot = Awaited<ReturnType<UserAgentSessions["view"]>>;
type Action = "message" | "continue" | "show_conditional_results";
type CandidateQuestion = {
  field: UserAgentFieldId;
  priority: number;
  impact: number;
  rule_ids: string[];
  options: [string, string];
};
type Input = {
  durable?: boolean;
  turn: Turn;
  context: UserAgentContext;
  message: string;
  scope?: PathwayScope;
  action: Action;
  remoteAddress: string;
};
const versions = {
  prompt_version: userAgentPromptVersion,
  toolset_version: toolsetVersion,
  schema_version: "user-agent-result-1",
};

const questionLabels: Partial<Record<UserAgentFieldId, string>> = {
  age: "your age in years",
  destinationPreferences: "the countries or regions you want to explore",
  employmentGoal:
    "whether you want a work, study, training, or remote-work pathway",
  nationality: "your nationality or nationalities",
  currentResidence: "your current country or territory of residence",
  degree: "your highest completed education level",
  uniRank: "the ranking band for your institution",
  ugRank: "the ranking band for your undergraduate institution",
  studyLoc: "the country or territory where you studied",
  yearsSinceGrad:
    "your years since graduation, or whether you are still studying",
  english: "your current English proficiency for planning",
  french: "your current French proficiency for planning",
  workExp: "your years of relevant work experience",
  funds: "your available funds and their currency",
  incomeType: "the applicable kind of recurring income",
  remoteAbroad: "whether you can do your current work from overseas",
  activeIncome: "the monthly active-income band you can confirm",
  passiveIncome: "the monthly passive-income band you can confirm",
  primaryIncomeCountry: "where your main income comes from",
  hasOffer: "whether you have the relevant offer or contract",
  employmentOfferJurisdiction:
    "the country where you would work for this offer",
  employmentOfferFromLocalCompany:
    "whether the company that offered you work in Malta is both registered and operating there",
  maltaSinglePermitApplicantCategory:
    "whether you are applying as a third-country worker under Malta's Single Permit, an EU/EEA/Swiss citizen, or another exempt case",
  maltaEmployerJobsplusRegistered:
    "whether this same Maltese employer is registered with Jobsplus",
  swedenSignedEmploymentAgreement:
    "whether you and your employer have both signed an agreement for employment in Sweden",
  langs: "the relevant language skills you can confirm",
  skills: "your relevant skills",
  studentStage: "your student or graduation stage",
  studentEducation: "your current or expected education level",
  studentEnglish: "your English level for the Student routes",
  studentGerman: "your German level for the Student routes",
  studentJapanese: "your Japanese level for the Student routes",
  studentCash: "your available start-up cash band for the Student routes",
  studentTuition: "the annual tuition budget you can afford",
  studentStudy: "which study or training options you would consider",
  studentOffer: "which offer, admission or sponsor you already have",
  studentLimits:
    "the limits that apply to the Student routes you would consider",
  hkDegreeLoc:
    "the location or eligible-list status of your undergraduate degree",
  hkFullTime: "whether your undergraduate degree was full-time",
  hkGradYears: "how long ago you completed your undergraduate degree",
  hkWorkExp: "your full-time work experience during the last five years",
  hkIncome:
    "your taxable employment or business income in the year immediately before applying for HK TTPS-A",
  hkHasOffer: "whether you have an offer from a Hong Kong employer",
};

function scopeFor(
  input: Input,
  profile: UserAgentProfile,
  prior:
    | { scope: PathwayScope; explicit: boolean; preferenceChanged?: boolean }
    | undefined,
): PathwayScope {
  if (input.scope) return input.scope;
  if (prior?.explicit && !prior.preferenceChanged) return prior.scope;
  const destinations = profile.destinationPreferences;
  if (destinations?.state === "known" && destinations.value.length)
    return {
      modules: ["main", "student", "hk"],
      filters: { destinations: destinations.value },
    };
  return { modules: ["main", "student", "hk"] };
}

// Preferences and goals are intent, not background. A single supported known
// fact is enough to show provisional groups; absent/declined facts never count.
function hasUsableBackground(profile: UserAgentProfile) {
  const intentOnly = new Set([
    "destinationPreferences",
    "employmentGoal",
    "goals",
    "studentGoals",
    "studentLimits",
  ]);
  return Object.entries(profile).some(
    ([field, value]) =>
      !intentOnly.has(field) &&
      value?.state === "known" &&
      (!Array.isArray(value.value) || value.value.length > 0),
  );
}

function candidatesFor(
  screening: Requirements,
  snapshot: Snapshot,
  language: ConversationLanguage,
  scope: PathwayScope,
): CandidateQuestion[] {
  const best = new Map<
    UserAgentFieldId,
    { priority: number; ruleIds: Set<string> }
  >();
  const asked = new Set(
    snapshot.conversation.questions
      .filter((q) => q.profile_revision_id === snapshot.profile_revision_id)
      .map((q) => q.field),
  );
  for (const field of screening.planning_fields ?? []) {
    if (
      !asked.has(field) &&
      (!screening.provenance.recommendation_policy ||
        followUpFieldAllowed(field, snapshot.profile, scope))
    )
      best.set(field, { priority: -1, ruleIds: new Set() });
  }
  for (const result of screening.candidates) {
    for (const condition of result.conditions) {
      for (const field of condition.missing_fields) {
        const profileField = snapshot.profile[field];
        if (
          asked.has(field) ||
          (profileField && profileField.state !== "unknown") ||
          !questionLabels[field] ||
          (screening.provenance.recommendation_policy &&
            !followUpFieldAllowed(field, snapshot.profile, scope, result))
        )
          continue;
        const priority =
          condition.kind === "hard"
            ? 0
            : condition.uncertainty_reason ||
                condition.branch_id?.includes("eligibility")
              ? 1
              : condition.branch_id
                ? 2
                : 3;
        const row = best.get(field) ?? { priority, ruleIds: new Set<string>() };
        row.priority = Math.min(row.priority, priority);
        row.ruleIds.add(condition.rule_id);
        best.set(field, row);
      }
    }
  }
  const goal = snapshot.profile.employmentGoal;
  if (
    screening.provenance.recommendation_policy &&
    goal?.state === "known" &&
    /\bwork\b|工作|就业|就業/iu.test(goal.value)
  ) {
    // When an actual candidate depends on an offer, prefer that actionable
    // question over a second language preference. Never invent a dependency.
    const offer = best.get("hasOffer");
    if (offer) offer.priority = -0.5;
  }
  return [...best]
    .map(([field, { priority, ruleIds }]): CandidateQuestion => {
      const english = questionLabels[field]!;
      const chinese = chineseQuestionLabels[field];
      return {
        field,
        priority: priority === 2 && ruleIds.size === 1 ? 3 : priority,
        impact: ruleIds.size,
        rule_ids: [...ruleIds].sort().slice(0, 5),
        options:
          field === "destinationPreferences" && priority < 0
            ? language === "zh"
              ? [
                  "您想探索哪些国家或地区？也可以告诉我您愿意考虑多个目的地。",
                  "请问有优先考虑的国家或地区吗？",
                ]
              : [
                  "Which destinations would you like to explore? You can name more than one.",
                  "Do you have any destination preferences?",
                ]
            : field === "employmentGoal" && priority < 0
              ? language === "zh"
                ? [
                    "您希望找工作、读书、参加培训，还是远程工作？",
                    "您这次最希望实现什么目标？",
                  ]
                : [
                    "Are you looking for work, study, training, or remote work?",
                    "What would you like to achieve on this planning task?",
                  ]
              : language === "zh" && chinese
                ? [`请问，${chinese}？`, `您能否补充这项信息：${chinese}？`]
                : [
                    `Could you indicate ${english}?`,
                    `What can you confirm about ${english}?`,
                  ],
      };
    })
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        b.impact - a.impact ||
        a.field.localeCompare(b.field, "en"),
    );
}

const qualification = {
  matched: "meets_modeled_conditions",
  conditional: "conditional_match",
  insufficient_information: "insufficient_information",
  unmet: "does_not_meet",
  not_applicable: "not_evaluated",
} as const;
const publicPath = (row: BoundPathway) => ({
  ...row,
  qualification_status:
    row.reference?.state === "historical_reference"
      ? "historical_reference"
      : row.reference?.state === "exploratory_reference"
        ? "exploratory_reference"
        : row.reference
          ? "baseline_reference_only"
          : qualification[row.match_status],
  condition_states: row.condition_states.map((condition) => ({
    ...condition,
    condition_state:
      condition.status === "unmet"
        ? "not_met"
        : condition.status === "not_applicable"
          ? "not_evaluated"
          : condition.status,
  })),
  next_actions:
    row.reference?.state === "historical_reference"
      ? [{ action: "view_sources" }]
      : row.missing_fields.length
        ? [{ action: "fill_profile_fields", fields: row.missing_fields }]
        : row.source_references.length
          ? [{ action: "view_sources" }]
          : [{ action: "view_pathway" }],
});

type BoundToolResult = {
  name: UserAgentTool;
  id: string;
  payload: Record<string, unknown>;
};
type ExtractedCandidate = CandidateProposal & {
  proposed: { state: "known"; value: unknown } | { state: "unknown" };
};

export class UserAgentWorkflow {
  constructor(
    private readonly store: Store,
    private readonly sessions: UserAgentSessions,
    private readonly rules: UserAgentRules,
    private readonly provider: Provider,
    private readonly config: Config,
  ) {}

  async run(
    input: Input,
    invoke: AgentInvoke,
    current: () => Promise<void>,
  ): Promise<Record<string, unknown>> {
    const capability = this.provider.capabilities();
    if (!capability.toolCalling || !capability.structuredOutput)
      throw new AppError("CAPABILITY_UNSUPPORTED", 503);
    const { turn, context } = input;
    const ownerSession = (await this.store.session(context.sessionId))!;
    let snapshot = await this.sessions.view(ownerSession);
    const language = conversationLanguage(snapshot.conversation.messages);
    const confirmation =
      language === "zh"
        ? "请先确认建议更新的资料，再继续规划。"
        : "Review the suggested profile changes before continuing.";
    const profile = await this.sessions.screeningProfile(context);
    let previous;
    for (const run of snapshot.runs.toReversed()) {
      if (run.run_id === turn.id) continue;
      const result = (await this.store.turn(run.run_id))?.result;
      if (result?.selection_scope) {
        previous = result;
        break;
      }
    }
    const preferenceKey = canonicalJson(
      profile.destinationPreferences ?? { state: "unknown" },
    );
    const prior = previous
      ? {
          scope: previous.selection_scope as PathwayScope,
          explicit: Boolean(previous.selection_scope_explicit),
          preferenceChanged: Boolean(
            (previous.triage || previous.triage_scope_policy) &&
            previous.destination_preferences_key !== undefined &&
            previous.destination_preferences_key !== preferenceKey,
          ),
        }
      : undefined;
    const scope = scopeFor(input, profile, prior);
    const messages: Message[] = [{ role: "system", content: userAgentPrompt }];
    if (input.action === "message")
      messages.push({ role: "user", content: input.message });
    const used = new Set<string>();
    let rulesContext: RulesContext | undefined;
    const requireCurrentRules = async () => {
      await current();
      if (rulesContext) await this.rules.assertCurrent(rulesContext);
    };
    const base = {
      ...versions,
      run_id: turn.id,
      profile_revision_id: turn.profileId,
      conversation_language: language,
      follow_up_policy_version: followUpPolicyVersion,
      destination_preferences_key: preferenceKey,
      triage_scope_policy: Boolean(
        previous?.triage || previous?.triage_scope_policy,
      ),
      selection_scope: scope,
      selection_scope_explicit: Boolean(
        input.scope || (prior?.explicit && !prior.preferenceChanged),
      ),
      data_mode: this.config.dataMode,
    };
    const questionsPreviouslyAsked =
      prior && canonicalJson(prior.scope) === canonicalJson(scope)
        ? snapshot.conversation.questions
            .filter(
              (q) =>
                q.profile_revision_id === turn.profileId &&
                (!profile[q.field] || profile[q.field]?.state === "unknown"),
            )
            .map(({ field }) => field)
        : [];
    const askTool = async (
      phase: UserAgentProviderPhase,
      permitted: readonly UserAgentTool[],
      instruction: Record<string, unknown>,
      execute: (
        name: UserAgentTool,
        args: Record<string, any>,
      ) => Promise<Record<string, unknown>>,
      optional = false,
      singleEvidencePath?: PathwayId,
    ): Promise<BoundToolResult | null> => {
      await requireCurrentRules();
      await this.store.stage(turn.id, phase);
      const history: Message[] = singleEvidencePath
        ? [{ role: "system", content: userAgentPrompt }]
        : messages;
      const reply = await invoke(
        phase,
        [...history, { role: "system", content: JSON.stringify(instruction) }],
        {
          tools: singleEvidencePath
            ? [evidenceToolFor(singleEvidencePath)]
            : toolsFor(permitted),
          namedTool: permitted.length === 1 ? permitted[0] : undefined,
        },
      );
      const parsed = readToolCall(reply, permitted, used, optional);
      if (!parsed) return null;
      await current();
      const { call, args } = parsed;
      if (
        singleEvidencePath &&
        canonicalJson(args) !==
          canonicalJson({ pathway_id: singleEvidencePath })
      )
        throw new AppError("TOOL_NOT_ALLOWED", 502);
      const name = call.function.name;
      const started = Date.now();
      let payload: Record<string, unknown>;
      try {
        payload = await execute(name, args);
      } catch (error) {
        const trace = {
          ...versions,
          tool_name: name,
          tool_call_id: call.id,
          status: "failed",
          error_code: error instanceof AppError ? error.code : "INTERNAL_ERROR",
          duration_ms: Date.now() - started,
        };
        await this.store.tool(turn.id, trace, name, input.durable);
        throw error;
      }
      const trace = {
        ...versions,
        tool_name: name,
        tool_call_id: call.id,
        status: "completed",
        duration_ms: Date.now() - started,
        ...(Array.isArray(payload.field_ids)
          ? { field_ids: payload.field_ids.filter(isUserAgentFieldId) }
          : {}),
        ...(typeof payload.total === "number"
          ? { result_count: payload.total }
          : {}),
      };
      await this.store.tool(turn.id, trace, name, input.durable);
      messages.push(
        { role: "assistant", content: null, tool_calls: [call] },
        {
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(payload),
        },
      );
      return { name, id: call.id, payload };
    };
    const finalChoice = async (pathwayIds: PathwayId[]) => {
      await requireCurrentRules();
      await this.store.stage(turn.id, "user_agent_final");
      const reply = await invoke("user_agent_final", [
        ...messages,
        {
          role: "system",
          content: JSON.stringify({
            instruction:
              'Return a single JSON object, for example {"run_id":"provided id","highlight_pathway_ids":[]}. Use only these IDs.',
            run_id: turn.id,
            pathway_ids: pathwayIds,
          }),
        },
      ]);
      await requireCurrentRules();
      const choice = readJsonOutput(reply);
      if (
        !validateFinalChoice(choice) ||
        choice.run_id !== turn.id ||
        choice.highlight_pathway_ids.some(
          (id) => !pathwayIds.includes(id as PathwayId),
        )
      )
        throw new AppError("LLM_INVALID_OUTPUT", 502);
      return choice;
    };
    const record = async (
      reply: string,
      unresolved: boolean,
      questions: { field: UserAgentFieldId; question: string }[] = [],
    ) => {
      await current();
      try {
        snapshot = await this.sessions.recordProgress(context, {
          reply,
          questions,
          unresolved,
        });
      } catch (error) {
        if (
          (questions.length && !base.triage_scope_policy) ||
          !(error instanceof AppError) ||
          error.code !== "MESSAGE_ALREADY_PROCESSED"
        )
          throw error;
      }
    };

    if (input.action === "message") {
      let pending: Snapshot["pending_patch"] = null;
      await askTool(
        "user_agent_extract",
        ["update_user_profile"],
        {
          instruction:
            "Extract planning facts from the exact current user message. Use an empty changes array if there is nothing grounded to suggest. Confirmed fields are not changed here.",
          previously_asked_fields: questionsPreviouslyAsked,
          conversation_language: language,
          field_value_schemas: userAgentValueSchemas,
          canonical_destination_labels: COUNTRY_EN,
        },
        async (_name, args) => {
          try {
            const changes = groundMaltaCandidates(
              input.message,
              groundProfileEvidence<ExtractedCandidate>(
                input.message,
                args.changes,
              ),
              Boolean(
                scope.pathway_ids?.includes(maltaPathwayId) ||
                currentOfferFields.some((field) => profile[field]),
              ),
            );
            if (changes.length)
              pending = await this.sessions.proposePatch(context, changes);
            return {
              applied: false,
              pending_count: changes.length,
              field_ids: changes.map(({ field }) => field),
            };
          } catch (error) {
            if (error instanceof AppError && error.code === "VALIDATION_ERROR")
              throw new AppError("LLM_INVALID_OUTPUT", 502);
            throw error;
          }
        },
      );
      if (pending) {
        if (await this.rules.catalogueForConfirmation(ownerSession))
          await requireCurrentRules();
        else await finalChoice([]);
        return {
          ...base,
          kind: "needs_confirmation",
          pending_patch: pending,
          results: [],
          display_message: confirmation,
        };
      }
    } else if (
      snapshot.pending_patch &&
      input.action !== "show_conditional_results"
    ) {
      return {
        ...base,
        kind: "needs_confirmation",
        pending_patch: snapshot.pending_patch,
        results: [],
        display_message: confirmation,
      };
    }

    const binding = await this.rules.bind(
      ownerSession,
      {
        remoteAddress: input.remoteAddress,
      },
      turn.id,
    );
    rulesContext = binding;
    const preflight = await this.rules.profileRequirements(binding, scope);
    const triageEnabled = Boolean(preflight.provenance.recommendation_policy);
    base.triage_scope_policy = triageEnabled;
    if (triageEnabled && !hasUsableBackground(profile)) {
      const reply =
        language === "zh"
          ? "请简要介绍您的背景，例如已完成的学历、工作经验、语言能力或可用资金。无需先选择目的地；确认资料后即可查看三类路径。"
          : "Please briefly describe your background, such as completed education, work experience, languages or available funds. No destination choice is required; confirm the facts to view the three pathway groups.";
      await record(reply, true);
      return {
        ...base,
        kind: "follow_up",
        background_required: true,
        provenance: preflight.provenance,
        warnings: preflight.warnings,
        display_message: reply,
        questions: [],
        show_conditional_option: false,
        results: [],
      };
    }
    const candidates = candidatesFor(preflight, snapshot, language, scope);
    if (
      !triageEnabled &&
      input.action !== "show_conditional_results" &&
      candidates.length
    ) {
      const proposed = candidates.slice(0, 2);
      await askTool(
        "user_agent_requirements",
        ["get_profile_requirements"],
        {
          instruction:
            "Request the actual requirements for the exact authorized scope.",
          scope,
        },
        async (_name, args) => {
          this.requireSameScope(scope, args);
          const requirements = await this.rules.profileRequirements(
            binding,
            scope,
          );
          const selected = candidatesFor(
            requirements,
            snapshot,
            language,
            scope,
          ).slice(0, 2);
          return {
            field_ids: selected.map((q) => q.field),
            questions: selected.map(({ field, priority, rule_ids }) => ({
              field,
              priority,
              rule_ids,
            })),
            provenance: requirements.provenance,
            warnings: requirements.warnings,
            evaluated_scope: scope,
          };
        },
      );
      await requireCurrentRules();
      await this.store.stage(turn.id, "user_agent_question");
      const selected = readJsonOutput(
        await invoke("user_agent_question", [
          ...messages,
          {
            role: "system",
            content: JSON.stringify({
              instruction:
                'Return one JSON object with questions: [{"field":"a listed field","option":0}]. Select one of the two safe wordings for every listed field in order.',
              question_options: proposed.map(({ field, options }) => ({
                field,
                options,
              })),
            }),
          },
        ]),
      );
      if (
        !validateQuestionChoice(selected) ||
        selected.questions.length !== proposed.length ||
        selected.questions.some(
          (choice, index) => choice.field !== proposed[index].field,
        )
      )
        throw new AppError("LLM_INVALID_OUTPUT", 502);
      const questions = selected.questions.map((choice, index) => ({
        field: choice.field,
        question: proposed[index].options[choice.option],
        rule_ids: proposed[index].rule_ids,
      }));
      await requireCurrentRules();
      await record(
        questions.map((q) => q.question).join(language === "zh" ? "" : " "),
        true,
        questions.map(({ field, question }) => ({ field, question })),
      );
      return {
        ...base,
        kind: "follow_up",
        provenance: preflight.provenance,
        warnings: preflight.warnings,
        questions,
        show_conditional_option: snapshot.conversation.show_conditional_option,
        results: [],
      };
    }

    let screening: Screening | undefined;
    const match = await askTool(
      "user_agent_match",
      ["match_pathways"],
      {
        instruction:
          "Request deterministic screening for the exact authorized scope.",
        scope,
      },
      async (_name, args) => {
        this.requireSameScope(scope, args);
        const evaluated = await this.rules.evaluatePathways(binding, scope);
        screening = evaluated;
        return {
          run_id: turn.id,
          total: evaluated.results.length,
          top: evaluated.results.slice(0, 5).map((row) => ({
            pathway_id: row.pathway_id,
            status: row.match_status,
          })),
          warnings: evaluated.warnings,
          provenance: evaluated.provenance,
          ...(evaluated.triage ? { triage: evaluated.triage } : {}),
          evaluated_scope: scope,
        };
      },
    );
    const result = screening!;
    const top = result.results.slice(0, 5).map(({ pathway_id }) => pathway_id);
    if (top.length && used.size < 2) {
      const singleEvidencePath =
        this.provider.kind === "deepseek" ? top[0] : undefined;
      const scopeForRelated = singleEvidencePath ? [singleEvidencePath] : top;
      const related: readonly UserAgentTool[] = singleEvidencePath
        ? ["get_policy_evidence"]
        : [
            "get_policy_evidence",
            "explain_pathway",
            "compare_pathways",
            "get_user_profile",
          ];
      await askTool(
        "user_agent_related",
        related,
        {
          instruction: singleEvidencePath
            ? "Call get_policy_evidence exactly once for the single pathway_id provided. The only argument is pathway_id."
            : "Optionally request one evidence or detail tool for one of these paths. Prefer stored evidence. No arbitrary URL or rule version.",
          pathway_ids: scopeForRelated,
        },
        (name, args) =>
          this.related(name, args, scopeForRelated, binding, profile, scope),
        !singleEvidencePath,
        singleEvidencePath,
      );
    }
    // The grouped plan already contains the rule engine's ordered paths.
    if (result.triage) await requireCurrentRules();
    const answer = result.triage
      ? {
          run_id: turn.id,
          highlight_pathway_ids: result.results
            .filter(
              (row) =>
                row.triage?.category === "ready_now" ||
                row.triage?.category === "preparation_needed",
            )
            .slice(0, 3)
            .map(({ pathway_id }) => pathway_id),
        }
      : await finalChoice(top);
    const rows = result.results.map(publicPath);
    const anyEvaluable = rows.some((row) =>
      row.condition_states.some(
        (condition) =>
          condition.status === "met" || condition.status === "unmet",
      ),
    );
    const conditional = rows.some(
      ({ match_status }) =>
        match_status === "conditional" ||
        match_status === "insufficient_information",
    );
    const kind = !rows.length
      ? "no_match"
      : !anyEvaluable
        ? "insufficient_information"
        : input.action === "show_conditional_results" || conditional
          ? "conditional_results"
          : "results";
    const display = (
      language === "zh"
        ? {
            no_match: "当前筛选条件下没有剩余路径。",
            insufficient_information:
              "所选路径需要更多已确认的信息，才能核对相关条件。",
            conditional_results: "您可以查看可能适用的路径和仍待确认的条件。",
            results: "您可以查看筛选出的路径和已建模的条件。",
          }
        : {
            no_match: "No pathways remain after the selected filters.",
            insufficient_information:
              "The selected paths need more confirmed information before their conditions can be evaluated.",
            conditional_results:
              "Review the potential paths and their unresolved conditions.",
            results: "Review the paths and their modeled conditions.",
          }
    )[kind];
    const questions = triageEnabled
      ? candidates.slice(0, 2).map(({ field, options, rule_ids }) => ({
          field,
          question: options[0],
          rule_ids,
        }))
      : [];
    const triageSummary = result.triage
      ? language === "zh"
        ? `立即可行：${result.triage.totals.ready_now}；需要准备：${result.triage.totals.preparation_needed}；已经不可能：${result.triage.totals.not_feasible}。分类依据已确认资料及当前显示的规则与证据；参考路径满足基线因素不代表当前官方资格已核实。`
        : `Ready now: ${result.triage.totals.ready_now}; Preparation needed: ${result.triage.totals.preparation_needed}; Not feasible under current rules: ${result.triage.totals.not_feasible}. Groups use confirmed facts and the displayed rules and evidence; baseline readiness is not verified current official eligibility.`
      : undefined;
    const publicReferenceMessage =
      triageSummary ??
      (rows.some((row) => row.reference)
        ? language === "zh"
          ? "您可以查看与画像相关的参考路径。基线筛选仅供规划，当前申请资格和开放情况仍需向主管机构核实。"
          : "Explore the pathways relevant to your profile. Reference screening supports planning. Verify current eligibility and availability with the issuing authority."
        : display);
    await record(
      [
        publicReferenceMessage,
        ...questions.map(({ question }) => question),
      ].join(language === "zh" ? "" : " "),
      kind === "insufficient_information" || kind === "conditional_results",
      questions.map(({ field, question }) => ({ field, question })),
    );
    return {
      ...base,
      kind,
      provenance: result.provenance,
      warnings: result.warnings,
      ...(result.triage
        ? { triage: result.triage, questions, show_conditional_option: false }
        : {}),
      display_message: publicReferenceMessage,
      answer,
      pending_patch: snapshot.pending_patch,
      results: rows,
      excluded: result.excluded,
      unresolved_exclusions: result.unresolved_exclusions,
      rule_selection: {
        provenance: result.provenance,
        pathway_ids: rows.map((row) => row.pathway_id),
      },
      tool_call_id: match?.id,
    };
  }

  private requireSameScope(scope: PathwayScope, args: Record<string, unknown>) {
    if (canonicalJson(scope) !== canonicalJson(args))
      throw new AppError("TOOL_NOT_ALLOWED", 502);
  }

  private async related(
    name: UserAgentTool,
    args: Record<string, any>,
    top: PathwayId[],
    binding: RulesContext,
    profile: UserAgentProfile,
    scope: PathwayScope,
  ): Promise<Record<string, unknown>> {
    const allowed = (id: PathwayId) => {
      if (!top.includes(id)) throw new AppError("TOOL_NOT_ALLOWED", 502);
    };
    const common = {
      provenance: binding.provenance,
      evaluated_scope: scope,
      warnings:
        binding.provenance.data_mode === "baseline_replay"
          ? ["UNREVIEWED_BASELINE", "FOR_EVALUATION_ONLY"]
          : [],
    };
    if (name === "get_user_profile") {
      const scoped = describePathwayRequirements(
        { modules: scope.modules, pathway_ids: top },
        profile,
      );
      const fields = [
        ...new Set(
          scoped.flatMap(({ rules }) => rules.flatMap(({ fields }) => fields)),
        ),
      ];
      const requested: UserAgentFieldId[] = args.fields ?? fields.slice(0, 16);
      if (requested.some((field) => !fields.includes(field)))
        throw new AppError("TOOL_NOT_ALLOWED", 502);
      return {
        ...common,
        field_ids: requested,
        profile: Object.fromEntries(
          requested.map((field) => [
            field,
            profile[field] ?? { state: "unknown" },
          ]),
        ),
      };
    }
    if (name === "compare_pathways") {
      for (const path of args.pathway_ids) allowed(path);
      const comparison = await this.rules.comparePathways(binding, args);
      return {
        ...common,
        pathway_ids: comparison.columns.map(({ pathway_id }) => pathway_id),
        rows: comparison.rows.map(({ dimension, values }) => ({
          dimension,
          values: values.map(
            ({ pathway_id, state, units, conditions, evidence_ids }) => ({
              pathway_id,
              state,
              units,
              evidence_ids,
              conditions: conditions.map(({ rule_id, status }) => ({
                rule_id,
                status,
              })),
            }),
          ),
        })),
      };
    }
    allowed(args.pathway_id);
    if (name === "explain_pathway") {
      const detail = await this.rules.getPathwayDetails(
        binding,
        args.pathway_id,
        args.branch_id,
      );
      return {
        ...common,
        pathway_id: args.pathway_id,
        rule_ids:
          detail.result?.condition_states
            .map(({ rule_id }) => rule_id)
            .slice(0, 18) ?? [],
      };
    }
    if (name === "get_policy_evidence") {
      const evidence = await this.rules.getPolicyEvidence(binding, args);
      return {
        ...common,
        pathway_id: evidence.pathway_id,
        rule_ids: evidence.rules.map(({ rule_id }) => rule_id).slice(0, 18),
        evidence_ids: [
          ...evidence.reviewed_sources,
          ...evidence.candidate_sources,
        ]
          .map(({ evidence_id }) => evidence_id)
          .slice(0, 12),
        source_review_state: evidence.source_review_state,
      };
    }
    throw new AppError("TOOL_NOT_ALLOWED", 502);
  }
}

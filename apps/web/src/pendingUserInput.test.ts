import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { formatInlineContextReference } from "./lib/composerContextReferences";
import { threadContextRecord } from "@t3tools/shared/composerContextReferences";

import {
  answerContextRecords,
  carryDisplacedCustomAnswerIntoPrompt,
  derivePendingUserInputProgress,
  nextUnansweredQuestionIndex,
  projectPendingUserInputAnswer,
  withdrawDisplacedCustomAnswerFromPrompt,
} from "./pendingUserInput";

describe("projectPendingUserInputAnswer", () => {
  const record = threadContextRecord(
    {
      environmentId: EnvironmentId.make("env-answer"),
      threadId: ThreadId.make("reference-thread"),
    },
    "Reference work",
  );

  // regression: #28022, #36293 review comment and preview annotation chips in an answer reached the agent as bare links
  it("sends thread draft chips with their full content", () => {
    const reviewComment = {
      id: "file-comment-1",
      sectionId: "branch",
      sectionTitle: "Changes",
      filePath: "notes.md",
      startIndex: 2,
      endIndex: 2,
      rangeLabel: "+2",
      text: "Rename this to line two updated",
      diff: "@@ -0,0 +2,1 @@\n+line two changed",
      fenceLanguage: "diff",
    };
    const annotation = {
      id: "annotation-1",
      pageUrl: "http://localhost:3000/",
      pageTitle: "Home",
      comment: "FIRST NOTE: this features section looks too bare; add three feature cards",
      elements: [],
      regions: [],
      strokes: [],
      styleChanges: [],
      screenshot: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const records = answerContextRecords(undefined, {
      reviewComments: [reviewComment],
      previewAnnotations: [annotation],
    });
    const answer = `See my notes: ${records
      .map((record) =>
        formatInlineContextReference({
          kind: record.kind,
          contextId: record.contextId,
          label: record.label,
        }),
      )
      .join(" ")}`;
    const projected = projectPendingUserInputAnswer(answer, records);
    expect(projected).toContain("Rename this to line two updated");
    expect(projected).toContain("+line two changed");
    expect(projected).toContain(`comment: ${annotation.comment}`);
  });

  // regression: #18789 answers to pending questions lost exact text and option values
  it("preserves option values and exact answer text", () => {
    const options = [" first\t", "second"];
    expect(projectPendingUserInputAnswer(options, [record])).toBe(options);
    expect(projectPendingUserInputAnswer("  Edited answer\n", [record])).toBe("  Edited answer\n");
  });
});

const singleSelectQuestion = {
  id: "scope",
  header: "Scope",
  question: "What should the plan target first?",
  options: [
    {
      label: "Orchestration-first",
      description: "Focus on orchestration first",
    },
  ],
  multiSelect: false,
} as const;

describe("pending user input question progress", () => {
  const questions = [
    singleSelectQuestion,
    {
      id: "compat",
      header: "Compat",
      question: "How strict should compatibility be?",
      options: [
        {
          label: "Keep current envelope",
          description: "Preserve current wire format",
        },
      ],
      multiSelect: false,
    },
  ] as const;

  it("derives the active question and advancement state", () => {
    expect(
      derivePendingUserInputProgress(
        questions,
        {
          scope: {
            selectedOptionValues: ["Orchestration-first"],
          },
        },
        0,
      ),
    ).toMatchObject({
      questionIndex: 0,
      activeQuestion: questions[0],
      selectedOptionValues: ["Orchestration-first"],
      customAnswer: "",
      resolvedAnswer: "Orchestration-first",
      answeredQuestionCount: 1,
      completesOnAnswer: false,
      isComplete: false,
      canAdvance: true,
    });
  });

  it("advances past an unselected optional single choice", () => {
    const optionalChoice = {
      id: "extras",
      header: "Extras",
      question: "Include extras?",
      options: [
        { label: "true", description: "Yes", value: "true" },
        { label: "false", description: "No", value: "false" },
      ],
      allowCustomAnswer: false,
      required: false,
    } as const;
    const mixed = [optionalChoice, singleSelectQuestion] as const;

    expect(derivePendingUserInputProgress(mixed, {}, 0)).toMatchObject({
      canAdvance: true,
      isComplete: false,
    });
    expect(
      derivePendingUserInputProgress(mixed, { extras: { attachmentsBlocked: true } }, 0),
    ).toMatchObject({ canAdvance: false });
    expect(derivePendingUserInputProgress(mixed, {}, 1)).toMatchObject({ canAdvance: false });
    expect(
      derivePendingUserInputProgress(
        mixed,
        { scope: { selectedOptionValues: ["Orchestration-first"] } },
        1,
      ),
    ).toMatchObject({ canAdvance: true, isComplete: true });
  });

  it("completes on answer only when every other question is answered, wherever it sits", () => {
    const scopeAnswered = { scope: { selectedOptionValues: ["Orchestration-first"] } };
    expect(derivePendingUserInputProgress(questions, {}, 1)).toMatchObject({
      completesOnAnswer: false,
    });
    expect(derivePendingUserInputProgress(questions, scopeAnswered, 1)).toMatchObject({
      completesOnAnswer: true,
    });
    expect(
      derivePendingUserInputProgress(
        questions,
        { compat: { selectedOptionValues: ["Keep current envelope"] } },
        0,
      ),
    ).toMatchObject({ completesOnAnswer: true });
  });
});

describe("nextUnansweredQuestionIndex", () => {
  const optionQuestion = (id: string) => ({
    ...singleSelectQuestion,
    id,
    options: [{ label: "Yes", description: "Yes" }],
  });
  const questions = [optionQuestion("a"), optionQuestion("b"), optionQuestion("c")];
  const answered = { selectedOptionValues: ["Yes"] };

  it("skips answered questions after the current one", () => {
    expect(nextUnansweredQuestionIndex(questions, { b: answered }, 0)).toBe(2);
  });

  it("wraps to an earlier unanswered question", () => {
    expect(nextUnansweredQuestionIndex(questions, { b: answered, c: answered }, 2)).toBe(0);
  });

  it("returns null when every question is answered", () => {
    expect(
      nextUnansweredQuestionIndex(questions, { a: answered, b: answered, c: answered }, 1),
    ).toBeNull();
  });

  // regression: an untouched multi-select or optional question resolves to "nothing", which sent the card before the user saw it
  it("stops at an untouched optional or multi-select question until the user answers it", () => {
    const withOptional = [questions[0]!, { ...optionQuestion("b"), required: false }];
    expect(nextUnansweredQuestionIndex(withOptional, { a: answered }, 0)).toBe(1);
    const withMultiSelect = [questions[0]!, { ...optionQuestion("b"), multiSelect: true }];
    expect(nextUnansweredQuestionIndex(withMultiSelect, { a: answered }, 0)).toBe(1);
    expect(derivePendingUserInputProgress(withMultiSelect, { a: answered }, 0)).toMatchObject({
      isComplete: true,
      completesOnAnswer: false,
    });
    expect(
      nextUnansweredQuestionIndex(withMultiSelect, { a: answered, b: answered }, 0),
    ).toBeNull();
  });

  it("does not count a pre-filled default the user has not changed", () => {
    const prefilled = [questions[0]!, { ...optionQuestion("b"), initialAnswer: "main" }];
    expect(
      nextUnansweredQuestionIndex(prefilled, { a: answered, b: { customAnswer: "main" } }, 0),
    ).toBe(1);
    expect(
      nextUnansweredQuestionIndex(prefilled, { a: answered, b: { customAnswer: "dev" } }, 0),
    ).toBeNull();
  });
});

describe("carryDisplacedCustomAnswerIntoPrompt", () => {
  // regression: #12577 clicking a question option discarded typed text
  it("moves the typed answer into an empty thread draft", () => {
    expect(carryDisplacedCustomAnswerIntoPrompt("", "also rename the flag ")).toBe(
      "also rename the flag",
    );
  });

  it("appends the typed answer after an existing thread draft", () => {
    expect(carryDisplacedCustomAnswerIntoPrompt("first half\n", "second half")).toBe(
      "first half\n\nsecond half",
    );
  });
});

describe("withdrawDisplacedCustomAnswerFromPrompt", () => {
  // regression: #35205 an answer restored with undo stayed in the thread draft and was sent twice
  it("takes set-aside text back out of the thread draft and leaves the rest", () => {
    const setAside = carryDisplacedCustomAnswerIntoPrompt("", "first answer ");
    expect(withdrawDisplacedCustomAnswerFromPrompt(setAside, "first answer ")).toBe("");

    const afterDraft = carryDisplacedCustomAnswerIntoPrompt("draft", "first answer");
    expect(withdrawDisplacedCustomAnswerFromPrompt(afterDraft, "first answer")).toBe("draft");

    const beforeSecond = carryDisplacedCustomAnswerIntoPrompt(setAside, "second answer");
    expect(
      withdrawDisplacedCustomAnswerFromPrompt(beforeSecond, "first answer", ["second answer"]),
    ).toBe("second answer");

    const between = carryDisplacedCustomAnswerIntoPrompt(afterDraft, "second answer");
    expect(
      withdrawDisplacedCustomAnswerFromPrompt(between, "first answer", ["second answer"]),
    ).toBe("draft\n\nsecond answer");
  });
});

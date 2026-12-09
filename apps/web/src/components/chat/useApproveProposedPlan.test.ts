import { RunId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { buildPlanImplementationPrompt, canApproveProposedPlan } from "./useApproveProposedPlan";

const runId = RunId.make("run-2");
const settledRun = {
  runId,
  startedAt: "2026-12-08T10:00:00.000Z",
  completedAt: "2026-12-08T10:01:00.000Z",
  status: "completed",
} as const;
const idle = { status: "idle", activeRunId: null } as const;
const planThread = { interactionMode: "plan", latestRun: settledRun, runtime: idle } as const;
const latestPlan = { status: "active", runId } as const;

describe("canApproveProposedPlan", () => {
  it("offers approval on the active plan of the latest run in an idle plan-mode thread", () => {
    expect(canApproveProposedPlan({ plan: latestPlan, thread: planThread })).toBe(true);
  });

  it.each(["superseded", "completed", "draft"] as const)(
    "does not offer approval on a %s plan",
    (status) => {
      expect(canApproveProposedPlan({ plan: { ...latestPlan, status }, thread: planThread })).toBe(
        false,
      );
    },
  );

  it("does not offer approval on a plan from an earlier run that stayed active", () => {
    expect(
      canApproveProposedPlan({
        plan: { status: "active", runId: RunId.make("run-1") },
        thread: planThread,
      }),
    ).toBe(false);
  });

  it("does not offer approval once the thread left plan mode", () => {
    expect(
      canApproveProposedPlan({
        plan: latestPlan,
        thread: { ...planThread, interactionMode: "default" },
      }),
    ).toBe(false);
  });

  it("does not offer approval while the plan's run is still going", () => {
    expect(
      canApproveProposedPlan({
        plan: latestPlan,
        thread: {
          ...planThread,
          latestRun: { ...settledRun, status: "running", completedAt: null },
          runtime: { status: "running", activeRunId: runId },
        },
      }),
    ).toBe(false);
  });
});

describe("buildPlanImplementationPrompt", () => {
  it("asks the agent to implement the trimmed plan", () => {
    expect(buildPlanImplementationPrompt("\n## Ship it\n\n- step 1\n")).toBe(
      "PLEASE IMPLEMENT THIS PLAN:\n## Ship it\n\n- step 1",
    );
  });
});

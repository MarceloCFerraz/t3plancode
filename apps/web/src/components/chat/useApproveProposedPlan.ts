import type { ProviderInteractionMode, ScopedThreadRef } from "@t3tools/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { useGT } from "gt-react";
import { useState } from "react";

import { newMessageId } from "~/lib/utils";
import { useComposerDraftStore } from "../../composerDraftStore";
import { PLAN_IMPLEMENTATION_PROMPT_PREFIX } from "../../proposedPlan";
import { isLatestRunSettled } from "../../session-logic";
import { useQuietThreadShell } from "../../state/entities";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import type { ProposedPlan } from "../../types";
import { stackedThreadToast, toastManager } from "../ui/toast";

/** The message that tells the agent to implement an approved plan. */
export function buildPlanImplementationPrompt(planMarkdown: string): string {
  return `${PLAN_IMPLEMENTATION_PROMPT_PREFIX}${planMarkdown.trim()}`;
}

/**
 * A plan can be approved when it is the active plan of the thread's latest run, the thread is
 * still in plan mode, and that run has settled. A plan from an earlier round of planning cannot.
 */
export function canApproveProposedPlan(input: {
  readonly plan: Pick<ProposedPlan, "status" | "runId">;
  readonly thread: {
    readonly interactionMode: ProviderInteractionMode;
    readonly latestRun: Parameters<typeof isLatestRunSettled>[0];
    readonly runtime: Parameters<typeof isLatestRunSettled>[1];
  };
}): boolean {
  return (
    input.plan.status === "active" &&
    input.plan.runId !== null &&
    input.plan.runId === input.thread.latestRun?.runId &&
    input.thread.interactionMode === "plan" &&
    isLatestRunSettled(input.thread.latestRun, input.thread.runtime)
  );
}

/**
 * Approving a plan, the way Claude Code's plan approval works: the thread leaves plan mode for
 * good and a turn asks the agent to implement the plan. Until then every follow-up stays in plan
 * mode and refines it. Null while the plan cannot be approved.
 */
export function useApproveProposedPlan(input: {
  readonly threadRef: ScopedThreadRef | undefined;
  readonly planMarkdown: string;
  readonly plan: Pick<ProposedPlan, "status" | "runId"> | undefined;
}): { readonly approving: boolean; readonly approve: () => Promise<void> } | null {
  const gt = useGT();
  const thread = useQuietThreadShell(input.threadRef ?? null);
  const setDraftInteractionMode = useComposerDraftStore((store) => store.setInteractionMode);
  const setThreadInteractionMode = useOrchestrationCommand(threadEnvironment.setInteractionMode, {
    reportFailure: false,
  });
  const startThreadTurn = useOrchestrationCommand(threadEnvironment.startTurn, {
    reportFailure: false,
  });
  const [approving, setApproving] = useState(false);
  const threadRef = input.threadRef;
  if (
    !threadRef ||
    !thread ||
    !input.plan ||
    !canApproveProposedPlan({ plan: input.plan, thread })
  ) {
    return null;
  }

  const reportFailure = (
    result: Extract<AtomCommandResult<unknown, unknown>, { _tag: "Failure" }>,
  ) => {
    if (isAtomCommandInterrupted(result)) return;
    const error = squashAtomCommandFailure(result);
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: gt`Could not approve the plan`,
        description: error instanceof Error ? error.message : gt`An error occurred.`,
      }),
    );
  };

  const approve = async () => {
    setApproving(true);
    const modeResult = await setThreadInteractionMode({
      environmentId: threadRef.environmentId,
      input: {
        threadId: threadRef.threadId,
        interactionMode: "default",
        createdAt: new Date().toISOString(),
      },
    });
    if (modeResult._tag === "Failure") {
      setApproving(false);
      reportFailure(modeResult);
      return;
    }
    setDraftInteractionMode(threadRef, "default");
    const turnResult = await startThreadTurn({
      environmentId: threadRef.environmentId,
      input: {
        threadId: threadRef.threadId,
        message: {
          messageId: newMessageId(),
          role: "user",
          text: buildPlanImplementationPrompt(input.planMarkdown),
          attachments: [],
        },
        runtimeMode: thread.runtimeMode,
        interactionMode: "default",
        dispatchMode: "queue",
      },
    });
    setApproving(false);
    if (turnResult._tag === "Failure") reportFailure(turnResult);
  };

  return { approving, approve };
}

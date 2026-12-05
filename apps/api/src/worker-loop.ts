import { Recovery } from './recovery';
import { RequestBudgets } from './request-budgets';
import { HumanVerification } from './human-verification';
import { Concierge } from './concierge';

export interface WorkerLoopDeps {
  recovery: Pick<Recovery, 'tick'>;
  budgets: Pick<RequestBudgets, 'enabled' | 'cleanup'>;
  verification: Pick<HumanVerification, 'cleanup'>;
  concierge: Pick<Concierge, 'cleanup'>;
}

export interface RunningWorkerLoop {
  stop(): Promise<void>;
}

// Shared recovery and abuse-control cleanup loop used by both the standalone worker
// process and opt-in EMBEDDED_WORKER=true single-container free-tier deployments.
export function startRecoveryLoop(deps: WorkerLoopDeps, intervalMs = 1000): RunningWorkerLoop {
  let stopping = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wake: (() => void) | undefined;
  let cleanup: Promise<unknown> | undefined;
  let nextCleanup = 0;

  const done = (async () => {
    while (!stopping) {
      if (deps.budgets.enabled && !cleanup && Date.now() >= nextCleanup) {
        nextCleanup = Date.now() + 60_000;
        cleanup = Promise.allSettled([
          deps.budgets.cleanup(),
          deps.verification.cleanup(),
          deps.concierge.cleanup(),
        ])
          .then((results) => {
            if (results.some((result) => result.status === 'rejected'))
              console.error(
                JSON.stringify({ component: 'abuse_control_cleanup', code: 'CLEANUP_FAILED' }),
              );
          })
          .finally(() => {
            cleanup = undefined;
          });
      }
      try {
        await deps.recovery.tick();
      } catch (e: any) {
        console.error(
          JSON.stringify({ component: 'worker', code: e?.code || 'DEPENDENCY_UNAVAILABLE' }),
        );
      }
      if (!stopping) {
        await new Promise<void>((resolve) => {
          wake = resolve;
          timer = setTimeout(() => {
            timer = undefined;
            wake = undefined;
            resolve();
          }, intervalMs);
        });
      }
    }
    await cleanup;
  })();

  return {
    async stop() {
      stopping = true;
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
      wake?.();
      wake = undefined;
      await done;
    },
  };
}

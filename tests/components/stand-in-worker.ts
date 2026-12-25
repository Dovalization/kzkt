import { answer, type SolveReply, type SolveRequest } from "@/components/canvas/solve-protocol";

/**
 * A worker that answers only when the test says so.
 *
 * Installed with `vi.stubGlobal("Worker", StandInWorker)` BEFORE the module
 * under test is imported — `use-solve-worker.ts` reads `typeof Worker` once,
 * when it is evaluated, and a static import would evaluate it first.
 *
 * `reply` runs the protocol's own `answer`, which is what the real worker
 * runs, so a stand-in's reply is exactly what the worker would have sent.
 */
export class StandInWorker {
  static readonly created: StandInWorker[] = [];

  onmessage: ((event: MessageEvent<SolveReply>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  readonly requests: SolveRequest[] = [];
  isTerminated = false;

  constructor() {
    StandInWorker.created.push(this);
  }

  postMessage(request: SolveRequest): void {
    this.requests.push(request);
  }

  terminate(): void {
    this.isTerminated = true;
  }

  readonly replied = new Set<number>();

  reply(id: number): void {
    const request = this.requests.find((each) => each.id === id);
    if (!request) throw new Error(`no request ${String(id)} to reply to`);

    this.replied.add(id);
    this.onmessage?.(new MessageEvent<SolveReply>("message", { data: answer(request) }));
  }

  /** The requests not yet replied to, oldest first. */
  unanswered(): SolveRequest[] {
    return this.requests.filter((each) => !this.replied.has(each.id));
  }

  /**
   * It reports the error also after `terminate`, as Chromium does for a worker that ends while it
   * still loads.
   */
  fail(): ErrorEvent {
    const event = new ErrorEvent("error", { message: "stand-in failure", cancelable: true });
    this.onerror?.(event);
    return event;
  }
}

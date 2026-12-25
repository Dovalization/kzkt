/**
 * Ends a worker that nothing waits for. Chromium can still report an error of a worker that is
 * terminated while it loads, because `terminate` cuts its script load short. A handler for a live
 * worker must not read that as a failure.
 */
export const cancelWorker = (worker: Worker): void => {
  worker.onerror = (event) => {
    event.preventDefault();
  };
  worker.terminate();
};

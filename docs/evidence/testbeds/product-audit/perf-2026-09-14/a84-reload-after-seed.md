# A84: a reload soon after the seed

On 2026-09-14, a temporary Playwright test ran 12 times on the production build. Each run imported
`stress/tree-25.design.yaml` through the design-file import and waited for the board. Then it
reloaded the page of the design. After the reload, it waited 30 seconds at most for the board or
for the first toast "No branch main".

Half of the runs added the worker wrapper of step 7 before the app loaded. Half of the runs waited
2 seconds before the reload.

| Worker wrapper | Wait before the reload | Board | "No branch main" |
| -------------- | ---------------------- | ----- | ---------------- |
| on             | none                   | 0     | 3                |
| on             | 2 seconds              | 3     | 0                |
| off            | none                   | 0     | 3                |
| off            | 2 seconds              | 3     | 0                |

The same failure stopped three earlier attempts of the step 7 run. Each attempt failed at the first
reload after the seed. The wrapper does not change the result.

LightningFS saves its index of files 500 ms after the last write. `DefaultBackend.js` sets that
delay with `debounce`, and the app never calls `flush()`. The timing fits the failure, but no run
tested a flush.

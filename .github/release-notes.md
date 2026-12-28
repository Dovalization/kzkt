<p align="center">
  <picture> <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/{{REPOSITORY}}/{{TAG}}/public/brand/kzkt-wordmark-on-dark.svg"> <img src="https://raw.githubusercontent.com/{{REPOSITORY}}/{{TAG}}/public/brand/kzkt-wordmark-on-light.svg" width="200" alt="KZKT"> </picture>
</p>

**kzkt {{VERSION}} finds more of the problems that take a system down, and says which node causes them.**

<img src="https://raw.githubusercontent.com/{{REPOSITORY}}/{{TAG}}/docs/media/readme/check-finding.png" width="832" alt="A terminal. One command raises the traffic of shop.design.yaml, the example of designs-template, from 400 to 8500 requests a second. kzkt check then reports one error and one warning, and exits with code 1.">

## What's new

- **Retry storms.** `kzkt check` says when failed calls that are tried again can keep a system down, and `kzkt solve` shows the figures of the storm.
- **The cause, and what fails because of it.** An error at the cause now lists the other nodes that it takes down.
- **Switch off a rule in the design.** For the whole design, or for one node or call.
- **A before and after table on pull requests.** It shows p99, errors, served requests and cost, and it marks what got worse.
- **Shorter reports.** Each issue appears once, with all its places under it.
- **Notes.** A node or a call can hold a note, for example where a figure came from.

[Every change in {{VERSION}}](https://github.com/{{REPOSITORY}}/blob/{{TAG}}/packages/kzkt/CHANGELOG.md)

## Before you upgrade

**Run `kzkt check` once on your designs before you change the version that your CI uses.** A build can go red with no change to a design.

These now fail a build, with the default settings:

- A node that refuses requests, or that has traffic and no copies running.
- A full service with no autoscaling, an autoscaler at its maximum, a full thread pool, and a store that one hot shard slows. These were warnings.
- A consumer slower than its queue, in more cases.
- A retry storm, also one with two attempts.
- A store that cannot take its writes at any size, a node with 1% or more errors of its own, many calls whose rare failures add up, and a timeout shorter than the response time.
- An issue that a list in `kzkt.config.yaml` hid with another one: a rule that you switch off now hides only its own place.
- A design file that starts with a byte-order mark, which was skipped before.
- A timeout of 0, which now means no timeout.

With `--fail-on warn`, "Retries into a rate limit" also fails now, and the breaker warning follows the threshold of your breaker.

Some builds turn green: a retry with no timeout is a warning now, and five issues are notes. A few builds can change either way, where only some requests make a call into a thread pool, or where the figures never settle.

**May need a change in your scripts or code:**

- Errors go to stderr now.
- The last line of `kzkt check` says "issues" where it said "findings", and a script that reads that line needs the new word.
- If you import the package: `collectFindings` is now `collectIssues`, and `SolveResult.findings` is `SolveResult.issues`.
- Older versions cannot read a design that switches a rule off, so upgrade your CI first.
- Five rule ids have a new name or are gone. An `ignore` list that names one does not stop the command, which says what to change. A script that reads rule ids needs the new ones.

The exit codes are the same.

## Get it

The command line is one file. It needs Node and nothing else: no account, and no network after the download. It is tested on Node 22 and Node 24.

```sh
curl -LO https://github.com/{{REPOSITORY}}/releases/download/{{TAG}}/kzkt.mjs
node kzkt.mjs check
```

To import it as a package:

```sh
npm install https://github.com/{{REPOSITORY}}/releases/download/{{TAG}}/kzkt-{{VERSION}}.tgz
```

- [The commands, the exit codes and the config file](https://github.com/{{REPOSITORY}}/blob/{{TAG}}/packages/kzkt/README.md)
- [A repository to start from](https://github.com/{{REPOSITORY}}/tree/main/designs-template), with the check in CI
- [How accurate the figures are](https://github.com/{{REPOSITORY}}/blob/{{TAG}}/docs/reference/MODEL.md#9-what-the-event-simulation-measures), and [what is still wrong](https://github.com/{{REPOSITORY}}/blob/{{TAG}}/docs/reference/MODEL.md#8-known-defects-and-open-decisions)

## Check the download

GitHub shows the sha256 of each file below. `node kzkt.mjs version` prints `{{VERSION_LINE}}`. Each file has a build provenance attestation, signed by the release workflow:

```sh
gh attestation verify kzkt.mjs --repo {{REPOSITORY}}
```

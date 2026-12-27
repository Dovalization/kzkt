/**
 * The rule ids that were renamed, from the old id to the one that replaced it.
 *
 * An `ignore` entry in `kzkt.config.yaml` that names an old id is accepted and
 * means the new rule, and the command says that the id changed. An id that no
 * rule ever had is still refused. A row stays for as long as a config in the
 * wild can still hold the old id.
 */
export const RENAMED_RULE_IDS: Readonly<Record<string, string>> = {
  "datastore.hot-partition": "datastore.hot-shard",
  "breaker.would-be-tripping": "circuit-breaker.would-be-tripping",
  "fanout.into-loaded-dependency": "fan-out.into-loaded-dependency",
  "scale.autoscaler-at-ceiling": "scale.autoscaler-at-max-replicas",
  "service.thread-pool-full-near-capacity": "service.thread-pool-full",
  "service.thread-pool-full-utilisation-low": "service.thread-pool-full",
  "service.blocked-not-busy": "service.thread-pool-full",
  "solve.retry-storm": "retry.storm",
};

/**
 * The rule ids that no rule replaced. An `ignore` entry that names one is accepted, and the command
 * says that the rule is gone.
 */
export const RETIRED_RULE_IDS: ReadonlySet<string> = new Set([
  "spof.replicas-share-deployment",
  "sync.without-timeout-into-saturated",
  "sync.no-timeout-into-saturated",
  "cache.single-instance",
]);

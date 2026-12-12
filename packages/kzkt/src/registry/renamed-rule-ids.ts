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
  "sync.no-timeout-into-saturated": "sync.without-timeout-into-saturated",
  "fanout.into-loaded-dependency": "fan-out.into-loaded-dependency",
  "scale.autoscaler-at-ceiling": "scale.autoscaler-at-max-replicas",
};

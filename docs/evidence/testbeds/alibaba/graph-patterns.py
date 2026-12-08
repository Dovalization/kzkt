"""Shape patterns of the call graphs in one CallGraph chunk, sorted by trace id (argv[1]).

Phase 56.5, step 7. `docs/evidence/scope-patterns.md` §3 has the result. Sort the chunk first, as
`own-time.py` says, then run `python3 -I graph-patterns.py by-trace.csv`.

Per trace: depth, call count, the widest parent, repeated calls from one parent to one callee,
and a service that calls back into one of its own callers (a cycle on a path). Per online
service (the `service` column): how many distinct graph shapes its traces take.
"""
import csv
import statistics
import sys
from collections import Counter, defaultdict

KNOWN = {"rpc", "http", "db", "mc", "mq", "UNKNOWN"}

depths, call_counts, widest = [], [], []
repeat_traces = cycle_traces = traces = 0
repeat_parent_share = []
shapes_by_service = defaultdict(Counter)
kinds_on_cycle = Counter()


def flush(service, calls):
    global repeat_traces, cycle_traces, traces
    if not calls:
        return
    traces += 1
    depths.append(max(rpc_id.count(".") for rpc_id in calls))
    call_counts.append(len(calls))
    children = defaultdict(list)
    for rpc_id, (um, dm, kind) in calls.items():
        parent = rpc_id.rpartition(".")[0]
        children[parent].append(dm)
    widest.append(max(len(c) for c in children.values()))
    parents_with_repeat = sum(1 for c in children.values() if len(c) != len(set(c)))
    if parents_with_repeat:
        repeat_traces += 1
    repeat_parent_share.append(parents_with_repeat / len(children))
    has_cycle = False
    for rpc_id, (um, dm, kind) in calls.items():
        ancestor = rpc_id.rpartition(".")[0]
        while ancestor:
            ancestor_call = calls.get(ancestor)
            if ancestor_call and ancestor_call[0] == dm and kind in {"rpc", "http"}:
                has_cycle = True
                kinds_on_cycle[kind] += 1
                break
            ancestor = ancestor.rpartition(".")[0]
    if has_cycle:
        cycle_traces += 1
    shape = tuple(sorted((rpc_id.count("."), um, dm) for rpc_id, (um, dm, _) in calls.items()))
    shapes_by_service[service][hash(shape)] += 1


current, current_service, calls = None, None, {}
with open(sys.argv[1], newline="") as handle:
    for row in csv.reader(handle):
        if len(row) != 11 or row[4] not in KNOWN:
            continue
        _, trace, service, rpc_id, kind, um, _, _, dm, _, _ = row
        if trace != current:
            flush(current_service, calls)
            current, current_service, calls = trace, service, {}
        calls.setdefault(rpc_id, (um, dm, kind))
    flush(current_service, calls)


def quantiles(label, values):
    values = sorted(values)
    q = lambda p: values[min(len(values) - 1, int(p * len(values)))]
    print(f"{label:38} p50 {q(0.5):>6}  p90 {q(0.9):>6}  p99 {q(0.99):>6}  max {values[-1]:>7}  mean {statistics.fmean(values):7.2f}")


print(f"traces: {traces}")
quantiles("depth (levels below the entry call)", depths)
quantiles("calls per trace", call_counts)
quantiles("widest parent (direct children)", widest)
print(f"traces where one parent calls one callee more than once: {repeat_traces / traces:.1%}")
print(f"traces with a sync call back into a service on its own path: {cycle_traces / traces:.1%}")
print("depth histogram:", sorted(Counter(min(d, 10) for d in depths).items()))

busy = {s: c for s, c in shapes_by_service.items() if sum(c.values()) >= 1000}
print(f"\nonline services with 1,000+ traces: {len(busy)}")
distinct = [len(c) for c in busy.values()]
top_share = [c.most_common(1)[0][1] / sum(c.values()) for c in busy.values()]
top5_share = [sum(n for _, n in c.most_common(5)) / sum(c.values()) for c in busy.values()]
quantiles("distinct graph shapes per service", distinct)
print("share of traces in the most common shape, per service:  p25 {:.0%}  median {:.0%}  p75 {:.0%}".format(*[sorted(top_share)[int(p * len(top_share))] for p in (0.25, 0.5, 0.75)]))
print("share of traces in the five most common shapes:        p25 {:.0%}  median {:.0%}  p75 {:.0%}".format(*[sorted(top5_share)[int(p * len(top5_share))] for p in (0.25, 0.5, 0.75)]))

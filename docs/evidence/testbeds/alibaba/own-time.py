"""Does the own time of a call grow with the number of calls it makes?

Phase 56.5, step 6. `docs/evidence/scope-alibaba-traces.md` §9 has the result. Fetch one chunk as
§1 of that note says, then sort it by trace id outside Python, so one trace streams at a time:

    tail -n +2 CallGraph_0.csv | LC_ALL=C sort -t, -k2,2 -S 3G > by-trace.csv
    python3 -I own-time.py by-trace.csv

Reads a CallGraph CSV sorted by trace id (argv[1]). For each call, its synchronous direct
children are the calls whose rpc_id extends it by one level, of type rpc, http, db or mc. Own
time has two bounds, because the trace does not say whether children overlap:
  serial   = rt - sum(child rt), floored at 0  -- low when children overlap
  parallel = rt - max(child rt), floored at 0  -- high when children run one after another
Grouped by endpoint (callee service, interface), within each endpoint only.
"""
import csv
import statistics
import sys
from collections import defaultdict

SYNC = {"rpc", "http", "db", "mc"}
KNOWN = SYNC | {"mq", "UNKNOWN"}

samples = defaultdict(list)  # (dm, interface) -> [(k, serial, parallel, rt)]


def flush(calls):
    children = defaultdict(list)
    for rpc_id, (kind, rt, _endpoint) in calls.items():
        parent, _, _ = rpc_id.rpartition(".")
        if parent and kind in SYNC:
            children[parent].append(rt)
    for rpc_id, (kind, rt, endpoint) in calls.items():
        if kind not in SYNC or endpoint is None:
            continue
        child_times = children.get(rpc_id, [])
        serial = max(0.0, rt - sum(child_times))
        parallel = max(0.0, rt - max(child_times)) if child_times else rt
        samples[endpoint].append((len(child_times), serial, parallel, rt, all(c == 0 for c in child_times)))


current, calls, skipped = None, {}, 0
with open(sys.argv[1], newline="") as handle:
    for row in csv.reader(handle):
        if len(row) != 11 or row[4] not in KNOWN:
            skipped += 1
            continue
        _, trace, _, rpc_id, kind, _, _, interface, dm, _, rt = row
        try:
            rt_ms = float(rt)
        except ValueError:
            skipped += 1
            continue
        if trace != current:
            if calls:
                flush(calls)
            current, calls = trace, {}
        previous = calls.get(rpc_id)
        if previous is None or rt_ms > previous[1]:
            endpoint = (dm, interface) if dm and dm != "UNKNOWN" else None
            calls[rpc_id] = (kind, rt_ms, endpoint)
    if calls:
        flush(calls)


def ranks(values):
    order = sorted(range(len(values)), key=values.__getitem__)
    result = [0.0] * len(values)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and values[order[j + 1]] == values[order[i]]:
            j += 1
        for index in order[i : j + 1]:
            result[index] = (i + j) / 2
        i = j + 1
    return result


def spearman(xs, ys):
    rx, ry = ranks(xs), ranks(ys)
    mx, my = statistics.fmean(rx), statistics.fmean(ry)
    cov = sum((a - mx) * (b - my) for a, b in zip(rx, ry))
    vx = sum((a - mx) ** 2 for a in rx)
    vy = sum((b - my) ** 2 for b in ry)
    return cov / (vx * vy) ** 0.5 if vx and vy else None


print(f"rows skipped as malformed: {skipped}")
print(f"endpoints: {len(samples)}, calls: {sum(len(v) for v in samples.values())}")

MIN_CALLS_PER_COUNT, MIN_OWN_MS = 30, 1.0
results = []
for endpoint, rows in samples.items():
    by_call_count = defaultdict(list)
    for k, serial, parallel, rt, _ in rows:
        by_call_count[k].append((serial, parallel))
    common = sorted((k for k, v in by_call_count.items() if len(v) >= MIN_CALLS_PER_COUNT), key=lambda k: -len(by_call_count[k]))
    if len(common) < 2:
        continue
    low, high = sorted(common[:2])
    med = lambda k, which: statistics.median(p[which] for p in by_call_count[k])
    base_par = med(low, 1)
    if base_par < MIN_OWN_MS:
        continue
    used = [r for r in rows if r[0] in common]
    results.append({
        "endpoint": endpoint,
        "n": len(used),
        "low": low,
        "high": high,
        "per_call_serial": (med(high, 0) - med(low, 0)) / (high - low),
        "per_call_parallel": (med(high, 1) - med(low, 1)) / (high - low),
        "base_parallel": base_par,
        "base_serial": med(low, 0),
        "rho_serial": spearman([r[0] for r in used], [r[1] for r in used]),
        "rho_parallel": spearman([r[0] for r in used], [r[2] for r in used]),
    })

print(f"endpoints with two call counts of {MIN_CALLS_PER_COUNT}+ calls and own time >= {MIN_OWN_MS} ms: {len(results)}")


def summary(label, values):
    values = sorted(v for v in values if v is not None)
    if not values:
        return
    q = lambda p: values[min(len(values) - 1, int(p * len(values)))]
    pos = sum(v > 0 for v in values) / len(values)
    neg = sum(v < 0 for v in values) / len(values)
    print(f"{label:42} p25 {q(0.25):8.3f}  median {q(0.5):8.3f}  p75 {q(0.75):8.3f}  >0 {pos:5.0%}  <0 {neg:5.0%}")


summary("Spearman, count vs own time (serial)", [r["rho_serial"] for r in results])
summary("Spearman, count vs own time (parallel)", [r["rho_parallel"] for r in results])
summary("ms per extra call (serial bound)", [r["per_call_serial"] for r in results])
summary("ms per extra call (parallel bound)", [r["per_call_parallel"] for r in results])
summary("share of own time per extra call (par.)", [r["per_call_parallel"] / r["base_parallel"] for r in results])
summary("share of own time per extra call (ser.)", [r["per_call_serial"] / r["base_serial"] for r in results if r["base_serial"] > 0])

zero_vs_some = [r for r in results if r["low"] == 0]
print(f"\nendpoints whose two counts are 0 and some (a path that calls nothing vs one that calls): {len(zero_vs_some)}")
some_vs_more = [r for r in results if r["low"] > 0]
print(f"endpoints whose two counts are both above 0: {len(some_vs_more)}")
summary("  share per extra call, both > 0 (par.)", [r["per_call_parallel"] / r["base_parallel"] for r in some_vs_more])
summary("  share per extra call, both > 0 (ser.)", [r["per_call_serial"] / r["base_serial"] for r in some_vs_more if r["base_serial"] > 0])
summary("  ms per extra call, both > 0 (par.)", [r["per_call_parallel"] for r in some_vs_more])
summary("  ms per extra call, both > 0 (ser.)", [r["per_call_serial"] for r in some_vs_more])


print("\n--- calls whose children all took under 1 ms (rt recorded as 0), and at least one child ---")
print("Here own time = rt exactly, under either bound.")
clean = []
for endpoint, rows in samples.items():
    by_call_count = defaultdict(list)
    for k, serial, parallel, rt, sub_ms in rows:
        if k >= 1 and sub_ms:
            by_call_count[k].append(rt)
    common = sorted((k for k, v in by_call_count.items() if len(v) >= MIN_CALLS_PER_COUNT), key=lambda k: -len(by_call_count[k]))
    if len(common) < 2:
        continue
    low, high = sorted(common[:2])
    base = statistics.median(by_call_count[low])
    if base < MIN_OWN_MS:
        continue
    used = [(k, v) for k in common for v in by_call_count[k]]
    clean.append({
        "per_call": (statistics.median(by_call_count[high]) - base) / (high - low),
        "base": base,
        "rho": spearman([u[0] for u in used], [u[1] for u in used]),
        "low": low, "high": high, "n": len(used),
    })
print(f"endpoints: {len(clean)}, calls: {sum(c['n'] for c in clean)}")
summary("Spearman, count vs own time", [c["rho"] for c in clean])
summary("ms per extra call", [c["per_call"] for c in clean])
summary("share of own time per extra call", [c["per_call"] / c["base"] for c in clean])
summary("own time at the lower count, ms", [c["base"] for c in clean])
summary("the two counts: lower", [c["low"] for c in clean])
summary("the two counts: higher", [c["high"] for c in clean])

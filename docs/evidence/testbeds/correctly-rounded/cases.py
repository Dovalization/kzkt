"""Inputs to `exp` and `log`, each with the double nearest its exact result.

Run `python3 -I cases.py > ../../../../tests/fixtures/correctly-rounded.json`. Each value is written
as the hex of its 64 bits, so nothing is rounded twice on the way. A result is computed at 60 and at
120 significant digits, and a case where the two round differently stops the script: 60 digits was
then too few to decide that rounding, and the case needs a closer look rather than a guess.
"""

import json
import math
import random
import struct
from decimal import Decimal, localcontext

SEED = 20261208
COUNT_PER_BAND = 250


def bits(value: float) -> str:
    return struct.pack(">d", value).hex()


def nearest(function, x: float, digits: int) -> float:
    with localcontext() as context:
        context.prec = digits
        context.Emin = -999999
        context.Emax = 999999
        exact = function(Decimal(x))
    return float(exact)


def rounded(function, x: float) -> float:
    coarse = nearest(function, x, 60)
    fine = nearest(function, x, 120)
    if coarse != fine:
        raise SystemExit(f"60 digits do not decide {function.__name__} at {x!r}")
    return fine


def exp_of(value: Decimal) -> Decimal:
    return value.exp()


def log_of(value: Decimal) -> Decimal:
    return value.ln()


generator = random.Random(SEED)
uniform = generator.uniform

exp_bands = [
    lambda: uniform(-1, 1),
    lambda: uniform(-20, 20),
    lambda: uniform(-707, 709),
    lambda: uniform(-745.13, -707),
    lambda: uniform(709, 709.78),
    lambda: math.copysign(10 ** uniform(-20, -1), uniform(-1, 1)),
    lambda: generator.randrange(-1074, 1024) * math.log(2) / 128,
]
log_bands = [
    lambda: 10 ** uniform(-6, 6),
    lambda: 1 + uniform(-2**-7, 2**-7),
    lambda: 1 + math.copysign(10 ** uniform(-15, -8), uniform(-1, 1)),
    lambda: 10 ** uniform(-307, 308),
    lambda: uniform(0, 2.2250738585072014e-308),
    lambda: math.sqrt(2) * (1 + uniform(-1e-3, 1e-3)),
    lambda: math.ldexp(1 + generator.randrange(0, 128) / 128, generator.randrange(-1000, 1000)),
]

exp_inputs = [band() for band in exp_bands for _ in range(COUNT_PER_BAND)]
log_inputs = [band() for band in log_bands for _ in range(COUNT_PER_BAND)]
exp_inputs += [5e-324, -5e-324, 709.782712893384, -745.1332191019411, -708.3964185322641, 1.0, -1.0]
log_inputs += [5e-324, 2.2250738585072014e-308, 1.7976931348623157e308, 2.0, 0.5, 10.0, math.e]

print(
    json.dumps(
        {
            "exp": [[bits(x), bits(rounded(exp_of, x))] for x in exp_inputs],
            "log": [[bits(x), bits(rounded(log_of, x))] for x in log_inputs if x > 0],
        },
        separators=(",", ":"),
    )
)

"""Inputs to `exp`, `log` and `pow`, each with the double nearest its exact result.

Run `python3 -I cases.py > ../../../../tests/fixtures/correctly-rounded.json`. Each value is written
as the hex of its 64 bits, so nothing is rounded twice on the way. A result is computed at 60 and at
120 significant digits, and a case where the two round differently stops the script: 60 digits was
then too few to decide that rounding, and the case needs a closer look rather than a guess.

A `pow` with an integer exponent is computed as an exact fraction instead, and rounded once with
ties to even. A midpoint such as 2^-1075 has no exact form at 120 digits, so a decimal result would
fall on one side of it by chance.
"""

import json
import math
import random
import struct
from decimal import Decimal, localcontext
from fractions import Fraction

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

def pow_nearest(x: float, y: float, digits: int) -> float:
    with localcontext() as context:
        context.prec = digits
        context.Emin = -999999
        context.Emax = 999999
        return float(Decimal(x) ** Decimal(y))


def pow_rounded(x: float, y: float) -> float:
    if y.is_integer() and abs(y) <= 2000:
        try:
            return float(Fraction(x) ** int(y))
        except OverflowError:
            return math.copysign(math.inf, x) if (x < 0 and int(y) % 2 == 1) else math.inf
    coarse = pow_nearest(x, y, 60)
    fine = pow_nearest(x, y, 120)
    if coarse != fine:
        raise SystemExit(f"60 digits do not decide pow at {x!r}, {y!r}")
    return fine


def towards_overflow() -> tuple[float, float]:
    x = uniform(1.01, 10)
    return x, uniform(700, 712) / math.log(x)


def towards_underflow() -> tuple[float, float]:
    x = uniform(0.01, 0.99)
    return x, uniform(700, 750) / -math.log(x)


pow_bands = [
    lambda: (uniform(0.01, 100), uniform(-20, 20)),
    lambda: (10 ** uniform(-300, 300), uniform(-1, 1)),
    lambda: (1 + uniform(-1e-6, 1e-6), math.copysign(10 ** uniform(3, 9), uniform(-1, 1))),
    lambda: (-uniform(0.1, 10), float(generator.randrange(-30, 31))),
    lambda: (float(generator.randrange(2, 1000)), float(generator.randrange(1, 12))),
    towards_overflow,
    towards_underflow,
    lambda: (uniform(0, 2.2250738585072014e-308), uniform(0.1, 1.2)),
]
pow_inputs = [band() for band in pow_bands for _ in range(COUNT_PER_BAND)]
pow_inputs += [
    (134217727.0, 2.0),
    (9.0, 0.5),
    (0.5, 1075.0),
    (0.5, 1074.0),
    (-0.5, 1075.0),
    (2.0, 1023.0),
    (2.0, 1024.0),
    (3.0, 33.0),
    (3.0, 34.0),
    (4.0, 1.5),
    (5e-324, 0.5),
    (1853020188851841.0, 1 / 32),
    (6561.0, 0.25),
    (2.25, 0.5),
    (0.25, -0.5),
    (10.0, 22.0),
    (10.0, 23.0),
    (-3.0, 3.0),
    (-2.0, -1075.0),
]

print(
    json.dumps(
        {
            "exp": [[bits(x), bits(rounded(exp_of, x))] for x in exp_inputs],
            "log": [[bits(x), bits(rounded(log_of, x))] for x in log_inputs if x > 0],
            "pow": [[bits(x), bits(y), bits(pow_rounded(x, y))] for x, y in pow_inputs],
        },
        separators=(",", ":"),
    )
)

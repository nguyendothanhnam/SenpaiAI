"""The path sampling and shape comparison used by shared-games/missing-stroke.ts."""

from functools import lru_cache
from math import dist
import re

TOKEN = re.compile(r"[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?")
COUNTS = {"M": 2, "L": 2, "H": 1, "V": 1, "C": 6, "S": 4, "Q": 4, "T": 2}


def sample_path(path):
    tokens = TOKEN.findall(path)
    points = []
    i, command, previous = 0, "", ""
    current = start = control = (0.0, 0.0)
    while i < len(tokens):
        if tokens[i].isalpha():
            command = tokens[i]
            i += 1
        upper = command.upper()
        if upper == "Z":
            current = start
            points.append(current)
            previous, command = upper, ""
            continue
        count = COUNTS.get(upper, 0)
        if not count or i + count > len(tokens):
            raise ValueError("unsupported_stroke_path")
        values = list(map(float, tokens[i:i + count]))
        i += count
        base = current
        offset = base if command != upper else (0, 0)

        def point(index):
            return values[index] + offset[0], values[index + 1] + offset[1]

        if upper in ("M", "L"):
            current = point(0)
            points.append(current)
            if upper == "M":
                start = current
                command = "l" if command == "m" else "L"
        elif upper in ("H", "V"):
            current = ((values[0] + offset[0], base[1]) if upper == "H"
                       else (base[0], values[0] + offset[1]))
            points.append(current)
        else:
            cubic = upper in ("C", "S")
            reflect = previous in (("C", "S") if cubic else ("Q", "T"))
            reflected = tuple(2 * a - b for a, b in zip(base, control))
            first = point(0) if upper in ("C", "Q") else reflected if reflect else base
            second = point(2) if upper == "C" else point(0) if upper == "S" else first
            end = point(count - 2)
            for n in range(1, 13):
                t = n / 12
                u = 1 - t
                if cubic:
                    result = tuple(u**3 * a + 3 * u**2 * t * b + 3 * u * t**2 * c + t**3 * d
                                   for a, b, c, d in zip(base, first, second, end))
                else:
                    result = tuple(u**2 * a + 2 * u * t * b + t**2 * c for a, b, c in zip(base, first, end))
                points.append(result)
            current, control = end, second if cubic else first
        previous = upper
    if not points:
        raise ValueError("invalid_stroke_path")
    return points


@lru_cache(maxsize=8192)
def resample_path(path):
    points = sample_path(path)
    lengths = [0.0]
    for left, right in zip(points, points[1:]):
        lengths.append(lengths[-1] + dist(left, right))
    samples = []
    for n in range(12):
        target = lengths[-1] * n / 11
        right = max(1, next((i for i, length in enumerate(lengths) if length >= target), -1))
        if right >= len(points):
            samples.append(points[-1])
            continue
        fraction = (target - lengths[right - 1]) / (lengths[right] - lengths[right - 1] or 1)
        samples.append(tuple(a + (b - a) * fraction for a, b in zip(points[right - 1], points[right])))
    return samples


def stroke_difference(left, right):
    a, b = resample_path(left), resample_path(right)
    return min(sum(map(dist, a, b)), sum(map(dist, a, reversed(b)))) / len(a)

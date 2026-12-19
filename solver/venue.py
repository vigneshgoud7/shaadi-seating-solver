"""Planner-controlled warmth estimates in the floor plan's coordinates."""

from copy import deepcopy
from math import hypot


def venue_wedding(wedding, features):
    """Return a new wedding with room temperatures estimated from markers."""
    if not features:
        return wedding
    result = deepcopy(wedding)
    for table in result["tables"]:
        warmth = 60
        for feature in features:
            if not feature["enabled"]:
                continue
            distance = hypot(table["x"] - feature["x"], table["y"] - feature["y"])
            influence = max(0, 1 - distance / feature["radius"])
            warmth += (45 if feature["kind"] == "heater" else -45) * influence
        table["warmth"] = round(max(0, min(100, warmth)))
    return result

"""Generate a deterministic 400-guest demo wedding dataset matching CONTRACT.md."""

from __future__ import annotations

import json
import math
import random
from pathlib import Path

SEED = 42
NUM_GUESTS = 400
NUM_TABLES = 50
TABLE_CAPACITY = 9
ACCESSIBLE_TABLE_COUNT = 9
FRIEND_EDGE_COUNT = 150
OUTPUT_PATH = Path(__file__).resolve().parent / "demo_wedding.json"

FAMILIES = [
    "Kapoor", "Sharma", "Mehta", "Malhotra", "Gupta", "Patel", "Agarwal", "Verma", "Joshi", "Iyer",
    "Nair", "Reddy", "Rao", "Chatterjee", "Banerjee", "Mukherjee", "Bose", "Sengupta", "Das", "Ghosh",
    "Kulkarni", "Deshmukh", "Patil", "Sawant", "Gokhale", "Bhardwaj", "Mishra", "Tiwari", "Pandey", "Dubey",
    "Srivastava", "Saxena", "Mathur", "Bhatia", "Arora", "Chopra", "Khanna", "Sethi", "Tandon", "Anand",
    "Bedi", "Gill", "Sandhu", "Grewal", "Dhillon", "Sidhu", "Chauhan", "Rathore", "Jadeja", "Solanki",
    "Shah", "Desai", "Parekh", "Trivedi", "Bhatt", "Menon", "Pillai", "Krishnan", "Subramanian", "Raman",
    "Shetty", "Hegde", "Kamath", "Pai", "Choudhary", "Mittal", "Jindal", "Bansal", "Goel", "Oberoi",
]

FIRST_NAMES = [
    "Aarav", "Vivaan", "Aditya", "Arjun", "Rohan", "Kabir", "Siddharth", "Vikram", "Rajesh", "Suresh",
    "Harish", "Ramesh", "Mahesh", "Prakash", "Nikhil", "Karan", "Varun", "Ishaan", "Dev", "Pranav",
    "Manish", "Gaurav", "Deepak", "Sandeep", "Ananya", "Diya", "Kavya", "Meera", "Priya", "Neha",
    "Pooja", "Sunita", "Anita", "Indira", "Asha", "Kavita", "Lakshmi", "Shreya", "Tanvi", "Nandini",
    "Riya", "Sneha", "Swati", "Divya", "Aditi", "Radha", "Geeta", "Rekha",
]

# Exactly 8 high-severity feud definitions:
# (family_idx_a, family_idx_b, severity, funny relationship label)
FEUD_SPECS = [
    (0, 1, 9, "Chacha vs Fufaji over the 2019 Diwali dry-fruit mithai box"),
    (2, 3, 8, "Mausi vs Taiji over whose son got a better IIT JEE rank"),
    (4, 5, 10, "Two cousins who showed up wearing the exact same Sabyasachi lehenga"),
    (6, 7, 7, "Bride's college roommate vs Groom's best man after the Goa bachelor trip"),
    (8, 9, 8, "Bua vs Groom's dad over whether the baraat DJ is too loud"),
    (10, 11, 6, "NRI uncle vs Local chacha debating cricket vs baseball"),
    (12, 13, 9, "Two aunties competing for the front-row sangeet dance spotlight"),
    (14, 15, 7, "Dulha's ex-boss vs Dulhan's startup co-founder over unpaid equity"),
]


def build_guests(rng: random.Random) -> tuple[list[dict], dict[str, list[str]]]:
    """Create 400 guests distributed across 70 families."""
    # Start with 4 guests per family (280), then distribute remaining 120 guests.
    family_sizes = [4] * len(FAMILIES)
    remaining = NUM_GUESTS - sum(family_sizes)
    while remaining > 0:
        idx = rng.randrange(len(FAMILIES))
        if family_sizes[idx] < 9:
            family_sizes[idx] += 1
            remaining -= 1

    accessible_indices = set(rng.sample(range(NUM_GUESTS), round(NUM_GUESTS * 0.15)))
    cold_indices = set(rng.sample(range(NUM_GUESTS), round(NUM_GUESTS * 0.25)))

    guests: list[dict] = []
    family_members: dict[str, list[str]] = {}
    guest_num = 0

    for fam_name, size in zip(FAMILIES, family_sizes):
        chosen_firsts = rng.sample(FIRST_NAMES, size)
        members: list[str] = []
        for first in chosen_firsts:
            gid = f"g{guest_num + 1}"
            guests.append(
                {
                    "id": gid,
                    "name": f"{first} {fam_name}",
                    "family": fam_name,
                    "accessible": guest_num in accessible_indices,
                    "coldSensitive": guest_num in cold_indices,
                }
            )
            members.append(gid)
            guest_num += 1
        family_members[fam_name] = members

    return guests, family_members


def build_tables() -> list[dict]:
    """Create 50 tables in a 10x5 grid, warmest near the top-center stage."""
    cols = 10
    rows = 5
    x_step = 110
    y_step = 110
    x_offset = 100
    y_offset = 140
    stage_x = x_offset + (cols - 1) * x_step / 2.0
    stage_y = 40.0

    # Aisle and front-row seats designated as accessible (9 tables = 81 seats for 60 accessible guests)
    accessible_coords = {
        (0, 0), (0, 4), (0, 9),
        (1, 0), (1, 4), (1, 9),
        (2, 0), (2, 4), (2, 9),
    }

    coords = []
    dists = []
    for row in range(rows):
        for col in range(cols):
            x = x_offset + col * x_step
            y = y_offset + row * y_step
            dist = math.hypot(x - stage_x, y - stage_y)
            coords.append((row, col, x, y, dist))
            dists.append(dist)

    min_dist = min(dists)
    max_dist = max(dists)

    tables: list[dict] = []
    for idx, (row, col, x, y, dist) in enumerate(coords, start=1):
        norm = (dist - min_dist) / (max_dist - min_dist)
        warmth = round(95 - 75 * norm)
        tables.append(
            {
                "id": f"t{idx}",
                "capacity": TABLE_CAPACITY,
                "warmth": warmth,
                "accessible": (row, col) in accessible_coords,
                "available": True,
                "x": x,
                "y": y,
            }
        )

    assert sum(1 for t in tables if t["accessible"]) == ACCESSIBLE_TABLE_COUNT
    return tables


def build_edges(
    rng: random.Random, guests: list[dict], family_members: dict[str, list[str]]
) -> list[dict]:
    """Create 8 feud edges, intra-family edges, and ~150 friend edges."""
    edges: list[dict] = []
    seen_pairs: set[tuple[str, str]] = set()

    def add_edge(a: str, b: str, edge_type: str, severity: int) -> bool:
        pair = (a, b) if a < b else (b, a)
        if a == b or pair in seen_pairs:
            return False
        seen_pairs.add(pair)
        edges.append({"a": a, "b": b, "type": edge_type, "severity": severity})
        return True

    # 1. Exactly 8 feud edges (severity 6..10)
    for fam_a_idx, fam_b_idx, severity, _label in FEUD_SPECS:
        a = rng.choice(family_members[FAMILIES[fam_a_idx]])
        b = rng.choice(family_members[FAMILIES[fam_b_idx]])
        added = add_edge(a, b, "feud", severity)
        assert added, f"Duplicate feud pair encountered for {a}, {b}"

    # 2. Family edges connecting every member within each family (chain keeps graph sparse & fast)
    for members in family_members.values():
        for i in range(len(members) - 1):
            add_edge(members[i], members[i + 1], "family", rng.randint(6, 9))

    # 3. About 150 cross-family friend edges
    friend_added = 0
    guest_ids = [g["id"] for g in guests]
    guest_family = {g["id"]: g["family"] for g in guests}
    while friend_added < FRIEND_EDGE_COUNT:
        a, b = rng.sample(guest_ids, 2)
        if guest_family[a] == guest_family[b]:
            continue
        if add_edge(a, b, "friend", rng.randint(4, 9)):
            friend_added += 1

    return edges


def generate_demo_wedding() -> dict:
    """Assemble the complete demo wedding object per CONTRACT.md."""
    rng = random.Random(SEED)
    guests, family_members = build_guests(rng)
    tables = build_tables()
    edges = build_edges(rng, guests, family_members)
    return {
        "weddingId": "shaadi-demo-400",
        "guests": guests,
        "tables": tables,
        "edges": edges,
    }


def main() -> None:
    wedding = generate_demo_wedding()
    OUTPUT_PATH.write_text(json.dumps(wedding, indent=2) + "\n", encoding="utf-8")

    guests = wedding["guests"]
    tables = wedding["tables"]
    edges = wedding["edges"]
    feuds = [e for e in edges if e["type"] == "feud"]
    friends = [e for e in edges if e["type"] == "friend"]
    families = [e for e in edges if e["type"] == "family"]

    print(f"Wrote {OUTPUT_PATH}")
    print(
        f"Guests: {len(guests)} | Families: {len({g['family'] for g in guests})} | "
        f"Accessible guests: {sum(g['accessible'] for g in guests)} | "
        f"Cold-sensitive: {sum(g['coldSensitive'] for g in guests)}"
    )
    print(
        f"Tables: {len(tables)} | Accessible tables: {sum(t['accessible'] for t in tables)} | "
        f"Warmth range: {min(t['warmth'] for t in tables)}..{max(t['warmth'] for t in tables)}"
    )
    print(
        f"Edges: {len(edges)} (family={len(families)}, friend={len(friends)}, feud={len(feuds)})"
    )


if __name__ == "__main__":
    main()

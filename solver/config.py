HARD_FEUD_SEVERITY = 8
SOFT_FEUD_WEIGHT = 1

# Give both positive edge types the same fixed reward until weights are tuned.
FRIEND_REWARD = 5
FAMILY_REWARD = 5
SAME_TABLE_REWARDS = {"friend": FRIEND_REWARD, "family": FAMILY_REWARD}
MAX_WARMTH = 100
WARMTH_REWARD_PER_POINT = 1

# A move costs more than the largest reward from any one seating preference.
MOVEMENT_PENALTY = 1 + max(
    FRIEND_REWARD, FAMILY_REWARD, MAX_WARMTH * WARMTH_REWARD_PER_POINT
)

# Family reward multiplier, warmth multiplier, and base cost per changed seat.
PLAN_PROFILES = {
    "balanced": (1, 1, MOVEMENT_PENALTY),
    "family": (8, 1, MOVEMENT_PENALTY),
    "comfort": (1, 4, MOVEMENT_PENALTY),
    "stability": (1, 1, MOVEMENT_PENALTY * 10),
}

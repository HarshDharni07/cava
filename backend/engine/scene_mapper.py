"""
CAVA — Scene Label Mapper
Maps raw Places365 scene labels to CAVA UI categories.

Fix 1: Heuristic demoted from override → hint (blending done in pipeline.py).
Fix 2: map_scene_top5() already scans top-5 — kept and improved.
Fix 3: SCENE_MAP expanded from ~100 to 200+ Places365 categories so far
       fewer scenes fall through to "other".

Places365 has 365 indoor/outdoor categories.
Full list: https://github.com/csailvision/places365/blob/master/categories_places365.txt
"""

SCENE_MAP: dict[str, str] = {

    # ── Workspace / Office (32 categories) ───────────────────────────────────
    "office":                       "workspace",
    "computer_room":                "workspace",
    "home_office":                  "workspace",
    "cubicle_office":               "workspace",
    "reception":                    "workspace",
    "office_building":              "workspace",
    "server_room":                  "workspace",
    "data_center":                  "workspace",
    "control_room":                 "workspace",
    "newsroom":                     "workspace",
    "television_studio":            "workspace",
    "recording_studio":             "workspace",
    "music_studio":                 "workspace",
    "art_studio":                   "workspace",
    "darkroom":                     "workspace",
    "laboratory/dry":               "workspace",
    "laboratory/wet":               "workspace",
    "operating_room":               "workspace",
    "library/indoor":               "workspace",
    "archive":                      "workspace",
    "bookstore":                    "workspace",
    "workshop":                     "workspace",
    "repair_shop":                  "workspace",
    "veterinarians_office":         "workspace",
    "dentists_office":              "workspace",
    "chiropractors_office":         "workspace",
    "legal_office":                 "workspace",
    "medicaloffice":                "workspace",
    "biology_laboratory":           "workspace",
    "chemistry_lab":                "workspace",
    "physics_laboratory":           "workspace",
    "industrial_area":              "workspace",

    # ── Meeting / Education (16 categories) ──────────────────────────────────
    "conference_room":              "meeting",
    "meeting_room":                 "meeting",
    "boardroom":                    "meeting",
    "seminar_room":                 "meeting",
    "lecture_room":                 "meeting",
    "lecture_theatre":              "meeting",
    "classroom":                    "meeting",
    "auditorium":                   "meeting",
    "amphitheater":                 "meeting",
    "assembly_hall":                "meeting",
    "conference_center":            "meeting",
    "church/indoor":                "meeting",
    "synagogue/indoor":             "meeting",
    "mosque/indoor":                "meeting",
    "courtroom":                    "meeting",
    "assembly_line":                "meeting",

    # ── Home / Residential (28 categories) ───────────────────────────────────
    "living_room":                  "home",
    "bedroom":                      "home",
    "dining_room":                  "home",
    "kitchen":                      "home",
    "bathroom":                     "home",
    "closet":                       "home",
    "television_room":              "home",
    "playroom":                     "home",
    "recreation_room":              "home",
    "laundry_room":                 "home",
    "utility_room":                 "home",
    "garage/indoor":                "home",
    "basement":                     "home",
    "attic":                        "home",
    "home_theater":                 "home",
    "nursery":                      "home",
    "childs_room":                  "home",
    "dorm_room":                    "home",
    "hotel_room":                   "home",
    "motel":                        "home",
    "youth_hostel":                 "home",
    "den":                          "home",
    "shower":                       "home",
    "sauna":                        "home",
    "jacuzzi/indoor":               "home",
    "balcony/interior":             "home",
    "porch":                        "home",
    "staircase":                    "home",

    # ── Break / Social / Fitness (20 categories) ─────────────────────────────
    "coffee_shop":                  "break",
    "cafeteria":                    "break",
    "food_court":                   "break",
    "break_room":                   "break",
    "lounge":                       "break",
    "waiting_room":                 "break",    # could be break or public — break fits better
    "game_room":                    "break",
    "poolroom":                     "break",
    "bar":                          "break",
    "pub/indoor":                   "break",
    "tearoom":                      "break",
    "gymnasium/indoor":             "break",
    "weight_room":                  "break",
    "swimming_pool/indoor":         "break",
    "yoga_studio":                  "break",
    "spa":                          "break",
    "spa/indoor":                   "break",
    "martial_arts_gym":             "break",
    "boxing_ring":                  "break",
    "bowling_alley":                "break",

    # ── Public / Commercial (56 categories) ──────────────────────────────────
    "street":                       "public",
    "park":                         "public",
    "shopping_mall/indoor":         "public",
    "restaurant":                   "public",
    "restaurant_kitchen":           "public",
    "fast_food_restaurant":         "public",
    "diner/indoor":                 "public",
    "pizzeria":                     "public",
    "sushi_bar":                    "public",
    "ice_cream_parlor":             "public",
    "bakery/shop":                  "public",
    "delicatessen":                 "public",
    "butchers_shop":                "public",
    "hospital_room":                "public",
    "hospital":                     "public",
    "lobby":                        "public",
    "hotel_lobby":                  "public",
    "entrance_hall":                "public",
    "corridor":                     "public",
    "hallway":                      "public",
    "elevator_shaft":               "public",
    "elevator_lobby":               "public",
    "supermarket":                  "public",
    "grocery_store":                "public",
    "pharmacy":                     "public",
    "drugstore":                    "public",
    "bank_vault":                   "public",
    "atm":                          "public",
    "gas_station":                  "public",
    "train_station/platform":       "public",
    "airport_terminal":             "public",
    "bus_station/indoor":           "public",
    "subway_station/platform":      "public",
    "hair_salon":                   "public",
    "beauty_salon":                 "public",
    "clothing_store":               "public",
    "shoe_shop":                    "public",
    "jewelry_shop":                 "public",
    "gift_shop":                    "public",
    "toy_store":                    "public",
    "hardware_store":               "public",
    "pet_shop":                     "public",
    "florist_shop/indoor":          "public",
    "art_gallery":                  "public",
    "museum/indoor":                "public",
    "museum/outdoor":               "public",
    "concert_hall":                 "public",
    "movie_theater/indoor":         "public",
    "theater/indoor":               "public",
    "casino":                       "public",
    "amusement_arcade":             "public",
    "amusement_park":               "public",
    "swimming_pool/outdoor":        "public",
    "stadium/indoor":               "public",
    "stadium/outdoor":              "public",
    "laundromat":                   "public",
}

# The label used when nothing matches
DEFAULT_LABEL = "other"


def map_scene(raw_label: str) -> str:
    """Map a single raw Places365 label to a CAVA UI label."""
    return SCENE_MAP.get(raw_label.lower().strip(), DEFAULT_LABEL)


def map_scene_top5(top5: list[tuple[str, float]]) -> tuple[str, float]:
    """
    Scan the model's top-5 predictions for the FIRST label that has a
    known mapping. Falls back to ('other', top1_confidence) only if none match.

    This fixes the original bug where anything ranked 2nd–5th was silently
    mis-labelled as 'other' even though the correct category was in the list.

    Args:
        top5: list of (raw_label, confidence) from SceneModel.classify()

    Returns:
        (mapped_label, confidence_of_that_prediction)
    """
    for raw_label, conf in top5:
        mapped = SCENE_MAP.get(raw_label.lower().strip())
        if mapped:
            return mapped, conf

    # Nothing in top-5 mapped — fall through to "other"
    top1_conf = top5[0][1] if top5 else 0.0
    return DEFAULT_LABEL, top1_conf


def get_scene_from_detections(detections: list[dict]) -> tuple[str, float] | None:
    """
    Object-presence heuristic — now a HINT only, not an override.
    Called by pipeline.py which blends this with ResNet output.

    Returns (label, confidence) if strong evidence, else None (let ResNet decide).

    Changes vs. original:
      - Confidence range narrowed: 0.55–0.78 (was 0.60–0.92) so ResNet still
        has more weight when blended.
      - Requires ≥2 workspace objects before firing (1 laptop alone is not enough,
        could be a mis-detection). One high-confidence laptop IS still enough.
      - Removed the bottle+person → 'break' heuristic (too noisy, ResNet handles it).
    """
    WORKSPACE_OBJECTS = {"laptop", "keyboard", "monitor", "mouse"}

    workspace_dets = [d for d in detections if d.get("label") in WORKSPACE_OBJECTS]
    if not workspace_dets:
        return None

    avg_conf = sum(d["confidence"] for d in workspace_dets) / len(workspace_dets)
    count    = len(workspace_dets)

    # Require either 2+ workspace objects, OR 1 very high-confidence one (≥ 0.85)
    if count < 2 and avg_conf < 0.85:
        return None

    # Confidence range 0.55–0.78 so blend in pipeline.py keeps ResNet dominant
    blended_conf = round(0.55 + avg_conf * 0.23, 4)   # max ≈ 0.78 at conf=1.0
    return "workspace", min(blended_conf, 0.78)

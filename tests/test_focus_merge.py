from dayanpi.focus.merge import merge_readings
from dayanpi.vision.detector import Box, Detection, FrameReading

BOX = Box(10, 10, 50, 50)


def make_reading(camera: str, elapsed_ms: float) -> FrameReading:
    reading = FrameReading(
        people=[Detection(f"{camera} person", 0.9, BOX)],
        phones=[Detection(f"{camera} phone", 0.6, BOX)],
        elapsed_ms=elapsed_ms,
    )
    return reading


def read_labels(detections: list[Detection]) -> list[str]:
    labels = [detection.label for detection in detections]
    return labels


def test_both_cameras_share_people_and_phones():
    front = make_reading("front", 200.0)
    side = make_reading("side", 180.0)
    merged = merge_readings(front, side)
    assert read_labels(merged.people) == ["front person", "side person"]
    assert read_labels(merged.phones) == ["front phone", "side phone"]
    assert merged.elapsed_ms == 380.0
    assert merged.side is side


def test_merging_leaves_both_readings_alone():
    front = make_reading("front", 200.0)
    side = make_reading("side", 180.0)
    merge_readings(front, side)
    assert read_labels(front.people) == ["front person"]
    assert read_labels(side.people) == ["side person"]
    assert front.side is None


def test_only_the_front_camera_returns_its_reading_untouched():
    front = make_reading("front", 200.0)
    assert merge_readings(front, None) is front


def test_only_the_side_camera_gives_its_finds():
    side = make_reading("side", 180.0)
    merged = merge_readings(None, side)
    assert read_labels(merged.people) == ["side person"]
    assert read_labels(merged.phones) == ["side phone"]
    assert merged.elapsed_ms == 180.0
    assert merged.side is side


def test_neither_camera_means_no_reading():
    assert merge_readings(None, None) is None

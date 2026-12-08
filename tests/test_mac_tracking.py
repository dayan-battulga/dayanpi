import json
import logging

from dayanpi.focus.mac_tracking import MacTrackingSetting


def test_it_starts_on_without_a_file(tmp_path):
    setting = MacTrackingSetting(tmp_path / "mac_tracking.json")
    assert setting.read()["enabled"] is True
    assert not (tmp_path / "mac_tracking.json").exists(), "nothing written until it changes"


def test_a_restart_keeps_the_last_pick(tmp_path):
    path = tmp_path / "mac_tracking.json"
    assert MacTrackingSetting(path).update({"enabled": False}) is True
    assert json.loads(path.read_text()) == {"enabled": False}
    restarted = MacTrackingSetting(path)
    assert restarted.read()["enabled"] is False
    assert restarted.update({"enabled": False}) is False, "same value, no change"
    assert restarted.update({"enabled": True}) is True
    assert MacTrackingSetting(path).read()["enabled"] is True
    assert list(tmp_path.glob("*.tmp")) == []


def test_an_unreadable_file_means_on(tmp_path, caplog):
    path = tmp_path / "mac_tracking.json"
    for broken in ("{not json", '["enabled"]', '{"enabled": "no"}'):
        path.write_text(broken)
        with caplog.at_level(logging.WARNING):
            assert MacTrackingSetting(path).read()["enabled"] is True
    assert caplog.text.count("couldn't read") == 2, "a non-bool value just means on"

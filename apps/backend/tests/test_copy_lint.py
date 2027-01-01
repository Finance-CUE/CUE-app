"""TONE-01: the copy check runs on every build (docs/product/tone-guide.md)."""

from app.features.notify import registry, tone


def test_every_registry_line_passes_the_tone_check():
    assert tone.check_registry() == {}


def test_a_planted_banned_word_fails_the_check():
    planted = registry.Line("You overspent on {category}", "That was a bad week. You should stop.")
    problems = tone.check_line(planted)
    assert "banned word 'overspent'" in problems
    assert "banned word 'bad'" in problems and "banned word 'you should'" in problems


def test_emotion_words_emoji_and_length_fail_the_check():
    assert tone.check_line(registry.Line("Feeling stressed?", "Tap here.")) == [
        "emotion word 'feeling'",
        "emotion word 'stressed'",
    ]
    assert tone.check_line(registry.Line("Nice one \U0001f389", "Saved.")) == ["emoji"]
    assert tone.check_line(registry.Line("x" * 41, "y")) == ["title is 41 characters"]
    assert tone.check_line(registry.Line("{nope}", "y")) == ["unknown placeholder"]


def test_every_allowed_exception_still_needs_it():
    """An exception that now passes should come off the list."""
    for (situation, voice), _reason in tone.ALLOWED.items():
        assert tone.check_line(registry.situations()[situation][voice]), (situation, voice)

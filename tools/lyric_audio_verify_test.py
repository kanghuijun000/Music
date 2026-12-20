#!/usr/bin/env python3
"""Focused identity tests for the live lyric regression verifier."""
from unittest.mock import patch
import lyric_audio_verify as verifier
from lyric_audio_verify import norm, verify

EXPECTED_ARTISTS = "김하온 (HAON), Nosun, Raf Sandou, Marv, 정준혁"
IDENTITY = (
    "TICK TOCK (Feat. ZICO) (Prod. by ZICO, Crush) [쇼미더머니 12 Episode 1]",
    "TICK TOCK",
    EXPECTED_ARTISTS,
    "Mnet K-POP",
    "",
)

def result_for(app_artist: str) -> dict:
    snapshot = {
        "track": {"title": "TICK TOCK", "artist": app_artist, "source": "SyncLRC"},
        "lines": [{"time": 1.0, "text": "검증 가사"}],
        "timingBasis": "catalog",
        "lyricOffsetSeconds": 0,
        "plainLyricsPresent": True,
    }
    return verify(None, "test-video", snapshot, IDENTITY)

assert result_for(EXPECTED_ARTISTS)["identity_verified"], "full credited artist lineup must match itself"
assert result_for("Nosun")["identity_verified"], "a single credited performer must match the collaboration"
assert not result_for("Unrelated Artist")["identity_verified"], "an unrelated artist must be rejected"
assert norm("OneRepublicVEVO") == norm("OneRepublic"), "VEVO channel suffix must not alter artist identity"
assert abs(verifier.effective_app_offset({"lyricOffsetSeconds": 1.2, "videoManualAdvanceSeconds": 0.95, "lyricLeadSeconds": 0.04}) - 0.21) < 1e-9, "manual video correction and display lead must be included in the effective app offset"
assert abs(verifier.effective_app_offset({"lyricOffsetSeconds": 0.0}) + 0.04) < 1e-9, "legacy snapshots must include the display lead"

def identify_title(title: str, author: str):
    with patch("lyric_audio_verify.fetch_json", return_value={"title": title, "author_name": author}):
        with patch("lyric_audio_verify.fetch_video_description", return_value=""):
            return verifier.identify("test-video")

def verify_parsed_identity(title: str, author: str, app_title: str, app_artist: str):
    identity = identify_title(title, author)
    snapshot = {
        "track": {"title": app_title, "artist": app_artist, "source": "LRCLIB"},
        "lines": [{"time": 1.0, "text": "검증 가사"}],
        "timingBasis": "catalog",
        "lyricOffsetSeconds": 0,
        "plainLyricsPresent": True,
    }
    return identity, verify(None, "test-video", snapshot, identity)

# These were false-negative QA cases: presentation labels and channel metadata
# must not be mistaken for part of the song identity.
younha_identity, younha_result = verify_parsed_identity(
    "윤하(YOUNHA) - 사건의 지평선 M/V", "YOUNHA", "사건의 지평선", "YOUNHA")
assert younha_identity[1] == "사건의 지평선", younha_identity
assert younha_result["identity_verified"], younha_result

bts_identity, bts_result = verify_parsed_identity(
    "BTS (방탄소년단) 'Dynamite' Official MV", "HYBE LABELS", "Dynamite", "BTS")
assert bts_identity[1] == "Dynamite" and norm(bts_identity[2]) == norm("BTS"), bts_identity
assert bts_result["identity_verified"], bts_result

newjeans_identity, newjeans_result = verify_parsed_identity(
    "NewJeans (뉴진스) 'Ditto' Performance Video", "HYBE LABELS", "Ditto", "NewJeans")
assert newjeans_identity[1] == "Ditto" and norm(newjeans_identity[2]) == norm("NewJeans"), newjeans_identity
assert newjeans_result["identity_verified"], newjeans_result


# Japanese script must remain part of the identity instead of normalizing to an empty string.
assert norm("夜に駆ける") == "夜に駆ける", "Japanese kanji/kana title must be retained by identity normalization"
assert norm("ヒロイン") == "ヒロイン", "Japanese katakana title must be retained by identity normalization"

yoasobi_identity, yoasobi_result = verify_parsed_identity(
    "YOASOBI (요아소비) - 夜に駆ける (밤을 달리다) [가사/Lyrics]",
    "웅키", "夜に駆ける", "YOASOBI")
assert yoasobi_identity[1] == "夜に駆ける" and norm(yoasobi_identity[2]) == norm("YOASOBI"), yoasobi_identity
assert yoasobi_result["identity_verified"], yoasobi_result

yoasobi_pipe_identity, yoasobi_pipe_result = verify_parsed_identity(
    "YOASOBI | 밤을 달리다「夜に駆ける」 | 가사/자막",
    "Hakhava", "夜に駆ける", "YOASOBI")
assert yoasobi_pipe_identity[1] == "夜に駆ける" and norm(yoasobi_pipe_identity[2]) == norm("YOASOBI"), yoasobi_pipe_identity
assert yoasobi_pipe_result["identity_verified"], yoasobi_pipe_result

heroine_identity, heroine_result = verify_parsed_identity(
    "눈이 예쁘다고 웃는 네가 좋아❄️: 백넘버 - 히로인(ヒロイン) [가사/발음/한글 자막/해석]",
    "한본냥", "ヒロイン", "back number")
assert heroine_identity[1] == "ヒロイン" and norm(heroine_identity[2]) == norm("백넘버"), heroine_identity
assert heroine_result["identity_verified"], heroine_result

# First-line calibration diagnostics must detect small signed offsets without
# treating them as automatic corrections.
near_late = verifier.measure_first_line_anchor(
    5.0, [(0.91, 5.05, 5.42, 0, 2)], 0.0)
assert near_late["verified"] and abs(near_late["first_line_signed_error_seconds"] - 0.05) < 1e-9, near_late
assert abs(near_late["first_line_suggested_offset_delta_seconds"] + 0.05) < 1e-9, near_late
near_early = verifier.measure_first_line_anchor(
    5.0, [(0.94, 4.85, 5.20, 0, 2)], 0.0)
assert near_early["verified"] and abs(near_early["first_line_signed_error_seconds"] + 0.15) < 1e-9, near_early
assert abs(near_early["first_line_suggested_offset_delta_seconds"] - 0.15) < 1e-9, near_early
assert near_late["automatic_correction_applied"] is False, near_late
assert near_late["calibration_eligible"] is False, near_late
assert near_late["measurement_uncertainty_seconds"] is None, near_late
assert not verifier.measure_first_line_anchor(
    5.0, [(0.60, 5.05, 5.42, 0, 2)], 0.0)["verified"], "low-confidence phrase match must not be accepted"
assert not verifier.measure_first_line_anchor(
    5.0, [], 0.0)["verified"], "missing vocal evidence must remain unverified"


# Robust drift detector: distributed high-confidence anchors should reveal a
# progressive lead, while constant offsets, sparse anchors and outliers should
# never produce an eligible affine calibration.
linear = [(t, 1.071429 * t + 0.12, 0.92) for t in range(0, 91, 5)]
linear_fit = verifier.fit_affine_timing_model(linear)
assert linear_fit["eligible"] and abs(linear_fit["scale"] - 1.071429) < 0.002, linear_fit
assert linear_fit["median_residual_seconds"] <= 0.01, linear_fit
constant = [(t, t + 0.18, 0.90) for t in range(0, 91, 5)]
constant_fit = verifier.fit_affine_timing_model(constant)
assert not constant_fit["eligible"], constant_fit
sparse = [(t, 1.07 * t, 0.95) for t in (0, 4, 8, 12, 16)]
assert not verifier.fit_affine_timing_model(sparse)["eligible"], "short coverage must not calibrate"
outliers = [(t, 1.06 * t + (4.0 if t == 35 else 0.0), 0.90) for t in range(0, 91, 5)]
outlier_fit = verifier.fit_affine_timing_model(outliers)
assert outlier_fit["eligible"] and abs(outlier_fit["scale"] - 1.06) < 0.003, outlier_fit
abrupt = [(time, time + (0.0 if time < 45 else 2.0), 0.92) for time in range(0, 91, 5)]
abrupt_fit = verifier.fit_affine_timing_model(abrupt)
assert not abrupt_fit["eligible"], "an abrupt section jump must not be misclassified as smooth linear drift"
low_confidence = [(t, 1.07 * t, 0.40) for t in range(0, 91, 5)]
assert not verifier.fit_affine_timing_model(low_confidence)["eligible"], "weak text matches must be rejected"


# Affine drift approval must be supported across most of the lyric timeline,
# with observations distributed across at least three of four time regions.
full_coverage = [(t, 1.06 * t, 0.93) for t in range(0, 91, 5)]
full_coverage_result = verifier.validate_affine_anchor_coverage(
    full_coverage, list(range(0, 91, 5)))
assert full_coverage_result["eligible"], full_coverage_result
early_cluster = [(t, 1.06 * t, 0.93) for t in range(0, 46, 5)]
early_cluster_result = verifier.validate_affine_anchor_coverage(
    early_cluster, list(range(0, 91, 5)))
assert not early_cluster_result["eligible"], early_cluster_result
two_region = [(t, 1.06 * t, 0.93) for t in list(range(0, 21, 5)) + list(range(70, 91, 5))]
two_region_result = verifier.validate_affine_anchor_coverage(
    two_region, list(range(0, 91, 5)))
assert not two_region_result["eligible"], two_region_result


# The selected anchor must carry the start time of the winning candidate,
# not the final candidate visited while building the options list.
selected = verifier.choose_candidate_for_line(
    [(0.95, 10.0, 10.4, 0, 1), (0.60, 14.0, 14.4, 2, 3)],
    10.5,
    set()
)
assert selected is not None and selected[-1] == 10.0, selected

print("PASS: identity matching, affine drift detection, and conservative calibration safeguards")

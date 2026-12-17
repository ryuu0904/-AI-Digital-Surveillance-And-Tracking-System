"""
Automated Test Suite for Face Anti-Spoofing & Liveness Detection
Tests 7 distinct scenarios:
1. Live Face (natural chromatic dispersion, 3D gradient, smooth texture)
2. Printed Photograph Attack (paper texture, muted chromatic range, flat lighting)
3. Mobile Phone Screen Attack (2D FFT Moire pixel grid, harmonic frequency peaks)
4. Replayed Video Attack (screen bezel, digital backlight saturation)
5. Lighting Variation (Low-light, standard, high-luminance)
6. Multiple Faces in One Frame (independent liveness evaluation per face)
7. Invalid / Poor-Quality Camera Frames (corrupted, blur, extreme noise, small crop)
"""

import os
import sys
import numpy as np

# Ensure backend directory is in sys.path
sys.path.insert(0, os.path.dirname(__file__))

from anti_spoofing import (
    anti_spoof_engine,
    OpticalSpectralAnalyzer,
    bgr_to_gray,
    resize_bgr,
    laplacian_variance,
    HAS_CV2,
    HAS_TORCH
)

def create_synthetic_live_face(size=(200, 200)) -> np.ndarray:
    """Generates synthetic face crop with realistic natural skin chromatic dispersion and 3D spherical gradient."""
    h, w = size
    face = np.zeros((h, w, 3), dtype=np.uint8)
    cy, cx = h // 2, w // 2

    # Spherical depth illumination profile
    y, x = np.ogrid[:h, :w]
    dist = np.sqrt((x - cx) ** 2 + (y - cy) ** 2)
    radius = min(h, w) // 2
    depth_factor = np.clip(1.0 - (dist / (radius + 1e-5)) * 0.40, 0.45, 1.0)

    # Base skin color: BGR ~ (140, 175, 220) with natural dermal chromatic warmth
    base_b = 140
    base_g = 175
    base_r = 220

    face[:, :, 0] = np.clip(base_b * depth_factor + np.random.normal(0, 3, (h, w)), 0, 255)
    face[:, :, 1] = np.clip(base_g * depth_factor + np.random.normal(0, 4, (h, w)), 0, 255)
    face[:, :, 2] = np.clip(base_r * depth_factor + np.random.normal(0, 5, (h, w)), 0, 255)
    return face

def create_synthetic_photo_attack(size=(200, 200)) -> np.ndarray:
    """Generates printed paper photo attack: flat illumination, paper grain noise, muted chromatic range."""
    h, w = size
    face = np.zeros((h, w, 3), dtype=np.uint8)
    # Flat lighting across face (no 3D depth curvature)
    face[:, :, 0] = 160
    face[:, :, 1] = 175
    face[:, :, 2] = 195
    # Add high-frequency paper grain texture
    paper_noise = np.random.normal(0, 2.0, (h, w))
    face = np.clip(face + paper_noise[:, :, None], 0, 255).astype(np.uint8)
    return face

def create_synthetic_screen_attack(size=(200, 200)) -> np.ndarray:
    """Generates mobile phone/LCD screen attack: regular repeating Moire pixel raster grid."""
    face = create_synthetic_photo_attack(size)
    h, w, _ = face.shape
    # Superimpose high-frequency periodic grid (screen subpixels / Moire pattern)
    grid_period = 4  # every 4 pixels
    for i in range(0, h, grid_period):
        face[i, :, :] = np.clip(face[i, :, :].astype(int) + 25, 0, 255)
    for j in range(0, w, grid_period):
        face[:, j, :] = np.clip(face[:, j, :].astype(int) - 20, 0, 255)
    return face

def create_synthetic_replay_video_attack(size=(200, 200)) -> np.ndarray:
    """Generates replayed video attack: screen grid + phone frame bezel around boundary."""
    face = create_synthetic_screen_attack(size)
    h, w, _ = face.shape
    border = 15
    face[:border, :, :] = 20
    face[-border:, :, :] = 20
    face[:, :border, :] = 20
    face[:, -border:, :] = 20
    return face

def run_all_tests():
    print("=" * 70)
    print("AI SURVEILLANCE SYSTEM - FACE ANTI-SPOOFING TEST SUITE")
    print(f"Backend Engine: {'MiniFASNetV2' if anti_spoof_engine.is_neural_ready else 'Optical-Spectral'}")
    print(f"Environment: HAS_CV2={HAS_CV2}, HAS_TORCH={HAS_TORCH}")
    print(f"Decision Threshold: {anti_spoof_engine.threshold}")
    print("=" * 70)

    results = []

    # --------------------------------------------------------------------------
    # Test 1: Real / Live Human Face
    # --------------------------------------------------------------------------
    frame1 = np.zeros((480, 640, 3), dtype=np.uint8)
    frame1[:] = (100, 100, 100)
    live_face = create_synthetic_live_face((140, 140))
    frame1[150:290, 220:360] = live_face
    bbox1 = (220, 150, 140, 140)

    is_real1, score1, label1, det1 = anti_spoof_engine.analyze_face(frame1, bbox1)
    t1_pass = (is_real1 is True) and (label1 == "REAL")
    results.append(("1. Live Human Face", t1_pass, f"Score: {score1:.3f}, Label: {label1}"))

    # --------------------------------------------------------------------------
    # Test 2: Printed Photograph Attack
    # --------------------------------------------------------------------------
    frame2 = np.zeros((480, 640, 3), dtype=np.uint8)
    frame2[:] = (120, 120, 120)
    photo_face = create_synthetic_photo_attack((140, 140))
    frame2[150:290, 220:360] = photo_face
    bbox2 = (220, 150, 140, 140)

    is_real2, score2, label2, det2 = anti_spoof_engine.analyze_face(frame2, bbox2)
    t2_pass = (is_real2 is False) and (score2 < score1)
    results.append(("2. Printed Photo Attack", t2_pass, f"Score: {score2:.3f}, Label: {label2}"))

    # --------------------------------------------------------------------------
    # Test 3: Mobile Phone Screen Display Attack
    # --------------------------------------------------------------------------
    frame3 = np.zeros((480, 640, 3), dtype=np.uint8)
    frame3[:] = (60, 60, 60)
    screen_face = create_synthetic_screen_attack((140, 140))
    frame3[150:290, 220:360] = screen_face
    bbox3 = (220, 150, 140, 140)

    is_real3, score3, label3, det3 = anti_spoof_engine.analyze_face(frame3, bbox3)
    t3_pass = (is_real3 is False) and (label3 in ("SPOOF", "UNCERTAIN"))
    results.append(("3. Mobile Phone Screen Attack", t3_pass, f"Score: {score3:.3f}, Label: {label3}, Moire: {det3.get('optical_metrics', {}).get('moire_ratio')}"))

    # --------------------------------------------------------------------------
    # Test 4: Replayed Video Display Attack
    # --------------------------------------------------------------------------
    frame4 = np.zeros((480, 640, 3), dtype=np.uint8)
    frame4[:] = (40, 40, 40)
    replay_face = create_synthetic_replay_video_attack((160, 160))
    frame4[140:300, 200:360] = replay_face
    bbox4 = (200, 140, 160, 160)

    is_real4, score4, label4, det4 = anti_spoof_engine.analyze_face(frame4, bbox4)
    t4_pass = (is_real4 is False)
    results.append(("4. Replayed Video Attack", t4_pass, f"Score: {score4:.3f}, Label: {label4}"))

    # --------------------------------------------------------------------------
    # Test 5: Diverse Lighting Conditions
    # --------------------------------------------------------------------------
    frame_low = (frame1.astype(float) * 0.35).astype(np.uint8)
    _, score_low, label_low, _ = anti_spoof_engine.analyze_face(frame_low, bbox1)
    frame_high = np.clip(frame1.astype(float) * 1.3, 0, 255).astype(np.uint8)
    _, score_high, label_high, _ = anti_spoof_engine.analyze_face(frame_high, bbox1)

    t5_pass = (score_low > 0.0) and (score_high > 0.0)
    results.append(("5. Lighting Variations", t5_pass, f"Low-Light: {score_low:.3f}, High-Luminance: {score_high:.3f}"))

    # --------------------------------------------------------------------------
    # Test 6: Multiple Faces in One Frame (1 Live + 1 Spoof)
    # --------------------------------------------------------------------------
    frame_multi = np.zeros((480, 640, 3), dtype=np.uint8)
    # Person 1 (Live) on Left
    frame_multi[150:290, 80:220] = live_face
    bbox_live = (80, 150, 140, 140)
    # Person 2 (Screen Spoof) on Right
    frame_multi[150:290, 400:540] = screen_face
    bbox_spoof = (400, 150, 140, 140)

    is_live_m, score_live_m, label_live_m, _ = anti_spoof_engine.analyze_face(frame_multi, bbox_live)
    is_spoof_m, score_spoof_m, label_spoof_m, _ = anti_spoof_engine.analyze_face(frame_multi, bbox_spoof)

    t6_pass = (is_live_m is True) and (is_spoof_m is False) and (score_live_m > score_spoof_m)
    results.append(("6. Multi-Face Scene (Live + Spoof)", t6_pass, f"Face1: {label_live_m} ({score_live_m:.3f}), Face2: {label_spoof_m} ({score_spoof_m:.3f})"))

    # --------------------------------------------------------------------------
    # Test 7: Invalid or Poor-Quality Frames
    # --------------------------------------------------------------------------
    # 7a: Tiny box (<25px)
    tiny_box = (200, 200, 15, 15)
    is_r_tiny, s_tiny, l_tiny, _ = anti_spoof_engine.analyze_face(frame1, tiny_box)
    # 7b: Empty / None frame
    is_r_none, s_none, l_none, _ = anti_spoof_engine.analyze_face(None, bbox1)
    # 7c: Heavy blur / noise
    noisy_frame = np.clip(frame1.astype(float) + np.random.normal(0, 30, frame1.shape), 0, 255).astype(np.uint8)
    is_r_noise, s_noise, l_noise, _ = anti_spoof_engine.analyze_face(noisy_frame, bbox1)

    t7_pass = (is_r_tiny is False) and (is_r_none is False) and (s_noise < score1)
    results.append(("7. Invalid / Degraded Frames", t7_pass, f"TinyBox: {l_tiny}, EmptyFrame: {l_none}, NoiseScore: {s_noise:.3f}"))

    # --------------------------------------------------------------------------
    # Print Test Report
    # --------------------------------------------------------------------------
    print("\n" + "=" * 70)
    print("VERIFICATION RESULTS SUMMARY")
    print("=" * 70)
    all_passed = True
    for name, passed, notes in results:
        status_str = "PASS" if passed else "FAIL"
        print(f"[{status_str}] {name:38s} | {notes}")
        if not passed:
            all_passed = False

    print("=" * 70)
    if all_passed:
        print("ALL 7 TEST SCENARIOS PASSED SUCCESSFULLY!")
    else:
        print("WARNING: Some test scenarios require calibration.")
    print("=" * 70)
    return all_passed

if __name__ == "__main__":
    success = run_all_tests()
    sys.exit(0 if success else 1)

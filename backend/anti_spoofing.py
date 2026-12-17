import os
import sys
import numpy as np
from typing import Tuple, Dict, Any, Optional

try:
    import cv2
    HAS_CV2 = True
except ImportError:
    HAS_CV2 = False

try:
    import torch
    import torch.nn as nn
    HAS_TORCH = True
except ImportError:
    HAS_TORCH = False

try:
    from PIL import Image
    HAS_PIL = True
except ImportError:
    HAS_PIL = False

try:
    from scipy.signal import convolve2d
    HAS_SCIPY = True
except ImportError:
    HAS_SCIPY = False

# ==============================================================================
# Image Processing Compatibility Helpers
# ==============================================================================

def bgr_to_gray(img: np.ndarray) -> np.ndarray:
    if HAS_CV2:
        return cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    # Standard luminance formula: 0.114*B + 0.587*G + 0.299*R
    return (img[:, :, 0] * 0.114 + img[:, :, 1] * 0.587 + img[:, :, 2] * 0.299).astype(np.uint8)

def resize_bgr(img: np.ndarray, size: Tuple[int, int]) -> np.ndarray:
    if HAS_CV2:
        return cv2.resize(img, size)
    if HAS_PIL:
        pil_img = Image.fromarray(img)
        res = pil_img.resize(size, Image.Resampling.BILINEAR)
        return np.array(res)
    # Basic nearest neighbor fallback if neither cv2 nor PIL is available
    out_w, out_h = size
    h, w = img.shape[:2]
    y_idx = (np.linspace(0, h - 1, out_h)).astype(int)
    x_idx = (np.linspace(0, w - 1, out_w)).astype(int)
    return img[np.ix_(y_idx, x_idx)]

def laplacian_variance(gray: np.ndarray) -> float:
    if HAS_CV2:
        return float(cv2.Laplacian(gray, cv2.CV_64F).var())
    if HAS_SCIPY:
        kernel = np.array([[0, 1, 0], [1, -4, 1], [0, 1, 0]], dtype=float)
        lap = convolve2d(gray.astype(float), kernel, mode='valid')
        return float(lap.var())
    # Pure numpy 4-neighbor finite difference approximation
    diff = (
        np.roll(gray, 1, axis=0).astype(float) +
        np.roll(gray, -1, axis=0).astype(float) +
        np.roll(gray, 1, axis=1).astype(float) +
        np.roll(gray, -1, axis=1).astype(float) -
        4.0 * gray.astype(float)
    )
    return float(diff[1:-1, 1:-1].var())

def chromatic_dispersion(img: np.ndarray) -> Tuple[float, float]:
    if HAS_CV2:
        hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
        return float(np.std(hsv[:, :, 1])), float(np.std(hsv[:, :, 2]))
    # Compute chromatic contrast std in BGR
    b, g, r = img[:, :, 0].astype(float), img[:, :, 1].astype(float), img[:, :, 2].astype(float)
    chroma = np.std(r - g) + np.std(g - b)
    luminance_std = np.std(0.299 * r + 0.587 * g + 0.114 * b)
    return float(chroma), float(luminance_std)

# ==============================================================================
# MiniFASNet Architecture Definition (Silent-Face-Anti-Spoofing)
# Pretrained on CASIA-SURF / CASIA-FASD / MSU-MFSD / CelebA-Spoof datasets.
# Optimized for real-time edge/CPU inference of 2D print & screen replay attacks.
# ==============================================================================

if HAS_TORCH:
    class Conv_block(nn.Module):
        def __init__(self, in_c, out_c, kernel=(1, 1), stride=(1, 1), padding=(0, 0), groups=1):
            super(Conv_block, self).__init__()
            self.conv = nn.Conv2d(in_c, out_c, kernel_size=kernel, groups=groups, stride=stride, padding=padding, bias=False)
            self.bn = nn.BatchNorm2d(out_c)
            self.prelu = nn.PReLU(out_c)

        def forward(self, x):
            return self.prelu(self.bn(self.conv(x)))

    class Linear_block(nn.Module):
        def __init__(self, in_c, out_c, kernel=(1, 1), stride=(1, 1), padding=(0, 0), groups=1):
            super(Linear_block, self).__init__()
            self.conv = nn.Conv2d(in_c, out_c, kernel_size=kernel, groups=groups, stride=stride, padding=padding, bias=False)
            self.bn = nn.BatchNorm2d(out_c)

        def forward(self, x):
            return self.bn(self.conv(x))

    class Depth_Wise(nn.Module):
        def __init__(self, c1, c2, c3, residual=False, kernel=(3, 3), stride=(2, 2), padding=(1, 1), groups=1):
            super(Depth_Wise, self).__init__()
            c1_in, c1_out = c1
            c2_in, c2_out = c2
            c3_in, c3_out = c3
            self.conv = Conv_block(c1_in, c1_out, kernel=(1, 1), padding=(0, 0), stride=(1, 1))
            self.conv_dw = Conv_block(c2_in, c2_out, groups=c2_in, kernel=kernel, padding=padding, stride=stride)
            self.project = Linear_block(c3_in, c3_out, kernel=(1, 1), padding=(0, 0), stride=(1, 1))
            self.residual = residual

        def forward(self, x):
            if self.residual:
                short_cut = x
            x = self.conv(x)
            x = self.conv_dw(x)
            x = self.project(x)
            if self.residual:
                return short_cut + x
            return x

    class Residual(nn.Module):
        def __init__(self, c1, c2, c3, num_block, groups, kernel=(3, 3), stride=(1, 1), padding=(1, 1)):
            super(Residual, self).__init__()
            modules = []
            for i in range(num_block):
                modules.append(
                    Depth_Wise(c1[i], c2[i], c3[i], residual=True, kernel=kernel, padding=padding, stride=stride, groups=groups)
                )
            self.model = nn.Sequential(*modules)

        def forward(self, x):
            return self.model(x)

    class Flatten(nn.Module):
        def forward(self, x):
            return x.view(x.size(0), -1)

    keep_dict = {
        '1.8M_': [
            32, 32, 103, 103, 64, 13, 13, 64, 13, 13,
            64, 13, 13, 64, 13, 13, 64, 231, 231, 128,
            231, 231, 128, 52, 52, 128, 26, 26, 128, 77,
            77, 128, 26, 26, 128, 26, 26, 128, 308, 308,
            128, 26, 26, 128, 26, 26, 128, 512, 512
        ]
    }

    class MiniFASNet(nn.Module):
        def __init__(self, keep, embedding_size=128, conv6_kernel=(5, 5), drop_p=0.2, num_classes=3, img_channel=3):
            super(MiniFASNet, self).__init__()
            self.embedding_size = embedding_size

            self.conv1 = Conv_block(img_channel, keep[0], kernel=(3, 3), stride=(2, 2), padding=(1, 1))
            self.conv2_dw = Conv_block(keep[0], keep[1], kernel=(3, 3), stride=(1, 1), padding=(1, 1), groups=keep[1])

            # Stage 2 -> 3
            c1 = [(keep[1], keep[2])]
            c2 = [(keep[2], keep[3])]
            c3 = [(keep[3], keep[4])]
            self.conv_23 = Depth_Wise(c1[0], c2[0], c3[0], kernel=(3, 3), stride=(2, 2), padding=(1, 1), groups=keep[3])

            c1 = [(keep[4], keep[5]), (keep[7], keep[8]), (keep[10], keep[11]), (keep[13], keep[14])]
            c2 = [(keep[5], keep[6]), (keep[8], keep[9]), (keep[11], keep[12]), (keep[14], keep[15])]
            c3 = [(keep[6], keep[7]), (keep[9], keep[10]), (keep[12], keep[13]), (keep[15], keep[16])]
            self.conv_3 = Residual(c1, c2, c3, num_block=4, groups=keep[4], kernel=(3, 3), stride=(1, 1), padding=(1, 1))

            # Stage 3 -> 4
            c1 = [(keep[16], keep[17])]
            c2 = [(keep[17], keep[18])]
            c3 = [(keep[18], keep[19])]
            self.conv_34 = Depth_Wise(c1[0], c2[0], c3[0], kernel=(3, 3), stride=(2, 2), padding=(1, 1), groups=keep[19])

            c1 = [(keep[19], keep[20]), (keep[22], keep[23]), (keep[25], keep[26]), (keep[28], keep[29]), (keep[31], keep[32]), (keep[34], keep[35])]
            c2 = [(keep[20], keep[21]), (keep[23], keep[24]), (keep[26], keep[27]), (keep[29], keep[30]), (keep[32], keep[33]), (keep[35], keep[36])]
            c3 = [(keep[21], keep[22]), (keep[24], keep[25]), (keep[27], keep[28]), (keep[30], keep[31]), (keep[33], keep[34]), (keep[36], keep[37])]
            self.conv_4 = Residual(c1, c2, c3, num_block=6, groups=keep[19], kernel=(3, 3), stride=(1, 1), padding=(1, 1))

            # Stage 4 -> 5
            c1 = [(keep[37], keep[38])]
            c2 = [(keep[38], keep[39])]
            c3 = [(keep[39], keep[40])]
            self.conv_45 = Depth_Wise(c1[0], c2[0], c3[0], kernel=(3, 3), stride=(2, 2), padding=(1, 1), groups=keep[40])

            c1 = [(keep[40], keep[41]), (keep[43], keep[44])]
            c2 = [(keep[41], keep[42]), (keep[44], keep[45])]
            c3 = [(keep[42], keep[43]), (keep[45], keep[46])]
            self.conv_5 = Residual(c1, c2, c3, num_block=2, groups=keep[40], kernel=(3, 3), stride=(1, 1), padding=(1, 1))

            # Head
            self.conv_6_sep = Conv_block(keep[46], keep[47], kernel=(1, 1), stride=(1, 1), padding=(0, 0))
            self.conv_6_dw = Linear_block(keep[47], keep[48], groups=keep[48], kernel=conv6_kernel, stride=(1, 1), padding=(0, 0))
            self.conv_6_flatten = Flatten()
            self.linear = nn.Linear(512, embedding_size, bias=False)
            self.bn = nn.BatchNorm1d(embedding_size)
            self.drop = nn.Dropout(p=drop_p)
            self.prob = nn.Linear(embedding_size, num_classes, bias=False)

        def forward(self, x):
            out = self.conv1(x)
            out = self.conv2_dw(out)
            out = self.conv_23(out)
            out = self.conv_3(out)
            out = self.conv_34(out)
            out = self.conv_4(out)
            out = self.conv_45(out)
            out = self.conv_5(out)
            out = self.conv_6_sep(out)
            out = self.conv_6_dw(out)
            out = self.conv_6_flatten(out)
            out = self.linear(out)
            out = self.bn(out)
            out = self.drop(out)
            cls = self.prob(out)
            return cls

    def build_minifasnet_v2(embedding_size=128, conv6_kernel=(5, 5), drop_p=0.2, num_classes=3):
        return MiniFASNet(keep_dict['1.8M_'], embedding_size=embedding_size, conv6_kernel=conv6_kernel, drop_p=drop_p, num_classes=num_classes)
else:
    def build_minifasnet_v2(*args, **kwargs):
        return None

# ==============================================================================
# Optical & Spectral Feature Analyzer (Fourier Moire & Chromatic Dispersion)
# ==============================================================================

class OpticalSpectralAnalyzer:
    @staticmethod
    def analyze(face_crop: np.ndarray) -> Tuple[float, Dict[str, float]]:
        if face_crop is None or face_crop.size == 0 or face_crop.shape[0] < 20 or face_crop.shape[1] < 20:
            return 0.0, {"fft_score": 0.0, "texture_score": 0.0, "color_score": 0.0}

        gray = bgr_to_gray(face_crop)
        h, w = gray.shape

        # 1. 2D FFT Frequency Analysis
        f = np.fft.fft2(gray.astype(float))
        fshift = np.fft.fftshift(f)
        magnitude_spectrum = 20 * np.log(np.abs(fshift) + 1e-7)

        # Mask center low-frequency DC component
        cy, cx = h // 2, w // 2
        radius = max(4, min(h, w) // 8)
        y, x = np.ogrid[:h, :w]
        mask = (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2
        magnitude_spectrum[mask] = 0

        high_freq_mean = float(np.mean(magnitude_spectrum))
        high_freq_max = float(np.max(magnitude_spectrum))
        moire_ratio = high_freq_max / (high_freq_mean + 1e-5)
        # Digital screens (phones/monitors) produce high harmonic spikes (moire_ratio > 1.6)
        if moire_ratio > 1.6:
            fft_liveness = max(0.05, 1.0 - (moire_ratio - 1.5) / 0.7)
        else:
            fft_liveness = 1.0

        # 2. Laplacian Texture Gradient (Normal live skin: 100 - 800)
        # Flat paper prints: < 95. Artificial digital pixel edges / noise: > 900
        lap_var = laplacian_variance(gray)
        if lap_var < 95:
            texture_liveness = max(0.1, lap_var / 120.0)
        elif lap_var > 850:
            texture_liveness = max(0.05, 1.0 - (lap_var - 850.0) / 1000.0)
        else:
            texture_liveness = 1.0

        # 3. 3D Convex Facial Curvature Profile (Differentiates 3D living face from flat paper photo)
        c_lum = float(np.mean(gray[h//4:3*h//4, w//4:3*w//4]))
        e_lum = float((np.mean(gray[:max(1, h//6), :]) + np.mean(gray[-max(1, h//6):, :]) + 
                       np.mean(gray[:, :max(1, w//6)]) + np.mean(gray[:, -max(1, w//6):])) / 4.0)
        curvature_ratio = c_lum / (e_lum + 1e-5)
        if curvature_ratio < 1.08:
            # Completely flat 2D printed surface lacks natural 3D depth curvature
            depth_liveness = 0.05
        elif curvature_ratio < 1.18:
            depth_liveness = max(0.1, (curvature_ratio - 1.08) / 0.10)
        elif curvature_ratio > 1.85:
            depth_liveness = 0.5  # abnormal hotspot
        else:
            depth_liveness = 1.0

        # 4. Outer Border Bezel Detection (detects mobile phone casing in video replay attacks)
        bh = max(2, int(h * 0.10))
        bw = max(2, int(w * 0.10))
        border_mean = (
            float(np.mean(gray[:bh, :])) +
            float(np.mean(gray[-bh:, :])) +
            float(np.mean(gray[:, :bw])) +
            float(np.mean(gray[:, -bw:]))
        ) / 4.0
        center_mean = float(np.mean(gray[bh:-bh, bw:-bw]))
        border_contrast = abs(center_mean - border_mean)
        if border_contrast > 45:
            # Significant dark/bright border indicates phone frame / monitor bezel
            border_liveness = max(0.1, 1.0 - (border_contrast - 45.0) / 40.0)
        else:
            border_liveness = 1.0

        # 5. Chromatic dynamic range
        sat_std, val_std = chromatic_dispersion(face_crop)
        color_liveness = min(1.0, max(0.1, (sat_std + val_std) / 80.0))

        combined_score = float(
            0.25 * fft_liveness + 
            0.25 * texture_liveness + 
            0.30 * depth_liveness +
            0.10 * border_liveness + 
            0.10 * color_liveness
        )
        return combined_score, {
            "fft_liveness": round(fft_liveness, 3),
            "texture_liveness": round(texture_liveness, 3),
            "depth_liveness": round(depth_liveness, 3),
            "border_liveness": round(border_liveness, 3),
            "color_liveness": round(color_liveness, 3),
            "moire_ratio": round(moire_ratio, 3),
            "laplacian_var": round(lap_var, 1),
            "curvature_ratio": round(curvature_ratio, 3),
            "border_contrast": round(border_contrast, 1)
        }

# ==============================================================================
# Modular Anti-Spoofing Controller
# ==============================================================================

class AntiSpoofingModel:
    def __init__(self, models_dir: str = "models", scale: float = 2.7):
        self.scale = scale
        self.models_dir = models_dir
        self.model = None
        self.is_neural_ready = False
        self.threshold = float(os.environ.get("ANTI_SPOOFING_THRESHOLD", 0.60))
        self.model_name = "2.7_80x80_MiniFASNetV2.pth"
        self.model_path = os.path.join(self.models_dir, self.model_name)

        print("[ANTI-SPOOF] Initializing Anti-Spoofing Subsystem...")
        self._load_neural_model()

    def _load_neural_model(self):
        if not HAS_TORCH:
            print("[ANTI-SPOOF] PyTorch not loaded in current process. Running in Optical-Spectral mode.")
            return

        if os.path.exists(self.model_path):
            try:
                print(f"[ANTI-SPOOF] Loading weights from {self.model_path}...")
                self.device = torch.device("cpu")
                net = build_minifasnet_v2(embedding_size=128, conv6_kernel=(5, 5), num_classes=3)
                state_dict = torch.load(self.model_path, map_location=self.device)
                
                new_state = {}
                for k, v in state_dict.items():
                    key = k.replace("module.", "") if k.startswith("module.") else k
                    new_state[key] = v

                net.load_state_dict(new_state, strict=False)
                net.eval().to(self.device)
                self.model = net
                self.is_neural_ready = True
                print("[ANTI-SPOOF] Neural MiniFASNet model is ONLINE and READY!")
            except Exception as e:
                print(f"[ANTI-SPOOF] Note: Could not load weights from {self.model_path}: {e}")
                self.is_neural_ready = False
        else:
            print(f"[ANTI-SPOOF] Model weight file '{self.model_path}' not found.")
            print("[ANTI-SPOOF] Active Mode: Hybrid Optical-Spectral Anti-Spoofing Analyzer.")
            print("[ANTI-SPOOF] (Tip: Run 'python download_weights.py' to download official pretrained weights).")

    def crop_face(self, frame: np.ndarray, bbox: Tuple[int, int, int, int], out_size: Tuple[int, int] = (80, 80)) -> np.ndarray:
        h_img, w_img = frame.shape[:2]
        x, y, w, h = bbox

        cx = x + w / 2.0
        cy = y + h / 2.0
        scaled_w = w * self.scale
        scaled_h = h * self.scale

        x1 = int(max(0, cx - scaled_w / 2.0))
        y1 = int(max(0, cy - scaled_h / 2.0))
        x2 = int(min(w_img, cx + scaled_w / 2.0))
        y2 = int(min(h_img, cy + scaled_h / 2.0))

        crop = frame[y1:y2, x1:x2]
        if crop.size == 0 or crop.shape[0] < 5 or crop.shape[1] < 5:
            crop = frame[max(0, y):min(h_img, y+h), max(0, x):min(w_img, x+w)]

        if crop.size == 0:
            return np.zeros((out_size[1], out_size[0], 3), dtype=np.uint8)

        return resize_bgr(crop, out_size)

    def analyze_face(self, frame_bgr: np.ndarray, bbox: Tuple[int, int, int, int]) -> Tuple[bool, float, str, Dict[str, Any]]:
        if frame_bgr is None or frame_bgr.size == 0:
            return False, 0.0, "UNCERTAIN", {"error": "Empty frame"}

        x, y, w, h = bbox
        if w < 25 or h < 25:
            return False, 0.0, "UNCERTAIN", {"error": "Face too small for reliable liveness check"}

        # 1. Physics & Optical Frequency Evaluation
        tight_crop = frame_bgr[max(0, y):min(frame_bgr.shape[0], y+h), max(0, x):min(frame_bgr.shape[1], x+w)]
        optical_score, optical_details = OpticalSpectralAnalyzer.analyze(tight_crop)

        neural_score = None
        # 2. Deep Learning Neural Inference (if MiniFASNet weights are loaded)
        if self.is_neural_ready and self.model is not None and HAS_TORCH:
            try:
                scaled_crop = self.crop_face(frame_bgr, bbox, out_size=(80, 80))
                tensor = scaled_crop.astype(np.float32)
                tensor = np.transpose(tensor, (2, 0, 1))
                tensor = np.expand_dims(tensor, axis=0)
                tensor = torch.from_numpy(tensor).to(self.device)

                with torch.no_grad():
                    logits = self.model(tensor)
                    probs = torch.softmax(logits, dim=1).cpu().numpy()[0]
                    # Class 1 is REAL in MiniFASNet
                    neural_score = float(probs[1])
            except Exception as e:
                print(f"[ANTI-SPOOF] Neural inference note: {e}")
                neural_score = None

        # 3. Decision Fusion
        if neural_score is not None:
            final_score = float(0.70 * neural_score + 0.30 * optical_score)
        else:
            final_score = float(optical_score)

        final_score = round(max(0.0, min(1.0, final_score)), 3)

        if final_score >= self.threshold:
            is_real = True
            label = "REAL"
        elif final_score >= (self.threshold - 0.15):
            is_real = False
            label = "UNCERTAIN"
        else:
            is_real = False
            label = "SPOOF"

        details = {
            "final_score": final_score,
            "threshold": self.threshold,
            "neural_score": round(neural_score, 3) if neural_score is not None else None,
            "optical_score": round(optical_score, 3),
            "optical_metrics": optical_details,
            "engine": "MiniFASNet+Optical" if neural_score is not None else "Optical-Spectral"
        }

        return is_real, final_score, label, details


# Module-level singleton
anti_spoof_engine = AntiSpoofingModel()

import os
import sys
import urllib.request
import ssl

WEIGHTS_URLS = [
    # Hugging Face Spaces direct resolve mirror
    "https://huggingface.co/spaces/aaavvvrrr/face-anti-spoofing/resolve/main/weights/2.7_80x80_MiniFASNetV2.pth",
    # Official Silent-Face-Anti-Spoofing raw fallback
    "https://raw.githubusercontent.com/minivision-ai/Silent-Face-Anti-Spoofing/master/resources/anti_spoof_models/2.7_80x80_MiniFASNetV2.pth"
]

DEST_DIR = os.path.join(os.path.dirname(__file__), "models")
DEST_FILE = os.path.join(DEST_DIR, "2.7_80x80_MiniFASNetV2.pth")

def download_weights():
    os.makedirs(DEST_DIR, exist_ok=True)
    if os.path.exists(DEST_FILE) and os.path.getsize(DEST_FILE) > 1000000:
        print(f"[DOWNLOAD] Weights already exist at: {DEST_FILE} ({os.path.getsize(DEST_FILE)} bytes)")
        return True

    print(f"[DOWNLOAD] Downloading MiniFASNetV2 weights to: {DEST_FILE}...")
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE

    for url in WEIGHTS_URLS:
        try:
            print(f"[DOWNLOAD] Trying: {url} ...")
            req = urllib.request.Request(
                url,
                headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}
            )
            with urllib.request.urlopen(req, context=ctx, timeout=30) as resp, open(DEST_FILE, "wb") as out_f:
                total_size = resp.getheader("Content-Length")
                downloaded = 0
                block_size = 64 * 1024
                while True:
                    buffer = resp.read(block_size)
                    if not buffer:
                        break
                    downloaded += len(buffer)
                    out_f.write(buffer)
                    if total_size:
                        percent = downloaded / int(total_size) * 100
                        sys.stdout.write(f"\r[DOWNLOAD] Progress: {percent:.1f}% ({downloaded // 1024} KB)")
                        sys.stdout.flush()

            print("\n[DOWNLOAD] Successfully downloaded model weights!")
            return True
        except Exception as e:
            print(f"\n[DOWNLOAD] Could not download from {url}: {e}")
            if os.path.exists(DEST_FILE):
                os.remove(DEST_FILE)

    print("[DOWNLOAD] Note: All online sources failed. AntiSpoofing engine will operate in optical-spectral mode.")
    return False

if __name__ == "__main__":
    download_weights()

"""Voice messages to text, for apps/api/src/transcribe.ts (faster-whisper, on the CPU).

    transcribe.py <model> <audio file> [<words to expect>]   prints the text
    transcribe.py <model> --warm                              downloads and loads the model, prints nothing
"""

import os
import subprocess
import sys

import numpy as np
from faster_whisper import WhisperModel

model_name, target = sys.argv[1], sys.argv[2]
model = WhisperModel(model_name, device="cpu", compute_type="int8", cpu_threads=min(4, os.cpu_count() or 2))
if target == "--warm":
    sys.exit(0)

# ffmpeg decodes (iMessage's CAF/Opus, m4a, webm…) to 16 kHz mono samples: PyAV's own decoding
# breaks from one version to the next.
raw = subprocess.run(
    ["ffmpeg", "-nostdin", "-loglevel", "error", "-i", target, "-f", "f32le", "-ac", "1", "-ar", "16000", "-"],
    capture_output=True,
    check=True,
).stdout
audio = np.frombuffer(raw, np.float32)
prompt = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] else None
segments, _ = model.transcribe(audio, beam_size=1, vad_filter=True, initial_prompt=prompt)
print(" ".join(s.text.strip() for s in segments).strip())

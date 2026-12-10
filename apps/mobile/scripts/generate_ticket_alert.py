from pathlib import Path
from math import pi, sin
import struct
import wave

rate = 22050
duration = 0.9
path = Path(__file__).resolve().parents[1] / 'assets' / 'ticket-alert.wav'
path.parent.mkdir(parents=True, exist_ok=True)

with wave.open(str(path), 'wb') as sound:
    sound.setnchannels(1)
    sound.setsampwidth(2)
    sound.setframerate(rate)
    samples = []
    for frame in range(int(rate * duration)):
        second = frame / rate
        pulse = int(second / 0.3)
        phase = second % 0.3
        envelope = min(1, phase / 0.012, (0.22 - phase) / 0.035) if phase < 0.22 else 0
        frequency = 880 if pulse != 1 else 660
        samples.append(int(12000 * max(0, envelope) * sin(2 * pi * frequency * second)))
    sound.writeframes(struct.pack(f'<{len(samples)}h', *samples))

with wave.open(str(path), 'rb') as sound:
    assert sound.getnframes() == int(rate * duration)
    assert sound.getnchannels() == 1
print(path)

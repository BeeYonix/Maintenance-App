from pathlib import Path
from math import pi, sin
import struct
import wave

rate = 22050
duration = 0.5
path = Path(__file__).resolve().parents[1] / 'assets' / 'ticket-alert.wav'
path.parent.mkdir(parents=True, exist_ok=True)

with wave.open(str(path), 'wb') as sound:
    sound.setnchannels(1)
    sound.setsampwidth(2)
    sound.setframerate(rate)
    samples = []
    for frame in range(int(rate * duration)):
        second = frame / rate
        buzz = 0.55 + 0.35 * sin(2 * pi * 12 * second)
        samples.append(int(10000 * buzz * sin(2 * pi * 720 * second)))
    sound.writeframes(struct.pack(f'<{len(samples)}h', *samples))

with wave.open(str(path), 'rb') as sound:
    assert sound.getnframes() == int(rate * duration)
    assert sound.getnchannels() == 1
print(path)

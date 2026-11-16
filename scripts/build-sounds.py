#!/usr/bin/env python3
"""
Builds the app's interface sounds into assets/sounds/, from nothing but arithmetic:
original work, no samples, no downloads. Python standard library only.

    python3 scripts/build-sounds.py            # write every sound and print a report
    python3 scripts/build-sounds.py --plot     # the same, with each envelope drawn in text
    python3 scripts/build-sounds.py tap solid  # only these

The palette is one instrument family, struck softly: a small wooden mallet bar
("wood": fundamental, a faint octave for warmth, the bar's own 3.9x and 9x modes
dying fast) and a glass chime ("glass": a little brighter, slightly inharmonic,
a longer ring). Every note has a soft attack (raised cosine, a few ms) from a
zero sample, an exponential decay, a whisper of mallet noise at the strike, a
second voice 2.5 cents sharp for warmth, and a gentle two-pole low-pass. Tails are
trimmed where they fall below -66 dB and faded to an exact zero.

Pitches come from one pentatonic set on D (D E F# A B), so any two sounds heard
close together agree. Nothing is longer than three notes in a line, and the
chords are strummed together rather than played one after another: none of it
reads as a tune. No sound has a voice, a beat, or anything that could be heard as
recitation.

Phone speakers lose most of what is below about 400 Hz, so low notes ("low" timbre)
carry a stronger octave, and `forgot` is lifted 2 dB over its class.

Loudness: each sound is scaled so its loudest 50 ms (RMS) sits at its class's
level: "ui" (taps, ticks, toggles) quietest, "event" (timer, ratings, error)
a little above, "reward" (completions, streak, level, khatm) a little above
that; and its peak is held at or below -6 dBFS whatever the class. Change
`LEVEL` to make the whole set louder or quieter together.

Format: mono, 16-bit PCM WAV, 44.1 kHz. WAV plays instantly (no decoder priming,
unlike AAC/MP3 which pad the start), and the whole set stays well under 1 MB.
"""

import math
import os
import random
import struct
import sys
import wave

RATE = 44100
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'sounds')

# Target loudest-50 ms RMS in dBFS, by class. The peak is never above PEAK_MAX.
LEVEL = {'ui': -28.0, 'event': -23.0, 'reward': -20.0}
PEAK_MAX = -6.0

# The pentatonic set on D, in Hz.
D3, A3 = 146.83, 220.00
D4, E4, Fs4, A4, B4 = 293.66, 329.63, 369.99, 440.00, 493.88
D5, E5, Fs5, A5, B5 = 587.33, 659.26, 739.99, 880.00, 987.77
D6, E6, Fs6, A6 = 1174.66, 1318.51, 1479.98, 1760.00

# Each timbre: (ratio to the fundamental, amplitude, decay as a share of the note's decay).
TIMBRES = {
    # A soft wooden bar: the fundamental, a faint octave, the bar's high modes short-lived.
    'wood': [(1.0, 1.0, 1.0), (2.0, 0.07, 0.6), (3.93, 0.10, 0.22), (9.0, 0.025, 0.08)],
    # A rounder, duller wood for low and kind sounds: almost only the fundamental.
    'soft': [(1.0, 1.0, 1.0), (2.0, 0.05, 0.5), (3.93, 0.04, 0.18)],
    # The soft wood with more octave, for low notes a phone speaker would otherwise lose.
    'low': [(1.0, 1.0, 1.0), (2.0, 0.22, 0.6), (3.0, 0.05, 0.35), (3.93, 0.03, 0.18)],
    # Glass: brighter, slightly inharmonic, rings longer.
    'glass': [(1.0, 1.0, 1.0), (2.0, 0.12, 0.7), (2.76, 0.10, 0.45), (5.4, 0.035, 0.2)],
}

rng = random.Random(7)  # The mallet noise is the same every build.


def note(freq, decay, timbre='wood', attack=0.004, length=None, bend=0.0, bend_time=0.02, noise=0.04, gain=1.0):
    """
    One struck note as a list of samples. `decay` is the fundamental's time constant
    (seconds, to 1/e). `bend` starts the pitch that share above (or below, negative)
    and glides to `freq` over `bend_time`. `noise` is the strike's level.
    """
    length = length if length is not None else decay * 7.0
    n = int(length * RATE)
    out = [0.0] * n
    voices = [(1.0, 1.0), (2 ** (2.5 / 1200), 0.35)]  # the note, and a second voice 2.5 cents sharp
    for ratio, amp, share in TIMBRES[timbre]:
        tau = max(decay * share, 0.004)
        for detune, vamp in voices:
            phase = 0.0
            a = amp * vamp
            for i in range(n):
                t = i / RATE
                f = freq * ratio * detune * (1.0 + bend * math.exp(-t / bend_time))
                if f < RATE / 2.2:
                    out[i] += a * math.sin(phase) * math.exp(-t / tau)
                phase += 2 * math.pi * f / RATE
    # The mallet's touch: a few ms of noise, low-passed so it is a soft "t", not a click.
    if noise:
        burst = int(0.006 * RATE)
        lp = 0.0
        for i in range(min(burst, n)):
            lp += 0.25 * (rng.uniform(-1, 1) - lp)
            out[i] += noise * lp * math.exp(-i / (0.0015 * RATE))
    # Soft attack from zero.
    a = max(1, int(attack * RATE))
    for i in range(min(a, n)):
        out[i] *= 0.5 - 0.5 * math.cos(math.pi * i / a)
    return [s * gain for s in out]


def mix(*parts):
    """Lays (offset seconds, samples) parts over each other."""
    end = max(int(off * RATE) + len(s) for off, s in parts)
    out = [0.0] * end
    for off, s in parts:
        o = int(off * RATE)
        for i, v in enumerate(s):
            out[o + i] += v
    return out


def lowpass(samples, cutoff):
    """Two cascaded one-pole low-passes: a gentle 12 dB/octave roll-off above `cutoff`."""
    k = 1.0 - math.exp(-2 * math.pi * cutoff / RATE)
    a = b = 0.0
    out = []
    for s in samples:
        a += k * (s - a)
        b += k * (a - b)
        out.append(b)
    return out


def finish(samples, cls, lift=0.0):
    """Trims the tail, fades it to an exact zero, and scales the sound to its class's level."""
    peak = max(abs(s) for s in samples) or 1.0
    floor = peak * 10 ** (-66 / 20)
    end = len(samples)
    while end > 1 and abs(samples[end - 1]) < floor:
        end -= 1
    samples = samples[: end + int(0.004 * RATE)]
    fade = min(int(0.025 * RATE), len(samples) // 3)
    for i in range(fade):
        samples[len(samples) - fade + i] *= 0.5 + 0.5 * math.cos(math.pi * i / fade)
    samples[0] = 0.0
    samples[-1] = 0.0
    # Scale: loudest 50 ms RMS to the class level, unless that would put the peak above PEAK_MAX.
    loud = loudest_rms(samples)
    gain = 10 ** ((LEVEL[cls] + lift) / 20) / loud
    peak = max(abs(s) for s in samples)
    gain = min(gain, 10 ** (PEAK_MAX / 20) / peak)
    return [s * gain for s in samples]


def loudest_rms(samples, window=0.05):
    w = max(1, int(window * RATE))
    best = 0.0
    acc = sum(s * s for s in samples[:w])
    best = acc
    for i in range(w, len(samples)):
        acc += samples[i] ** 2 - samples[i - w] ** 2
        best = max(best, acc)
    return math.sqrt(max(best, 1e-12) / min(w, len(samples)))


# ---------------------------------------------------------------------------------------------
# The set. Each recipe is a function returning samples, with its class and what it is for.

def tap():
    """Primary button press: barely there. One very short, dull wooden tick, low-passed hard."""
    return lowpass(note(A4, 0.012, 'soft', attack=0.002, length=0.07, noise=0.10), 2600)


def select():
    """Choosing a tile or option: a small, slightly brighter wood tick a fifth above the tap."""
    return lowpass(note(E5, 0.016, 'wood', attack=0.002, length=0.09, noise=0.06), 3800)


def toggle():
    """A switch: two tiny ticks 38 ms apart, the second a step higher, like a latch."""
    return lowpass(mix((0, note(D5, 0.010, 'wood', attack=0.002, length=0.06, noise=0.05)),
                       (0.038, note(E5, 0.013, 'wood', attack=0.002, length=0.08, noise=0.05, gain=0.85))), 3800)


def start():
    """Timer start: one wooden note whose pitch lifts a little into place, a soft 'go'."""
    return lowpass(note(A5, 0.045, 'wood', attack=0.003, length=0.26, bend=-0.06, bend_time=0.03), 4500)


def pause():
    """Timer pause: the same wood, settling a little downward and shorter, a soft 'hold'."""
    return lowpass(note(Fs5, 0.035, 'wood', attack=0.003, length=0.22, bend=0.06, bend_time=0.03), 4200)


def done():
    """Timer done: two wooden notes falling to rest (A5 to D5), a resolved 'finished'."""
    return lowpass(mix((0, note(A5, 0.05, 'wood', length=0.3, gain=0.8)),
                       (0.09, note(D5, 0.11, 'wood', length=0.55))), 4500)


def solid():
    """Rated solid: a warm rising fifth on wood (D5 to A5), the second held a little longer."""
    return lowpass(mix((0, note(D5, 0.07, 'wood', length=0.35, gain=0.85)),
                       (0.085, note(A5, 0.13, 'wood', length=0.6))), 5000)


def shaky():
    """Rated shaky: a single neutral mid note (E5), round and unhurried: no judgement."""
    return lowpass(note(E5, 0.08, 'soft', attack=0.005, length=0.45), 3800)


def forgot():
    """Rated forgot: one low, soft, rounded note (D4), gently struck: kind, never a buzzer."""
    return lowpass(note(D4, 0.15, 'low', attack=0.012, length=0.65, noise=0.02), 2400)


def task():
    """Task complete: a quick strummed major triad on wood (D5 F#5 A5), 40 ms apart, ringing together."""
    return lowpass(mix((0, note(D5, 0.13, 'wood', length=0.8, gain=0.8)),
                       (0.04, note(Fs5, 0.13, 'wood', length=0.8, gain=0.75)),
                       (0.08, note(A5, 0.16, 'wood', length=0.85, gain=0.8))), 5000)


def day():
    """
    Day complete, the richest: the task triad strummed with a low D under it and a high D on top,
    then a soft glass chime an octave up joining as the wood fades. About 1.4 s.
    """
    return lowpass(mix((0, note(D4, 0.22, 'soft', length=1.3, gain=0.5)),
                       (0.0, note(D5, 0.16, 'wood', length=1.0, gain=0.7)),
                       (0.045, note(Fs5, 0.16, 'wood', length=1.0, gain=0.65)),
                       (0.09, note(A5, 0.18, 'wood', length=1.0, gain=0.7)),
                       (0.135, note(D6, 0.2, 'wood', length=1.1, gain=0.6)),
                       (0.2, note(A6, 0.22, 'glass', attack=0.01, length=1.2, noise=0, gain=0.18)),
                       (0.22, note(D6, 0.3, 'glass', attack=0.012, length=1.2, noise=0, gain=0.22))), 5200)


def streak():
    """Streak up: a quick bright flourish, four short wood notes rising 32 ms apart (D5 E5 F#5 A5), the last ringing."""
    return lowpass(mix((0, note(D5, 0.04, 'wood', length=0.25, gain=0.6)),
                       (0.032, note(E5, 0.04, 'wood', length=0.25, gain=0.6)),
                       (0.064, note(Fs5, 0.05, 'wood', length=0.3, gain=0.65)),
                       (0.096, note(A5, 0.17, 'wood', length=0.85)),
                       (0.11, note(A6, 0.12, 'glass', attack=0.008, length=0.7, noise=0, gain=0.12))), 5200)


def freeze():
    """Freeze earned: a cool glass chime, two soft notes (B5 then F#6) with a long, clear ring."""
    return lowpass(mix((0, note(B5, 0.2, 'glass', attack=0.006, length=1.0, noise=0.02, gain=0.8)),
                       (0.11, note(Fs6, 0.22, 'glass', attack=0.008, length=1.0, noise=0.02, gain=0.55))), 5600)


def level():
    """Level up: a rising fourth on wood (A5 to D6) with a glass sparkle above as the second note lands."""
    return lowpass(mix((0, note(A5, 0.08, 'wood', length=0.4, gain=0.8)),
                       (0.1, note(D6, 0.2, 'wood', length=1.0)),
                       (0.12, note(A6, 0.18, 'glass', attack=0.008, length=0.9, noise=0, gain=0.18)),
                       (0.16, note(Fs6, 0.2, 'glass', attack=0.01, length=0.9, noise=0, gain=0.12))), 5400)


def khatm():
    """
    Khatm complete: a slow, low strum of an open D chord (D3 A3 D4 F#4 A4 D5), 60 ms apart, on the
    soft wood, with a quiet glass D6 above: warm and full, still a single chord, about 1.5 s.
    """
    notes = [(D3, 0.5), (A3, 0.45), (D4, 0.55), (Fs4, 0.45), (A4, 0.45), (D5, 0.45)]
    parts = [(i * 0.06, note(f, 0.21, 'low', attack=0.008, length=1.2, noise=0.02, gain=g)) for i, (f, g) in enumerate(notes)]
    parts.append((0.33, note(D6, 0.24, 'glass', attack=0.015, length=1.0, noise=0, gain=0.12)))
    return lowpass(mix(*parts), 4200)


def error():
    """Error, gentle: two soft low taps on the same note (A4), close together, like a quiet 'mm-mm'."""
    return lowpass(mix((0, note(A4, 0.03, 'soft', attack=0.004, length=0.14, noise=0.03)),
                       (0.11, note(A4, 0.04, 'soft', attack=0.004, length=0.18, noise=0.03, gain=0.8))), 2600)


SOUNDS = {
    'tap': (tap, 'ui'),
    'select': (select, 'ui'),
    'toggle': (toggle, 'ui'),
    'start': (start, 'event'),
    'pause': (pause, 'event'),
    'done': (done, 'event'),
    'solid': (solid, 'event'),
    'shaky': (shaky, 'event'),
    'forgot': (forgot, 'event'),
    'error': (error, 'event'),
    'task': (task, 'reward'),
    'day': (day, 'reward'),
    'streak': (streak, 'reward'),
    'freeze': (freeze, 'reward'),
    'level': (level, 'reward'),
    'khatm': (khatm, 'reward'),
}


# Per-sound adjustments to the class level, in dB.
LIFT = {'forgot': 2.0}


def write(name, samples):
    path = os.path.join(OUT, f'{name}.wav')
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(b''.join(struct.pack('<h', int(round(max(-1.0, min(1.0, s)) * 32767))) for s in samples))
    return path


def db(x):
    return 20 * math.log10(max(x, 1e-9))


def report(name, cls, samples, plot):
    peak = max(abs(s) for s in samples)
    rms = math.sqrt(sum(s * s for s in samples) / len(samples))
    head = max(abs(s) for s in samples[: int(0.001 * RATE)])
    tail = max(abs(s) for s in samples[-int(0.005 * RATE):])
    print(f'{name:8} {cls:7} {len(samples) / RATE * 1000:6.0f} ms  peak {db(peak):6.1f} dBFS  '
          f'loudest-50ms {db(loudest_rms(samples)):6.1f}  rms {db(rms):6.1f}  first-1ms {db(head):6.1f}  last-5ms {db(tail):6.1f}')
    if plot:
        step = int(0.02 * RATE)
        for i in range(0, len(samples), step):
            level = db(max(abs(s) for s in samples[i : i + step]))
            bar = '#' * max(0, int((level + 60) / 1.5))
            print(f'    {i / RATE * 1000:5.0f} ms {level:6.1f} {bar}')


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    plot = '--plot' in sys.argv
    os.makedirs(OUT, exist_ok=True)
    names = args or list(SOUNDS)
    for name in names:
        make, cls = SOUNDS[name]
        samples = finish(make(), cls, LIFT.get(name, 0.0))
        write(name, samples)
        report(name, cls, samples, plot)


if __name__ == '__main__':
    main()

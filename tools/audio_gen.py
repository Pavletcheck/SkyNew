#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
SkyNew - procedural audio factory.

Generates every SFX, two music loops and a day ambience from scratch
(numpy + scipy), masters them, and encodes OGG/MP3 into assets/audio/.

Usage:
    python tools/audio_gen.py            # everything
    python tools/audio_gen.py sfx        # only short effects
    python tools/audio_gen.py music      # only music + ambience
    python tools/audio_gen.py sfx coin   # one sound

Design rules:
  * every layer is built from tone + noise + filter + reverb
  * soft attacks, no raw square/saw waves in the audible top end
  * SFX <= 1.5 s, mono, RMS around -18..-13 dBFS, peak <= -1.5 dBFS
  * music/ambience stereo, seamless bar-aligned loops, quieter than SFX
"""

import math
import os
import sys
import json
import tempfile
import wave
from pathlib import Path

import numpy as np
from scipy import signal
from scipy.io import wavfile

try:
    import soundfile as sf
except Exception:  # pragma: no cover
    sf = None

SR = 44100
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "audio"
TMP = Path(tempfile.gettempdir()) / "skynet_audio_wav"

# ----------------------------------------------------------------------------
# tiny dsp toolbox
# ----------------------------------------------------------------------------


def n_of(dur):
    return max(1, int(round(dur * SR)))


def t_of(dur):
    return np.arange(n_of(dur), dtype=np.float64) / SR


def db(x):
    return 10.0 ** (x / 20.0)


def rms(x):
    x = np.asarray(x, dtype=np.float64)
    return float(np.sqrt(np.mean(x * x) + 1e-20))


def peak(x):
    return float(np.max(np.abs(x)) + 1e-20)


def to_stereo(x):
    x = np.asarray(x, dtype=np.float64)
    if x.ndim == 1:
        return np.stack([x, x])
    return x


def mono(x):
    x = np.asarray(x, dtype=np.float64)
    if x.ndim == 2:
        return x.mean(axis=0)
    return x


def fade(x, fade_in=0.003, fade_out=0.02):
    x = np.array(x, dtype=np.float64, copy=True)
    n = x.shape[-1]
    ni = min(n, n_of(fade_in)) if fade_in > 0 else 0
    no = min(n, n_of(fade_out)) if fade_out > 0 else 0
    if ni:
        c = np.linspace(0.0, 1.0, ni, endpoint=False)
        if x.ndim == 2:
            x[:, :ni] *= c
        else:
            x[:ni] *= c
    if no:
        c = np.linspace(1.0, 0.0, no, endpoint=False) ** 1.4
        if x.ndim == 2:
            x[:, -no:] *= c
        else:
            x[-no:] *= c
    return x


def hp(x, fc=30.0, order=2):
    sos = signal.butter(order, max(10.0, fc), "high", fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=-1)


def lp(x, fc=12000.0, order=2, q=0.707):
    fc = min(fc, SR * 0.47)
    if q != 0.707:
        b, a = signal.iirfilter(order, fc / (SR / 2), btype="low",
                                ftype="butter", fs=SR)
        return signal.lfilter(b, a, x, axis=-1)
    sos = signal.butter(order, fc, "low", fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=-1)


def bp(x, fc=1500.0, q=1.0, order=2):
    fc = max(20.0, min(fc, SR * 0.45))
    lo = max(20.0, fc / math.sqrt(1.0 + 1.0 / max(q, 0.2)))
    hi = min(SR * 0.46, fc * math.sqrt(1.0 + 1.0 / max(q, 0.2)))
    if hi <= lo:
        hi = min(SR * 0.46, lo * 1.2)
    sos = signal.butter(order, [lo, hi], "band", fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=-1)


def notch(x, fc=5000.0, q=2.0):
    b, a = signal.iirnotch(fc / (SR / 2), q)
    return signal.lfilter(b, a, x, axis=-1)


def tv_lowpass(x, cutoffs, q=0.8, block=1024):
    """Time-varying 2-pole lowpass, block-smoothed coefficients."""
    x = np.asarray(x, dtype=np.float64)
    cutoffs = np.asarray(cutoffs, dtype=np.float64)
    n = x.shape[-1]
    y = np.zeros_like(x)
    zi = None
    for s in range(0, n, block):
        e = min(n, s + block)
        fc = float(np.mean(cutoffs[s:e]))
        fc = max(30.0, min(fc, SR * 0.45))
        sos = signal.butter(2, fc, "low", fs=SR, output="sos")
        if zi is None:
            zi = np.zeros((sos.shape[0], 2) + x.shape[:-1])
        y[..., s:e], zi = signal.sosfilt(sos, x[..., s:e], zi=zi, axis=-1)
    return y


def tv_bandpass(x, centers, q=1.2, block=1024):
    x = np.asarray(x, dtype=np.float64)
    centers = np.asarray(centers, dtype=np.float64)
    n = x.shape[-1]
    y = np.zeros_like(x)
    zi = None
    for s in range(0, n, block):
        e = min(n, s + block)
        fc = float(np.mean(centers[s:e]))
        fc = max(40.0, min(fc, SR * 0.43))
        lo = max(30.0, fc / math.sqrt(1.0 + 1.0 / q))
        hi = min(SR * 0.45, fc * math.sqrt(1.0 + 1.0 / q))
        sos = signal.butter(2, [lo, hi], "band", fs=SR, output="sos")
        if zi is None:
            zi = np.zeros((sos.shape[0], 2) + x.shape[:-1])
        y[..., s:e], zi = signal.sosfilt(sos, x[..., s:e], zi=zi, axis=-1)
    return y


def rng(seed):
    return np.random.default_rng(seed)


def white(n, r=None):
    r = r or rng(1)
    return r.standard_normal(n)


def pink(n, r=None):
    """FFT-shaped 1/f noise (cheap, deterministic)."""
    r = r or rng(2)
    x = r.standard_normal(n)
    f = np.fft.rfftfreq(n, 1.0 / SR)
    f[0] = f[1] if len(f) > 1 else 1.0
    spec = np.fft.rfft(x)
    spec /= np.sqrt(f)
    out = np.fft.irfft(spec, n)
    return out / (peak(out) + 1e-9)


def brown(n, r=None):
    r = r or rng(3)
    x = np.cumsum(r.standard_normal(n))
    x -= np.linspace(x[0], x[-1], n)
    return x / (peak(x) + 1e-9)


def sine(freq, dur, phase0=0.0):
    n = n_of(dur)
    if np.isscalar(freq):
        ph = 2 * np.pi * freq * np.arange(n) / SR + phase0
    else:
        fr = np.asarray(freq, dtype=np.float64)[:n]
        ph = 2 * np.pi * np.cumsum(fr) / SR + phase0
    return np.sin(ph)


def tri(freq, dur, phase0=0.0):
    return (2.0 / np.pi) * np.arcsin(np.sin(sine(freq, dur, phase0)))


def soft_saw(freq, dur, phase0=0.0, harmonics=7, rolloff=1.25):
    n = n_of(dur)
    if not np.isscalar(freq):
        return tri(freq, dur, phase0)
    out = np.zeros(n)
    for k in range(1, harmonics + 1):
        if freq * k > SR * 0.45:
            break
        out += np.sin(2 * np.pi * freq * k * np.arange(n) / SR + phase0 * k) / (k ** rolloff)
    return out / (peak(out) + 1e-9)


def sweep(f0, f1, dur, kind="exp"):
    n = n_of(dur)
    t = np.arange(n) / SR
    if kind == "exp":
        f = f0 * (f1 / f0) ** (t / max(t[-1], 1e-6))
    else:
        f = f0 + (f1 - f0) * (t / max(t[-1], 1e-6))
    return np.sin(2 * np.pi * np.cumsum(f) / SR)


def env_exp(n, attack=0.004, decay=0.2, curve=2.0):
    t = np.arange(n) / SR
    a = np.clip(t / max(attack, 1e-5), 0, 1) if attack > 0 else np.ones(n)
    d = np.exp(-(t / max(decay, 1e-5)) ** (1.0 / max(curve, 0.2)))
    return a * d


def env_adsr(n, a=0.01, d=0.1, s=0.7, r=0.2, curve=2.0):
    t = np.arange(n) / SR
    dur = n / SR
    e = np.zeros(n)
    for i, ti in enumerate(t):
        if ti < a:
            e[i] = ti / max(a, 1e-6)
        elif ti < a + d:
            e[i] = 1.0 - (1.0 - s) * ((ti - a) / max(d, 1e-6)) ** curve
        else:
            e[i] = s
    rel = max(0.0, dur - r)
    m = t >= rel
    if np.any(m):
        e[m] *= np.linspace(1, 0, int(np.sum(m)), endpoint=False) ** 1.2
    return np.clip(e, 0, 1)


# ----------------------------------------------------------------------------
# instruments
# ----------------------------------------------------------------------------


def marimba(freq, dur=0.9, amp=1.0, bright=1.0, seed=0):
    n = n_of(dur)
    t = np.arange(n) / SR
    parts = [(1.0, 1.0, 0.055), (3.93, 0.35 * bright, 0.020), (9.2, 0.10 * bright, 0.008)]
    out = np.zeros(n)
    for ratio, a, tau in parts:
        out += a * np.sin(2 * np.pi * freq * ratio * t + seed * 1.7) * np.exp(-t / tau)
    out *= 1.0 - np.exp(-t / 0.0015)
    # soft mallet thud
    out += 0.04 * bp(white(n, rng(seed + 7)), 900, 0.9) * np.exp(-t / 0.012)
    return out * (amp / (peak(out) + 1e-9))


def glock(freq, dur=0.9, amp=1.0, seed=0):
    n = n_of(dur)
    t = np.arange(n) / SR
    ratios = [1.0, 2.0, 2.76, 5.40, 8.93]
    amps = [1.0, 0.32, 0.16, 0.075, 0.03]
    taus = [0.55, 0.33, 0.22, 0.13, 0.08]
    out = np.zeros(n)
    for r, a, tau in zip(ratios, amps, taus):
        out += a * np.sin(2 * np.pi * freq * r * t + seed) * np.exp(-t / tau)
    out *= 1.0 - np.exp(-t / 0.0012)
    return out * (amp / (peak(out) + 1e-9))


def bell_low(freq, dur=1.2, amp=1.0, seed=0):
    n = n_of(dur)
    t = np.arange(n) / SR
    ratios = [1.0, 1.5, 2.0, 3.01, 4.16]
    amps = [1.0, 0.22, 0.30, 0.10, 0.05]
    taus = [0.7, 0.35, 0.28, 0.16, 0.1]
    out = np.zeros(n)
    for r, a, tau in zip(ratios, amps, taus):
        out += a * np.sin(2 * np.pi * freq * r * t + seed * r) * np.exp(-t / tau)
    out *= 1.0 - np.exp(-t / 0.002)
    return out * (amp / (peak(out) + 1e-9))


def pad(freq, dur=2.0, amp=1.0, cutoff=1300, attack=0.5, seed=0):
    n = n_of(dur)
    t = np.arange(n) / SR
    det = [0.997, 1.0, 1.004, 1.008]
    out = np.zeros(n)
    for i, d in enumerate(det):
        f = freq * d
        out += 0.55 * np.sin(2 * np.pi * f * t + i * 1.3) + 0.28 * tri(f, dur, i)
    out = lp(out, cutoff)
    e = np.clip(t / max(attack, 1e-4), 0, 1) ** 1.5
    rel = min(0.6, dur * 0.35)
    e *= np.clip((dur - t) / rel, 0, 1) ** 1.3
    return out * e * (amp / (peak(out) + 1e-9))


def pizz(freq, dur=0.5, amp=1.0, cutoff=1600, seed=0):
    n = n_of(dur)
    t = np.arange(n) / SR
    body = np.sin(2 * np.pi * freq * t) + 0.35 * np.sin(2 * np.pi * freq * 2 * t)
    body += 0.16 * np.sin(2 * np.pi * freq * 3 * t)
    body = lp(body, cutoff)
    e = env_exp(n, 0.003, 0.13, 1.6)
    click = bp(white(n, rng(seed)), 1200, 1.2) * np.exp(-t / 0.008) * 0.25
    return (body * e + click) * (amp / (peak(body * e + click) + 1e-9))


def flute(freq, dur=1.0, amp=1.0, seed=0):
    n = n_of(dur)
    t = np.arange(n) / SR
    vib = 1.0 + 0.0035 * np.sin(2 * np.pi * 5.1 * t)
    ph = 2 * np.pi * np.cumsum(freq * vib) / SR
    tone = np.sin(ph) + 0.22 * np.sin(2 * ph) + 0.06 * np.sin(3 * ph)
    breath = bp(white(n, rng(seed)), 2400, 1.6) * 0.06
    e = env_adsr(n, a=0.05, d=0.08, s=0.72, r=min(0.25, dur * 0.4), curve=1.5)
    return (tone + breath) * e * (amp / (peak((tone + breath) * e) + 1e-9))


def soft_brass(freq, dur=0.5, amp=1.0, seed=0):
    n = n_of(dur)
    t = np.arange(n) / SR
    out = soft_saw(freq, dur, harmonics=6) * 0.8 + 0.2 * sine(freq, dur)
    out = lp(out, 1450)
    e = env_exp(n, 0.02, 0.22, 1.4)
    return out * e * (amp / (peak(out * e) + 1e-9))


def taiko(freq=88, dur=0.7, amp=1.0, seed=0):
    n = n_of(dur)
    t = np.arange(n) / SR
    f = freq * (0.55 + 0.45 * np.exp(-t / 0.07))
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.18)
    body += 0.35 * np.sin(2 * np.pi * np.cumsum(f * 2.02) / SR) * np.exp(-t / 0.10)
    skin = lp(white(n, rng(seed)), 420) * np.exp(-t / 0.05) * 0.6
    skin += bp(white(n, rng(seed + 5)), 1300, 0.9) * np.exp(-t / 0.018) * 0.35
    out = body + skin
    out *= 1.0 - np.exp(-t / 0.002)
    return out * (amp / (peak(out) + 1e-9))


def shaker(freq=600, dur=0.09, amp=1.0, seed=0):
    n = n_of(dur)
    t = np.arange(n) / SR
    out = bp(white(n, rng(seed)), 3600, 1.1) * np.exp(-t / 0.028)
    out += bp(white(n, rng(seed + 1)), 6200, 2.0) * np.exp(-t / 0.012) * 0.3
    return out * (amp / (peak(out) + 1e-9))


def brush(freq=800, dur=0.22, amp=1.0, seed=0):
    n = n_of(dur)
    t = np.arange(n) / SR
    out = bp(white(n, rng(seed)), 2100, 0.8) * np.exp(-t / 0.055)
    out += np.sin(2 * np.pi * 170 * t) * np.exp(-t / 0.045) * 0.35
    return out * (amp / (peak(out) + 1e-9))


# ----------------------------------------------------------------------------
# space / reverb
# ----------------------------------------------------------------------------


def make_ir(dur=1.8, decay=0.55, tone=6000, seed=11, stereo=False, predelay=0.015):
    n = n_of(dur)
    t = np.arange(n) / SR
    r = rng(seed)
    shape = (2, n) if stereo else (n,)
    ir = r.standard_normal(shape) * np.exp(-t / decay)
    ir = lp(ir, tone)
    ir = hp(ir, 120)
    # early reflections for a room feel
    for tap, g in [(0.011, 0.5), (0.019, 0.32), (0.031, 0.22), (0.043, 0.15)]:
        i = n_of(tap)
        if i < n:
            ir[..., i] += g
    pre = n_of(predelay)
    if pre:
        ir = np.concatenate([np.zeros(shape[:-1] + (pre,)), ir[..., :-pre]], axis=-1) if ir.ndim == 2 else np.concatenate([np.zeros(pre), ir[:-pre]])
    ir = ir / (np.sqrt(np.sum(ir * ir, axis=-1, keepdims=True)) + 1e-9)
    return ir


def reverb_mono(x, wet=0.22, dur=1.6, decay=0.5, tone=5500, seed=11):
    ir = make_ir(dur=dur, decay=decay, tone=tone, seed=seed)
    wetsig = signal.fftconvolve(x, ir)[: len(x)]
    return x + wet * wetsig


def reverb_stereo(x, wet=0.22, dur=1.9, decay=0.6, tone=5500, seed=11):
    x = to_stereo(x)
    n = x.shape[1]
    ir = make_ir(dur=dur, decay=decay, tone=tone, seed=seed, stereo=True)
    out = np.empty_like(x)
    for c in range(2):
        wetsig = signal.fftconvolve(x[c], ir[c])[:n]
        out[c] = x[c] + wet * wetsig
    return out


def pan(x, p):
    p = max(-1.0, min(1.0, p))
    a = (p + 1.0) * math.pi / 4.0
    return np.stack([np.cos(a) * x, np.sin(a) * x])


# ----------------------------------------------------------------------------
# mastering
# ----------------------------------------------------------------------------


def limit_soft(x, ceiling=0.94, drive=1.0):
    x = np.asarray(x, dtype=np.float64)
    m = np.max(np.abs(x))
    if m < 1e-12:
        return x
    # gentle knee above 0.7*ceiling
    thr = ceiling * 0.72
    y = x.copy()
    idx = np.abs(y) > thr
    if np.any(idx):
        s = np.sign(y[idx])
        a = np.abs(y[idx])
        y[idx] = s * (thr + (ceiling - thr) * np.tanh((a - thr) / (ceiling - thr)))
    return y


def master_sfx(x, rms_db=-16.0, ceiling_db=-1.5, seed=7):
    x = mono(x)
    x = hp(x, 28)
    x = fade(x, 0.0015, min(0.04, len(x) / SR * 0.25))
    target = db(rms_db)
    cur = rms(x)
    if cur > 1e-9:
        x *= target / cur
    pk = peak(x)
    ceil = db(ceiling_db)
    if pk > ceil:
        x *= ceil / pk
    x = limit_soft(x, ceiling=ceil)
    # TPDF dither
    r = rng(seed)
    x = x + (r.random(len(x)) - r.random(len(x))) / 32768.0
    return np.clip(x, -1.0, 1.0)


def measure_lufs(x):
    """Approximate integrated LUFS (BS.1770-style K-weight + gating)."""
    x = to_stereo(x)
    # K-weighting approximation: 38 Hz HP + +4 dB high shelf around 1.6k
    y = hp(x, 38, order=2)
    y = y + 0.35 * hp(x, 1800, order=2)
    block = int(0.4 * SR)
    hop = int(0.1 * SR)
    vals = []
    for s in range(0, y.shape[1] - block + 1, hop):
        seg = y[:, s:s + block]
        ms = float(np.mean(seg * seg))
        vals.append(-0.691 + 10 * math.log10(ms + 1e-12))
    if not vals:
        return -70.0
    vals = np.array(vals)
    g = vals[vals > -70]
    if len(g) == 0:
        return -70.0
    rel = np.median(g) - 10.0
    g = g[g > rel]
    if len(g) == 0:
        return float(np.median(vals))
    ms = np.mean(10 ** ((g - (-0.691)) / 10))
    return float(-0.691 + 10 * math.log10(ms + 1e-12))


def master_music(x, lufs_target=-17.0, ceiling_db=-1.0):
    x = to_stereo(x)
    # IIR filters need periodic steady state for a seamless loop: run the
    # signal through twice and keep the second pass (the first warms the state).
    n = x.shape[1]
    xx = np.concatenate([x, x], axis=1)
    xx = hp(xx, 26)
    xx = lp(xx, 15500, order=2)
    x = xx[:, n:2 * n].copy()
    # remove DC / sub rumble
    x = x - x.mean(axis=1, keepdims=True)
    cur = measure_lufs(x)
    if cur > -69:
        x *= db(lufs_target - cur)
    pk = peak(x)
    ceil = db(ceiling_db)
    if pk > ceil:
        x *= ceil / pk
    x = limit_soft(x, ceiling=ceil)
    return x


def wrap_loop(x, loop_len, tail=2.5, cross=0.008):
    """Circular tail wrap + short crossfade so the last sample flows into the first.
    The loop gets ~12 ms shorter, which is inaudible and keeps the seam click-free."""
    x = to_stereo(x)
    n_loop = int(round(loop_len * SR))
    n_tail = min(x.shape[1] - n_loop, int(round(tail * SR)))
    if n_tail <= 0:
        return x[:, :n_loop]
    out = x[:, :n_loop].copy()
    out[:, :n_tail] += x[:, n_loop:n_loop + n_tail]

    # standard crossfade loop: the tail of the loop is blended into its head,
    # then the tail is dropped, so y[0] continues y[-1]
    k = min(n_of(cross), n_loop // 4)
    if k > 8:
        head = out[:, :k].copy()
        tailseg = out[:, n_loop - k:n_loop].copy()
        f = np.linspace(0.0, 1.0, k)[None, :]
        out = out[:, :n_loop - k].copy()
        out[:, :k] = tailseg * (1.0 - f) + head * f
    return out


# ----------------------------------------------------------------------------
# SFX
# ----------------------------------------------------------------------------


def _noise_burst(dur, decay, fc, q=1.0, attack=0.002, seed=0, kind="bp"):
    n = n_of(dur)
    t = np.arange(n) / SR
    nz = white(n, rng(seed))
    if kind == "bp":
        nz = bp(nz, fc, q)
    elif kind == "lp":
        nz = lp(nz, fc)
    elif kind == "hp":
        nz = hp(nz, fc)
    e = np.clip(t / max(attack, 1e-5), 0, 1) * np.exp(-t / decay)
    return nz * e


def sfx_click():
    d = 0.20
    n = n_of(d)
    t = np.arange(n) / SR
    tick = _noise_burst(d, 0.011, 1900, 1.6, seed=101) * 0.9
    body = np.sin(2 * np.pi * np.cumsum(820 * np.exp(-t / 0.03) + 560) / SR) * np.exp(-t / 0.035)
    body = lp(body, 3000) * 0.55
    out = tick + body
    out = reverb_mono(out, wet=0.10, dur=0.35, decay=0.18, tone=4500, seed=102)
    return out


def sfx_open():
    d = 0.46
    n = n_of(d)
    t = np.arange(n) / SR
    f = 320 * (5.2 ** np.clip(t / 0.26, 0, 1))
    sweepn = np.sin(2 * np.pi * np.cumsum(f) / SR) * env_exp(n, 0.02, 0.13, 1.6) * 0.35
    air = _noise_burst(d, 0.12, 1600, 0.9, attack=0.03, seed=111) * 0.45
    air = tv_bandpass(air, 500 + 2600 * np.clip(t / 0.35, 0, 1), q=1.1)
    chime = glock(784, d, 0.5, seed=112) * np.clip((t - 0.10) / 0.02, 0, 1)
    out = sweepn + air + chime
    out = reverb_mono(out, wet=0.26, dur=0.9, decay=0.3, tone=5200, seed=113)
    return out


def sfx_close():
    d = 0.40
    n = n_of(d)
    t = np.arange(n) / SR
    f = 620 * (0.35 ** np.clip(t / 0.22, 0, 1))
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * env_exp(n, 0.006, 0.10, 1.4) * 0.5
    air = _noise_burst(d, 0.09, 1100, 0.9, attack=0.01, seed=121) * 0.35
    tick = bp(white(n, rng(123)), 1500, 1.2) * np.exp(-t / 0.012) * 0.22
    thud = np.sin(2 * np.pi * 150 * t) * np.exp(-t / 0.05) * 0.4
    out = body + air + thud + tick
    out = reverb_mono(out, wet=0.18, dur=0.7, decay=0.24, tone=4200, seed=122)
    return out


def sfx_toggle():
    d = 0.30
    n = n_of(d)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for i, (f, st) in enumerate([(620, 0.0), (930, 0.075)]):
        m = t >= st
        tt = t[m] - st
        seg = np.zeros(np.sum(m))
        seg = np.sin(2 * np.pi * f * tt) * np.exp(-tt / 0.05) * 0.55
        seg += 0.18 * np.sin(2 * np.pi * f * 2 * tt) * np.exp(-tt / 0.025)
        out[m] += seg
    out = lp(out, 5000)
    out = reverb_mono(out, wet=0.12, dur=0.4, decay=0.2, tone=4800, seed=131)
    return out


def sfx_error():
    d = 0.52
    n = n_of(d)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for i, (f, st) in enumerate([(392, 0.0), (311, 0.14)]):
        m = t >= st
        tt = t[m] - st
        seg = np.sin(2 * np.pi * f * tt) * env_exp(int(np.sum(m)), 0.008, 0.13, 1.5)
        seg += 0.22 * np.sin(2 * np.pi * f * 2 * tt) * env_exp(int(np.sum(m)), 0.008, 0.09, 1.5)
        seg += 0.08 * np.sin(2 * np.pi * f * 3 * tt) * env_exp(int(np.sum(m)), 0.008, 0.06, 1.5)
        seg += 0.3 * tri(f * 0.5, len(seg) / SR) * env_exp(len(seg), 0.02, 0.09, 1.5)
        out[m] += seg * 0.55
        out[m] += bp(white(int(np.sum(m)), rng(142 + i)), 1300, 1.0) * np.exp(-tt / 0.014) * 0.10
    # warm, slightly detuned wobble instead of a harsh buzz
    out += 0.12 * np.sin(2 * np.pi * np.cumsum(196 - 20 * np.clip(t / d, 0, 1)) / SR) * np.exp(-t / 0.22)
    out = lp(out, 2400)
    out = reverb_mono(out, wet=0.22, dur=0.8, decay=0.28, tone=3800, seed=141)
    return out


def sfx_coin():
    d = 0.42
    n = n_of(d)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for f, st, a, tau in [(1046.5, 0.0, 0.75, 0.16), (1568.0, 0.055, 0.55, 0.20), (2093.0, 0.055, 0.22, 0.12)]:
        m = t >= st
        tt = t[m] - st
        seg = np.sin(2 * np.pi * f * tt) * np.exp(-tt / tau) * a
        seg += 0.18 * np.sin(2 * np.pi * f * 2.01 * tt) * np.exp(-tt / (tau * 0.5))
        out[m] += seg
    sparkle = _noise_burst(d, 0.05, 5000, 1.4, attack=0.004, seed=151) * 0.12
    out += sparkle
    out = lp(out, 9000)
    out = reverb_mono(out, wet=0.16, dur=0.7, decay=0.25, tone=6500, seed=152)
    return out


def sfx_elixir():
    d = 0.58
    n = n_of(d)
    t = np.arange(n) / SR
    # water drop: fast downward glide + resonant bubble
    f = 980 * (0.28 ** np.clip(t / 0.16, 0, 1))
    drop = np.sin(2 * np.pi * np.cumsum(f) / SR) * env_exp(n, 0.004, 0.075, 1.4)
    drop = bp(drop, 700, 0.9) * 1.2
    bub = np.zeros(n)
    for st, fr in [(0.10, 520), (0.20, 760), (0.29, 640)]:
        m = t >= st
        tt = t[m] - st
        bub[m] += np.sin(2 * np.pi * fr * tt) * np.exp(-tt / 0.035) * 0.35
    shimmer = glock(1568, d, 0.18, seed=161) * np.clip((t - 0.02) / 0.03, 0, 1)
    out = drop + bub + shimmer
    out = lp(out, 6500)
    out = reverb_mono(out, wet=0.3, dur=1.0, decay=0.36, tone=5200, seed=162)
    return out


def sfx_gem():
    d = 0.85
    n = n_of(d)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for i, (f, st, a) in enumerate([(1318.5, 0.0, 0.55), (1760.0, 0.05, 0.4), (2637.0, 0.11, 0.22)]):
        m = t >= st
        tt = t[m] - st
        seg = glock(f, int(np.sum(m)) / SR, 1.0, seed=171 + i)
        out[m] += seg * a
    air = _noise_burst(d, 0.22, 7200, 2.0, attack=0.02, seed=175) * 0.10
    out += air
    out = lp(out, 12000)
    out = reverb_mono(out, wet=0.34, dur=1.3, decay=0.45, tone=7500, seed=176)
    return out


def sfx_full():
    d = 0.62
    n = n_of(d)
    t = np.arange(n) / SR
    thud = np.sin(2 * np.pi * np.cumsum(150 - 55 * np.clip(t / 0.14, 0, 1)) / SR) * np.exp(-t / 0.08) * 0.8
    clunk = _noise_burst(d, 0.05, 900, 1.0, attack=0.002, seed=181) * 0.55
    clunk += bp(white(n, rng(183)), 1200, 1.3) * np.exp(-t / 0.018) * 0.35
    rattle = np.zeros(n)
    for st in [0.16, 0.23, 0.30]:
        m = t >= st
        tt = t[m] - st
        rattle[m] += np.sin(2 * np.pi * 880 * tt) * np.exp(-tt / 0.02) * 0.9
    rattle = bp(rattle, 1400, 1.2) * 0.30
    out = thud + clunk + rattle
    out = lp(out, 5500)
    out = reverb_mono(out, wet=0.20, dur=0.8, decay=0.3, tone=4000, seed=182)
    return out


def sfx_place():
    d = 0.42
    n = n_of(d)
    t = np.arange(n) / SR
    thud = np.sin(2 * np.pi * np.cumsum(135 - 60 * np.clip(t / 0.10, 0, 1)) / SR) * np.exp(-t / 0.075) * 0.9
    dust = _noise_burst(d, 0.09, 1300, 0.8, attack=0.003, seed=191) * 0.55
    wood = bp(_noise_burst(d, 0.03, 1700, 1.4, seed=192), 1600, 1.4) * 0.4
    knock = bp(white(n, rng(194)), 1000, 1.6) * np.exp(-t / 0.016) * 0.45
    out = thud + dust + wood + knock
    out = lp(out, 4500)
    out = reverb_mono(out, wet=0.17, dur=0.7, decay=0.24, tone=3600, seed=193)
    return out


def sfx_build_start():
    d = 0.90
    n = n_of(d)
    t = np.arange(n) / SR
    out = np.zeros(n)
    # two hammer taps + wood scrape
    for i, st in enumerate([0.0, 0.16]):
        m = t >= st
        tt = t[m] - st
        tap = bp(white(int(np.sum(m)), rng(201 + i)), 1500, 1.0) * np.exp(-tt / 0.018) * 0.7
        tap += np.sin(2 * np.pi * 240 * tt) * np.exp(-tt / 0.04) * 0.45
        out[m] += tap
    scrape = tv_bandpass(_noise_burst(d, 0.30, 1200, 0.8, attack=0.12, seed=205),
                         900 + 700 * np.clip(t / d, 0, 1), q=1.2) * 0.18
    out += scrape
    out = lp(out, 5000)
    out = reverb_mono(out, wet=0.18, dur=0.8, decay=0.28, tone=4000, seed=206)
    return out


def sfx_build_done():
    d = 1.20
    n = n_of(d)
    t = np.arange(n) / SR
    out = np.zeros(n)
    notes = [(523.25, 0.00), (659.25, 0.10), (783.99, 0.20), (1046.5, 0.32)]
    for i, (f, st) in enumerate(notes):
        m = t >= st
        seg = marimba(f, int(np.sum(m)) / SR, 0.55, bright=0.8, seed=211 + i)
        out[m] += seg * 0.8
    spark = _noise_burst(d, 0.10, 6500, 1.8, attack=0.01, seed=216) * 0.10
    out += spark
    out = reverb_mono(out, wet=0.28, dur=1.2, decay=0.42, tone=6000, seed=217)
    return out


def sfx_upgrade():
    d = 1.35
    n = n_of(d)
    t = np.arange(n) / SR
    out = np.zeros(n)
    # rising perfect fifth + octave, bells + warm pad swell
    for i, (f, st) in enumerate([(392, 0.0), (523.25, 0.12), (659.25, 0.24), (783.99, 0.38)]):
        m = t >= st
        seg = glock(f, int(np.sum(m)) / SR, 0.5, seed=221 + i)
        out[m] += seg * 0.55
    swell = pad(261.63, d, 0.25, cutoff=1600, attack=0.35, seed=226)
    out += swell * np.clip((t - 0.3) / 0.4, 0, 1) * 0.5
    shimmer = _noise_burst(d, 0.35, 7500, 2.2, attack=0.2, seed=227) * 0.07
    out += shimmer
    out = reverb_mono(out, wet=0.34, dur=1.4, decay=0.5, tone=6500, seed=228)
    return out


def sfx_deploy():
    d = 0.62
    n = n_of(d)
    t = np.arange(n) / SR
    # airy upward woosh + friendly pop
    air = _noise_burst(d, 0.16, 1100, 0.8, attack=0.06, seed=231) * 0.5
    air = tv_bandpass(air, 600 + 2400 * np.clip(t / 0.32, 0, 1), q=1.0)
    pop = np.sin(2 * np.pi * np.cumsum(260 + 420 * np.clip(t / 0.09, 0, 1)) / SR) * np.exp(-t / 0.055) * 0.55
    pop += _noise_burst(d, 0.02, 1400, 1.0, seed=232) * 0.2
    out = air + pop
    out = lp(out, 6500)
    out = reverb_mono(out, wet=0.24, dur=0.9, decay=0.32, tone=5000, seed=233)
    return out


def sfx_yadrostrel():
    d = 0.95
    n = n_of(d)
    t = np.arange(n) / SR
    body = np.sin(2 * np.pi * np.cumsum(105 * np.exp(-t / 0.10) + 42) / SR) * np.exp(-t / 0.16) * 0.85
    blast = lp(white(n, rng(241)), 1900) * np.exp(-t / 0.055) * 0.9
    blast += bp(white(n, rng(242)), 2600, 0.8) * np.exp(-t / 0.02) * 0.30
    blast += bp(white(n, rng(245)), 1500, 1.0) * np.exp(-t / 0.012) * 0.45
    blast += bp(white(n, rng(246)), 800, 0.8) * np.exp(-t / 0.04) * 0.30
    tail = lp(white(n, rng(243)), 450) * np.exp(-t / 0.30) * 0.22
    out = body + blast + tail
    out = lp(out, 4200)
    out = reverb_mono(out, wet=0.28, dur=1.2, decay=0.4, tone=3200, seed=244)
    return out


def sfx_arrow():
    d = 0.30
    n = n_of(d)
    t = np.arange(n) / SR
    air = _noise_burst(d, 0.045, 3200, 1.2, attack=0.004, seed=251) * 0.8
    air = tv_bandpass(air, 3600 * np.exp(-t / 0.11) + 700, q=1.4)
    string = np.sin(2 * np.pi * np.cumsum(190 - 60 * np.clip(t / 0.08, 0, 1)) / SR) * np.exp(-t / 0.035) * 0.45
    out = air + string
    out = reverb_mono(out, wet=0.12, dur=0.4, decay=0.18, tone=5500, seed=252)
    return out


def sfx_magic():
    d = 1.10
    n = n_of(d)
    t = np.arange(n) / SR
    out = np.zeros(n)
    # shimmering FM bell cluster with a slow upward glide
    base = 523.25 * (1.0 + 0.35 * np.clip(t / 0.7, 0, 1))
    for i, (ratio, amp, st) in enumerate([(1.0, 0.5, 0.0), (1.5, 0.32, 0.06), (2.0, 0.22, 0.12), (3.0, 0.12, 0.18)]):
        m = t >= st
        tt = t[m] - st
        ph = 2 * np.pi * np.cumsum(base[m] * ratio) / SR
        mod = 0.9 * np.sin(2 * np.pi * 5.2 * tt)
        seg = np.sin(ph + mod) * np.exp(-tt / 0.40) * amp
        seg += 0.25 * np.sin(2 * ph) * np.exp(-tt / 0.22) * amp
        out[m] += seg
    shimmer = _noise_burst(d, 0.45, 7000, 2.4, attack=0.15, seed=261) * 0.07
    out += shimmer
    out = lp(out, 9000)
    out = reverb_mono(out, wet=0.40, dur=1.5, decay=0.55, tone=7000, seed=262)
    return out


def sfx_boom():
    d = 1.35
    n = n_of(d)
    t = np.arange(n) / SR
    out = np.zeros(n)
    sub = np.sin(2 * np.pi * np.cumsum(78 * np.exp(-t / 0.16) + 32) / SR) * np.exp(-t / 0.28) * 0.80
    rumble = lp(brown(n, rng(271)), 220) * np.exp(-t / 0.42) * 0.70
    crack = bp(white(n, rng(272)), 2200, 0.7) * np.exp(-t / 0.04) * 0.55
    crack += bp(white(n, rng(275)), 900, 0.8) * np.exp(-t / 0.07) * 0.40
    debris = np.zeros(n)
    rr = rng(273)
    for _ in range(16):
        st = rr.uniform(0.05, 0.6)
        m = t >= st
        tt = t[m] - st
        debris[m] += np.sin(2 * np.pi * rr.uniform(300, 1200) * tt) * np.exp(-tt / 0.02) * 0.08
    out = sub + rumble + crack + debris
    out = lp(out, 3600)
    out = reverb_mono(out, wet=0.34, dur=1.6, decay=0.55, tone=3000, seed=274)
    return out


def sfx_hit():
    d = 0.30
    n = n_of(d)
    t = np.arange(n) / SR
    thud = np.sin(2 * np.pi * np.cumsum(190 - 70 * np.clip(t / 0.08, 0, 1)) / SR) * np.exp(-t / 0.05) * 0.70
    slap = bp(white(n, rng(281)), 1600, 1.0) * np.exp(-t / 0.022) * 0.7
    snap = bp(white(n, rng(283)), 2400, 1.4) * np.exp(-t / 0.008) * 0.55
    body = bp(white(n, rng(284)), 900, 0.8) * np.exp(-t / 0.028) * 0.30
    out = thud + slap + snap + body
    out = lp(out, 4000)
    out = reverb_mono(out, wet=0.10, dur=0.35, decay=0.15, tone=4000, seed=282)
    return out


def sfx_wall_break():
    d = 1.15
    n = n_of(d)
    t = np.arange(n) / SR
    out = np.zeros(n)
    crunch = lp(white(n, rng(291)), 2400) * np.exp(-t / 0.18) * 0.55
    crunch += bp(white(n, rng(294)), 1400, 0.9) * np.exp(-t / 0.10) * 0.35
    out += crunch
    out += np.sin(2 * np.pi * np.cumsum(70 * np.exp(-t / 0.2) + 45) / SR) * np.exp(-t / 0.3) * 0.7
    rr = rng(292)
    for _ in range(26):
        st = rr.uniform(0.0, 0.75)
        m = t >= st
        tt = t[m] - st
        f = rr.uniform(350, 1600)
        out[m] += np.sin(2 * np.pi * f * tt) * np.exp(-tt / 0.018) * rr.uniform(0.05, 0.16)
    out = lp(out, 3200)
    out = reverb_mono(out, wet=0.30, dur=1.3, decay=0.45, tone=3000, seed=293)
    return out


def sfx_lightning_rod():
    d = 0.62
    n = n_of(d)
    t = np.arange(n) / SR
    # buzzy but low-passed electric zap with fast wobble
    f = 220 + 90 * np.sin(2 * np.pi * 26 * t) + 400 * np.exp(-t / 0.12)
    ph = 2 * np.pi * np.cumsum(f) / SR
    buzz = np.sin(ph) + 0.35 * np.sin(2.01 * ph) + 0.18 * np.sin(3.02 * ph)
    buzz *= env_exp(n, 0.004, 0.16, 1.2)
    buzz = lp(buzz, 3200)
    zap = bp(white(n, rng(301)), 2200, 1.2) * np.exp(-t / 0.03) * 0.5
    zap += bp(white(n, rng(303)), 3400, 1.5) * np.exp(-t / 0.05) * 0.18
    out = buzz + zap
    out = reverb_mono(out, wet=0.16, dur=0.6, decay=0.22, tone=4200, seed=302)
    return out


def sfx_star():
    d = 1.30
    n = n_of(d)
    t = np.arange(n) / SR
    out = np.zeros(n)
    notes = [(1046.5, 0.0), (1318.5, 0.09), (1568.0, 0.18), (2093.0, 0.28), (2637.0, 0.40)]
    for i, (f, st) in enumerate(notes):
        m = t >= st
        seg = glock(f, int(np.sum(m)) / SR, 0.55, seed=311 + i)
        out[m] += seg * (0.55 - i * 0.05)
    shimmer = _noise_burst(d, 0.3, 8500, 2.6, attack=0.1, seed=317) * 0.07
    out += shimmer
    out = lp(out, 12500)
    out = reverb_mono(out, wet=0.38, dur=1.6, decay=0.6, tone=7500, seed=318)
    return out


def sfx_quest():
    d = 1.15
    n = n_of(d)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for i, (f, st, a) in enumerate([(659.25, 0.0, 0.55), (880.0, 0.10, 0.5), (1318.5, 0.22, 0.3)]):
        m = t >= st
        seg = marimba(f, int(np.sum(m)) / SR, 0.6, seed=321 + i)
        out[m] += seg * a
    out += glock(1318.5, d, 0.22, seed=326) * np.clip((t - 0.22) / 0.05, 0, 1)
    out = reverb_mono(out, wet=0.3, dur=1.2, decay=0.42, tone=6500, seed=327)
    return out


def sfx_levelup():
    d = 1.48
    n = n_of(d)
    t = np.arange(n) / SR
    out = np.zeros(n)
    notes = [(523.25, 0.0), (659.25, 0.09), (783.99, 0.18), (1046.5, 0.27), (1318.5, 0.38)]
    for i, (f, st) in enumerate(notes):
        m = t >= st
        seg = glock(f, int(np.sum(m)) / SR, 0.5, seed=331 + i)
        out[m] += seg * (0.5 - i * 0.035)
    swell = pad(523.25, d, 0.18, cutoff=1800, attack=0.25, seed=338)
    out += swell * np.clip((t - 0.15) / 0.3, 0, 1) * 0.5
    out = reverb_mono(out, wet=0.36, dur=1.5, decay=0.55, tone=7000, seed=339)
    return out


def sfx_win():
    d = 1.48
    n = n_of(d)
    t = np.arange(n) / SR
    out = np.zeros(n)
    notes = [(523.25, 0.0, 0.45), (659.25, 0.10, 0.45), (783.99, 0.20, 0.5), (1046.5, 0.32, 0.55), (1318.5, 0.46, 0.38)]
    for i, (f, st, a) in enumerate(notes):
        m = t >= st
        seg = marimba(f, int(np.sum(m)) / SR, 0.6, bright=0.8, seed=341 + i)
        out[m] += seg * a
        seg2 = soft_brass(f / 2, int(np.sum(m)) / SR, 0.25, seed=351 + i)
        out[m] += seg2 * 0.25 * a
    bed = pad(261.63, d, 0.16, cutoff=1400, attack=0.4, seed=361)
    out += bed * np.clip((t - 0.2) / 0.4, 0, 1)
    out = reverb_mono(out, wet=0.32, dur=1.5, decay=0.55, tone=6500, seed=362)
    return out


def sfx_lose():
    d = 1.42
    n = n_of(d)
    t = np.arange(n) / SR
    out = np.zeros(n)
    notes = [(392.0, 0.0), (349.23, 0.18), (311.13, 0.36), (261.63, 0.58)]
    for i, (f, st) in enumerate(notes):
        m = t >= st
        seg = bell_low(f, int(np.sum(m)) / SR, 0.5, seed=371 + i)
        out[m] += seg * (0.6 - i * 0.04)
    bed = pad(130.81, d, 0.14, cutoff=900, attack=0.5, seed=377)
    out += bed * 0.7
    out += glock(1568.0, d, 0.12, seed=379) * np.clip((t - 0.5) / 0.5, 0, 1) * 0.5
    out = reverb_mono(out, wet=0.34, dur=1.6, decay=0.6, tone=5000, seed=378)
    return out


# name -> (builder, target RMS dBFS, seed)
SFX = [
    ("click",      sfx_click,      -21.0),
    ("open",       sfx_open,       -20.0),
    ("close",      sfx_close,      -21.0),
    ("toggle",     sfx_toggle,     -21.0),
    ("error",      sfx_error,      -18.0),
    ("coin",       sfx_coin,       -17.0),
    ("elixir",     sfx_elixir,     -17.0),
    ("gem",        sfx_gem,        -19.0),
    ("full",       sfx_full,       -17.0),
    ("place",      sfx_place,      -17.0),
    ("build_start", sfx_build_start, -18.0),
    ("build_done", sfx_build_done, -18.0),
    ("upgrade",    sfx_upgrade,    -19.0),
    ("deploy",     sfx_deploy,     -18.0),
    ("yadrostrel",     sfx_yadrostrel,     -15.0),
    ("arrow",      sfx_arrow,      -19.0),
    ("magic",      sfx_magic,      -19.0),
    ("boom",       sfx_boom,       -14.0),
    ("hit",        sfx_hit,        -17.0),
    ("wall_break", sfx_wall_break, -15.0),
    ("lightning_rod",      sfx_lightning_rod,      -18.0),
    ("star",       sfx_star,       -19.0),
    ("quest",      sfx_quest,      -19.0),
    ("levelup",    sfx_levelup,    -19.0),
    ("win",        sfx_win,        -18.0),
    ("lose",       sfx_lose,       -19.0),
]


# ----------------------------------------------------------------------------
# music helpers
# ----------------------------------------------------------------------------

NOTE_BASE = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def nf(name):
    """Note name -> frequency. A4 = 440. Example: F#5, Bb3, C4."""
    name = name.strip()
    base = NOTE_BASE[name[0].upper()]
    i = 1
    while i < len(name) and name[i] in "#b":
        base += 1 if name[i] == "#" else -1
        i += 1
    octave = int(name[i:])
    midi = (octave + 1) * 12 + base
    return 440.0 * 2 ** ((midi - 69) / 12.0)


class Arrangement:
    """Collects note events and renders them into a stereo loop."""

    def __init__(self, length, tail=3.0):
        self.length = length
        self.tail = tail
        self.events = []

    def add(self, inst, freq, start, dur, gain=1.0, pan=0.0, verb=0.2, **kw):
        self.events.append((inst, float(freq), float(start), float(dur), float(gain),
                            float(pan), float(verb), kw))

    def render(self, seed=0):
        total = self.length + self.tail
        n_total = n_of(total)
        L = np.zeros(n_total)
        R = np.zeros(n_total)
        WL = np.zeros(n_total)
        WR = np.zeros(n_total)
        for idx, (inst, freq, start, dur, gain, p, verb, kw) in enumerate(self.events):
            seg = inst(freq, dur, 1.0, seed=seed + idx * 13, **kw)
            i = n_of(start)
            if i >= n_total:
                continue
            e = min(n_total, i + len(seg))
            seg = seg[: e - i]
            gl, gr = np.cos((p + 1) * math.pi / 4), np.sin((p + 1) * math.pi / 4)
            L[i:e] += seg * gain * gl
            R[i:e] += seg * gain * gr
            WL[i:e] += seg * gain * gl * verb
            WR[i:e] += seg * gain * gr * verb
        wet = reverb_stereo(np.stack([WL, WR]), wet=1.0, dur=2.2, decay=0.65, tone=5200, seed=seed + 991)
        wet = wet - np.stack([WL, WR])
        out = np.stack([L, R]) + wet
        return out[:, :n_total]


# ----------------------------------------------------------------------------
# MENU MUSIC - 84 BPM, F major, 24 bars = 68.57 s
# ----------------------------------------------------------------------------


def make_menu():
    bpm = 84.0
    beat = 60.0 / bpm
    bars = 24
    length = bars * 4 * beat

    # chord tones for each bar (F | C | Dm | Bb ...)
    chords = []
    prog = ["F", "C", "Dm", "Bb", "F", "C", "Bb", "C",
            "Dm", "Bb", "F", "C", "Dm", "Bb", "F", "C",
            "Bb", "F", "Gm", "C", "F", "Dm", "Bb", "C"]
    voic = {
        "F": (["F3", "A3", "C4", "F4"], "F2"),
        "C": (["C3", "E3", "G3", "C4"], "C2"),
        "Dm": (["D3", "F3", "A3", "D4"], "D2"),
        "Bb": (["Bb2", "D3", "F3", "Bb3"], "Bb1"),
        "Gm": (["G2", "Bb2", "D3", "G3"], "G1"),
    }
    for name in prog:
        chords.append((voic[name][0], voic[name][1], name))

    arr = Arrangement(length, tail=3.0)
    b2s = lambda bar, b=0.0: bar * 4 * beat + b * beat

    for bar, (tones, bass, name) in enumerate(chords):
        # warm pad, one per bar, slightly overlapping
        for j, note in enumerate(tones):
            arr.add(pad, nf(note), b2s(bar) - 0.02, 4 * beat + 0.55, gain=0.072,
                    pan=(-0.35 + j * 0.22), verb=0.55, cutoff=1250, attack=0.45)
        # soft bass on 1 and 3, fifth pickup on 4.5
        arr.add(pizz, nf(bass), b2s(bar), 1.15, gain=0.160, pan=0.0, verb=0.12, cutoff=700)
        arr.add(pizz, nf(bass), b2s(bar, 2), 1.05, gain=0.130, pan=0.0, verb=0.10, cutoff=700)
        arr.add(pizz, nf(bass), b2s(bar, 3.5), 0.55, gain=0.080, pan=0.0, verb=0.10, cutoff=800)
        # marimba arpeggio, eighth notes
        seq = [0, 1, 2, 3, 2, 1, 2, 3]
        for k, idx in enumerate(seq):
            if bar < 2 and k % 2 == 1:
                continue
            nn = tones[idx % len(tones)]
            octv = 1 if (k in (3, 7)) else 0
            f = nf(nn) * (2 ** octv)
            g = 0.088 * (0.8 if k % 2 else 1.0)
            arr.add(marimba, f, b2s(bar, k * 0.5), 0.9, gain=g,
                    pan=(-0.28 if k % 2 else 0.28), verb=0.35, bright=0.9)
        # airy sparkle, barely there, keeps the top end alive on phones
        for k, bp_ in ((0, 0.0), (1, 2.0)):
            arr.add(glock, nf(tones[2]) * 2, b2s(bar, bp_), 1.6, gain=0.020,
                    pan=0.45 if k else -0.45, verb=0.6)
        # shaker offbeats, very soft
        for k in range(1, 8, 2):
            arr.add(shaker, 600, b2s(bar, k * 0.5), 0.1, gain=0.045, pan=0.45, verb=0.1)
        # low bell punctuation every 4 bars
        if bar % 8 == 0:
            arr.add(bell_low, nf(tones[0]) / 2, b2s(bar), 2.5, gain=0.10, pan=-0.1, verb=0.6)

    # melody: 4-bar motif, stated 4 times with small variations
    motif = [
        # (bar offset, beat, dur, note)
        (0, 0.0, 1.0, "C6"), (0, 1.0, 0.5, "A5"), (0, 1.5, 1.0, "F5"), (0, 2.5, 1.0, "G5"), (0, 3.5, 0.5, "A5"),
        (1, 0.0, 1.0, "D6"), (1, 1.0, 0.5, "C6"), (1, 1.5, 1.0, "A5"), (1, 2.5, 1.0, "F5"), (1, 3.5, 0.5, "G5"),
        (2, 0.0, 1.5, "A5"), (2, 1.5, 0.5, "C6"), (2, 2.0, 1.0, "D6"), (2, 3.0, 1.0, "C6"),
        (3, 0.0, 2.0, "Bb5"), (3, 2.0, 1.0, "A5"), (3, 3.0, 1.0, "G5"),
    ]
    starts = [0, 8, 16, 20]
    for rep, b0 in enumerate(starts):
        for (db, beatpos, dur, note) in motif:
            bar = b0 + db
            if bar >= bars:
                continue
            octave_shift = 0
            if rep == 3:
                octave_shift = -12
            if rep == 1 and db in (1, 3):
                continue
            g = 0.200 if rep != 3 else 0.115
            arr.add(glock, nf(note) * (2 ** (octave_shift / 12)), b2s(bar, beatpos),
                    dur * beat + 0.5, gain=g, pan=0.08, verb=0.55)
    # small ornaments / answers in second half
    for bar, beatpos, note in [(6, 3.0, "C6"), (14, 3.0, "D6"), (22, 3.0, "A5")]:
        arr.add(glock, nf(note), b2s(bar, beatpos), 1.0, gain=0.10, pan=-0.15, verb=0.6)

    # gentle strummed ukulele-ish plucks on beats 2 and 4 (adds "playful" motion)
    for bar, (tones, bass, name) in enumerate(chords):
        for beatpos in (1.0, 3.0):
            for j in [0, 2]:
                arr.add(pizz, nf(tones[j]) * 2, b2s(bar, beatpos + j * 0.012), 0.55,
                        gain=0.028, pan=0.35 - j * 0.3, verb=0.35, cutoff=2200)
    return arr.render(seed=7001), length


# ----------------------------------------------------------------------------
# BATTLE MUSIC - 104 BPM, A minor / C major, 32 bars = 73.85 s
# ----------------------------------------------------------------------------


def make_battle():
    bpm = 104.0
    beat = 60.0 / bpm
    bars = 32
    length = bars * 4 * beat
    prog = ["Am", "F", "C", "G"] * 8
    voic = {
        "Am": (["A2", "C3", "E3", "A3"], "A1"),
        "F": (["F2", "A2", "C3", "F3"], "F1"),
        "C": (["C3", "E3", "G3", "C4"], "C2"),
        "G": (["G2", "B2", "D3", "G3"], "G1"),
    }
    arr = Arrangement(length, tail=3.0)
    b2s = lambda bar, b=0.0: bar * 4 * beat + b * beat

    for bar, name in enumerate(prog):
        tones, bass = voic[name]
        # pad bed
        for j, note in enumerate(tones):
            arr.add(pad, nf(note), b2s(bar) - 0.01, 4 * beat + 0.45, gain=0.045,
                    pan=(-0.4 + j * 0.26), verb=0.45, cutoff=1150, attack=0.25)
        # pizzicato bass, bouncy eighths
        pat = [(0.0, 0), (0.5, 0), (1.0, 1), (1.5, 0), (2.0, 0), (2.5, 2), (3.0, 1), (3.5, 0)]
        for k, (bp_, octv) in enumerate(pat):
            if bar < 2 and k % 2:
                continue
            f = nf(bass) * (2 ** octv)
            g = 0.135 if octv == 0 else 0.100
            arr.add(pizz, f, b2s(bar, bp_), 0.40, gain=g, pan=0.0, verb=0.10, cutoff=900)
        # percussion
        kick_beats = [0.0, 2.0] if bar % 4 else [0.0, 1.75, 2.0]
        for kb in kick_beats:
            arr.add(taiko, 82, b2s(bar, kb), 0.55, gain=0.200, pan=0.0, verb=0.18)
        for sb in (1.0, 3.0):
            arr.add(brush, 800, b2s(bar, sb), 0.22, gain=0.075, pan=0.18, verb=0.14)
        for k in range(8):
            if k % 2 == 0:
                arr.add(shaker, 700, b2s(bar, k * 0.5), 0.1, gain=0.055, pan=-0.42, verb=0.08)
        # soft brass stabs
        for st in (1.5, 3.5):
            if (bar // 2) % 2 == 0 or st == 3.5:
                arr.add(soft_brass, nf(tones[1]), b2s(bar, st), 0.34, gain=0.072, pan=0.3, verb=0.35)
                arr.add(soft_brass, nf(tones[3]), b2s(bar, st), 0.34, gain=0.055, pan=-0.3, verb=0.35)

    # xylophone lead: 4-bar A phrase, varied
    phrase = [
        (0, 0.0, 0.5, "E5"), (0, 0.5, 0.5, "A5"), (0, 1.0, 1.0, "C6"), (0, 2.0, 0.5, "B5"),
        (0, 2.5, 0.5, "A5"), (0, 3.0, 1.0, "E5"),
        (1, 0.0, 0.5, "F5"), (1, 0.5, 0.5, "A5"), (1, 1.0, 1.0, "C6"), (1, 2.0, 1.0, "A5"), (1, 3.0, 1.0, "F5"),
        (2, 0.0, 0.5, "G5"), (2, 0.5, 0.5, "C6"), (2, 1.0, 1.0, "E6"), (2, 2.0, 1.0, "D6"), (2, 3.0, 1.0, "C6"),
        (3, 0.0, 0.5, "D6"), (3, 0.5, 0.5, "B5"), (3, 1.0, 1.0, "G5"), (3, 2.0, 1.0, "A5"), (3, 3.0, 1.0, "B5"),
    ]
    for rep in range(0, 32, 4):
        if rep in (28,):
            continue
        for (db, beatpos, dur, note) in phrase:
            bar = rep + db
            if bar >= bars:
                continue
            if rep == 20 and db == 3:
                note = "D6"
            g = 0.185 if rep < 12 else 0.205
            # swing the offbeat eighths slightly
            swing = 0.035 * beat if abs(beatpos - round(beatpos)) > 0.1 else 0.0
            arr.add(marimba, nf(note), b2s(bar, beatpos) + swing, dur * beat + 0.45,
                    gain=g, pan=0.12, verb=0.30, bright=1.0)
            # gentle octave sparkle on strong beats
            if beatpos in (0.0, 1.0, 2.0) and dur >= 0.5:
                arr.add(glock, nf(note) * 2, b2s(bar, beatpos) + swing,
                        min(1.4, dur * beat + 0.5), gain=0.038, pan=-0.32, verb=0.5)
    # counter melody (flute) in B and final A
    flute_a = [
        (8, 0.0, 2.0, "A5"), (8, 2.0, 1.0, "C6"), (8, 3.0, 1.0, "B5"),
        (9, 0.0, 2.0, "A5"), (9, 2.0, 2.0, "F5"),
        (10, 0.0, 2.0, "G5"), (10, 2.0, 1.0, "E5"), (10, 3.0, 1.0, "G5"),
        (11, 0.0, 2.0, "D5"), (11, 2.0, 2.0, "G5"),
        (12, 0.0, 2.0, "A5"), (12, 2.0, 1.0, "C6"), (12, 3.0, 1.0, "D6"),
        (13, 0.0, 2.0, "C6"), (13, 2.0, 2.0, "A5"),
        (14, 0.0, 2.0, "G5"), (14, 2.0, 2.0, "E5"),
        (15, 0.0, 2.0, "D5"), (15, 2.0, 2.0, "B4"),
    ]
    for rep in (8, 24):
        for (db, beatpos, dur, note) in flute_a:
            bar = rep + (db - 8)
            if bar >= bars:
                continue
            arr.add(flute, nf(note), b2s(bar, beatpos), dur * beat,
                    gain=0.115, pan=-0.25, verb=0.55)
    # glock sparkle accents at section turns
    for bar in (4, 12, 20, 28):
        arr.add(glock, nf("E6"), b2s(bar, 0.0), 1.3, gain=0.075, pan=0.35, verb=0.6)
    return arr.render(seed=8001), length


# ----------------------------------------------------------------------------
# DAY AMBIENCE - 84 s seamless
# ----------------------------------------------------------------------------


def make_ambient_day():
    dur = 84.0
    n = n_of(dur)
    t = np.arange(n) / SR
    r = rng(9001)

    # --- wind bed: pink noise, slow breathing filter
    wind = pink(n, r)
    cut = 420 + 260 * np.sin(2 * np.pi * t / 21.0) + 130 * np.sin(2 * np.pi * t / 7.3 + 1.2)
    wind = tv_lowpass(wind, cut, q=0.7)
    wind = wind * (0.55 + 0.22 * np.sin(2 * np.pi * t / 12.7) + 0.12 * np.sin(2 * np.pi * t / 4.1 + 2.0))
    wind = lp(wind, 1600)

    # --- leaves / grass rustle
    leaves = bp(white(n, r), 3200, 0.7)
    leaves *= (0.5 + 0.5 * np.sin(2 * np.pi * t / 5.3 + 0.4) ** 2)
    leaves *= (0.45 + 0.55 * np.sin(2 * np.pi * t / 17.0 + 1.3) ** 2)
    leaves = leaves * 0.05

    # --- soft warm air drone (two low fifths, barely audible)
    drone = (np.sin(2 * np.pi * 87.31 * t) * 0.30 +
             np.sin(2 * np.pi * 130.81 * t + 0.4) * 0.18 +
             np.sin(2 * np.pi * 174.61 * t + 1.1) * 0.08)
    drone = lp(drone, 400) * (0.55 + 0.45 * np.sin(2 * np.pi * t / 31.0) ** 2) * 0.035

    # --- birds: random chirp phrases, panned, with airy tails
    birds = np.zeros((2, n))
    for k in range(26):
        start = r.uniform(0.5, dur - 2.0)
        panp = r.uniform(-0.85, 0.85)
        base = r.uniform(2300, 4100)
        count = r.integers(2, 5)
        for c in range(count):
            st = start + c * r.uniform(0.09, 0.17)
            cd = r.uniform(0.055, 0.13)
            m = n_of(cd)
            tt = np.arange(m) / SR
            f0 = base * r.uniform(0.9, 1.15)
            f1 = f0 * r.uniform(1.05, 1.5)
            glide = np.linspace(f0, f1, m) ** (1 + 0.5 * np.sin(2 * np.pi * 3 * tt))
            chirp = np.sin(2 * np.pi * np.cumsum(glide) / SR) * np.sin(np.pi * tt / cd) ** 2
            chirp *= 0.075
            i = n_of(st)
            e = min(n, i + m)
            gl, gr = np.cos((panp + 1) * math.pi / 4), np.sin((panp + 1) * math.pi / 4)
            birds[0, i:e] += chirp[: e - i] * gl
            birds[1, i:e] += chirp[: e - i] * gr

    # distant wind chime, once, very soft
    chime = np.zeros(n)
    for j, f in enumerate([523.25, 659.25, 783.99]):
        st = 31.0 + j * 0.45
        seg = glock(f, 3.5, 1.0, seed=9100 + j) * 0.018
        i = n_of(st)
        e = min(n, i + len(seg))
        chime[i:e] += seg[: e - i]

    air = wind * 0.34 + leaves + drone
    st = np.stack([air, air]) * 0.9
    st[0] += birds[0] + chime
    st[1] += birds[1] + chime * 0.9
    # gentle stereo air decorrelation
    st[1] = st[1] * 0.98 + np.roll(air, 311) * 0.02
    st = reverb_stereo(st, wet=0.25, dur=2.4, decay=0.8, tone=6000, seed=9101)
    return st, dur


# ----------------------------------------------------------------------------
# encode / main
# ----------------------------------------------------------------------------


def write_wav(path, x, sr=SR):
    path.parent.mkdir(parents=True, exist_ok=True)
    if x.ndim == 2:
        data = np.clip(x.T, -1, 1)
    else:
        data = np.clip(x, -1, 1)
    wavfile.write(str(path), sr, (data * 32767.0).astype(np.int16))


def _transcode(src, dest, fmt, subtype, quality=0.4):
    """Block-wise transcode. soundfile 0.14 crashes on huge one-shot buffers,
    so we stream fixed-size frames instead. For Vorbis/MP3 a lower
    compression_level means a higher bitrate (better quality)."""
    with sf.SoundFile(str(src)) as fin:
        with sf.SoundFile(str(dest), "w", samplerate=fin.samplerate,
                          channels=fin.channels, format=fmt, subtype=subtype,
                          compression_level=quality) as fout:
            while True:
                block = fin.read(65536, dtype="float32")
                if len(block) == 0:
                    break
                fout.write(block)


def encode(src, dest_base, stereo=False, quality=0.4):
    """Encode wav -> ogg (and mp3 when possible). Returns list of written files."""
    written = []
    dest_base.parent.mkdir(parents=True, exist_ok=True)
    if sf is not None:
        try:
            _transcode(src, dest_base.with_suffix(".ogg"), "OGG", "VORBIS", quality)
            written.append(dest_base.with_suffix(".ogg"))
        except Exception as e:
            print(f"  ! ogg failed: {e}")
        try:
            _transcode(src, dest_base.with_suffix(".mp3"), "MP3", "MPEG_LAYER_III", quality)
            written.append(dest_base.with_suffix(".mp3"))
        except Exception:
            pass
    if not written:
        # last-resort: keep wav next to the audio tree
        wav_dest = dest_base.with_suffix(".wav")
        wav_dest.write_bytes(src.read_bytes())
        written.append(wav_dest)
    return written


def report(name, x, path, is_music=False):
    x = to_stereo(x) if is_music else mono(x)
    dur = x.shape[-1] / SR
    p = peak(x)
    r = rms(x)
    lufs = measure_lufs(x) if is_music else None
    size = path.stat().st_size if path.exists() else 0
    extra = f"  {lufs:6.2f} LUFS" if lufs is not None else ""
    print(f"  {name:<14} {dur:5.2f}s  peak {20*math.log10(p+1e-12):6.2f} dBFS  "
          f"rms {20*math.log10(r+1e-12):6.2f} dBFS{extra}  {size/1024:7.1f} KB")
    return {
        "name": name,
        "duration": round(dur, 3),
        "peakDb": round(20 * math.log10(p + 1e-12), 2),
        "rmsDb": round(20 * math.log10(r + 1e-12), 2),
        "lufs": round(lufs, 2) if lufs is not None else None,
        "bytes": int(size),
    }


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("-")]
    only = args[0] if args else "all"
    picked = args[1:] if len(args) > 1 else []

    TMP.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)

    made = []
    meta = {
        "sampleRate": SR,
        "channels": {"sfx": 1, "music": 2, "ambient": 2},
        "sfx": [], "music": [], "ambient": [],
    }
    if only in ("all", "sfx"):
        print("SFX:")
        for name, fn, target in SFX:
            if picked and name not in picked:
                continue
            x = fn()
            x = master_sfx(x, rms_db=target)
            wav = TMP / f"{name}.wav"
            write_wav(wav, x)
            files = encode(wav, OUT / "sfx" / name, stereo=False, quality=0.5)
            infos = []
            for f in files:
                infos.append(report(name, x, f, is_music=False))
                made.append(f)
            if infos:
                info = infos[0]
                info["file"] = f"sfx/{name}.ogg" if files[0].suffix == ".ogg" else f"sfx/{files[0].name}"
                info["formats"] = {f.suffix.lstrip("."): int(f.stat().st_size) for f in files}
                meta["sfx"].append(info)

    if only in ("all", "music"):
        print("MUSIC:")
        for name, fn, target in [("music_menu", make_menu, -17.5),
                                 ("music_battle", make_battle, -17.5)]:
            if picked and name not in picked:
                continue
            x, length = fn()
            x = wrap_loop(x, length, tail=2.8)
            x = master_music(x, lufs_target=target)
            wav = TMP / f"{name}.wav"
            write_wav(wav, x)
            files = encode(wav, OUT / "music" / name, stereo=True, quality=0.34)
            infos = []
            for f in files:
                infos.append(report(name, x, f, is_music=True))
                made.append(f)
            if infos:
                info = infos[0]
                info["file"] = f"music/{name}.ogg" if files[0].suffix == ".ogg" else f"music/{files[0].name}"
                info["formats"] = {f.suffix.lstrip("."): int(f.stat().st_size) for f in files}
                meta["music"].append(info)

    if only in ("all", "music", "ambient"):
        print("AMBIENT:")
        name = "ambient_day"
        if not picked or name in picked or only == "ambient":
            x, length = make_ambient_day()
            x = wrap_loop(x, length, tail=2.5)
            x = master_music(x, lufs_target=-26.0)
            wav = TMP / f"{name}.wav"
            write_wav(wav, x)
            files = encode(wav, OUT / "ambient" / name, stereo=True, quality=0.35)
            infos = []
            for f in files:
                infos.append(report(name, x, f, is_music=True))
                made.append(f)
            if infos:
                info = infos[0]
                info["file"] = f"ambient/{name}.ogg" if files[0].suffix == ".ogg" else f"ambient/{files[0].name}"
                info["formats"] = {f.suffix.lstrip("."): int(f.stat().st_size) for f in files}
                meta["ambient"].append(info)

    if only == "all" and not picked:
        meta["totalBytes"] = sum(
            f.stat().st_size for f in OUT.rglob("*") if f.is_file() and f.suffix in (".ogg", ".mp3", ".wav")
        )
        with open(OUT / "index.json", "w", encoding="utf-8") as fh:
            json.dump(meta, fh, ensure_ascii=False, indent=2)
        print(f"  index.json written")

    print(f"\nDone: {len(made)} file(s) -> {OUT}")
    if sf is None:
        print("NOTE: soundfile is unavailable; WAV files were kept. Install numpy/scipy/soundfile "
              "or ffmpeg to get OGG/MP3.")


if __name__ == "__main__":
    main()

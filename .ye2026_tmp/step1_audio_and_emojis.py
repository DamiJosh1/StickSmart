import math, os, random, struct, wave

# 1) Extract official full-color Noto Color Emoji PNGs
def extract_emojis(ttf_path, codepoints, out_dir):
    data = open(ttf_path, 'rb').read()
    num_tables = struct.unpack_from('>H', data, 4)[0]
    tables = {}
    for i in range(num_tables):
        tag, _, offset, length = struct.unpack_from('>4sIII', data, 12 + i * 16)
        tables[tag.decode('ascii')] = (offset, length)
    cmap_off, _ = tables['cmap']
    num_sub = struct.unpack_from('>H', data, cmap_off + 2)[0]
    cp_to_gid = {}
    for i in range(num_sub):
        plat, enc, sub_off = struct.unpack_from('>HHI', data, cmap_off + 4 + i * 8)
        off = cmap_off + sub_off
        if struct.unpack_from('>H', data, off)[0] == 12:
            num_groups = struct.unpack_from('>I', data, off + 12)[0]
            for g in range(num_groups):
                start, end, start_gid = struct.unpack_from('>III', data, off + 16 + g * 12)
                for cp in codepoints:
                    if start <= cp <= end:
                        cp_to_gid[cp] = start_gid + (cp - start)
            break
    cblc_off, _ = tables['CBLC']
    cbdt_off, _ = tables['CBDT']
    idx_arr_off, _, num_idx_sub, _ = struct.unpack_from('>IIII', data, cblc_off + 8)
    target_gids = set(cp_to_gid.values())
    gid_to_png = {}
    for i in range(num_idx_sub):
        first_g, last_g, add_off = struct.unpack_from('>HHI', data, cblc_off + idx_arr_off + i * 8)
        sub_off = cblc_off + idx_arr_off + add_off
        idx_fmt, img_fmt, img_data_off = struct.unpack_from('>HHI', data, sub_off)
        if idx_fmt == 1:
            for k in range(last_g - first_g + 1):
                gid = first_g + k
                if gid not in target_gids:
                    continue
                s0, s1 = struct.unpack_from('>II', data, sub_off + 8 + k * 4)
                if s1 <= s0:
                    continue
                pos = cbdt_off + img_data_off + s0
                hdr = 5 if img_fmt == 17 else 8 if img_fmt == 18 else 0
                ln = struct.unpack_from('>I', data, pos + hdr)[0]
                gid_to_png[gid] = data[pos + hdr + 4 : pos + hdr + 4 + ln]
        elif idx_fmt == 2:
            img_size = struct.unpack_from('>I', data, sub_off + 8)[0]
            for gid in range(first_g, last_g + 1):
                if gid not in target_gids:
                    continue
                pos = cbdt_off + img_data_off + (gid - first_g) * img_size
                hdr = 5 if img_fmt == 17 else 8
                ln = struct.unpack_from('>I', data, pos + hdr)[0]
                gid_to_png[gid] = data[pos + hdr + 4 : pos + hdr + 4 + ln]
    for cp in codepoints:
        p = os.path.join(out_dir, f'emoji_{cp:x}.png')
        open(p, 'wb').write(gid_to_png[cp_to_gid[cp]])
        print(f'EMOJI OK {chr(cp)} -> {p}')

extract_emojis('/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf', [0x1F942, 0x1F60D, 0x1F389, 0x1F483, 0x1F973], '.ye2026_tmp/emojis')

# 2) Emotional felt piano + warm strings stereo instrumental (75.0s, 44.1kHz)
SR = 44100
DUR = 75.0
N = int(SR * DUR)
L = [0.0] * N
R = [0.0] * N

def m2hz(m): return 440.0 * (2.0 ** ((m - 69) / 12.0))

def piano(start_s, midi, dur_s, vel=0.22, pan=0.0):
    f = m2hz(midi)
    i0 = int(start_s * SR)
    ln = int(min(dur_s + 2.0, DUR - start_s) * SR)
    if i0 >= N or ln <= 0: return
    lg = math.sqrt(0.5 * (1.0 - pan))
    rg = math.sqrt(0.5 * (1.0 + pan))
    db = 1.6 + max(0.0, (72 - midi) * 0.045)
    tw = 2.0 * math.pi * f
    for k in range(ln):
        t = k / SR
        env = (t / 0.006) if t < 0.006 else math.exp(-(t - 0.006) / db)
        if t > dur_s: env *= math.exp(-(t - dur_s) / 0.48)
        w = tw * t
        s = math.sin(w) + 0.32 * math.exp(-t * 1.4) * math.sin(2.0 * w * 1.0003) + 0.12 * math.exp(-t * 2.7) * math.sin(3.0 * w * 1.0008)
        if t < 0.032: s += 0.06 * math.exp(-t / 0.008) * math.sin(w * 2.0)
        v = s * env * vel * 0.42
        idx = i0 + k
        L[idx] += v * lg
        R[idx] += v * rg

def strings(start_s, notes, dur_s, peak=0.065, att=1.5, rel=2.1):
    i0 = int(start_s * SR)
    ln = int(min(dur_s + rel, DUR - start_s) * SR)
    if i0 >= N or ln <= 0: return
    voices = []
    for idx_n, m in enumerate(notes):
        f = m2hz(m)
        pan = -0.5 + (idx_n / max(1, len(notes) - 1)) * 1.0
        lg = math.sqrt(0.5 * (1.0 - pan))
        rg = math.sqrt(0.5 * (1.0 + pan))
        voices.append((2.0 * math.pi * f * 0.9985, lg, rg, idx_n * 0.7))
        voices.append((2.0 * math.pi * f * 1.0016, rg, lg, idx_n * 1.3 + 0.5))
    inv = 1.55 * peak / len(voices)
    for k in range(ln):
        t = k / SR
        if t < att: env = 0.5 - 0.5 * math.cos(math.pi * t / att)
        elif t < dur_s: env = 1.0
        else:
            rt = (t - dur_s) / rel
            if rt >= 1.0: break
            env = 0.5 + 0.5 * math.cos(math.pi * rt)
        vib = 1.0 + 0.002 * math.sin(2.0 * math.pi * 4.8 * t)
        sl = sr = 0.0
        for tw, lg, rg, ph in voices:
            w = tw * vib * t + ph
            sig = 0.72 * math.sin(w) + 0.27 * math.sin(2.0 * w) + 0.11 * math.sin(3.0 * w)
            sl += sig * lg
            sr += sig * rg
        idx = i0 + k
        a = env * inv
        L[idx] += sl * a
        R[idx] += sr * a

def chime(start_s, midi, vel=0.04, pan=0.0):
    tw = 2.0 * math.pi * m2hz(midi)
    i0 = int(start_s * SR)
    ln = int(min(3.2, DUR - start_s) * SR)
    lg = math.sqrt(0.5 * (1.0 - pan))
    rg = math.sqrt(0.5 * (1.0 + pan))
    for k in range(ln):
        t = k / SR
        env = min(1.0, t / 0.015) * math.exp(-t / 1.3)
        s = (math.sin(tw * t) + 0.22 * math.sin(tw * 2.76 * t) * math.exp(-t * 2.5)) * env * vel
        L[i0 + k] += s * lg
        R[i0 + k] += s * rg

def swell(center_s, span_s=1.8, amp=0.03):
    rng = random.Random(int(center_s * 100))
    i0 = int(max(0.0, center_s - span_s * 0.55) * SR)
    i1 = int(min(DUR, center_s + span_s * 0.45) * SR)
    tot = i1 - i0
    lp1 = lp2 = 0.0
    for k in range(tot):
        u = k / tot
        env = math.sin(math.pi * u) ** 2.1
        lp1 += 0.025 * (rng.uniform(-1.0, 1.0) - lp1)
        lp2 += 0.045 * (lp1 - lp2)
        v = lp2 * env * amp * 4.0
        L[i0 + k] += v * (1.0 - max(0.0, -0.3 + 0.6 * u))
        R[i0 + k] += v * (1.0 + min(0.0, -0.3 + 0.6 * u))

chords = [
    (0.4, 5.4, 38, [50,57,62,66], [57,62,66,69,74], 0.19, 0.042),
    (5.8, 5.4, 45, [52,57,61,64], [57,61,64,69], 0.21, 0.052),
    (11.2, 4.2, 47, [50,54,59,62], [59,62,66,69,74], 0.20, 0.058),
    (15.4, 4.2, 43, [50,55,59,62], [55,59,62,66,71], 0.20, 0.062),
    (19.6, 4.2, 38, [50,54,57,62], [57,62,66,69], 0.21, 0.065),
    (23.8, 4.0, 40, [52,55,59,62], [59,62,66,67,71], 0.22, 0.078),
    (27.8, 4.0, 45, [52,57,61,64], [57,61,64,69,73], 0.22, 0.082),
    (31.8, 4.7, 47, [50,54,59,66], [59,62,66,69,74,78], 0.24, 0.095),
    (36.5, 4.7, 43, [50,55,59,62,66], [55,59,62,66,71,74], 0.23, 0.092),
    (41.2, 5.0, 38, [50,54,57,64], [57,62,64,69], 0.17, 0.056),
    (46.2, 5.0, 42, [49,54,57,61], [57,61,64,69], 0.18, 0.060),
    (51.2, 3.1, 43, [50,55,59,62,66], [59,62,66,71,74], 0.24, 0.095),
    (54.3, 3.1, 45, [52,57,61,64,69], [61,64,69,73,76], 0.25, 0.105),
    (57.4, 3.5, 47, [50,54,59,62,66], [62,66,69,74,78], 0.26, 0.118),
    (60.9, 3.5, 43, [50,55,59,62,67], [62,67,71,74,79], 0.27, 0.125),
    (64.4, 3.6, 38, [50,54,57,62,66], [62,66,69,74,78,81], 0.30, 0.145),
    (68.0, 2.4, 45, [52,57,61,64,69], [64,69,73,76], 0.26, 0.130),
    (70.4, 4.6, 38, [50,54,57,62,69], [62,66,69,74], 0.23, 0.088),
]
for start, dur, bass, pad, arp, vel, pa in chords:
    piano(start, bass, dur + 0.5, vel * 0.95, -0.18)
    if start >= 23.8: piano(start, bass - 12, dur + 0.8, vel * 0.65, -0.12)
    strings(start, pad, dur, peak=pa, att=min(1.5, dur * 0.35), rel=min(2.2, max(1.0, 74.2 - (start + dur))))
    step = dur / (len(arp) + 0.35)
    for j, note in enumerate(arp):
        piano(start + 0.22 + j * step, note, max(1.4, dur - j * step * 0.6), vel * (0.85 + 0.04 * j), -0.25 + (j / max(1, len(arp) - 1)) * 0.5)

melody = [
    (2.6,78,2.2,0.19),(4.9,76,1.4,0.17),(6.4,73,2.6,0.19),(9.3,74,1.8,0.17),
    (12.2,74,1.6,0.18),(13.9,76,1.4,0.19),(15.8,78,2.4,0.20),(18.4,76,1.3,0.17),(20.1,74,2.6,0.20),
    (24.5,79,1.9,0.22),(26.6,78,1.3,0.20),(28.3,76,2.5,0.22),
    (32.5,78,1.9,0.23),(34.6,81,1.8,0.24),(37.0,79,2.0,0.22),(39.3,76,1.8,0.20),
    (42.2,74,2.6,0.17),(45.2,73,1.6,0.16),(47.2,74,2.6,0.17),
    (51.8,79,1.4,0.23),(53.3,81,1.4,0.24),(54.8,83,2.2,0.25),
    (58.0,81,1.5,0.25),(59.7,78,1.5,0.24),(61.4,79,2.2,0.25),
    (64.6,86,2.4,0.28),(67.2,85,1.3,0.25),(68.6,81,1.6,0.24),(70.6,74,3.8,0.24),
]
for tm, nm, dm, vm in melody: piano(tm, nm, dm, vm, 0.14)
for ts, cn in zip([11.1,23.7,31.7,41.1,51.1,57.3,64.3], [74,78,81,76,83,86,86]):
    swell(ts, 1.9, 0.028)
    chime(ts + 0.08, cn, 0.036, 0.18 if cn % 2 else -0.18)
chime(4.7, 81, 0.032, 0.1)
chime(66.5, 81, 0.038, -0.2)
chime(66.9, 86, 0.040, 0.22)
chime(69.2, 90, 0.034, 0.0)

RL, RR = L[:], R[:]
for d, g in [(int(0.113*SR), 0.24), (int(0.197*SR), 0.16), (int(0.311*SR), 0.10)]:
    for i in range(d, N): RL[i] += R[i - d] * g
for d, g in [(int(0.131*SR), 0.24), (int(0.223*SR), 0.16), (int(0.347*SR), 0.10)]:
    for i in range(d, N): RR[i] += L[i - d] * g

lpl = lpr = 0.0
peak = 0.001
for i in range(N):
    lpl += 0.34 * (RL[i] - lpl)
    lpr += 0.34 * (RR[i] - lpr)
    t = i / SR
    fade = t / 1.2 if t < 1.2 else (max(0.0, (DUR - t) / 2.8) if t > DUR - 2.8 else 1.0)
    RL[i] = math.tanh(lpl * 1.15) * fade
    RR[i] = math.tanh(lpr * 1.15) * fade
    p = max(abs(RL[i]), abs(RR[i]))
    if p > peak: peak = p

norm = 0.86 / peak
with wave.open('.ye2026_tmp/score.wav', 'wb') as wf:
    wf.setnchannels(2); wf.setsampwidth(2); wf.setframerate(SR)
    buf = bytearray()
    for i in range(N):
        buf += struct.pack('<hh', max(-32767, min(32767, int(RL[i] * norm * 32767))), max(-32767, min(32767, int(RR[i] * norm * 32767))))
    wf.writeframes(buf)
print(f'SCORE OK (75.0s, peak={peak:.3f})')

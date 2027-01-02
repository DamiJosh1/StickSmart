import os, random, struct, subprocess

OUT = '.ye2026_tmp/assets'
EMOJI_DIR = '.ye2026_tmp/emojis'
os.makedirs(OUT, exist_ok=True)
os.makedirs(EMOJI_DIR, exist_ok=True)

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

extract_emojis('/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf', [0x1F942, 0x1F60D, 0x1F389, 0x1F483, 0x1F973], EMOJI_DIR)
print('EMOJIS OK')

F_SR = '/usr/share/fonts/truetype/noto/NotoSerifDisplay-Regular.ttf'
F_SB = '/usr/share/fonts/truetype/noto/NotoSerifDisplay-Bold.ttf'
F_SI = '/usr/share/fonts/truetype/noto/NotoSerifDisplay-Italic.ttf'
F_SS = '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf'
W, H, MAX_W = 1080, 1920, 888

def run(c): subprocess.run(c, check=True)

def make_bg(name, base, glow, gxy, hair, mode='dark'):
    BW, BH = 1120, 1990
    gx, gy = int(gxy[0]*BW/W), int(gxy[1]*BH/H)
    cmd = [
        'convert', '-size', f'{BW}x{BH}', f'xc:{base}',
        '(', '-size', f'{BW}x{BH}', f'radial-gradient:{glow}-transparent', '-resize', '140%x110%!', ')',
        '-gravity', 'center', '-geometry', f'+{gx-BW//2}+{gy-BH//2}',
        '-compose', 'screen' if mode == 'dark' else 'multiply', '-composite', '-compose', 'over',
    ]
    if mode == 'light':
        cmd += [
            '(', '-size', f'{BW}x{BH}', 'xc:#808080', '+noise', 'Gaussian', '-colorspace', 'gray', '-level', '38%,62%', ')',
            '-compose', 'softlight', '-define', 'compose:args=11', '-composite', '-compose', 'over',
            '(', '-size', f'{BW}x{BH}', 'radial-gradient:transparent-rgba(58,42,28,0.16)', ')', '-composite',
        ]
    else:
        cmd += [
            '(', '-size', f'{BW}x{BH}', 'xc:#808080', '+noise', 'Gaussian', '-colorspace', 'gray', ')',
            '-compose', 'softlight', '-define', 'compose:args=9', '-composite', '-compose', 'over',
            '(', '-size', f'{BW}x{BH}', 'radial-gradient:transparent-rgba(0,0,0,0.46)', ')', '-composite',
        ]
    cmd += [
        '-fill', 'none', '-stroke', hair, '-strokewidth', '1.4',
        '-draw', f'line 124,158 {BW-124},158',
        '-draw', f'line 124,{BH-158} {BW-124},{BH-158}',
        '-fill', hair, '-stroke', 'none',
        '-draw', f'circle {BW//2},158 {BW//2+4},158',
        '-draw', f'circle {BW//2},{BH-158} {BW//2+4},{BH-158}',
        os.path.join(OUT, f'{name}.png'),
    ]
    run(cmd)

def make_dust(name, count, seed):
    rng = random.Random(seed)
    draws = []
    for _ in range(count):
        x, y = rng.randint(40, W-40), rng.randint(40, 2360)
        r = rng.choice([1.6, 2.4, 3.2, 4.4, 6.0])
        a = rng.uniform(0.16, 0.44)
        draws += ['-fill', f'rgba(229,201,139,{a:.2f})', '-draw', f'circle {x},{y} {x+r:.1f},{y}']
    run(['convert', '-size', f'{W}x2400', 'xc:transparent', *draws, '-blur', '0x1.2', os.path.join(OUT, f'{name}.png')])

def line(name, segs, fs, lh=None):
    parts, temps = [], []
    for i, seg in enumerate(segs):
        tf = os.path.join(OUT, f'__{name}_{i}.png')
        if seg[0] == 'text':
            _, txt, fp, col, sm, kern = seg
            cmd = ['convert', '-background', 'transparent', '-fill', col, '-font', fp, '-pointsize', str(int(round(fs*sm))), '-kerning', str(kern), f'label:{txt}']
            if not (txt.startswith(' ') or txt.endswith(' ')):
                cmd += ['-trim', '+repage', '-bordercolor', 'transparent', '-border', '10x14']
            run(cmd + [tf])
        else:
            _, hx, sm = seg
            run(['convert', os.path.join(EMOJI_DIR, f'emoji_{hx}.png'), '-resize', f'x{int(round(fs*sm*1.08))}', '-bordercolor', 'transparent', '-border', '4x0', tf])
        parts.append(tf); temps.append(tf)
    if len(parts) == 1:
        merged = parts[0]
    else:
        merged = os.path.join(OUT, f'__{name}_m.png')
        run(['convert', '-background', 'transparent', *parts, '-gravity', 'center', '+append', merged])
        temps.append(merged)
    mw, mh = [int(x) for x in subprocess.check_output(['identify', '-format', '%w %h', merged], text=True).strip().split()]
    out_h = lh or max(60, mh + 24)
    tw = min(MAX_W, mw)
    run(['convert', '-size', f'{W}x{out_h}', 'xc:transparent', '(', merged, '-resize', f'{tw}x', ')', '-gravity', 'Center', '-composite', os.path.join(OUT, f'{name}.png')])
    for t in temps:
        if os.path.exists(t): os.remove(t)

make_bg('bg_s1', '#0D0A08', 'rgba(186,146,80,0.34)', (540, 910), 'rgba(206,172,110,0.36)', 'dark')
make_bg('bg_s2', '#F6F0E6', 'rgba(220,198,162,0.52)', (540, 820), 'rgba(154,122,72,0.38)', 'light')
make_bg('bg_s3a', '#15100C', 'rgba(188,144,78,0.30)', (540, 940), 'rgba(210,176,112,0.35)', 'dark')
make_bg('bg_s3b', '#EFE6D8', 'rgba(214,186,142,0.48)', (540, 960), 'rgba(148,116,66,0.40)', 'light')
make_bg('bg_s4', '#F8F3EB', 'rgba(232,216,188,0.46)', (420, 740), 'rgba(162,130,80,0.32)', 'light')
make_bg('bg_s5a', '#F8EFE0', 'rgba(216,180,108,0.44)', (540, 860), 'rgba(176,138,72,0.48)', 'light')
make_bg('bg_s5b', '#FBF4E6', 'rgba(226,188,112,0.50)', (540, 900), 'rgba(180,140,70,0.50)', 'light')
make_bg('bg_s6', '#0E0B08', 'rgba(212,170,92,0.44)', (540, 960), 'rgba(222,188,116,0.46)', 'dark')
run(['convert', '-size', '220x4', 'xc:transparent', '-fill', '#C8A86B', '-draw', 'rectangle 0,1 220,2', os.path.join(OUT, 'orn_h.png')])
run(['convert', '-size', '140x4', 'xc:transparent', '-fill', '#9A7842', '-draw', 'rectangle 0,1 140,2', os.path.join(OUT, 'orn_hd.png')])
run(['convert', '-size', '900x420', 'radial-gradient:rgba(214,174,98,0.28)-transparent', os.path.join(OUT, 'halo.png')])
make_dust('dust_s', 34, 11)
make_dust('dust_f', 74, 29)

IVORY, GOLD, GOLD_S = '#F5EDE0', '#DFC081', '#C9A769'
INK, BROWN, GOLD_I, MUTED = '#1D1712', '#6E5236', '#8C6830', '#4E3D2E'

# EXACT TEXT — ZERO CHANGES
line('s1_l1', [('text', 'No end of the Year recap,', F_SS, IVORY, 1.0, 2.0)], 40, 88)
line('s1_l2', [('text', 'I just know', F_SI, '#E5DAC8', 1.0, 1.0)], 56, 102)
line('s1_l3', [('text', 'God was good.', F_SB, GOLD, 1.0, 0.5)], 104, 156)
line('s1_l4', [('text', '2026 !!!', F_SB, IVORY, 1.0, 5.0)], 118, 172)

line('s2_l1', [('text', 'Was a Year with a', F_SR, INK, 1.0, 0.5)], 54, 92)
line('s2_l2', [('text', 'lot lot lot', F_SB, GOLD_I, 1.12, 0.5), ('text', ' of experience', F_SR, INK, 1.0, 0.4)], 54, 100)
line('s2_l3', [('text', 'which I’m ', F_SR, INK, 1.0, 0.4), ('text', 'grateful for,', F_SI, BROWN, 1.08, 0.4)], 56, 100)
line('s2_l4', [('text', 'through the lessons,', F_SS, MUTED, 1.0, 1.5)], 44, 88)
line('s2_l5', [('text', 'unexpected experience,', F_SI, INK, 1.0, 0.4)], 56, 96)
line('s2_l6', [('text', 'and new experiences', F_SB, GOLD_I, 1.0, 0.4)], 58, 100)
line('s2_l7', [('text', 'that I can never imagine.', F_SR, MUTED, 1.0, 0.5)], 50, 92)

line('s3a_l1', [('text', 'A big shout out', F_SB, GOLD, 1.0, 1.0)], 80, 126)
line('s3a_l2', [('text', 'to everyone who', F_SS, '#DDD0BC', 1.0, 2.0)], 44, 86)
line('s3a_l3', [('text', 'supported and Impacted,', F_SI, IVORY, 1.0, 0.5)], 58, 104)
line('s3a_l4', [('text', 'disciplined, advice,', F_SR, GOLD, 1.0, 0.6)], 64, 108)
line('s3a_l5', [('text', 'and educated me', F_SR, IVORY, 1.0, 0.5)], 56, 98)
line('s3a_l6', [('text', 'this year.', F_SI, GOLD_S, 1.0, 1.2)], 62, 108)

line('s3b_l1', [('text', 'To everyone who referred me,', F_SR, INK, 1.0, 0.4)], 48, 86)
line('s3b_l2', [('text', 'share business ideas with me,', F_SR, MUTED, 1.0, 0.4)], 48, 86)
line('s3b_l3', [('text', 'Mentor me,', F_SB, GOLD_I, 1.0, 0.8)], 68, 106)
line('s3b_l4', [('text', 'recommended my services,', F_SR, INK, 1.0, 0.4)], 48, 86)
line('s3b_l5', [('text', 'encouraged me,', F_SI, BROWN, 1.0, 0.6)], 58, 96)
line('s3b_l6', [('text', 'showed me love,', F_SI, GOLD_I, 1.0, 0.8)], 64, 104)
line('s3b_l7', [('text', 'Supported me', F_SB, INK, 1.0, 0.8)], 62, 100)
line('s3b_l8', [('text', 'throughout the year.', F_SS, MUTED, 1.0, 2.0)], 40, 84)

line('s4_l1', [('text', 'Every support,', F_SB, INK, 1.0, 0.6)], 82, 126)
line('s4_l2', [('text', 'no matter how little', F_SS, MUTED, 1.0, 1.8)], 42, 86)
line('s4_l3', [('text', 'meant a lot to me', F_SI, GOLD_I, 1.0, 0.5)], 68, 112)
line('s4_l4', [('text', 'it always has,', F_SR, INK, 1.0, 0.5)], 54, 98)
line('s4_l5', [('text', 'and I don’t take any', F_SR, MUTED, 1.0, 0.4)], 50, 90)
line('s4_l6', [('text', 'of it for granted(even if', F_SR, MUTED, 1.0, 0.4)], 50, 90)
line('s4_l7', [('text', "I didn't show it).", F_SI, BROWN, 1.0, 0.6)], 56, 100)

line('s5a_l1', [('text', 'May God bless you,', F_SB, INK, 1.0, 0.6)], 74, 118)
line('s5a_l2', [('text', 'replenish your pockets', F_SR, BROWN, 1.0, 0.4)], 56, 98)
line('s5a_l3', [('text', 'and reward your kindness', F_SR, INK, 1.0, 0.4)], 52, 96)
line('s5a_l4', [('text', 'every single day.', F_SI, GOLD_I, 1.0, 0.8)], 66, 114)

line('s5b_l1', [('text', "Here's to greater things", F_SB, INK, 1.0, 0.5)], 62, 104)
line('s5b_l2', [('text', 'in the coming year,', F_SS, MUTED, 1.0, 1.6)], 44, 88)
line('s5b_l3', [('text', 'many More Memories', F_SI, GOLD_I, 1.0, 0.5)], 66, 110)
line('s5b_l4', [('text', 'to create and more', F_SR, INK, 1.0, 0.4)], 52, 94)
line('s5b_l5', [('text', 'business ideas ', F_SB, BROWN, 1.0, 0.5), ('emoji', '1f942', 1.08), ('emoji', '1f60d', 1.08)], 58, 124)

line('s6_l1', [('text', 'Thanks for being', F_SR, IVORY, 1.0, 0.8)], 64, 106)
line('s6_l2', [('text', 'part of my', F_SI, '#E2D4BD', 1.0, 0.8)], 58, 98)
line('s6_l3', [('text', '2026', F_SB, GOLD, 1.0, 4.0), ('emoji', '1f60d', 0.90)], 122, 178)
line('s6_l4', [('text', 'Bye 2026', F_SB, IVORY, 1.0, 3.0)], 114, 168)
line('s6_l5', [('emoji', '1f389', 1.0), ('emoji', '1f483', 1.0), ('emoji', '1f973', 1.0), ('text', '.', F_SB, GOLD, 1.15, 0.0)], 92, 142)
print('STAGE A ALL ASSETS OK')

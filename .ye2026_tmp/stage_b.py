import os, sys, subprocess

ASSETS = '.ye2026_tmp/assets'
CLIPS = '.ye2026_tmp/clips'
os.makedirs(CLIPS, exist_ok=True)
W, H, FPS = 1080, 1920, 30

def ey(y, t_in, fd=0.72, slide=28):
    d = max(fd + 0.25, 0.90)
    return f"'{y}+{slide}*pow(1-min(1,max(0,(t-{t_in:.2f})/{d:.2f})),3)'"

def make_scene(sid, bg, dur, lines, dust=None, dspd=20, halo=None, orn=None, zdir='in', fi=False, fo=False):
    out = os.path.join(CLIPS, f'{sid}.mp4')
    # Convert heavy 12MB PNG bg to q95 JPG once for 15x faster decode
    bg_png = os.path.join(ASSETS, f'{bg}.png')
    bg_jpg = os.path.join(ASSETS, f'{bg}.jpg')
    if not os.path.exists(bg_jpg):
        subprocess.run(['convert', bg_png, '-quality', '95', bg_jpg], check=True)
    # Build filtergraph on tiny-decoded jpg + crisp rgba text overlays
    inputs = ['-loop', '1', '-framerate', str(FPS), '-t', f'{dur:.3f}', '-i', bg_jpg]
    fc = []
    if zdir == 'in':
        fc.append(f"[0:v]crop={W}:{H}:'(iw-{W})/2':'(ih-{H})/2-14+28*t/{dur:.3f}',setsar=1,format=yuva420p[b0]")
    else:
        fc.append(f"[0:v]crop={W}:{H}:'(iw-{W})/2':'(ih-{H})/2+14-28*t/{dur:.3f}',setsar=1,format=yuva420p[b0]")
    cur, idx = '[b0]', 1
    if dust:
        inputs += ['-loop', '1', '-framerate', str(FPS), '-t', f'{dur:.3f}', '-i', os.path.join(ASSETS, f'{dust}.png')]
        fc.append(f"[{idx}:v]format=rgba[d{idx}];{cur}[d{idx}]overlay=x=0:y='-mod(t*{dspd},480)':format=auto[vd{idx}]")
        cur = f'[vd{idx}]'; idx += 1
    if halo:
        inputs += ['-loop', '1', '-framerate', str(FPS), '-t', f'{dur:.3f}', '-i', os.path.join(ASSETS, 'halo.png')]
        fc.append(f"[{idx}:v]format=rgba,fade=t=in:st={halo[1]:.2f}:d=1.4:alpha=1[h{idx}];{cur}[h{idx}]overlay=x='(W-w)/2':y={halo[0]}:format=auto[vh{idx}]")
        cur = f'[vh{idx}]'; idx += 1
    if orn:
        inputs += ['-loop', '1', '-framerate', str(FPS), '-t', f'{dur:.3f}', '-i', os.path.join(ASSETS, orn[0])]
        fc.append(f"[{idx}:v]format=rgba,fade=t=in:st={orn[2]:.2f}:d=0.85:alpha=1[o{idx}];{cur}[o{idx}]overlay=x='(W-w)/2':y={orn[1]}:format=auto[vo{idx}]")
        cur = f'[vo{idx}]'; idx += 1
    for li, (fn, y, t_in, sl, fd) in enumerate(lines):
        inputs += ['-loop', '1', '-framerate', str(FPS), '-t', f'{dur:.3f}', '-i', os.path.join(ASSETS, fn)]
        fc.append(f"[{idx}:v]format=rgba,fade=t=in:st={t_in:.2f}:d={fd:.2f}:alpha=1[l{li}];{cur}[l{li}]overlay=x=0:y={ey(y,t_in,fd,sl)}:eval=frame:format=auto[vl{li}]")
        cur = f'[vl{li}]'; idx += 1
    post = []
    if fi: post.append('fade=t=in:st=0:d=1.35')
    if fo: post.append(f'fade=t=out:st={dur-1.6:.2f}:d=1.6')
    post.append('format=yuv420p')
    fc.append(f"{cur}{','.join(post)}[vout]")
    subprocess.run([
        'ffmpeg', '-y', '-hide_banner', '-loglevel', 'error',
        *inputs, '-filter_complex', ';'.join(fc), '-map', '[vout]',
        '-r', str(FPS), '-t', f'{dur:.3f}',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-pix_fmt', 'yuv420p', out,
    ], check=True)
    sz = os.path.getsize(out) // 1024
    print(f'CLIP OK: {sid}.mp4 ({dur:.2f}s, {sz}KB)', flush=True)

SCENES = {
    's1': lambda: make_scene('s1', 'bg_s1', 11.80, [
        ('s1_l1.png', 640, 1.20, 26, 0.90), ('s1_l2.png', 758, 3.10, 24, 0.85),
        ('s1_l3.png', 888, 4.60, 36, 1.05), ('s1_l4.png', 1110, 7.05, 34, 0.95),
    ], dust='dust_s', dspd=16, halo=(765, 4.2), orn=('orn_h.png', 1072, 6.4), zdir='in', fi=True),
    's2': lambda: make_scene('s2', 'bg_s2', 13.60, [
        ('s2_l1.png', 565, 0.85, 24, 0.72), ('s2_l2.png', 675, 2.05, 28, 0.72),
        ('s2_l3.png', 795, 3.55, 26, 0.72), ('s2_l4.png', 920, 5.15, 22, 0.72),
        ('s2_l5.png', 1030, 6.50, 26, 0.72), ('s2_l6.png', 1148, 7.85, 28, 0.72),
        ('s2_l7.png', 1268, 9.15, 24, 0.72),
    ], orn=('orn_hd.png', 515, 0.55), zdir='out'),
    's3a': lambda: make_scene('s3a', 'bg_s3a', 8.90, [
        ('s3a_l1.png', 580, 0.70, 32, 0.72), ('s3a_l2.png', 728, 1.75, 22, 0.72),
        ('s3a_l3.png', 840, 2.70, 26, 0.72), ('s3a_l4.png', 965, 3.90, 28, 0.72),
        ('s3a_l5.png', 1094, 5.10, 26, 0.72), ('s3a_l6.png', 1212, 6.05, 24, 0.72),
    ], dust='dust_s', dspd=18, orn=('orn_h.png', 1352, 6.2), zdir='in'),
    's3b': lambda: make_scene('s3b', 'bg_s3b', 10.30, [
        ('s3b_l1.png', 510, 0.75, 22, 0.72), ('s3b_l2.png', 616, 1.70, 22, 0.72),
        ('s3b_l3.png', 726, 2.75, 28, 0.72), ('s3b_l4.png', 860, 3.85, 22, 0.72),
        ('s3b_l5.png', 970, 4.85, 24, 0.72), ('s3b_l6.png', 1088, 5.85, 26, 0.72),
        ('s3b_l7.png', 1214, 6.85, 28, 0.72), ('s3b_l8.png', 1330, 7.75, 20, 0.72),
    ], orn=('orn_hd.png', 462, 0.45), zdir='out'),
    's4': lambda: make_scene('s4', 'bg_s4', 10.80, [
        ('s4_l1.png', 545, 0.85, 24, 0.95), ('s4_l2.png', 694, 2.05, 20, 0.85),
        ('s4_l3.png', 808, 3.25, 24, 0.95), ('s4_l4.png', 940, 4.55, 20, 0.85),
        ('s4_l5.png', 1086, 5.65, 22, 0.85), ('s4_l6.png', 1188, 6.45, 22, 0.85),
        ('s4_l7.png', 1292, 7.25, 22, 0.90),
    ], orn=('orn_hd.png', 1054, 5.2), zdir='in'),
    's5a': lambda: make_scene('s5a', 'bg_s5a', 7.10, [
        ('s5a_l1.png', 680, 0.65, 26, 0.72), ('s5a_l2.png', 822, 1.75, 24, 0.72),
        ('s5a_l3.png', 942, 2.85, 24, 0.72), ('s5a_l4.png', 1068, 3.95, 26, 0.72),
    ], dust='dust_s', dspd=22, orn=('orn_hd.png', 626, 0.45), zdir='out'),
    's5b': lambda: make_scene('s5b', 'bg_s5b', 7.80, [
        ('s5b_l1.png', 610, 0.65, 26, 0.72), ('s5b_l2.png', 730, 1.55, 22, 0.72),
        ('s5b_l3.png', 854, 2.55, 28, 0.72), ('s5b_l4.png', 986, 3.55, 24, 0.72),
        ('s5b_l5.png', 1102, 4.45, 30, 0.72),
    ], dust='dust_s', dspd=26, orn=('orn_hd.png', 1264, 4.9), zdir='in'),
    's6': lambda: make_scene('s6', 'bg_s6', 10.65, [
        ('s6_l1.png', 560, 0.70, 28, 0.72), ('s6_l2.png', 674, 1.45, 24, 0.72),
        ('s6_l3.png', 782, 2.25, 34, 0.90), ('s6_l4.png', 1036, 4.35, 38, 0.95),
        ('s6_l5.png', 1226, 5.25, 32, 0.85),
    ], dust='dust_f', dspd=30, halo=(765, 2.0), orn=('orn_h.png', 998, 3.9), zdir='out', fo=True),
}
for name in sys.argv[1:]:
    SCENES[name]()

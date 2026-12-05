# Build PWA icons from the approved artwork without redesigning it:
# corners outside the rounded olive square are flood-filled with the olive background (full-bleed),
# then resized. Maskable variant shrinks the symbol into the safe zone.
import sys
from collections import deque
from PIL import Image

src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGB')
W, H = im.size
px = im.load()
olive = px[W // 2, 20]  # background sample inside the square, above the orbit
def far_from_olive(c): return sum(abs(a - b) for a, b in zip(c, olive)) > 30

seen = bytearray(W * H)
q = deque([(0, 0), (W - 1, 0), (0, H - 1), (W - 1, H - 1)])
while q:
    x, y = q.popleft()
    i = y * W + x
    if seen[i]: continue
    seen[i] = 1
    if not far_from_olive(px[x, y]): continue
    px[x, y] = olive
    for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
        if 0 <= nx < W and 0 <= ny < H and not seen[ny * W + nx]: q.append((nx, ny))

# erase the faint anti-aliased ring left at the old rounded edge: grow the filled region a few pixels
filled = {i for i in range(W * H) if seen[i] and px[i % W, i // W] == olive}
for _ in range(6):
    grow = []
    for i in filled:
        x, y = i % W, i // W
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < W and 0 <= ny < H:
                j = ny * W + nx
                if j not in filled and sum(abs(a - b) for a, b in zip(px[nx, ny], olive)) <= 45: grow.append(j)
    for j in grow: px[j % W, j // W] = olive
    filled.update(grow)
full = im
def save(img, size, name): img.resize((size, size), Image.LANCZOS).save(f'{out}/{name}', optimize=True)
for s, n in [(1024, 'icon-1024.png'), (512, 'icon-512.png'), (192, 'icon-192.png'), (180, 'apple-touch-icon.png'), (32, 'favicon-32.png')]:
    save(full, s, n)
# maskable: symbol at 78% inside a full olive canvas (safe zone = central 80% circle)
m = Image.new('RGB', (W, H), olive)
k = 0.78
small = full.resize((int(W * k), int(H * k)), Image.LANCZOS)
m.paste(small, ((W - small.width) // 2, (H - small.height) // 2))
save(m, 512, 'maskable-512.png')
full.resize((48, 48), Image.LANCZOS).save(f'{out}/../favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)])
print('olive', olive, 'corners now', [full.getpixel(p) for p in [(0, 0), (W - 1, H - 1)]])

import argparse, os
import numpy as np
from PIL import Image, ImageDraw

BOX = (186, 186, 838, 838)
D = 652


def crea_cerchio(src):
    img = Image.open(src).convert("RGBA").crop(BOX)
    m = Image.new("L", (D * 4, D * 4), 0)
    ImageDraw.Draw(m).ellipse((0, 0, D * 4 - 1, D * 4 - 1), fill=255)
    m = m.resize((D, D), Image.LANCZOS)
    img.putalpha(m)
    return img


def componi(cerchio, tela, diam, nero):
    bg = (0, 0, 0, 255) if nero else (0, 0, 0, 0)
    c = Image.new("RGBA", (tela, tela), bg)
    r = cerchio.resize((diam, diam), Image.LANCZOS)
    o = (tela - diam) // 2
    c.alpha_composite(r, (o, o))
    return c


def crea_simbolo(src, box, bg=(23, 24, 26)):
    x0, y0, x1, y1 = box
    img = Image.open(src).convert("RGB").crop((x0 - 12, y0 - 12, x1 + 12, y1 + 12))
    pix = np.asarray(img, dtype=np.float32)
    bg_arr = np.array(bg, dtype=np.float32)
    d = np.sum(np.abs(pix - bg_arr), axis=2)
    a = np.clip((d - 24.0) / 70.0, 0.0, 1.0)
    a3 = a[:, :, None]
    c = np.clip((pix - bg_arr * (1.0 - a3)) / np.maximum(a3, 0.004), 0.0, 255.0)
    rgba = np.dstack([c, a * 255.0]).round().astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")


def adatta(simbolo, tela, lato, fondo):
    c = Image.new("RGBA", (tela, tela), fondo)
    w, h = simbolo.size
    scala = lato / max(w, h)
    nw, nh = max(1, round(w * scala)), max(1, round(h * scala))
    r = simbolo.resize((nw, nh), Image.LANCZOS)
    c.alpha_composite(r, ((tela - nw) // 2, (tela - nh) // 2))
    return c


def disco(simbolo, diam, colore):
    m = Image.new("RGBA", (diam * 4, diam * 4), (0, 0, 0, 0))
    ImageDraw.Draw(m).ellipse((0, 0, diam * 4 - 1, diam * 4 - 1), fill=colore)
    c = m.resize((diam, diam), Image.LANCZOS)
    c.alpha_composite(adatta(simbolo, diam, round(diam * 0.66), (0, 0, 0, 0)))
    return c


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sorgente", required=True)
    ap.add_argument("--res", required=True)
    ap.add_argument("--public", required=True)
    ap.add_argument("--prefisso", required=True)
    ap.add_argument("--simbolo")
    ap.add_argument("--sfondo", default="000000")
    a = ap.parse_args()
    out = []

    def salva(img, path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        img.save(path)
        out.append((path, img.size))

    densita = [("mdpi", 1), ("hdpi", 1.5), ("xhdpi", 2), ("xxhdpi", 3), ("xxxhdpi", 4)]
    p = a.prefisso

    if a.simbolo:
        box = tuple(int(v) for v in a.simbolo.split(","))
        if len(box) != 4:
            ap.error("--simbolo richiede x0,y0,x1,y1")
        hx = a.sfondo.lstrip("#")
        if len(hx) != 6:
            ap.error("--sfondo richiede RRGGBB")
        col = (int(hx[0:2], 16), int(hx[2:4], 16), int(hx[4:6], 16), 255)
        trasp = (0, 0, 0, 0)
        sim = crea_simbolo(a.sorgente, box)
        for d, f in densita:
            base = os.path.join(a.res, "mipmap-" + d)
            salva(adatta(sim, round(108 * f), round(58 * f), trasp), os.path.join(base, "ic_launcher_foreground.png"))
            salva(disco(sim, round(48 * f), col), os.path.join(base, "ic_launcher_round.png"))
            salva(adatta(sim, round(48 * f), round(48 * f * 0.66), col), os.path.join(base, "ic_launcher.png"))
        salva(disco(sim, 192, col), os.path.join(a.public, p + "-192.png"))
        salva(disco(sim, 512, col), os.path.join(a.public, p + "-512.png"))
        salva(adatta(sim, 512, 330, col), os.path.join(a.public, p + "-maskable-512.png"))
        salva(adatta(sim, 180, 118, col), os.path.join(a.public, p + "-apple-180.png"))
        _k = 480 / max(sim.size)
        salva(sim.resize((max(1, round(sim.width * _k)), max(1, round(sim.height * _k))), Image.LANCZOS), os.path.join(a.public, "logo-app.png"))
    else:
        cer = crea_cerchio(a.sorgente)
        for d, f in densita:
            base = os.path.join(a.res, "mipmap-" + d)
            salva(componi(cer, round(108 * f), round(66 * f), False), os.path.join(base, "ic_launcher_foreground.png"))
            salva(componi(cer, round(48 * f), round(48 * f), False), os.path.join(base, "ic_launcher_round.png"))
            salva(componi(cer, round(48 * f), round(44 * f), True), os.path.join(base, "ic_launcher.png"))
        salva(componi(cer, 192, 192, False), os.path.join(a.public, p + "-192.png"))
        salva(componi(cer, 512, 512, False), os.path.join(a.public, p + "-512.png"))
        salva(componi(cer, 512, 410, True), os.path.join(a.public, p + "-maskable-512.png"))
        salva(componi(cer, 180, 172, True), os.path.join(a.public, p + "-apple-180.png"))

    for path, s in out:
        print(path, "%dx%d" % s)


main()

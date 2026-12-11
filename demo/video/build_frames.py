from PIL import Image, ImageDraw, ImageFont
import textwrap

W,H = 1080,1920
def font(size, bold=False):
    p = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
    return ImageFont.truetype(p, size)

beats = [
 ("watch samsung for me",
  "Samsung is now being watched for mentions.\n\nIf you want, I can check the current mentions now too.",
  "Brand24: $249/mo, checks every 12 hours.\nno nam3 watches hourly."),
 ("check samsung now",
  "Samsung has 20 mentions right now. Most read neutral, and 2 read positive.\n\nThe strongest one is a TikTok video about the Galaxy S26 Defense Edition going viral.\n\nNo urgent crisis showing yet. Reddit data couldn't be fetched, so that part is incomplete.\n\nReply A if you want a draft for the strongest mention, or I if you want to ignore it.",
  "live TikTok data through Monid.\nthis check cost $0."),
 ("A",
  "That Galaxy S26 Defense Edition mode you showed off really is something. We built it to perform under the toughest conditions, so it's lovely to see it getting out there. Thanks for sharing it with everyone.\n\nReply E to edit, or copy it as-is.",
  "one tap drafts the response.\nyou stay the sender."),
 ("also watch xiaomi, they are our main rival",
  "Xiaomi is now being watched too, as your main rival.\n\nYour digests will include a comparison line so you can keep an eye on how you're doing against them.",
  "it watches your rival too."),
 ("give me the full picture on samsung",
  "Samsung is holding steady overall, but there's one fast-moving negative mention to watch.\n\nThat means the picture is not a broad spike, but there is a specific post that could spread.\n\nIf you want, reply A and I'll draft a reply for the top negative mention.",
  "the full picture, one text away."),
]

def wrap(draw, text, f, maxw):
    lines = []
    for para in text.split("\n"):
        if para == "":
            lines.append("")
            continue
        words = para.split()
        cur = ""
        for w in words:
            t = (cur + " " + w).strip()
            if draw.textlength(t, font=f) <= maxw:
                cur = t
            else:
                lines.append(cur); cur = w
        lines.append(cur)
    return lines

def bubble(draw, text, y, mine):
    f = font(40)
    maxw = 640
    lines = wrap(draw, text, f, maxw)
    lh = 52
    bw = max(draw.textlength(l, font=f) for l in lines) + 56
    bh = len(lines) * lh + 40
    x = W - 60 - bw if mine else 60
    color = (10,132,255) if mine else (58,58,60)
    draw.rounded_rectangle([x,y,x+bw,y+bh], radius=36, fill=color)
    ty = y + 20
    for l in lines:
        draw.text((x+28,ty), l, font=f, fill=(255,255,255))
        ty += lh
    return y + bh + 26

for i in range(5):
    img = Image.new("RGB",(W,H),(0,0,0))
    d = ImageDraw.Draw(img)
    # header
    d.ellipse([W//2-45,60,W//2+45,150], outline=(255,255,255), width=6)
    d.ellipse([W//2-16,92,W//2+16,124], fill=(255,255,255))
    f = font(44, True); t="no nam3"; w=d.textlength(t,font=f)
    d.text((W//2-w/2,170), t, font=f, fill=(255,255,255))
    f2 = font(30); t2="iMessage"; w2=d.textlength(t2,font=f2)
    d.text((W//2-w2/2,225), t2, font=f2, fill=(150,150,150))
    d.line([0,285,W,285], fill=(40,40,40), width=2)
    y = 320
    # show last two exchanges max; fall back to latest only when tall
    start = max(0, i-1)
    probe = ImageDraw.Draw(Image.new("RGB",(W,H)))
    def height_of(j):
        h = 0
        for txt in (beats[j][0], beats[j][1]):
            h += len(wrap(probe, txt, font(40), 640)) * 52 + 66
        return h
    if sum(height_of(j) for j in range(start, i+1)) > 1180:
        start = i
    for j in range(start, i+1):
        y = bubble(d, beats[j][0], y, True)
        y = bubble(d, beats[j][1], y, False)
    # caption
    cap = beats[i][2]
    fc = font(46, True)
    lines = cap.split("\n")
    cy = H - 60 - len(lines)*62
    d.rectangle([0,cy-30,W,H], fill=(0,0,0))
    for l in lines:
        w = d.textlength(l, font=fc)
        d.text((W//2-w/2,cy), l, font=fc, fill=(255,255,255))
        cy += 62
    img.save(f"frame-{i+1}.png")
    print("frame", i+1, "ok")

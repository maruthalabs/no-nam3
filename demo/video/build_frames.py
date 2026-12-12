from PIL import Image, ImageDraw, ImageFont
import textwrap

W,H = 1080,1920
def font(size, bold=False):
    p = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
    return ImageFont.truetype(p, size)

beats = [
 ("hi",
  "Hi, I clean YouTube links into an ad-free watch link, plus the sponsor parts to skip. Send me a link anytime, and I'll trim it for you.",
  "youtube premium: $15.99/mo.\nno nam3 kills the ads for free."),
 ("https://www.youtube.com/watch?v=aircAruvnKk",
  "\"But what is a neural network? | Deep learning chapter 1\" by 3Blue1Brown.\n\nwatch it without ads here:\nhttps://piped.video/watch?v=aircAruvnKk\n\nskip these parts and save 88 seconds:\n0:00-0:04 intro (4s)\n16:27-17:03 like and subscribe ask (36s)\n18:26-18:53 sponsor ad (27s)\n18:53-19:13 outro (20s)",
  "no pre-roll. no mid-roll.\nsponsor reads marked to skip."),
 ("find me videos about skincare",
  "here are 3 ad-free picks for \"skincare\":\n\n1. \"The Most Science-Backed Skincare Routine | Dr. Danny Guo\" by Dr. Danny Guo\nno marked skips inside\n\n2. \"Dermatologist Reveals His ENTIRE Skincare Routine\" by Doctorly\n1 skips inside, saves 107s\n\n3. \"My Evidence-Based Skincare Routine\" by Ali Abdaal\nno marked skips inside",
  "search a topic.\nevery pick arrives cleaned."),
 ("what does premium cost?",
  "YouTube Premium is $15.99 a month, or $159.99 a year.\n\nIt adds ad-free videos, background play, downloads, and YouTube Music Premium.\n\nIf you only want the ad-free part, I replace that for free. I don't replace downloads or Music.",
  "if ads are why you pay,\nthat is $191.88 a year back."),
 ("show my list",
  "Your cleaned list, 1 video, 88 seconds of ads and promos skipped so far:\n\n1. \"But what is a neural network? | Deep learning chapter 1\", 88s saved",
  "every clean counts\nthe seconds you saved."),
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

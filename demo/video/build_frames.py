from PIL import Image, ImageDraw, ImageFont
import textwrap

W,H = 1080,1920
def font(size, bold=False):
    p = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
    return ImageFont.truetype(p, size)

beats = [
 ("hi",
  "hi, glad you found your way here, i'm no nam3, i kill youtube ads for non-premium viewers, so a video plays clean and the sponsor parts inside it get marked to skip\n\nwhenever you're ready, paste any youtube link and i'll clean it, name a topic and i'll find cleaned picks, or ask what premium costs and i'll show the math, any door is easy",
  "youtube premium: $15.99/mo.\nno nam3 kills the sponsor reads for free."),
 ("https://www.youtube.com/watch?v=aircAruvnKk",
  "\"but what is a neural network? | deep learning chapter 1\" by 3blue1brown\n\nwatch here (my own player page, answered just now):\nhttps://marutha.is-a.dev/watch?v=aircAruvnKk\n\nwhen the player runs, it seeks past the marked sponsor parts below. youtube may still place its own ads inside its player on some videos.\n\nskip map (sponsorblock community database): 4 marked parts, 87s of marked time\n0:00-0:04 intro (4s)\n16:27-17:03 like and subscribe ask (36s)\n18:26-18:53 sponsor ad (27s)\n18:53-19:13 outro (20s)\n\nbefore you tap, the room (top comments by likes): \"when your brain is smarter than you\"",
  "no third-party sites.\nsponsor reads auto-skip."),
 ("find me videos about skincare",
  "3 picks for \"skincare\", each cleaned (watch page answered, skip map checked):\n\n1. \"my morning skincare routine for the glowiest skin of my life\"\nby dr. sam ellis\nhttps://marutha.is-a.dev/watch?v=o5nYrcNxrWE\nno marked skips inside yet\n\n2. \"aging gracefully: what 5 years have taught us about our skincare\"\nby doctorly\nhttps://marutha.is-a.dev/watch?v=swRj-loQulg\n1 marked parts inside, 151s of marked time\n\n3. \"when to save & when to splurge on skincare\"\nby doctorly\nhttps://marutha.is-a.dev/watch?v=IExPQ_pzK-8\n1 marked parts inside, 114s of marked time",
  "search a topic.\nevery pick arrives cleaned."),
 ("what does premium cost?",
  "youtube premium us prices, checked 2026-12-12: $15.99 a month, or $159.99 a year.\n\nthat buys: ad-free videos, background play, downloads, youtube music premium.\n\ni replace the ad part for free: my own watch page auto-skips every marked sponsor read. youtube can still place its own ads inside its player on some videos; premium removes those too.\n\ni do not replace downloads or youtube music.\n\npaying monthly only to dodge ads? that is $15.99 x 12 = $191.88 a year.",
  "if ads are your only reason,\nthat is up to $191.88 a year back."),
 ("show my list",
  "your cleaned list: 6 videos, 183s of marked time skipped so far\n\n1. \"restocking my routine\" (96s saved)\n2. \"my morning skincare routine\" (0s saved)\n3. \"all samsung galaxy: hard reset\" (0s saved)\n4. \"but what is a neural network?\" (87s saved)",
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

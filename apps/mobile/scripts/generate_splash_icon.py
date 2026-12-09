from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

target = Path(__file__).resolve().parents[1] / 'assets' / 'splash-icon.png'
target.parent.mkdir(parents=True, exist_ok=True)
image = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
draw = ImageDraw.Draw(image)
draw.rounded_rectangle((312, 312, 712, 712), radius=108, fill='#FBBF24')
font_path = next(path for path in (
    Path('C:/Windows/Fonts/arialbd.ttf'),
    Path('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'),
    Path('/System/Library/Fonts/Supplemental/Arial Bold.ttf'),
) if path.exists())
font = ImageFont.truetype(str(font_path), 250)
draw.text((512, 512), 'M', anchor='mm', font=font, fill='#111827', stroke_width=1)
image.save(target)
print(target)

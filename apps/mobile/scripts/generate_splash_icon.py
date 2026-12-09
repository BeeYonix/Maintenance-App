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

# Launcher artwork uses a larger mark so it remains legible on the home screen.
for filename, background in [('app-icon.png', '#0B1220'), ('adaptive-icon.png', (0, 0, 0, 0))]:
    icon = Image.new('RGBA', (1024, 1024), background)
    art = ImageDraw.Draw(icon)
    art.rounded_rectangle((172, 172, 852, 852), radius=183, fill='#FBBF24')
    large_font = ImageFont.truetype(str(font_path), 425)
    art.text((512, 512), 'M', anchor='mm', font=large_font, fill='#111827', stroke_width=1)
    icon_target = target.parent / filename
    icon.save(icon_target)
    print(icon_target)

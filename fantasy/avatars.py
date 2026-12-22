"""Private, per-league avatars. Accept a small, pre-cropped JPEG from the Mini App."""

import base64
import binascii
from io import BytesIO

from PIL import Image


def thumbnail(encoded):
    if not isinstance(encoded, str) or not 1 <= len(encoded) <= 160_000:
        raise ValueError("Нужна небольшая фотография")
    try:
        raw = base64.b64decode(encoded, validate=True)
        with Image.open(BytesIO(raw), formats=["JPEG"]) as image:
            if image.size != (256, 256):
                raise ValueError("Неверный размер фотографии")
            clean = image.convert("RGB").resize((192, 192), Image.Resampling.LANCZOS)
            clean.info.clear()
            out = BytesIO()
            clean.save(out, format="JPEG", quality=86)
            return base64.b64encode(out.getvalue()).decode("ascii")
    except (
        binascii.Error,
        Image.DecompressionBombError,
        OSError,
        SyntaxError,
        ValueError,
    ) as exc:
        raise ValueError("Проверьте файл аватарки и выберите фото ещё раз") from exc

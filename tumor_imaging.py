"""Research overlays for single contrast-enhanced T1 brain MRI slices."""

import hashlib
import json
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage


ROOT = Path(__file__).resolve().parent
MODEL_COMMAND = "Circle the tumor"
REFERENCE_COMMAND = "Show reference outline"
COMPARE_COMMAND = "Compare masks"


@lru_cache(maxsize=2)
def reference_mask(sample_id):
    with Image.open(ROOT / "demodata/tumor_masks" / f"{sample_id}.png") as source:
        return np.array(source.convert("1"))


@lru_cache(maxsize=1)
def sample_index():
    samples = json.loads((ROOT / "demodata/medical_samples.json").read_text(encoding="utf-8"))
    return {sample["sha256"]: sample for sample in samples if "sha256" in sample}


def input_kind(data, scan):
    sample = sample_index().get(hashlib.sha256(data).hexdigest())
    if sample:
        return ("reference", sample["id"]) if "referenceSlice" in sample else ("unsupported", None)
    if not scan.brain_mri_possible or min(scan.display.size) < 64:
        return "unsupported", None
    return "confirm", None


@lru_cache(maxsize=1)
def inference_session():
    import onnxruntime as ort
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    return ort.InferenceSession(str(ROOT / "models/brain_tumor/unet.onnx"), options,
                                providers=["CPUExecutionProvider"])


def predict_mask(original):
    # Match the published Keras inference pipeline, including nearest-neighbor input resizing.
    view = original.convert("L").resize((224, 224), Image.Resampling.NEAREST)
    pixels = np.asarray(view, dtype=np.float32)[None, None] / 255
    session = inference_session()
    probabilities = session.run(None, {session.get_inputs()[0].name: pixels})[0][0, 0]
    mask = Image.fromarray(probabilities > 0.5)
    return np.asarray(mask.resize(original.size, Image.Resampling.NEAREST))


def outline_region(image, original, sample_id, command):
    if command == COMPARE_COMMAND:
        reference = reference_mask(sample_id)
        estimate = predict_mask(original)
        overlap = reference & estimate
        shared = int(overlap.sum())
        reference_area, model_area = int(reference.sum()), int(estimate.sum())
        dice = 2 * shared / (reference_area + model_area) if reference_area + model_area else 1.0
        overlay = image.convert("RGB")
        for pixels, color in [(overlap, "#4ec9a0"), (estimate & ~reference, "#ffbd59"),
                              (reference & ~estimate, "#64dfea")]:
            tint = Image.blend(overlay, Image.new("RGB", image.size, color), 0.7)
            overlay.paste(tint, mask=Image.fromarray(pixels))
        info = {"kind": "comparison", "sharedPixels": shared, "referenceOnly": reference_area - shared,
                "modelOnly": model_area - shared, "dice": round(dice, 4)}
        return overlay, info, (f"The two masks share {shared:,} pixels. Dice overlap is {dice:.3f} "
                               f"on this slice (1 means identical masks).")
    if command == REFERENCE_COMMAND:
        mask = reference_mask(sample_id)
        kind, color = "reference", "#64dfea"
    else:
        mask = predict_mask(original)
        kind, color = "model", "#ffbd59"

    components, count = ndimage.label(mask, structure=np.ones((3, 3), dtype=bool))
    area = int(mask.sum())
    info = {"kind": kind, "regions": count, "areaPixels": area}
    if not area:
        return image, info, "The model produced an empty mask on this slice. A tumor can still be present."

    width = max(1, round(min(image.size) / 230))
    border = ndimage.binary_dilation(mask, iterations=width) & ~mask
    overlay = image.convert("RGB")
    overlay.paste(color, mask=Image.fromarray(border))
    draw = ImageDraw.Draw(overlay)
    for rows, cols in ndimage.find_objects(components):
        # A padded locator ellipse encloses even the corners of each component's box.
        dx = max(5 * width, round((cols.stop - cols.start) * 0.23))
        dy = max(5 * width, round((rows.stop - rows.start) * 0.23))
        bounds = [cols.start - dx, rows.start - dy, cols.stop + dx - 1, rows.stop + dy - 1]
        draw.ellipse(bounds, outline="#18212a", width=width + 2)
        draw.ellipse(bounds, outline=color, width=width)
    origin = "Published tumor mask" if kind == "reference" else "Model-estimated mask"
    largest = int(np.bincount(components.ravel())[1:].max())
    summary = (f"{origin} covers {area:,} pixels ({100 * area / mask.size:.2f}% of this slice). "
               f"The largest connected region contains {largest:,} pixels. Each ring locates an outlined region.")
    return overlay, info, summary

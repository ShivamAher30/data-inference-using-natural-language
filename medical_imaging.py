"""Local processing of a single image. Each request replays edits on its own source."""

import base64
import io
import re
from difflib import get_close_matches
from dataclasses import dataclass

import numpy as np
import pydicom
from PIL import Image, ImageFilter, ImageOps
from pydicom.filereader import read_dataset
from pydicom.uid import ExplicitVRBigEndian, ExplicitVRLittleEndian, ImplicitVRLittleEndian
from scipy.ndimage import binary_fill_holes, label, sobel, uniform_filter
from tumor_imaging import COMPARE_COMMAND, MODEL_COMMAND, REFERENCE_COMMAND, input_kind, outline_region, reference_mask


MAX_BYTES = 32 * 1024 * 1024
MAX_PIXELS = 8 * 1024 * 1024
MAX_EDITS = 8
SUGGESTIONS = ["Enhance contrast", "Reduce noise", "Show edges", "Create a mask", "Show histogram"]


class ImageRequestError(ValueError):
    """A readable error for an unsupported file or instruction."""


def check_dimensions(width, height):
    if min(width, height) < 1 or width * height > MAX_PIXELS:
        raise ImageRequestError(f"Choose an image with 1 to {MAX_PIXELS:,} pixels.")


def scale_pixels(values, low, high):
    if high == low:
        return np.zeros(values.shape, dtype=np.uint8)
    scaled = (values.astype(np.float64) - low) / (high - low) * 255.0
    return np.clip(np.rint(scaled), 0, 255).astype(np.uint8)


@dataclass
class DicomPixels:
    values: np.ndarray
    inverted: bool = False
    padding: np.ndarray | None = None

    def render(self, pixels):
        if self.inverted:
            pixels = 255 - pixels
        if self.padding is not None:
            pixels[self.padding] = 0
        return Image.fromarray(pixels)

    def window(self, center, width):
        if not np.isfinite([center, width]).all() or width < 1:
            raise ImageRequestError("Enter a finite window center and a width of at least 1.")
        # DICOM PS3.3 C.11.2.1.2.1, LINEAR, including the width-one boundary.
        if width == 1:
            pixels = (self.values > center - 0.5).astype(np.uint8) * 255
        else:
            pixels = scale_pixels(self.values, center - width / 2, center + width / 2 - 1)
        return self.render(pixels)


@dataclass
class Scan:
    display: Image.Image
    format: str
    dicom: DicomPixels | None = None
    brain_mri_possible: bool = True


def read_dicom(stream):
    # Inspect Part 10 metadata before dcmread can inflate a deflated dataset.
    stream.seek(132)
    meta = read_dataset(stream, False, True, stop_when=lambda tag, vr, length: tag.group != 2)
    if meta.get("TransferSyntaxUID") not in (ImplicitVRLittleEndian, ExplicitVRLittleEndian, ExplicitVRBigEndian):
        raise ImageRequestError("Export the DICOM using an uncompressed native transfer syntax.")
    stream.seek(0)
    ds = pydicom.dcmread(stream)
    if int(ds.get("NumberOfFrames", 1)) != 1 or ds.get("PhotometricInterpretation") not in ("MONOCHROME1", "MONOCHROME2"):
        raise ImageRequestError("Choose a single-frame grayscale DICOM image.")
    check_dimensions(int(ds.Columns), int(ds.Rows))
    if ds.get("BitsAllocated") not in (8, 16) or ds.get("SamplesPerPixel") != 1:
        raise ImageRequestError("Choose an 8-bit or 16-bit monochrome DICOM image.")
    unsupported = ("ModalityLUTSequence", "VOILUTSequence", "PresentationLUTSequence",
                   "SharedFunctionalGroupsSequence", "PerFrameFunctionalGroupsSequence")
    if any(tag in ds for tag in unsupported) or ds.get("VOILUTFunction", "LINEAR") != "LINEAR":
        raise ImageRequestError("This DICOM uses an unsupported display transform. Export a rendered PNG or TIFF.")
    expected = ds.Rows * ds.Columns * (ds.BitsAllocated // 8)
    if len(ds.PixelData) not in (expected, expected + (expected % 2)):
        raise ImageRequestError("The DICOM pixel data length does not match its image dimensions.")
    raw = ds.pixel_array
    if ("RescaleSlope" in ds) != ("RescaleIntercept" in ds):
        raise ImageRequestError("The DICOM rescale settings are incomplete.")
    slope, intercept = float(ds.get("RescaleSlope", 1)), float(ds.get("RescaleIntercept", 0))
    values = raw.astype(np.float64) * slope + intercept
    if not np.isfinite(values).all() or slope == 0:
        raise ImageRequestError("The DICOM contains invalid rescale values.")
    padding = None
    if "PixelPaddingValue" in ds:
        lo, hi = sorted((ds.PixelPaddingValue, ds.get("PixelPaddingRangeLimit", ds.PixelPaddingValue)))
        padding = (raw >= lo) & (raw <= hi)
    inverted = ds.PhotometricInterpretation == "MONOCHROME1"
    shape = "INVERSE" if inverted else "IDENTITY"
    if ds.get("PresentationLUTShape", shape) != shape:
        raise ImageRequestError("Export a rendered image for this DICOM presentation transform.")
    pixels = DicomPixels(values, inverted, padding)
    if ("WindowCenter" in ds) != ("WindowWidth" in ds):
        raise ImageRequestError("The DICOM window settings are incomplete.")
    if "WindowCenter" in ds:
        def first(tag):
            elem = ds[tag]
            return float(elem.value[0] if elem.VM > 1 else elem.value)
        display = pixels.window(first("WindowCenter"), first("WindowWidth"))
    else:
        valid = values if padding is None else values[~padding]
        if not valid.size:
            raise ImageRequestError("The DICOM contains only padding pixels.")
        display = pixels.render(scale_pixels(values, valid.min(), valid.max()))
    modality = str(ds.get("Modality", "")).upper()
    body = str(ds.get("BodyPartExamined", "")).upper()
    return Scan(display, "DICOM", pixels, modality in ("", "MR") and body in ("", "HEAD", "BRAIN", "HEADNECK", "SKULL"))


def read_scan(data):
    if not data or len(data) > MAX_BYTES:
        raise ImageRequestError("Choose a nonempty image up to 32 MiB.")
    stream = io.BytesIO(data)
    try:
        if data[128:132] == b"DICM":
            return read_dicom(stream)
        with Image.open(stream, formats=["PNG", "JPEG", "TIFF"]) as source:
            check_dimensions(*source.size)
            if getattr(source, "n_frames", 1) != 1:
                raise ImageRequestError("Choose a single-frame image.")
            image = ImageOps.exif_transpose(source)
            if image.mode.startswith("I") or image.mode == "F":
                values = np.asarray(image)
                if not np.isfinite(values).all():
                    raise ImageRequestError("The image contains invalid pixel values.")
                image = Image.fromarray(scale_pixels(values, float(values.min()), float(values.max())))
            elif image.mode in ("1", "L"):
                image = image.convert("L")
            else:
                rgba = image.convert("RGBA")
                image = Image.new("RGB", image.size, "black")
                image.paste(rgba, mask=rgba.getchannel("A"))
            return Scan(image, source.format)
    except ImageRequestError:
        raise
    except Exception as exc:
        raise ImageRequestError("Could not read this file. Choose a valid PNG, JPEG, TIFF, or Part 10 DICOM image.") from exc


# Match whole requests so unsupported instructions cannot silently become edits.
COMMANDS = {
    "Map local brightness": r"map local brightness|(?:show|find|highlight) (?:the )?pixels brighter than their neighbou?rs|which pixels are brighter than their neighbou?rs|(?:apply )?adaptive threshold(?:ing)?",
    "Fill enclosed gaps": r"fill (?:the )?(?:enclosed )?(?:gaps|holes)(?: in (?:the )?(?:bright |otsu )?mask)?|(?:show|find) enclosed gaps|how many enclosed gaps does the bright mask contain",
    COMPARE_COMMAND: r"compare (?:the )?(?:model and reference masks|masks|outlines)|show (?:mask )?overlap",
    "Measure bright regions": r"measure (?:the )?bright regions",
    MODEL_COMMAND: r"(?:circle|find|detect|outline|highlight|locate|mark|segment|identify|show) (?:a |the |any )?(?:brain )?tumou?rs?(?: region)?",
    REFERENCE_COMMAND: r"(?:show|display|overlay) (?:the )?(?:reference|published|manual) (?:outline|mask|annotation)",
    "Enhance contrast": r"(?:enhance|improve|increase|boost|stretch|adjust) (?:the )?contrast|contrast (?:enhancement|stretching)|enhance|make (?:it )?clearer",
    "Reduce noise": r"(?:reduce|remove|suppress|decrease|filter out) (?:the )?(?:image )?noise|de-?noise|noise reduction|median filter|smooth|make (?:it )?less (?:noisy|grainy)",
    "Blur": r"blur|gaussian (?:blur|filter|smoothing)",
    "Equalize histogram": r"equali[sz]e (?:the )?(?:intensity )?histogram|histogram equali[sz]ation",
    "Sharpen": r"sharpen|sharpen details|increase sharpness|make (?:it )?sharper",
    "Show edges": r"(?:(?:show|find|detect|highlight|extract|outline) (?:the )?)?(?:edges|boundaries|outlines)|edge (?:detection|map)|sobel(?: filter)?",
    "Grayscale": r"(?:(?:convert|change|turn|switch) (?:it )?(?:to|into) )?gr[ae]yscale|black and white",
    "Invert": r"invert(?: (?:the )?(?:colors?|colours?|intensit(?:y|ies)))?|negative",
    "Create a mask": r"(?:(?:create|generate|make|show) (?:a |an |the )?)?(?:binary |threshold |otsu )?mask|(?:auto(?:matic)? |otsu )?threshold(?:ing)?|segment|binarize|(?:highlight|isolate|segment) (?:the )?bright (?:areas|regions|pixels)",
    "Show histogram": r"(?:(?:show|plot|display|draw|calculate|generate) (?:a |the )?)?(?:pixel |intensity |grayscale )?(?:histogram|distribution)",
    "Image statistics": r"(?:(?:show|give|calculate|measure|describe|summarize) (?:the )?)?(?:image |pixel |intensity )?(?:statistics|stats|dimensions|resolution|size|summary|range)|(?:mean|average|minimum|maximum)(?: pixel)? intensity|how (?:big|large) is(?: it| this)?|how many pixels(?: are there)?|describe|summarize",
    "Reset": r"reset|(?:show|restore|use|return to|start from) (?:the )?original|start over",
    "Undo": r"undo(?: (?:the )?(?:last )?(?:step|edit|operation))?|go back",
}
PHRASINGS = {
    "Reduce noise": ("clean up the noise", "clean up", "remove the grain", "make less grainy", "denoise", "smooth out the noise"),
    "Enhance contrast": ("bring out the contrast", "improve visibility", "make easier to see", "improve image quality", "increase contrast"),
    "Sharpen": ("make sharper", "bring out fine details", "sharpen the details", "make the details stand out"),
    "Brighten": ("make brighter", "brighten", "increase brightness", "lighten"),
    "Darken": ("make darker", "darken", "decrease brightness", "reduce brightness"),
    "Show edges": ("trace the edges", "show the contours", "trace the boundaries", "highlight the borders", "edge detection"),
    "Image statistics": ("tell me about", "describe", "summarize", "what can you measure", "how bright is", "average brightness", "image dimensions", "analyze", "analyse", "give me an overview", "what do you see", "what do you see here"),
    "Measure current mask": ("measure current mask", "how large is the outlined region", "how big is the tumor", "how big is the tumour", "how many pixels are in the mask", "measure the outlined area", "how large is the mask"),
    "Show histogram": ("plot the brightness distribution", "show the brightness histogram", "how is brightness distributed", "show pixel brightness distribution"),
    "Map local brightness": ("highlight locally bright areas", "find locally bright detail", "show local bright spots"),
    "Measure bright regions": ("how many bright regions are there", "count the bright regions", "measure the bright areas", "count bright spots"),
    "Create a mask": ("separate the bright areas", "show only the bright pixels"),
    "Fill enclosed gaps": ("fill the holes in the mask", "close the enclosed gaps"),
    "Compare masks": ("compare the prediction with the annotation", "compare the two masks", "how well do the masks overlap", "how closely do the masks overlap"),
    MODEL_COMMAND: ("draw an outline around the tumor", "mark the tumour boundary", "circle the suspected tumor"),
    REFERENCE_COMMAND: ("show the ground truth", "show the annotated outline"),
    "Undo": ("take me back one step", "undo that", "reverse the last edit"),
    "Reset": ("start again", "go back to the original", "restore the original image"),
}
EXAMPLE_COMMANDS = {phrase: cmd for cmd, phrases in PHRASINGS.items() for phrase in phrases}
NUMBER = r"[-+]?(?:\d+(?:\.\d*)?|\.\d+)"


def parse_instruction(instruction):
    if not isinstance(instruction, str) or len(instruction) > 300:
        raise ImageRequestError("Use an image instruction of up to 300 characters.")
    phrase = instruction.lower().replace("’", "'").strip(" ,.?!")
    phrase = re.sub(r"^(?:(?:please|first|now|next|also|can you|could you|would you mind|would you|will you|can we|let's|i want (?:you )?to|i(?:'d| would) like (?:you )?to)[, ]+)+", "", phrase)
    phrase = re.sub(r"\s+(?:for me|for me please|please)$", "", phrase)
    phrase = re.sub(r"^tell me (?=how|what|which)", "", phrase)
    phrase = re.sub(r"\b(?:would you mind )?(reducing|removing|showing|highlighting|sharpening)\b",
                    lambda m: {"reducing":"reduce", "removing":"remove", "showing":"show",
                               "highlighting":"highlight", "sharpening":"sharpen"}[m[1]], phrase)
    phrase = re.sub(r",?\s+please$", "", phrase)
    phrase = re.sub(r"\b(show|give) me\b", r"\1", phrase)
    phrase = re.sub(r"\bits\b", "the", phrase)
    phrase = re.sub(r"^(?:what(?:'s| is| are) (?:the )?|apply (?:a |an |the )?)", "", phrase)
    phrase = re.sub(r"\s+(?:(?:of|on|from|in|for|about) )?(?:(?:this|the|my) (?:(?:medical|uploaded|brain|chest|hand) )?(?:image|scan|picture|x-ray|mri)|it)(?= |$)", "", phrase)
    phrase = re.sub(r"\s+", " ", phrase).strip()
    if phrase in ("tell me", "tell me about", "describe", "summarize"):
        return "Image statistics"
    if phrase in EXAMPLE_COMMANDS:
        return EXAMPLE_COMMANDS[phrase]
    measure = re.fullmatch(r"measure bright regions at (\d+)", phrase)
    if measure:
        level = int(measure[1])
        if level > 255:
            raise ImageRequestError("Choose a threshold between 0 and 255.")
        return f"Measure bright regions at {level}"
    threshold = re.fullmatch(r"(?:(?:set (?:the )?)?(?:binary )?threshold(?:ing)?(?: (?:at|of|to|above))?|(?:highlight|select|keep|show)(?: only)? (?:the )?pixels (?:above|brighter than)) (\d+)", phrase)
    if threshold:
        level = int(threshold[1])
        if level > 255:
            raise ImageRequestError("Use a display-pixel threshold between 0 and 255.")
        return f"Threshold at {level}"
    value = rf"\s*(?:to|of|[=:])?\s*({NUMBER})"
    center_part = rf"(?:window )?(?:cent(?:er|re)|level){value}"
    width_part = rf"(?:window )?width{value}"
    params = phrase.removeprefix("set ").removeprefix("the ")
    window = re.fullmatch(rf"{center_part}[, ]+{width_part}", params)
    if not window:
        window = re.fullmatch(rf"{width_part}[, ]+{center_part}", params)
    if window:
        center, width = map(float, window.groups())
        if params.removeprefix("window ").startswith("width"):
            center, width = width, center
        if not np.isfinite([center, width]).all() or width < 1 or max(abs(center), width) > 1e9:
            raise ImageRequestError("Use a window width of at least 1 and values within ±1 billion.")
        return f"Window center {np.format_float_positional(center, trim='-')} width {np.format_float_positional(width, trim='-')}"
    for command, pattern in COMMANDS.items():
        if re.fullmatch(pattern, phrase):
            return command
    options = {**{cmd.lower():cmd for cmd in COMMANDS}, **EXAMPLE_COMMANDS}
    matches = get_close_matches(phrase, options, n=2, cutoff=0.42)
    suggestions = list(dict.fromkeys(options[m] for m in matches)) or ["Image statistics", "Show edges"]
    raise ImageRequestError(f'I could not match “{instruction.strip()}”. Try ' +
                            " or ".join(f'“{cmd}”' for cmd in suggestions) + ".")


def otsu_level(gray):
    counts = np.asarray(gray.histogram(), dtype=np.float64)
    weight = counts.cumsum()
    moment = (counts * np.arange(256)).cumsum()
    denominator = weight * (weight[-1] - weight)
    score = np.zeros(256)
    np.divide((moment[-1] * weight - moment * weight[-1]) ** 2, denominator, out=score, where=denominator > 0)
    return int(score.argmax()) if score.any() else int(counts.argmax())


def apply_edit(scan, image, command):
    if command.startswith("Window center "):
        if scan.dicom is None:
            raise ImageRequestError("Window center and width require a DICOM image.")
        _, _, center, _, width = command.split()
        return scan.dicom.window(float(center), float(width)), "Rendered the original DICOM with the requested linear window."
    if command == "Enhance contrast":
        return ImageOps.autocontrast(image, cutoff=1), "Stretched contrast using a 1% cutoff at each end of the histogram."
    if command in ("Brighten", "Darken"):
        offset = 24 if command == "Brighten" else -24
        return image.point(lambda v: max(0, min(255, v + offset))), (
            f"Shifted display brightness by {offset:+d} levels on the 0–255 scale.")
    if command == "Reduce noise":
        return image.filter(ImageFilter.MedianFilter(3)), "Reduced isolated noise with a 3 × 3 median filter."
    if command == "Blur":
        return image.filter(ImageFilter.GaussianBlur(2)), "Applied a Gaussian blur with a two-pixel radius."
    if command == "Equalize histogram":
        return ImageOps.equalize(image.convert("L")), "Equalized the grayscale histogram."
    if command == "Sharpen":
        return image.filter(ImageFilter.UnsharpMask(radius=1.5, percent=125, threshold=3)), "Sharpened local detail with an unsharp mask."
    if command == "Invert":
        return ImageOps.invert(image), "Inverted the display intensities."
    gray = image.convert("L")
    if command == "Map local brightness":
        pixels = np.asarray(scan.display.convert("L"), dtype=np.float32)
        window = 31
        local_mean = uniform_filter(pixels, size=window, mode="reflect")
        mask = pixels > local_mean + 5
        area = int(mask.sum())
        return Image.fromarray(mask).convert("L"), (
            f"{area:,} pixels ({100 * area / mask.size:.2f}%) are more than 5 brightness levels above "
            f"their {window} × {window} neighbourhood mean on the original display. White marks local bright detail.")
    if command == "Fill enclosed gaps":
        original = scan.display.convert("L")
        cutoff = otsu_level(original)
        foreground = np.asarray(original) > cutoff
        filled = binary_fill_holes(foreground)
        gaps = filled & ~foreground
        _, regions = label(gaps)
        added = int(gaps.sum())
        return Image.fromarray(filled).convert("L"), (
            f"Otsu cutoff on the original display: {cutoff}. Enclosed dark gaps: {regions:,}. "
            f"Pixels added by flood filling: {added:,}. White pixels before and after: "
            f"{int(foreground.sum()):,} and {int(filled.sum()):,}. Dark areas connected to the image border stay open.")
    if command.startswith("Measure bright regions"):
        original = scan.display.convert("L")
        level = otsu_level(original) if command == "Measure bright regions" else int(command.split()[-1])
        mask = np.asarray(original) > level
        components, count = label(mask, structure=np.ones((3, 3), dtype=bool))
        area = int(mask.sum())
        largest = int(np.bincount(components.ravel())[1:].max()) if count else 0
        return Image.fromarray(mask).convert("L"), (
            f"On the original display, {area:,} pixels above brightness {level} ({100 * area / mask.size:.2f}%) form "
            f"{count:,} connected regions. The largest contains {largest:,} pixels. "
            "White marks selected pixels. Touching corners count as connected.")
    if command == "Grayscale":
        return gray, "Converted the image to grayscale."
    if command == "Show edges":
        values = np.asarray(gray, dtype=np.int16)
        gradient = np.hypot(sobel(values, axis=0), sobel(values, axis=1))
        return Image.fromarray(scale_pixels(gradient, 0, float(gradient.max()))), "Mapped intensity boundaries with a Sobel filter."
    if command == "Create a mask" or command.startswith("Threshold at "):
        level = otsu_level(gray) if command == "Create a mask" else int(command.split()[-1])
        mask = gray.point([255 if v > level else 0 for v in range(256)])
        selected = mask.histogram()[255]
        percent = 100 * selected / (mask.width * mask.height)
        return mask, f"Selected {selected:,} pixels ({percent:.1f}%) with display intensity above {level}."
    raise ImageRequestError("Invalid edit history.")


def process_image(data, query="", history=None, brain_mri=False):
    if history is None:
        history = []
    if not isinstance(history, list) or len(history) > MAX_EDITS:
        raise ImageRequestError("Invalid image edit history.")
    edits = []
    for entry in history:
        if parse_instruction(entry) != entry or entry in ("Undo", "Reset", "Image statistics", "Show histogram", "Measure current mask"):
            raise ImageRequestError("Invalid image edit history.")
        edits.append(entry)
    if len(query) > 300:
        raise ImageRequestError("Use an image instruction of up to 300 characters.")
    # Preserve common phrases containing 'and', then split compound instructions.
    query = re.sub(r"black and white", "grayscale", query, flags=re.I)
    query = re.sub(r"model and reference masks", "masks", query, flags=re.I)
    query = re.sub(r"\b(?:find|locate|detect|identify)\s+(?:and\s+circle\s+(?:the\s+)?(tumou?r)|(?:the\s+)?(tumou?r)\s+and\s+circle\s+it)\b",
                   "circle the tumor", query, flags=re.I)
    query = re.sub(r"\bwidth and height\b", "dimensions", query, flags=re.I)
    query = re.sub(r"(?<=\d)\s+and\s+(?=(?:window )?(?:width|level|cent(?:er|re))\b)", " ", query, flags=re.I)
    query = re.sub(r"\bblack & white\b", "grayscale", query, flags=re.I)
    query = re.sub(r",\s*(?=and\b|then\b)", " ", query, flags=re.I)
    clauses = re.split(r"\s*;\s*|,\s*(?=show|reduce|enhance|sharpen|invert|apply|highlight|undo|reset)|\s+(?:and then|followed by|then|and)\s+", query.strip(" ,;"), flags=re.I)
    commands = [parse_instruction(part) for part in clauses] if query.strip() else []
    histogram = False
    for command in commands:
        if command == "Reset":
            edits.clear()
        elif command == "Undo":
            if not edits:
                raise ImageRequestError("There are no edits to undo.")
            edits.pop()
        elif command == "Show histogram":
            histogram = True
        elif command not in ("Image statistics", "Measure current mask"):
            edits.append(command)
    if len(edits) > MAX_EDITS:
        raise ImageRequestError(f"An image can have up to {MAX_EDITS} edits. Undo an edit or reset to the original.")
    scan = read_scan(data)
    mode, sample_id = input_kind(data, scan)
    confirmed = mode == "reference" or (mode == "confirm" and brain_mri)
    image = scan.display
    explanations = []
    overlay = None
    for edit in edits:
        if edit in (MODEL_COMMAND, REFERENCE_COMMAND, COMPARE_COMMAND):
            if edit in (REFERENCE_COMMAND, COMPARE_COMMAND) and not sample_id:
                raise ImageRequestError("Published outlines are available on the meningioma and glioma demos.")
            if not confirmed:
                raise ImageRequestError("Tumor outlining requires a contrast-enhanced T1 brain MRI slice. Confirm the sequence in the imaging controls or choose a tumor demo.")
            overlay = edit
            continue
        if edit.startswith("Measure bright regions") or edit in ("Map local brightness", "Fill enclosed gaps"):
            overlay = None
        image, explanation = apply_edit(scan, image, edit)
        explanations.append(explanation)
    counts = np.asarray(image.convert("L").histogram())
    occupied = np.flatnonzero(counts)
    stats = {"minimum": int(occupied[0]), "maximum": int(occupied[-1]),
             "mean": round(float(counts @ np.arange(256) / counts.sum()), 2)}
    summary = f"{image.width} × {image.height} pixels. Display intensities range from {stats['minimum']} to {stats['maximum']} with a mean of {stats['mean']}."
    original_hist = np.asarray(scan.display.convert("L").histogram())
    total = int(original_hist.sum())
    cumulative = original_hist.cumsum()
    low, high = (int(cumulative.searchsorted(np.ceil(total * q))) for q in (0.05, 0.95))
    profile = {"pixels": total, "p05": low, "p95": high,
               "otsu": otsu_level(scan.display.convert("L"))}
    description = (f"Opened a {scan.format} image with {total:,} pixels. "
                   f"The 5th and 95th percentile display brightness values are {low} and {high} (scale 0–255).")
    if mode == "reference":
        area = int(reference_mask(sample_id).sum())
        profile["referencePixels"] = area
        description += f" Its published mask covers {area:,} pixels ({100 * area / total:.2f}% of the slice)."
    response = explanations[-1] if explanations else description
    annotation = None
    if overlay:
        image, annotation, explanation = outline_region(image, scan.display, sample_id, overlay)
        if edits[-1] == overlay:
            response = explanation
    if commands and commands[-1] == "Measure current mask":
        if overlay:
            response = explanation
        elif edits and (edits[-1] in ("Create a mask", "Map local brightness", "Fill enclosed gaps")
                        or edits[-1].startswith(("Threshold at ", "Measure bright regions"))):
            response = f"The current brightness mask selects {counts[255]:,} pixels ({100 * counts[255] / total:.2f}% of the slice)."
        else:
            response = "Choose an outline or create a brightness mask first, then ask how many pixels it covers."
    elif commands and commands[-1] in ("Image statistics", "Show histogram"):
        response = summary
    elif commands and commands[-1] == "Undo":
        response = "Undid the last edit. " + response
    output = io.BytesIO()
    # Rebuild from pixel data so PNG exports exclude source metadata.
    Image.fromarray(np.asarray(image)).save(output, format="PNG")
    return {"preview": "data:image/png;base64," + base64.b64encode(output.getvalue()).decode("ascii"),
            "format": scan.format, "width": image.width, "height": image.height, "history": edits,
            "response": response, "profile": profile, "statistics": stats, "histogram": counts.tolist() if histogram else None,
            "tumorMode": mode, "brainMriConfirmed": confirmed, "annotation": annotation}

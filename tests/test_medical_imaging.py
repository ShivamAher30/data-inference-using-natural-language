import base64
import io
import json
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from PIL import Image, PngImagePlugin
from pydicom import dcmwrite
from pydicom.dataset import FileDataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, SecondaryCaptureImageStorage, generate_uid

from medical_imaging import ImageRequestError, MAX_EDITS, process_image


def raster(values, format="PNG", **kwargs):
    stream = io.BytesIO()
    Image.fromarray(np.array(values)).save(stream, format, **kwargs)
    return stream.getvalue()


def decoded(result):
    data = base64.b64decode(result["preview"].split(",")[1])
    return Image.open(io.BytesIO(data))


def dicom(**tags):
    meta = FileMetaDataset()
    meta.TransferSyntaxUID = ExplicitVRLittleEndian
    meta.MediaStorageSOPClassUID = SecondaryCaptureImageStorage
    meta.MediaStorageSOPInstanceUID = generate_uid()
    ds = FileDataset(None, {}, file_meta=meta, preamble=bytes(128))
    ds.Rows, ds.Columns = 2, 3
    ds.SamplesPerPixel, ds.PhotometricInterpretation = 1, "MONOCHROME2"
    ds.BitsAllocated, ds.BitsStored, ds.HighBit, ds.PixelRepresentation = 16, 16, 15, 1
    ds.RescaleSlope, ds.RescaleIntercept = 2, -100
    ds.PixelData = np.array([-100, 0, 25, 50, 75, 100], dtype="<i2").tobytes()
    ds.PatientName = "Synthetic^Fixture"
    for key, value in tags.items():
        setattr(ds, key, value)
    stream = io.BytesIO()
    dcmwrite(stream, ds, enforce_file_format=True)
    return stream.getvalue()


class ProcessingTests(unittest.TestCase):
    def test_tumor_demo_prediction_reference_and_undo(self):
        root = Path(__file__).resolve().parents[1]
        for stem in ("glioma", "meningioma"):
            with self.subTest(stem=stem):
                sample = root / "frontend/public/demo/scans" / f"{stem}.png"
                source = sample.read_bytes()
                result = process_image(source, "Find the tumour and circle it")
                self.assertEqual(result["annotation"]["kind"], "model")
                self.assertGreater(result["annotation"]["areaPixels"], 0)
                with Image.open(sample.with_name(f"{stem}-result.png")) as preview:
                    np.testing.assert_array_equal(decoded(result), preview)
                ref = process_image(source, "show reference outline", result["history"])
                with Image.open(root / "demodata/tumor_masks" / f"{stem}.png") as mask:
                    self.assertEqual(ref["annotation"]["areaPixels"], np.asarray(mask).sum())
                self.assertEqual(ref["annotation"]["kind"], "reference")
                self.assertEqual(process_image(source, "undo", ref["history"])["preview"], result["preview"])
                original = process_image(source)
                self.assertEqual(result["statistics"], original["statistics"])
                self.assertEqual(process_image(source, "reset", ref["history"])["preview"], original["preview"])

    def test_unknown_upload_requires_sequence_and_cannot_access_reference(self):
        source = raster(np.zeros((96, 96), dtype=np.uint8))
        with self.assertRaisesRegex(ImageRequestError, "Confirm"):
            process_image(source, "circle the tumor")
        with self.assertRaisesRegex(ImageRequestError, "Published outlines"):
            process_image(source, "show reference outline", brain_mri=True)
        with self.assertRaisesRegex(ImageRequestError, "Published outlines"):
            process_image(source, "Compare masks", brain_mri=True)
        with patch("tumor_imaging.predict_mask", return_value=np.zeros((96, 96), dtype=bool)):
            result = process_image(source, "circle the tumour", brain_mri=True)
        self.assertEqual(result["annotation"]["regions"], 0)
        self.assertIn("can still be present", result["response"])
        chest = Path(__file__).resolve().parents[1] / "frontend/public/demo/scans/chest.png"
        with self.assertRaises(ImageRequestError):
            process_image(chest.read_bytes(), "circle the tumor", brain_mri=True)

    def setUp(self):
        self.values = np.array([[0, 50, 100], [150, 200, 250]], dtype=np.uint8)
        self.source = raster(self.values)

    def test_guided_threshold_uses_original_pixels_each_turn(self):
        opened = process_image(self.source)
        self.assertEqual(opened["profile"]["pixels"], 6)
        self.assertNotIn("referencePixels", opened["profile"])
        first = process_image(self.source, "Measure bright regions at 60")
        next_trial = process_image(self.source, "Measure bright regions at 200", first["history"])
        np.testing.assert_array_equal(decoded(next_trial), (self.values > 200).astype(np.uint8) * 255)
        self.assertIn("16.67%", next_trial["response"])
        self.assertEqual(process_image(self.source, "Undo", next_trial["history"])["preview"], first["preview"])

    def test_enclosed_gap_fill_and_local_brightness(self):
        values = np.zeros((9, 9), dtype=np.uint8)
        values[2:7, 2:7] = 200
        values[4, 4] = 0
        source = raster(values)
        filled = process_image(source, "How many enclosed gaps does the bright mask contain?")
        self.assertIn("Pixels added by flood filling: 1.", filled["response"])
        self.assertEqual(decoded(filled).getpixel((4, 4)), 255)
        self.assertEqual(decoded(filled).getpixel((0, 0)), 0)
        local = process_image(source, "Which pixels are brighter than their neighbors?", filled["history"])
        self.assertEqual(decoded(local).getpixel((4, 4)), 0)
        self.assertEqual(decoded(local).getpixel((3, 3)), 255)
        self.assertEqual(process_image(source, "Undo", local["history"])["preview"], filled["preview"])

    def test_comparison_measures_pixel_overlap(self):
        root = Path(__file__).resolve().parents[1]
        src = (root / "frontend/public/demo/scans/glioma.png").read_bytes()
        with Image.open(root / "demodata/tumor_masks/glioma.png") as mask:
            truth = np.asarray(mask.convert("1"))
        self.assertEqual(process_image(src)["profile"]["referencePixels"], int(truth.sum()))
        with patch("tumor_imaging.predict_mask", return_value=truth):
            result = process_image(src, "Compare model and reference masks")
        self.assertEqual(result["annotation"], {"kind": "comparison", "sharedPixels": int(truth.sum()),
                                               "referenceOnly": 0, "modelOnly": 0, "dice": 1.0})

    def test_natural_language_pipeline_and_reversible_edits(self):
        result = process_image(self.source, "Could you invert this image AND THEN threshold at 120?")
        self.assertEqual(result["history"], ["Invert", "Threshold at 120"])
        np.testing.assert_array_equal(decoded(result), [[255, 255, 255], [0, 0, 0]])
        self.assertIn("50.0%", result["response"])
        histogram = process_image(self.source, "show me the histogram", result["history"])
        self.assertEqual(histogram["histogram"][0], 3)
        self.assertEqual(histogram["histogram"][255], 3)
        self.assertEqual(sum(histogram["histogram"]), 6)
        self.assertEqual(histogram["preview"], result["preview"])
        undo = process_image(self.source, "Undo the last edit", histogram["history"])
        np.testing.assert_array_equal(decoded(undo), 255 - self.values)
        reset = process_image(self.source, "Restore the original", undo["history"])
        np.testing.assert_array_equal(decoded(reset), self.values)
        self.assertEqual(reset["history"], [])

    def test_single_frame_rasters_and_metadata_stripping(self):
        metadata = PngImagePlugin.PngInfo()
        metadata.add_text("Patient", "Synthetic")
        rgb = np.stack([self.values, self.values, 255 - self.values], axis=2)
        preview = decoded(process_image(raster(rgb, pnginfo=metadata)))
        self.assertFalse(preview.info)
        np.testing.assert_array_equal(preview, rgb)
        for fmt in ("TIFF", "PNG"):
            source = raster(np.array([[1024, 2048, 3072]], dtype=np.uint16), fmt)
            np.testing.assert_array_equal(decoded(process_image(source)), [[0, 128, 255]])
        self.assertEqual(process_image(raster(rgb, "JPEG"))["format"], "JPEG")

    def test_filters_and_auto_threshold(self):
        noisy = np.full((9, 9), 50, dtype=np.uint8)
        noisy[4, 4] = 220
        denoised = process_image(raster(noisy), "Please remove the noise from this scan")
        self.assertEqual(denoised["statistics"]["maximum"], 50)
        for prompt in ("sharpen", "gaussian blur", "equalize the histogram", "enhance the contrast",
                       "reduce noise, then show edges", "convert this image to black and white"):
            with self.subTest(prompt=prompt):
                result = process_image(self.source, prompt)
                self.assertEqual(decoded(result).size, (3, 2))
        edges = process_image(self.source, "show edges")
        self.assertGreater(edges["statistics"]["maximum"], 0)
        mask = process_image(raster(noisy), "isolate bright regions")
        np.testing.assert_array_equal(decoded(mask), (noisy > 50).astype(np.uint8) * 255)
        uniform = process_image(raster(np.full((5, 5), 100, dtype=np.uint8)), "Create a mask")
        self.assertEqual(uniform["statistics"]["maximum"], 0)

    def test_dicom_window_uses_rescaled_signed_source(self):
        source = dicom(WindowCenter=[0, 10], WindowWidth=[201, 50])
        original = process_image(source)
        # Modality values are -300, -100, -50, 0, 50, 100.
        np.testing.assert_array_equal(decoded(original), [[0, 1, 64], [128, 192, 255]])
        edited = process_image(source, "invert then window center 0 and width 1")
        np.testing.assert_array_equal(decoded(edited), [[0, 0, 0], [255, 255, 255]])
        reversed_params = process_image(source, "Set window width to 1 and level to 0")
        self.assertEqual(edited["preview"], reversed_params["preview"])
        undo = process_image(source, "undo", edited["history"])
        np.testing.assert_array_equal(decoded(undo), 255 - np.asarray(decoded(original)))
        self.assertNotIn("Synthetic", str(original))

    def test_monochrome1_inversion_and_padding(self):
        source = dicom(PhotometricInterpretation="MONOCHROME1", PixelPaddingValue=-100)
        view = decoded(process_image(source))
        np.testing.assert_array_equal(view, [[0, 255, 191], [127, 64, 0]])

    def test_rejects_unsupported_sources_and_commands(self):
        for bad in (b"", b"not an image", dicom(NumberOfFrames=2), dicom(VOILUTFunction="SIGMOID")):
            with self.assertRaises(ImageRequestError):
                process_image(bad)

        for prompt, expected in [
            ("Could you please make this scan brighter for me?", ["Brighten"]),
            ("Clean up the noise, then trace the edges", ["Reduce noise", "Show edges"]),
            ("Highlight pixels brighter than 120, then measure the outlined area", ["Threshold at 120"]),
            ("What do you see in this scan?", []),
            ("Would you mind sharpening this image?", ["Sharpen"]),
            ("Make this X-ray easier to see", ["Enhance contrast"]),
        ]:
            with self.subTest(prompt=prompt):
                result = process_image(self.source, prompt)
                self.assertEqual(result["history"], expected)
                self.assertEqual(process_image(self.source, "", expected)["preview"], result["preview"])
        for query in ("enhance contrast and diagnose a tumor", "do not invert", "threshold at 500",
                      "window center 40 width 0", "window center 40 width 400", "undo"):
            with self.subTest(query=query), self.assertRaises(ImageRequestError):
                process_image(self.source, query)
        for history in (["Remove a tumor"], ["Reset"], {}, [1], ["Invert"] * (MAX_EDITS + 1)):
            with self.assertRaises(ImageRequestError):
                process_image(self.source, history=history)
        with self.assertRaises(ImageRequestError):
            process_image(self.source, "invert", ["Invert"] * MAX_EDITS)

    def test_multiframe_and_dimension_limits_before_processing(self):
        stream = io.BytesIO()
        frame = Image.new("L", (4, 4))
        frame.save(stream, format="TIFF", save_all=True, append_images=[frame])
        with self.assertRaisesRegex(ImageRequestError, "single-frame"):
            process_image(stream.getvalue())
        with patch("medical_imaging.MAX_PIXELS", 5), self.assertRaisesRegex(ImageRequestError, "pixels"):
            process_image(self.source)


class EndpointTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from fastapi.testclient import TestClient
        from api_server import app
        cls.client = TestClient(app)

    def test_stateless_followup_and_validation(self):
        source = raster(np.array([[2, 4]], dtype=np.uint8))
        files = {"file": ("scan.png", source, "image/png")}
        response = self.client.post("/api/medical-image", files=files, data={"query": "invert"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["cache-control"], "no-store")
        history = response.json()["history"]
        stats = self.client.post("/api/medical-image", files=files, data={
            "query": "what is the mean intensity?", "history": json.dumps(history)})
        self.assertEqual(stats.json()["statistics"]["mean"], 252)
        fresh = self.client.post("/api/medical-image", files=files)
        self.assertEqual(fresh.json()["statistics"]["mean"], 3)
        for data in ({"query": "unknown operation"}, {"history": "not JSON"}, {"history": "[false]"}):
            self.assertEqual(self.client.post("/api/medical-image", files=files, data=data).status_code, 422)
        self.assertEqual(self.client.get("/api/health").json()["status"], "ok")
        with patch("api_server.MAX_BYTES", 3):
            self.assertEqual(self.client.post("/api/medical-image", files=files).status_code, 413)


if __name__ == "__main__":
    unittest.main()

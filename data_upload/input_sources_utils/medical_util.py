"""Streamlit interface for the same processing engine used by the REST API."""

import base64
import json
from pathlib import Path

import streamlit as st

from medical_imaging import ImageRequestError, SUGGESTIONS, process_image

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "frontend" / "public"
SAMPLES = json.loads((ROOT / "demodata" / "medical_samples.json").read_text(encoding="utf-8"))


def png_bytes(result):
    return base64.b64decode(result["preview"].split(",", 1)[1])


def show_sample_picker(memory, log):
    with st.expander("Medical imaging demos"):
        sample = st.selectbox("Sample image", SAMPLES, format_func=lambda option: option["title"])
        stem = sample["id"]
        original_path = PUBLIC / ("resolution-phantom.png" if stem == "phantom" else f"demo/scans/{stem}.png")
        left, right = st.columns(2)
        left.image(str(original_path), caption="Original")
        right.image(str(PUBLIC / "demo" / "scans" / f"{stem}-result.png"), caption="Model estimate" if "referenceSlice" in sample else "Processed")
        st.caption(sample["instruction"])
        if "source" in sample:
            st.caption(f"[{sample['credit']}]({sample['source']}) · [{sample['license']}]({sample['licenseUrl']})")
        open_original = left.button("Open original", key="demo_original")
        run_demo = right.button("Run demo", key="demo_apply")
        if open_original or run_demo:
            source = original_path.read_bytes()
            original = process_image(source)
            result = process_image(source, sample["instruction"]) if run_demo else original
            title = f"{sample['title']}.png"
            memory["medical_scan"] = {"id": f"demo-{stem}", "name": title, "source": source,
                                      "original": png_bytes(original), "result": result}
            memory["picker"] = memory.get("picker", 0) + 1
            log.append((title, "Opened image", original["response"]))
            if run_demo:
                log.append((title, sample["instruction"], result["response"]))
            st.rerun()


def show_medical_workspace(memory):
    st.title("Medical imaging")
    st.caption("Image processing and measurement for exploration. Clinical interpretation requires a qualified reader.")
    upload = st.file_uploader("Choose a medical image", type=["png", "jpg", "jpeg", "tif", "tiff", "dcm", "dicom"],
                              key=f"scan_{memory.get('picker', 0)}", help="Up to 32 MiB. DICOM must be a single uncompressed grayscale frame.")
    scan = memory.get("medical_scan")
    log = memory.setdefault("image_log", [])
    show_sample_picker(memory, log)
    if log:
        with st.expander("Processing history"):
            for name, instruction, response in log:
                st.caption(name)
                st.write(instruction, "—", response)
    if upload is None and scan is None:
        return
    if upload is not None and (scan is None or scan["id"] != upload.file_id):
        try:
            result = process_image(upload.getvalue())
        except ImageRequestError as exc:
            st.error(str(exc))
            return
        scan = {"id": upload.file_id, "name": upload.name, "source": upload.getvalue(), "original": png_bytes(result), "result": result}
        memory["medical_scan"] = scan
        log.append((upload.name, "Opened image", result["response"]))

    if st.button("Close image"):
        memory.pop("medical_scan", None)
        memory["picker"] = memory.get("picker", 0) + 1
        st.rerun()
    result = scan["result"]
    st.caption(f"{result['format']} · {result['width']} × {result['height']} px")
    original, current = st.columns(2)
    original.image(scan["original"], caption="Original display")
    if result["history"]:
        current.image(png_bytes(result), caption="Processed image")
        st.caption(" → ".join(result["history"]))
    st.write(result["response"])
    if result["histogram"]:
        st.bar_chart(result["histogram"], x_label="Display intensity", y_label="Pixel count")
    query = st.chat_input("Ask about this image or describe an edit", max_chars=300)
    suggestions = [*SUGGESTIONS]
    confirmed = result.get("brainMriConfirmed", False)
    if result.get("tumorMode") in ("reference", "confirm"):
        st.caption("Brain MRI tumor outlining is a research tool. It can miss tumors or mark healthy tissue.")
        if not confirmed:
            confirmed = st.checkbox("This is a contrast-enhanced T1 brain MRI slice", key=f"protocol_{scan['id']}")
        if confirmed:
            suggestions.insert(0, "Circle the tumor")
        if result["tumorMode"] == "reference":
            suggestions.insert(1, "Show reference outline")
        if result.get("annotation"):
            st.caption("Published outline" if result["annotation"]["kind"] == "reference" else "Model estimate")
    if result["format"] == "DICOM":
        suggestions.append("Window center 40 width 400")
    if result["history"]:
        suggestions.extend(["Undo", "Reset"])
    columns = st.columns(3)
    for index, suggestion in enumerate(suggestions):
        if columns[index % 3].button(suggestion, key=f"medical_{suggestion}"):
            query = suggestion
    if query:
        try:
            scan["result"] = process_image(scan["source"], query, result["history"], confirmed)
            log.append((scan["name"], query, scan["result"]["response"]))
            st.rerun()
        except ImageRequestError as exc:
            st.error(str(exc))
    st.download_button("Download PNG", png_bytes(result), file_name="image-result.png", mime="image/png")

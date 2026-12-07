"""Browser workspaces live in this API process. The browser holds only a random key."""

import secrets
from threading import Lock

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from medical_imaging import ImageRequestError, MAX_BYTES, process_image

router = APIRouter(prefix="/api/workspace")


def new_state():
    return {"df": None, "schema": None, "sensitive_cols": [], "mask_sensitive": False,
            "messages": [], "transcript": [], "query_cache": {}, "upload": None,
            "rag_results": [], "scan": None, "source": None, "image_log": [],
            "image_lock": Lock(), "revision": 0}


workspaces = {}
legacy = new_state()


def workspace(x_workspace: str = Header(default="")):
    if x_workspace not in workspaces:
        raise HTTPException(410, "This workspace has ended.")
    return workspaces[x_workspace]


def data_state(x_workspace: str = Header(default="")):
    # Existing API clients without a browser workspace keep their original scope.
    return workspace(x_workspace) if x_workspace else legacy


def snapshot(state):
    return {"messages": list(state["transcript"]), "upload": state["upload"],
            "ragResults": list(state["rag_results"]), "scan": state["scan"],
            "imageLog": list(state["image_log"]), "maskSensitive": state["mask_sensitive"],
            "revision": state["revision"]}


@router.post("")
def create_workspace():
    key = secrets.token_urlsafe(32)
    state = new_state()
    workspaces[key] = state
    return JSONResponse({"key": key, **snapshot(state)}, headers={"Cache-Control": "no-store"})


@router.get("")
def restore_workspace(state: dict = Depends(workspace)):
    return JSONResponse(snapshot(state), headers={"Cache-Control": "no-store"})


def record_exchange(state, query, result):
    result_message = {key: value for key, value in result.items() if key in
                      ("intent", "chart_data", "chart_type", "chart_keys", "table_data", "trust_layer", "cached")}
    pair = [{"role": "user", "content": query},
            {"role": "assistant", "content": result["response"], **result_message}]
    state["messages"].extend(pair)
    state["transcript"].extend(pair)
    state["revision"] += 1
    return result


class Notice(BaseModel):
    content: str = Field(max_length=16000)
    intent: str = Field(max_length=32)
    query: str = Field(default="", max_length=16000)


@router.post("/notice")
def save_notice(note: Notice, state: dict = Depends(workspace)):
    if note.query:
        record_exchange(state, note.query, {"response": note.content, "intent": note.intent})
    else:
        state["transcript"].append({"role": "assistant", "content": note.content, "intent": note.intent})
        state["revision"] += 1
    return {"ok": True}


@router.post("/image")
def update_image(file: UploadFile | None = File(None), query: str = Form(""),
                 version: str = Form(""), brain_mri: bool = Form(False), state: dict = Depends(workspace)):
    with state["image_lock"]:
        scan = state["scan"]
        if file is not None:
            if version != (scan["version"] if scan else ""):
                raise HTTPException(409, "The image changed. Refresh the workspace and retry.")
            if file.size is not None and file.size > MAX_BYTES:
                raise HTTPException(413, "Choose an image up to 32 MiB.")
            source = file.file.read(MAX_BYTES + 1)
            if len(source) > MAX_BYTES:
                raise HTTPException(413, "Choose an image up to 32 MiB.")
            name = file.filename or "Image"
            history = []
        else:
            if not scan or scan["version"] != version:
                raise HTTPException(409, "The image changed. Refresh the workspace and retry.")
            source, name, history = state["source"], scan["name"], scan["result"]["history"]
            brain_mri = brain_mri or scan["result"].get("brainMriConfirmed", False)
        try:
            result = process_image(source, query, history, brain_mri)
        except ImageRequestError as exc:
            raise HTTPException(422, str(exc))
        original = scan["original"] if file is None else (process_image(source)["preview"] if query else result["preview"])
        scan = {"name": name, "version": secrets.token_hex(12), "original": original,
                "result": result, "query": query}
        entry = {"name": name, "query": query or "Opened image", "response": result["response"]}
        state["source"], state["scan"] = source, scan
        state["image_log"].append(entry)
        state["revision"] += 1
        return JSONResponse({"scan": scan, "entry": entry}, headers={"Cache-Control": "no-store"})


@router.delete("/image")
def close_image(version: str, state: dict = Depends(workspace)):
    with state["image_lock"]:
        if state["scan"] and state["scan"]["version"] != version:
            raise HTTPException(409, "The image changed. Refresh the workspace and retry.")
        state["source"], state["scan"] = None, None
        state["revision"] += 1
        return {"ok": True}

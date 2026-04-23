import json
import os
import time
import uuid
import shutil
from pathlib import Path
from aiohttp import web
from .db import WorkflowDB

# ── State ───────────────────────────────────────────────────
_config_path = None
_db = None


def _settings_path():
    global _config_path
    if _config_path is None:
        # Store settings in ComfyUI user directory (user/default/)
        # so they persist even when the plugin directory is mirrored/synced.
        try:
            import folder_paths
            user_dir = folder_paths.get_user_directory()
            wb_dir = os.path.join(user_dir, "flow-hub")
            os.makedirs(wb_dir, exist_ok=True)
            _config_path = os.path.join(wb_dir, "settings.json")
        except Exception:
            # Fallback to plugin directory if folder_paths is unavailable
            _config_path = os.path.join(os.path.dirname(__file__), ".settings.json")
    return _config_path


def _load_settings():
    p = _settings_path()
    if os.path.isfile(p):
        try:
            with open(p, "r", encoding="utf-8") as f:
                return json.load(f)
        except (json.JSONDecodeError, OSError):
            pass
    return {}


def _save_settings(data):
    with open(_settings_path(), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


def _env_publish_workflow_folder():
    """Return the first valid path from FLOW_HUB_PUBLISH_PATH."""
    raw = os.environ.get("FLOW_HUB_PUBLISH_PATH", "").strip()
    if not raw:
        return None
    candidates = [p.strip().strip('"') for p in raw.split(os.pathsep) if p.strip()]
    if not candidates:
        return None
    return candidates[0]


def _env_personal_workflow_folder():
    """Return the first valid path from FLOW_HUB_PERSONAL_PATH."""
    raw = os.environ.get("FLOW_HUB_PERSONAL_PATH", "").strip()
    if not raw:
        return None
    candidates = [p.strip().strip('"') for p in raw.split(os.pathsep) if p.strip()]
    if not candidates:
        return None
    return candidates[0]


DEFAULT_AUTHOR_FALLBACK = "Flower"


def _env_author():
    """Return author from FLOW_HUB_AUTHOR."""
    raw = os.environ.get("FLOW_HUB_AUTHOR", "").strip().strip('"')
    return raw or None


def _resolve_default_author():
    """Resolve the effective default author.

    Priority: FLOW_HUB_AUTHOR env var > saved settings value > built-in fallback.
    """
    env = _env_author()
    if env:
        return env
    saved = (_load_settings().get("default_author") or "").strip()
    if saved:
        return saved
    return DEFAULT_AUTHOR_FALLBACK


def get_publish_workflow_folder():
    env_folder = _env_publish_workflow_folder()
    if env_folder:
        if not os.path.isdir(env_folder):
            try:
                os.makedirs(env_folder, exist_ok=True)
            except OSError:
                pass
        if os.path.isdir(env_folder):
            return env_folder

    settings = _load_settings()
    folder = settings.get("publish_workflow_folder", "")
    if folder and os.path.isdir(folder):
        return folder
    # Default: ComfyUI root / workflows
    import folder_paths
    default = os.path.join(folder_paths.base_path, "workflows")
    os.makedirs(default, exist_ok=True)
    return default


def get_personal_workflow_folder():
    env_folder = _env_personal_workflow_folder()
    if env_folder:
        if not os.path.isdir(env_folder):
            try:
                os.makedirs(env_folder, exist_ok=True)
            except OSError:
                pass
        if os.path.isdir(env_folder):
            return env_folder

    settings = _load_settings()
    folder = settings.get("personal_workflow_folder", "")
    if folder and os.path.isdir(folder):
        return folder

    import folder_paths
    default = os.path.join(folder_paths.get_user_directory(), "default", "workflows")
    os.makedirs(default, exist_ok=True)
    return default


def get_db():
    global _db
    folder = get_publish_workflow_folder()
    if _db is None or _db.workflow_folder != folder or not os.path.isfile(_db.db_path):
        _db = WorkflowDB(folder)
        _db.initialize()
    return _db


# ── API Handlers ────────────────────────────────────────────

async def list_workflows(request):
    query = request.rel_url.query.get("query", None)
    updated_by = request.rel_url.query.get("updated_by", None)
    tags = request.rel_url.query.get("tags", None)
    category = request.rel_url.query.get("category", None)
    sort_by = request.rel_url.query.get("sort_by", "updated_at")
    sort_order = request.rel_url.query.get("sort_order", "desc")
    try:
        page = int(request.rel_url.query.get("page", 1))
    except ValueError:
        page = 1
    try:
        limit = min(int(request.rel_url.query.get("limit", 50)), 200)
    except ValueError:
        limit = 50

    try:
        db = get_db()
        result = db.list_workflows(
            query=query, updated_by=updated_by, tags=tags,
            category=category, page=page, limit=limit,
            sort_by=sort_by, sort_order=sort_order,
        )
        return web.json_response(result)
    except Exception as e:
        return web.json_response({"error": f"Database error: {e}"}, status=500)


async def get_workflow(request):
    try:
        wid = int(request.match_info["id"])
    except (ValueError, KeyError):
        return web.json_response({"error": "Invalid workflow ID"}, status=400)

    try:
        db = get_db()
        wf = db.get_workflow(wid)
        if wf is None:
            return web.json_response({"error": "Workflow not found"}, status=404)
        return web.json_response(wf)
    except Exception as e:
        return web.json_response({"error": f"Database error: {e}"}, status=500)


async def create_workflow(request):
    try:
        data = await request.json()
    except json.JSONDecodeError:
        return web.json_response({"error": "Invalid JSON body"}, status=400)

    required = ["filename", "workflow_json", "category"]
    for field in required:
        if field not in data:
            return web.json_response({"error": f"Missing field: {field}"}, status=400)

    db = get_db()
    # Author fields are managed by the server: always derived from the
    # effective default author (env override > saved settings > "Flower").
    # Client-supplied values are ignored to keep this single source of truth.
    effective_author = _resolve_default_author()
    created_by = effective_author
    updated_by = effective_author
    wf = db.create_workflow(
        filename=data["filename"],
        name=data.get("name", data["filename"]),
        category=data["category"],
        description=data.get("description", ""),
        created_by=created_by,
        updated_by=updated_by,
        tags=data.get("tags", []),
        workflow_json=data["workflow_json"],
    )
    if wf is None:
        return web.json_response({"error": "Workflow with this filepath already exists"}, status=409)
    return web.json_response(wf, status=201)


async def update_workflow(request):
    try:
        wid = int(request.match_info["id"])
    except (ValueError, KeyError):
        return web.json_response({"error": "Invalid workflow ID"}, status=400)
    try:
        data = await request.json()
    except json.JSONDecodeError:
        return web.json_response({"error": "Invalid JSON body"}, status=400)

    db = get_db()
    # Author fields are managed by the server. updated_by is always set to the
    # effective default author. created_by is preserved as-is, but back-filled
    # for legacy entries that were saved with an empty value.
    data.pop("created_by", None)
    effective_author = _resolve_default_author()
    data["updated_by"] = effective_author
    existing = db.get_workflow(wid)
    if existing is not None and not (existing.get("created_by") or "").strip():
        data["created_by"] = effective_author
    try:
        wf = db.update_workflow(wid, **data)
    except ValueError as e:
        return web.json_response({"error": str(e)}, status=409)
    if wf is None:
        return web.json_response({"error": "Workflow not found"}, status=404)
    return web.json_response(wf)


async def delete_workflow(request):
    try:
        wid = int(request.match_info["id"])
    except (ValueError, KeyError):
        return web.json_response({"error": "Invalid workflow ID"}, status=400)

    db = get_db()
    existing = db.get_workflow(wid)
    if existing is None:
        return web.json_response({"error": "Workflow not found"}, status=404)

    delete_file = False
    try:
        data = await request.json()
        delete_file = bool(data.get("delete_file", False))
    except (json.JSONDecodeError, Exception):
        pass

    if delete_file:
        db.delete_workflow(wid, delete_file=True)
    else:
        db.deactivate_workflow(wid)

    return web.json_response({"success": True})


async def get_settings(request):
    settings = _load_settings()
    personal_env = _env_personal_workflow_folder()
    env_folder = _env_publish_workflow_folder()
    personal_explicit = (
        personal_env if (personal_env and os.path.isdir(personal_env))
        else settings.get("personal_workflow_folder", "")
    )
    publish_explicit = (
        env_folder if (env_folder and os.path.isdir(env_folder))
        else settings.get("publish_workflow_folder", "")
    )
    # Personal always resolves to a default, so fill it if empty
    if not personal_explicit or not os.path.isdir(personal_explicit):
        personal_explicit = get_personal_workflow_folder()
    personal_configured = bool(personal_explicit and os.path.isdir(personal_explicit))
    publish_configured = bool(publish_explicit and os.path.isdir(publish_explicit))
    configured = personal_configured or publish_configured
    has_flow_hub = (
        os.path.isdir(os.path.join(publish_explicit, ".flow_hub"))
    ) if publish_configured else False
    has_workflows = False
    if publish_configured and not has_flow_hub:
        for root_dir, dirs, files in os.walk(publish_explicit):
            rel = os.path.relpath(root_dir, publish_explicit)
            if rel.startswith(".flow_hub"):
                dirs.clear()
                continue
            if any(f.lower().endswith(".json") for f in files):
                has_workflows = True
                break
    return web.json_response({
        "publish_workflow_folder": publish_explicit if publish_configured else "",
        "personal_workflow_folder": personal_explicit,
        "personal_bookmarks": settings.get("personal_bookmarks", []),
        "default_author": _resolve_default_author(),
        "publish_folder_locked": bool(env_folder),
        "personal_folder_locked": bool(personal_env),
        "author_locked": bool(_env_author()),
        "configured": configured,
        "publish_configured": publish_configured,
        "personal_configured": personal_configured,
        "has_flow_hub": has_flow_hub,
        "has_workflows": has_workflows,
    })


async def update_settings(request):
    try:
        data = await request.json()
    except json.JSONDecodeError:
        return web.json_response({"error": "Invalid JSON body"}, status=400)

    settings = _load_settings()
    changed = False
    publish_folder_changed = False

    if "publish_workflow_folder" in data:
        if _env_publish_workflow_folder():
            return web.json_response(
                {"error": "Publish workflow folder is locked by FLOW_HUB_PUBLISH_PATH environment variable"},
                status=400,
            )
        new_folder = (data.get("publish_workflow_folder") or "").strip()
        if not new_folder:
            return web.json_response({"error": "publish_workflow_folder is required"}, status=400)
        if not os.path.isdir(new_folder):
            return web.json_response({"error": "Folder does not exist"}, status=400)
        current = settings.get("publish_workflow_folder", "")
        if current != new_folder:
            settings["publish_workflow_folder"] = new_folder
            changed = True
            publish_folder_changed = True

    if "personal_workflow_folder" in data:
        if _env_personal_workflow_folder():
            return web.json_response(
                {"error": "Personal workflow folder is locked by FLOW_HUB_PERSONAL_PATH environment variable"},
                status=400,
            )
        new_folder = (data.get("personal_workflow_folder") or "").strip()
        if not new_folder:
            return web.json_response({"error": "personal_workflow_folder is required"}, status=400)
        if not os.path.isdir(new_folder):
            return web.json_response({"error": "Folder does not exist"}, status=400)
        if settings.get("personal_workflow_folder", "") != new_folder:
            settings["personal_workflow_folder"] = new_folder
            changed = True

    if "personal_bookmarks" in data:
        bookmarks = data.get("personal_bookmarks")
        if not isinstance(bookmarks, list):
            return web.json_response({"error": "personal_bookmarks must be a list"}, status=400)
        cleaned = []
        for item in bookmarks:
            if isinstance(item, str):
                v = item.strip()
                if v:
                    cleaned.append(v)
        settings["personal_bookmarks"] = cleaned
        changed = True

    if "default_author" in data:
        if _env_author():
            return web.json_response(
                {"error": "Default author is locked by FLOW_HUB_AUTHOR environment variable"},
                status=400,
            )
        new_author = (data.get("default_author") or "").strip()
        if settings.get("default_author", "") != new_author:
            settings["default_author"] = new_author
            changed = True

    if changed:
        _save_settings(settings)

    if publish_folder_changed:
        global _db
        _db = None  # Force re-init on next access
        get_db()

    return web.json_response({
        "publish_workflow_folder": settings.get("publish_workflow_folder", ""),
        "personal_workflow_folder": settings.get("personal_workflow_folder", ""),
        "personal_bookmarks": settings.get("personal_bookmarks", []),
        "default_author": _resolve_default_author(),
    })


async def scan_folder(request):
    try:
        db = get_db()
        result = db.scan_folder()
        return web.json_response(result)
    except Exception as e:
        return web.json_response({"error": f"Scan error: {e}"}, status=500)


async def pick_folder(request):
    """Open a native OS folder dialog and return the selected path."""
    import asyncio
    import sys
    import subprocess

    loop = asyncio.get_running_loop()

    def _pick_folder():
        # Windows: use PowerShell's FolderBrowserDialog (reliable, no tkinter dependency)
        if sys.platform == "win32":
            try:
                ps_script = (
                    "Add-Type -AssemblyName System.Windows.Forms;"
                    "$f = New-Object System.Windows.Forms.Form;"
                    "$f.TopMost = $true;"
                    "$f.ShowInTaskbar = $false;"
                    "$f.WindowState = 'Minimized';"
                    "$f.Show();"
                    "$f.Hide();"
                    "$d = New-Object System.Windows.Forms.FolderBrowserDialog;"
                    "$d.Description = 'Select Workflow Folder';"
                    "$d.RootFolder = 'MyComputer';"
                    "if ($d.ShowDialog($f) -eq 'OK') { $d.SelectedPath };"
                    "$f.Dispose()"
                )
                result = subprocess.run(
                    ["powershell", "-NoProfile", "-WindowStyle", "Hidden",
                     "-Command", ps_script],
                    capture_output=True, text=True, timeout=120,
                )
                path = result.stdout.strip()
                if path:
                    return path
            except Exception:
                pass

        # Fallback: tkinter (macOS / Linux / Windows if PowerShell fails)
        try:
            import tkinter as tk
            from tkinter import filedialog
            root = tk.Tk()
            root.withdraw()
            try:
                root.attributes("-topmost", True)
            except Exception:
                pass
            folder = filedialog.askdirectory(
                title="Select Workflow Folder",
                mustexist=True,
            )
            root.destroy()
            return folder or ""
        except Exception:
            return ""

    path = await loop.run_in_executor(None, _pick_folder)
    return web.json_response({"path": path})


async def check_folder(request):
    """Check if a folder exists, has Flow Hub metadata, and has workflow JSONs."""
    folder = request.rel_url.query.get("path", "").strip()
    if not folder:
        return web.json_response({"error": "path is required"}, status=400)
    exists = os.path.isdir(folder)
    has_flow_hub = (
        os.path.isdir(os.path.join(folder, ".flow_hub"))
    ) if exists else False
    has_workflows = False
    if exists and not has_flow_hub:
        for root_dir, dirs, files in os.walk(folder):
            rel = os.path.relpath(root_dir, folder)
            if rel.startswith(".flow_hub"):
                dirs.clear()
                continue
            if any(f.lower().endswith(".json") for f in files):
                has_workflows = True
                break
    return web.json_response({
        "exists": exists,
        "has_flow_hub": has_flow_hub,
        "has_workflows": has_workflows,
    })


async def list_categories(request):
    try:
        db = get_db()
        cats = db.list_categories()
        return web.json_response(cats)
    except Exception as e:
        return web.json_response({"error": f"Database error: {e}"}, status=500)


async def list_tags(request):
    try:
        db = get_db()
        tags = db.list_tags()
        return web.json_response(tags)
    except Exception as e:
        return web.json_response({"error": f"Database error: {e}"}, status=500)


async def create_category(request):
    try:
        data = await request.json()
    except json.JSONDecodeError:
        return web.json_response({"error": "Invalid JSON body"}, status=400)

    cat_type = data.get("type", "")
    name = data.get("name", "").strip()
    parent_id = data.get("parent_id")
    created_by = data.get("created_by", "")

    if cat_type not in ("main", "sub"):
        return web.json_response({"error": "type must be 'main' or 'sub'"}, status=400)
    if not name:
        return web.json_response({"error": "name is required"}, status=400)
    if cat_type == "sub" and not parent_id:
        return web.json_response({"error": "parent_id is required for subcategories"}, status=400)

    db = get_db()
    try:
        cat = db.create_category(cat_type, name, parent_id, created_by)
    except ValueError as e:
        return web.json_response({"error": str(e)}, status=400)

    if cat is None:
        return web.json_response({"error": "Category already exists"}, status=409)
    return web.json_response(cat, status=201)


async def delete_category(request):
    try:
        cid = int(request.match_info["id"])
    except (ValueError, KeyError):
        return web.json_response({"error": "Invalid category ID"}, status=400)
    db = get_db()
    db.delete_category(cid)
    return web.json_response({"success": True})


async def check_duplicate(request):
    category = request.rel_url.query.get("category", "")
    filename = request.rel_url.query.get("filename", "")
    if not filename:
        return web.json_response({"error": "filename is required"}, status=400)
    db = get_db()
    dup = db.check_duplicate(category, filename)
    return web.json_response(dup if dup else {"duplicate": False})


async def poll(request):
    try:
        db = get_db()
        info = db.get_change_info()
        return web.json_response(info)
    except Exception as e:
        return web.json_response({"error": f"Database error: {e}"}, status=500)


async def check_nodes(request):
    """Check which node types from the given list are missing."""
    try:
        data = await request.json()
    except json.JSONDecodeError:
        return web.json_response({"error": "Invalid JSON body"}, status=400)

    node_types = data.get("node_types", [])
    if not isinstance(node_types, list):
        return web.json_response({"error": "node_types must be a list"}, status=400)

    available = set()
    try:
        import nodes
        available = set(nodes.NODE_CLASS_MAPPINGS.keys())
    except Exception:
        # If we can't import nodes, return empty (can't check)
        return web.json_response({"missing": [], "available_count": 0})

    missing = [nt for nt in node_types if nt not in available]
    return web.json_response({
        "missing": missing,
        "available_count": len(available),
    })


async def publish_current_workflow(request):
    try:
        data = await request.json()
    except json.JSONDecodeError:
        return web.json_response({"error": "Invalid JSON body"}, status=400)

    if "workflow_json" not in data:
        return web.json_response({"error": "Missing workflow_json"}, status=400)

    name = data.get("name", "Untitled Workflow")
    category = data.get("category", "")

    if not category:
        return web.json_response({"error": "category is required"}, status=400)

    safe_name = name.replace(" ", "_")
    filename = safe_name + ".json"

    # Author fields are managed by the server, derived from the effective
    # default author (env override > saved settings > "Flower"). Client
    # values are ignored to keep this single source of truth.
    effective_author = _resolve_default_author()
    created_by = effective_author
    updated_by = effective_author

    db = get_db()
    wf = db.create_workflow(
        filename=filename,
        name=name,
        category=category,
        description=data.get("description", ""),
        created_by=created_by,
        updated_by=updated_by,
        tags=data.get("tags", []),
        workflow_json=data["workflow_json"],
    )
    if wf is None:
        # filepath collision — append timestamp
        ts = str(int(time.time()))
        filename = safe_name + f"_{ts}.json"
        wf = db.create_workflow(
            filename=filename,
            name=name,
            category=category,
            description=data.get("description", ""),
            created_by=created_by,
            updated_by=updated_by,
            tags=data.get("tags", []),
            workflow_json=data["workflow_json"],
        )
    return web.json_response(wf, status=201)


def _safe_personal_abs(rel_path):
    base = os.path.normpath(get_personal_workflow_folder())
    rel = (rel_path or "").replace("\\", "/").strip().lstrip("/")
    full = os.path.normpath(os.path.join(base, rel.replace("/", os.sep)))

    base_real = os.path.realpath(os.path.abspath(base))
    full_real = os.path.realpath(os.path.abspath(full))
    base_cmp = os.path.normcase(base_real)
    full_cmp = os.path.normcase(full_real)
    try:
        within_base = os.path.commonpath([base_cmp, full_cmp]) == base_cmp
    except ValueError:
        within_base = False
    if not within_base:
        raise ValueError("Path traversal detected")
    return base, full_real, rel


def _build_personal_tree(base):
    base_path = Path(base)

    def _walk(path_obj):
        children = []
        try:
            entries = sorted(path_obj.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))
        except OSError:
            entries = []
        for entry in entries:
            if entry.name.startswith(".flow_hub"):
                continue
            rel = entry.relative_to(base_path).as_posix()
            if entry.is_dir():
                children.append({
                    "type": "folder",
                    "name": entry.name,
                    "path": rel,
                    "children": _walk(entry),
                })
            elif entry.suffix.lower() == ".json":
                children.append({
                    "type": "workflow",
                    "name": entry.name,
                    "path": rel,
                })
        return children

    return _walk(base_path)


async def personal_tree(request):
    base = get_personal_workflow_folder()
    return web.json_response({
        "root": base,
        "tree": _build_personal_tree(base),
    })


async def personal_get_workflow(request):
    rel = request.rel_url.query.get("path", "").strip()
    if not rel:
        return web.json_response({"error": "path is required"}, status=400)
    try:
        _, abs_path, clean_rel = _safe_personal_abs(rel)
    except ValueError:
        return web.json_response({"error": "Invalid path"}, status=400)
    if not os.path.isfile(abs_path):
        return web.json_response({"error": "Workflow not found"}, status=404)
    if not abs_path.lower().endswith(".json"):
        return web.json_response({"error": "Only .json workflows are supported"}, status=400)

    try:
        with open(abs_path, "r", encoding="utf-8") as f:
            content = f.read()
            parsed = json.loads(content)
    except (OSError, json.JSONDecodeError):
        return web.json_response({"error": "Invalid workflow JSON"}, status=400)

    filename = os.path.basename(abs_path)
    name = filename[:-5] if filename.lower().endswith(".json") else filename
    return web.json_response({
        "id": -1,
        "filename": filename,
        "filepath": clean_rel,
        "category": "",
        "name": name,
        "description": "",
        "created_by": "",
        "updated_by": "",
        "tags": "[]",
        "created_at": "",
        "updated_at": "",
        "is_active": 1,
        "thumbnail": "",
        "workflow_json": parsed,
        "scope": "personal",
        "source_path": clean_rel,
    })


async def personal_mkdir(request):
    try:
        data = await request.json()
    except json.JSONDecodeError:
        return web.json_response({"error": "Invalid JSON body"}, status=400)
    parent = (data.get("parent_path") or "").strip()
    name = data.get("name") or ""
    if not name:
        return web.json_response({"error": "name is required"}, status=400)
    if any(c in name for c in ['\\', '/', '*', '?', '"', '<', '>', '|', ':']):
        return web.json_response({"error": "Invalid folder name"}, status=400)
    rel = f"{parent}/{name}" if parent else name
    try:
        _, abs_path, clean_rel = _safe_personal_abs(rel)
        os.makedirs(abs_path, exist_ok=False)
    except FileExistsError:
        return web.json_response({"error": "Folder already exists"}, status=409)
    except (OSError, ValueError):
        return web.json_response({"error": "Failed to create folder"}, status=400)
    return web.json_response({"success": True, "path": clean_rel})


async def personal_move(request):
    try:
        data = await request.json()
    except json.JSONDecodeError:
        return web.json_response({"error": "Invalid JSON body"}, status=400)
    src = (data.get("source_path") or "").strip()
    target_dir = (data.get("target_dir") or "").strip()
    if not src:
        return web.json_response({"error": "source_path is required"}, status=400)
    try:
        _, src_abs, src_rel = _safe_personal_abs(src)
        _, dst_dir_abs, dst_dir_rel = _safe_personal_abs(target_dir)
    except ValueError:
        return web.json_response({"error": "Invalid path"}, status=400)
    if not os.path.exists(src_abs):
        return web.json_response({"error": "Source not found"}, status=404)
    if not os.path.isdir(dst_dir_abs):
        return web.json_response({"error": "Target directory not found"}, status=404)
    dst_rel = f"{dst_dir_rel}/{os.path.basename(src_rel)}" if dst_dir_rel else os.path.basename(src_rel)
    try:
        _, dst_abs, dst_rel = _safe_personal_abs(dst_rel)
        if os.path.exists(dst_abs):
            return web.json_response({"error": "Target already exists"}, status=409)
        shutil.move(src_abs, dst_abs)
    except (OSError, ValueError):
        return web.json_response({"error": "Move failed"}, status=400)
    return web.json_response({"success": True, "path": dst_rel})


async def personal_rename(request):
    try:
        data = await request.json()
    except json.JSONDecodeError:
        return web.json_response({"error": "Invalid JSON body"}, status=400)

    src = (data.get("source_path") or "").strip()
    new_name = data.get("new_name")
    if not src:
        return web.json_response({"error": "source_path is required"}, status=400)
    if not isinstance(new_name, str):
        return web.json_response({"error": "new_name is required"}, status=400)
    if new_name == "":
        return web.json_response({"error": "new_name is required"}, status=400)
    if any(c in new_name for c in ['\\', '/', '*', '?', '"', '<', '>', '|', ':']):
        return web.json_response({"error": "Invalid name"}, status=400)

    try:
        _, src_abs, src_rel = _safe_personal_abs(src)
    except ValueError:
        return web.json_response({"error": "Invalid source_path"}, status=400)
    if not os.path.exists(src_abs):
        return web.json_response({"error": "Source not found"}, status=404)

    parent_rel = os.path.dirname(src_rel).replace("\\", "/")
    final_name = new_name
    if os.path.isfile(src_abs) and not final_name.lower().endswith(".json"):
        final_name += ".json"
    dst_rel = f"{parent_rel}/{final_name}" if parent_rel else final_name

    try:
        _, dst_abs, clean_dst_rel = _safe_personal_abs(dst_rel)
    except ValueError:
        return web.json_response({"error": "Invalid target name"}, status=400)

    if src_abs == dst_abs:
        return web.json_response({"success": True, "path": clean_dst_rel})
    if os.path.exists(dst_abs):
        return web.json_response({"error": "Target already exists"}, status=409)

    try:
        shutil.move(src_abs, dst_abs)
    except OSError:
        return web.json_response({"error": "Rename failed"}, status=400)

    return web.json_response({"success": True, "path": clean_dst_rel})


async def personal_delete(request):
    try:
        data = await request.json()
    except json.JSONDecodeError:
        return web.json_response({"error": "Invalid JSON body"}, status=400)

    rel = (data.get("path") or "").strip()
    if not rel:
        return web.json_response({"error": "path is required"}, status=400)

    try:
        _, abs_path, clean_rel = _safe_personal_abs(rel)
    except ValueError:
        return web.json_response({"error": "Invalid path"}, status=400)

    if not os.path.exists(abs_path):
        return web.json_response({"error": "Path not found"}, status=404)

    try:
        if os.path.isdir(abs_path):
            shutil.rmtree(abs_path)
        else:
            os.remove(abs_path)
    except OSError:
        return web.json_response({"error": "Delete failed"}, status=400)

    return web.json_response({"success": True, "path": clean_rel})


async def personal_save_current(request):
    """Save the current ComfyUI workflow directly into the personal workspace."""
    try:
        data = await request.json()
    except json.JSONDecodeError:
        return web.json_response({"error": "Invalid JSON body"}, status=400)
    name = (data.get("name") or "").strip()
    if not name:
        return web.json_response({"error": "name is required"}, status=400)
    if not name.lower().endswith(".json"):
        name += ".json"
    workflow_json = data.get("workflow_json")
    if not workflow_json:
        return web.json_response({"error": "workflow_json is required"}, status=400)
    target_dir = (data.get("target_dir") or "").strip()
    overwrite = bool(data.get("overwrite", False))
    try:
        base, dst_dir_abs, _ = _safe_personal_abs(target_dir)
    except ValueError:
        return web.json_response({"error": "Invalid target_dir"}, status=400)
    if not os.path.isdir(dst_dir_abs):
        return web.json_response({"error": "Target directory not found"}, status=404)
    dst = os.path.join(dst_dir_abs, name)
    if os.path.exists(dst) and not overwrite:
        return web.json_response({"error": "File already exists", "exists": True}, status=409)
    try:
        raw = json.dumps(workflow_json, indent=2, ensure_ascii=False) if isinstance(workflow_json, dict) else workflow_json
        with open(dst, "w", encoding="utf-8") as f:
            f.write(raw)
    except OSError as exc:
        return web.json_response({"error": f"Write failed: {exc}"}, status=500)
    rel = os.path.relpath(dst, base).replace("\\", "/")
    return web.json_response({"success": True, "path": rel})


async def import_published_to_personal(request):
    try:
        wid = int(request.match_info["id"])
    except (ValueError, KeyError):
        return web.json_response({"error": "Invalid workflow ID"}, status=400)
    try:
        data = await request.json()
    except json.JSONDecodeError:
        data = {}

    target_dir = (data.get("target_dir") or "").strip()
    overwrite = bool(data.get("overwrite", False))
    db = get_db()
    wf = db.get_workflow(wid)
    if wf is None:
        return web.json_response({"error": "Workflow not found"}, status=404)
    try:
        base, dst_dir_abs, dst_dir_rel = _safe_personal_abs(target_dir)
    except ValueError:
        return web.json_response({"error": "Invalid target_dir"}, status=400)
    if not os.path.isdir(dst_dir_abs):
        return web.json_response({"error": "Target directory not found"}, status=404)

    filename = wf.get("filename") or f"{wf.get('name','workflow')}.json"
    dst_abs = os.path.join(dst_dir_abs, filename)
    if os.path.exists(dst_abs) and not overwrite:
        return web.json_response({"error": "Target already exists"}, status=409)
    json_data = wf.get("workflow_json")
    if json_data is None:
        return web.json_response({"error": "Workflow data is empty"}, status=400)
    if isinstance(json_data, str):
        try:
            json_data = json.loads(json_data)
        except json.JSONDecodeError:
            return web.json_response({"error": "Workflow JSON is invalid"}, status=400)
    try:
        with open(dst_abs, "w", encoding="utf-8") as f:
            json.dump(json_data, f, ensure_ascii=False, indent=2)
    except OSError:
        return web.json_response({"error": "Failed to write imported workflow"}, status=500)

    dst_rel = f"{dst_dir_rel}/{filename}" if dst_dir_rel else filename
    return web.json_response({"success": True, "path": dst_rel})


_ALLOWED_THUMB_EXT = {".png", ".jpg", ".jpeg", ".gif", ".webp"}
_MAX_THUMB_SIZE = 5 * 1024 * 1024  # 5 MB


async def upload_thumbnail(request):
    """Upload or replace a thumbnail image for a workflow (multipart/form-data)."""
    try:
        wid = int(request.match_info["id"])
    except (ValueError, KeyError):
        return web.json_response({"error": "Invalid workflow ID"}, status=400)

    db = get_db()
    wf = db.get_workflow(wid)
    if wf is None:
        return web.json_response({"error": "Workflow not found"}, status=404)

    reader = await request.multipart()
    field = await reader.next()
    if field is None or field.name != "thumbnail":
        return web.json_response({"error": "Missing thumbnail field"}, status=400)

    orig_filename = field.filename or "thumb.png"
    ext = os.path.splitext(orig_filename)[1].lower()
    if ext not in _ALLOWED_THUMB_EXT:
        return web.json_response(
            {"error": f"Unsupported image type: {ext}"},
            status=400,
        )

    # Read with size limit
    chunks = []
    total = 0
    while True:
        chunk = await field.read_chunk(8192)
        if not chunk:
            break
        total += len(chunk)
        if total > _MAX_THUMB_SIZE:
            return web.json_response({"error": "Thumbnail too large (max 5 MB)"}, status=400)
        chunks.append(chunk)
    data = b"".join(chunks)
    if not data:
        return web.json_response({"error": "Empty file"}, status=400)

    # Delete old thumbnail if exists
    thumb_dir = db.get_thumbnail_dir()
    if wf.get("thumbnail"):
        old_path = os.path.join(thumb_dir, wf["thumbnail"])
        if os.path.isfile(old_path):
            try:
                os.remove(old_path)
            except OSError:
                pass

    # Save new thumbnail
    thumb_name = f"{wid}_{uuid.uuid4().hex[:8]}{ext}"
    thumb_path = os.path.join(thumb_dir, thumb_name)
    with open(thumb_path, "wb") as f:
        f.write(data)

    db.set_thumbnail(wid, thumb_name)
    return web.json_response({"thumbnail": thumb_name})


async def delete_thumbnail(request):
    """Remove a workflow's thumbnail."""
    try:
        wid = int(request.match_info["id"])
    except (ValueError, KeyError):
        return web.json_response({"error": "Invalid workflow ID"}, status=400)

    db = get_db()
    wf = db.get_workflow(wid)
    if wf is None:
        return web.json_response({"error": "Workflow not found"}, status=404)

    if wf.get("thumbnail"):
        thumb_dir = db.get_thumbnail_dir()
        old_path = os.path.join(thumb_dir, wf["thumbnail"])
        if os.path.isfile(old_path):
            try:
                os.remove(old_path)
            except OSError:
                pass
        db.set_thumbnail(wid, "")

    return web.json_response({"success": True})


async def serve_thumbnail(request):
    """Serve a thumbnail image file."""
    filename = request.match_info["filename"]
    # Prevent path traversal
    if "/" in filename or "\\" in filename or ".." in filename:
        return web.json_response({"error": "Invalid filename"}, status=400)

    db = get_db()
    thumb_dir = db.get_thumbnail_dir()
    filepath = os.path.join(thumb_dir, filename)
    if not os.path.isfile(filepath):
        return web.json_response({"error": "Not found"}, status=404)

    return web.FileResponse(filepath)


# ── Route Registration ──────────────────────────────────────

def register_routes(routes):
    # Static paths first, then dynamic {id} paths
    routes.get("/flow-hub/api/settings")(get_settings)
    routes.put("/flow-hub/api/settings")(update_settings)
    routes.get("/flow-hub/api/poll")(poll)
    routes.post("/flow-hub/api/check-nodes")(check_nodes)
    routes.get("/flow-hub/api/categories")(list_categories)
    routes.post("/flow-hub/api/categories")(create_category)
    routes.delete("/flow-hub/api/categories/{id}")(delete_category)
    routes.get("/flow-hub/api/tags")(list_tags)
    routes.get("/flow-hub/api/check-duplicate")(check_duplicate)
    routes.post("/flow-hub/api/scan")(scan_folder)
    routes.post("/flow-hub/api/pick-folder")(pick_folder)
    routes.get("/flow-hub/api/check-folder")(check_folder)
    routes.get("/flow-hub/api/personal/tree")(personal_tree)
    routes.get("/flow-hub/api/personal/workflow")(personal_get_workflow)
    routes.post("/flow-hub/api/personal/mkdir")(personal_mkdir)
    routes.post("/flow-hub/api/personal/move")(personal_move)
    routes.post("/flow-hub/api/personal/rename")(personal_rename)
    routes.post("/flow-hub/api/personal/remove")(personal_delete)
    routes.post("/flow-hub/api/personal/save-current")(personal_save_current)
    routes.get("/flow-hub/api/workflows")(list_workflows)
    routes.post("/flow-hub/api/workflows")(create_workflow)
    routes.post("/flow-hub/api/workflows/publish-current")(publish_current_workflow)
    routes.get("/flow-hub/api/thumbnails/{filename}")(serve_thumbnail)
    routes.get("/flow-hub/api/workflows/{id}")(get_workflow)
    routes.put("/flow-hub/api/workflows/{id}")(update_workflow)
    routes.delete("/flow-hub/api/workflows/{id}")(delete_workflow)
    routes.post("/flow-hub/api/workflows/{id}/import-personal")(import_published_to_personal)
    routes.post("/flow-hub/api/workflows/{id}/thumbnail")(upload_thumbnail)
    routes.delete("/flow-hub/api/workflows/{id}/thumbnail")(delete_thumbnail)

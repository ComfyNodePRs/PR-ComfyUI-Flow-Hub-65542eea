import re
import sqlite3
import os
import json
from datetime import datetime, timezone
from pathlib import Path

# Characters unsafe for file system paths
_UNSAFE_CHARS_RE = re.compile(r'[\\/*?"<>|:\x00-\x1f]')
_VALID_CATEGORY_RE = re.compile(r'^[^\\/*?"<>|:\x00-\x1f]+$')


class WorkflowDB:
    def __init__(self, workflow_folder):
        self.workflow_folder = os.path.normpath(str(workflow_folder))
        self.hub_dir = os.path.join(self.workflow_folder, ".flow_hub")
        self.db_path = os.path.join(self.hub_dir, "workflows.db")

    # ── Internal helpers ────────────────────────────────────

    def _ensure_dir(self):
        os.makedirs(self.hub_dir, exist_ok=True)

    def _connect(self):
        self._ensure_dir()
        conn = sqlite3.connect(self.db_path, timeout=10)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA busy_timeout=5000")
        conn.execute("PRAGMA foreign_keys=ON")
        return conn

    @staticmethod
    def _sanitize_name(s):
        """Strip whitespace and remove file-system-unsafe characters."""
        s = s.strip()
        return _UNSAFE_CHARS_RE.sub('', s)

    @staticmethod
    def _validate_category_name(name):
        """Validate that name does not contain file-system-unsafe characters."""
        if not name:
            return True
        return bool(_VALID_CATEGORY_RE.match(name.strip()))

    def _compute_filepath(self, category, filename):
        """Build POSIX relative path from category/filename."""
        parts = []
        if category:
            parts.append(self._sanitize_name(category))
        parts.append(filename)
        return "/".join(parts)

    def _safe_resolve(self, posix_filepath):
        native = posix_filepath.replace("/", os.sep)
        full = os.path.normpath(os.path.join(self.workflow_folder, native))
        base_real = os.path.normcase(os.path.realpath(os.path.abspath(self.workflow_folder)))
        full_real = os.path.normcase(os.path.realpath(os.path.abspath(full)))
        try:
            within_base = os.path.commonpath([base_real, full_real]) == base_real
        except ValueError:
            within_base = False
        if not within_base:
            raise ValueError(f"Path traversal detected: {posix_filepath}")
        return full_real

    def _write_file(self, posix_filepath, workflow_json_str):
        abs_path = self._safe_resolve(posix_filepath)
        os.makedirs(os.path.dirname(abs_path), exist_ok=True)
        tmp_path = abs_path + ".tmp"
        try:
            content = (
                workflow_json_str
                if isinstance(workflow_json_str, str)
                else json.dumps(workflow_json_str, ensure_ascii=False, indent=2)
            )
            with open(tmp_path, "w", encoding="utf-8") as f:
                f.write(content)
            os.replace(tmp_path, abs_path)
        except OSError:
            if os.path.exists(tmp_path):
                try:
                    os.remove(tmp_path)
                except OSError:
                    pass
            raise

    def _copy_file(self, old_posix, new_posix):
        """Copy a file to a new location with integrity verification."""
        old_abs = self._safe_resolve(old_posix)
        new_abs = self._safe_resolve(new_posix)
        if old_abs == new_abs:
            return
        if not os.path.isfile(old_abs):
            return

        with open(old_abs, "rb") as f:
            content = f.read()

        os.makedirs(os.path.dirname(new_abs), exist_ok=True)
        tmp_path = new_abs + ".tmp"
        try:
            with open(tmp_path, "wb") as f:
                f.write(content)
            os.replace(tmp_path, new_abs)
        except OSError:
            if os.path.exists(tmp_path):
                try:
                    os.remove(tmp_path)
                except OSError:
                    pass
            raise

        # Verify integrity
        with open(new_abs, "rb") as f:
            if f.read() != content:
                try:
                    os.remove(new_abs)
                except OSError:
                    pass
                raise IOError("File verification failed after copy")

    def _delete_file(self, posix_filepath):
        try:
            abs_path = self._safe_resolve(posix_filepath)
            if os.path.isfile(abs_path):
                os.remove(abs_path)
        except (ValueError, OSError):
            pass

    def _cleanup_empty_dirs(self, native_dir):
        """Remove empty parent directories up to workflow_folder."""
        try:
            while native_dir != self.workflow_folder:
                if not os.path.isdir(native_dir) or os.listdir(native_dir):
                    break
                os.rmdir(native_dir)
                native_dir = os.path.dirname(native_dir)
        except OSError:
            pass

    def _increment_change(self, conn):
        now = datetime.now(timezone.utc).isoformat()
        conn.execute(
            "INSERT INTO meta (key, value) VALUES ('change_counter', '1') "
            "ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT)"
        )
        conn.execute(
            "INSERT INTO meta (key, value) VALUES ('last_change_at', ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (now,),
        )

    # ── Schema ──────────────────────────────────────────────

    def initialize(self):
        conn = self._connect()
        try:
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS meta (
                    key   TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS workflows (
                    id              INTEGER PRIMARY KEY AUTOINCREMENT,
                    filename        TEXT NOT NULL,
                    filepath        TEXT UNIQUE NOT NULL,
                    category        TEXT NOT NULL DEFAULT '',
                    name            TEXT NOT NULL DEFAULT '',
                    description     TEXT NOT NULL DEFAULT '',
                    created_by      TEXT NOT NULL DEFAULT '',
                    updated_by      TEXT NOT NULL DEFAULT '',
                    tags            TEXT NOT NULL DEFAULT '[]',
                    created_at      TEXT NOT NULL,
                    updated_at      TEXT NOT NULL,
                    is_active       INTEGER NOT NULL DEFAULT 1,
                    thumbnail       TEXT NOT NULL DEFAULT ''
                );

                CREATE INDEX IF NOT EXISTS idx_workflows_name ON workflows(name);
                CREATE INDEX IF NOT EXISTS idx_workflows_created_by ON workflows(created_by);
                CREATE INDEX IF NOT EXISTS idx_workflows_updated_by ON workflows(updated_by);
                CREATE INDEX IF NOT EXISTS idx_workflows_updated ON workflows(updated_at);
                CREATE INDEX IF NOT EXISTS idx_workflows_category ON workflows(category);

                CREATE TABLE IF NOT EXISTS categories (
                    id          INTEGER PRIMARY KEY AUTOINCREMENT,
                    type        TEXT NOT NULL CHECK(type IN ('main', 'sub')),
                    name        TEXT NOT NULL,
                    parent_id   INTEGER NULL REFERENCES categories(id) ON DELETE CASCADE,
                    created_by  TEXT NOT NULL DEFAULT '',
                    created_at  TEXT NOT NULL
                );
                CREATE UNIQUE INDEX IF NOT EXISTS idx_cat_main_name
                    ON categories(name) WHERE type = 'main';
                CREATE UNIQUE INDEX IF NOT EXISTS idx_cat_sub_name
                    ON categories(name, parent_id) WHERE type = 'sub';
            """)

            conn.execute(
                "INSERT OR IGNORE INTO meta (key, value) VALUES ('change_counter', '0')"
            )

            conn.commit()
        finally:
            conn.close()

    # ── Polling ─────────────────────────────────────────────

    def get_change_info(self):
        conn = self._connect()
        try:
            counter = conn.execute(
                "SELECT value FROM meta WHERE key='change_counter'"
            ).fetchone()
            ts = conn.execute(
                "SELECT value FROM meta WHERE key='last_change_at'"
            ).fetchone()
            return {
                "change_counter": int(counter["value"]) if counter else 0,
                "last_change_at": ts["value"] if ts else None,
            }
        finally:
            conn.close()

    # ── Category Management ─────────────────────────────────

    def list_tags(self):
        """Return a sorted list of all unique tags across active workflows."""
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT DISTINCT tags FROM workflows WHERE is_active = 1 AND tags != '[]'"
            ).fetchall()
            tag_set = set()
            for r in rows:
                try:
                    arr = json.loads(r["tags"])
                    if isinstance(arr, list):
                        for t in arr:
                            t = str(t).strip()
                            if t:
                                tag_set.add(t)
                except (json.JSONDecodeError, TypeError):
                    pass
            return sorted(tag_set)
        finally:
            conn.close()

    def list_categories(self):
        """Return dict of { category: [subcategory, ...], ... } from categories table."""
        conn = self._connect()
        try:
            mains = conn.execute(
                "SELECT id, name FROM categories WHERE type='main' ORDER BY name"
            ).fetchall()
            result = {}
            for m in mains:
                subs = conn.execute(
                    "SELECT name FROM categories WHERE type='sub' AND parent_id=? ORDER BY name",
                    (m["id"],),
                ).fetchall()
                result[m["name"]] = [s["name"] for s in subs]
            return result
        finally:
            conn.close()

    def list_categories_raw(self):
        """Return flat list of all category records."""
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT id, type, name, parent_id, created_by, created_at "
                "FROM categories ORDER BY type, name"
            ).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()

    def create_category(self, cat_type, name, parent_id=None, created_by=""):
        """Create a category. Returns the new record dict or None on conflict."""
        if cat_type not in ("main", "sub"):
            raise ValueError("type must be 'main' or 'sub'")
        name = self._sanitize_name(name)
        if not name:
            raise ValueError("name is required")
        if cat_type == "sub" and not parent_id:
            raise ValueError("parent_id is required for subcategories")
        now = datetime.now(timezone.utc).isoformat()
        conn = self._connect()
        try:
            cursor = conn.execute(
                "INSERT INTO categories (type, name, parent_id, created_by, created_at) "
                "VALUES (?, ?, ?, ?, ?)",
                (cat_type, name, parent_id if cat_type == "sub" else None, created_by, now),
            )
            conn.commit()
            cid = cursor.lastrowid
            row = conn.execute("SELECT * FROM categories WHERE id=?", (cid,)).fetchone()
            return dict(row) if row else None
        except sqlite3.IntegrityError:
            return None
        finally:
            conn.close()

    def delete_category(self, category_id):
        """Delete a category (cascades to subcategories)."""
        conn = self._connect()
        try:
            conn.execute("DELETE FROM categories WHERE id=?", (category_id,))
            conn.commit()
            return True
        finally:
            conn.close()

    def _ensure_categories(self, category, created_by=""):
        """Auto-register category in the categories table if it doesn't exist."""
        if not category:
            return
        cat_name = self._sanitize_name(category)
        now = datetime.now(timezone.utc).isoformat()
        conn = self._connect()
        try:
            conn.execute(
                "INSERT OR IGNORE INTO categories (type, name, parent_id, created_by, created_at) "
                "VALUES ('main', ?, NULL, ?, ?)",
                (cat_name, created_by, now),
            )
            conn.commit()
        finally:
            conn.close()

    def check_duplicate(self, category, filename):
        """Check if a workflow already exists at the computed filepath.
        Returns the existing workflow dict or None."""
        filepath = self._compute_filepath(category, filename)
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT id, name, filename, filepath FROM workflows WHERE filepath=?",
                (filepath,),
            ).fetchone()
            return dict(row) if row else None
        finally:
            conn.close()

    # ── CRUD ────────────────────────────────────────────────

    def list_workflows(self, query=None, updated_by=None, tags=None,
                       category=None, page=1, limit=50,
                       sort_by="updated_at", sort_order="desc"):
        allowed_sort = {"name", "updated_by", "created_by",
                        "updated_at", "created_at", "category"}
        if sort_by not in allowed_sort:
            sort_by = "updated_at"
        if sort_order not in ("asc", "desc"):
            sort_order = "desc"

        conn = self._connect()
        try:
            conditions = ["is_active = 1"]
            params = []

            if query:
                conditions.append(
                    "(name LIKE ? OR description LIKE ? OR filename LIKE ?)"
                )
                q = f"%{query}%"
                params.extend([q, q, q])
            if updated_by:
                conditions.append("updated_by LIKE ?")
                params.append(f"%{updated_by}%")
            if tags:
                for tag in tags.split(","):
                    tag = tag.strip()
                    if tag:
                        conditions.append("tags LIKE ?")
                        params.append(f'%"{tag}"%')
            if category:
                conditions.append("category = ?")
                params.append(category)

            where = "WHERE " + " AND ".join(conditions) if conditions else ""

            offset = (max(1, page) - 1) * limit
            count_row = conn.execute(
                f"SELECT COUNT(*) as cnt FROM workflows {where}", params
            ).fetchone()
            total = count_row["cnt"]

            rows = conn.execute(
                f"""SELECT id, filename, filepath, category,
                           name, description, created_by, updated_by, tags,
                           created_at, updated_at, thumbnail
                    FROM workflows {where}
                    ORDER BY {sort_by} {sort_order.upper()}
                    LIMIT ? OFFSET ?""",
                params + [limit, offset],
            ).fetchall()

            return {
                "workflows": [dict(r) for r in rows],
                "total": total,
                "page": page,
                "limit": limit,
            }
        finally:
            conn.close()

    def _read_workflow_json(self, posix_filepath):
        """Read workflow JSON content from disk file."""
        try:
            abs_path = self._safe_resolve(posix_filepath)
            with open(abs_path, "r", encoding="utf-8") as f:
                return f.read()
        except (ValueError, OSError, IOError):
            return None

    def get_workflow(self, workflow_id):
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT * FROM workflows WHERE id=?", (workflow_id,)
            ).fetchone()
            if not row:
                return None
            result = dict(row)
            # Read workflow JSON from disk
            result["workflow_json"] = self._read_workflow_json(result["filepath"])
            return result
        finally:
            conn.close()

    def create_workflow(
        self, filename, name, category,
        workflow_json=None,
        description="", created_by="", updated_by=None, tags="[]",
        write_to_disk=True,
    ):
        now = datetime.now(timezone.utc).isoformat()
        if category:
            category = self._sanitize_name(category)
        if updated_by is None:
            updated_by = created_by
        filepath = self._compute_filepath(category, filename)

        if isinstance(tags, list):
            tags = json.dumps(tags, ensure_ascii=False)

        # Auto-register categories
        self._ensure_categories(category, created_by)

        # Write JSON to disk (not to DB)
        if write_to_disk and workflow_json is not None:
            json_str = (
                json.dumps(workflow_json, ensure_ascii=False, indent=2)
                if isinstance(workflow_json, dict)
                else workflow_json
            )
            try:
                self._write_file(filepath, json_str)
            except OSError as e:
                print(f"[ComfyUI-Flow-Hub] Warning: could not write file {filepath}: {e}")

        conn = self._connect()
        try:
            cursor = conn.execute(
                """INSERT INTO workflows
                   (filename, filepath, category, name, description,
                    created_by, updated_by, tags, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    filename, filepath, category,
                    name, description, created_by, updated_by,
                    tags, now, now,
                ),
            )
            self._increment_change(conn)
            conn.commit()
            wid = cursor.lastrowid
            return self.get_workflow(wid)
        except sqlite3.IntegrityError:
            return None
        finally:
            conn.close()

    def update_workflow(self, workflow_id, **fields):
        allowed = {
            "name", "description", "created_by", "updated_by",
            "tags", "category",
        }

        current = self.get_workflow(workflow_id)
        if not current:
            return None

        # Extract workflow_json before DB update (disk-only)
        new_json = fields.pop("workflow_json", None)

        # Normalise category
        if "category" in fields:
            fields["category"] = (
                self._sanitize_name(fields["category"])
                if fields["category"] else ""
            )

        new_cat = fields.get("category", current["category"])
        needs_move = new_cat != current["category"]

        new_filepath = None
        if needs_move:
            new_filepath = self._compute_filepath(
                new_cat, current["filename"]
            )
            # Check collision at target path
            dup = self.check_duplicate(new_cat, current["filename"])
            if dup and dup["id"] != workflow_id:
                raise ValueError(
                    f"Target path already occupied: {new_filepath}"
                )

        # Build SET clause
        updates = []
        params = []

        for k, v in fields.items():
            if k not in allowed:
                continue
            if k == "tags" and isinstance(v, list):
                v = json.dumps(v, ensure_ascii=False)
            updates.append(f"{k}=?")
            params.append(v)

        if needs_move:
            updates.append("filepath=?")
            params.append(new_filepath)

        if not updates and new_json is None:
            return current

        updates.append("updated_at=?")
        params.append(datetime.now(timezone.utc).isoformat())
        params.append(workflow_id)

        # Phase 1: copy file to new location (keep original)
        if needs_move:
            self._copy_file(current["filepath"], new_filepath)

        # Phase 2: update DB
        conn = self._connect()
        try:
            conn.execute(
                f"UPDATE workflows SET {', '.join(updates)} WHERE id=?", params
            )
            self._increment_change(conn)
            conn.commit()
        except Exception:
            # Rollback: remove the copied file
            if needs_move:
                self._delete_file(new_filepath)
            raise
        finally:
            conn.close()

        # Phase 3: DB succeeded — delete original and clean up empty dirs
        if needs_move:
            old_abs = self._safe_resolve(current["filepath"])
            self._delete_file(current["filepath"])
            self._cleanup_empty_dirs(os.path.dirname(old_abs))

        # Auto-register categories
        self._ensure_categories(new_cat, fields.get("updated_by", ""))

        wf = self.get_workflow(workflow_id)
        # Write workflow JSON to disk if provided
        if wf and new_json is not None:
            json_str = (
                json.dumps(new_json, ensure_ascii=False, indent=2)
                if isinstance(new_json, dict)
                else new_json
            )
            try:
                self._write_file(wf["filepath"], json_str)
            except OSError as e:
                print(
                    f"[ComfyUI-Flow-Hub] Warning: could not update file "
                    f"{wf['filepath']}: {e}"
                )
        return wf

    def set_thumbnail(self, workflow_id, thumb_filename):
        """Set or clear the thumbnail path for a workflow."""
        conn = self._connect()
        try:
            conn.execute(
                "UPDATE workflows SET thumbnail=? WHERE id=?",
                (thumb_filename, workflow_id),
            )
            self._increment_change(conn)
            conn.commit()
        finally:
            conn.close()

    def get_thumbnail_dir(self):
        """Return the absolute path to the thumbnails directory."""
        d = os.path.join(self.hub_dir, "thumbnails")
        os.makedirs(d, exist_ok=True)
        return d

    def deactivate_workflow(self, workflow_id):
        """Soft-delete: mark as inactive. File on disk is kept."""
        conn = self._connect()
        try:
            conn.execute(
                "UPDATE workflows SET is_active = 0, updated_at = ? WHERE id = ?",
                (datetime.now(timezone.utc).isoformat(), workflow_id),
            )
            self._increment_change(conn)
            conn.commit()
            return True
        finally:
            conn.close()

    def delete_workflow(self, workflow_id, delete_file=True):
        """Hard-delete: remove from DB and optionally delete file."""
        conn = self._connect()
        try:
            wf = None
            if delete_file:
                row = conn.execute(
                    "SELECT filepath FROM workflows WHERE id=?",
                    (workflow_id,),
                ).fetchone()
                if row:
                    wf = dict(row)
            conn.execute("DELETE FROM workflows WHERE id=?", (workflow_id,))
            self._increment_change(conn)
            conn.commit()
            if wf and delete_file:
                abs_path = self._safe_resolve(wf["filepath"])
                self._delete_file(wf["filepath"])
                self._cleanup_empty_dirs(os.path.dirname(abs_path))
            return True
        finally:
            conn.close()

    # ── Folder Scan ─────────────────────────────────────────

    def get_existing_filepaths(self):
        conn = self._connect()
        try:
            rows = conn.execute("SELECT filepath FROM workflows").fetchall()
            return {r["filepath"] for r in rows}
        finally:
            conn.close()

    def scan_folder(self):
        """Recursively scan for .json files.
        Returns {"added": N, "warnings": [...]}."""
        existing = self.get_existing_filepaths()
        added = 0
        warnings = []
        folder = Path(self.workflow_folder)

        for json_file in folder.rglob("*.json"):
            try:
                rel = json_file.relative_to(folder)
            except ValueError:
                continue
            if rel.parts and rel.parts[0] == ".flow_hub":
                continue

            posix_path = rel.as_posix()
            if posix_path in existing:
                continue

            # Infer category from folder structure (only top-level folder)
            parts = list(rel.parts)
            category = ""
            warn_parts = []

            if len(parts) >= 2:
                category = parts[0]

            # Sanitize category name
            if category:
                category = self._sanitize_name(category)

            # Validate chars
            if category and not self._validate_category_name(category):
                warn_parts.append(
                    f"Category '{category}' contains invalid characters"
                )

            if warn_parts:
                warnings.append({
                    "file": posix_path,
                    "messages": warn_parts,
                })

            try:
                # Validate that the file contains valid JSON before registering
                with open(json_file, "r", encoding="utf-8") as f:
                    json.load(f)
                result = self.create_workflow(
                    filename=json_file.name,
                    name=json_file.stem,
                    category=category,
                    description="",
                    created_by="",
                    updated_by="",
                    tags="[]",
                    write_to_disk=False,
                )
                if result:
                    added += 1
            except (json.JSONDecodeError, OSError):
                continue

        return {"added": added, "warnings": warnings}

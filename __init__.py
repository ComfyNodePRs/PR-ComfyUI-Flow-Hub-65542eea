"""ComfyUI-Flow-Hub — workflow collaboration and workspace management."""

import os
import server as comfy_server
from aiohttp import web
from . import server as wb_server

NODE_CLASS_MAPPINGS = {}
WEB_DIRECTORY = "./dist"
__all__ = ["NODE_CLASS_MAPPINGS", "WEB_DIRECTORY"]

workspace_path = os.path.dirname(__file__)
dist_path = os.path.join(workspace_path, "dist", "flow_hub")

# Register REST API routes
try:
    wb_server.register_routes(comfy_server.PromptServer.instance.routes)
    wb_server.get_db()
    print("[ComfyUI-Flow-Hub] REST API routes registered.")
except Exception as e:
    print(f"[ComfyUI-Flow-Hub] Failed to register routes: {e}")

# Serve the built React app from dist/.
# NOTE: WEB_DIRECTORY above already causes ComfyUI to load JS from ./dist,
# so we must NOT also register EXTENSION_WEB_DIRS for the same path —
# doing so loads main.js twice and registers the sidebar tab twice.
if os.path.exists(dist_path):
    comfy_server.PromptServer.instance.app.add_routes(
        [web.static("/flow_hub/", dist_path)]
    )
    print(f"[ComfyUI-Flow-Hub] Serving React UI from {dist_path}")
else:
    print("[ComfyUI-Flow-Hub] dist/ not found — run 'npm run build' in ui/")

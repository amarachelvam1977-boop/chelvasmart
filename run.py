"""One-command launcher for the ChelvaSmart FastAPI server."""

import os
import uvicorn


if __name__ == "__main__":
    host = os.getenv("CHELVASMART_HOST", "0.0.0.0")
    port = int(os.getenv("PORT", "8000"))
    reload_enabled = os.getenv("CHELVASMART_RELOAD", "false").lower() in ("1", "true", "yes")
    print(f"\n  ChelvaSmart Server starting at http://127.0.0.1:{port}\n")
    uvicorn.run("app.main:app", host=host, port=port, reload=reload_enabled)

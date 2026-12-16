"""Launch the FaceAttend AI web application (FastAPI + built React UI)."""
import os
import sys
from pathlib import Path

import uvicorn

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

if __name__ == "__main__":
    os.chdir(ROOT)
    uvicorn.run("backend.main:app", host="127.0.0.1", port=8000, reload=False)

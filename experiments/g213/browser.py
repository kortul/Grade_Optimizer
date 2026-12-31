"""Run the unified test including the separate WebGPU mesh."""
import os, runpy
from pathlib import Path
os.environ['CHECK_MESH']='1'
runpy.run_path(str(Path(__file__).with_name('browser-review.py')))

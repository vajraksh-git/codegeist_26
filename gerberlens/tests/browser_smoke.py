"""Current release browser regression suite (replaces the retired mutable-ticket UI flow)."""
from pathlib import Path
import subprocess
import sys

root=Path(__file__).resolve().parent
for script in ("browser_workbench.py","browser_phase2.py","browser_advanced.py","browser_sources.py"):
    subprocess.run([sys.executable,str(root/script)],check=True)
print("All current browser regressions passed")

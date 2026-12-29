"""Prints the time that is written into the programs, see compute_build_timestamp.

Chromium adds the last part of its version to the time of its last change. Our
part grows with every release of Velum, and a new time means linking the tools
of the build anew and then compiling everything. So the part of Chromium itself
is taken, 113 out of 11301: the time changes together with Chromium.
"""
import re
from pathlib import Path

src = Path(__file__).resolve().parent.parent
patch = int(re.search(r'PATCH=(\d+)', (src / 'chrome/VERSION').read_text())[1])
print(int((src / 'build/util/LASTCHANGE.committime').read_text()) + (patch // 100 if patch >= 1000 else patch))

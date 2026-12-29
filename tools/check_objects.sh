#!/bin/bash
# Compiles only the files Vela adds or changes: finds mistakes in minutes,
# before a full build. Usage: bash tools/check_objects.sh
cd "$(dirname "$0")/.." || exit 1
out=E:/BrowserSSD/src/out/dev log=E:/BrowserSSD/logs/build-vela.log
py -3.14 -I tools/patches.py --src E:/BrowserSSD/src overlay || exit 1
files=$( (grep -h '^+++ b/.*\.cc' patches/*.patch | sed 's/+++ b.//' | tr -d '\r'
          cd overlay && find . -name '*.cc' | sed 's/^\.\///') )
objects=$(cd $out && for f in $files; do
  dir=$(dirname "$f"); [ -d "obj/$dir" ] && [ "${f#vela/}" = "$f" ] || dir=vela
  grep -rhoE "^build obj/[^ :]*/$(basename "$f" .cc)\.obj" "obj/$dir" --include=*.ninja | sed 's/^build //'
done | sort -u)
echo "$(echo "$objects" | wc -l) objects"
py -3.14 -I tools/build.py build dev -j 11 $objects > $log 2>&1
code=$?
echo "exit $code"
tr '\r' '\n' < $log | tail -3 | cut -c1-400
[ $code = 0 ] || grep -aE '^FAILED|error:' $out/siso_output | cut -c1-300 | head -40
exit $code

# nelly.png: `faf` with no arguments in a new project, as a stranger first runs it.
# Uses the built CLI (bun run build) so the version is this checkout's.
# Run from the repo root, after making a fresh demo project:
#   rm -rf /tmp/acme-orders && mkdir /tmp/acme-orders && cd /tmp/acme-orders && git init -q \
#     && printf '{\n  "name": "acme-orders",\n  "description": "Orders API for the Acme shop",\n  "dependencies": { "express": "^4.21.0" }\n}\n' > package.json && cd -
#   vhs demos/nelly.tape
# nelly.png is the last frame, without the shell prompt below the output:
#   ffmpeg -sseof -0.1 -i demos/nelly.gif -frames:v 1 -vf "crop=1440:343:0:0,pad=1440:357:0:0:0x1d1d27" -update 1 nelly.png
Output "demos/nelly.gif"

Set FontSize 16
Set Width 1440
Set Height 420
Set Theme "Dracula"
Set Padding 14
Set FontFamily "Menlo"

Hide
Type `alias faf="node $PWD/dist/cli.js" && cd /tmp/acme-orders && clear`
Enter
Sleep 500ms
Type "clear && faf"
Enter
Sleep 2500ms
Show
Sleep 600ms

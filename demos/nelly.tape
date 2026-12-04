# nelly.png: `faf` with no arguments, in the faf-cli repo (run from the repo root).
# Uses the built CLI (bun run build) so the version is this checkout's.
# nelly.png is the last frame, without the shell prompt below the output:
#   ffmpeg -sseof -0.1 -i demos/nelly.gif -frames:v 1 -vf crop=520:255:0:0 -update 1 nelly.png
Output "demos/nelly.gif"

Set FontSize 20
Set Width 520
Set Height 300
Set Theme "Dracula"
Set Padding 14
Set FontFamily "Menlo"

Hide
Type "alias faf='node dist/cli.js' && clear"
Enter
Sleep 500ms
Type "clear && faf"
Enter
Sleep 1500ms
Show
Sleep 600ms

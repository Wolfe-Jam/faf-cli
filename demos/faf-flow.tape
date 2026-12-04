# faf-cli flow: a fresh repo to ✪ 100%, then the files faf wrote
# A real run at 2x: npx faf-cli auto, go (answers typed for the made-up
# acme-api in demos/hero-sample), export, sync, then `tree` of the repo.
# Run from demos/. Warm the npx cache first (npx -y faf-cli --version).
# Needs `tree` (brew install tree) for the last frame.
Output "faf-flow.gif"

Set FontSize 16
Set Width 1240
Set Height 560
Set Theme "Dracula"
Set Padding 18
Set TypingSpeed 35ms
Set PlaybackSpeed 2.0

Hide
Type "rm -rf /tmp/acme-api && cp -R hero-sample /tmp/acme-api && cd /tmp/acme-api && git init -q && git add -A && git -c user.email=demo@example.com -c user.name=demo commit -qm init && clear"
Enter
Sleep 2s
Show

# 1. Detect
Type "npx faf-cli auto"
Enter
Sleep 4s

# 2. Confirm: Enter keeps a gray suggestion; the rest are typed
Type "npx faf-cli go"
Enter
Sleep 2s
# goal (suggested from README.md)
Enter
Sleep 1s
# who
Type "Developers on the Acme orders team"
Enter
Sleep 1s
# what (suggested from package.json)
Enter
Sleep 1s
# why
Type "One orders API for the web and mobile apps"
Enter
Sleep 1s
# where
Type "Production on Fly.io"
Enter
Sleep 1s
# when
Type "Live since 2025; v1.4 now"
Enter
Sleep 1s
# how
Type "Hono routes, Zod validation, Postgres via pg"
Enter
Sleep 1s
# api_type
Type "REST"
Enter
Sleep 1s
# database
Type "PostgreSQL"
Enter
Sleep 1s
# connection
Type "pg"
Enter
Sleep 1s
# hosting
Type "Fly.io"
Enter
Sleep 4s

# 3. Write
Type "npx faf-cli export"
Enter
Sleep 3s
Type "npx faf-cli sync"
Enter
Sleep 3s

# The repo now
Type "clear && tree -a -L 1 -I .git"
Enter
Sleep 10s

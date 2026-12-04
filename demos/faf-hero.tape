# faf-cli hero: a fresh repo, one command, then the AGENTS.md it writes
# The sample repo (demos/hero-sample) is copied out of view; run from demos/.
# The two commands run for real
# (npx resolves the published faf-cli). Warm the npx cache first
# (npx -y faf-cli --version): the Sleep below allows for a run, not a download.
Output "faf-hero.gif"

Set FontSize 16
Set Width 1240
Set Height 440
Set Theme "Dracula"
Set Padding 18
Set TypingSpeed 40ms

Hide
Type "rm -rf /tmp/acme-api && cp -R hero-sample /tmp/acme-api && cd /tmp/acme-api && git init -q && git add -A && git -c user.email=demo@example.com -c user.name=demo commit -qm init && clear"
Enter
Sleep 2s
Show

Type "npx faf-cli auto"
Enter
Sleep 3.5s

Type "npx faf-cli export --agents"
Enter
Sleep 2s

Type "head -16 AGENTS.md | fold -sw 110"
Enter
Sleep 4s

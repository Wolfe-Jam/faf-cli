import { isPro } from '../core/pro.js';
import { bold, dim, fafCyan, orange } from '../ui/colors.js';

/** tri-sync status and how to turn it on (FAF_PRO=1). Every faf-cli command is free. */
export function proCommand(subcommand?: string): void {
  if (subcommand === 'features') {
    showFeatures();
  } else if (subcommand === 'activate') {
    activatePro();
  } else {
    showStatus();
  }
}

function showStatus(): void {
  const status = isPro();
  console.log(`${fafCyan('pro')} ${dim('— tri-sync status')}\n`);
  console.log(`  tri-sync: ${status ? orange(bold('on')) : bold('off')}`);
  console.log('');
  if (!status) {
    console.log(dim('  Turn it on: faf pro activate'));
  }
}

function showFeatures(): void {
  console.log(`${fafCyan('pro')} ${dim('— features')}\n`);
  const features = [
    ['tri-sync', ".faf → CLAUDE.md + Claude Code's MEMORY.md (faf's block only)"],
    ['enterprise slots', '33-slot scoring (slots 22-33)'],
    ['advanced analytics', 'Drift tracking & team metrics'],
  ];
  for (const [name, desc] of features) {
    console.log(`  ${fafCyan('◆')} ${bold(name)} ${dim('—')} ${desc}`);
  }
  console.log('');
}

function activatePro(): void {
  console.log(`${fafCyan('pro')} ${dim('— activate')}\n`);
  console.log('  Set FAF_PRO=1 in your environment to turn on tri-sync (free).');
  console.log('');
  console.log(dim('  export FAF_PRO=1'));
  console.log('');
  console.log(dim('  Visit: https://faf.one/pro'));

  // Try to also open the upgrade URL in the browser. Fire-and-forget;
  // the printed link above is the always-on fallback.
  // `open` v9+ is ESM-only, so we use dynamic import.
  import('open')
    .then(({ default: open }) => open('https://faf.one/pro'))
    .catch(() => {});
}

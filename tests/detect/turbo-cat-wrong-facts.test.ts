/**
 * Turbo-Cat writes no fact a file name alone can't prove (Fable review,
 * 2026-12-28): `.nvmrc`, `app.json`, `app.yaml`, `values.yaml`,
 * `template.yaml` and `playbook.yml` count only when their content (or the
 * file beside them) proves the stack. A tie never depends on the order the
 * file system lists entries in.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { turboCatScan } from '../../src/detect/turbo-cat.js';
import { assembleFreshFaf } from '../../src/detect/assemble.js';
import * as safeWrite from '../../src/core/safe-write.js';

let dirs: string[] = [];
afterEach(() => { for (const d of dirs) {rmSync(d, { recursive: true, force: true });} dirs = []; });

function repo(files: Record<string, string>): string {
  const d = mkdtempSync(join(tmpdir(), 'faf-tc-'));
  dirs.push(d);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(d, name)), { recursive: true });
    writeFileSync(join(d, name), text);
  }
  return d;
}
const fills = (files: Record<string, string>): Record<string, string> => turboCatScan(repo(files)).slotFills;
const stack = (files: Record<string, string>): Record<string, unknown> =>
  (assembleFreshFaf(repo(files)).stack ?? {}) as Record<string, unknown>;

describe('BRAKE: a misread file name writes nothing', () => {
  test('.nvmrc on a Rails app: no Node.js runtime', () => {
    const s = stack({
      Gemfile: "source 'https://rubygems.org'\ngem 'rails', '~> 7.1'\n",
      'config/routes.rb': 'Rails.application.routes.draw do\nend\n',
      'app/models/user.rb': 'class User < ApplicationRecord\nend\n',
      '.nvmrc': '20\n',
    });
    expect(s.runtime).not.toBe('Node.js');
  });

  test('Heroku app.json: no React Native', () => {
    const f = fills({ 'app.json': JSON.stringify({ name: 'shop', buildpacks: [{ url: 'heroku/python' }] }) });
    expect(f.framework).toBeUndefined();
  });

  test('generic YAML names: no cloud host, no CI', () => {
    const f = fills({
      'app.yaml': 'name: tool\nsettings:\n  debug: true\n',
      'values.yaml': 'replicas: 2\n',
      'template.yaml': 'title: Report\nsections: []\n',
      'playbook.yml': 'steps:\n  - read\n',
      'src/tool.py': 'print("hi")\n',
    });
    expect(f.hosting).toBeUndefined();
    expect(f.cicd).toBeUndefined();
  });
});

describe('ENGINE: the real thing still counts', () => {
  test('.nvmrc beside package.json: Node.js', () => {
    expect(fills({ '.nvmrc': '20\n', 'package.json': '{"name":"x"}' }).runtime).toBe('Node.js');
  });
  test('Expo app.json: React Native', () => {
    expect(fills({ 'app.json': JSON.stringify({ expo: { name: 'app' } }) }).framework).toBe('React Native');
  });
  test('App Engine app.yaml: Google Cloud', () => {
    expect(fills({ 'app.yaml': 'runtime: python312\n' }).hosting).toBe('Google Cloud');
  });
  test('Helm values.yaml beside Chart.yaml: Kubernetes', () => {
    expect(fills({ 'values.yaml': 'replicas: 2\n', 'Chart.yaml': 'name: app\n' }).hosting).toBe('Kubernetes');
  });
  test('SAM template.yaml: AWS', () => {
    expect(fills({ 'template.yaml': 'AWSTemplateFormatVersion: "2010-09-09"\nTransform: AWS::Serverless-2016-10-31\n' }).hosting).toBe('AWS');
  });
  test('Ansible playbook.yml: Ansible', () => {
    expect(fills({ 'playbook.yml': '- hosts: web\n  tasks: []\n' }).cicd).toBe('Ansible');
  });
});

describe('BRAKE: a tie never depends on listing order', () => {
  test('one .py and one .ts give the same language whichever is named first', () => {
    const a = fills({ 'a_script.py': 'x = 1\n', 'z_tool.ts': 'const x = 1;\n' }).mainLanguage;
    const b = fills({ 'z_script.py': 'x = 1\n', 'a_tool.ts': 'const x = 1;\n' }).mainLanguage;
    expect(a).toBe(b);
  });
  test('more files of one language win', () => {
    expect(fills({ 'a.ts': '', 'b.py': '', 'c.py': '', 'd.py': '' }).mainLanguage).toBe('Python');
    expect(fills({ 'a.py': '', 'b.ts': '', 'c.ts': '', 'd.ts': '' }).mainLanguage).toBe('TypeScript');
  });
});

/** The scan with every directory listed in name order, or backwards: two file systems. */
function listed<T>(backwards: boolean, run: () => T): T {
  const real = safeWrite.readRepoDir;
  const spy = spyOn(safeWrite, 'readRepoDir').mockImplementation(((d: string) => {
    const r = real(d);
    if (!r) {return r;}
    const byName = [...r].sort((a, b) => (a.name < b.name ? -1 : 1));
    return backwards ? byName.reverse() : byName;
  }) as typeof real);
  try { return run(); } finally { spy.mockRestore(); }
}
const reversed = <T>(run: () => T): T => listed(true, run);
const forwards = <T>(run: () => T): T => listed(false, run);

describe('BRAKE: listing order never changes the result (review of #366)', () => {
  test('past the scan budget: same language either way (B1)', () => {
    const files: Record<string, string> = {};
    for (let i = 1; i <= 250; i++) {files[`a${i}.py`] = '';}
    for (let i = 1; i <= 350; i++) {files[`z${i}.ts`] = '';}
    const d = repo(files);
    expect(reversed(() => turboCatScan(d)).slotFills.mainLanguage).toBe(forwards(() => turboCatScan(d)).slotFills.mainLanguage);
  });
  test('Gradle beside composer.json: same language either way (B2)', () => {
    const d = repo({ 'settings.gradle': "rootProject.name = 'app'\n", 'build.gradle': "plugins { id 'java' }\n", 'composer.json': '{"name":"a/b"}' });
    const a = forwards(() => turboCatScan(d));
    const b = reversed(() => turboCatScan(d));
    expect(b.slotFills).toEqual(a.slotFills);
    expect(b.frameworks).toEqual(a.frameworks);
    expect(b.discoveredFormats).toEqual(a.discoveredFormats);
  });
  test('the format list is the same either way (S9)', () => {
    const d = repo({ 'pyproject.toml': '[project]\nname = "x"\n', 'requirements.txt': 'requests\n', 'setup.py': 'from setuptools import setup\n' });
    expect(reversed(() => turboCatScan(d)).discoveredFormats).toEqual(forwards(() => turboCatScan(d)).discoveredFormats);
  });
});

describe('BRAKE: more name-only facts (review of #366)', () => {
  test('manage.py that is not Django writes no Django (B3)', () => {
    const f = fills({ 'manage.py': 'print("manage the farm")\n' });
    expect(f.backend).toBeUndefined();
    expect(f.apiType).toBeUndefined();
  });
  test('Django manage.py still counts', () => {
    expect(fills({ 'manage.py': "os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'site.settings')\nfrom django.core.management import execute_from_command_line\n" }).backend).toBe('Django');
  });
  test('.ts and .tsx count as one language (S1)', () => {
    expect(fills({ 'a.py': '', 'b.py': '', 'c.py': '', 'd.py': '', 'src/a.ts': '', 'src/b.ts': '', 'src/c.ts': '', 'src/d.tsx': '', 'src/e.tsx': '', 'src/f.tsx': '' }).mainLanguage).toBe('TypeScript');
  });
  test('a nested hosts: key is not a playbook (S3)', () => {
    expect(fills({ 'playbook.yml': 'name: backup\nconfig:\n  hosts: [a.example.com, b.example.com]\n' }).cicd).toBeUndefined();
  });
  test('the SAM marker in a comment is not AWS (S4)', () => {
    expect(fills({ 'template.yaml': '# not AWS::Serverless, just a doc template\ntitle: Report\n' }).hosting).toBeUndefined();
  });
  test('"expo": false is not Expo (N1)', () => {
    expect(fills({ 'app.json': '{"name":"x","expo":false}' }).framework).toBeUndefined();
  });
});

describe('BRAKE: confirm pass on #366', () => {
  test('a playbook with !vault and !unsafe tags prints no parser warning', () => {
    const spy = spyOn(process, 'emitWarning');
    try {
      const f = fills({ 'playbook.yml': '- hosts: web\n  vars:\n    pw: !vault |\n      $ANSIBLE_VAULT;1.1;AES256\n      6162\n    raw: !unsafe "{{ x }}"\n  tasks: []\n' });
      expect(f.cicd).toBe('Ansible');
      expect(spy).not.toHaveBeenCalled();
    } finally { spy.mockRestore(); }
  });
  test('project.faf gets no Django from a manage.py that is not Django', () => {
    expect(stack({ 'manage.py': 'print("manage the farm")\n' }).backend).not.toBe('Django');
    expect(stack({
      'manage.py': 'from flask.cli import FlaskGroup\nfrom app import app\ncli = FlaskGroup(app)\n',
      'requirements.txt': 'flask\n', 'app.py': 'from flask import Flask\napp = Flask(__name__)\n',
    }).backend).not.toBe('Django');
  });
  test('a real Django manage.py still gives Django', () => {
    expect(stack({ 'manage.py': "import os\nos.environ.setdefault('DJANGO_SETTINGS_MODULE', 'site.settings')\nfrom django.core.management import execute_from_command_line\n" }).backend).toBe('Django');
  });
});

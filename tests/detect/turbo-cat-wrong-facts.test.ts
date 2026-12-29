/**
 * Turbo-Cat writes no fact a file name alone can't prove (Fable review,
 * 2026-12-28): `.nvmrc`, `app.json`, `app.yaml`, `values.yaml`,
 * `template.yaml` and `playbook.yml` count only when their content (or the
 * file beside them) proves the stack. A tie never depends on the order the
 * file system lists entries in.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { turboCatScan } from '../../src/detect/turbo-cat.js';
import { assembleFreshFaf } from '../../src/detect/assemble.js';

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

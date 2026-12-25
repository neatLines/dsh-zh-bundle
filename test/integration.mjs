import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const source = fileURLToPath(new URL('../', import.meta.url))
const lab = process.argv.includes('--lab')
const patches = lab ? ['lab/lab.yml'] : ['team.yml', 'system-wire.yml']
for (const patch of patches) {
  console.log('Running', patch)
  const home = mkdtempSync(patch === 'team.yml' ? '/tmp/dsh-check-' : '/tmp/dsh-zh-')
  try {
    if (lab) {
      const folder = join(home, '.agents/skills/probe')
      mkdirSync(folder, {recursive: true})
      writeFileSync(join(folder, 'SKILL.md'), '---\nname: probe\ndescription: Synthetic fixture PROBE_SKILL_KEEP\n---\nNo action.\n')
    }
    const bin = process.env.DSH_BIN || 'dsh'
    const env = { PATH: process.env.PATH, HOME: home, DSH_HOME: home, LOCAL_DSH_TEST_KEY: 'local' }
    const run = (...args) => execFileSync(bin, args, {cwd: home, env, encoding: 'utf8', timeout: 30000})
    const archive = join(home, execFileSync('npm',
      ['pack', '--silent', '--pack-destination', home], {cwd: source, encoding: 'utf8'}).trim())
    run('plugin', '--profile', 'web', 'add', archive, '--offline')
    const profile = join(home, 'profiles/web')
    const manifest = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8'))
    assert.ok(manifest.dsh.profile.bundles.includes('dsh-zh-bundle'))
    const dump = () => run('web', '--dump-config')
    const config = dump()
    for (const id of ['engineer', 'localization', 'progress']) {
      assert.equal(config.split('id: dsh-zh-bundle-' + id).length, 2)
    }
    assert.ok(!config.includes('id: dsh-zh-bundle-thinking'))
    const override = join(profile, 'cordis.patch.yml')
    if (patch === 'team.yml') {
      const original = readFileSync(override, 'utf8')
      writeFileSync(override, '- id: dsh-zh-bundle-progress\n  disabled: true\n')
      const progress = dump().split(/^- id: /m).find(row => row.startsWith('dsh-zh-bundle-progress\n'))
      assert.match(progress, /^  disabled: true$/m)
      writeFileSync(override, original)
    }
    // Only the synthetic test harness is an overlay. All three plugins come from the installed package.
    const args = ['web', '--patch', join(source, 'test', patch), '--no-open', '--port', '0']
    const child = spawn(bin, args, {
      cwd: home, env,
      stdio: ['ignore','pipe','pipe']
    })
    await new Promise((resolve, reject) => {
      let passed = false
      const timer = setTimeout(() => child.kill('SIGKILL'), lab ? 45000 : 20000)
      child.on('error', reject)
      child.on('close', () => {
        clearTimeout(timer)
        if (passed) resolve()
        else reject(new Error('Integration failed or timed out: '+patch))
      })
      for (const input of [child.stdout, child.stderr]) {
        createInterface({input}).on('line', line => {
          if (!line.includes('TEST ') && !line.includes('EADDRINUSE')) return
          console.log(line)
          if (/TEST (passed|failed)|EADDRINUSE/.test(line)) {
            passed = line.includes('TEST passed')
            child.kill()
          }
        })
      }
    })
    if (patch === 'team.yml') {
      run('plugin', '--profile', 'web', 'remove', 'dsh-zh-bundle')
      assert.ok(!dump().includes('id: dsh-zh-bundle-'))
    }
  } finally {
    rmSync(home, {recursive:true, force:true})
  }
}

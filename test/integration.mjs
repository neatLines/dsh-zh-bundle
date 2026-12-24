import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, cpSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const source = fileURLToPath(new URL('../', import.meta.url))
for (const patch of ['team.yml', 'system-wire.yml', 'retry-zh/production.yml']) {
  console.log('Running', patch)
  const home = mkdtempSync(patch === 'team.yml' ? '/tmp/dsh-check-' : '/tmp/dsh-zh-')
  try {
    const dir = join(home, 'plugins')
    for (const file of ['engineer.yml','engineer.mjs','engineer.txt','lean.yml','lean.mjs',
      'progress.mjs','zh-thinking.mjs','test']) {
      cpSync(join(source, file), join(dir, file), { recursive: true })
    }
    writeFileSync(join(dir, 'zh-thinking.mode'), 'auto\n')
    const args = ['web', ...['engineer.yml','lean.yml','test/'+patch].flatMap(
      file => ['--patch', join(dir, file)]), '--no-open', '--port', '0']
    const child = spawn(process.env.DSH_BIN || 'dsh', args, {
      cwd: home, env: { PATH: process.env.PATH, HOME: home, DSH_HOME: home, LOCAL_DSH_TEST_KEY: 'local' },
      stdio: ['ignore','pipe','pipe']
    })
    await new Promise((resolve, reject) => {
      let passed = false
      const timer = setTimeout(() => child.kill('SIGKILL'), 20000)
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
  } finally {
    rmSync(home, {recursive:true, force:true})
  }
}

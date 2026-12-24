import assert from 'node:assert/strict'
import {apply} from '../src/localization.mjs'

let assemble, command
apply({
  on(name, listener) {
    assert.equal(name, 'system-prompt/assemble')
    assemble = listener
  },
  inject(_, setup) {
    setup({effect:fn=>fn(), commands:{register(def){ command = def }}})
  },
})
const session = {header:{}}
const status = (s, rawInput='status') => command.handler({agent:{session:s}, rawInput})
const original = {name:'tool:bash', text:'Check the [exit code: N] marker on every bash result; investigate failures before moving on.'}
const changed = {name:'tool:bash', text:'unknown private prompt'}
const test = sections => assemble(null,{session},async()=>({sections}))
assert.match(status(session).text,/尚无/)
assert.equal(status(session,'invalid').kind,'error')
const {sections} = await test([original])
assert.match(sections[0].text,/每次检查 bash/)
assert.match(status(session).text,/实际替换 1 条，原文匹配 1 条/)
assert.match(status({}).text,/尚无/)
const inputs = [changed, {name:'tool:write',text:'unknown',retire:true},
  {name:'tool:edit',text:'unknown',complete:true}, {name:'third-party',text:'unknown'}]
assert.deepEqual((await test(inputs)).sections,inputs)
const summary = status(session).text
assert.match(summary,/实际替换 0 条/)
assert.match(summary,/保留原文：tool:bash\n/)
assert.match(summary,/未收录的活跃段落 1 条/)
assert.doesNotMatch(summary,/unknown|private|third-party/)
console.log('Diagnostic matching, fallback and per-session isolation passed')

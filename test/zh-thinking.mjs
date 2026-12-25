import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,copyFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=mkdtempSync(join(tmpdir(),'dsh-zh-unit-'))
process.on("exit",()=>rmSync(dir,{recursive:true,force:true}))
copyFileSync(new URL('../src/zh-thinking.mjs',import.meta.url),join(dir,'zh-thinking.mjs'))
process.env.DSH_HOME=dir
const {apply}=await import(pathToFileURL(join(dir,'zh-thinking.mjs')))
const mode=s=>writeFileSync(join(dir,'zh-thinking.mode'),s)
const listeners=new Map()
const user=(text,kind='user')=>({role:'user',source:{kind},content:[{type:'text',text}]})
const root={session:{surface:{nodes:[]},header:{},snapshotEvents:()=>[{type:'user/message',data:user('继续排查')}]}}
const child={session:{surface:{nodes:[]},header:{origin:'subagent'},snapshotEvents:()=>[]}}
apply({on(k,f){listeners.set(k,f);return ()=>listeners.delete(k)},subagents:{rootOf:()=>root}})
listeners.get('agent/created')({agent:child})
async function check(agent,messages,expected,overrides={}){
 const step={agent,modelSelection:{provider:'csi-provider',model:'DeepSeek-V4.1-Flash-1214',...overrides}}
 const res=await listeners.get('agent/pre-step')(step,async()=>({kind:'enter',messages}))
 assert.equal(res.messages.length,messages.length+Number(expected))
 if(expected){
  const hint=res.messages.find(m=>m.source?.kind==='local-zh-thinking')
  const text='<system-reminder>当前工作语言为简体中文，代码及标识符保持原样。</system-reminder>'
  assert.equal(hint.source.kind,'local-zh-thinking')
  assert.equal(hint.content[0].text,text)
  assert.equal(hint.source.sections[0].text,text)
 }
 return res.messages
}
mode('auto')
await check(child,[user('Investigate','agent-message')],true)
const initial=await check(root,[user('调试一下'),user('English','time-context')],true)
await check(root,initial,false)
await check(root,[user('English <system-reminder>中文</system-reminder>'),user('中文','skill-catalog')],false)
await check(root,[{source:{kind:'user'},content:[{type:'image'}]}],false)
await check(root,[user('中文')],false,{model:'MiniMax-M4'})
await check(root,[user('中文')],false,{reasoningEffort:'off'})
listeners.get('session/event')(root.session,{type:'user/message',data:user('English now')})
await check(child,[user('中文任务','agent-message')],false)
mode('off')
await check(root,[user('继续')],false)
mode('auto')
await check(root,[user('继续')],true)
console.log('Chinese/English, child inheritance, mode, image, retry and model filters passed')

assert.equal(initial[1].source.kind,'local-zh-thinking')
root.session.surface.nodes.push(10)
listeners.get('session/event')(root.session,{type:'user/message',seq:10,data:initial[1]})
await check(root,[user('下一步')],false)
const cleared=await listeners.get('agent/pre-step')({agent:root,modelSelection:{provider:'csi-provider',model:'DeepSeek-V4.1-Flash-1214'}},async()=>({kind:'enter',messages:[user('English only')]}))
assert.match(cleared.messages.at(-1).content[0].text,/preference cleared/)
root.session.surface.nodes.length=0
await check(root,[user('恢复')],true)
console.log('State deduplication, language switch and compaction passed')

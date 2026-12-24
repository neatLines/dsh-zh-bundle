import assert from 'node:assert/strict'
import {apply} from '../src/progress.mjs'
const hooks={}, agents=new Map()
let get,clock=1_000_000
Date.now=()=>clock
const history=[]
const session={header:{},snapshotEvents:()=>history}
const child={header:{origin:'subagent',delegationDepth:1}}
agents.set('root',{session})
const mount=()=>apply({agents,on(k,f){hooks[k]=f},systemPrompt:{context(c){get=()=>c.text({session});assert.equal(c.text({session:child}),'')}}})
mount()
function send(type,data={},surfaceOp='append') {
  const e={type,data,time:clock,surfaceOp}
  history.push(e)
  hooks['session/event'](session,e)
}
const commit=hint=>send('user/message',{source:{kind:'runtime-context',sections:[{name:'progress:checkpoint',text:hint}]}})
const say=text=>send('assistant/message',{message:{content:[{type:'text',text}]}})
send('turn/start')
for(let i=0;i<40;i++)say(' ')
clock+=89999
assert.equal(get(),'')
clock++
const hint=get()
assert.match(hint,/^进度提示/)
assert.equal(get(),hint)
commit(hint)
mount()
clock+=89999
assert.equal(get(),'')
send('subagent/catalog',{childId:'a',name:'reader'})
send('subagent/catalog',{childId:'b',name:'checker'})
send('subagent/catalog',{childId:'c',name:'bad\nname'})
agents.set('a',{status:'running'})
send('user/message',{source:{kind:'agent-message',senderSessionId:'b'}})
clock++
assert.match(get(),/checker（状态未确认）/)
send('user/message',{source:{kind:'subagent-settled',senderSessionId:'b',stopReason:'completed'}})
const strong=get()
assert.match(strong,/^进度检查：已连续静默至少 3 分钟/)
assert.match(strong,/reader（运行中）/)
assert.match(strong,/checker（本轮已结束）/)
assert.ok(!strong.includes('bad'))
commit(strong)
mount()
const info={parentSessionId:'root',id:'a',runId:2,local:true}
hooks['subagent/start'](info)
agents.delete('a')
hooks['subagent/end']({...info,stopReason:'error'})
hooks['subagent/end']({...info,runId:1,stopReason:'completed'})
clock+=179999
assert.equal(get(),'')
clock++
assert.match(get(),/6 分钟.*\n.*reader（失败）/)
commit(get())
say('已收到结果')
clock+=90000
assert.match(get(),/^进度提示/)
send('turn/end')
assert.equal(get(),'')
send('turn/start')
clock+=250000
assert.match(get(),/^进度检查/)
assert.ok(!get().includes('reader'))
console.log('thresholds, repeat, reset, reload, children passed')

const silent = (interrupted=false) => send('assistant/message', {
  interrupted, message: { content: [{type:'tool-call'}, {type:'tool-call'}] },
})
let id = 0
function attempt(name, output, isError=true, args='private') {
  const callId = String(++id)
  send('tool/call', {callId, name, arguments:args})
  const message = {toolCallId:callId, content:[{type:'text',text:output}], isError}
  send('tool/result', {message})
  send('tool/result', {message}, 'replace')
}
send('turn/start')
for(let i=0;i<7;i++) silent()
silent(true)
clock+=60000
assert.equal(get(),'')
silent()
clock--
assert.equal(get(),'')
clock++
for(let i=0;i<3;i++) attempt('bash','secret\n[exit code: 2]',false)
const early=get()
assert.match(early,/^进度提示.*工具返回 3 次，其中失败 3 次.*相同操作/)
assert.doesNotMatch(early,/private|secret/)
mount()
assert.equal(get(),early)
commit(early)
clock+=30000
assert.equal(get(),'')
say('已发现失败')
clock+=60000
assert.equal(get(),'')
send('subagent/catalog',{childId:'d',name:'unit'})
send('user/message',{source:{kind:'subagent-settled',senderSessionId:'d',stopReason:'completed'}})
attempt('bash','ok',false)
clock+=30000
assert.match(get(),/上次正文后工具返回 1 次，其中失败 0 次.*1 个子任务/)
for(const name of ['wait_agent','job_output','job_list','list_agents']){
  for(let i=0;i<3;i++) attempt(name,'same')
  assert.doesNotMatch(get(),/相同操作/)
}
for(const output of ['a','a','b']) attempt('read',output)
assert.doesNotMatch(get(),/相同操作/)
attempt('read','b')
attempt('read','b',true,'changed')
assert.doesNotMatch(get(),/相同操作/)
attempt('read','b',true,'changed')
attempt('read','b',true,'changed')
assert.match(get(),/相同操作/)
attempt('read','ok',false)
assert.doesNotMatch(get(),/相同操作/)
console.log('Early threshold, incremental summaries and failure detection passed')

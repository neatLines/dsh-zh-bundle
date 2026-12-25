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
function send(type,data={}) {
  const e={type,data,time:clock}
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
assert.match(strong,/^进度检查：用户已等待 3 分钟/)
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
send('turn/start')
for(let i=0;i<7;i++) silent()
silent(true)
clock+=60000
assert.equal(get(),'')
silent()
clock--
assert.equal(get(),'')
clock++
const early=get()
assert.equal(early,hint)
for(let i=0;i<3;i++) {
  send('tool/call',{callId:i,name:'bash',arguments:'private'})
  send('tool/result',{message:{toolCallId:i,isError:true,content:[{type:'text',text:'secret'}]}})
}
mount()
assert.equal(get(),early)
commit(early)
clock+=30000
assert.equal(get(),'')
say('已收到结果')
clock+=60000
assert.equal(get(),'')
clock+=30000
assert.equal(get(),hint)
console.log('Early threshold, tool independence and reset passed')

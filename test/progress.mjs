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
assert.equal(hint,'请简短说明已确认的进展，以及接下来要解决的问题，然后继续执行原任务。')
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
const expected='继续调用工具之前，请先输出一段用户可见的进度说明。说明已确认的进展，以及接下来要解决的问题。随后继续执行原任务。'
assert.equal(strong.split('\n')[0],expected)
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
assert.equal(get().split('\n')[0],hint)
send('turn/end')
assert.equal(get(),'')
send('turn/start')
clock+=250000
assert.equal(get(),expected)
commit(get())
mount()
clock+=179999
assert.equal(get(),'')
clock++
assert.equal(get(),expected+'用户已等待 7 分钟。')
commit(get())
clock+=180000
assert.equal(get(),expected+'用户已等待 10 分钟。')
send('turn/start')
clock+=180000
commit('继续调用工具之前，请先输出一段用户可见的进度说明。说明当前已完成的工作和下一步行动，随后继续执行原任务。')
mount()
clock+=179999
assert.equal(get(),'')
clock++
assert.equal(get(),expected+'用户已等待 6 分钟。')
send('turn/start')
clock+=180000
commit('进度检查：用户已等待 3 分钟。先用一两句话说明进展或阻塞，再继续执行。')
mount()
clock+=179999
assert.equal(get(),'')
clock++
assert.equal(get(),expected+'用户已等待 6 分钟。')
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

send('turn/start')
clock+=90000
commit('进度提示：在下个自然节点简短同步新增进展，然后继续工作。已完成就直接交付，用户要求静默时跳过汇报。')
mount()
clock+=89999
assert.equal(get(),'')
clock++
assert.equal(get(),expected)
console.log('Legacy soft reminder restored without duplicate prompt')

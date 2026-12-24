import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const name = 'zh-thinking'
export const inject = ['agents','subagents']
const full='<system-reminder>本轮用户使用中文。调用工具前、收到工具结果后，推理中的自然语言从第一句起均用简体中文。代码、工具名、参数和值保持原样。不要把推理写进最终答复，继续遵循原任务的输出格式。</system-reminder>'
const file = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'zh-thinking.mode')
const kind = 'local-zh-thinking'
const prompt = '<system-reminder>推理使用简体中文，技术标识符保持原样。</system-reminder>'

function detect(s){
 const t=s.replace(/```[\s\S]*?(?:```|$)|`[^`\n]*`|https?:\/\/\S+|\b[\w.-]+(?:_|\/)[\w./-]+\b/g,' ')
 const han=(t.match(/\p{Script=Han}/gu)||[]).length
 const words=t.match(/\b[a-zA-Z]{2,}\b/g)||[]
 const common=words.filter(w=>/^(the|we|to|and|of|is|that|for|this|need|should|can|in|it|let|with|will|but|not|are|if|from|has|was|have|as|be|on|now|next|so|then|there|must|which|since|no|an|by|at|all|or|only|use|our|more|than|same|its|each)$/i.test(w)).length
 if(words.length>=6 && common>=2 && words.length>han)return 'E'
 if(han>=4 && han>=words.length)return 'Z'
 return '-'
}
function label(message){
 return detect(message.content.filter(b=>b.type==='reasoning').map(b=>b.text).join('\n'))
}
// The session event commits the new stage. Proposing a reminder never advances it.
function reset(stage='initial'){
  return {stage, english:0}
}
function advance(state,language){
  if(language==='Z')return reset()
  if(language!=='E')return reset(state.stage==='short'?'initial':state.stage)
  return {...state,english:Math.min(2,state.english+1)}
}
function needed({stage,english}){
  if(stage==='short' && english===1)return 'full'
  if(english<2)return null
  return stage==='initial'?'short':'full'
}

function enabled() {
  try { return readFileSync(file,'utf8').trim() === 'auto' } catch (error) { return error.code === 'ENOENT' }
}

// Only inspect human messages. Skills, tool outputs and delegation messages can be in any language.
function language(message) {
  if (message?.source?.kind !== 'user') return undefined
  const text = message.content.filter(b => b.type === 'text').map(b => b.text).join('\n')
    .replace(/<system-reminder\b[^>]*>[\s\S]*?(?:<\/system-reminder>|$)/gi,'')
  return /\p{Script=Han}/u.test(text)
}

export function apply(ctx) {
  // Only a committed, still-visible message suppresses a later reminder.
  const states = new WeakMap()
  function state(session) {
    if (!states.has(session)) {
      const visible=new Set(session.surface.nodes)
      const record=session.snapshotEvents().findLast(e=>e.type==='user/message' &&
        e.data.source?.kind===kind && visible.has(e.seq))
      states.set(session,record)
    }
    const record=states.get(session)
    return record && session.surface.nodes.includes(record.seq) &&
      record.data.content[0]?.text===prompt
  }
  const drift=new WeakMap()
  const correction='local-zh-recovery'
  function observe(session,event){
    const source=event.data?.source?.kind
    if(event.type==='assistant/message'){
      drift.set(session,advance(drift.get(session),label(event.data.message)))
    }else if(event.type==='user/message'){
      if(source===kind)drift.set(session,reset())
      if(source===correction)drift.set(session,reset(event.data.content[0]?.text===full?'full':'short'))
    }
  }
  function restore(session){
    if(drift.has(session))return
    drift.set(session,reset())
    const events=session.snapshotEvents()
    const start=events.findLastIndex(e=>e.type==='user/message' && [kind,correction].includes(e.data.source?.kind))
    if(start>=0)for(let i=start;i<events.length;i++)observe(session,events[i])
  }
  const latest = new WeakMap()
  ctx.on('session/event', (session, event) => {
    if(drift.has(session))observe(session,event)
    if (event.type !== 'user/message') return
    if(event.data.source?.kind===kind)states.set(session,event)
    const zh = language(event.data)
    if (zh !== undefined) latest.set(session,zh)
  }, {global:true})

  function fromHistory(session) {
    if (!latest.has(session)) {
      const events = session.snapshotEvents()
      const last = events.findLast(e => e.type === 'user/message' && e.data.source?.kind === 'user')
      latest.set(session,language(last?.data) ?? false)
    }
    return latest.get(session)
  }

  const beforeStep = async ({agent,modelSelection,signal},next) => {
    const decision = await next()
    if (decision.kind !== 'enter' || signal?.aborted ||
        modelSelection?.provider !== 'csi-provider' || !/^deepseek-/i.test(modelSelection.model) ||
        ['off','none','disabled'].includes(modelSelection.reasoningEffort) || !enabled()) return decision
    if (decision.messages.some(m => [kind,correction].includes(m.source?.kind))) return decision
    const human = decision.messages.findLast(m => m.source?.kind === 'user')
    let zh = language(human)
    if (zh === undefined) {
      const session = agent.session
      let origin = session
      if (session.header.origin === 'subagent' || session.header.delegationDepth > 0) {
        try { origin = ctx.subagents.rootOf(agent).session } catch { return decision }
      }
      zh = fromHistory(origin)
    }
    restore(agent.session)
    const same=Boolean(state(agent.session))===zh
    const recover=same && zh && needed(drift.get(agent.session))
    if (same && !recover) return decision
    const sourceKind=recover?correction:kind
    const text=recover==='full' ? full : zh ? prompt : '<system-reminder>Previous reasoning language preference cleared. Follow the current user language.</system-reminder>'
    const hint = {
      role:'user', id:randomUUID(), content:[{type:'text',text}],
      source:{kind:sourceKind,form:'snapshot',sections:[{name:sourceKind,text}]}
    }
    const messages=decision.messages.slice()
    const pos=human && !recover ? messages.indexOf(human)+1 : messages.length
    messages.splice(pos,0,hint)
    return {...decision,messages}
  }
  // Register after the coding preset has installed its own prepended time-context hook.
  let off
  function attach() {
    off?.()
    off = ctx.on('agent/pre-step',beforeStep,{prepend:true})
  }
  ctx.on('agent/created',attach,{global:true})
  attach()
}

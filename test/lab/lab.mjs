import http from 'node:http'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {localize, trimEdit} from './variants.mjs'

export const name = 'isolated-lab'
export const inject = ['agents', 'agentPresets', 'tools']
export function apply(ctx) {
  if (!process.env.DSH_HOME?.startsWith('/tmp/dsh-zh-')) throw Error('isolated DSH_HOME only')
  const options = new WeakMap()
  const requests = []
  const captures = []
  const server = http.createServer(async (req,res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw)
    if (body.tools?.length) requests.push(body)
    res.writeHead(200, {'content-type':'text/event-stream'})
    for (const choice of [{delta:{role:'assistant',content:'OK'},finish_reason:null},{delta:{},finish_reason:'stop'}]) {
      res.write('data: '+JSON.stringify({id:'local',object:'chat.completion.chunk',model:body.model,created:100,choices:[{index:0,...choice}]})+'\n\n')
    }
    res.end('data: [DONE]\n\n')
  })
  server.listen(19357, '127.0.0.1')
  ctx.on('system-prompt/assemble',async (_,context,next)=>{
    const result = await next()
    if (!options.get(context.session)?.trim) return result
    const edit = Boolean(ctx.tools.get('edit',context.scope))
    return {...result, sections:result.sections.map(s=>trimEdit(s, edit))}
  },{prepend:true})
  setTimeout(async ()=>{
    try {
      for (const hidden of [false,true]) {
        let schemas
        for (const variant of ['base','context','trim','both']) {
          const translate = ['context','both'].includes(variant)
          const trim = ['trim','both'].includes(variant)
          const handle = await ctx.agents.create({sessionId:'session-'+randomUUID(),meta:{cwd:process.cwd()},
            agentOptions:{provider:'csi-provider',model:'DeepSeek-V4.1-Flash-1214'},setup:async c=>{await ctx.agentPresets.mount(c)}})
          try {
            const a = handle.agent
            options.set(a.session,{trim})
            if (hidden) a.ctx.tools.restrict({deny:['edit']})
            a.ctx.on('agent/pre-step', async (_,next)=>{
              const d = await next()
              if (d.kind !== 'enter') return d
              const messages = d.messages.map(m=>{
                const output = localize(m)
                assert.equal(localize(output),output)
                if (output !== m) captures.push([m.source.kind,m.content[0].text.length-output.content[0].text.length])
                return translate ? output : m
              })
              return {...d,messages}
            },{prepend:true})
            const text = '校验 PROBE_USER_KEEP。Time sampled while preparing turn 1, step 1: unchanged'
            a.followup({role:'user',id:randomUUID(),source:{kind:'user'},content:[{type:'text',text}]})
            await a.whenIdle()
            assert.equal(requests.length,1)
            const {tools,messages} = requests.pop()
            const raw = JSON.stringify(messages)
            const sys = messages.filter(m=>m.role==='system').map(m=>m.content).join('\n')
            const flags = [raw.includes('浏览器时区未知'),raw.includes('当前会话可用技能如下'),sys.includes('局部修改优先使用 edit')]
            console.log('TEST variant',hidden,variant,tools.length,flags,JSON.stringify(captures.splice(0)))
            assert.ok(raw.includes(text) && raw.includes('PROBE_SKILL_KEEP'))
            assert.ok(sys.includes('用 write 覆盖已有文件前先读取'))
            assert.equal(tools.some(t=>t.function.name==='edit'),!hidden)
            assert.deepEqual(flags,[translate,translate,!(hidden && trim)])
            schemas ??= tools
            assert.deepEqual(tools,schemas)
            assert.equal(sys.includes('编辑文件前先读取'),!hidden)
            if (!hidden && variant === 'both') {
              const lift = a.ctx.tools.restrict({deny:['edit']})
              for (const restore of [false,true]) {
                if (restore) lift()
                a.followup({role:'user',id:randomUUID(),source:{kind:'user'},content:[{type:'text',text:'再验证一次'}]})
                await a.whenIdle()
                assert.equal(requests.length,1)
                const follow = requests.pop()
                const wire = JSON.stringify(follow.messages)
                assert.equal(follow.tools.some(t=>t.function.name==='edit'),restore)
                const full = wire.lastIndexOf('局部修改优先使用 edit')
                const brief = wire.lastIndexOf('用 write 覆盖已有文件前先读取。')
                console.log('TEST switch',restore,'prior recommendation retained',full>=0,'latest recommends edit',full>brief)
                assert.equal(full>brief,restore)
                assert.equal(wire.split('PROBE_SKILL_KEEP').length,2)
              }
            }
          } finally { await handle.dispose() }
        }
      }
      console.log('TEST passed')
    } catch(e) { console.log('TEST failed',String(e.stack).slice(0,450).replaceAll("\n"," ")) }
    finally { server.close() }
  },1000)
}

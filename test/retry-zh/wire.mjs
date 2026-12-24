import {apply as progress} from '../../src/progress.mjs'
import http from 'node:http'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
export const name='zh-wire'
export const inject=['agents','agentPresets']
export function apply(ctx){
 if(!process.env.DSH_HOME?.startsWith('/tmp/dsh-zh-'))throw Error('isolated DSH_HOME only')
 const got=[], prefixes=[]
 const server=http.createServer(async(req,res)=>{
  let raw=''
  for await(const b of req)raw+=b
  const j=JSON.parse(raw)
  const index=j.messages.findIndex(m=>m.role==='user' && JSON.stringify(m.content).includes('查询一次工具'))
  const last=j.messages[index+1]??{}
  const active=JSON.stringify(last).includes('推理使用简体中文，技术标识符保持原样。')
  const isTool=j.messages.some(m=>m.role==='tool')
  const main=Boolean(j.tools?.length)
  const count=JSON.stringify(j.messages).split('推理使用简体中文，技术标识符保持原样。').length-1
  if(main){
   const cleared=JSON.stringify(j.messages).split('Previous reasoning language preference cleared.').length-1
   const full=JSON.stringify(j.messages).split('本轮用户使用中文。调用工具前').length-1
   got.push([count,full])
   if(active)prefixes.push(JSON.stringify(j.messages.slice(0,index+2)))
  }
  console.log('TEST wire',got.length,active,isTool,j.messages.slice(-4).map(m=>m.role).join(','))
  res.writeHead(200,{'content-type':'text/event-stream'})
  const tool=main&&got.length<=13
  const delta=tool?{role:'assistant',tool_calls:[{index:0,id:'call_'+got.length,type:'function',function:{name:'list_agents',arguments:'{}'}}]}:{role:'assistant',content:'ok'}
  const lang=['E','-','E','E','E','E','E','Z','E','E','Z','E','Z','Z'][got.length-1]
  if(main)delta.reasoning_content=lang==='E'?'The requested batch is available from the same staging service.':lang==='Z'?'当前批次状态正常。':'lookup_snapshot /srv/status file_path currentKey'
  for(const choice of [{delta,finish_reason:null},{delta:{},finish_reason:tool?'tool_calls':'stop'}]){
   res.write('data: '+JSON.stringify({id:'chatcmpl-local',object:'chat.completion.chunk',model:j.model,created:100,choices:[{index:0,...choice}]})+'\n\n')
  }
  res.end('data: [DONE]\n\n')
 })
 server.listen(19357,'127.0.0.1')
 setTimeout(async()=>{
  try{
   const handle=await ctx.agents.create({sessionId:'session-'+randomUUID(),meta:{cwd:process.cwd()},agentOptions:{provider:'csi-provider',model:'DeepSeek-V4.1-Flash-1214'},setup:async c=>{await ctx.agentPresets.mount(c)}})
   const a=handle.agent
   for(const text of ['查询一次工具']){
    a.followup({role:'user',id:randomUUID(),source:{kind:'user'},content:[{type:'text',text}]})
    await a.whenIdle()
   }
   console.log('TEST received',JSON.stringify(got));console.log('TEST events',a.session.snapshotEvents().slice(-6).map(e=>e.type).join(','))
   const records=a.session.snapshotEvents().filter(e=>e.type==='user/message'&&e.data.source?.kind==='local-zh-recovery')
   assert.deepEqual(got,[[1,0],[1,0],[1,0],[1,0],[2,0],[2,1],[2,1],[2,2],[2,2],[2,2],[3,2],[3,2],[3,2],[3,2]])
   assert.equal(records.length,4)
   // Replay only the first eight completed tool steps with a synthetic clock.
   const events = a.session.snapshotEvents()
   const results = events.filter(e=>e.type==='tool/result' && e.surfaceOp==='append')
   assert.equal(results.length,13)
   const window = events.slice(0,events.indexOf(results[7])+1)
   const clock = Date.now()-61000
   const session = {header:{}, snapshotEvents:()=>window.map(e=>({...e,time:clock}))}
   let render
   progress({on(){}, agents:new Map(), systemPrompt:{context(c){render=c.text}}})
   assert.match(render({session}),/^进度提示.*工具返回 8 次，其中失败 0 次/)
   console.log('TEST progress replay ok')
   await handle.dispose()
   console.log('TEST passed')
  }catch(e){console.log('TEST failed',e.stack?.slice(0,450))}finally{server.close()}
 },1000)
}

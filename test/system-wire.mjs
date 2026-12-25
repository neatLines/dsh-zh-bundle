import http from 'node:http'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
export const name='zh-wire'
export const inject=['agents','agentPresets']
export function apply(ctx){
 if(!process.env.DSH_HOME?.startsWith('/tmp/dsh-zh-'))throw Error('isolated DSH_HOME only')
 const got=[], prefixes=[], checks=[]
 const server=http.createServer(async(req,res)=>{
  let raw=''
  for await(const b of req)raw+=b
  const j=JSON.parse(raw)
  const index=j.messages.findIndex(m=>m.role==='user' && JSON.stringify(m.content).includes('查询一次工具'))
  const last=j.messages[index+1]??{}
  const active=JSON.stringify(last).includes('当前工作语言为简体中文，代码及标识符保持原样。')
  const isTool=j.messages.some(m=>m.role==='tool')
  const main=Boolean(j.tools?.length)
  const count=JSON.stringify(j.messages).split('当前工作语言为简体中文，代码及标识符保持原样。').length-1
  if(main){
   const cleared=JSON.stringify(j.messages).split('Previous reasoning language preference cleared.').length-1
   got.push([active,isTool,count,cleared])
   const sys=j.messages.filter(x=>x.role==='system').map(m=>m.content).join('\n')
   const markers=['你是由 DeepSeek Harness','由 DeepSeek-V4.1-Flash-1214 模型驱动','以 @ 开头','每次检查 bash','用 write 覆盖','编辑文件前','跟踪你启动','web_fetch 返回','create_goal 可从','仅在用户明确要求时创建','只有用户明确要求工作流','全部子智能体并发上限']
   const missing=markers.map((m,i)=>sys.includes(m)?null:i).filter(i=>i!==null)
   if(got.length===1)console.log('TEST system missing',JSON.stringify(missing),'tools',j.tools.length)
   checks.push(!missing.length && !sys.includes('{{model}}') && j.tools.some(t=>t.function.name==='bash' && t.function.description.startsWith('Execute a bash command')))
   if(active)prefixes.push(JSON.stringify(j.messages.slice(0,index+2)))
  }
  console.log('TEST wire',got.length,active,isTool,j.messages.slice(-4).map(m=>m.role).join(','))
  res.writeHead(200,{'content-type':'text/event-stream'})
  const tool=main&&got.length<=4
  const delta=tool?{role:'assistant',tool_calls:[{index:0,id:'call_'+got.length,type:'function',function:{name:'list_agents',arguments:'{}'}}]}:{role:'assistant',content:'ok'}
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
   for(const text of ['查询一次工具','继续检查','English only','恢复中文']){
    a.followup({role:'user',id:randomUUID(),source:{kind:'user'},content:[{type:'text',text}]})
    await a.whenIdle()
   }
   console.log('TEST received',JSON.stringify(got));console.log('TEST events',a.session.snapshotEvents().slice(-6).map(e=>e.type).join(','))
   assert.deepEqual(got,[[true,false,1,0],...Array(5).fill([true,true,1,0]),[true,true,1,1],[true,true,2,1]])
   assert.equal(new Set(prefixes).size,1)
   assert.equal(a.session.snapshotEvents().filter(e=>e.type==='user/message' && e.data.source?.kind==='local-zh-thinking').length,3)
   assert.ok(checks.every(Boolean))
   await handle.dispose()
   console.log('TEST passed')
  }catch(e){console.log('TEST failed',e.stack?.slice(0,450))}finally{server.close()}
 },1000)
}

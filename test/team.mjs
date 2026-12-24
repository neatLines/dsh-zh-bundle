import assert from 'node:assert/strict'
export const name='team-test'
export const inject=['agents','agentPresets','agentTeams','systemPrompt','commands']
export function apply(ctx){
 if(!process.env.DSH_HOME?.startsWith('/tmp/dsh-check-')) throw Error('Use isolated DSH_HOME')
 setTimeout(async()=>{
 try{
 const handle=await ctx.agents.create({sessionId:'session-'+crypto.randomUUID(),meta:{cwd:process.cwd()},setup:async c=>{await ctx.agentPresets.mount(c)}})
 const {agent}=handle
 await agent.whenIdle()
 for(const on of [false,true,false]){
 await ctx.agentTeams.setEnabled(agent,on)
 const a=await ctx.systemPrompt.assemble({agent,scope:agent,session:agent.session,modelSelection:{provider:'test',model:'test'}})
 const status=await ctx.commands.execute(agent,'/dsh-zh status',[],new AbortController().signal)
 console.log('TEST status',status?.result?.text)
 assert.equal(status.result.kind,'success')
 assert.match(status.result.text,/实际替换 [1-9]\d* 条/)
 assert.match(status.result.text,/保留原文：无/)
 const text=a.sections.find(s=>s.name==='tool:subagent')?.text??''
 const count=a.tools.filter(t=>t.name.startsWith('team_task_')).length
 console.log('TEST',on,count,text.length,text.includes('普通模式'),text.includes('团队模式'))
 assert.equal(count,on?4:0)
 assert.equal(text.includes('团队模式'),on)
 assert.equal(text.includes('普通模式'),!on)
 assert.ok(text.includes('并发上限为'))
 const names=a.sections.filter(s=>s.text && !/[一-鿿]/.test(s.text)).map(s=>s.name)
 console.log('TEST remaining sections',JSON.stringify(names))
 assert.deepEqual(names,[])
 assert.equal(a.sections.some(s=>s.name==='team:policy' && s.text.includes('共享任务')),on)
 }
 await handle.dispose()
 console.log('TEST passed')
 }catch(e){console.log('TEST failed',e.stack?.slice(0,320))}
 },1000)
}

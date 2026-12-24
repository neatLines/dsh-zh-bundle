import { createHash } from 'node:crypto'

export const name = 'progress-guidance'
export const inject = ['systemPrompt', 'agents']

const section = 'progress:checkpoint'
const soft = '进度提示：'
const strong = '进度检查：'
const ends = new Map([
  ['completed', '本轮已结束'], ['error', '失败'], ['aborted', '已停止'],
  ['max-tokens', '达到令牌上限'], ['refusal', '未接受任务'],
])

function root(session) {
  return session && session.header.origin !== 'subagent' && !(session.header.delegationDepth > 0)
}

function reset(state, time) {
  state.silentSteps = 0
  state.completed = 0
  state.failed = 0
  state.settled = new Set()
  state.repeat = 0
  state.previous = null
  state.last = time
  state.soft = false
  state.strongAt = null
}

const polling = new Set(['wait_agent', 'job_output', 'job_list', 'list_agents'])

function digest(value) {
  return createHash('sha256').update(value).digest('hex')
}

function toolCall(state, data) {
  // Only compare consecutive serial attempts. Never keep raw arguments or output.
  const serial = state.pending.size === 0
  if (!serial) state.previous = null
  state.pending.set(data.callId, {
    bash: data.name === 'bash',
    key: serial && !polling.has(data.name)
      ? digest(JSON.stringify([data.name, data.arguments])) : null,
  })
}

function toolResult(state, message) {
  const call = state.pending.get(message?.toolCallId)
  if (!call) return
  state.pending.delete(message.toolCallId)
  state.completed++
  const tail = message.content?.at(-1)?.text ?? ''
  const failed = message.isError === true ||
    (call.bash && /(?:^|\n)\[exit code: [1-9]\d*\]\s*$/.test(tail))
  if (failed) state.failed++
  const key = failed && call.key && !state.pending.size
    ? digest(call.key + JSON.stringify(message.content)) : null
  state.repeat = key ? (state.previous === key ? state.repeat + 1 : 1) : 0
  state.previous = key
}

function delta(state) {
  const facts = []
  if (state.completed) facts.push('工具返回 ' + state.completed + ' 次，其中失败 ' + state.failed + ' 次')
  if (state.settled.size) facts.push('收到 ' + state.settled.size + ' 个子任务的结束通知')
  const since = state.reported ? '上次正文后' : '本轮开始后'
  const summary = facts.length ? since + facts.join('，') + '。只说新增发现，不必复述计数。' : ''
  return summary + (state.repeat >= 3
    ? '相同操作已连续多次返回相同失败。说明阻塞并检查假设或改用其他方法。' : '')
}

function record(state, {type, data, time, surfaceOp}) {
  if (type === 'turn/start') {
    state.pending = new Map()
    state.reported = false
    state.children = new Map()
    reset(state, time)
  } else if (type === 'turn/end') {
    state.children = null
  } else if (!state.children) return
  else if (type === 'assistant/message') {
    if (data.interrupted) return
    const blocks = data.message.content
    if (blocks.some(b => b.type === 'text' && b.text.trim())) {
      reset(state, time)
      state.reported = true
    } else if (blocks.some(b => b.type === 'tool-call')) {
      state.silentSteps++
    }
  } else if (type === 'tool/call') {
    toolCall(state, data)
  } else if (type === 'tool/result' && surfaceOp === 'append') {
    toolResult(state, data.message)
  } else if (type === 'subagent/catalog') {
    const label = /^[a-z][a-z0-9-]{0,31}$/.test(data.name ?? '') ? data.name : '子任务' + (state.children.size + 1)
    state.children.set(data.childId, {label})
  } else if (type === 'user/message') {
    const source = data.source
    if (source?.kind === 'subagent-settled') {
      const child = state.children.get(source.senderSessionId)
      if (child) state.settled.add(source.senderSessionId)
      if (child && !child.runId) child.end = source.stopReason
    }
    // A preview or a retry can read the provider repeatedly. Only count committed snapshots.
    if (source?.kind !== 'runtime-context') return
    const hint = source.sections?.find(s => s.name === section)?.text
    if (hint?.startsWith(soft)) state.soft = true
    if (hint?.startsWith(strong)) {
      state.strongAt = time
    }
  }
}

function summarize(children, agents) {
  if (!children.size) return ''
  const rows = []
  for (const [id, child] of children) {
    const running = agents.get(id)?.status === 'running' || child.externalRunning
    const status = running ? '运行中' : ends.get(child.end) ?? '状态未确认'
    rows.push({label:child.label, status, running})
  }
  rows.sort((a,b) => Number(b.running) - Number(a.running))
  const lines = rows.slice(0, 12).map(r => r.label + '（' + r.status + '）')
  if (rows.length > 12) lines.push('另有 ' + (rows.length - 12) + ' 项未列出')
  return '\n本轮直接委派的子任务：' + lines.join('、') + '。结束不代表结果已验证。结合已收到的发现汇总，说明仍在等什么，不逐项报数。'
}

export function apply(ctx) {
  const states = new WeakMap()
  function current(session) {
    let state = states.get(session)
    if (!state) {
      state = {}
      states.set(session, state)
      // A hot reload may happen mid-turn. Restore only this turn, once per session.
      const log = session.snapshotEvents()
      const i = log.findLastIndex(e => e.type === 'turn/start' || e.type === 'turn/end')
      if (i >= 0 && log[i].type === 'turn/start') {
        for (let n=i; n<log.length; n++) record(state,log[n])
      }
    }
    return state
  }

  ctx.on('session/event', (session, event) => {
    if (!root(session)) return
    if (event.type === 'turn/start') states.set(session, {})
    const state = states.get(session)
    if (state) record(state, event)
  }, {global:true})

  for (const kind of ['subagent/start','subagent/end']) {
    ctx.on(kind, info => {
      const parent = ctx.agents.get(info.parentSessionId)?.session
      if (!root(parent)) return
      const child = current(parent).children?.get(info.id)
      if (!child) return
      if (kind === 'subagent/end' && child.runId && child.runId !== info.runId) return
      child.runId = info.runId
      child.externalRunning = !info.local && kind === 'subagent/start'
      child.end = kind === 'subagent/end' ? info.stopReason : undefined
    }, {global:true})
  }

  ctx.systemPrompt.context({
    name: section, order: 125, interpolate: false,
    text: ({ session }) => {
      if (!root(session)) return ''
      const state = current(session)
      if (!state.children) return ''
      const now = Date.now()
      const elapsed = now - state.last
      let hint
      if (elapsed >= 180_000) {
        if (state.strongAt !== null && now - state.strongAt < 180_000) return ''
        // Distinguish consecutive snapshots even if wait_agent spans a whole interval.
        hint = strong + '已连续静默至少 ' + Math.floor(elapsed / 60_000) + ' 分钟。若还要调用工具或继续等待，请先在本次回复正文中用一两句话说明已确认的进展、当前阻塞或下一步，再在同一回复中继续工作。'
      } else if (!state.soft && (elapsed >= 90_000 || (elapsed >= 60_000 && state.silentSteps >= 8))) {
        hint = soft + '在下个自然节点简短同步值得用户了解的新发现、当前进展或等待原因，然后继续工作。'
      } else return ''
      return hint + delta(state) + '若能交付就直接给结果。尊重静默要求，不编造进度，不重复旧消息。' + summarize(state.children,ctx.agents)
    },
  })
}

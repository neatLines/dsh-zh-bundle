export const name = 'progress-guidance'
export const inject = ['systemPrompt', 'agents']

const section = 'progress:checkpoint'
const soft = '请简短说明已确认的进展，以及接下来要解决的问题，然后继续执行原任务。'
const legacySoft = '进度提示：'
const strongPrefix = '继续调用工具之前，请先输出一段用户可见的进度说明。'
const strong = strongPrefix + '说明已确认的进展，以及接下来要解决的问题。随后继续执行原任务。'
const legacyStrong = '进度检查：'
const ends = new Map([
  ['completed', '本轮已结束'], ['error', '失败'], ['aborted', '已停止'],
  ['max-tokens', '达到令牌上限'], ['refusal', '未接受任务'],
])

function root(session) {
  return session && session.header.origin !== 'subagent' && !(session.header.delegationDepth > 0)
}

function reset(state, time) {
  state.silentSteps = 0
  state.last = time
  state.soft = false
  state.strongAt = null
}

function record(state, {type, data, time}) {
  if (type === 'turn/start') {
    state.children = new Map()
    reset(state, time)
  } else if (type === 'turn/end') {
    state.children = null
  } else if (!state.children) return
  else if (type === 'assistant/message') {
    if (data.interrupted) return
    const blocks = data.message.content
    if (blocks.some(b => b.type === 'text' && b.text.trim())) reset(state, time)
    else if (blocks.some(b => b.type === 'tool-call')) state.silentSteps++
  } else if (type === 'subagent/catalog') {
    const label = /^[a-z][a-z0-9-]{0,31}$/.test(data.name ?? '') ? data.name : '子任务' + (state.children.size + 1)
    state.children.set(data.childId, {label})
  } else if (type === 'user/message') {
    const source = data.source
    if (source?.kind === 'subagent-settled') {
      const child = state.children.get(source.senderSessionId)
      if (child && !child.runId) child.end = source.stopReason
    }
    // A preview or a retry can read the provider repeatedly. Only count committed snapshots.
    if (source?.kind !== 'runtime-context') return
    const hint = source.sections?.find(s => s.name === section)?.text
    if (hint?.startsWith(soft) || hint?.startsWith(legacySoft)) state.soft = true
    if (hint?.startsWith(strongPrefix) || hint?.startsWith(legacyStrong)) {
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
  return '\n子任务：' + lines.join('、') + '。结束不代表已验证。'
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
        hint = strong
        if (state.strongAt !== null) hint += '用户已等待 ' + Math.floor(elapsed / 60_000) + ' 分钟。'
      } else if (!state.soft && (elapsed >= 90_000 || (elapsed >= 60_000 && state.silentSteps >= 8))) {
        hint = soft
      } else return ''
      return hint + summarize(state.children,ctx.agents)
    },
  })
}

// Experiments only. Match complete, known host wrappers and never touch user text.
const intro = 'A skill is a reusable set of task-specific instructions. The following skills are available in this session:'
const prefix = '<system-reminder>\n'
const suffix = '\n</system-reminder>'
const clock = /^Time sampled while preparing turn (\d+), step (\d+): ([^\n]+)\nBrowser time zone for this request: unavailable\. Ask the user to clarify otherwise-unqualified dates and times\.\nElapsed since the preceding (model-visible message|step context): ([^\n]+)\.$/

export function localize(message) {
  const {source, content} = message
  if (message.role !== 'user' || content?.length !== 1 || content[0].type !== 'text') return message
  const text = content[0].text
  if (!text.startsWith(prefix) || !text.endsWith(suffix)) return message
  const body = text.slice(prefix.length, -suffix.length)
  let next, meta = source
  if (source?.kind === 'time-context' && source.form === 'snapshot' &&
      source.sections?.length === 1 && source.sections[0].name === 'time-context' && source.sections[0].text === body) {
    const match = clock.exec(body)
    if (!match) return message
    const [,turn,step,stamp,last,elapsed] = match
    next = '准备第 ' + turn + ' 轮第 ' + step + ' 步时采样：' + stamp +
      '\n浏览器时区未知，日期或时间未指定时区时请向用户确认。\n距上一' +
      (last === 'step context' ? '步上下文' : '条模型可见消息') + '：' + elapsed + '。'
    meta = {...source, sections:[{...source.sections[0], text:next}]}
  } else if (source?.kind === 'skill-catalog' && source.form === 'catalog' &&
      body.startsWith(intro + '\n\n<available_skills>')) {
    next = '技能是可复用的任务指引。当前会话可用技能如下。' + body.slice(intro.length)
  } else return message
  return {...message, source:meta, content:[{...content[0],text:prefix+next+suffix}]}
}

export function trimEdit(section, editAvailable) {
  if (editAvailable !== false || section.name !== 'tool:write' || section.retire || section.complete ||
      section.text !== '用 write 覆盖已有文件前先读取，局部修改优先使用 edit。') return section
  return {...section, text:'用 write 覆盖已有文件前先读取。'}
}

import { readFileSync } from 'node:fs'
export const name = 'engineer-guidance'
export const inject = ['systemPrompt']

export function apply(ctx) {
  const guidance = readFileSync(new URL('../prompts/engineer.txt', import.meta.url), 'utf8').trim()
  // The coding preset shadows deployment:persona-suffix with an empty string.
  ctx.systemPrompt.section({
    name: 'local:engineer-guidance',
    order: ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_SUFFIX') + 1,
    interpolate: false,
    text: ({ session }) => {
      const header = session?.header
      if (!header || header.origin === 'subagent' || header.delegationDepth > 0) return ''
      return guidance
    }
  })
}

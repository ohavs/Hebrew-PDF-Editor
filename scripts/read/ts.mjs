import { registerHooks } from 'node:module'
registerHooks({ resolve: (s, c, n) => n(s.startsWith('.') && !/\.[a-z]+$/.test(s) && c.parentURL?.endsWith('.ts') ? `${s}.ts` : s, c) })

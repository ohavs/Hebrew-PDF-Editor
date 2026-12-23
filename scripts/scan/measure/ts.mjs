import { registerHooks } from 'node:module'
registerHooks({ resolve(s, c, next) { return next(/^\.\.?\//.test(s) && !/\.\w+$/.test(s) ? s + '.ts' : s, c) } })

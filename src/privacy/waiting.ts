import { create } from 'zustand'

/** Details are ticked and not covered yet. Until they are, there is no saving beside them: it would look as if they were. */
export const useWaiting = create<{ waiting: boolean }>()(() => ({ waiting: false }))

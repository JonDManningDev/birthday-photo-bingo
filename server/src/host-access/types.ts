import type {readHostSession} from './policies.js'

export type HostSession = NonNullable<Awaited<ReturnType<typeof readHostSession>>>

import kernel from './kernel.wasm?url'
import pageNet from './page.net?url'
import lightNet from './light.net?url'
import type { Look } from './clean'
import type { Quad } from './fit'
import type { Found } from './find'
import type { Ask, Made } from './scan.worker'
import { hire, whole } from '../utils/hire'

type Question = Ask extends infer A ? A extends { id: number } ? Omit<A, 'id'> : never : never
type Place = { size: [number, number]; found: Found }

const scanner = () => hire<Question>(() => new Worker(new URL('./scan.worker.ts', import.meta.url), { type: 'module' }), () => ({ type: 'begin', kernel: whole(kernel), page: whole(pageNet), light: whole(lightNet) } satisfies Ask))
/** One looks through the camera, so that it never waits for the pages that the other makes. */
const eyes = scanner(), hands = scanner()

/** Has it ready before the first photograph. */
export const warmUp = () => hands.begin()
export const coolDown = () => hands.leave()
export const openEyes = () => eyes.begin()
export const closeEyes = () => eyes.leave()
export const lookFor = (picture: ImageBitmap, shape: number) => eyes.ask<Place>({ type: 'look', picture, shape }, [picture])
export const findPage = (photo: Blob) => hands.ask<Place>({ type: 'find', photo })
/** `of` tells one photograph from another: the same page in another look is made from what is still at hand. */
export const makePage = async (of: number, photo: Blob, quad: Quad, turn: number, look: Look) => (await hands.ask<{ made: Made }>({ type: 'make', of, photo, quad, turn, look })).made

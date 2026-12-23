import type { Schema } from './tool-types.ts'
export function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x)
}
const scalar = (x: unknown) => x === null || typeof x === 'string' || typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x))
// 教学子集：拒绝未知关键字，避免把未经实现的规则误认为已校验。
export function assertSchema(s: unknown, path = '$schema'): asserts s is Schema {
  const bad = (why: string): never => { throw new Error(`${path}: ${why}`) }
  if (!isObject(s)) throw new Error(`${path}: schema must be an object`)
  const t = s.type
  if (typeof t !== 'string' || !['object','array','string','number','integer','boolean','null'].includes(t)) bad('unsupported type')
  const keys = ['type','title','description','enum', ...(t === 'object' ? ['properties','required','additionalProperties'] : t === 'array' ? ['items'] : t === 'string' ? ['minLength','maxLength'] : t === 'number' || t === 'integer' ? ['minimum','maximum'] : [])]
  for (const k of Object.keys(s)) if (!keys.includes(k)) bad(`unsupported keyword ${k}`)
  for (const k of ['title','description']) if (Object.hasOwn(s,k) && typeof s[k] !== 'string') bad(`invalid ${k}`)
  if (Object.hasOwn(s,'enum') && (!Array.isArray(s.enum) || !s.enum.length || !s.enum.every(scalar))) bad('enum must contain primitive JSON values')
  if (Object.hasOwn(s,'properties')) {
    if (!isObject(s.properties)) throw new Error(`${path}: invalid properties`)
    for (const [k,v] of Object.entries(s.properties)) assertSchema(v, `${path}.${k}`)
  }
  if (Object.hasOwn(s,'required') && (!Array.isArray(s.required) || !s.required.every(k => typeof k === 'string'))) bad('invalid required')
  if (Object.hasOwn(s,'additionalProperties') && typeof s.additionalProperties !== 'boolean') bad('invalid additionalProperties')
  if (Object.hasOwn(s,'items')) assertSchema(s.items, `${path}.items`)
  for (const k of ['minimum','maximum','minLength','maxLength']) {
    if (!Object.hasOwn(s,k)) continue
    const v = s[k]
    if (typeof v !== 'number' || !Number.isFinite(v) || (k.endsWith('Length') && (!Number.isInteger(v) || v < 0))) bad(`invalid ${k}`)
  }
}
export function validate(s: Schema, v: unknown, path = '$'): string[] {
  const err = (m: string) => [`${path}: ${m}`]
  const typeOK = s.type === 'object' ? isObject(v) : s.type === 'array' ? Array.isArray(v) : s.type === 'null' ? v === null : s.type === 'integer' ? typeof v === 'number' && Number.isInteger(v) : s.type === 'number' ? typeof v === 'number' && Number.isFinite(v) : typeof v === s.type
  if (!typeOK) return err(`expected ${s.type}`)
  if (s.enum && !s.enum.some(x => x === v)) return err('not in enum')
  const errors: string[] = []
  if (isObject(v) && s.type === 'object') {
    for (const k of s.required ?? []) if (!Object.hasOwn(v,k)) errors.push(`${path}.${k}: required`)
    for (const [k,x] of Object.entries(v)) {
      if (s.properties && Object.hasOwn(s.properties,k)) errors.push(...validate(s.properties[k],x,`${path}.${k}`))
      else if (s.additionalProperties === false) errors.push(`${path}.${k}: additional property`)
    }
  }
  if (Array.isArray(v) && s.items) v.forEach((x,i) => errors.push(...validate(s.items!,x,`${path}[${i}]`)))
  if (typeof v === 'number') {
    if (s.minimum !== undefined && v < s.minimum) errors.push(...err('below minimum'))
    if (s.maximum !== undefined && v > s.maximum) errors.push(...err('above maximum'))
  }
  if (typeof v === 'string') {
    const n = [...v].length
    if (s.minLength !== undefined && n < s.minLength) errors.push(...err('below minLength'))
    if (s.maxLength !== undefined && n > s.maxLength) errors.push(...err('above maxLength'))
  }
  return errors
}

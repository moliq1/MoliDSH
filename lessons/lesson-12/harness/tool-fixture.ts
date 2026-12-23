import type { ToolRuntime } from './tool-runtime.ts'
import { setTimeout as sleep } from 'node:timers/promises'
export function installLocal(runtime: ToolRuntime) {
  const off = [runtime.register({name:'add',description:'计算两个数的和',parameters:{type:'object',properties:{a:{type:'number'},b:{type:'number'}},required:['a','b'],additionalProperties:false},parallelSafe:true,execute: args => { const sum = Number(args.a)+Number(args.b); if (!Number.isFinite(sum)) throw new Error("number overflow"); return String(sum) }}),
    runtime.register({name:'get_time',description:'当前 UTC 时间',parameters:{type:'object',additionalProperties:false},parallelSafe:true,execute:()=>new Date().toISOString()}),
    runtime.register({name:'slow',description:'模拟耗时的只读操作',parameters:{type:'object',properties:{ms:{type:'integer',minimum:0,maximum:10000}},required:['ms'],additionalProperties:false},parallelSafe:true,async execute(args,exec){await sleep(Number(args.ms),undefined,{signal:exec.signal});return 'finished'}})]
  return ()=>off.forEach(f=>f())
}

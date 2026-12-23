// Standalone JavaScript/TypeScript experiments for chapter 7.
const parent = { name: 'parent', shared: { count: 0 }, get label() { return this.name } }
const child = Object.create(parent) as typeof parent
child.name = 'child'
child.shared.count++
console.log('prototype:', Object.getPrototypeOf(child) === parent)
console.log('own name:', Object.hasOwn(child, 'name'), parent.name, child.name)
console.log('shared count:', parent.shared.count)
const target = { name: 'root', get label() { return this.name } }
const proxy = new Proxy(target, {
  get(t, key, receiver) {
    console.log('get:', String(key))
    return Reflect.get(t, key, receiver)
  },
})
const derived = Object.create(proxy) as typeof target
Object.defineProperty(derived, 'name', { value: 'plugin' })
console.log('receiver:', derived.label)

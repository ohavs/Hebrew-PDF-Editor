// pdf.js v5 uses Map.prototype.getOrInsertComputed, which Safari and slightly
// older Chrome lack. Each worker is a realm of its own and needs it too.
const add = (proto: any, name: string, value: unknown) => {
  if (!proto[name]) Object.defineProperty(proto, name, { value, writable: true, configurable: true })
}
for (const proto of [Map.prototype, WeakMap.prototype]) {
  add(proto, 'getOrInsertComputed', function (this: Map<unknown, unknown>, key: unknown, make: (k: unknown) => unknown) {
    if (!this.has(key)) this.set(key, make(key))
    return this.get(key)
  })
  add(proto, 'getOrInsert', function (this: Map<unknown, unknown>, key: unknown, value: unknown) {
    if (!this.has(key)) this.set(key, value)
    return this.get(key)
  })
}

export function keepEqualMap<K, V>(previous: ReadonlyMap<K, V> | null, next: ReadonlyMap<K, V>): ReadonlyMap<K, V>
export function keepEqualFields<T extends object>(previous: T | null, next: T): T
export function sameFields(a: object, b: object): boolean

// 테스트용 메모리 Supabase. 앱이 쓰는 조회·저장 메서드만 흉내 낸다.
type Row = Record<string, unknown>
type Result = { data: unknown; error: { message: string } | null; count: number | null }

const PRIMARY: Record<string, string> = { symptom_settings: 'user_id' }

export function createFakeSupabase() {
  const tables: Record<string, Row[]> = {}
  const errors: Record<string, string> = {} // 테이블별로 강제로 낼 오류
  let seq = 0

  function from(table: string) {
    const rows = (tables[table] ??= [])
    const filters: ((r: Row) => boolean)[] = []
    const sorts: [string, boolean][] = []
    let op: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select'
    let payload: Row[] = []
    let single: 'one' | 'maybe' | null = null
    let slice: [number, number] = [0, Infinity]
    const pk = PRIMARY[table] ?? 'id'

    const add = (r: Row) => {
      const row: Row = { ...(pk === 'user_id' ? { user_id: 'me' } : { id: `id-${++seq}` }), ...structuredClone(r) }
      rows.push(row)
      return row
    }
    const run = (): Result => {
      const fail = (message: string): Result => ({ data: null, error: { message }, count: null })
      if (errors[table]) return fail(errors[table])
      const hit = rows.filter((r) => filters.every((f) => f(r)))
      let out: Row[]
      if (op === 'insert') {
        if (payload.some((p) => rows.some((r) => r[pk] === (p[pk] ?? (pk === 'user_id' ? 'me' : undefined))))) return fail('duplicate key')
        out = payload.map(add)
      } else if (op === 'upsert') {
        out = payload.map((p) => {
          const old = rows.find((r) => r[pk] === (p[pk] ?? 'me'))
          return old ? Object.assign(old, structuredClone(p)) : add(p)
        })
      } else if (op === 'update') out = hit.map((r) => Object.assign(r, structuredClone(payload[0])))
      else if (op === 'delete') {
        tables[table] = rows.filter((r) => !hit.includes(r))
        out = hit
      } else {
        out = [...hit]
        for (const [key, asc] of [...sorts].reverse()) out.sort((a, b) => String(a[key]).localeCompare(String(b[key])) * (asc ? 1 : -1))
      }
      const data = structuredClone(out.slice(slice[0], slice[1]))
      if (single) return !data[0] && single === 'one' ? fail('no rows') : { data: data[0] ?? null, error: null, count: null }
      return { data, error: null, count: hit.length }
    }

    const where = (f: (r: Row) => boolean) => (filters.push(f), q)
    const write = (kind: typeof op, value: Row | Row[]) => ((op = kind), (payload = [value].flat()), q)
    const q = {
      select: () => q,
      insert: (v: Row | Row[]) => write('insert', v),
      upsert: (v: Row | Row[]) => write('upsert', v),
      update: (v: Row) => write('update', v),
      delete: () => write('delete', []),
      eq: (k: string, v: unknown) => where((r) => r[k] === v),
      neq: (k: string, v: unknown) => where((r) => r[k] !== v),
      gte: (k: string, v: string) => where((r) => String(r[k]) >= v),
      lte: (k: string, v: string) => where((r) => String(r[k]) <= v),
      in: (k: string, v: unknown[]) => where((r) => v.includes(r[k])),
      or: () => q,
      order: (k: string, o?: { ascending: boolean }) => (sorts.push([k, o?.ascending ?? true]), q),
      limit: (n: number) => ((slice = [0, n]), q),
      range: (a: number, b: number) => ((slice = [a, b + 1]), q),
      single: () => ((single = 'one'), q),
      maybeSingle: () => ((single = 'maybe'), q),
      then: (ok: (r: Result) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve().then(run).then(ok, bad),
    }
    return q
  }

  return {
    supabase: { from },
    tables,
    errors,
    reset() {
      for (const o of [tables, errors]) for (const k of Object.keys(o)) delete o[k]
    },
  }
}

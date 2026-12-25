import Link from '@/components/ProgressLink'
import { baht, CASE_STATUS, fmtDateTime, type AcuCase } from '@/lib/acu/types'

export default function CaseList({ cases, showVet, empty, href }: {
  cases: AcuCase[]; showVet?: boolean; empty: string; href?: (c: AcuCase) => string
}) {
  if (cases.length === 0) return <p className="text-sm text-gray-400 py-6 text-center">{empty}</p>
  return (
    <ul className="divide-y divide-gray-100">
      {cases.map((c) => {
        const slip = c.status === 'accepted' && c.deposit_submitted_at
        return (
          <li key={c.id}>
            <Link href={href ? href(c) : `/admin/acu/cases/${c.id}`} className="flex items-center gap-3 py-3 px-1 hover:bg-gray-50 rounded-lg">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-900 truncate">
                  {c.pets?.name ?? '—'} <span className="font-normal text-gray-500">· {c.customers?.full_name || c.customers?.name}</span>
                </p>
                <p className="text-xs text-gray-500 truncate">
                  {fmtDateTime(c.scheduled_at)}{showVet && ` · หมอ${c.vet?.name ?? '-'}`}
                </p>
              </div>
              <span className="text-sm text-gray-700 shrink-0">{baht(c.total)}</span>
              <span className={`shrink-0 text-xs px-2.5 py-1 rounded-full font-medium ${slip ? 'bg-purple-50 text-purple-700' : CASE_STATUS[c.status].tone}`}>
                {slip ? 'รอเช็คสลิป' : CASE_STATUS[c.status].label}
              </span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

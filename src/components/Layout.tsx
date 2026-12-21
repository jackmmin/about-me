import { Link, NavLink, Outlet } from 'react-router'
import { signOut } from '../auth/useAuth.ts'
import { fetchUsageCached, usageWarnings } from '../lib/usage.ts'
import { useLoad } from '../lib/useLoad.ts'
import { NAV_SECTIONS } from '../sections.ts'
import { ReminderPrompt } from './ReminderPrompt.tsx'
import { SectionIcon } from './SectionIcon.tsx'
import { ThemeToggle } from './ThemeToggle.tsx'

function SearchIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" className={className} aria-hidden="true">
      <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" />
    </svg>
  )
}

function BackupIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M4 14v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5M12 4v11M8 11l4 4 4-4" />
    </svg>
  )
}

function AccountIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20a8 8 0 0 1 16 0" />
    </svg>
  )
}

// 무료 플랜 용량이 80%를 넘으면 모든 화면 위에 띄운다 (조회 실패 시에는 아무것도 안 보임, 결과는 6시간 캐시)
function UsageBanner() {
  const usage = useLoad(fetchUsageCached, [])
  const warnings = usage.data ? usageWarnings(usage.data) : []
  if (warnings.length === 0) return null
  return (
    <div role="alert" className="mb-4 rounded-xl border-2 border-red-500 bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-950/60 dark:text-red-200">
      <p className="font-bold">⚠️ 저장 공간이 거의 찼습니다</p>
      <ul className="mt-1">
        {warnings.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
      <p className="mt-1">
        가득 차면 사진을 더 올릴 수 없습니다.{' '}
        <Link to="/backup" className="font-semibold underline">
          사용량 자세히 보기
        </Link>
      </p>
    </div>
  )
}

const sideLinkClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
    isActive
      ? 'bg-neutral-100 font-semibold dark:bg-neutral-800'
      : 'text-neutral-600 hover:bg-neutral-50 dark:text-neutral-400 dark:hover:bg-neutral-900'
  }`

// PC(md 이상): 왼쪽 사이드바 / 모바일: 하단 탭바
export function Layout() {
  return (
    <div className="min-h-dvh md:flex">
      <aside className="hidden md:sticky md:top-0 md:flex md:h-dvh md:w-56 md:shrink-0 md:flex-col md:border-r md:border-neutral-200 md:px-3 md:py-6 dark:md:border-neutral-800">
        <p className="mb-6 px-3 text-lg font-bold">생활기록</p>
        <nav className="flex flex-col gap-1">
          {NAV_SECTIONS.map((s) => (
            <NavLink key={s.key} to={s.path} end={s.path === '/'} className={sideLinkClass}>
              <SectionIcon section={s.key} className="size-5" />
              {s.label}
            </NavLink>
          ))}
          <NavLink to="/search" className={sideLinkClass}>
            <SearchIcon className="size-5" />
            검색
          </NavLink>
          <NavLink to="/backup" className={sideLinkClass}>
            <BackupIcon className="size-5" />
            백업
          </NavLink>
          <NavLink to="/account" className={sideLinkClass}>
            <AccountIcon className="size-5" />
            계정
          </NavLink>
        </nav>
        <div className="mt-auto flex flex-col gap-1 px-1">
          <ThemeToggle showLabel placement="up" />
          <button
            className="rounded-lg px-2 py-1.5 text-left text-sm text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-900"
            onClick={() => void signOut()}
          >
            로그아웃
          </button>
        </div>
      </aside>

      <header className="flex items-center justify-between px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] md:hidden">
        <p className="font-bold">생활기록</p>
        <div className="flex items-center gap-1">
          <NavLink to="/search" className="rounded-lg p-1.5 text-neutral-500" aria-label="검색">
            <SearchIcon className="size-5" />
          </NavLink>
          <NavLink to="/backup" className="rounded-lg p-1.5 text-neutral-500" aria-label="백업">
            <BackupIcon className="size-5" />
          </NavLink>
          <NavLink to="/account" className="rounded-lg p-1.5 text-neutral-500" aria-label="계정">
            <AccountIcon className="size-5" />
          </NavLink>
          <ThemeToggle />
          <button className="ml-1 text-sm text-neutral-500" onClick={() => void signOut()}>
            로그아웃
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl px-4 pt-4 pb-[calc(5rem+env(safe-area-inset-bottom))] md:px-8 md:pt-6 md:pb-10">
        <UsageBanner />
        <Outlet />
      </main>

      <ReminderPrompt />

      <nav
        className="fixed inset-x-0 bottom-0 z-10 grid border-t border-neutral-200 bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden dark:border-neutral-800 dark:bg-neutral-950/90"
        style={{ gridTemplateColumns: `repeat(${NAV_SECTIONS.length}, minmax(0, 1fr))` }}
      >
        {NAV_SECTIONS.map((s) => (
          <NavLink
            key={s.key}
            to={s.path}
            end={s.path === '/'}
            className={({ isActive }) =>
              `flex flex-col items-center gap-0.5 py-2 text-[11px] ${
                isActive ? 'font-semibold text-neutral-900 dark:text-white' : 'text-neutral-500'
              }`
            }
          >
            <SectionIcon section={s.key} className="size-6" />
            {s.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

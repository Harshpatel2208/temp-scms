import { useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { PromotionNotice } from '@/components/PromotionNotice';
import { ChangePasswordDialog } from '@/components/ChangePasswordDialog';
import { ChevronDown, ChevronsLeft, KeyRound, LogOut, Menu, Moon, Sun, GraduationCap } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useSite } from '@/context/ThemeContext';
import { NAV, ROLE_LABEL } from './nav';
import { useNavItems } from './useNav';
import { Sheet } from '@/components/ui/sheet';
import { cn, initials } from '@/lib/utils';

const sidebarTone = {
  dark: 'bg-[rgb(15_20_34)] text-slate-300 border-white/5',
  light: 'bg-sidebar text-sidebar-foreground border-border',
  brand: 'bg-primary text-primary-foreground border-white/10',
};

function Brand({ collapsed, tone }) {
  const { site } = useSite();
  const b = site.branding;
  return (
    <div className="flex h-14 items-center gap-2.5 px-4">
      {b.logoUrl
        ? <img src={b.logoUrl} alt="" className="h-8 w-8 shrink-0 rounded object-contain" />
        : <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground"><GraduationCap className="h-5 w-5" /></div>}
      {!collapsed && (
        <div className="min-w-0 leading-tight">
          <p className={cn('truncate text-sm font-semibold', tone === 'light' ? 'text-foreground' : 'text-white')}>{b.shortName || b.collegeName}</p>
          <p className="truncate text-[10px] opacity-70">{b.tagline || b.portalTitle}</p>
        </div>
      )}
    </div>
  );
}

/** Consecutive items sharing a `group` become one section. */
function toSections(items) {
  const out = [];
  for (const i of items) {
    const last = out[out.length - 1];
    if (last && last.group === i.group) last.items.push(i);
    else out.push({ group: i.group, items: [i] });
  }
  return out;
}

const matches = (item, path) => (item.end ? path === item.to : path === item.to || path.startsWith(`${item.to}/`));

function NavList({ collapsed, tone, onNavigate }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const sections = toSections(useNavItems());
  const active = tone === 'light' ? 'bg-primary/10 text-primary' : tone === 'brand' ? 'bg-white/20 text-white' : 'bg-white/10 text-white';
  const idle = tone === 'light' ? 'hover:bg-muted' : 'hover:bg-white/8';
  // Only the admin menu is long enough to need folding.
  const foldable = user.role === 'admin' && !collapsed;
  const activeGroup = (NAV[user.role] || []).find((i) => matches(i, pathname))?.group;
  const [open, setOpen] = useState(() => {
    try { return JSON.parse(localStorage.getItem('cp.navgroups')) || {}; } catch { return {}; }
  });
  const save = (next) => { try { localStorage.setItem('cp.navgroups', JSON.stringify(next)); } catch { /* ignore */ } return next; };
  useEffect(() => { if (activeGroup) setOpen((o) => (o[activeGroup] ? o : save({ ...o, [activeGroup]: true }))); }, [activeGroup]);

  return (
    <nav className="flex-1 overflow-y-auto px-2 py-2 scroll-thin" aria-label="Main">
      {sections.map(({ group, items }, n) => {
        // A one-item section named after its item (e.g. My Salary) needs no heading.
        const heading = !collapsed && group && !(items.length === 1 && items[0].label === group) ? group : null;
        const shown = !foldable || !heading || !!open[group];
        return (
          <div key={group || items[0].to} className={cn(n > 0 && (heading ? 'mt-3' : 'mt-2 border-t border-current/10 pt-2'))}>
            {heading && (foldable
              ? (
                <button type="button" onClick={() => setOpen((o) => save({ ...o, [group]: !o[group] }))} aria-expanded={shown}
                  className={cn('flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider opacity-70 hover:opacity-100', idle)}>
                  {heading}<ChevronDown className={cn('h-3.5 w-3.5 transition-transform', !shown && '-rotate-90')} />
                </button>
              )
              : <p className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider opacity-60">{heading}</p>)}
            {shown && (
              <div className="space-y-0.5">
                {items.map((i) => (
                  <NavLink key={i.to} to={i.to} end={i.end} onClick={onNavigate} title={collapsed ? i.label : undefined}
                    className={({ isActive }) => cn('flex items-center gap-3 rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors', isActive ? active : idle, collapsed && 'justify-center')}>
                    <i.icon className="h-[18px] w-[18px] shrink-0" />
                    {!collapsed && <span className="truncate">{i.label}</span>}
                  </NavLink>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

export default function AppShell() {
  const { user, logout } = useAuth();
  const [pwOpen, setPwOpen] = useState(false);
  const { site, dark, toggleDark } = useSite();
  const tone = site.theme.sidebarStyle;
  const [collapsed, setCollapsed] = useState(() => {
    try { const v = localStorage.getItem('cp.sidebar'); return v === null ? site.layout.sidebarCollapsedDefault : v === '1'; } catch { return false; }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setMobileOpen(false), [loc.pathname]);
  useEffect(() => { try { localStorage.setItem('cp.sidebar', collapsed ? '1' : '0'); } catch { /* ignore */ } }, [collapsed]);

  const crumb = useMemo(() => [...(NAV[user.role] || [])].sort((a, b) => b.to.length - a.to.length).find((i) => (i.end ? loc.pathname === i.to : loc.pathname === i.to || loc.pathname.startsWith(`${i.to}/`)))?.label, [loc.pathname, user.role]);

  return (
    <div className="flex h-screen overflow-hidden">
      <aside className={cn('hidden shrink-0 flex-col border-r transition-[width] duration-200 lg:flex', sidebarTone[tone], collapsed ? 'w-[68px]' : 'w-60')}>
        <Brand collapsed={collapsed} tone={tone} />
        <NavList collapsed={collapsed} tone={tone} />
        <button onClick={() => setCollapsed((c) => !c)} className="m-2 flex items-center justify-center gap-2 rounded-md p-2 text-xs opacity-70 hover:bg-white/10 hover:opacity-100" aria-label="Toggle sidebar">
          <ChevronsLeft className={cn('h-4 w-4 transition-transform', collapsed && 'rotate-180')} />{!collapsed && 'Collapse'}
        </button>
      </aside>

      <Sheet open={mobileOpen} onClose={() => setMobileOpen(false)} title="Menu" side="left" className="max-w-[16rem]">
        <div className={cn('flex min-h-full flex-col', sidebarTone[tone])}>
          <Brand tone={tone} />
          <NavList tone={tone} onNavigate={() => setMobileOpen(false)} />
        </div>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b bg-card px-4">
          <button className="rounded-md p-1.5 hover:bg-muted lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
          <p className="min-w-0 truncate text-sm font-semibold">{crumb || ROLE_LABEL[user.role]}</p>
          <div className="flex-1" />
          <button onClick={toggleDark} className="rounded-md p-2 hover:bg-muted" aria-label="Toggle dark mode">{dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</button>
          <div className="flex items-center gap-2.5 border-l pl-3">
            {user.photoUrl
              ? <img src={user.photoUrl} alt="" className="h-8 w-8 rounded-full object-cover" />
              : <div className="grid h-8 w-8 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{initials(user.fullName)}</div>}
            <div className="hidden leading-tight md:block">
              <p className="max-w-[140px] truncate text-xs font-medium">{user.fullName}</p>
              <span className="inline-block rounded bg-primary/10 px-1.5 text-[10px] font-semibold uppercase tracking-wide text-primary">{ROLE_LABEL[user.role]}</span>
            </div>
            <button onClick={() => setPwOpen(true)} className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Change password" title="Change password"><KeyRound className="h-4 w-4" /></button>
            <button onClick={logout} className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Sign out" title="Sign out"><LogOut className="h-4 w-4" /></button>
          </div>
        </header>
        <main className="scroll-thin flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1400px] animate-fade-in p-4 sm:p-6">{user.role === 'student' && <PromotionNotice />}<Outlet /></div>
          {site.layout.footerText && <footer className="px-6 pb-6 text-center text-xs text-muted-foreground">{site.layout.footerText}</footer>}
        </main>
      </div>
      {pwOpen && <ChangePasswordDialog onClose={() => setPwOpen(false)} />}
    </div>
  );
}

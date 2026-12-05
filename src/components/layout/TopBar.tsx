import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, Building2, LifeBuoy, Menu, Moon, Search, Sun, X } from 'lucide-react';
import { useStore, reportSaveError } from '../../store/useStore';
import { ROLE_LABELS, getUserSiteIds } from '../../utils/helpers';
import { markNotificationRead, subscribeNotifications, type AppNotification } from '../../lib/db';
import { enablePushNotifications, getPushSubscription, pushSupported } from '../../lib/push';
import { SearchableSelect } from '../shared/SearchableSelect';

interface TopBarProps {
  darkMode: boolean;
  onToggleTheme: () => void;
  onOpenMenu: () => void;
}

const PORTAL_TITLES: Record<string, string> = {
  facility_manager: 'FM Portal',
  procurement: 'Procurement Portal',
  supervisor: 'Supervisor Portal',
  finance: 'Finance Portal',
  technician: 'Technician Portal',
  admin: 'Admin Portal',
  ict_admin: 'ICT Admin',
};

export default function TopBar({ darkMode, onToggleTheme, onOpenMenu }: TopBarProps) {
  const navigate = useNavigate();
  const { currentUser, requests, sites, vendors, activeSiteId, setActiveSiteId, users } = useStore();
  const [search, setSearch] = useState('');
  const [showBell, setShowBell] = useState(false);
  const [storedNotifications, setStoredNotifications] = useState<AppNotification[]>([]);
  const [pushState, setPushState] = useState<'unsupported' | 'off' | 'on' | 'denied'>('off');
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState('');

  const [popups, setPopups] = useState<AppNotification[]>([]);
  const profileId = currentUser?.id;
  useEffect(() => {
    if (!profileId) return;
    const storageKey = `notification-popups:${profileId}`;
    let seen = new Set<string>();
    try { seen = new Set(JSON.parse(sessionStorage.getItem(storageKey) ?? '[]')); } catch { seen = new Set(); }
    return subscribeNotifications(notifications => {
      setStoredNotifications(notifications);
      const read = new Set(notifications.filter(item => item.readAt).map(item => item.id));
      setPopups(current => current.filter(item => !read.has(item.id)));
    }, profileId, notification => {
      if (notification.readAt || seen.has(notification.id)) return;
      seen.add(notification.id);
      try { sessionStorage.setItem(storageKey, JSON.stringify([...seen].slice(-200))); } catch { seen = new Set([...seen].slice(-200)); }
      setStoredNotifications(current => [notification, ...current.filter(item => item.id !== notification.id)].slice(0, 50));
      setPopups(current => [notification, ...current].slice(0, 3));
    }, reportSaveError);
  }, [profileId]);
  useEffect(() => {
    const check = async () => {
      if (!pushSupported()) { setPushState('unsupported'); return; }
      if (Notification.permission === 'denied') { setPushState('denied'); return; }
      const sub = await getPushSubscription();
      setPushState(sub ? 'on' : 'off');
    };
    void check();
  }, []);

  const enablePush = async () => {
    if (!currentUser) return;
    setPushBusy(true);
    setPushError('');
    try {
      const result = await enablePushNotifications(currentUser.id);
      if (result.ok) setPushState('on'); else setPushError(result.reason ?? 'Unable to enable notifications.');
    } catch (error) {
      setPushError(error instanceof Error ? error.message : 'Unable to enable notifications.');
    } finally {
      setPushBusy(false);
    }
  };

  if (!currentUser) return null;

  // Only FM and technician work is site-scoped; other roles operate across all facilities
  const siteScoped = currentUser.role === 'facility_manager' || currentUser.role === 'technician';
  // Acting FM coverage (spec §5.8): include covered sites while the assignment window is live
  const assignedSiteIds = getUserSiteIds(currentUser, users);
  const site = siteScoped ? sites.find(item => item.id === (activeSiteId ?? currentUser.siteId)) : undefined;
  const siteLabel = site?.name ?? (siteScoped || currentUser.role === 'admin' ? 'All facilities' : ROLE_LABELS[currentUser.role]);
  const slaBreached = requests.filter(request => request.slaBreached && !['PAID', 'CLOSED', 'REJECTED'].includes(request.status)).length;
  const pendingCount = currentUser.role === 'procurement'
    ? requests.filter(request => request.status === 'REQUEST_CREATED').length
    : currentUser.role === 'supervisor'
      ? requests.filter(request => ['PO_GENERATED', 'SUPERVISOR_APPROVAL'].includes(request.status)).length
      : currentUser.role === 'finance'
        ? requests.filter(request => ['PAYMENT_PENDING', 'ADMIN_APPROVED'].includes(request.status)).length
        : currentUser.role === 'admin'
          ? requests.filter(request => !['PAID', 'CLOSED', 'REJECTED'].includes(request.status)).length
          : requests.filter(request => request.siteId === (activeSiteId ?? currentUser.siteId) && !['PAID', 'CLOSED', 'REJECTED'].includes(request.status)).length;
  const term = search.trim().toLowerCase();
  const requestResults = term.length < 2 ? [] : requests.filter(request => [request.requestNumber, request.description, request.siteName, request.vendorName]
    .some(value => value?.toLowerCase().includes(term))).slice(0, 6);
  const siteDestinations: Record<string, string> = { facility_manager: '/fm/facility', supervisor: '/supervisor/facilities', admin: '/admin/site-management', ict_admin: '/ict/facilities' };
  const vendorDestinations: Record<string, string> = { facility_manager: '/fm/vendors', procurement: '/procurement/vendor-onboarding', admin: '/admin/vendors' };
  const siteResults = term.length < 2 || !currentUser || !siteDestinations[currentUser.role] ? [] : sites
    .filter(s => [s.name, s.address].some(v => v?.toLowerCase().includes(term))).slice(0, 3);
  const vendorResults = term.length < 2 || !currentUser || !vendorDestinations[currentUser.role] ? [] : vendors
    .filter(v => [v.name, v.category].some(x => x?.toLowerCase().includes(term))).slice(0, 3);
  const totalResults = requestResults.length + siteResults.length + vendorResults.length;
  const actionNotifications = [
    slaBreached > 0 ? `${slaBreached} active service level agreement breach${slaBreached === 1 ? '' : 'es'}` : null,
    pendingCount > 0 ? `${pendingCount} item${pendingCount === 1 ? '' : 's'} pending your action` : null,
  ].filter((item): item is string => Boolean(item));
  const unreadCount = storedNotifications.filter(notification => !notification.readAt).length + actionNotifications.length;
  const openNotification = async (notification: AppNotification) => {
    setPopups(current => current.filter(item => item.id !== notification.id));
    setShowBell(false);
    if (notification.link?.startsWith('/') && !notification.link.startsWith('//')) navigate(notification.link);
    if (!notification.readAt) {
      try {
        await markNotificationRead(notification.id);
        setStoredNotifications(current => current.map(item => item.id === notification.id ? { ...item, readAt: new Date().toISOString() } : item));
      } catch (error) {
        reportSaveError(error);
      }
    }
  };

  return (
    <header className="app-topbar">
      <div className="topbar-identity">
      <button className="topbar-icon mobile-menu" onClick={onOpenMenu} aria-label="Open navigation"><Menu size={17} /></button>
      <div className="topbar-title">
        <span className="mobile-brand">Propel Works</span>
        <strong>{PORTAL_TITLES[currentUser.role] ?? ROLE_LABELS[currentUser.role]}</strong>
        <span className="tb-sep" aria-hidden="true" />
        <span className="tb-sub">{siteLabel} · {new Date().toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</span>
      </div>
      </div>
      <div className="topbar-context">
      <div className="global-search">
        <Search size={14} />
        <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search requests, sites, vendors…" aria-label="Global search" />
        {search && <button onClick={() => setSearch('')} aria-label="Clear search"><X size={13} /></button>}
        {search.trim().length >= 2 && (
          <div className="search-results">
            {totalResults ? <>
              {requestResults.map(request => (
                <button key={request.id} onClick={() => { navigate(`/request/${request.id}`); setSearch(''); }}>
                  <strong>{request.requestNumber}</strong><span>{request.description}</span><small>Request · {request.siteName}</small>
                </button>
              ))}
              {siteResults.map(s => (
                <button key={s.id} onClick={() => { setActiveSiteId(s.id); navigate(siteDestinations[currentUser!.role]); setSearch(''); }}>
                  <strong>{s.name}</strong><span>{s.address}</span><small>Facility</small>
                </button>
              ))}
              {vendorResults.map(v => (
                <button key={v.id} onClick={() => { navigate(vendorDestinations[currentUser!.role]); setSearch(''); }}>
                  <strong>{v.name}</strong><span>{v.category}</span><small>Vendor</small>
                </button>
              ))}
            </> : <p>No matching requests, facilities or vendors</p>}
          </div>
        )}
      </div>
        {siteScoped && (assignedSiteIds.length > 1 ? (
          <SearchableSelect className="site-pill bg-transparent" value={site?.id ?? ''} onChange={event => setActiveSiteId(event.target.value)} aria-label="Switch facility">
            {assignedSiteIds.map(id => <option key={id} value={id}>{sites.find(item => item.id === id)?.name ?? id}</option>)}
          </SearchableSelect>
        ) : (
          <span className="site-pill"><Building2 size={13} />{site?.name ?? 'All sites'}</span>
        ))}
      </div>
      <div className="topbar-actions">
        <button className="topbar-icon" onClick={() => navigate('/support')} title="Help & support" aria-label="Help and support"><LifeBuoy size={15} /></button>
        <button className="topbar-icon" onClick={onToggleTheme} title={darkMode ? 'Use light mode' : 'Use dark mode'} aria-label="Toggle theme">{darkMode ? <Sun size={15} /> : <Moon size={15} />}</button>
        <div className="notification-wrap">
          <button className="topbar-icon" onClick={() => setShowBell(value => !value)} aria-label="Notifications"><Bell size={15} />{unreadCount > 0 && <span className="notification-dot" />}</button>
          {showBell && <div className="notification-panel"><div><strong>Notifications</strong><button onClick={() => setShowBell(false)}><X size={13} /></button></div>{pushState === 'off' && <button className="block w-full text-left px-3 py-2 border-t border-slate-100 text-xs font-bold text-brand-600" onClick={() => void enablePush()} disabled={pushBusy}>{pushBusy ? 'Enabling…' : 'Enable push notifications on this device'}</button>}{pushState === 'denied' && <p className="px-3 py-2 border-t border-slate-100 text-xs text-amber-600">Push notifications are blocked — allow them in browser settings</p>}{pushError && <p className="px-3 py-2 text-xs text-red-600">{pushError}</p>}{actionNotifications.map(message => <p key={message}>{message}</p>)}{storedNotifications.map(notification => <button key={notification.id} className={`block w-full text-left px-3 py-2 border-t border-slate-100 ${notification.readAt ? 'opacity-60' : ''}`} onClick={() => void openNotification(notification)}><strong className="block text-xs">{notification.title}</strong><span className="text-xs text-slate-500">{notification.body}</span></button>)}{!actionNotifications.length && !storedNotifications.length && <p>No pending actions</p>}</div>}
        </div>
      </div>
      <section className="notification-popups" aria-label="New notifications" aria-live="polite" aria-relevant="additions">
        {popups.map(notification => <div className="notification-popup" key={notification.id}>
          <Bell size={18} aria-hidden="true" />
          <button className="notification-popup-open" onClick={() => void openNotification(notification)}>
            <strong>{notification.title}</strong><span>{notification.body}</span><small>Open notification</small>
          </button>
          <button className="notification-popup-dismiss" aria-label={`Dismiss notification: ${notification.title}`} onClick={() => setPopups(current => current.filter(item => item.id !== notification.id))}><X size={16} /></button>
        </div>)}
      </section>
    </header>
  );
}

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, API_BASE, rows } from './api';
import './styles.css';

const SEED_USER = '8f2a9c10-4b3e-4d11-9a22-01aabbccdde1';
const icon = (name) => <span className="material-symbols-outlined" aria-hidden="true">{name}</span>;
const getId = (x) => x?.id ?? x?.event_id ?? x?.uuid ?? '';
const getTitle = (x) => x?.title ?? x?.name ?? 'Campus event';
const getVenue = (x) => x?.venue ?? x?.location ?? x?.place ?? 'Campus venue';
const getCapacity = (x) => Number(x?.capacity ?? x?.seat_capacity ?? 0);
const getImage = (x) => x?.image_url ?? x?.image ?? x?.banner_url ?? '';
const asDate = (x) => x?.starts_at ?? x?.start_time ?? x?.date ?? x?.time ?? '';
const niceDate = (value) => {
  if (!value) return 'Date to be announced';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
};

function App() {
  const [events, setEvents] = useState([]);
  const [registrations, setRegistrations] = useState([]);
  const [userId, setUserId] = useState(() => localStorage.getItem('campus-connect-user-id') || SEED_USER);
  const [userDraft, setUserDraft] = useState(userId);
  const [role, setRole] = useState(() => localStorage.getItem('campus-connect-role') || 'student');
  const [view, setView] = useState(() => (localStorage.getItem('campus-connect-role') || 'student') === 'organizer' ? 'organizer' : 'discover');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [attendees, setAttendees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [apiIssue, setApiIssue] = useState(false);
  const [notice, setNotice] = useState('');

  const loadEvents = useCallback(async () => {
    setLoading(true); setError('');
    try { setEvents(rows(await api.events())); setApiIssue(false); }
    catch (e) { setApiIssue(true); setError(`${e.message}. Check that the Render service is awake and allows browser requests.`); }
    finally { setLoading(false); }
  }, []);
  const loadRegistrations = useCallback(async (id) => {
    if (!id) { setRegistrations([]); return; }
    try { setRegistrations(rows(await api.myRegistrations(id))); }
    catch (e) { setRegistrations([]); setError(e.message); }
  }, []);

  useEffect(() => { loadEvents(); }, [loadEvents]);
  useEffect(() => { loadRegistrations(userId); }, [userId, loadRegistrations]);

  const regsEventIds = useMemo(() => new Set(registrations.map(r => String(r.event_id ?? r.event?.id ?? ''))), [registrations]);
  const visibleEvents = useMemo(() => events.filter(event => {
    const title = getTitle(event).toLowerCase();
    const full = event.status === 'full' || (getCapacity(event) > 0 && Number(event.registration_count ?? event.registered_count ?? 0) >= getCapacity(event));
    return title.includes(query.toLowerCase()) && (filter === 'all' || (filter === 'full' ? full : !full));
  }), [events, query, filter]);

  async function applyUser() {
    const next = userDraft.trim();
    if (!next) return;
    setUserId(next); localStorage.setItem('campus-connect-user-id', next); setError('');
  }
  async function openDetail(event) {
    setSelected(event); setDetail(event); setAttendees([]); setError('');
    try {
      const result = await api.event(getId(event), userId);
      setDetail(result?.event ?? result?.data ?? result ?? event);
    } catch (e) { setError(`Event details: ${e.message}`); }
    if (role === 'organizer') {
      try { setAttendees(rows(await api.attendees(getId(event), userId))); }
      catch (e) { if (e.status !== 403 && e.status !== 401) setError(`Attendee list: ${e.message}`); }
    }
  }
  async function register(event) {
    setBusy(true); setError(''); setNotice('');
    try {
      await api.register(getId(event), userId);
      setNotice('Your seat is reserved.');
      await Promise.all([loadEvents(), loadRegistrations(userId)]);
      if (selected && String(getId(selected)) === String(getId(event))) await openDetail(event);
    } catch (e) {
      if (e.status === 409) setNotice('You already have a registration for this event.');
      else setError(`Registration failed: ${e.message}`);
    } finally { setBusy(false); }
  }

  const currentViewLabel = { discover: 'GET /api/events', registrations: 'GET /api/me/registrations', organizer: 'GET /api/events/{id}/registrations', admin: 'API overview' }[view];
  function changeRole(nextRole) {
    setRole(nextRole); localStorage.setItem('campus-connect-role', nextRole);
    setView(nextRole === 'admin' ? 'admin' : nextRole === 'organizer' ? 'organizer' : 'discover');
    setSelected(null);
  }
  const navigation = role === 'organizer'
    ? [['organizer', 'event_note', 'Organizer Studio'], ['discover', 'explore', 'Event directory']]
    : role === 'admin'
      ? [['admin', 'dashboard', 'Admin overview'], ['organizer', 'event_note', 'Organizer Studio'], ['discover', 'explore', 'Event directory']]
      : [['discover', 'explore', 'Discover Events'], ['registrations', 'confirmation_number', 'My Registrations']];
  return <div className="app-shell">
    <aside className="rail">
      <div>
        <div className="brand"><span className="brand-mark">{icon('campaign')}</span><span><b>Campus Connect</b><small>State University Hub</small></span></div>
        <nav className="side-nav" aria-label="Campus navigation">
          {navigation.map(([key, glyph, label]) => <button key={key} className={view === key ? 'nav-item active' : 'nav-item'} onClick={() => setView(key)}>{icon(glyph)}<span>{label}</span>{key === 'registrations' && <i>{registrations.length}</i>}</button>)}
        </nav>
        <div className="host-card"><small>{role === 'organizer' ? 'Organizer workspace' : role === 'admin' ? 'Campus operations' : 'Your campus'}</small><p>{role === 'organizer' ? 'Review event rosters and monitor attendee counts.' : role === 'admin' ? 'Review campus event activity and tools.' : 'Find events and keep track of your reservations.'}</p>{role !== 'organizer' && <button className="button secondary" onClick={() => { changeRole('organizer'); }}>{icon('groups')} Organizer Studio</button>}</div>
      </div>
      <div className="connection"><span className={apiIssue ? 'green-dot offline' : 'green-dot'}/><b>{apiIssue ? 'API connection issue' : 'Campus API'}</b><code>{currentViewLabel}</code><small>Role context: {role}</small></div>
    </aside>
    <section className="workspace">
      <header className="topbar"><label className="search">{icon('search')}<input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search campus events…" aria-label="Search events"/>{query && <button onClick={() => setQuery('')} aria-label="Clear search">×</button>}</label>
        <div className="user-control"><span>{icon('person')}</span><label htmlFor="role-select">Role</label><select id="role-select" value={role} onChange={e => changeRole(e.target.value)} aria-label="Choose interface role"><option value="student">Student</option><option value="organizer">Organizer</option><option value="admin">Admin overview</option></select><label htmlFor="user-id">User ID</label><input id="user-id" value={userDraft} onChange={e => setUserDraft(e.target.value)} onKeyDown={e => e.key === 'Enter' && applyUser()} aria-label="Current user ID"/><button className="apply-user" onClick={applyUser}>Apply</button></div>
      </header>
      <main className="main-content">
        {error && <div className="alert error" role="alert"><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss">×</button></div>}
        {notice && <div className="alert success" role="status"><span>{notice}</span><button onClick={() => setNotice('')} aria-label="Dismiss">×</button></div>}
        {view === 'discover' && <>
          <div className="page-heading"><div><span className="eyebrow">YOUR CAMPUS, IN MOTION</span><h1>Happening on Campus</h1><p>Find your next idea, community, or unforgettable afternoon.</p></div><button className="button ghost" onClick={loadEvents}>{icon('refresh')} Refresh events</button></div>
          <div className="filters"><div className="filter-tabs">{[['all','All events'],['open','Open seats'],['full','Full']].map(([key,label]) => <button key={key} className={filter===key?'filter active-filter':'filter'} onClick={() => setFilter(key)}>{label}</button>)}</div><span>{visibleEvents.length} events to explore</span></div>
          {loading ? <div className="state-card"><div className="spinner"/><b>Finding campus events…</b><span>Connecting to the live event feed</span></div> : visibleEvents.length ? <div className="event-grid">{visibleEvents.map((event, index) => <EventCard key={getId(event) || index} event={event} role={role} registered={regsEventIds.has(String(getId(event)))} busy={busy} onDetails={() => openDetail(event)} onRegister={() => register(event)}/>)}</div> : <Empty iconName="event_busy" title={query ? 'No events match your search' : 'No events available yet'} text={query ? 'Try another title or clear the search.' : 'New campus events will appear here when they are published.'} />}
        </>}
        {view === 'registrations' && <><div className="page-heading"><div><span className="eyebrow">YOUR EVENT PASSES</span><h1>My Registrations</h1><p>Your confirmed seats from <code>GET /api/me/registrations</code>.</p></div><span className="count-pill">{registrations.length} {registrations.length===1?'reservation':'reservations'}</span></div>{registrations.length ? <div className="event-grid">{registrations.map((reg,index) => { const ev = reg.event ?? events.find(e => String(getId(e)) === String(reg.event_id)) ?? { ...reg, title: reg.event_title }; return <RegistrationCard key={getId(reg)||index} registration={reg} event={ev} onDetails={() => openDetail(ev)}/>; })}</div> : <Empty iconName="confirmation_number" title="Your next campus moment is waiting" text="Events you register for will show up here." action={<button className="button primary" onClick={() => setView('discover')}>Explore events</button>} />}</>}
        {view === 'organizer' && <><div className="page-heading"><div><span className="eyebrow">ORGANIZER WORKSPACE</span><h1>Manage campus events</h1><p>Review your event roster and monitor registration activity.</p></div><button className="button ghost" onClick={loadEvents}>{icon('refresh')} Refresh events</button></div><div className="admin-stats"><article><span>{icon('event')}</span><small>EVENTS IN DIRECTORY</small><b>{events.length}</b></article><article><span>{icon('event_available')}</span><small>OPEN EVENTS</small><b>{events.filter(e => !['full', 'closed', 'cancelled'].includes(String(e.status || 'open').toLowerCase())).length}</b></article><article><span>{icon('groups')}</span><small>TOTAL SEAT CAPACITY</small><b>{events.reduce((total, event) => total + getCapacity(event), 0)}</b></article></div><div className="organizer-note"><span className="note-icon">{icon('info')}</span><div><b>Event rosters</b><p>Select an event to view attendee details and its registration list.</p></div></div>{events.length ? <div className="studio-list">{events.map((event,index) => <article className="studio-row" key={getId(event)||index}><div className="studio-icon">{icon('event')}</div><div className="studio-copy"><h2>{getTitle(event)}</h2><p>{getVenue(event)} <span>·</span> {niceDate(asDate(event))}</p><code>{getId(event)}</code></div><button className="button secondary" onClick={() => openDetail(event)}>View attendees {icon('arrow_forward')}</button></article>)}</div> : <Empty iconName="event_note" title="No events to manage yet" text="The event directory will appear here when the API has events."/>}</>}
        {view === 'admin' && <><div className="page-heading"><div><span className="eyebrow">CAMPUS OPERATIONS</span><h1>Admin overview</h1><p>At a glance: event inventory and your current registration context.</p></div><button className="button ghost" onClick={loadEvents}>{icon('refresh')} Refresh data</button></div><div className="admin-stats"><article><span>{icon('event')}</span><small>EVENTS LOADED</small><b>{events.length}</b></article><article><span>{icon('confirmation_number')}</span><small>YOUR REGISTRATIONS</small><b>{registrations.length}</b></article><article><span>{icon('event_available')}</span><small>OPEN EVENTS</small><b>{events.filter(e => (e.status || 'open') !== 'full').length}</b></article></div><div className="organizer-note"><span className="note-icon">{icon('info')}</span><div><b>Admin role is a display mode</b><p>This API does not provide sign-in, role checks, or admin management endpoints. Restrict privileged actions on the server before using this view for real administration.</p></div></div><button className="button secondary" onClick={() => setView('organizer')}>Open Organizer Studio {icon('arrow_forward')}</button></>}
        <footer className="page-footer"><span>Campus Connect</span><span>Live data from {new URL(API_BASE).host}</span></footer>
      </main>
    </section>
    {selected && <div className="modal-backdrop" onMouseDown={e => e.target===e.currentTarget && setSelected(null)}><section className="event-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><button className="close-modal" onClick={() => setSelected(null)} aria-label="Close">×</button>
      {getImage(detail) ? <img className="modal-cover" src={getImage(detail)} alt=""/> : <div className="modal-cover modal-placeholder">{icon('celebration')}</div>}
      <div className="modal-content"><span className="eyebrow">EVENT DETAILS · GET /api/events/{'{id}'}</span><h2 id="modal-title">{getTitle(detail)}</h2><p className="modal-meta">{icon('location_on')} {getVenue(detail)} <span>·</span> {icon('schedule')} {niceDate(asDate(detail))}</p>{detail.description && <p className="description">{detail.description}</p>}
        <div className="detail-stats"><span><small>CAPACITY</small><b>{getCapacity(detail) || '—'} seats</b></span><span><small>STATUS</small><b>{detail.status || 'Open'}</b></span><span><small>EVENT ID</small><b className="mono">{getId(detail)}</b></span></div>
        {role === 'organizer' && <div className="attendee-block"><div className="attendee-title"><span><b>Attendee list</b><small>GET /api/events/{'{id}'}/registrations</small></span><span className="attendee-count">{attendees.length}</span></div>{attendees.length ? <div className="attendee-list">{attendees.map((a,i) => <div key={getId(a)||a.user_id||i}><span className="avatar-small">{String(a.name??a.email??a.user_id??'?').slice(0,1).toUpperCase()}</span><span>{a.name ?? a.email ?? a.user_id ?? `Attendee ${i+1}`}</span><code>{a.status ?? 'registered'}</code></div>)}</div> : <p className="attendee-empty">No attendee data available for this user, or this event has no registrations.</p>}</div>}
      </div><div className="modal-actions"><button className="button ghost" onClick={() => setSelected(null)}>Close</button>{role === 'student' && !regsEventIds.has(String(getId(detail))) && <button className="button primary" disabled={busy || detail.status==='full'} onClick={() => register(detail)}>{icon('confirmation_number')} {busy?'Reserving…':'Reserve a seat'}</button>}</div>
    </section></div>}
  </div>;
}

function EventCard({event, role, registered, busy, onDetails, onRegister}) {
  const capacity=getCapacity(event), count=Number(event.registration_count ?? event.registered_count ?? event.attendee_count ?? 0), full=event.status==='full'||(capacity>0&&count>=capacity), image=getImage(event);
  return <article className="event-card"><button className="card-image" onClick={onDetails} aria-label={`View ${getTitle(event)} details`}>{image ? <img src={image} alt="" loading="lazy"/> : <span className="image-art">{icon(['emoji_events','lightbulb','music_note','groups'][Math.abs(String(getId(event)).length)%4])}</span>}<span className={full?'status-badge full-badge':'status-badge'}><i/> {full?'Full':event.status==='draft'?'Coming soon':'Open'}</span></button><div className="card-content"><div className="event-meta"><span>{icon('location_on')}{getVenue(event)}</span><span>{icon('schedule')}{niceDate(asDate(event))}</span></div><h2>{getTitle(event)}</h2>{event.description && <p className="card-description">{event.description}</p>}<div className="card-bottom"><span className="seats">{capacity ? `${count} / ${capacity} seats` : 'Campus event'}</span>{role === 'student' ? <button className={registered?'button registered':'button primary'} disabled={registered||full||busy} onClick={onRegister}>{registered?'Registered':full?'Event full':'Reserve seat'}</button> : <button className="button secondary" onClick={onDetails}>Manage event {icon('arrow_forward')}</button>}</div></div></article>;
}
function RegistrationCard({registration,event,onDetails}) { return <article className="registration-card"><div className="ticket-top"><span className="confirmed">{icon('check_circle')} Confirmed</span><code>{getId(registration)}</code></div><div className="ticket-main"><h2>{getTitle(event)}</h2><p>{getVenue(event)} <span>·</span> {niceDate(asDate(event))}</p><div className="ticket-event-id"><span>EVENT REFERENCE</span><code>{registration.event_id ?? getId(event)}</code></div></div><button className="ticket-open" onClick={onDetails}>View event details {icon('arrow_forward')}</button></article>; }
function Empty({iconName,title,text,action}) { return <div className="empty-state"> <span>{icon(iconName)}</span><h2>{title}</h2><p>{text}</p>{action}</div>; }

createRoot(document.getElementById('root')).render(<React.StrictMode><App/></React.StrictMode>);

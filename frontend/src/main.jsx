import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, API_BASE, rows } from './api';
import './styles.css';

const SEED_USER = '8f2a9c10-4b3e-4d11-9a22-01aabbccdde1';
const icon = (name) => <span className="material-symbols-outlined" aria-hidden="true">{name}</span>;
const idOf = (item) => item?.id ?? item?.event_id ?? '';
const eventOf = (registration, events) => registration?.event ?? registration?.events ?? events.find((event) => String(idOf(event)) === String(registration?.event_id)) ?? { title: registration?.event_title || 'Campus event', id: registration?.event_id };
const capacityOf = (event) => Number(event?.capacity ?? event?.seat_capacity ?? 0);
const countOf = (event) => Number(event?.registration_count ?? event?.registered_count ?? 0);
const fullOf = (event) => String(event?.status || '').toLowerCase() === 'full' || (capacityOf(event) > 0 && countOf(event) >= capacityOf(event));
const openOf = (event) => ['open', 'published', 'active'].includes(String(event?.status || 'open').toLowerCase()) && !fullOf(event);
const dateOf = (event) => event?.starts_at ?? event?.start_time ?? event?.date ?? '';
const niceDate = (value) => {
  if (!value) return 'Date to be announced';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
};
const shortId = (value) => value ? `${String(value).slice(0, 8)}…${String(value).slice(-4)}` : '—';

function App() {
  const [events, setEvents] = useState([]);
  const [users, setUsers] = useState([]);
  const [registrations, setRegistrations] = useState([]);
  const [userId, setUserId] = useState(() => localStorage.getItem('campus-connect-user-id') || SEED_USER);
  const [role, setRole] = useState(() => localStorage.getItem('campus-connect-role') || 'student');
  const [view, setView] = useState(() => localStorage.getItem('campus-connect-role') || 'student');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [attendees, setAttendees] = useState([]);
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [publishBusy, setPublishBusy] = useState(false);
  const [apiIssue, setApiIssue] = useState(false);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    try {
      setEvents(rows(await api.events()));
      setApiIssue(false);
    } catch (cause) {
      setApiIssue(true);
      setError(cause.message);
    } finally { setLoading(false); }
  }, []);

  const loadUsers = useCallback(async () => {
    try {
      const result = rows(await api.users());
      setUsers(result);
      if (result.length && !result.some((user) => user.id === userId)) {
        const preferred = result.find((user) => user.role === role) || result[0];
        setUserId(preferred.id);
        localStorage.setItem('campus-connect-user-id', preferred.id);
      }
    } catch (cause) {
      if (cause.status === 405) { setUsers([]); return; }
      setError((current) => current || `Could not load database users: ${cause.message}`);
    }
  }, [role, userId]);

  const loadRegistrations = useCallback(async (activeId) => {
    if (!activeId) { setRegistrations([]); return; }
    try { setRegistrations(rows(await api.myRegistrations(activeId))); }
    catch (cause) { setRegistrations([]); setError((current) => current || cause.message); }
  }, []);

  useEffect(() => { loadEvents(); loadUsers(); }, [loadEvents, loadUsers]);
  useEffect(() => { loadRegistrations(userId); }, [userId, loadRegistrations]);
  const searchRef = useRef(null);
  useEffect(() => {
    const onShortcut = (event) => {
      if (event.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, []);

  const activeUser = users.find((user) => user.id === userId);
  const activeEmail = activeUser?.email || 'No profile email';
  const ownedEvents = useMemo(() => events.filter((event) => String(event.organizer_id) === String(userId)), [events, userId]);
  const otherEvents = useMemo(() => events.filter((event) => String(event.organizer_id) !== String(userId)), [events, userId]);
  const registeredIds = useMemo(() => new Set(registrations.map((item) => String(item.event_id ?? item.event?.id ?? item.events?.id ?? ''))), [registrations]);
  const visibleEvents = useMemo(() => events.filter((event) => {
    const matches = `${event.title || ''} ${event.description || ''}`.toLowerCase().includes(query.toLowerCase());
    return matches && (filter === 'all' || (filter === 'full' ? fullOf(event) : openOf(event)));
  }), [events, query, filter]);
  const totalCapacity = events.reduce((sum, event) => sum + capacityOf(event), 0);
  const totalRegistrations = events.reduce((sum, event) => sum + countOf(event), 0);
  const fillPercent = totalCapacity ? Math.round((totalRegistrations / totalCapacity) * 100) : 0;

  function switchRole(nextRole) {
    setRole(nextRole);
    setView(nextRole);
    localStorage.setItem('campus-connect-role', nextRole);
    setSelected(null);
  }

  function switchUser(nextId) {
    setUserId(nextId);
    localStorage.setItem('campus-connect-user-id', nextId);
    setError('');
  }

  async function openEvent(event, withAttendees = false) {
    setSelected({ event, withAttendees });
    setAttendees([]);
    setError('');
    try {
      const detail = await api.event(idOf(event));
      setSelected((current) => current ? { ...current, event: { ...current.event, ...(detail?.event ?? detail?.data ?? detail) } } : current);
    } catch (cause) { setError(`Event details: ${cause.message}`); }
    if (withAttendees) {
      try { setAttendees(rows(await api.attendees(idOf(event), userId))); }
      catch (cause) { setError(`Attendee roster: ${cause.message}`); }
    }
  }

  async function register(event) {
    const eventId = idOf(event);
    setBusyId(eventId);
    setNotice(null);
    setError('');
    try {
      await api.register(eventId, userId);
      setNotice({ type: 'success', text: 'Seat reserved. Your event pass is ready.' });
      await Promise.all([loadEvents(), loadRegistrations(userId)]);
    } catch (cause) {
      if (cause.status === 409) setNotice({ type: 'error', text: cause.message || 'This event is already registered or at full capacity.' });
      else setError(`Registration failed: ${cause.message}`);
    } finally { setBusyId(''); }
  }

  async function publish(event) {
    setPublishBusy(true);
    setError('');
    setNotice(null);
    try {
      await api.createEvent({ ...event, organizer_id: userId });
      setNotice({ type: 'success', text: 'Event published to the campus directory.' });
      await loadEvents();
      return true;
    } catch (cause) { setError(`Could not publish event: ${cause.message}`); }
    finally { setPublishBusy(false); }
  }

  const navItems = [
    ['student', 'explore', 'Discover'],
    ['registrations', 'confirmation_number', 'My registrations'],
    ['organizer', 'event_note', 'Organizer'],
    ['admin', 'analytics', 'Reports'],
  ];
  const workspaceRole = view === 'organizer' ? 'Organizer' : view === 'admin' ? 'Admin' : 'Student';
  const activeView = view === 'registrations' ? 'student' : view;

  return <div className="app-shell">
    <header className="top-nav">
      <div className="top-nav-inner">
        <a className="brand" href="#discover" onClick={(event) => { event.preventDefault(); setView('student'); }}>
          <span className="brand-mark">{icon('hub')}</span><span className="brand-name">Campus <b>Connect</b></span>
        </a>
        <nav className="main-nav" aria-label="Campus views">
          {navItems.map(([key, glyph, label]) => <button key={key} onClick={() => setView(key)} className={view === key ? 'nav-tab active' : 'nav-tab'}>{icon(glyph)}<span>{label}</span></button>)}
        </nav>
        <div className="switchers">
          <label className="navbar-search">{icon('search')}<input ref={searchRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search events" aria-label="Search events"/><kbd>/</kbd></label>
          <label className="switcher user-switcher"><span className="live-dot"/><span className="user-switcher-copy"><small>USER ID</small><select value={userId} onChange={(event) => switchUser(event.target.value)} aria-label={`Active database user ${activeEmail}`}>
            {!users.some((user) => user.id === userId) && <option value={userId}>{userId}</option>}
            {users.map((user) => <option key={user.id} value={user.id}>{user.id} · {user.email} · {user.role}</option>)}
          </select></span><span className="user-caret">▾</span></label>
          <label className="switcher role-switcher">{icon(role === 'student' ? 'school' : role === 'organizer' ? 'campaign' : 'admin_panel_settings')}<select value={role} onChange={(event) => switchRole(event.target.value)} aria-label="Active role"><option value="student">Student</option><option value="organizer">Organizer</option><option value="admin">Admin</option></select>{icon('expand_more')}</label>
        </div>
      </div>
    </header>

    <div className="workspace-subbar"><div className="workspace-subbar-inner"><div className="workspace-meta"><span className="workspace-badge">{icon(activeView === 'organizer' ? 'campaign' : activeView === 'admin' ? 'analytics' : 'school')}{workspaceRole} workspace</span><span className="workspace-tagline">Find your people. Make your campus yours.</span><span className="workspace-user-email">{activeEmail}</span></div><span className={apiIssue ? 'api-live disconnected' : 'api-live'}><i/> {apiIssue ? 'API CHECK' : 'API CONNECTED'}</span></div></div>

    <main className="page-wrap">
      {error && <div className="inline-alert error-alert" role="alert">{icon('error')}<span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss error">×</button></div>}
      {notice && <div className={`toast ${notice.type}`} role="status">{icon(notice.type === 'success' ? 'check_circle' : 'info')}<span>{notice.text}</span><button onClick={() => setNotice(null)} aria-label="Dismiss notification">×</button></div>}

      {view === 'student' && <StudentView events={visibleEvents} eventCount={events.length} loading={loading} registeredIds={registeredIds} query={query} setQuery={setQuery} filter={filter} setFilter={setFilter} onOpen={openEvent} onRegister={register} busyId={busyId} onTickets={() => setView('registrations')} />}
      {view === 'registrations' && <RegistrationsView registrations={registrations} events={events} onOpen={openEvent} />}
      {view === 'organizer' && <OrganizerView ownedEvents={ownedEvents} otherEvents={otherEvents} registrations={registrations} events={events} onOpen={openEvent} onRegister={register} onPublish={publish} busyId={busyId} publishBusy={publishBusy} userId={userId} />}
      {view === 'admin' && <AdminView events={events} users={users} totalRegistrations={totalRegistrations} fillPercent={fillPercent} loading={loading} onRefresh={loadEvents} />}

      <footer className="app-footer"><span>Campus Connect <i>·</i> No-auth database preview</span><code>{API_BASE.replace(/^https?:\/\//, '')}</code></footer>
    </main>

    {selected && <EventModal selection={selected} attendees={attendees} role={role} registered={registeredIds.has(String(idOf(selected.event)))} busy={busyId === idOf(selected.event)} onClose={() => setSelected(null)} onRegister={() => register(selected.event)} />}
  </div>;
}

function StudentView({ events, eventCount, loading, registeredIds, query, setQuery, filter, setFilter, onOpen, onRegister, busyId, onTickets }) {
  return <>
    <section className="editorial-hero">
      <div className="editorial-copy"><span className="micro-label">YOUR CAMPUS, IN FULL COLOR</span><h1>Find your next <em>"I was there"</em> moment.</h1><p>Good people, big ideas, small rooms that turn into your favorite stories. Find your place in what’s happening.</p><div className="hero-actions"><button className="button hero-primary" onClick={() => document.getElementById('campus-calendar')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Explore events {icon('arrow_downward')}</button><button className="button hero-secondary" onClick={onTickets}>{icon('confirmation_number')} Your tickets</button></div><span className="hero-footnote">Good things happen when we show up.</span></div>
      <TicketIllustration />
    </section>
    <section className="calendar-section" id="campus-calendar"><div className="calendar-heading"><div><span className="micro-label">THE CAMPUS CALENDAR</span><h2>Make a little room for <em>something new.</em></h2></div><div className="radar-count"><b>{eventCount}</b><span>EVENTS ON THE RADAR</span></div></div>
      <div className="calendar-toolbar"><div className="filter-chips">{[['all','All events'],['open','Open'],['full','Full']].map(([key, label]) => <button key={key} className={filter === key ? 'filter-chip selected' : 'filter-chip'} onClick={() => setFilter(key)}>{label}</button>)}</div><label className="calendar-search">{icon('search')}<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search events" aria-label="Filter campus events" />{query && <button onClick={() => setQuery('')} aria-label="Clear search">×</button>}</label></div>
      {loading ? <LoadingState /> : events.length ? <div className="events-grid">{events.map((event) => <EventCard key={idOf(event)} event={event} registered={registeredIds.has(String(idOf(event)))} busy={busyId === idOf(event)} onOpen={() => onOpen(event)} onRegister={() => onRegister(event)} />)}</div> : <EmptyState title={query ? 'No events match your search' : 'No events published yet'} detail={query ? 'Try another search or clear the filter.' : 'Check back soon for new campus events.'} />}
    </section>
  </>;
}

function TicketIllustration() {
  return <div className="ticket-scene" aria-label="Illustrated campus event ticket"><span className="ticket-orbit"/><span className="ticket-spark">✳</span><span className="ticket-spark small">✦</span><article className="ticket-illustration"><div className="ticket-illustration-top"><span>CAMPUS / LIVE</span><span className="ticket-code">CC—024</span></div><div className="ticket-illustration-center"><span className="ticket-starburst">✳</span><b>MAKE A<br/>MEMORY</b></div><div className="ticket-stub"><span>YOUR NEXT STORY STARTS HERE</span><span className="ticket-barcode">▥ ▥ ▥ ▥</span></div></article><span className="ticket-caption">GOOD ENERGY ONLY</span></div>;
}

function EventCard({ event, registered, busy, onOpen, onRegister }) {
  const capacity = capacityOf(event);
  const count = countOf(event);
  const isFull = fullOf(event);
  const ratio = capacity ? Math.min(Math.round((count / capacity) * 100), 100) : 0;
  return <article className="event-card">
    <div className="event-card-top"><span className={isFull ? 'status-tag full' : 'status-tag'}><i />{isFull ? 'Full' : 'Open'}</span><span className="organizer-short">ORG / {shortId(event.organizer_id)}</span></div>
    <h3>{event.title || 'Campus event'}</h3><div className="event-card-meta"><span>{icon('location_on')}{event.venue || event.location || 'Campus'}</span><span>{icon('calendar_month')}{niceDate(dateOf(event))}</span></div>{event.description && <p className="event-description">{event.description}</p>}
    <div className="capacity-row"><span>SEATS RESERVED</span><span className="capacity-numbers">{count}<i> / </i>{capacity || '∞'}</span></div><div className="progress-track capacity-track"><span style={{ width: `${capacity ? ratio : 5}%` }} /></div>
    <div className="event-card-actions"><button className="button detail-button" onClick={onOpen}>Details</button><button className={registered ? 'button registered-button' : 'button primary-button'} disabled={registered || !openOf(event) || busy} onClick={onRegister}>{registered ? 'Registered' : busy ? 'Saving…' : isFull ? 'At capacity' : !openOf(event) ? 'Not open' : 'Register Seat'}</button></div>
  </article>;
}

function RegistrationsView({ registrations, events, onOpen }) {
  return <section className="registration-page"><div className="page-heading-row compact-heading"><div><span className="micro-label">YOUR CONFIRMED PLANS</span><h1>My registrations.</h1><p>Every pass is a little invitation to show up.</p></div><span className="radar-count registration-total"><b>{registrations.length}</b><span>EVENT PASSES</span></span></div>{registrations.length ? <div className="events-grid">{registrations.map((registration, index) => { const event = eventOf(registration, events); return <article className="registration-card" key={idOf(registration) || index}><span className="micro-label">CAMPUS EVENT PASS</span><h2>{event.title || 'Campus event'}</h2><p>{event.venue || event.location || 'Campus venue'} · {niceDate(dateOf(event))}</p><code>PASS / {idOf(registration)}</code><button className="button detail-button" onClick={() => onOpen(event)}>View event details {icon('arrow_forward')}</button></article>; })}</div> : <EmptyState title="Your next campus story is waiting" detail="Register for an event and your pass will show up here." />}</section>;
}

function OrganizerView({ ownedEvents, otherEvents, registrations, events, onOpen, onRegister, onPublish, busyId, publishBusy, userId }) {
  return <>
    <section className="page-heading-row compact-heading"><div><span className="eyebrow">ORGANIZER WORKSPACE</span><h1>Bring your next idea to campus.</h1><p>Publish events and keep a pulse on your attendee community.</p></div><span className="api-pill">{icon('event_note')} {ownedEvents.length} events you organize</span></section>
    <div className="organizer-layout"><div className="organizer-main">
      <section className="content-section"><div className="section-heading"><div><span className="eyebrow">YOUR EVENTS</span><h2>Events You Organize</h2></div><span className="subtle-count">{ownedEvents.length} total</span></div>
        {ownedEvents.length ? <div className="events-grid">{ownedEvents.map((event) => <EventCard key={idOf(event)} event={event} registered={registeredIdsFor(registrations).has(String(idOf(event)))} busy={busyId === idOf(event)} onOpen={() => onOpen(event, true)} onRegister={() => onRegister(event)} />)}</div> : <EmptyState title="No events under this user yet" detail="Publish your first event using the form." />}
      </section>
      <section className="content-section other-events-section"><div className="section-heading"><div><span className="eyebrow">JOIN THE CAMPUS</span><h2>Register for Other Campus Events</h2></div></div>{otherEvents.length ? <div className="events-grid">{otherEvents.map((event) => <EventCard key={idOf(event)} event={event} registered={registeredIdsFor(registrations).has(String(idOf(event)))} busy={busyId === idOf(event)} onOpen={() => onOpen(event)} onRegister={() => onRegister(event)} />)}</div> : <EmptyState title="You organize every event here" detail="New events from other organizers will appear here." />}</section>
    </div><aside className="organizer-rail">
      <PublishForm onPublish={onPublish} busy={publishBusy} userId={userId} />
      <section className="rail-card organizer-passes"><div className="rail-title"><div><span className="eyebrow">AS AN ATTENDEE</span><h2>My Registered Passes</h2></div><span className="count-bubble">{registrations.length}</span></div>{registrations.slice(0, 3).map((registration, index) => { const event = eventOf(registration, events); return <div className="mini-pass" key={idOf(registration) || index}><b>{event.title || 'Campus event'}</b><small>{niceDate(dateOf(event))}</small></div>; })}{!registrations.length && <p className="empty-copy">Your campus passes will appear here.</p>}</section>
    </aside></div>
  </>;
}

function registeredIdsFor(registrations) { return new Set(registrations.map((registration) => String(registration.event_id ?? registration.event?.id ?? registration.events?.id ?? ''))); }

function PublishForm({ onPublish, busy, userId }) {
  const [title, setTitle] = useState('');
  const [capacity, setCapacity] = useState(60);
  const [status, setStatus] = useState('open');
  async function submit(event) {
    event.preventDefault();
    const created = await onPublish({ title: title.trim(), capacity: Number(capacity), status });
    if (created) setTitle('');
  }
  return <form className="publish-card" id="publish-event" onSubmit={submit}><span className="eyebrow">MAKE IT HAPPEN</span><h2>Publish New Event</h2><p>Share your event with the campus community.</p><label>Event title<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Founders and Future Night" required /></label><div className="form-pair"><label>Seat capacity<input type="number" min="1" max="10000" value={capacity} onChange={(event) => setCapacity(event.target.value)} required /></label><label>Visibility<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="open">Open</option><option value="draft">Draft</option></select></label></div><div className="organizer-binding"><span>{icon('link')}</span><div><small>ORGANIZER ID</small><code>{shortId(userId)}</code></div></div><button className="button primary-button publish-button" disabled={busy || !title.trim()}>{busy ? 'Publishing…' : <>{icon('publish')} Publish Event</>}</button></form>;
}

function AdminView({ events, users, totalRegistrations, fillPercent, loading, onRefresh }) {
  const published = events.filter((event) => !['draft', 'cancelled'].includes(String(event.status || '').toLowerCase())).length;
  const kpis = [
    ['confirmation_number', 'TOTAL REGISTRATIONS', totalRegistrations, 'From all event rosters'],
    ['event_available', 'PUBLISHED EVENTS', published, `${events.length - published} drafts or closed`],
    ['donut_large', 'AVG. CAPACITY FILL', `${fillPercent}%`, 'Across the event directory'],
    ['group', 'ACTIVE DB USERS', users.length, 'Available in user switcher'],
  ];
  return <>
    <section className="page-heading-row compact-heading"><div><span className="eyebrow">CAMPUS OPERATIONS</span><h1>Campus Event Reports</h1><p>Platform activity, capacity utilization, and organizer ownership.</p></div><button className="button detail-button refresh-button" onClick={onRefresh}>{icon('refresh')} Refresh report</button></section>
    <section className="kpi-grid">{kpis.map(([glyph, label, value, hint]) => <article className="kpi-card" key={label}><span className="kpi-icon">{icon(glyph)}</span><span className="kpi-label">{label}</span><b>{value}</b><small>{hint}</small></article>)}</section>
    <section className="audit-card"><header className="audit-header"><div><span className="eyebrow">LIVE DATABASE SNAPSHOT</span><h2>Event Capacity &amp; Organizer Audit</h2></div><span className="api-pill">{icon('database')} events × registrations</span></header>{loading ? <LoadingState /> : <div className="table-scroll"><table><thead><tr><th>EVENT</th><th>EVENT ID</th><th>ORGANIZER ID</th><th>FILL RATE</th><th>STATUS</th></tr></thead><tbody>{events.map((event) => { const capacity = capacityOf(event); const count = countOf(event); const percent = capacity ? Math.min(Math.round((count / capacity) * 100), 100) : 0; return <tr key={idOf(event)}><td><b className="audit-title">{event.title || 'Untitled event'}</b><small>{event.venue || event.location || 'Campus venue'}</small></td><td><code>{shortId(idOf(event))}</code></td><td><code>{shortId(event.organizer_id)}</code></td><td><div className="audit-fill"><div className="progress-track"><span style={{ width: `${percent}%` }} /></div><code>{count} / {capacity || '∞'}</code></div></td><td><span className={fullOf(event) ? 'table-status full' : 'table-status'}>{fullOf(event) ? 'full' : event.status || 'open'}</span></td></tr>; })}{!events.length && <tr><td colSpan="5" className="table-empty">No event records found.</td></tr>}</tbody></table></div>}</section>
    <p className="admin-note">Admin view is a database reporting surface. Role switching is client-side because this app has no sign-in flow.</p>
  </>;
}

function EventModal({ selection, attendees, role, registered, busy, onClose, onRegister }) {
  const event = selection.event;
  const capacity = capacityOf(event);
  const count = countOf(event);
  const ratio = capacity ? Math.min(Math.round((count / capacity) * 100), 100) : 0;
  return <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><section className="event-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><button className="modal-close" onClick={onClose} aria-label="Close dialog">×</button><div className="modal-hero-art">{icon('celebration')}<span>EVENT DETAILS</span></div><div className="modal-body"><span className="eyebrow">GET /api/events/{idOf(event)}</span><h2 id="modal-title">{event.title || 'Campus event'}</h2><p className="modal-description">{event.description || 'Meet your campus community at this upcoming event.'}</p><div className="modal-info-grid"><div><small>DATE &amp; TIME</small><b>{niceDate(dateOf(event))}</b></div><div><small>LOCATION</small><b>{event.venue || event.location || 'Campus venue'}</b></div><div><small>CAPACITY</small><b>{count} / {capacity || 'Unlimited'} seats</b></div><div><small>STATUS</small><b>{event.status || 'open'}</b></div></div><div className="progress-track modal-progress"><span style={{ width: `${ratio}%` }} /></div>
      {selection.withAttendees && role === 'organizer' && <section className="attendee-section"><header><div><h3>Attendee roster</h3><small>GET /api/events/{idOf(event)}/registrations</small></div><span>{attendees.length}</span></header>{attendees.length ? attendees.map((attendee, index) => { const user = attendee.users || attendee.user || {}; return <div className="attendee-row" key={idOf(attendee) || index}><span className="attendee-avatar">{(user.email || attendee.email || attendee.user_id || '?')[0].toUpperCase()}</span><span><b>{user.email || attendee.email || 'Campus attendee'}</b><small>{niceDate(attendee.created_at)}</small></span><code>{shortId(attendee.user_id)}</code></div>; }) : <p className="empty-copy">No attendee registrations yet.</p>}</section>}
    </div><footer className="modal-footer"><button className="button detail-button" onClick={onClose}>Close</button>{role !== 'admin' && !selection.withAttendees && <button className="button primary-button" disabled={registered || busy || !openOf(event)} onClick={onRegister}>{registered ? 'Registered' : busy ? 'Saving…' : 'Register Seat'}</button>}{selection.withAttendees && <span className="owner-only">{icon('lock')} Organizer roster access</span>}</footer></section></div>;
}

function LoadingState() { return <div className="loading-state"><span className="spinner" /><b>Loading campus events…</b><small>Syncing with the live database</small></div>; }
function EmptyState({ title, detail }) { return <div className="empty-state">{icon('event_busy')}<h3>{title}</h3><p>{detail}</p></div>; }

createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);

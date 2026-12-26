import { useState, useMemo, type FormEvent } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Eye,
  EyeOff,
  LockKeyhole,
  Users,
  ClipboardList,
  FolderSync,
  BadgeCheck,
  LogOut,
  Sun,
  Moon,
  WifiOff,
  Check,
} from "lucide-react";
import { Button, Field, Notice, Panel, Segment, Wordmark } from "@enix/ui";
import { type Settings } from "@enix/api-client";
import { deletionText, workoutText } from "@enix/i18n";
import { useJournal } from "../training/useJournal";
import { billingText } from "@enix/i18n";
import { DataPage, PendingDeletion } from "./DataPage";
import { useAccount, type AccountState } from "./session";
import { Dashboard, Navigation } from "./Dashboard";
import { HomeHelp } from "./HomeHelp";
import { Coach } from "../coach/Coach";
import { Friends } from "../social/Friends";
import { timeZones } from "./calendar";
import { GymTripProvider } from "../engine/GymTrip";
import { LibraryScreen } from "../library/LibraryScreen";
import { LocalContext } from "../offline/useDevice";
import { DeviceSettings, SyncStatus, Unlock } from "../offline/Controls";

function GuestControls({ state }: { state: AccountState }) {
  const { t, guest, setGuest } = state;
  const nextLocale = guest.locale === "ru" ? "en" : "ru";
  return (
    <div className="account-controls">
      <button
        data-lang
        aria-label={nextLocale.toUpperCase() + " · " + t.language}
        onClick={() => setGuest({ ...guest, locale: nextLocale })}
      >
        {nextLocale.toUpperCase()}
      </button>
      <button
        data-theme-toggle
        aria-label={t.theme}
        onClick={() =>
          setGuest({
            ...guest,
            theme: guest.theme === "dark" ? "light" : "dark",
          })
        }
      >
        {guest.theme === "dark" ? <Sun size={20} /> : <Moon size={20} />}
      </button>
    </div>
  );
}

function Auth({ state }: { state: AccountState }) {
  const { screen, t, offline, signin, message, busy, prefs } = state;
  const registration = screen === "register";
  const [shown, show] = useState(false);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void signin({
      email: String(values.get("email")).trim(),
      password: String(values.get("password")),
    });
  }
  return (
    <div className="account-access">
      <header className="guest-head">
        <div className="wordmark">
          <Wordmark />
        </div>
        <GuestControls state={state} />
      </header>
      <div className="cover-photo">
        <div>
          <p className="kicker">{t.tagline}</p>
          <p className="cover-title">
            {t.headline}
            <br />
            <em>{t.highlight}</em>
          </p>
        </div>
      </div>
      <main className="access-body">
        <div className="auth-inner">
          {state.deleteAt && !registration ? (
            <PendingDeletion state={state} deadline={state.deleteAt} />
          ) : (
            <>
              <h1 tabIndex={-1}>{registration ? t.newAccount : t.greeting}</h1>
              <p className="lead">{registration ? t.start : t.intro}</p>
              {state.restored && (
                <p className="confirmation" role="status" data-account-restored>
                  <Check size={18} />
                  {deletionText[prefs.locale].restored}
                </p>
              )}
              <form
                className="carbon-form"
                onSubmit={submit}
                inert={busy}
                aria-busy={busy}
              >
                <Field
                  name="email"
                  label={t.email}
                  type="email"
                  placeholder="name@example.com"
                  autoComplete="username"
                  inputMode="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  maxLength={254}
                />
                <div className="password-field">
                  <Field
                    name="password"
                    label={t.password}
                    type={shown ? "text" : "password"}
                    autoComplete={
                      registration ? "new-password" : "current-password"
                    }
                    required
                    minLength={registration ? 15 : 1}
                    maxLength={128}
                    aria-describedby={registration ? "hint" : undefined}
                  />
                  <button
                    type="button"
                    aria-label={shown ? t.hide : t.show}
                    onClick={() => show(!shown)}
                  >
                    {shown ? <EyeOff size={19} /> : <Eye size={19} />}
                  </button>
                </div>
                {registration && (
                  <span className="hint" id="hint">
                    {t.hint}
                  </span>
                )}
                {message && <Notice kind="error">{message}</Notice>}
                <Button type="submit" disabled={busy || offline}>
                  {busy ? t.checking : registration ? t.register : t.signin}
                  <ArrowRight size={19} />
                </Button>
              </form>
              <p className="auth-switch">
                {registration ? t.existing : t.noAccount}{" "}
                <a
                  href={state.authSwitchHref}
                  onClick={(event) => {
                    // Login and registration are steps of the same visit from the trial.
                    if (
                      state.authSwitchHref.startsWith("#plans/new") &&
                      event.button === 0 &&
                      !event.ctrlKey &&
                      !event.shiftKey &&
                      !event.altKey &&
                      !event.metaKey
                    ) {
                      event.preventDefault();
                      location.replace(state.authSwitchHref);
                    }
                  }}
                >
                  {registration ? t.signin : t.newAccount}
                </a>
              </p>
              <div className="guest-links">
                <a
                  className="demo-link"
                  href={"/" + prefs.locale}
                  data-site-about
                >
                  {t.aboutSite}
                </a>
                <a
                  className="demo-link"
                  href={
                    "/demo?concept=carbon&theme=" +
                    prefs.theme +
                    "&lang=" +
                    prefs.locale
                  }
                >
                  {t.demo}
                  <ArrowUpRight size={16} />
                </a>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

export function Preferences({ state }: { state: AccountState }) {
  const { profile, prefs, t, preview, saved, busy, message, logout } = state;
  const offline = state.offline || state.localOnly;
  const setup = !profile!.onboarded;
  const [name, setName] = useState(profile!.displayName);
  const [unit, setUnit] = useState(profile!.unit);
  const [zone, setZone] = useState(() =>
    setup
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : profile!.timeZone,
  );
  const zones = useMemo(() => timeZones(zone), [zone]);
  function update(next: Partial<Settings>) {
    if (next.unit) setUnit(next.unit);
    if (next.timeZone) setZone(next.timeZone);
    if (next.displayName !== undefined) setName(next.displayName);
    preview({
      locale: next.locale ?? prefs.locale,
      theme: next.theme ?? prefs.theme,
    });
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void state.save({
      displayName: name.trim(),
      locale: prefs.locale,
      theme: prefs.theme,
      unit,
      timeZone: zone,
    });
  }
  return (
    <div className={setup ? "profile-grid setup" : "profile-grid"}>
      <aside className="profile-summary">
        {setup ? (
          <div className="wordmark">
            <Wordmark />
          </div>
        ) : (
          <span className="profile-avatar">
            {Array.from(profile!.displayName)[0]?.toUpperCase()}
          </span>
        )}
        <h1 tabIndex={-1}>{setup ? t.setup : t.profile}</h1>
        <p>{setup ? t.setupLead : profile!.email}</p>
        <div className="privacy">
          <LockKeyhole size={15} />
          {t.closed}
        </div>
        {!setup && (
          <a
            className="btn outlined social-entry"
            href="#friends"
            data-open-friends
          >
            <Users size={18} />
            {t.friends}
            <ArrowRight size={17} />
          </a>
        )}
        {!setup && (
          <a
            className="btn outlined social-entry"
            href="#coach"
            data-open-coach
          >
            <ClipboardList size={18} />
            {t.coach}
            <ArrowRight size={17} />
          </a>
        )}
        {!setup && (
          <a className="btn outlined social-entry" href="#data" data-open-data>
            <FolderSync size={18} />
            {t.data}
            <ArrowRight size={17} />
          </a>
        )}
        {!setup && (
          <a
            className="btn outlined social-entry"
            href="#subscription"
            data-open-subscription
          >
            <BadgeCheck size={18} />
            {billingText[prefs.locale].title}
            <ArrowRight size={17} />
          </a>
        )}
        {!setup && <HomeHelp profile={profile!} />}
      </aside>
      <Panel className="preferences">
        <form
          onSubmit={submit}
          className="carbon-form"
          inert={busy}
          aria-busy={busy}
        >
          <h2>{setup ? t.label : t.appearance}</h2>
          <Field
            label={t.name}
            name="displayName"
            required
            autoComplete="nickname"
            value={name}
            onChange={(e) => update({ displayName: e.target.value })}
            placeholder={t.displayName}
            maxLength={64}
          />
          <Segment
            label={t.language}
            value={prefs.locale}
            options={[
              ["ru", "Русский"],
              ["en", "English"],
            ]}
            choose={(locale) => update({ locale })}
          />
          <div className="preference-pair">
            <Segment
              label={t.theme}
              value={prefs.theme}
              options={[
                ["dark", t.dark],
                ["light", t.light],
              ]}
              choose={(theme) => update({ theme })}
            />
            <Segment
              label={t.unit}
              value={unit}
              options={[
                ["kg", t.kg],
                ["lb", t.lb],
              ]}
              choose={(value) => update({ unit: value })}
            />
          </div>
          <label className="field">
            {t.timeZone}
            <select
              name="timeZone"
              value={zone}
              onChange={(e) => update({ timeZone: e.target.value })}
            >
              {zones.map((value) => (
                <option key={value} value={value}>
                  {value.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </label>
          {message && <Notice kind="error">{message}</Notice>}
          {saved && (
            <p role="status" className="confirmation">
              <Check size={18} />
              {t.saved}
            </p>
          )}
          <div className="account-actions">
            <Button type="submit" disabled={!name.trim() || offline || busy}>
              {busy ? t.checking : setup ? t.continue : t.save}
              {setup ? <ArrowRight size={19} /> : <Check size={18} />}
            </Button>
            <Button
              variant="quiet"
              onClick={() => void logout()}
              disabled={offline || busy}
              data-signout
            >
              <LogOut size={17} />
              {t.signout}
            </Button>
          </div>
        </form>
      </Panel>
      {!setup && <DeviceSettings state={state} />}
    </div>
  );
}

export function Account() {
  const state = useAccount();
  const { prefs, screen, profile, t, offline } = state;
  return (
    <div
      data-account={screen}
      data-theme={prefs.theme}
      lang={prefs.locale}
      data-concept="carbon"
      className="account"
    >
      {offline && !state.storage.device && screen !== "unlock" && (
        <Notice kind="offline">
          <WifiOff size={17} />
          {t.offline}
        </Notice>
      )}
      {screen === "unlock" ? (
        <Unlock state={state} />
      ) : screen === "error" || screen === "loading" ? (
        <main className="pending">
          <div className="wordmark">
            <Wordmark />
          </div>
          {screen === "loading" ? (
            <Notice kind="loading">{t.loading}</Notice>
          ) : (
            <>
              <h1 tabIndex={-1}>{t.unavailable}</h1>
              <Button onClick={state.retry}>{t.retry}</Button>
              <a className="demo-link" href="/demo">
                {t.demo}
                <ArrowUpRight size={16} />
              </a>
            </>
          )}
        </main>
      ) : !profile ? (
        <Auth
          key={screen + (state.deleteAt ?? "") + String(state.restored)}
          state={state}
        />
      ) : !profile.onboarded ? (
        <main className="setup-main">
          <Preferences key={profile.id} state={state} />
        </main>
      ) : (
        <LocalContext.Provider value={state.storage.device}>
          <GymTripProvider
            key={profile.id}
            destination={state.gymFor ?? state.engineFor}
          >
            <Member state={state} />
          </GymTripProvider>
        </LocalContext.Provider>
      )}
    </div>
  );
}

// Keep the in-flight operation and its retry together across hash navigation.
// Switching owners, locking the vault or signing out unmounts this boundary.
function Member({ state }: { state: AccountState }) {
  const { screen, offline } = state;
  const profile = state.profile!;
  const journal = useJournal(
    profile,
    screen === "home" || screen === "workout" || screen === "plans",
    state.recheck,
  );
  return (
    <div className="account-frame">
      <Navigation state={state} />
      <main className="account-main">
        <SyncStatus state={state} journal={journal} />
        {journal.failure && screen !== "workout" && screen !== "plans" && (
          <Notice kind="error">
            {workoutText[profile.locale][journal.failure.kind]}{" "}
            <a className="btn outlined" href="#workout" data-return-workout>
              {state.t.open}
            </a>
          </Notice>
        )}
        {screen === "profile" ? (
          <Preferences
            state={state}
            key={JSON.stringify([
              profile.id,
              profile.displayName,
              profile.unit,
              profile.timeZone,
            ])}
          />
        ) : screen === "data" ? (
          <DataPage key={profile.id} state={state} />
        ) : screen === "coach" ? (
          <Coach key={profile.id} state={state} />
        ) : screen === "friends" && state.friends ? (
          <Friends
            key={
              profile.id +
              "/" +
              (state.friends.focusId ?? "") +
              "/" +
              (state.friends.programId ?? "")
            }
            state={state}
            {...state.friends}
          />
        ) : screen === "library" ? (
          <LibraryScreen
            key={state.gymFor ?? profile.id}
            gymFor={state.gymFor}
            profile={profile}
            offline={offline || state.localOnly}
            recheck={state.recheck}
          />
        ) : (
          <Dashboard state={state} journal={journal} />
        )}
      </main>
    </div>
  );
}

// Restricted GNOME Shell 45+ D-Bus Bridge for JARVIS OMNI-PILOT (Wayland).
// Brak dowolnego Eval() JS — wystawione wyłącznie jawne, bezpieczne metody okien i obszarów roboczych.
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

const SENSITIVE_RE = /(password|hasło|haslo|polkit|authentication|uwierzyteln|keyring|pin\b|2fa|otp|ssh-askpass)/i;

const IFACE_XML = `
<node>
  <interface name="org.jarvis.GnomeBridge">
    <method name="GetWindows">
      <arg type="s" direction="out" name="windowsJson"/>
    </method>
    <method name="GetMonitors">
      <arg type="s" direction="out" name="monitorsJson"/>
    </method>
    <method name="GetWorkspaces">
      <arg type="s" direction="out" name="workspacesJson"/>
    </method>
    <method name="ActivateWindow">
      <arg type="u" direction="in" name="windowId"/>
      <arg type="s" direction="out" name="resultJson"/>
    </method>
    <method name="MoveWindowToMonitor">
      <arg type="u" direction="in" name="windowId"/>
      <arg type="i" direction="in" name="monitorIndex"/>
      <arg type="s" direction="out" name="resultJson"/>
    </method>
    <method name="MoveWindowToWorkspace">
      <arg type="u" direction="in" name="windowId"/>
      <arg type="i" direction="in" name="workspaceIndex"/>
      <arg type="s" direction="out" name="resultJson"/>
    </method>
    <method name="SwitchWorkspace">
      <arg type="i" direction="in" name="workspaceIndex"/>
      <arg type="s" direction="out" name="resultJson"/>
    </method>
    <method name="MinimizeWindow">
      <arg type="u" direction="in" name="windowId"/>
      <arg type="s" direction="out" name="resultJson"/>
    </method>
    <method name="MaximizeWindow">
      <arg type="u" direction="in" name="windowId"/>
      <arg type="b" direction="in" name="maximize"/>
      <arg type="s" direction="out" name="resultJson"/>
    </method>
    <method name="CloseWindow">
      <arg type="u" direction="in" name="windowId"/>
      <arg type="s" direction="out" name="resultJson"/>
    </method>
    <method name="SetFullscreen">
      <arg type="u" direction="in" name="windowId"/>
      <arg type="b" direction="in" name="fullscreen"/>
      <arg type="s" direction="out" name="resultJson"/>
    </method>
    <method name="SetAbove">
      <arg type="u" direction="in" name="windowId"/>
      <arg type="b" direction="in" name="above"/>
      <arg type="s" direction="out" name="resultJson"/>
    </method>
    <method name="MoveResizeWindow">
      <arg type="u" direction="in" name="windowId"/>
      <arg type="i" direction="in" name="x"/>
      <arg type="i" direction="in" name="y"/>
      <arg type="i" direction="in" name="width"/>
      <arg type="i" direction="in" name="height"/>
      <arg type="s" direction="out" name="resultJson"/>
    </method>
    <method name="ShowDesktop">
      <arg type="s" direction="out" name="resultJson"/>
    </method>
  </interface>
</node>`;

// GNOME 45–49: lista aktorów okien (GNOME 48+ przeniosło ją do global.compositor).
function windowActors() {
  try {
    if (global.compositor && typeof global.compositor.get_window_actors === 'function') {
      return global.compositor.get_window_actors();
    }
  } catch (_e) {
    /* starsze GNOME */
  }
  return global.get_window_actors();
}

// GNOME 49 usunął argument Meta.MaximizeFlags — obsłuż oba API.
function setMaximized(win, maximize) {
  const flags = Meta.MaximizeFlags ? Meta.MaximizeFlags.BOTH : undefined;
  try {
    if (maximize) {
      if (flags !== undefined) win.maximize(flags);
      else win.maximize();
    } else if (flags !== undefined) {
      win.unmaximize(flags);
    } else {
      win.unmaximize();
    }
  } catch (_e) {
    if (maximize) win.maximize();
    else win.unmaximize();
  }
}

function findWindowById(windowId) {
  const id = Number(windowId);
  for (const actor of windowActors()) {
    const win = actor.meta_window;
    if (win && win.get_id() === id) return win;
  }
  return null;
}

class GnomeBridgeService {
  GetWindows() {
    const list = [];
    for (const actor of windowActors()) {
      const win = actor.meta_window;
      if (!win || win.skip_taskbar) continue;
      const title = String(win.get_title() || '');
      const wmClass = String(win.get_wm_class() || '');
      if (!title && !wmClass) continue;
      list.push({
        id: win.get_id(),
        title: title.slice(0, 160),
        wmClass: wmClass.slice(0, 64),
        monitor: win.get_monitor(),
        workspace: win.get_workspace() ? win.get_workspace().index() : 0,
        active: win.has_focus(),
        minimized: win.minimized,
      });
    }
    return JSON.stringify(list.slice(0, 60));
  }

  GetMonitors() {
    const display = global.display;
    const n = display.get_n_monitors();
    const primary = display.get_primary_monitor();
    const out = [];
    const activeWs = global.workspace_manager.get_active_workspace();
    for (let i = 0; i < n; i++) {
      const geo = display.get_monitor_geometry(i);
      let work = null;
      try {
        work = activeWs ? activeWs.get_work_area_for_monitor(i) : null;
      } catch (_e) {
        work = null;
      }
      out.push({
        index: i,
        primary: i === primary,
        name: `monitor-${i}`,
        x: geo.x,
        y: geo.y,
        width: geo.width,
        height: geo.height,
        ...(work ? { workX: work.x, workY: work.y, workWidth: work.width, workHeight: work.height } : {}),
      });
    }
    return JSON.stringify(out);
  }

  GetWorkspaces() {
    const mgr = global.workspace_manager;
    const n = mgr.get_n_workspaces();
    const active = mgr.get_active_workspace_index();
    const workspaces = [];
    for (let i = 0; i < n; i++) workspaces.push({ index: i, active: i === active });
    return JSON.stringify({ active, workspaces });
  }

  _guardWindow(windowId) {
    const win = findWindowById(windowId);
    if (!win) return { error: 'err:window-not-found' };
    const label = `${win.get_title() || ''} ${win.get_wm_class() || ''}`;
    if (SENSITIVE_RE.test(label)) return { error: 'err:riskguard-blocked' };
    return { win };
  }

  ActivateWindow(windowId) {
    const g = this._guardWindow(windowId);
    if (g.error) return JSON.stringify({ ok: false, error: g.error });
    g.win.activate(global.get_current_time());
    return JSON.stringify({ ok: true, id: windowId, active: g.win.has_focus() });
  }

  MoveWindowToMonitor(windowId, monitorIndex) {
    const g = this._guardWindow(windowId);
    if (g.error) return JSON.stringify({ ok: false, error: g.error });
    const maxMon = Math.max(0, global.display.get_n_monitors() - 1);
    const idx = Math.max(0, Math.min(maxMon, Number(monitorIndex) || 0));
    g.win.move_to_monitor(idx);
    g.win.activate(global.get_current_time());
    return JSON.stringify({ ok: true, id: windowId, monitor: g.win.get_monitor() });
  }

  MoveWindowToWorkspace(windowId, workspaceIndex) {
    const g = this._guardWindow(windowId);
    if (g.error) return JSON.stringify({ ok: false, error: g.error });
    const mgr = global.workspace_manager;
    const idx = Math.max(0, Math.min(mgr.get_n_workspaces() - 1, Number(workspaceIndex) || 0));
    g.win.change_workspace_by_index(idx, false);
    return JSON.stringify({ ok: true, id: windowId, workspace: idx });
  }

  SwitchWorkspace(workspaceIndex) {
    const mgr = global.workspace_manager;
    const idx = Math.max(0, Math.min(mgr.get_n_workspaces() - 1, Number(workspaceIndex) || 0));
    const ws = mgr.get_workspace_by_index(idx);
    if (!ws) return JSON.stringify({ ok: false, error: 'err:workspace-not-found' });
    ws.activate(global.get_current_time());
    return JSON.stringify({ ok: true, workspace: mgr.get_active_workspace_index() });
  }

  MinimizeWindow(windowId) {
    const g = this._guardWindow(windowId);
    if (g.error) return JSON.stringify({ ok: false, error: g.error });
    g.win.minimize();
    return JSON.stringify({ ok: true, id: windowId, minimized: g.win.minimized });
  }

  MaximizeWindow(windowId, maximize) {
    const g = this._guardWindow(windowId);
    if (g.error) return JSON.stringify({ ok: false, error: g.error });
    setMaximized(g.win, Boolean(maximize));
    return JSON.stringify({ ok: true, id: windowId, maximized: Boolean(maximize) });
  }

  CloseWindow(windowId) {
    const g = this._guardWindow(windowId);
    if (g.error) return JSON.stringify({ ok: false, error: g.error });
    // delete() = grzeczne żądanie zamknięcia (aplikacja może zapytać o zapis) — nie kill procesu.
    g.win.delete(global.get_current_time());
    return JSON.stringify({ ok: true, id: windowId, requested: true });
  }

  SetFullscreen(windowId, fullscreen) {
    const g = this._guardWindow(windowId);
    if (g.error) return JSON.stringify({ ok: false, error: g.error });
    if (fullscreen) g.win.make_fullscreen();
    else g.win.unmake_fullscreen();
    return JSON.stringify({ ok: true, id: windowId, fullscreen: Boolean(fullscreen) });
  }

  SetAbove(windowId, above) {
    const g = this._guardWindow(windowId);
    if (g.error) return JSON.stringify({ ok: false, error: g.error });
    if (above) g.win.make_above();
    else g.win.unmake_above();
    return JSON.stringify({ ok: true, id: windowId, above: Boolean(above) });
  }

  MoveResizeWindow(windowId, x, y, width, height) {
    const g = this._guardWindow(windowId);
    if (g.error) return JSON.stringify({ ok: false, error: g.error });
    const win = g.win;
    try {
      if (win.is_fullscreen && win.is_fullscreen()) win.unmake_fullscreen();
    } catch (_e) {
      /* ignore */
    }
    setMaximized(win, false);
    const w = Math.max(150, Math.round(Number(width) || 0));
    const h = Math.max(100, Math.round(Number(height) || 0));
    win.move_resize_frame(true, Math.round(Number(x) || 0), Math.round(Number(y) || 0), w, h);
    win.activate(global.get_current_time());
    const r = win.get_frame_rect();
    return JSON.stringify({ ok: true, id: windowId, rect: { x: r.x, y: r.y, width: r.width, height: r.height } });
  }

  ShowDesktop() {
    const ws = global.workspace_manager.get_active_workspace();
    let minimized = 0;
    for (const win of ws ? ws.list_windows() : []) {
      if (!win || win.skip_taskbar || win.minimized) continue;
      if (win.get_window_type && win.get_window_type() !== Meta.WindowType.NORMAL) continue;
      const label = `${win.get_title() || ''} ${win.get_wm_class() || ''}`;
      if (SENSITIVE_RE.test(label)) continue;
      win.minimize();
      minimized++;
    }
    return JSON.stringify({ ok: true, minimized });
  }
}

export default class JarvisGnomeBridgeExtension extends Extension {
  enable() {
    this._service = new GnomeBridgeService();
    this._dbus = Gio.DBusExportedObject.wrapJSObject(IFACE_XML, this._service);
    this._dbus.export(Gio.DBus.session, '/org/jarvis/GnomeBridge');
    this._ownerId = Gio.bus_own_name(
      Gio.BusType.SESSION,
      'org.jarvis.GnomeBridge',
      Gio.BusNameOwnerFlags.NONE,
      null,
      null,
      null,
    );
  }

  disable() {
    if (this._ownerId) {
      Gio.bus_unown_name(this._ownerId);
      this._ownerId = 0;
    }
    if (this._dbus) {
      this._dbus.unexport();
      this._dbus = null;
    }
    this._service = null;
  }
}

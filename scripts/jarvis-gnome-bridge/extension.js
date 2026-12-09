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
  </interface>
</node>`;

function findWindowById(windowId) {
  const id = Number(windowId);
  for (const actor of global.get_window_actors()) {
    const win = actor.meta_window;
    if (win && win.get_id() === id) return win;
  }
  return null;
}

class GnomeBridgeService {
  GetWindows() {
    const list = [];
    for (const actor of global.get_window_actors()) {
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
    for (let i = 0; i < n; i++) {
      const geo = display.get_monitor_geometry(i);
      out.push({
        index: i,
        primary: i === primary,
        name: `monitor-${i}`,
        x: geo.x,
        y: geo.y,
        width: geo.width,
        height: geo.height,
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
    if (maximize) g.win.maximize(Meta.MaximizeFlags.BOTH);
    else g.win.unmaximize(Meta.MaximizeFlags.BOTH);
    return JSON.stringify({ ok: true, id: windowId, maximized: Boolean(maximize) });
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

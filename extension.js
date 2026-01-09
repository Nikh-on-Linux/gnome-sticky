import Clutter from "gi://Clutter";
import St from "gi://St";
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import Pango from "gi://Pango";
import * as Main from "resource:///org/gnome/shell/ui/main.js";
import * as PanelMenu from "resource:///org/gnome/shell/ui/panelMenu.js";
import { Extension } from "resource:///org/gnome/shell/extensions/extension.js";

// --- CONFIGURATION ---
const PALETTE = [
  "#fbfd86", // Classic Yellow
  "#ffcce0", // Soft Pink
  "#ccffcc", // Mint Green
  "#cceeff", // Sky Blue
  "#eebbff", // Lavender
];

// =========================================
// CLASS 1: The Note
// =========================================
class Note {
  constructor(data, onSave, onDelete) {
    this.data = data;

    // --- DEFAULTS ---
    if (!this.data.width) this.data.width = 250;
    if (!this.data.height) this.data.height = 250;
    if (!this.data.color) this.data.color = "#fbfd86";

    this.onSave = onSave;
    this.onDelete = onDelete;

    this.isMaximized = false;
    this.actor = null;

    this.DEFAULT_W = 250;
    this.DEFAULT_H = 250;
    this.MAX_W = 600;
    this.MAX_H = 600;

    this._buildUI();
    this._initDrag();
  }

  _buildUI() {
    // 1. Main Container
    this.actor = new St.BoxLayout({
      style_class: "sticky-note",
      vertical: true,
      width: this.data.width,
      height: this.data.height,
      reactive: true,
    });

    this.actor.set_style(`background-color: ${this.data.color};`);
    this.actor.set_position(this.data.x, this.data.y);

    // --- HEADER ---
    this.header = new St.BoxLayout({
      style_class: "sticky-header",
      reactive: true,
      x_expand: true,
      y_expand: false,
    });

    this.header.add_child(new St.Widget({ x_expand: true })); // Spacer

    // Maximize
    let maxBtn = new St.Button({
      style_class: "header-button",
      reactive: true,
      can_focus: true,
    });
    this.maxIconBin = new St.Bin();
    this.iconMaximize = new St.Icon({
      icon_name: "window-maximize-symbolic",
      style_class: "system-status-icon max-icon",
    });
    this.iconRestore = new St.Icon({
      icon_name: "window-restore-symbolic",
      style_class: "system-status-icon max-res-icon",
    });
    this.maxIconBin.set_child(this.iconMaximize);
    maxBtn.set_child(this.maxIconBin);
    maxBtn.connect("clicked", () => this._toggleMaximize());
    this.header.add_child(maxBtn);

    // Close
    let closeBtn = new St.Button({
      style_class: "header-button",
      reactive: true,
      can_focus: true,
    });
    closeBtn.set_child(
      new St.Icon({
        icon_name: "window-close-symbolic",
        style_class: "system-status-icon close-icon",
      })
    );
    closeBtn.connect("clicked", () => this.destroy());
    this.header.add_child(closeBtn);

    this.actor.add_child(this.header);

    // --- SCROLL CONTAINER ---
    let scrollView = new St.ScrollView({
      hscrollbar_policy: St.PolicyType.AUTOMATIC,
      vscrollbar_policy: St.PolicyType.AUTOMATIC,
      style_class: "sticky-scroll-box",
      x_expand: true,
      y_expand: true,
      reactive: true,
    });

    // --- CONTENT WRAPPER ---
    this.contentBox = new St.BoxLayout({
      style_class: "sticky-content",
      vertical: true,
      x_expand: true,
      y_expand: false,
      y_align: Clutter.ActorAlign.START,
      reactive: true,
    });

    this.contentBox.connect("button-press-event", () => {
      this.textActor.grab_key_focus();
      return Clutter.EVENT_PROPAGATE;
    });

    // --- THE TEXT EDITOR ---
    this.textActor = new Clutter.Text({
      text: this.data.text,
      font_name: "Sans 14",
      color: new Clutter.Color({ red: 0, green: 0, blue: 0, alpha: 255 }),
      line_wrap: true,
      line_wrap_mode: Pango.WrapMode.WORD_CHAR,
      editable: true,
      selectable: true,
      selected_text_color: new Clutter.Color({red:225,green:225,blue:225,alpha:225}),
      activatable: true,
      single_line_mode: false,
      x_expand: true,
      y_expand: false,
      reactive: true,
    });

    // --- CLIPBOARD LOGIC (NEW) ---
    this.textActor.connect("key-press-event", (actor, event) => {
      let symbol = event.get_key_symbol();
      let state = event.get_state();
      // Check for CTRL key
      let ctrlKey = state & Clutter.ModifierType.CONTROL_MASK;

      if (ctrlKey) {
        // CTRL + C (Copy)
        if (symbol === Clutter.KEY_c) {
          let selection = actor.get_selection();
          if (selection) {
            St.Clipboard.get_default().set_text(
              St.ClipboardType.CLIPBOARD,
              selection
            );
          }
          return Clutter.EVENT_STOP;
        }
        // CTRL + V (Paste)
        if (symbol === Clutter.KEY_v) {
          St.Clipboard.get_default().get_text(
            St.ClipboardType.CLIPBOARD,
            (clipboard, text) => {
              if (text) {
                actor.delete_selection(); // Clear selection if any
                actor.insert_text(text, actor.get_cursor_position());
                // Trigger save manually since insert_text might not fire 'text-changed' immediately in all versions
                this.data.text = actor.get_text();
                this.onSave();
              }
            }
          );
          return Clutter.EVENT_STOP;
        }
        // CTRL + X (Cut)
        if (symbol === Clutter.KEY_x) {
          let selection = actor.get_selection();
          if (selection) {
            St.Clipboard.get_default().set_text(
              St.ClipboardType.CLIPBOARD,
              selection
            );
            actor.delete_selection();
            this.data.text = actor.get_text();
            this.onSave();
          }
          return Clutter.EVENT_STOP;
        }
      }
      return Clutter.EVENT_PROPAGATE;
    });

    this.textActor.connect("button-press-event", () => {
      this.textActor.grab_key_focus();
      return Clutter.EVENT_PROPAGATE;
    });

    this.textActor.connect("text-changed", () => {
      this.data.text = this.textActor.get_text();
      this.onSave();
    });

    this.contentBox.add_child(this.textActor);
    scrollView.set_child(this.contentBox);
    this.actor.add_child(scrollView);

    Main.layoutManager._backgroundGroup.add_child(this.actor);
  }

  _initDrag() {
    let _dragging = false;
    let _dragStartX, _dragStartY, _noteStartX, _noteStartY;

    this.header.connect("button-press-event", (actor, event) => {
      if (event.get_button() !== 1) return Clutter.EVENT_PROPAGATE;
      _dragging = true;
      let [x, y] = event.get_coords();
      _dragStartX = x;
      _dragStartY = y;
      _noteStartX = this.actor.get_x();
      _noteStartY = this.actor.get_y();
      Clutter.grab_pointer(this.header);
      return Clutter.EVENT_STOP;
    });

    this.header.connect("motion-event", (actor, event) => {
      if (!_dragging) return Clutter.EVENT_PROPAGATE;
      let [x, y] = event.get_coords();
      let newX = _noteStartX + (x - _dragStartX);
      let newY = _noteStartY + (y - _dragStartY);
      this.actor.set_position(newX, newY);
      this.data.x = newX;
      this.data.y = newY;
      return Clutter.EVENT_STOP;
    });

    this.header.connect("button-release-event", (actor, event) => {
      if (event.get_button() !== 1) return Clutter.EVENT_PROPAGATE;
      _dragging = false;
      Clutter.ungrab_pointer();
      this.onSave();
      return Clutter.EVENT_STOP;
    });
  }

  _toggleMaximize() {
    if (!this.isMaximized) {
      this.actor.set_width(this.MAX_W);
      this.actor.set_height(this.MAX_H);
      this.maxIconBin.set_child(this.iconRestore);
      this.isMaximized = true;
    } else {
      this.actor.set_width(this.DEFAULT_W);
      this.actor.set_height(this.DEFAULT_H);
      this.maxIconBin.set_child(this.iconMaximize);
      this.isMaximized = false;
    }
  }

  destroy() {
    if (this.actor) this.actor.destroy();
    this.onDelete(this.data.id);
  }
}

// =========================================
// CLASS 2: The Extension
// =========================================
export default class GnomeSticky extends Extension {
  enable() {
    this._notes = [];
    this._notesData = [];

    let configDir = GLib.get_user_config_dir() + "/gnome-sticky";
    if (!GLib.file_test(configDir, GLib.FileTest.EXISTS)) {
      GLib.mkdir_with_parents(configDir, 0o755);
    }
    this._savePath = configDir + "/notes.json";

    this._createPanelButton();
    this._loadNotes();
  }

  _createPanelButton() {
    this._indicator = new PanelMenu.Button(0.0, "GnomeSticky", false);
    this._indicator.add_child(
      new St.Icon({
        icon_name: "text-editor-symbolic",
        style_class: "system-status-icon",
      })
    );
    this._indicator.connect("button-press-event", () => this._createNewNote());
    Main.panel.addToStatusArea("gnome-sticky-indicator", this._indicator);
  }

  _createNewNote() {
    let randomColor = PALETTE[Math.floor(Math.random() * PALETTE.length)];
    let newNoteData = {
      id: Date.now().toString(),
      x: 500,
      y: 300,
      text: "",
      width: 250,
      height: 250,
      color: randomColor,
    };
    this._notesData.push(newNoteData);
    this._renderNote(newNoteData);
    this._saveNotes();
  }

  _renderNote(data) {
    let noteInstance = new Note(
      data,
      () => this._saveNotes(),
      (id) => this._deleteNote(id)
    );
    this._notes.push(noteInstance);
  }

  _deleteNote(id) {
    this._notesData = this._notesData.filter((n) => n.id !== id);
    this._notes = this._notes.filter((n) => n.data.id !== id);
    this._saveNotes();
  }

  _saveNotes() {
    let file = Gio.File.new_for_path(this._savePath);
    let data = JSON.stringify(this._notesData, null, 2);
    let bytes = new TextEncoder().encode(data);
    try {
      file.replace_contents(bytes, null, false, Gio.FileCreateFlags.NONE, null);
    } catch (e) {
      console.error(`[gnomesticky] Failed to save: ${e.message}`);
    }
  }

  _loadNotes() {
    let file = Gio.File.new_for_path(this._savePath);
    if (!file.query_exists(null)) return;
    try {
      let [success, contents] = file.load_contents(null);
      if (success) {
        let jsonString = new TextDecoder().decode(contents);
        let loadedData = JSON.parse(jsonString);
        if (Array.isArray(loadedData)) {
          this._notesData = loadedData;
          this._notesData.forEach((data) => this._renderNote(data));
        }
      }
    } catch (e) {
      console.error(`[gnomesticky] Failed to load: ${e.message}`);
    }
  }

  disable() {
    this._notes.forEach((note) => {
      if (note.actor) note.actor.destroy();
    });
    this._notes = [];
    this._notesData = [];
    if (this._indicator) this._indicator.destroy();
  }
}

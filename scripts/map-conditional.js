/* global H5PEditor */
var H5PEditor = window.H5PEditor || {};

(function (H5PEditor) {
  'use strict';

  /**
   * A field wrapper that shows or hides its field depending on the value of a
   * sibling field in the same group. A dependency-free stand-in for the
   * separate H5PEditor.ShowWhen library (which is not present in every host).
   *
   * Semantics usage:
   *   {
   *     "name": "widthPercent", "type": "number",
   *     "widget": "mapConditional",
   *     "condition": { "field": "widthMode", "equals": "percent" }
   *   }
   */
  function MapConditional(parent, field, params, setValue) {
    this.parent = parent;
    this.field = field;

    // Build the underlying native widget for this field (no recursion).
    var innerField = {};
    for (var k in field) {
      if (field.hasOwnProperty(k)) {
        innerField[k] = field[k];
      }
    }
    delete innerField.widget;
    var Widget = H5PEditor.widgets[innerField.widget || innerField.type] ||
      H5PEditor.widgets[innerField.type];
    this.inner = new Widget(parent, innerField, params, setValue);
  }

  MapConditional.prototype.appendTo = function ($wrapper) {
    var self = this;
    self.inner.appendTo($wrapper);
    // The field the inner widget just appended is the last child.
    self.$item = $wrapper.children().last();

    var cond = self.field.condition || {};

    // Read the condition value: from a sibling by default, or (scope 'global')
    // by walking ancestors until a params object exposes the field — directly
    // or under a 'behaviour' group.
    var readVal = function () {
      if (cond.scope === 'global') {
        var p = self.parent;
        while (p) {
          if (p.params && typeof p.params === 'object') {
            if (p.params[cond.field] !== undefined) {
              return p.params[cond.field];
            }
            if (p.params.behaviour &&
                p.params.behaviour[cond.field] !== undefined) {
              return p.params.behaviour[cond.field];
            }
          }
          p = p.parent;
        }
        return undefined;
      }
      return (self.parent && self.parent.params)
        ? self.parent.params[cond.field] : undefined;
    };

    var apply = function () {
      var show = (readVal() === cond.equals);
      if (self.$item && self.$item.length) {
        self.$item[0].style.display = show ? '' : 'none';
      }
    };

    // React to a sibling field's changes (global changes are applied on load;
    // toggling a behaviour-group master takes effect when the task is reopened).
    if (cond.scope !== 'global' && self.parent && self.parent.children) {
      self.parent.children.forEach(function (child) {
        if (child && child.field && child.field.name === cond.field &&
            Array.isArray(child.changes)) {
          child.changes.push(apply);
        }
      });
    }

    // For a global master (e.g. a behaviour-group toggle), find its field
    // instance and react immediately — no saving/reopening required. The master
    // (behaviour group) often renders AFTER this field, so defer the lookup
    // until the whole editor tree is ready; otherwise findMaster returns null
    // and no listener is attached (the field would update only after saving).
    if (cond.scope === 'global') {
      var attachMaster = function () {
        var master = findMaster(self.parent, cond.field);
        if (master && Array.isArray(master.changes)) {
          master.changes.push(apply);
        }
        apply();
      };
      if (self.parent && typeof self.parent.ready === 'function') {
        self.parent.ready(attachMaster);
      }
      else {
        attachMaster();
      }
    }

    apply();
  };

  // Locate a field instance by name, searching each ancestor (and, for group
  // ancestors such as "behaviour", their child fields).
  function findMaster(start, name) {
    var anc = start;
    while (anc) {
      try {
        var direct = H5PEditor.findField(name, anc);
        if (direct) {
          return direct;
        }
      }
      catch (e) { /* ignore */ }
      // Search one level into sibling groups of this ancestor.
      var kids = anc.children;
      if (Array.isArray(kids)) {
        for (var i = 0; i < kids.length; i++) {
          var g = kids[i];
          if (g && Array.isArray(g.children)) {
            for (var j = 0; j < g.children.length; j++) {
              var c = g.children[j];
              if (c && c.field && c.field.name === name) {
                return c;
              }
            }
          }
        }
      }
      anc = anc.parent;
    }
    return null;
  }

  MapConditional.prototype.validate = function () {
    return this.inner.validate ? this.inner.validate() : true;
  };

  MapConditional.prototype.remove = function () {
    if (this.inner.remove) {
      this.inner.remove();
    }
  };

  H5PEditor.widgets.mapConditional = H5PEditor.MapConditional = MapConditional;
})(H5PEditor);

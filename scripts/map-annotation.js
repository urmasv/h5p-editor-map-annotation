/**
 * H5PEditor.MapAnnotation 1.1
 *
 * Editor widget for a "text" semantics field inside a task group. Lets the
 * author draw shapes of ONE type (decided by the sibling "objectType"
 * select) on top of the content's shared "background" image field, which is
 * looked up by climbing the ancestor chain.
 *
 * Storage format (sanitization-safe, no quotes/brackets):
 *   one shape per line:  type|base64(name)|x,y;x,y;...
 *   coordinates are normalized 0..1 relative to image width/height.
 */
(function ($) {
  'use strict';

  var VB = 1000; // SVG viewBox width

  // ---------------------------------------------------------------- helpers

  function t(key, vars) {
    return H5PEditor.t('H5PEditor.MapAnnotation', key, vars);
  }

  function encodeName(name) {
    try {
      return btoa(unescape(encodeURIComponent(name || '')));
    }
    catch (e) {
      return '';
    }
  }

  function decodeName(b64) {
    try {
      return decodeURIComponent(escape(atob(b64 || '')));
    }
    catch (e) {
      return b64 || '';
    }
  }

  // Names may contain simple HTML (H<sub>2</sub>O, x<sup>2</sup>). For SVG
  // <text> labels we convert <sub>/<sup> to Unicode and drop other tags.
  var SUB_MAP = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅',
    '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋', '=': '₌',
    '(': '₍', ')': '₎', 'a': 'ₐ', 'e': 'ₑ', 'o': 'ₒ', 'x': 'ₓ', 'h': 'ₕ',
    'k': 'ₖ', 'l': 'ₗ', 'm': 'ₘ', 'n': 'ₙ', 'p': 'ₚ', 's': 'ₛ', 't': 'ₜ' };
  var SUP_MAP = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵',
    '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '=': '⁼',
    '(': '⁽', ')': '⁾', 'n': 'ⁿ', 'i': 'ⁱ' };
  function stripTags(s) {
    var d = document.createElement('div');
    d.innerHTML = s || '';
    return d.textContent || '';
  }
  function mapChars(s, map) {
    return String(s).replace(/[\s\S]/g, function (c) {
      return map[c] || map[c.toLowerCase()] || c;
    });
  }
  function nameToSvgText(html) {
    if (!html) {
      return '';
    }
    var s = String(html)
      .replace(/<sub>([\s\S]*?)<\/sub>/gi, function (m, inner) {
        return mapChars(stripTags(inner), SUB_MAP);
      })
      .replace(/<sup>([\s\S]*?)<\/sup>/gi, function (m, inner) {
        return mapChars(stripTags(inner), SUP_MAP);
      });
    return stripTags(s);
  }

  function parseShapes(str) {
    var shapes = [];
    (str || '').split('\n').forEach(function (line) {
      line = line.trim();
      if (!line) {
        return;
      }
      var parts = line.split('|');
      if (parts.length < 3) {
        return;
      }
      var points = parts[2].split(';').map(function (p) {
        return p.split(',').map(Number);
      }).filter(function (p) {
        return p.length === 2 && isFinite(p[0]) && isFinite(p[1]);
      });
      if (points.length === 0) {
        return;
      }
      var shape = { type: parts[0], name: decodeName(parts[1]), points: points };
      if (parts[3] !== undefined && parts[3] !== '') {
        if (/^[0-9.]+$/.test(parts[3])) {
          // Legacy format: a plain number is the point size.
          var size = parseFloat(parts[3]);
          if (isFinite(size)) {
            shape.size = Math.min(80, Math.max(4, size));
          }
        }
        else {
          // Style segment: comma-separated key:value pairs.
          parts[3].split(',').forEach(function (pair) {
            var kv = pair.split(':');
            if (kv.length !== 2) {
              return;
            }
            var v = kv[1];
            if (kv[0] === 'r' && isFinite(parseFloat(v))) {
              shape.size = Math.min(80, Math.max(4, parseFloat(v)));
            }
            else if (kv[0] === 'w' && isFinite(parseFloat(v))) {
              shape.width = Math.min(20, Math.max(0.5, parseFloat(v)));
            }
            else if (kv[0] === 'o' && isFinite(parseFloat(v))) {
              shape.opacity = Math.min(100, Math.max(0, parseFloat(v))) / 100;
            }
            else if (kv[0] === 'so' && isFinite(parseFloat(v))) {
              shape.strokeOpacity = Math.min(100, Math.max(0, parseFloat(v))) / 100;
            }
            else if (kv[0] === 'h') {
              shape._hidden = (v === '1' || v === 'true');
            }
            else if (kv[0] === 'nn') {
              shape._noName = (v === '1' || v === 'true');
            }
            else if (kv[0] === 'md') {
              shape.mandatory = !(v === '0' || v === 'false');
            }
            else if (kv[0] === 'lp') {
              shape.labelPos = v;
            }
            else if (kv[0] === 'im') {
              shape.useImage = (v === '1' || v === 'true');
            }
            else if (kv[0] === 'iu') {
              shape.imageUrl = decodeName(v);
            }
            else if (kv[0] === 'img' && isFinite(parseInt(v, 10))) {
              shape.imageIndex = parseInt(v, 10);
            }
            else if (kv[0] === 'iw' && isFinite(parseFloat(v))) {
              shape.imageWidth = parseFloat(v);
            }
            else if (kv[0] === 'ip') {
              shape.imageUnit = (v === 'x') ? 'px' : 'percent';
            }
            else if ((kv[0] === 's' || kv[0] === 'f') &&
                /^[0-9a-fA-F]{6}$/.test(v)) {
              shape[kv[0] === 's' ? 'stroke' : 'fill'] = '#' + v;
            }
          });
        }
      }
      shapes.push(shape);
    });
    return shapes;
  }

  function serializeShapes(shapes) {
    return shapes.map(function (s) {
      var pts = s.points.map(function (p) {
        return p[0].toFixed(4) + ',' + p[1].toFixed(4);
      }).join(';');
      var line = s.type + '|' + encodeName(s.name) + '|' + pts;
      var kvs = [];
      if (s.type === 'point' && s.size) {
        kvs.push('r:' + Math.round(s.size));
      }
      if (s.type === 'line' && s.width) {
        kvs.push('w:' + Math.round(s.width * 10) / 10);
      }
      if (s.stroke) {
        kvs.push('s:' + s.stroke.replace('#', ''));
      }
      if (s.fill && s.type !== 'line') {
        kvs.push('f:' + s.fill.replace('#', ''));
      }
      if (s.type !== 'line' && s.opacity !== undefined) {
        kvs.push('o:' + Math.round(s.opacity * 100));
      }
      if (s.strokeOpacity !== undefined) {
        kvs.push('so:' + Math.round(s.strokeOpacity * 100));
      }
      if (s._hidden) {
        kvs.push('h:1');
      }
      if (s._noName) {
        kvs.push('nn:1');
      }
      if (s.mandatory === false) {
        kvs.push('md:0');
      }
      if (s.labelPos && s.labelPos !== 'c') {
        kvs.push('lp:' + s.labelPos);
      }
      if (s.useImage) {
        kvs.push('im:1');
        if (s.imageIndex != null && !isNaN(s.imageIndex)) {
          kvs.push('img:' + s.imageIndex);
        }
        else if (s.imageUrl) {
          kvs.push('iu:' + encodeName(s.imageUrl));
        }
        if (s.imageWidth) {
          kvs.push('iw:' + s.imageWidth);
        }
        kvs.push('ip:' + (s.imageUnit === 'px' ? 'x' : 'p'));
      }
      if (kvs.length) {
        line += '|' + kvs.join(',');
      }
      return line;
    }).join('\n');
  }

  function svgEl(tag, attrs) {
    var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (var k in attrs) {
      el.setAttribute(k, attrs[k]);
    }
    return el;
  }

  function hexToRgb(hex) {
    var m = /^#?([0-9a-fA-F]{6})$/.exec(hex || '');
    if (!m) {
      return { r: 31, g: 111, b: 181 };
    }
    var n = parseInt(m[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  function rgbToHex(r, g, b) {
    var v = (1 << 24) + (r << 16) + (g << 8) + b;
    return '#' + v.toString(16).slice(1);
  }

  function hsvToRgb(h, s, v) {
    var c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
    var r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return {
      r: Math.round((r + m) * 255),
      g: Math.round((g + m) * 255),
      b: Math.round((b + m) * 255)
    };
  }

  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, h = 0;
    if (d) {
      if (mx === r) { h = ((g - b) / d) % 6; }
      else if (mx === g) { h = (b - r) / d + 2; }
      else { h = (r - g) / d + 4; }
      h *= 60;
      if (h < 0) { h += 360; }
    }
    return { h: h, s: mx ? d / mx : 0, v: mx };
  }

  // Squared distance from point p to segment a-b (all in [x, y] arrays).
  function distSqToSegment(p, a, b) {
    var dx = b[0] - a[0];
    var dy = b[1] - a[1];
    var len2 = dx * dx + dy * dy;
    if (len2 === 0) {
      var ex = p[0] - a[0];
      var ey = p[1] - a[1];
      return ex * ex + ey * ey;
    }
    var t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    var qx = a[0] + t * dx;
    var qy = a[1] + t * dy;
    return (p[0] - qx) * (p[0] - qx) + (p[1] - qy) * (p[1] - qy);
  }

  // Index at which to insert a new vertex so it lands on the nearest segment.
  // Returns { index, distSq } in normalized space. closed = polygon.
  function nearestSegment(points, p, closed) {
    var best = Infinity;
    var bestIndex = points.length;
    var n = points.length;
    var last = closed ? n : n - 1;
    for (var i = 0; i < last; i++) {
      var d = distSqToSegment(p, points[i], points[(i + 1) % n]);
      if (d < best) {
        best = d;
        bestIndex = i + 1;
      }
    }
    return { index: bestIndex, distSq: best };
  }

  // Parse a "[[x,y],...]" string in PERCENT (0..100) into normalized 0..1.
  function parsePercentJSON(text) {
    var data = JSON.parse(text);
    if (!Array.isArray(data)) {
      throw new Error('not an array');
    }
    return data.map(function (pair) {
      if (!Array.isArray(pair) || pair.length < 2 ||
          !isFinite(pair[0]) || !isFinite(pair[1])) {
        throw new Error('bad pair');
      }
      return [
        Math.min(1, Math.max(0, pair[0] / 100)),
        Math.min(1, Math.max(0, pair[1] / 100))
      ];
    });
  }

  // Serialize normalized 0..1 points as "[[x,y],...]" in PERCENT, 1 decimal.
  function toPercentJSON(points) {
    return '[' + points.map(function (p) {
      return '[' + (Math.round(p[0] * 1000) / 10) + ',' +
        (Math.round(p[1] * 1000) / 10) + ']';
    }).join(',') + ']';
  }

  /** Apply the author's custom style to a rendered SVG element. */
  function applyStyle(el, shape) {
    if (!shape) {
      return;
    }
    var css = '';
    if (shape.stroke) {
      css += 'stroke:' + shape.stroke + ';';
    }
    if (shape.strokeOpacity !== undefined) {
      css += 'stroke-opacity:' + shape.strokeOpacity + ';';
    }
    if (shape.width && shape.type === 'line') {
      css += 'stroke-width:' + shape.width + ';';
    }
    if (shape.type !== 'line') {
      if (shape.fill) {
        css += 'fill:' + shape.fill + ';';
      }
      if (shape.opacity !== undefined) {
        css += 'fill-opacity:' + shape.opacity + ';';
      }
      else if (shape.type === 'polygon' && shape.fill) {
        css += 'fill-opacity:0.2;';
      }
    }
    if (css) {
      el.setAttribute('style', css);
    }
  }

  /** Find a named field by climbing the ancestor chain. */
  function findUp(name, parent) {
    var anc = parent;
    while (anc) {
      var found = null;
      try {
        found = H5PEditor.findField(name, anc);
      }
      catch (e) {
        found = null;
      }
      if (found) {
        return found;
      }
      anc = anc.parent;
    }
    return null;
  }

  // ----------------------------------------------------------------- widget

  function MapAnnotation(parent, field, params, setValue) {
    var self = this;
    self.parent = parent;
    self.field = field;
    self.setValue = setValue;

    self.shapes = parseShapes(params);
    self.tool = 'select';
    self.allowedType = null; // null = all tools allowed
    self.draft = null;
    self.selected = -1;
    self.aspect = 0.75;
    self.imageUrl = null;
    self.counter = self.shapes.length;
    self.labelsVisible = true;
    self.coordInput = null;

    parent.ready(function () {
      // Taustapilt objektiredaktoris. OnMapis on KAKS 'background' välja:
      // per-task (ülesande grupis, lähim) ja kogu-test (vormi ülemtasandil).
      // Kasuta per-task oma, kui see on täidetud; muidu kukku tagasi kogu-testi
      // taustale. Eraldiseisval alamtüübil on ainult üks taust (leiab sama) —
      // käitumine ei muutu. Kuula mõlema välja muutusi.
      var nearBg = findUp('background', parent);
      var topAnc = parent;
      while (topAnc && topAnc.parent) { topAnc = topAnc.parent; }
      var wideBg = null;
      try {
        wideBg = topAnc ? H5PEditor.findField('background', topAnc) : null;
      }
      catch (e) {
        wideBg = null;
      }
      var applyBg = function () {
        var pt = (nearBg && nearBg.params && nearBg.params.path) ? nearBg.params : null;
        var wh = (wideBg && wideBg.params && wideBg.params.path) ? wideBg.params : null;
        var use = pt || wh;
        if (use) { self.setImage(use); }
      };
      if (nearBg || wideBg) {
        applyBg();
        if (nearBg && nearBg.changes) { nearBg.changes.push(applyBg); }
        if (wideBg && wideBg !== nearBg && wideBg.changes) { wideBg.changes.push(applyBg); }
      }

      // Sibling object type select restricts which tool is available.
      var typeField = null;
      try {
        typeField = H5PEditor.findField('objectType', parent);
      }
      catch (e) {
        typeField = null;
      }
      if (typeField) {
        var apply = function (value) {
          self.setAllowedType(value);
        };
        apply(typeField.value ||
          (typeField.params !== undefined ? typeField.params : null) ||
          (typeField.field && typeField.field['default']));
        if (typeField.changes) {
          typeField.changes.push(apply);
        }
      }

      // React to the behaviour toggle "Luba kohustuslikud objektid" so the
      // per-object "Kohustuslik" checkbox appears/disappears immediately.
      var behField = findUp('behaviour', parent);
      var allowMandField = null;
      if (behField) {
        try {
          allowMandField = H5PEditor.findField('allowMandatory', behField);
        }
        catch (e) {
          allowMandField = null;
        }
      }
      if (allowMandField && Array.isArray(allowMandField.changes)) {
        allowMandField.changes.push(function () {
          if (self.listEl) {
            self.renderList();
          }
        });
      }
    });
  }

  // Hide the internal "objectImages" tracking list (needed only so H5P exports
  // uploaded object images). It must never be visible to the author. The field
  // renders after this widget, so retry until found — by class or label text.
  MapAnnotation.prototype.hideTrackingList = function () {
    var tries = 0;
    var attempt = function () {
      tries++;
      var found = false;
      var byClass = document.querySelectorAll('.field-name-objectImages');
      var i;
      for (i = 0; i < byClass.length; i++) {
        byClass[i].style.display = 'none';
        found = true;
      }
      if (!found) {
        var labels = document.querySelectorAll('.h5peditor-label');
        for (i = 0; i < labels.length; i++) {
          if (labels[i].textContent &&
              labels[i].textContent.indexOf('hallatud automaatselt') >= 0) {
            var fw = (labels[i].closest && labels[i].closest('.field')) ||
              labels[i].parentNode;
            if (fw && fw.style) { fw.style.display = 'none'; found = true; }
          }
        }
      }
      if (!found && tries < 15) { window.setTimeout(attempt, 120); }
    };
    attempt();
  };

  MapAnnotation.prototype.appendTo = function ($wrapper) {
    var self = this;

    self.$container = $(
      '<div class="field h5peditor-map-annotation">' +
        '<span class="h5peditor-label' + (self.field.optional ? '' : ' h5peditor-required') + '">' +
          H5PEditor.htmlspecialchars(self.field.label || '') + '</span>' +
        '<span class="h5peditor-field-description">' +
          H5PEditor.htmlspecialchars(self.field.description || '') + '</span>' +
        '<div class="hma-toolbar" role="toolbar"></div>' +
        '<div class="hma-canvas-help">' + t('canvasHelp') + '</div>' +
        '<div class="hma-canvas-wrap">' +
          '<div class="hma-placeholder">' + t('uploadFirst') + '</div>' +
        '</div>' +
        '<div class="hma-body">' +
          '<div class="hma-coord-wrap">' +
            '<div class="hma-coord-title">' + t('coordsTitle') + '</div>' +
            '<div class="hma-coord-panel"></div>' +
          '</div>' +
          '<div class="hma-list-wrap">' +
            '<div class="hma-list-title">' + t('objectsTitle') + '</div>' +
            '<ul class="hma-list"></ul>' +
          '</div>' +
        '</div>' +
        '<div class="hma-warning" style="display:none">' + t('typeMismatch') + '</div>' +
        '<div class="hma-task-actions"></div>' +
      '</div>'
    );

    self.canvasWrap = self.$container.find('.hma-canvas-wrap')[0];
    self.listEl = self.$container.find('.hma-list')[0];
    self.coordPanel = self.$container.find('.hma-coord-panel')[0];
    self.warningEl = self.$container.find('.hma-warning')[0];
    self.buildToolbar(self.$container.find('.hma-toolbar')[0]);
    self.updateToolbar();
    self.renderList();
    self.renderCoordPanel();
    self.hideTrackingList();

    // "Copy task" — only when this widget sits inside a list of task groups.
    var group = self.parent;
    var list = group && group.parent;
    if (list && typeof list.addItem === 'function' &&
        typeof list.forEachChild === 'function') {
      var actions = self.$container.find('.hma-task-actions')[0];
      var copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'hma-copy-task';
      copyBtn.innerHTML = '<span class="hma-tool-icon">&#10697;</span>' +
        t('copyTask');
      copyBtn.addEventListener('click', function () {
        self.copyTask();
      });
      actions.appendChild(copyBtn);
    }

    self.$container.appendTo($wrapper);
  };

  MapAnnotation.prototype.buildToolbar = function (bar) {
    var self = this;
    var tools = [
      { id: 'select', label: t('toolSelect'), icon: '⇱' },
      { id: 'point', label: t('toolPoint'), icon: '●' },
      { id: 'line', label: t('toolLine'), icon: '〜' },
      { id: 'polygon', label: t('toolPolygon'), icon: '▰' }
    ];
    self.toolButtons = {};
    tools.forEach(function (tool) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hma-tool' + (tool.id === self.tool ? ' hma-active' : '');
      btn.innerHTML = '<span class="hma-tool-icon">' + tool.icon + '</span>' + tool.label;
      btn.addEventListener('click', function () {
        self.cancelDraft();
        self.tool = tool.id;
        for (var id in self.toolButtons) {
          self.toolButtons[id].classList.toggle('hma-active', id === tool.id);
        }
      });
      self.toolButtons[tool.id] = btn;
      bar.appendChild(btn);
    });

    self.finishBtn = document.createElement('button');
    self.finishBtn.type = 'button';
    self.finishBtn.className = 'hma-tool hma-finish';
    self.finishBtn.textContent = t('finishShape');
    self.finishBtn.style.display = 'none';
    self.finishBtn.addEventListener('click', function () {
      self.finishDraft();
    });
    // Double-click finishes the shape, so this button is not shown.

    self.eyeBtn = document.createElement('button');
    self.eyeBtn.type = 'button';
    self.eyeBtn.className = 'hma-tool hma-eye hma-active';
    self.eyeBtn.title = t('toggleLabels');
    self.eyeBtn.innerHTML = '<span class="hma-tool-icon">&#128065;</span>' + t('labels');
    self.eyeBtn.addEventListener('click', function () {
      self.labelsVisible = !self.labelsVisible;
      self.eyeBtn.classList.toggle('hma-active', self.labelsVisible);
      if (self.svg) {
        self.svg.classList.toggle('hma-hide-labels', !self.labelsVisible);
      }
    });
    bar.appendChild(self.eyeBtn);

    self.cancelBtn = document.createElement('button');
    self.cancelBtn.type = 'button';
    self.cancelBtn.className = 'hma-tool hma-cancel';
    self.cancelBtn.textContent = t('cancelShape');
    self.cancelBtn.style.display = 'none';
    self.cancelBtn.addEventListener('click', function () {
      self.cancelDraft();
    });
    // "Cancel" button is not shown; double-click finishes the shape instead.
  };

  /** Restrict drawing tools to the task's object type. */
  MapAnnotation.prototype.setAllowedType = function (type) {
    var self = this;
    if (type !== 'point' && type !== 'line' && type !== 'polygon') {
      type = null;
    }
    self.allowedType = type;
    self.cancelDraft();
    if (type && self.tool !== 'select' && self.tool !== type) {
      self.tool = 'select';
    }
    self.updateToolbar();
    if (self.svg) {
      self.renderShapes();
    }
    self.renderListSafe();
    self.updateWarning();
  };

  MapAnnotation.prototype.updateToolbar = function () {
    var self = this;
    if (!self.toolButtons) {
      return;
    }
    ['point', 'line', 'polygon'].forEach(function (id) {
      self.toolButtons[id].style.display =
        (!self.allowedType || self.allowedType === id) ? '' : 'none';
    });
    for (var id in self.toolButtons) {
      self.toolButtons[id].classList.toggle('hma-active', id === self.tool);
    }
  };

  MapAnnotation.prototype.updateWarning = function () {
    var self = this;
    if (!self.warningEl) {
      return;
    }
    var mismatch = self.allowedType && self.shapes.some(function (s) {
      return s.type !== self.allowedType;
    });
    self.warningEl.style.display = mismatch ? '' : 'none';
  };

  MapAnnotation.prototype.renderListSafe = function () {
    if (this.listEl) {
      this.renderList();
    }
  };

  // Apply the vertical scroller to the editor canvas for authoring comfort.
  // The canvas always scrolls past a CSS default height; if the author set a
  // scroller height for the player, mirror that exact height here too. The
  // imageDisplay settings are read directly from the content params (climbing
  // ancestors), which is more reliable than findField on a group.
  MapAnnotation.prototype.applyEditorScroll = function () {
    var self = this;
    if (!self.canvasWrap) {
      return;
    }
    var disp = null;
    var anc = self.parent;
    while (anc) {
      if (anc.params && typeof anc.params === 'object' && anc.params.imageDisplay) {
        disp = anc.params.imageDisplay;
        break;
      }
      anc = anc.parent;
    }
    self.canvasWrap.style.maxHeight = '';
    if (disp && disp.verticalScroll && disp.scrollHeight) {
      self.canvasWrap.style.maxHeight = Math.max(100, disp.scrollHeight) + 'px';
    }
  };

  MapAnnotation.prototype.setImage = function (imgParams) {
    var self = this;
    if (!imgParams || !imgParams.path) {
      self.imageUrl = null;
      if (self.canvasWrap) {
        self.canvasWrap.innerHTML =
          '<div class="hma-placeholder">' + t('uploadFirst') + '</div>';
      }
      self.svg = null;
      return;
    }
    self.imageUrl = H5P.getPath(imgParams.path, H5PEditor.contentId);

    var probe = new Image();
    probe.onload = function () {
      self.aspect = probe.naturalHeight / probe.naturalWidth;
      if (self.canvasWrap) {
        self.buildCanvas();
      }
      else {
        // appendTo not called yet; retry shortly.
        setTimeout(function () {
          if (self.canvasWrap) {
            self.buildCanvas();
          }
        }, 100);
      }
    };
    probe.src = self.imageUrl;
  };

  MapAnnotation.prototype.buildCanvas = function () {
    var self = this;
    self.canvasWrap.innerHTML = '';

    var inner = document.createElement('div');
    inner.className = 'hma-canvas-inner';
    self.canvasWrap.appendChild(inner);
    self.canvasInner = inner;

    var img = document.createElement('img');
    img.src = self.imageUrl;
    img.alt = '';
    img.className = 'hma-image';
    inner.appendChild(img);

    self.svg = svgEl('svg', {
      'class': 'hma-svg',
      viewBox: '0 0 ' + VB + ' ' + Math.round(VB * self.aspect),
      preserveAspectRatio: 'none'
    });
    self.svg.classList.toggle('hma-hide-labels', !self.labelsVisible);
    inner.appendChild(self.svg);
    self.applyEditorScroll();

    self.svg.addEventListener('pointerdown', function (evt) {
      self.onPointerDown(evt);
    });
    self.svg.addEventListener('pointermove', function (evt) {
      self.onPointerMove(evt);
    });
    self.svg.addEventListener('pointerup', function () {
      if (self.dragging !== null && self.dragging !== undefined) {
        self.save();
      }
      self.dragging = null;
    });
    self.svg.addEventListener('dblclick', function (evt) {
      evt.preventDefault();
      if (self.draft) {
        self.finishDraft();
      }
      else {
        self.removeAtTarget(evt.target);
      }
    });

    // Right-click removes a vertex, or a whole point object.
    self.svg.addEventListener('contextmenu', function (evt) {
      if (self.tool === 'select' && self.removeAtTarget(evt.target)) {
        evt.preventDefault();
      }
    });

    self.renderShapes();
  };

  MapAnnotation.prototype.eventPos = function (evt) {
    var rect = this.svg.getBoundingClientRect();
    var x = (evt.clientX - rect.left) / rect.width;
    var y = (evt.clientY - rect.top) / rect.height;
    return [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))];
  };

  MapAnnotation.prototype.drawingTool = function () {
    // The tool actually used for drawing, honouring the allowed type.
    if (this.allowedType) {
      return this.allowedType;
    }
    return this.tool;
  };

  MapAnnotation.prototype.onPointerDown = function (evt) {
    var self = this;
    var pos = self.eventPos(evt);
    var target = evt.target;

    if (self.tool === 'select') {
      if (target.dataset && target.dataset.insert !== undefined &&
          self.selected >= 0) {
        // Ghost midpoint handle: insert between the two endpoints of a segment.
        var seg = parseInt(target.dataset.insert, 10);
        var shp = self.shapes[self.selected];
        var n0 = shp.points.length;
        var a0 = shp.points[seg];
        var b0 = shp.points[(seg + 1) % n0];
        shp.points.splice(seg + 1, 0,
          [(a0[0] + b0[0]) / 2, (a0[1] + b0[1]) / 2]);
        self.dragging = seg + 1;
        self.save();
        self.renderShapes();
        self.updateCoordField(self.selected);
        self.svg.setPointerCapture(evt.pointerId);
        evt.preventDefault();
      }
      else if (target.dataset && target.dataset.vertex !== undefined) {
        self.dragging = parseInt(target.dataset.vertex, 10);
        self.svg.setPointerCapture(evt.pointerId);
        evt.preventDefault();
      }
      else if (self.tryInsertOnEdge(pos, evt)) {
        // Clicking near the outline of the selected line/polygon inserts a
        // new vertex at the nearest segment, at the clicked location.
        evt.preventDefault();
      }
      else if (target.dataset && target.dataset.shape !== undefined) {
        self.select(parseInt(target.dataset.shape, 10));
      }
      else {
        self.select(-1);
      }
      return;
    }

    var tool = self.drawingTool();
    if (tool === 'point') {
      self.shapes.push({
        type: 'point',
        name: t('defaultName', { '@num': ++self.counter }),
        points: [pos]
      });
      self.save();
      self.select(self.shapes.length - 1, true);
      // Switch to "Select and edit" so the new object is immediately editable.
      self.tool = 'select';
      self.updateToolbar();
      return;
    }

    var now = Date.now();
    if (self.draft && self.draft.length &&
        (now - (self._lastClickTime || 0)) < 400 &&
        self._lastClickPos &&
        Math.abs(pos[0] - self._lastClickPos[0]) < 0.025 &&
        Math.abs(pos[1] - self._lastClickPos[1]) < 0.025) {
      // A second quick click at the same spot means "double-click = finish".
      // We detect it manually because renderShapes() rebuilds the SVG between
      // clicks, which makes the browser's native dblclick fire unreliably.
      self._lastClickTime = 0;
      self.finishDraft();
      return;
    }
    self._lastClickTime = now;
    self._lastClickPos = pos;
    if (!self.draft) {
      self.draft = [];
      self.finishBtn.style.display = '';
      self.cancelBtn.style.display = '';
    }
    self.draft.push(pos);
    self.renderShapes();
  };

  MapAnnotation.prototype.onPointerMove = function (evt) {
    var self = this;
    if (self.dragging === null || self.dragging === undefined || self.selected < 0) {
      return;
    }
    var pos = self.eventPos(evt);
    self.shapes[self.selected].points[self.dragging] = pos;
    self.renderShapes();
    self.updateCoordField(self.selected);
  };

  MapAnnotation.prototype.finishDraft = function () {
    var self = this;
    if (!self.draft) {
      return;
    }
    var tool = self.drawingTool();
    var min = (tool === 'polygon') ? 3 : 2;
    if (self.draft.length >= min) {
      self.shapes.push({
        type: tool,
        name: t('defaultName', { '@num': ++self.counter }),
        points: self.draft
      });
      self.draft = null;
      self.hideDraftButtons();
      self.save();
      self.select(self.shapes.length - 1, true);
      // Switch to "Select and edit" so the new object is immediately editable.
      self.tool = 'select';
      self.updateToolbar();
    }
    else {
      self.cancelDraft();
    }
  };

  MapAnnotation.prototype.cancelDraft = function () {
    this.draft = null;
    if (this.finishBtn) {
      this.hideDraftButtons();
    }
    if (this.svg) {
      this.renderShapes();
    }
  };

  MapAnnotation.prototype.hideDraftButtons = function () {
    this.finishBtn.style.display = 'none';
    this.cancelBtn.style.display = 'none';
  };

  /**
   * If a line/polygon is selected and the click lands close to its outline,
   * insert a new vertex at the nearest segment at the clicked position and
   * begin dragging it. Returns true when a vertex was inserted.
   */
  MapAnnotation.prototype.tryInsertOnEdge = function (pos, evt) {
    var self = this;
    if (self.selected < 0) {
      return false;
    }
    var shape = self.shapes[self.selected];
    if (shape.type === 'point' || shape.points.length < 2) {
      return false;
    }
    var closed = (shape.type === 'polygon');
    var near = nearestSegment(shape.points, pos, closed);
    // Threshold ~3% of width (distances are normalized; compare squared).
    var threshold = 0.03;
    if (Math.sqrt(near.distSq) > threshold) {
      return false;
    }
    shape.points.splice(near.index, 0, pos);
    self.dragging = near.index;
    self.save();
    self.renderShapes();
    self.updateCoordField(self.selected);
    self.svg.setPointerCapture(evt.pointerId);
    return true;
  };

  MapAnnotation.prototype.select = function (index, focusName) {
    this.selected = index;
    this.dragging = null;
    if (index >= 0 && this.shapes[index]._hidden) {
      this.shapes[index]._hidden = false;
    }
    this.renderShapes();
    this.renderList();
    this.renderCoordPanel();
    if (focusName && index >= 0) {
      var input = this.listEl.querySelectorAll('.hma-name')[index];
      if (input) {
        input.focus({ preventScroll: true });
        input.select();
      }
    }
  };

  /** Remove the vertex or point object under the given SVG target (if any). */
  MapAnnotation.prototype.removeAtTarget = function (target) {
    var self = this;
    if (self.tool !== 'select' || !target || !target.dataset) {
      return false;
    }
    var ds = target.dataset;
    if (ds.shape !== undefined) {
      var si = parseInt(ds.shape, 10);
      if (self.shapes[si] && self.shapes[si].type === 'point') {
        self.removeShape(si);
        return true;
      }
    }
    if (ds.vertex !== undefined) {
      // A point's handle removes the whole object; otherwise remove a vertex.
      if (self.selected >= 0 && self.shapes[self.selected] &&
          self.shapes[self.selected].type === 'point') {
        self.removeShape(self.selected);
        return true;
      }
      self.removeVertex(parseInt(ds.vertex, 10));
      return true;
    }
    return false;
  };

  MapAnnotation.prototype.removeVertex = function (vi) {
    var self = this;
    if (self.selected < 0) {
      return;
    }
    var shape = self.shapes[self.selected];
    if (shape.type === 'point') {
      return; // a point's only vertex is the object itself; delete the row
    }
    var min = (shape.type === 'polygon') ? 3 : 2;
    if (shape.points.length <= min) {
      return; // keep the shape valid
    }
    shape.points.splice(vi, 1);
    self.dragging = null;
    self.save();
    self.renderShapes();
    self.updateCoordField(self.selected);
  };

  /** Close any open color popup. */
  MapAnnotation.prototype.closeColorPopup = function () {
    if (this._colorPop && this._colorPop.parentNode) {
      this._colorPop.parentNode.removeChild(this._colorPop);
    }
    this._colorPop = null;
    if (this._colorPopOutside) {
      document.removeEventListener('pointerdown', this._colorPopOutside, true);
      this._colorPopOutside = null;
    }
  };

  /**
   * Open a popup anchored below the object's name. Shows an inline color
   * palette (already open — no extra click) plus a custom-color tile, and at
   * the bottom an opacity slider. spec = { colorKey, opacityKey,
   * colorDefault, opacityDefault, titleKey }.
   */
  MapAnnotation.prototype.openColorPopup = function (anchor, swatch, shape, spec) {
    var self = this;
    var already = self._colorPop && self._colorPopSwatch === swatch;
    self.closeColorPopup();
    if (already) {
      return; // second click on the same swatch closes it
    }

    var pop = document.createElement('div');
    pop.className = 'hma-color-pop';
    pop.addEventListener('pointerdown', function (e) {
      e.stopPropagation();
    });

    var title = document.createElement('div');
    title.className = 'hma-pop-title';
    title.textContent = t(spec.titleKey);
    pop.appendChild(title);

    // --- Full inline color picker: SV area + hue bar + RGB numbers ---
    var rgb = hexToRgb(shape[spec.colorKey] || spec.colorDefault);
    var hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
    var numFields = {};

    var svArea = document.createElement('div');
    svArea.className = 'hma-cp-sv';
    var svCur = document.createElement('div');
    svCur.className = 'hma-cp-svcur';
    svArea.appendChild(svCur);
    pop.appendChild(svArea);

    var midRow = document.createElement('div');
    midRow.className = 'hma-cp-mid';
    var preview = document.createElement('div');
    preview.className = 'hma-cp-preview';
    midRow.appendChild(preview);
    var hueBar = document.createElement('div');
    hueBar.className = 'hma-cp-hue';
    var hueThumb = document.createElement('div');
    hueThumb.className = 'hma-cp-huethumb';
    hueBar.appendChild(hueThumb);
    midRow.appendChild(hueBar);
    pop.appendChild(midRow);

    var rgbRow = document.createElement('div');
    rgbRow.className = 'hma-cp-rgb';
    ['r', 'g', 'b'].forEach(function (ch) {
      var box = document.createElement('label');
      box.className = 'hma-cp-num';
      var n = document.createElement('input');
      n.type = 'number';
      n.min = '0';
      n.max = '255';
      n.step = '1';
      n.value = String(rgb[ch]);
      box.appendChild(n);
      var lbl = document.createElement('span');
      lbl.textContent = ch.toUpperCase();
      box.appendChild(lbl);
      numFields[ch] = n;
      rgbRow.appendChild(box);
    });
    pop.appendChild(rgbRow);

    var paint = function (updateNums) {
      var c = hsvToRgb(hsv.h, hsv.s, hsv.v);
      rgb.r = c.r;
      rgb.g = c.g;
      rgb.b = c.b;
      var hex = rgbToHex(c.r, c.g, c.b);
      svArea.style.background = 'linear-gradient(to top,#000,rgba(0,0,0,0)),' +
        'linear-gradient(to right,#fff,hsl(' + hsv.h + ',100%,50%))';
      svCur.style.left = (hsv.s * 100) + '%';
      svCur.style.top = ((1 - hsv.v) * 100) + '%';
      hueThumb.style.left = (hsv.h / 360 * 100) + '%';
      preview.style.background = hex;
      swatch.style.background = hex;
      shape[spec.colorKey] = hex;
      if (updateNums) {
        ['r', 'g', 'b'].forEach(function (ch) {
          if (document.activeElement !== numFields[ch]) {
            numFields[ch].value = String(rgb[ch]);
          }
        });
      }
      self.save();
      self.renderShapes();
    };

    var setFromRGB = function () {
      hsv = rgbToHsv(parseInt(numFields.r.value, 10) || 0,
        parseInt(numFields.g.value, 10) || 0,
        parseInt(numFields.b.value, 10) || 0);
      paint(false);
    };

    var clamp01 = function (n) {
      return Math.min(1, Math.max(0, n));
    };
    var drag = function (el, fn) {
      el.addEventListener('pointerdown', function (e) {
        if (el.setPointerCapture) {
          try {
            el.setPointerCapture(e.pointerId);
          }
          catch (ignore) { /* jsdom */ }
        }
        fn(e);
        var move = function (ev) {
          fn(ev);
        };
        var up = function () {
          el.removeEventListener('pointermove', move);
          el.removeEventListener('pointerup', up);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        e.preventDefault();
      });
    };
    drag(svArea, function (e) {
      var r = svArea.getBoundingClientRect();
      hsv.s = clamp01((e.clientX - r.left) / r.width);
      hsv.v = clamp01(1 - (e.clientY - r.top) / r.height);
      paint(true);
    });
    drag(hueBar, function (e) {
      var r = hueBar.getBoundingClientRect();
      hsv.h = Math.min(360, Math.max(0, (e.clientX - r.left) / r.width * 360));
      paint(true);
    });
    ['r', 'g', 'b'].forEach(function (ch) {
      numFields[ch].addEventListener('input', setFromRGB);
      numFields[ch].addEventListener('blur', function () {
        numFields[ch].value = String(rgb[ch]);
      });
    });

    paint(true);

    // Opacity row (bottommost)
    var opRow = document.createElement('label');
    opRow.className = 'hma-pop-row';
    var opLbl = document.createElement('span');
    opLbl.textContent = t('opacity');
    opRow.appendChild(opLbl);
    var opInput = document.createElement('input');
    opInput.type = 'range';
    opInput.className = 'hma-opacity';
    opInput.min = '0';
    opInput.max = '100';
    opInput.step = '5';
    opInput.value = String(Math.round((shape[spec.opacityKey] !== undefined
      ? shape[spec.opacityKey] : spec.opacityDefault) * 100));
    opInput.addEventListener('input', function () {
      shape[spec.opacityKey] = parseInt(opInput.value, 10) / 100;
      opNum.value = opInput.value;
      self.save();
      self.renderShapes();
    });
    opRow.appendChild(opInput);
    // Numeric value next to the slider (lets the author type an exact value).
    var opNum = document.createElement('input');
    opNum.type = 'number';
    opNum.className = 'hma-opacity-num';
    opNum.min = '0';
    opNum.max = '100';
    opNum.step = '1';
    opNum.value = opInput.value;
    opNum.addEventListener('input', function () {
      var v = Math.min(100, Math.max(0, parseInt(opNum.value, 10) || 0));
      shape[spec.opacityKey] = v / 100;
      opInput.value = String(v);
      self.save();
      self.renderShapes();
    });
    opRow.appendChild(opNum);
    pop.appendChild(opRow);

    // Position under the object's name.
    var root = self.$container[0];
    root.appendChild(pop);
    var rootRect = root.getBoundingClientRect();
    var aRect = (anchor || swatch).getBoundingClientRect();
    // Keep the popup inside the editor area — otherwise the wider palette would
    // overflow past the right edge of the H5P container.
    var popW = pop.getBoundingClientRect().width;
    var left = aRect.left - rootRect.left;
    var maxLeft = rootRect.width - popW - 6;
    if (left > maxLeft) {
      left = maxLeft;
    }
    if (left < 6) {
      left = 6;
    }
    pop.style.left = left + 'px';
    pop.style.top = (aRect.bottom - rootRect.top + 4) + 'px';

    self._colorPop = pop;
    self._colorPopSwatch = swatch;
    self._colorPopOutside = function (e) {
      if (!pop.contains(e.target) && e.target !== swatch) {
        self.closeColorPopup();
      }
    };
    document.addEventListener('pointerdown', self._colorPopOutside, true);
  };

  MapAnnotation.prototype.removeShape = function (index) {
    this.shapes.splice(index, 1);
    if (this.selected >= this.shapes.length) {
      this.selected = -1;
    }
    this.save();
    this.renderShapes();
    this.renderList();
    this.updateWarning();
  };

  MapAnnotation.prototype.save = function () {
    this.setValue(this.field, serializeShapes(this.shapes));
    this.updateWarning();
  };

  // -------------------------------------------------------------- rendering

  MapAnnotation.prototype.toVB = function (p) {
    return [p[0] * VB, p[1] * VB * this.aspect];
  };

  MapAnnotation.prototype.renderShapes = function () {
    var self = this;
    if (!self.svg) {
      return;
    }
    self.svg.innerHTML = '';

    self.shapes.forEach(function (shape, i) {
      if (shape._hidden) {
        return;
      }
      var cls = 'hma-shape hma-' + shape.type +
        (i === self.selected ? ' hma-selected' : '') +
        (self.allowedType && shape.type !== self.allowedType ? ' hma-mismatch' : '');
      var pts = shape.points.map(function (p) {
        return self.toVB(p);
      });
      var el;
      if (shape.type === 'point') {
        el = svgEl('circle', {
          cx: pts[0][0], cy: pts[0][1], r: shape.size || 12,
          'class': cls, 'data-shape': i,
          'vector-effect': 'non-scaling-stroke'
        });
      }
      else {
        var str = pts.map(function (p) {
          return p[0] + ',' + p[1];
        }).join(' ');
        el = svgEl(shape.type === 'polygon' ? 'polygon' : 'polyline', {
          points: str, 'class': cls, 'data-shape': i,
          'vector-effect': 'non-scaling-stroke'
        });
      }
      applyStyle(el, shape);
      self.svg.appendChild(el);

      if (!shape._noName) {
        var label = svgEl('text', {
          x: pts[0][0] + 14, y: pts[0][1] - 10, 'class': 'hma-label'
        });
        label.textContent = nameToSvgText(shape.name);
        self.svg.appendChild(label);
      }

      if (i === self.selected) {
        // Midpoint ghost handles are intentionally not drawn (they cluttered
        // editing). A vertex can still be inserted by clicking on the segment.
        pts.forEach(function (p, vi) {
          self.svg.appendChild(svgEl('circle', {
            cx: p[0], cy: p[1], r: 6,
            'class': 'hma-vertex', 'data-vertex': vi,
            'vector-effect': 'non-scaling-stroke'
          }));
        });
      }
    });

    if (self.draft && self.draft.length) {
      var dpts = self.draft.map(function (p) {
        return self.toVB(p);
      });
      var dstr = dpts.map(function (p) {
        return p[0] + ',' + p[1];
      }).join(' ');
      self.svg.appendChild(svgEl('polyline', {
        points: dstr, 'class': 'hma-draft',
        'vector-effect': 'non-scaling-stroke'
      }));
      dpts.forEach(function (p) {
        self.svg.appendChild(svgEl('circle', {
          cx: p[0], cy: p[1], r: 6, 'class': 'hma-draft-vertex',
          'vector-effect': 'non-scaling-stroke'
        }));
      });
    }
  };

  MapAnnotation.prototype.clearDropMarkers = function () {
    var rows = this.listEl.querySelectorAll('.hma-row');
    for (var r = 0; r < rows.length; r++) {
      rows[r].classList.remove('hma-drop-before', 'hma-drop-after');
    }
  };

  /** Move a shape from one position to another (drag-to-reorder). */
  MapAnnotation.prototype.reorderShapes = function (from, to) {
    var self = this;
    if (from === null || from === undefined || to === null ||
        to === undefined) {
      return;
    }
    var selShape = self.selected >= 0 ? self.shapes[self.selected] : null;
    var moved = self.shapes.splice(from, 1)[0];
    var dest = (from < to) ? to - 1 : to;
    dest = Math.max(0, Math.min(self.shapes.length, dest));
    self.shapes.splice(dest, 0, moved);
    if (selShape) {
      self.selected = self.shapes.indexOf(selShape);
    }
    self._dragIndex = null;
    self.save();
    self.renderShapes();
    self.renderList();
    self.renderCoordPanel();
  };

  MapAnnotation.prototype.renderList = function () {
    var self = this;
    self.listEl.innerHTML = '';

    if (self.shapes.length === 0) {
      var empty = document.createElement('li');
      empty.className = 'hma-empty';
      empty.textContent = t('emptyList');
      self.listEl.appendChild(empty);
      return;
    }

    var icons = { point: '●', line: '〜', polygon: '▰' };
    self.shapes.forEach(function (shape, i) {
      var li = document.createElement('li');
      li.className = 'hma-row' + (i === self.selected ? ' hma-row-selected' : '') +
        (self.allowedType && shape.type !== self.allowedType
          ? ' hma-row-mismatch' : '');

      var grip = document.createElement('span');
      grip.className = 'hma-grip';
      grip.draggable = true;
      grip.title = t('dragReorder');
      grip.innerHTML = '&#8942;&#8942;';
      grip.addEventListener('dragstart', function (e) {
        self._dragIndex = i;
        self._dropIndex = i;
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(i));
        }
        li.classList.add('hma-dragging');
      });
      grip.addEventListener('dragend', function () {
        li.classList.remove('hma-dragging');
        self.clearDropMarkers();
        self._dragIndex = null;
      });
      li.appendChild(grip);

      li.addEventListener('dragover', function (e) {
        if (self._dragIndex === null || self._dragIndex === undefined) {
          return;
        }
        e.preventDefault();
        if (e.dataTransfer) {
          e.dataTransfer.dropEffect = 'move';
        }
        var rect = li.getBoundingClientRect();
        var after = (e.clientY - rect.top) > rect.height / 2;
        self._dropIndex = after ? i + 1 : i;
        self.clearDropMarkers();
        li.classList.add(after ? 'hma-drop-after' : 'hma-drop-before');
      });
      li.addEventListener('drop', function (e) {
        if (self._dragIndex === null || self._dragIndex === undefined) {
          return;
        }
        e.preventDefault();
        self.reorderShapes(self._dragIndex, self._dropIndex);
      });

      var icon = document.createElement('span');
      icon.className = 'hma-row-icon hma-icon-' + shape.type;
      icon.textContent = icons[shape.type] || '●';
      icon.title = t('type-' + shape.type);
      li.appendChild(icon);

      var input = document.createElement('input');
      input.type = 'text';
      input.className = 'hma-name';
      input.value = shape.name;
      input.title = t('nameHint');
      input.addEventListener('input', function () {
        shape.name = input.value;
        self.save();
        self.renderShapes();
      });
      input.addEventListener('focus', function () {
        if (self.selected !== i) {
          self.selected = i;
          self.renderShapes();
          self.renderCoordPanel();
          // Update row highlight in place (rebuilding the list would steal
          // focus from the name field the author just clicked).
          var rows = self.listEl.querySelectorAll('.hma-row');
          for (var r = 0; r < rows.length; r++) {
            rows[r].classList.toggle('hma-row-selected', r === i);
          }
        }
      });
      li.appendChild(input);

      var eyeBtn = document.createElement('button');
      eyeBtn.type = 'button';
      eyeBtn.className = 'hma-row-toggle' + (shape._hidden ? ' hma-off' : '');
      eyeBtn.title = t('toggleObject');
      eyeBtn.innerHTML = '<span class="hma-tog-ico">&#128065;</span>';
      eyeBtn.addEventListener('click', function () {
        shape._hidden = !shape._hidden;
        if (shape._hidden && self.selected === i) {
          self.selected = -1;
        }
        eyeBtn.classList.toggle('hma-off', shape._hidden);
        self.renderShapes();
      });
      li.appendChild(eyeBtn);

      var nameBtn = document.createElement('button');
      nameBtn.type = 'button';
      nameBtn.className = 'hma-row-toggle hma-row-toggle-name' +
        (shape._noName ? ' hma-off' : '');
      nameBtn.title = t('toggleName');
      nameBtn.innerHTML = '<span class="hma-tog-ico">Aa</span>';
      nameBtn.addEventListener('click', function () {
        shape._noName = !shape._noName;
        nameBtn.classList.toggle('hma-off', shape._noName);
        self.renderShapes();
      });
      li.appendChild(nameBtn);

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'hma-delete';
      del.title = t('deleteShape');
      del.innerHTML = '&times;';
      del.addEventListener('click', function () {
        self.removeShape(i);
      });
      li.appendChild(del);

      li.addEventListener('click', function (evt) {
        if (evt.target === del || evt.target === input ||
            evt.target === eyeBtn || evt.target === nameBtn ||
            evt.target === grip ||
            (evt.target.closest && (
              evt.target.closest('.hma-size-row') ||
              evt.target.closest('.hma-image-section') ||
              evt.target.closest('.hma-labelpos') ||
              evt.target.closest('.hma-mandatory-row')))) {
          return;
        }
        self.select(i);
      });

      // --- per-object style row -------------------------------------
      var styleRow = document.createElement('div');
      styleRow.className = 'hma-size-row';

      var addStyleLabel = function (text) {
        var span = document.createElement('span');
        span.className = 'hma-size-label';
        span.textContent = text;
        styleRow.appendChild(span);
        return span;
      };
      // A color swatch that opens a popup containing the color picker and,
      // at the bottom, an opacity slider. spec: { colorKey, opacityKey,
      // colorDefault, opacityDefault, titleKey }.
      var addColorSwatch = function (spec) {
        var swatch = document.createElement('button');
        swatch.type = 'button';
        swatch.className = 'hma-swatch';
        swatch.title = t(spec.titleKey);
        swatch.style.background = shape[spec.colorKey] || spec.colorDefault;
        swatch.addEventListener('click', function (evt) {
          evt.stopPropagation();
          self.openColorPopup(input, swatch, shape, spec);
        });
        styleRow.appendChild(swatch);
        return swatch;
      };
      var strokeSpec = {
        colorKey: 'stroke', opacityKey: 'strokeOpacity',
        colorDefault: '#1f6fb5', opacityDefault: 1, titleKey: 'strokeColor'
      };
      var fillSpec = {
        colorKey: 'fill', opacityKey: 'opacity', colorDefault: '#1f6fb5',
        opacityDefault: 0.2,
        titleKey: 'fillColor'
      };

      if (shape.type === 'point') {
        addStyleLabel(t('pointSize'));
        var sizeInput = document.createElement('input');
        sizeInput.type = 'range';
        sizeInput.min = '5';
        sizeInput.max = '50';
        sizeInput.step = '1';
        sizeInput.value = String(shape.size || 12);
        sizeInput.title = t('pointSize');
        sizeInput.addEventListener('input', function () {
          shape.size = parseInt(sizeInput.value, 10);
          self.save();
          self.renderShapes();
        });
        styleRow.appendChild(sizeInput);
        addColorSwatch(strokeSpec);
        addColorSwatch(fillSpec);
      }
      else if (shape.type === 'line') {
        addStyleLabel(t('lineWidth'));
        var widthInput = document.createElement('input');
        widthInput.type = 'range';
        widthInput.min = '1';
        widthInput.max = '12';
        widthInput.step = '0.5';
        widthInput.value = String(shape.width || 3);
        widthInput.title = t('lineWidth');
        widthInput.addEventListener('input', function () {
          shape.width = parseFloat(widthInput.value);
          self.save();
          self.renderShapes();
        });
        styleRow.appendChild(widthInput);
        addColorSwatch({
          colorKey: 'stroke', opacityKey: 'strokeOpacity',
          colorDefault: '#1f6fb5', opacityDefault: 1, titleKey: 'lineColor'
        });
      }
      else {
        addStyleLabel(t('styleLabel'));
        addColorSwatch(strokeSpec);
        addColorSwatch(fillSpec);
      }

      var resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'hma-row-toggle hma-style-reset';
      resetBtn.title = t('resetStyle');
      resetBtn.innerHTML = '&#8634;';
      resetBtn.addEventListener('click', function () {
        delete shape.size;
        delete shape.width;
        delete shape.stroke;
        delete shape.fill;
        delete shape.opacity;
        delete shape.strokeOpacity;
        self.save();
        self.renderShapes();
        self.renderList();
      });
      styleRow.appendChild(resetBtn);

      li.appendChild(styleRow);

      // "Kohustuslik" — shown for every object when the behaviour setting
      // "Luba kohustuslikud objektid" (allowMandatory) is on. Default: mandatory.
      var beh = null;
      var p = self.parent;
      while (p) {
        if (p.params && p.params.behaviour &&
            typeof p.params.behaviour === 'object') {
          beh = p.params.behaviour;
          break;
        }
        p = p.parent;
      }
      var allowMand = !!(beh && beh.allowMandatory === true);
      if (allowMand) {
        var mandRow = document.createElement('label');
        mandRow.className = 'hma-mandatory-row';
        // Don't let a click on the checkbox bubble to the row/list-item click
        // handler (which would re-select the shape and re-render the list).
        mandRow.addEventListener('click', function (e) {
          e.stopPropagation();
        });
        var mandChk = document.createElement('input');
        mandChk.type = 'checkbox';
        mandChk.checked = shape.mandatory !== false;
        mandChk.addEventListener('change', function () {
          shape.mandatory = mandChk.checked;
          self.save();
        });
        var mandTxt = document.createElement('span');
        mandTxt.textContent = t('mandatory');
        mandRow.appendChild(mandChk);
        mandRow.appendChild(mandTxt);
        li.appendChild(mandRow);
      }

      // Per-object label position: collapsible (collapsed by default) —
      // centre + 8 compass directions in a 3x3 grid.
      var lpWrap = document.createElement('div');
      lpWrap.className = 'hma-labelpos';
      var lpToggle = document.createElement('button');
      lpToggle.type = 'button';
      lpToggle.className = 'hma-labelpos-toggle hma-size-label';
      var lpCaret = document.createElement('span');
      lpCaret.className = 'hma-lp-caret';
      lpCaret.textContent = '\u25BE';
      lpToggle.appendChild(document.createTextNode(t('labelPos') + ' '));
      lpToggle.appendChild(lpCaret);
      var lpGrid = document.createElement('div');
      lpGrid.className = 'hma-labelpos-grid';
      lpGrid.style.display = 'none';
      ['nw', 'n', 'ne', 'w', 'c', 'e', 'sw', 's', 'se'].forEach(function (d) {
        var cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'hma-lp-cell hma-lp-' + d +
          (((shape.labelPos || 'c') === d) ? ' hma-lp-active' : '');
        cell.setAttribute('data-d', d);
        cell.setAttribute('aria-label', d);
        cell.addEventListener('click', function (e) {
          e.stopPropagation();
          shape.labelPos = d;
          self.save();
          Array.prototype.forEach.call(lpGrid.children, function (ch) {
            ch.classList.toggle('hma-lp-active',
              ch.getAttribute('data-d') === d);
          });
        });
        lpGrid.appendChild(cell);
      });
      lpToggle.addEventListener('click', function (e) {
        e.stopPropagation();
        var open = lpGrid.style.display === 'none';
        lpGrid.style.display = open ? 'grid' : 'none';
        lpCaret.textContent = open ? '\u25B4' : '\u25BE';
      });
      lpWrap.appendChild(lpToggle);
      lpWrap.appendChild(lpGrid);
      li.appendChild(lpWrap);

      // "Lisa pilt": only for PlaceOnMap in drag / connect answering modes.
      var cmode = null;
      var pp = self.parent;
      while (pp) {
        if (pp.params && typeof pp.params.mode === 'string' &&
            (pp.params.mode === 'drag' || pp.params.mode === 'connect' ||
             pp.params.mode === 'input')) {
          cmode = pp.params.mode;
          break;
        }
        pp = pp.parent;
      }
      if (cmode === 'drag' || cmode === 'connect') {
        // Locate the hidden tracking list (holds uploaded file objects so H5P
        // exports them) and hide its own flat UI — images belong to objects.
        var imagesField = null;
        try {
          imagesField = H5PEditor.findField('objectImages', self.parent);
        }
        catch (e) { imagesField = null; }
        if (imagesField) {
          var aEl = (imagesField.$item && imagesField.$item[0]) ||
            (imagesField.$content && imagesField.$content[0]) || null;
          if (aEl) {
            var aWrap = (aEl.closest && aEl.closest('.field')) || aEl;
            if (aWrap && aWrap.style) { aWrap.style.display = 'none'; }
          }
          else if (imagesField.$item && imagesField.$item.hide) {
            try { imagesField.$item.hide(); } catch (e3) { /* ok */ }
          }
        }

        var imgRow = document.createElement('label');
        imgRow.className = 'hma-mandatory-row';
        imgRow.addEventListener('click', function (e) {
          e.stopPropagation();
        });
        var imgChk = document.createElement('input');
        imgChk.type = 'checkbox';
        imgChk.checked = shape.useImage === true;
        var imgTxt = document.createElement('span');
        imgTxt.textContent = t('addImage');
        imgRow.appendChild(imgChk);
        imgRow.appendChild(imgTxt);

        var imgFields = document.createElement('div');
        imgFields.className = 'hma-image-fields';

        // ---- preview (belongs to THIS object) ----
        var preview = document.createElement('img');
        preview.className = 'hma-image-preview';
        preview.alt = '';
        var resolveEditorSrc = function () {
          if (shape.imageIndex != null && imagesField && imagesField.params &&
              imagesField.params[shape.imageIndex]) {
            var fo = imagesField.params[shape.imageIndex];
            if (fo && fo.path) {
              return (window.H5P && H5P.getPath)
                ? H5P.getPath(fo.path, H5PEditor.contentId) : fo.path;
            }
          }
          if (shape.imageUrl) {
            if (/^(https?:|data:)/.test(shape.imageUrl)) { return shape.imageUrl; }
            return (window.H5P && H5P.getPath)
              ? H5P.getPath(shape.imageUrl, H5PEditor.contentId) : shape.imageUrl;
          }
          return '';
        };
        var updatePreview = function () {
          var src = resolveEditorSrc();
          if (src) { preview.src = src; preview.style.display = ''; }
          else { preview.style.display = 'none'; }
        };
        var trackImage = function (fileObj) {
          if (!imagesField) { return null; }
          if (typeof imagesField.addItem === 'function') {
            imagesField.addItem(fileObj);
            return (imagesField.params ? imagesField.params.length : 1) - 1;
          }
          if (!Array.isArray(imagesField.params)) { imagesField.params = []; }
          imagesField.params.push(fileObj);
          if (imagesField.trigger) {
            try { imagesField.trigger('changed'); } catch (e2) { /* ok */ }
          }
          return imagesField.params.length - 1;
        };

        // ---- Row 1: upload + URL ----
        var srcRow = document.createElement('div');
        srcRow.className = 'hma-image-row';
        var fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = 'image/*';
        fileInput.style.display = 'none';
        var uploadBtn = document.createElement('button');
        uploadBtn.type = 'button';
        uploadBtn.className = 'hma-image-upload';
        uploadBtn.textContent = t('uploadImage');
        var urlInput = document.createElement('input');
        urlInput.type = 'text';
        urlInput.className = 'hma-image-url';
        urlInput.placeholder = t('imageUrl');
        urlInput.value = shape.imageUrl || '';
        var onUrl = function () {
          shape.imageUrl = urlInput.value.trim();
          if (shape.imageUrl) { shape.imageIndex = null; }
          self.save();
          updatePreview();
        };
        urlInput.addEventListener('input', onUrl);
        urlInput.addEventListener('change', onUrl);
        uploadBtn.addEventListener('click', function () { fileInput.click(); });
        fileInput.addEventListener('change', function () {
          var file = fileInput.files && fileInput.files[0];
          if (!file) { return; }
          uploadBtn.disabled = true;
          uploadBtn.textContent = '\u2026';
          var fd = new FormData();
          fd.append('file', file);
          fd.append('field', JSON.stringify({ type: 'image', name: 'img' }));
          fd.append('contentId', (H5PEditor.contentId || self.contentId || '0'));
          H5PEditor.$.ajax({
            url: H5PEditor.getAjaxUrl('files'),
            data: fd, processData: false, contentType: false,
            type: 'POST', dataType: 'json'
          }).done(function (result) {
            if (typeof result === 'string') {
              try { result = JSON.parse(result); } catch (e) { result = null; }
            }
            if (result && result.path) {
              var idx = trackImage(result);
              if (idx != null) {
                shape.imageIndex = idx;
                shape.imageUrl = '';
                urlInput.value = '';
              }
              else {
                shape.imageUrl = result.path;
                urlInput.value = result.path;
              }
              self.save();
              updatePreview();
            }
          }).always(function () {
            uploadBtn.disabled = false;
            uploadBtn.textContent = t('uploadImage');
            fileInput.value = '';
          });
        });
        srcRow.appendChild(uploadBtn);
        srcRow.appendChild(fileInput);
        srcRow.appendChild(urlInput);

        // ---- Row 2: width + unit ----
        var wRow = document.createElement('div');
        wRow.className = 'hma-image-row';
        var wLabel = document.createElement('span');
        wLabel.className = 'hma-size-label';
        wLabel.textContent = t('imageWidth');
        var wInput = document.createElement('input');
        wInput.type = 'number';
        wInput.className = 'hma-image-w';
        wInput.min = '1';
        wInput.value = (shape.imageWidth != null) ? shape.imageWidth : 15;
        wInput.addEventListener('input', function () {
          shape.imageWidth = parseFloat(wInput.value) || 0;
          self.save();
        });
        var uSel = document.createElement('select');
        uSel.className = 'hma-image-unit';
        [['percent', '%'], ['px', 'px']].forEach(function (o) {
          var op = document.createElement('option');
          op.value = o[0];
          op.textContent = o[1];
          uSel.appendChild(op);
        });
        uSel.value = shape.imageUnit || 'percent';
        uSel.addEventListener('change', function () {
          shape.imageUnit = uSel.value;
          self.save();
        });
        wRow.appendChild(wLabel);
        wRow.appendChild(wInput);
        wRow.appendChild(uSel);

        imgFields.appendChild(srcRow);
        imgFields.appendChild(wRow);
        imgFields.appendChild(preview);
        updatePreview();

        var updateImgMode = function () {
          var on = shape.useImage === true;
          imgFields.style.display = on ? '' : 'none';
          styleRow.style.display = on ? 'none' : '';
          lpWrap.style.display = on ? 'none' : '';
        };
        imgChk.addEventListener('change', function () {
          shape.useImage = imgChk.checked;
          if (shape.useImage && shape.imageWidth == null) {
            shape.imageWidth = 15;
            shape.imageUnit = shape.imageUnit || 'percent';
            wInput.value = 15;
          }
          self.save();
          updateImgMode();
        });

        var imgSection = document.createElement('div');
        imgSection.className = 'hma-image-section';
        imgSection.appendChild(imgRow);
        imgSection.appendChild(imgFields);
        li.insertBefore(imgSection, styleRow);
        updateImgMode();
      }

      self.listEl.appendChild(li);
    });
  };

  // ------------------------------------------------------- widget interface

  /**
   * Duplicate the task group this widget belongs to, inserting the copy
   * immediately below the source. Uses only the list's public API; the DOM
   * <li> is moved manually to stay in sync with the reordered model.
   */
  MapAnnotation.prototype.copyTask = function () {
    var self = this;
    var group = self.parent;
    var list = group && group.parent;
    if (!list || typeof list.addItem !== 'function') {
      return;
    }

    var srcIndex = -1;
    list.forEachChild(function (child, i) {
      if (child === group) {
        srcIndex = i;
      }
    });
    if (srcIndex < 0) {
      return;
    }

    var clone;
    try {
      clone = JSON.parse(JSON.stringify(group.params || {}));
    }
    catch (e) {
      return;
    }

    if (list.addItem(clone) === false) {
      return; // list at max length
    }

    var lastIndex = -1;
    list.forEachChild(function (child, i) {
      lastIndex = i;
    });

    // Move the new <li> to sit right after the source, then sync the model.
    var srcLi = self.$container[0].closest('.h5p-li');
    if (srcLi && srcLi.parentNode) {
      var siblings = srcLi.parentNode.children;
      var newLi = siblings[siblings.length - 1];
      if (newLi && newLi !== srcLi) {
        srcLi.parentNode.insertBefore(newLi, srcLi.nextSibling);
      }
    }
    if (lastIndex > srcIndex + 1) {
      list.moveItem(lastIndex, srcIndex + 1);
    }
  };

  /**
   * Render the coordinate editor for the currently selected object into the
   * dedicated coordinate window below the map. Empty hint when nothing is
   * selected. Coordinates are shown and edited in PERCENT as [[x,y],...].
   */
  MapAnnotation.prototype.renderCoordPanel = function () {
    var self = this;
    if (!self.coordPanel) {
      return;
    }
    self.coordPanel.innerHTML = '';
    self.coordInput = null;

    if (self.selected < 0 || !self.shapes[self.selected]) {
      var hint = document.createElement('div');
      hint.className = 'hma-coord-empty';
      hint.textContent = t('coordsEmpty');
      self.coordPanel.appendChild(hint);
      return;
    }

    var shape = self.shapes[self.selected];

    var name = document.createElement('div');
    name.className = 'hma-coord-name';
    name.textContent = shape.name || '';
    self.coordPanel.appendChild(name);

    var field = document.createElement('textarea');
    field.className = 'hma-coords';
    field.rows = 5;
    field.spellcheck = false;
    field.value = toPercentJSON(shape.points);
    field.title = t('coordsHint');
    field.addEventListener('input', function () {
      var parsed;
      try {
        parsed = parsePercentJSON(field.value);
      }
      catch (e) {
        field.classList.add('hma-coords-invalid');
        return;
      }
      var min = shape.type === 'polygon' ? 3 : (shape.type === 'line' ? 2 : 1);
      if (parsed.length < min) {
        field.classList.add('hma-coords-invalid');
        return;
      }
      field.classList.remove('hma-coords-invalid');
      shape.points = parsed;
      self.save();
      self.renderShapes();
    });
    self.coordPanel.appendChild(field);
    self.coordInput = field;

    var help = document.createElement('div');
    help.className = 'hma-coord-help';
    help.textContent = t('coordsLabel');
    self.coordPanel.appendChild(help);
  };

  /** After a canvas edit on the selected shape, refresh the coordinate field. */
  MapAnnotation.prototype.updateCoordField = function (index) {
    if (index !== this.selected || !this.coordInput) {
      return;
    }
    if (document.activeElement !== this.coordInput && this.shapes[index]) {
      this.coordInput.value = toPercentJSON(this.shapes[index].points);
      this.coordInput.classList.remove('hma-coords-invalid');
    }
  };

  MapAnnotation.prototype.validate = function () {
    this.setValue(this.field, serializeShapes(this.shapes));
    return true;
  };

  MapAnnotation.prototype.remove = function () {
    this.$container.remove();
  };

  H5PEditor.widgets.mapAnnotation = H5PEditor.MapAnnotation = MapAnnotation;

  /**
   * Alias of the core text widget. Used on l10n fields so that the group's
   * findSummary() (which matches widget names 'text'/'html') does not hijack
   * the group header with the first translation string — the header keeps
   * its semantics label instead. Behaviour is identical to a text field.
   */
  if (H5PEditor.Text !== undefined) {
    H5PEditor.widgets.hmaText = H5PEditor.Text;
  }
  else {
    // Core not parsed yet (very old cores load editor libs first) — defer.
    H5P.jQuery(function () {
      H5PEditor.widgets.hmaText = H5PEditor.Text;
    });
  }

})(H5P.jQuery);

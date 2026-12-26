// Small gaps in the engines of older boxes (Chromium 51 to 56). Syntax is handled by the es2015 build.
if (!String.prototype.padStart) {
  String.prototype.padStart = function (length, fill) {
    var s = String(this);
    fill = fill === undefined ? ' ' : String(fill);
    while (fill && s.length < length) s = fill.slice(0, length - s.length) + s;
    return s;
  };
}
if (!Object.values) Object.values = function (o) { return Object.keys(o).map(function (k) { return o[k]; }); };
if (!Object.entries) Object.entries = function (o) { return Object.keys(o).map(function (k) { return [k, o[k]]; }); };

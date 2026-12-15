// Minimal stand-in for the on-TV 'webos-service' module, used only by local tests.
// It records registered methods so tests can call them like the TV would.
'use strict';

function Service(id) {
  this.id = id;
  this.methods = {};
  this.activityManager = {
    create: function (name, cb) { cb({ name: name }); }
  };
  Service.last = this;
}

Service.prototype.register = function (name, handler, cancel) {
  this.methods[name] = { handler: handler, cancel: cancel };
};

// Test helper: call a method; returns all responses through onRespond.
Service.prototype.call = function (name, payload, opts, onRespond) {
  opts = opts || {};
  var message = {
    payload: payload || {},
    isSubscription: !!opts.subscribe,
    uniqueToken: 'tok-' + Math.random().toString(36).slice(2),
    respond: function (res) { onRespond(res); }
  };
  this.methods[name].handler(message);
  return message;
};

module.exports = Service;

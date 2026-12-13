'use strict';
const { monitorEventLoopDelay, performance } = require('node:perf_hooks');
const path = require('node:path');
const { source, Quota } = require('./security');
const { timingSafeEqual } = require('node:crypto');

function observe(app, io, rooms) {
  const stats = { messages:0, alerts:0, rejected:0, limited:0, reconnects:0, disconnects:0, invalid:0, errors:0 };
  const delay = monitorEventLoopDelay({resolution:20});
  delay.enable();
  let previous = {...stats}, cpu = process.cpuUsage(), time = performance.now();
  let duration = 0, completed = 0, sample = {};
  function record(start) {
    duration += performance.now() - start;
    completed++;
  }
  setInterval(() => {
    const now = performance.now(), seconds = (now-time)/1000;
    const usage = process.cpuUsage(cpu);
    sample = {
      cpuPercent: Math.round((usage.user + usage.system)/(seconds*10000)),
      memoryMiB: Math.round(process.memoryUsage().rss/1048576),
      eventLoopP99ms: Math.round(delay.percentile(99)/1e6),
      meanHandlerMs: completed ? +(duration/completed).toFixed(2) : 0,
      messagesPerSecond: +((stats.messages-previous.messages)/seconds).toFixed(2),
      rejectedLastMinute: stats.rejected-previous.rejected,
      limitedLastMinute: stats.limited-previous.limited
    };
    if (sample.eventLoopP99ms > 150 || sample.limitedLastMinute >= 30 ||
        stats.alerts > previous.alerts || stats.errors > previous.errors || sample.memoryMiB > 400 || sample.cpuPercent >= 90)
      console.warn(JSON.stringify({ event:'trio.security', alerts:stats.alerts-previous.alerts, ...sample, rooms:rooms.size, sockets:io.engine.clientsCount }));
    previous = {...stats};
    completed = duration = 0;
    time = now;
    cpu = process.cpuUsage();
    delay.reset();
  },60000).unref();

  const token = process.env.METRICS_TOKEN;
  if (token && token.length >= 32) {
    const access = new Quota(500);
    setInterval(() => access.prune(),60000).unref();
    for (const name of ['monitor.html','monitor.js']) {
      app.get('/internal/' + name, (_req,res) => {
        res.set('Cache-Control','no-store');
        res.sendFile(path.join(__dirname,name));
      });
    }
    const expected = Buffer.from('Bearer ' + token);
    app.get('/internal/metrics', (req,res) => {
      res.set('Cache-Control','no-store');
      if (!access.take(source(req),30,60000)) return res.sendStatus(429);
      const value = Buffer.from(req.get('authorization') || '');
      if (value.length !== expected.length || !timingSafeEqual(value,expected)) return res.sendStatus(404);
      let onlinePlayers = 0, onlineSpectators = 0;
      for (const room of rooms.values()) for (const m of room.members) {
        if (!m.online) continue;
        if (m.spectator) onlineSpectators++;
        else onlinePlayers++;
      }
      res.json({ onlinePlayers, onlineSpectators, uptimeSeconds:Math.floor(process.uptime()), rooms:rooms.size,
        sockets:io.engine.clientsCount, ...stats, ...sample });
    });
  }
  return { stats, record };
}
module.exports = { observe };

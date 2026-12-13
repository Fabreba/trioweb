'use strict';
const { monitorEventLoopDelay, performance } = require('node:perf_hooks');
const { timingSafeEqual } = require('node:crypto');

function observe(app, io, rooms) {
  const stats = { messages:0, rejected:0, limited:0, reconnects:0, disconnects:0, invalid:0, errors:0 };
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
        stats.errors > previous.errors || sample.memoryMiB > 400 || sample.cpuPercent >= 90)
      console.warn(JSON.stringify({ event:'trio.security', ...sample, rooms:rooms.size, sockets:io.engine.clientsCount }));
    previous = {...stats};
    completed = duration = 0;
    time = now;
    cpu = process.cpuUsage();
    delay.reset();
  },60000).unref();

  const token = process.env.METRICS_TOKEN;
  if (token && token.length >= 32) {
    const expected = Buffer.from('Bearer ' + token);
    app.get('/internal/metrics', (req,res) => {
      res.set('Cache-Control','no-store');
      const value = Buffer.from(req.get('authorization') || '');
      if (value.length !== expected.length || !timingSafeEqual(value,expected)) return res.sendStatus(404);
      res.json({ uptimeSeconds:Math.floor(process.uptime()), rooms:rooms.size,
        sockets:io.engine.clientsCount, ...stats, ...sample });
    });
  }
  return { stats, record };
}
module.exports = { observe };

const assert = require('node:assert/strict')
const fs = require('node:fs')
const {analyze} = require('../../.cache/analytics-replay/js/replay/engine.js')
const {defaults} = require('../../.cache/analytics-replay/js/replay/session.js')
const cases = JSON.parse(fs.readFileSync('.cache/analytics-replay/native-reference.json'))
const near = (actual, expected, name) => {
  if (expected === null) assert.equal(actual, null, name)
  else assert.ok(Math.abs(actual - expected) < 1e-5, name + ': ' + actual + ' vs ' + expected)
}
const expectedAlerts = {collision:'COLLISION_RISK',pedestrian:'PEDESTRIAN_ZONE_INTRUSION',forklift:'FORKLIFT_ZONE_INTRUSION',
  loading:'LOADING_ZONE_CONFLICT',overspeed:'FORKLIFT_OVERSPEED'}
for (const [index, entry] of cases.entries()) {
  const isSynthetic=entry.synthetic ?? true
  const source={id:entry.source,duration:entry.frames.at(-1).timestamp,synthetic:isSynthetic,file:'' ,config:entry.config}
  const analysis = analyze(entry.frames, defaults(source), entry.source, isSynthetic)
  analysis.frames.forEach((frame,i) => {
    const native = entry.native[i], label = entry.source + '/' + i
    assert.equal(frame.active_events, native.active_events, label)
    assert.equal(frame.calibration.valid, native.calibration.valid, label)
    near(frame.calibration.rms,native.calibration.rms,label + '/RMS')
    assert.equal(frame.pairs.length,native.pairs.length,label)
    assert.equal(frame.speed.length,native.speed.length,label)
    frame.pairs.forEach((pair,j) => {
      const expected=native.pairs[j]
      for (const key of ['risk','reason','unit','person','forklift']) assert.equal(pair[key],expected[key],label + '/' + key)
      for (const key of ['distance','cpa_distance','cpa_time','ttc']) {
        if (pair.risk!=='UNKNOWN' || key==='distance') near(pair[key],expected[key],label + '/' + key)
      }
    })
    frame.speed.forEach((reading,j) => {
      for (const key of ['line_id','track_id','direction','verified']) assert.equal(reading[key],native.speed[j][key],label + '/' + key)
      for (const key of ['kmh','start_time','end_time']) near(reading[key],native.speed[j][key],label + '/' + key)
    })
  })
  const openings=entry.events.filter(event=>event.state==='ACTIVE')
  assert.deepEqual(analysis.alerts.map(event=>event.type),openings.map(event=>event.type),entry.source)
  if (entry.source==='normal') assert.equal(analysis.alerts.length,0)
  if (expectedAlerts[entry.source]) assert.ok(analysis.alerts.some(event=>event.type===expectedAlerts[entry.source]),entry.source)
  analysis.alerts.forEach((event,i) => {
    const start=openings[i], finish=entry.events.find(item=>item.id===start.id && item.state==='CLEARED')
    near(event.start,start.start_time,entry.source + ' start')
    near(event.confirmed,start.timestamp,entry.source + ' confirmation')
    near(event.end,finish.end_time,entry.source + ' end')
    assert.deepEqual(event.tracks,start.track_ids,entry.source + ' tracks')
  })
  if (entry.source === 'collision') {
    const reduced=structuredClone(defaults(source))
    reduced.rules.COLLISION_RISK.enabled=false
    assert.ok(analyze(entry.frames,reduced,entry.source,true).alerts.every(event=>event.type!=='COLLISION_RISK'))
    reduced.rules.COLLISION_RISK.enabled=true
    reduced.collision.warning_time=.05
    reduced.collision.critical_time=.05
    assert.notDeepEqual(analyze(entry.frames,reduced,entry.source,true).frames.map(frame=>frame.pairs[0].risk),
      analysis.frames.map(frame=>frame.pairs[0].risk))
  }
  if (entry.source === 'overspeed') {
    const raised=structuredClone(defaults(source))
    raised.lines[0].limit=50
    const recomputed=analyze(entry.frames,raised,entry.source,true)
    assert.ok(recomputed.frames.some(frame=>frame.speed.length))
    assert.ok(recomputed.alerts.every(event=>event.type!=='FORKLIFT_OVERSPEED'))
  }
  console.log(entry.source + ': ' + analysis.frames.length + ' frames, ' + analysis.alerts.length + ' alerts match native C++')
}

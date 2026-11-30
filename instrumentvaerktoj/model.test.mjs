import assert from 'node:assert/strict';
import {parseNumber,resistance,temperature,signal,signalRanges,hydro,pressure,pressureUnits,deviation,ohm} from './model.mjs';
function near(actual,expected,tolerance=1e-8){assert.ok(Math.abs(actual-expected)<tolerance,actual+' vs '+expected);}
for(const [temp,ohms] of [[-200,18.52],[-100,60.26],[0,100],[100,138.51],[850,390.48]]) near(resistance(temp,100),ohms,0.0051);
for(const r0 of [100,1000]) for(const temp of [-200,-135.6,0,0.1,125,650,850]) near(temperature(resistance(temp,r0),r0),temp);
assert.equal(temperature(100,100),0); assert.ok(Number.isNaN(temperature(500,100)));
assert.ok(Number.isNaN(resistance(851,100)));
for(const range of Object.values(signalRanges)){
  for(const [low,high] of [[0,10],[10,-10]]) {
    const mid=(range[0]+range[1])/2;
    near(signal(mid,low,high,range,true).value,(low+high)/2);
    near(signal((low+high)/2,low,high,range,false).value,mid);
  }
}
assert.equal(signal(12,4,4,signalRanges['4–20 mA'],true),null);
near(signal(3.6,0,100,signalRanges['4–20 mA'],true).percent,-2.5);
near(hydro(5,1000,false),490.3325);near(hydro(490.3325,1000,true),5);
assert.ok(Number.isNaN(hydro(5,0,true)));
for(const a of Object.keys(pressureUnits)) for(const b of Object.keys(pressureUnits)) near(pressure(pressure(2,a,b),b,a),2);
assert.equal(deviation(10.1,10,0.1).within,true);assert.equal(deviation(10.11,10,0.1).within,false);near(deviation(9.8,10,1).error,-0.2);
for(const [a,b,mode] of [[24,1200,'ur'],[24,20,'ui'],[20,1200,'ir']]){const values=ohm(a,b,mode);near(values.watts,0.48);near(values.milliamps,20);near(values.voltage,24);near(values.resistance,1200);}
assert.equal(ohm(24,0,'ur'),null);
assert.equal(parseNumber('−2,35'),-2.35);assert.ok(Number.isNaN(parseNumber('')));assert.ok(Number.isNaN(parseNumber('2a')));
console.log('OK · RTD, signal, niveau, tryk, kalibrering og DC');

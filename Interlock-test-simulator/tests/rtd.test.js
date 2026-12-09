import assert from 'node:assert/strict';
import test from 'node:test';
import {calculateFromField,calculateFromProcess,generateSequence,advanceSimulation,validateInstrument} from '../core.js';
import {parseProject} from '../project.js';

for (const [type,factor] of [['pt100',1],['pt1000',10]]) {
  const instrument={tag:'TT-101', signalType:type, unit:'°C', processMin:-200, processMax:850, normalMin:null, normalMax:null};
  test(type+' temperature, resistance, percentage and domain',()=>{
    for(const [temp,ohms] of [[-200,18.52008],[-100,60.25584],[0,100],[100,138.5055],[850,390.481125]]){
      const calc=calculateFromProcess(temp,instrument);
      assert.ok(Math.abs(calc.signal-ohms*factor)<0.00006*factor);
      assert.ok(!Object.hasOwn(calc, 'raw'));
      assert.ok(Math.abs(calculateFromField('signal',calc.signal,instrument).process-temp)<1e-9);
      assert.ok(Math.abs(calculateFromField('percent',calc.percent,instrument).process-temp)<1e-9);
    }
    for(const [field,value] of [['process',851],['process',-201],['signal',0],['signal',10000],['raw',100]]) assert.ok(Number.isNaN(calculateFromField(field,value,instrument).process));
    assert.ok(validateInstrument({...instrument,processMin:-201}));assert.ok(validateInstrument({...instrument,processMax:851}));
  });
  for(const direction of ['rising','falling']){
    test(type+' '+direction+' sequence, live delay/reset and report snapshot round trip',()=>{
      const rising=direction==='rising';
      const lock={tag:'TS-101',direction,level:rising?'HH':'LL',tripValue:rising?100:-50,resetValue:rising?90:-45,delaySeconds:1,resetMode:'manual',testDelta:0.1};
      const points=generateSequence(instrument,lock,0.1);
      const trip=points.find(p=>p.label==='På tripgrænsen');
      assert.equal(trip.processValue,lock.tripValue);
      const live=calculateFromField('signal',trip.signalValue,instrument).process;
      let sim=advanceSimulation(null,live,instrument,lock,{now:0});
      assert.equal(sim.phase,'pending');
      sim=advanceSimulation(sim,live,instrument,lock,{now:1000});
      assert.equal(sim.phase,'tripped');
      const reset=points.find(p=>p.label==='På resetgrænsen');
      const resetTemp=calculateFromField('signal',reset.signalValue,instrument).process;
      sim=advanceSimulation(sim,resetTemp,instrument,lock,{now:1001});
      assert.equal(sim.phase,'ready-to-reset');
      assert.equal(advanceSimulation(sim,resetTemp,instrument,lock,{now:1002,requestReset:true}).phase,'normal');
      const report={instrument:{...instrument,signalType:type==='pt100'?'pt1000':'pt100'},instrumentSnapshot:instrument,
        interlock:lock,interlockSnapshot:lock,points};
      const restored=parseProject(JSON.stringify(report));
      assert.equal(restored.instrumentSnapshot.signalType,type);
      assert.deepEqual(restored.points,points);
      assert.ok(restored.points.every(p=>!Object.hasOwn(p, 'rawValue') &&
        p.signalValue===calculateFromProcess(p.processValue,instrument).signal));
      const mismatch={...report,instrumentSnapshot:report.instrument};
      assert.throws(()=>parseProject(JSON.stringify(mismatch)),TypeError);
    });
  }
}

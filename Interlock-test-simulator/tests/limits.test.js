import test from 'node:test';
import assert from 'node:assert/strict';
import {
  actionExpectationsForPoint, advanceLimits, buildSequence, configuredMeasurementsFor, rulesFor, usesLimitPlan, validatePlan
} from '../limits.js';
import {calculateFromProcess, generateSequence, newDigitalSettings} from '../core.js';
import {parseProject} from '../project.js';

const sensor = {tag:'TT-101',signalType:'pt100',unit:'°C',processMin:-100,processMax:150};
function limit(level,kind,tripValue,resetValue,delaySeconds=0,resetMode='automatic'){
  return {level,kind,tripValue,resetValue,delaySeconds,resetMode,tag:'T'+level,expectedActions:'',direction:level.includes('H')?'rising':'falling'};
}
const high=limit('H','alarm',80,75);
const low=limit('L','alarm',0,5,1);
const lowLow=limit('LL','trip',-20,-15,3,'manual');
const lock={...limit('HH','trip',100,90,2,'manual'),testDelta:1,extraLimits:[high]};
const point=(points,level,label)=>points.find(p=>p.focusLevel===level && p.label===label);

test('H alarm stays active through HH trip delay, release and manual reset',()=>{
  const points=buildSequence(sensor,lock);
  assert.equal(points[0].label, 'Før aktivering');
  assert.deepEqual(points[0].levelStates,{HH:'normal',H:'normal'});
  assert.deepEqual(point(points,'H','På aktiveringsgrænsen').levelStates,{HH:'normal',H:'tripped'});
  const pending=point(points,'HH','På aktiveringsgrænsen');
  assert.deepEqual(pending.levelStates,{HH:'pending',H:'tripped'});
  const trip=point(points,'HH','Efter forsinkelse');
  assert.equal(trip.holdSeconds,2);
  assert.deepEqual(trip.activated,['HH']);
  assert.deepEqual(trip.levelStates,{HH:'tripped',H:'tripped'});
  assert.deepEqual(point(points,'HH','På resetgrænsen').levelStates,{HH:'ready-to-reset',H:'tripped'});
  assert.deepEqual(point(points,'HH','Manuel reset').levelStates,{HH:'normal',H:'tripped'});
  assert.deepEqual(point(points,'H','På resetgrænsen').levelStates,{HH:'normal',H:'normal'});
  assert.ok(points.every(p=>p.signalValue===calculateFromProcess(p.processValue,sensor).signal));
  assert.ok(points.every(point => !Object.hasOwn(point, 'rawValue')));
});

test('four limits, cold Pt1000 and separate delays in both excursions',()=>{
  const i={...sensor,signalType:'pt1000'}, cfg={...lock,extraLimits:[high,low,lowLow]};
  const p=buildSequence(i,cfg);
  const cold=point(p,'LL','Efter forsinkelse');
  assert.deepEqual(cold.levelStates,{HH:'normal',H:'normal',L:'tripped',LL:'tripped'});
  assert.ok(Math.abs(cold.signalValue-921.599)<0.1);
  assert.ok(p.indexOf(point(p,'H','På resetgrænsen'))<p.indexOf(point(p,'L','På aktiveringsgrænsen')));
  assert.ok(Object.values(p.at(-1).levelStates).every(v=>v==='normal'));
  const roundTrip=parseProject(JSON.stringify({instrument:i,interlock:cfg,instrumentSnapshot:i,interlockSnapshot:structuredClone(cfg),
    points:p.map((x,n)=>n===0?{...x,observedDelay:1.9,observedProcess:20,observedSignal:1077}:x)}));
  assert.equal(roundTrip.interlockSnapshot.extraLimits.length,3);
  assert.deepEqual(roundTrip.points.find(x=>x.id===cold.id).levelStates,cold.levelStates);
  assert.equal(roundTrip.points[0].observedDelay,1.9);
});

test('each channel owns its own pending timer and latched manual reset',()=>{
  const rules=[{...high,delaySeconds:2,resetMode:'manual'},{...lock,delaySeconds:4}];
  let s=advanceLimits({},81,sensor,rules,0);
  s=advanceLimits(s,101,sensor,rules,1000);
  s=advanceLimits(s,102,sensor,rules,2500);
  assert.equal(s.H.phase,'tripped');assert.equal(s.HH.phase,'pending');
  s=advanceLimits(s,105,sensor,rules,5000);
  assert.equal(s.HH.phase,'tripped');
  s=advanceLimits(s,70,sensor,rules,6000,'HH');
  assert.equal(s.HH.phase,'normal');assert.equal(s.H.phase,'ready-to-reset');
});

test('coincident releases and very close activation limits are traced in physical order',()=>{
  const close={...lock,extraLimits:[{...high,tripValue:99.9,resetValue:90}]};
  const p=buildSequence(sensor,close);
  assert.ok(point(p,'H','Efter aktivering').processValue<point(p,'HH','Før aktivering').processValue);
  const joint=p.find(x=>x.label==='På resetgrænsen');
  assert.deepEqual(joint.levelStates,{HH:'ready-to-reset',H:'normal'});
});

test('invalid ordering and missing common healthy range are rejected',()=>{
  assert.ok(validatePlan(sensor,{...lock,extraLimits:[{...high,tripValue:105}]}));
  assert.ok(validatePlan(sensor,{...lock,extraLimits:[{...high,level:'HH'}]}));
  assert.ok(validatePlan(sensor,{...lock,extraLimits:[{...high,direction:'falling'}]}));
  assert.match(validatePlan(sensor,{...lock,extraLimits:[high,{...low,resetValue:82}]}), /fælles område/);
});

test('unchecked resets are omitted and the next excursion has independent inactive-state preparation', () => {
  const cfg = { ...lock, resetValue: null, includeReset: false, extraLimits: [high, { ...low, resetValue: null, includeReset: false }] };
  const points = buildSequence(sensor, cfg);
  assert.ok(!points.some(p => p.label.includes('reset') && ['HH', 'L'].includes(p.focusLevel)));
  const highReset = point(points, 'H', 'På resetgrænsen');
  assert.deepEqual(highReset.levelStates, { H: 'normal', L: 'normal' });
  const lowStart = point(points, 'L', 'Før aktivering');
  assert.deepEqual(lowStart.prepareInactiveLevels, ['HH']);
  assert.ok(lowStart.prepareProcessValue > low.tripValue && lowStart.prepareProcessValue < high.tripValue);
  assert.deepEqual(lowStart.levelStates, { HH: 'normal', H: 'normal', L: 'normal' });
  assert.equal(points.at(-1).label, 'Efter aktivering');
  const parsed = parseProject(JSON.stringify({ instrument: sensor, interlock: cfg, points }));
  assert.deepEqual(parsed.points, points);
});

test('combined HH trip and H alarm generate without either reset threshold', () => {
  const cfg = { ...lock, resetValue: null, includeReset: false, extraLimits: [
    { ...high, resetValue: null, includeReset: false }
  ] };
  assert.equal(validatePlan(sensor, cfg), null);
  const points = buildSequence(sensor, cfg);
  assert.deepEqual(points.map(p => [p.focusLevel, p.label]), [
    ['H', 'Før aktivering'], ['H', 'På aktiveringsgrænsen'], ['H', 'Efter aktivering'],
    ['HH', 'Før aktivering'], ['HH', 'På aktiveringsgrænsen'], ['HH', 'Efter forsinkelse'],
    ['HH', 'Efter aktivering']
  ]);
  assert.deepEqual(points.at(-1).levelStates, { HH: 'tripped', H: 'tripped' });
});

test('unchecked configured thresholds do not restrict the common range for selected reset tests', () => {
  const cfg = { ...lock, resetValue: -10, includeReset: false, extraLimits: [high, low] };
  assert.equal(validatePlan(sensor, cfg), null);
  const next = point(buildSequence(sensor, cfg), 'L', 'Før aktivering');
  assert.deepEqual(next.prepareInactiveLevels, ['HH']);
  assert.ok(next.prepareProcessValue >= low.resetValue && next.prepareProcessValue <= high.resetValue);
});

test('legacy trip sequences retain their existing steps, and a single alarm is selectable',()=>{
  const primary={...lock};delete primary.extraLimits;
  assert.deepEqual(buildSequence(sensor,primary).map(p=>p.label),generateSequence(sensor,primary,1).map(p=>p.label));
  assert.equal(rulesFor({...sensor,signalType:'digital-no'},lock).length,1);
  const alarm={...high,testDelta:1};
  assert.equal(point(buildSequence(sensor,alarm),'H','På aktiveringsgrænsen').levelStates.H,'tripped');
});

test('a measurement-only RTD profile uses measurement values without trip or reset settings', () => {
  const cfg = { kind: 'measurement', measurementValue: 0, direction: '', testDelta: null,
    measurementPoints: [{ id: 'warm', processValue: 100 }, { id: 'cold', processValue: -100 }] };
  assert.deepEqual(rulesFor(sensor, cfg), []);
  assert.equal(usesLimitPlan(sensor, cfg), false);
  assert.equal(validatePlan(sensor, cfg), null);
  const points = buildSequence(sensor, cfg);
  assert.deepEqual(points.map(p => [p.id, p.measurementId, p.order, p.processValue]), [
    ['measurement-primary', 'primary', 1, 0], ['measurement-warm', 'warm', 2, 100],
    ['measurement-cold', 'cold', 3, -100]
  ]);
  assert.equal(points[0].signalValue, 100);
  assert.ok(Math.abs(points[1].signalValue - 138.5055) < 0.000001);
  assert.ok(points.every(p => p.valueCheck && p.expectedResult === '' && !p.levelStates));
  assert.ok(points.every(p => !actionExpectationsForPoint(p, sensor, cfg).length));
  assert.equal(validatePlan(sensor, { ...cfg, measurementValue: null }), 'Indtast en måleværdi');
  assert.throws(() => buildSequence(sensor, { ...cfg, measurementValue: NaN }), /Indtast en måleværdi/);
  assert.match(validatePlan(sensor, { ...cfg, measurementValue: 151 }), /måleområdet/);
  assert.match(validatePlan(sensor, { ...cfg, measurementPoints: [{ id: 'outside', processValue: -101 }] }), /måleområdet/);
});

test('configured measurements follow normal analog trip and alarm checks in configuration order', () => {
  const analog = { signalType: '4-20mA', processMin: 0, processMax: 10, unit: 'bar' };
  const trip = { ...limit('HH', 'trip', 9, 8.5), testDelta: 1 };
  const measurements = [{ id: 'mid', processValue: 5 }, { id: 'max', processValue: 10 }];
  const tripPlan = buildSequence(analog, { ...trip, measurementPoints: measurements });
  const regularTrip = buildSequence(analog, trip);
  assert.deepEqual(tripPlan.slice(0, -2).map(p => p.label), regularTrip.map(p => p.label));
  assert.deepEqual(tripPlan.slice(-2).map(p => [p.measurementId, p.signalValue]), [['mid', 12], ['max', 20]]);

  const alarm = limit('H', 'alarm', 7, 6.5);
  const cfg = { kind: 'measurement', measurementValue: 4, level: 'H', extraLimits: [alarm], measurementPoints: measurements };
  assert.deepEqual(rulesFor(analog, cfg), [alarm]);
  assert.equal(usesLimitPlan(analog, cfg), true);
  const alarmPlan = buildSequence(analog, cfg);
  const alarmPoint = point(alarmPlan, 'H', 'På aktiveringsgrænsen');
  assert.deepEqual(alarmPoint.activated, ['H']);
  assert.deepEqual(alarmPlan.slice(-3).map(p => p.measurementId), ['primary', 'mid', 'max']);
  assert.ok(alarmPlan.every((p, index) => p.order === index + 1 && Number.isFinite(p.processValue)));
});

test('digital planning ignores dormant analog measurements', () => {
  const digital = { signalType: 'digital' };
  const cfg = { kind: 'measurement', measurementValue: null, digitalSettings: newDigitalSettings(digital),
    measurementPoints: [{ id: 'draft', processValue: null }] };
  assert.deepEqual(configuredMeasurementsFor(digital, cfg), []);
  assert.deepEqual(rulesFor(digital, cfg), [cfg]);
  assert.equal(validatePlan(digital, cfg), null);
  assert.deepEqual(buildSequence(digital, cfg).map(p => [p.digitalStep, p.measurementId]), [['trigger', undefined]]);
});

test('a single analog sequence attaches output actions only to the actual trip', () => {
  const text = 'Luk ventil XV-101\nKontrollér lukket tilbagemelding';
  for (const [delaySeconds, label] of [[0, 'På tripgrænsen'], [2, 'Trip efter forsinkelse']]) {
    const cfg = { ...lock, extraLimits: [], delaySeconds, expectedActions: text };
    const points = buildSequence(sensor, cfg);
    const activation = points.find(p => p.label === label);
    const expectations = p => actionExpectationsForPoint(p, sensor, cfg);
    assert.deepEqual(expectations(Object.freeze(activation)), [{ level: null, text }]);
    assert.ok(points.filter(p => p !== activation).every(p => expectations(p).length === 0));
    assert.deepEqual(expectations({ ...activation, expectedEdited: true, expectedResult: '' }), [{ level: null, text: '' }]);
    assert.deepEqual(expectations({ ...activation, expectedResult: '' }), [{ level: null, text: '' }]);
    assert.deepEqual(expectations({ ...activation, expectedResult: 'Ældre manuel redigering' }), [{ level: null, text: '' }]);
    assert.deepEqual(expectations({ ...activation, id: 'custom-1' }), []);
    assert.deepEqual(expectations({ ...activation, valueCheck: true }), []);
  }
});

test('digital triggers identify the output without duplicating their stored expected action', () => {
  const digital = { signalType: 'digital-nc' };
  const expectedActions = 'Luk ventil XV-101';
  const cfg = { ...lock, expectedActions, digitalSettings: {
    ...newDigitalSettings(digital), checkOpposite: true, includeDelay: true, delaySeconds: 2, includeReset: true
  } };
  const points = buildSequence(digital, cfg);
  const trigger = points.find(p => p.digitalStep === 'trigger');
  assert.equal(trigger.expectedResult, expectedActions);
  assert.deepEqual(actionExpectationsForPoint(trigger, digital, cfg), [{ level: null, text: '' }]);
  assert.ok(points.filter(p => p !== trigger).every(p => !actionExpectationsForPoint(p, digital, cfg).length));

  const legacy = { ...lock, expectedActions };
  const pending = { id: 'tp-100-0', label: 'Skift til triptilstand', expectedResult: 'Forsinkelse aktiv — intet trip endnu' };
  const tripped = { id: 'tp-100-1', label: 'Trip efter forsinkelse', holdSeconds: 2, expectedResult: 'HH trip forventet' };
  assert.deepEqual(actionExpectationsForPoint(pending, digital, legacy), []);
  assert.deepEqual(actionExpectationsForPoint(tripped, digital, legacy), [{ level: null, text: expectedActions }]);
});

test('multi-limit points attach actions for each newly activated level and retain saved edits', () => {
  const cfg = { ...lock, expectedActions: 'Luk ventil', extraLimits: [{ ...high, expectedActions: 'Vis alarm' }] };
  const points = buildSequence(sensor, cfg);
  const expectations = p => actionExpectationsForPoint(p, sensor, cfg);
  assert.deepEqual(expectations(point(points, 'H', 'På aktiveringsgrænsen')), [{ level: 'H', text: 'Vis alarm' }]);
  assert.deepEqual(expectations(point(points, 'HH', 'På aktiveringsgrænsen')), []);
  assert.deepEqual(expectations(point(points, 'HH', 'Efter forsinkelse')), [{ level: 'HH', text: 'Luk ventil' }]);
  assert.deepEqual(expectations(point(points, 'HH', 'Efter aktivering')), []);
  assert.deepEqual(expectations(point(points, 'HH', 'På resetgrænsen')), []);
  const coincident = { ...point(points, 'HH', 'Efter forsinkelse'), activated: ['HH', 'H'] };
  assert.deepEqual(expectations(coincident), [{ level: 'HH', text: 'Luk ventil' }, { level: 'H', text: 'Vis alarm' }]);
  assert.deepEqual(expectations({ ...coincident, expectedResult: 'Manuelt resultat' }), [
    { level: 'HH', text: '' }, { level: 'H', text: '' }
  ]);
});

test('functional checks preserve their placement and never masquerade as nominal RTD values',()=>{
  const points=buildSequence(sensor,lock);
  const fault={id:'custom-fault',order:2,label:'Ledningsbrud',checkType:'openCircuit',expectedResult:'Diagnostikalarm',
    processValue:null,signalValue:null,status:'passed',observedResult:'Registreret'};
  points.splice(1,0,fault);
  points.forEach((p,n)=>{p.order=n+1});
  const project={instrument:sensor,interlock:lock,points};
  const parsed=parseProject(JSON.stringify(project));
  assert.equal(parsed.points[1].checkType,'openCircuit');
  assert.equal(parsed.points[1].processValue,null);
  assert.equal(parsed.points[2].order,3);
  assert.throws(()=>parseProject(JSON.stringify({...project,points:[{...fault,processValue:0}]})));
  assert.throws(()=>parseProject(JSON.stringify({...project,points:[{...fault,checkType:'unknown'}]})));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateSolarPosition,kelvinToLinearRgb} from '../solar-position.v1.js';

test('March 2026 resort sun position uses site coordinates and UTC+3 civil time',()=>{
 const p=calculateSolarPosition({year:2026,month:3,day:15,hour:15.75,latitude:60.52372,longitude:29.80154,timeZoneOffsetHours:3});
 assert.ok(Math.abs(p.azimuthDegrees-222.04196)<0.12);
 assert.ok(Math.abs(p.elevationDegrees-20.64441)<0.12);
});

test('same local clock hour has a substantially different seasonal sun elevation',()=>{
 const base={year:2026,day:15,hour:12,latitude:60.52372,longitude:29.80154,timeZoneOffsetHours:3};
 const winter=calculateSolarPosition({...base,month:12});
 const summer=calculateSolarPosition({...base,month:6});
 assert.ok(summer.elevationDegrees>winter.elevationDegrees+35);
});

test('5600K conversion returns valid linear RGB',()=>{
 const rgb=kelvinToLinearRgb(5600);
 assert.equal(rgb.length,3);
 assert.ok(rgb.every(v=>Number.isFinite(v)&&v>=0&&v<=1));
 assert.ok(rgb[0]>rgb[1]&&rgb[1]>rgb[2]);
});

test('out-of-range dates are rejected',()=>{
 assert.throws(()=>calculateSolarPosition({year:2026,month:13,day:15,hour:12,latitude:60.52372,longitude:29.80154,timeZoneOffsetHours:3}),RangeError);
});

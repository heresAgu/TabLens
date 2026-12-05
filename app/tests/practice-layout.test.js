import test from 'node:test';
import assert from 'node:assert/strict';
import {notationExtents,packMeasureRows,spreadPositions} from '../web/next/practice-layout.js';
import {eventXPositions} from '../web/tab.js';

test('practice measures keep their order and content weights without overrunning a row',()=>{
  const widths=[620,230,540,210,210,330],copy=[...widths];
  for(const available of [1360,900,481.75,240]){
    const plan=packMeasureRows(widths,available);
    assert.equal(plan.length,widths.length);assert.deepEqual(widths,copy);
    const sums=new Map();
    for(const [i,item]of plan.entries()){
      assert.ok(item.width>0&&item.width<=available);
      if(i)assert.ok(item.row>=plan[i-1].row);
      sums.set(item.row,(sums.get(item.row)||0)+item.width);
    }
    assert.ok([...sums.values()].every(sum=>sum<=Math.floor(available)+.001));
  }
  const plan=packMeasureRows(widths,1360);
  assert.ok(plan[0].width>plan[1].width*2);
  assert.equal(plan[2].row,1,'move a whole dense measure onto the next line');
});

test('an oversized measure owns its line and a short final line stays compact',()=>{
  const plan=packMeasureRows([1800,210],800);
  assert.deepEqual(plan[0],{row:0,width:800});
  assert.equal(plan[1].row,1);assert.ok(plan[1].width<250);
  assert.deepEqual(packMeasureRows([],800),[]);
});

test('spreading a line adds space without scaling glyphs or compressing neighboring positions',()=>{
  const positions=[48,90,160,221],copy=[...positions],stretched=spreadPositions(positions,120);
  assert.deepEqual(positions,copy);assert.equal(stretched[0],48);assert.equal(stretched.at(-1),341);
  for(let i=1;i<positions.length;i++)assert.ok(stretched[i]-stretched[i-1]>=positions[i]-positions[i-1]);
  assert.deepEqual(spreadPositions([48],500),[48]);
});

test('two-digit, tied, grace and bend marks reserve room between adjacent events',()=>{
  const events=[
    {notes:[{fret:18,bend:{semitones:2,reachRatio:.25,release:true}}]},
    {notes:[{fret:18,tieFromNoteId:'a',vibrato:{depth:28,rate:5,delay:.2}}]},
    {notes:[{fret:12,graceBefore:{fret:10},technique:{type:'slide'}}]},
    {notes:[{fret:13}]}
  ];
  const copy=structuredClone(events),ink=events.map(notationExtents),xs=eventXPositions(events,undefined,24,48,ink);
  for(let i=1;i<events.length;i++)assert.ok(xs[i]-ink[i].left>=xs[i-1]+ink[i-1].right+7-.001);
  assert.ok(ink[0].right>50);assert.ok(ink[1].right>30);assert.ok(ink[2].left>=38);
  assert.deepEqual(events,copy);
});

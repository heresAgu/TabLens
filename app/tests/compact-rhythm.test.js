import test from 'node:test';
import assert from 'node:assert/strict';
import {drawTabRhythms} from '../web/next/compact-rhythm.js';
const el=(tag,attrs={},text)=>({tag,attrs,text,children:[],append(...nodes){this.children.push(...nodes);}});
const render=events=>{const root=el('g');drawTabRhythms(root,{events},[4,4],i=>i*30,el,true);return root;};
const flatten=node=>[node,...node.children.flatMap(flatten)];
const event=(duration,kind='notes',id='e')=>({id,duration,kind,notes:kind==='rest'?[]:[{string:1,fret:3}]});
const match=(root,cls)=>flatten(root).filter(n=>n.attrs.class?.split(' ').includes(cls));

test('compact TAB keeps whole, half and quarter durations distinct without full noteheads',()=>{
  const root=render(['1','1/2','1/4'].map((d,i)=>event(d,'notes','e'+i)));
  assert.equal(match(root,'tab-rhythm-open').length,1);
  const stems=match(root,'tab-rhythm-stem');assert.equal(stems.length,2);
  assert.ok(stems.find(n=>n.attrs['data-stem-kind']==='half').attrs.y1>stems.find(n=>n.attrs['data-stem-kind']==='quarter').attrs.y1);
  assert.equal(flatten(root).filter(n=>n.tag==='ellipse').length,1);
});
test('compact beams retain beat grouping and every rhythm remains clickable in a 24px strip',()=>{
  const events=['1/8','1/8','1/16','1/16','1/8'].map((d,i)=>event(d,'notes','e'+i)),copy=structuredClone(events),root=render(events);
  assert.equal(match(root,'tab-rhythm-beam').length,3);
  assert.equal(match(root,'tab-rhythm-flag').length,0);
  assert.equal(match(root,'rhythm-hit').length,events.length);
  assert.ok(match(root,'rhythm-hit').every(n=>n.attrs.y===0&&n.attrs.height===24));
  assert.deepEqual(events,copy);
});
test('rests, dots, triplets and unknown rhythm keep their meanings in compact notation',()=>{
  const root=render([event('1/16','rest','rest'),event('3/8','notes','dot'),event('1/12','notes','triplet'),event(null,'notes','unknown'),event('5/16','notes','fraction')]);
  assert.equal(match(root,'rest-symbol').length,1);
  assert.equal(match(root,'tab-rhythm-tuplet')[0].text,'3');
  assert.deepEqual(match(root,'tab-rhythm-unknown').map(n=>n.text),['?','5/16']);
  assert.ok(match(root,'tab-rhythm-filled').some(n=>n.tag==='circle'&&n.attrs.r===1.4));
  assert.equal(match(root,'tab-rhythm-beam').length,0);
});

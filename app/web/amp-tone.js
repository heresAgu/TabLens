// Generic digital tone controls, not a circuit-identical branded tone stack.
// Native amps put B/M/T between gain stages and presence after distortion;
// fixed captures use post-capture EQ because their internal knobs are frozen.
import {ampTone} from './amp-settings.js';

const bands={bass:['lowshelf',180,.707,.16],middle:['peaking',750,.75,.16],
  treble:['highshelf',2200,.707,.16],presence:['highshelf',3800,.707,.08]};
const meters=new WeakMap();
// Fixed EQ-dependent headroom, not a compressor or per-note normalization.
// Allow ordinary boosts; reserve output space only for large combined boosts.
export function toneHeadroom(context,value){
  const tone=ampTone({tone:value}),key=JSON.stringify(tone);
  if(!meters.has(context)){
    const frequencies=Float32Array.from({length:192},(_,i)=>30*(Math.min(20000,context.sampleRate*.45)/30)**(i/191));
    const filters=Object.fromEntries(Object.entries(bands).map(([name,[type,hz,q]])=>{
      const node=context.createBiquadFilter();node.type=type;node.frequency.value=hz;node.Q.value=q;return [name,node];
    }));
    meters.set(context,{filters,frequencies,magnitude:new Float32Array(192),phase:new Float32Array(192)});
  }
  const meter=meters.get(context);if(meter.key===key)return meter.gain;
  const product=new Float32Array(192).fill(1);
  for(const [name,node]of Object.entries(meter.filters)){
    node.gain.value=(tone[name]-50)*bands[name][3];node.getFrequencyResponse(meter.frequencies,meter.magnitude,meter.phase);
    for(let i=0;i<product.length;i++)product[i]*=meter.magnitude[i];
  }
  meter.key=key;meter.gain=10**(-Math.max(0,20*Math.log10(Math.max(...product))-3)/20);return meter.gain;
}
export function createToneSection(context,fields=['bass','middle','treble']) {
  const input=context.createGain(),filters={};let output=input;
  for(const name of fields){
    const [type,hz,q]=bands[name],node=context.createBiquadFilter();
    node.type=type;node.frequency.value=hz;node.Q.value=q;node.gain.value=0;
    output.connect(node);output=node;filters[name]=node;
  }
  return {input,output,set(value,smooth=.018){
    const tone=ampTone({tone:value}),now=context.currentTime;
    for(const [name,node]of Object.entries(filters)){
      const target=(tone[name]-50)*bands[name][3];node.gain.cancelAndHoldAtTime(now);
      if(smooth>0)node.gain.setTargetAtTime(target,now,smooth);else node.gain.setValueAtTime(target,now);
    }
  },disconnect(){input.disconnect();for(const node of Object.values(filters))node.disconnect()}};
}

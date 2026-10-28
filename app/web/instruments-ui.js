import {createGuitarInstrument} from './guitar.js';
import {pluck} from './playback.js';
import {INSTRUMENTS, validateBank} from './instrument-bank.js';
import {createElectricInstrument,DIRECT_PROFILE,ELECTRIC_SOURCES,electricAssets} from './electric.js';
import {neuralPackAvailable} from './neural-amp.js';

export function setupInstruments({player, select, status, defaultSelect, onChange}) {
  const available = new Set(['synth']), instances = new Map([['synth', pluck]]);
  const electricSources=new Set(['electric-direct']);
  let active = null, ready = false, ampReady=false,neuralReady=false,modernReady=false;
  const sound = id => {
    const report=message=>{
      if (active === id) status.textContent = id==='electric'&&!ampReady&&message.includes('已就绪')
        ? message+'（音箱效果未安装，暂用清音）':message;
    };
    if (!instances.has(id)) instances.set(id,id==='electric'&&ampReady ? createElectricInstrument(report,{neuralAvailable:neuralReady,
      sourceAvailable:source=>electricSources.has(source),onSourceReady:()=>player.refreshInstrumentPlan?.()}) :
      createGuitarInstrument(report, {...INSTRUMENTS[id], id}));
    return instances.get(id);
  };
  function sync(score) {
    if (!ready) return;
    const requested = score?.instrument ?? 'guitar';
    const actual = available.has(requested) ? requested : available.has('guitar') ? 'guitar' : 'synth';
    const changed = actual !== active;
    if (changed) {player.stop(); active = actual; player.instrument = sound(actual);}
    if(actual==='electric'&&ampReady)sound(actual).setAmp(score?.electricAmp);
    select.value = actual;
    if (actual !== requested) status.textContent = `${INSTRUMENTS[requested].name}未安装，暂用${INSTRUMENTS[actual].name}`;
    else if (changed) status.textContent = actual==='electric'&&!ampReady ? '音箱效果未安装，暂用电吉他清音；安装音源后刷新即可启用' :
      actual === 'synth' ? '基础合成拨弦' : `${INSTRUMENTS[actual].name} · 首次按需加载音符`;
  }
  select.addEventListener('change', () => {
    if (available.has(select.value)) onChange(select.value);
  });
  async function initialize() {
    await Promise.all([Promise.all(Object.entries(ELECTRIC_SOURCES).filter(([id])=>id!=='electric-direct').map(async([id,profile])=>{
      try{const response=await fetch(profile.manifestUrl);if(response.ok){validateBank(await response.json(),id);electricSources.add(id);}}catch{}
    })),neuralPackAvailable().then(available=>{neuralReady=available}),Promise.all(Object.entries(INSTRUMENTS).filter(([,profile]) => profile.manifestUrl)
      .map(async ([id,profile]) => {
        try {
          const response = await fetch(profile.manifestUrl);
          if (!response.ok) return;
          const manifest = await response.json();
          if (profile.layered) validateBank(manifest, id);
          else if (!Array.isArray(manifest.samples) || !manifest.samples.length) return;
          available.add(id);
        } catch { /* Missing optional banks leave the built-in sounds usable. */ }
      })),(async()=>{
        try {
          const response=await fetch(DIRECT_PROFILE.manifestUrl);
          if(!response.ok)return;
          validateBank(await response.json(),DIRECT_PROFILE.id);modernReady=!!(await electricAssets()).modern;
          ampReady=true;available.add('electric');
        }catch{ /* The installed legacy electric clean remains a useful fallback. */ }
      })()]);
    for (const picker of [select, defaultSelect].filter(Boolean)) for (const option of picker.options) {
      option.disabled = !available.has(option.value);
      option.textContent = INSTRUMENTS[option.value].name + (option.disabled ? '（未安装）' : '');
    }
    ready = true;
    sync(null);
  }
  return {initialize,sync,canUseAmp:()=>active==='electric'&&ampReady,canUseNeuralAmp:()=>neuralReady&&ampReady,canUseModernCabinet:()=>modernReady,
    canUseElectric:()=>available.has('electric')&&ampReady,
    ampSourceStatus:()=>instances.get('electric')?.sourceStatus?.()??'',
    canUseAmpSource:id=>electricSources.has(id),ampPeak:()=>instances.get('electric')?.peak?.()??0,
    previewAmp:value=>{if(active==='electric'&&ampReady)sound(active).setAmp(value);}};
}

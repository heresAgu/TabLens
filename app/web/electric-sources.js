// Stable IDs are saved in songs and tone presets; keep electric-tele for old F tones.
export const ELECTRIC_MODELS=Object.freeze({fsbs:'原版 FSBS',telecaster:'Telecaster',lespaul:'Les Paul'});
export const PICKUP_NAMES=Object.freeze({neck:'琴颈',bridge:'琴桥'});
const source=(name,model,pickup,outputGain)=>Object.freeze({name,model,pickup,outputGain});
export const ELECTRIC_SOURCE_INFO=Object.freeze({
  'electric-direct':source('原版 · FSBS Direct','fsbs','bridge',1),
  'electric-tele':source('Telecaster · 琴颈','telecaster','neck',5.370688420620883),
  'electric-tele-bridge':source('Telecaster · 琴桥','telecaster','bridge',6.571660177220713),
  'electric-lespaul-neck':source('Les Paul · 琴颈','lespaul','neck',4.818131897261774),
  'electric-lespaul-bridge':source('Les Paul · 琴桥','lespaul','bridge',5.045004828922913)
});
export const sourcesForModel=model=>Object.entries(ELECTRIC_SOURCE_INFO).filter(([,value])=>value.model===model);
export function sourceForModel(model,current,available=()=>true){
  const options=sourcesForModel(model).filter(([id])=>available(id));
  return options.find(([,value])=>value.pickup===ELECTRIC_SOURCE_INFO[current]?.pickup)?.[0]??options[0]?.[0]??null;
}

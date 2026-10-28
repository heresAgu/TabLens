# 用户 SF2 独立试听

依次运行 `node experiments/sf2-audition/render.mjs`、`python experiments/sf2-audition/native.py --sf2 "音源路径"` 和 `python experiments/sf2-audition/finalize.py`。便携 FluidSynth 2.6.1 放在忽略的 `experiments/.runtime/sf2-audition/tools/` 中，使用官方 win64 发布包并校验 SHA256；不安装系统驱动。

输出和许可副本均在 `experiments/.runtime/sf2-audition/`，打开其中的 `试听.html`。A 为原生 SF2、B 增加20个 MIDI 力度单位、C 为应用的清音对照。A/B 保留原生力度分区及松弦包络；关闭额外混响与合唱。三版共用演奏计划，每版仅一次全局响度调整，不改应用和原始音源。

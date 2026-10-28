# 琴型与拾音位置对比

独立试听，不改动正式应用或用户原音源。A 为已接入的 Telecaster 琴颈；B 为 Telecaster 琴桥；C / D 为 Les Paul 琴颈 / 琴桥。只按原库明确标明的琴型与位置命名，不推断具体线圈型号。

```powershell
python experiments/pickup-audition/render.py --soundfonts "electric-guitar-soundfonts-1.1.0目录"
node experiments/pickup-audition/render.mjs
python experiments/pickup-audition/render.py --finalize
node experiments/pickup-audition/verify.mjs
```

依赖先前准备的 FluidSynth、`guitar-source-audition/sources.json` 演奏计划及 `clean-amp-audition/render-metrics.json` 中的输入参考；Python 需 NumPy、imageio-ffmpeg，浏览器渲染需本项目 Playwright / Chrome。

输出到 Git 忽略的 `experiments/.runtime/pickup-audition/试听.html`。清音、轻过载、原音三种处理，各含单音、分解、独奏三段。所有源保留原生力度分区和包络；同弦新音仅短淡出前音，互不影响的其他弦可继续发声。音箱直接导入应用的 `electric-studio.js` 和原英式箱体，不复制另一套 DSP。

先用每音源一个固定输入增益匹配整套演奏，再为每音源 / 场景使用一个整套试听增益，保留各段和各音之间的起伏。没有逐音归一化、降噪、合唱、混响或回声；不是硬件电压校准，不能据此比较真实拾音器输出电压。比较的是整套琴与采样，不能将所有差别归因于拾音器。

原音源 Gary Campion / FlameStudios，GPL-3.0，来源、原文件 SHA256 和授权副本只保存在本机实验输出。没有向 Git 添加音源和音频。

# NAM 音箱模型实验

独立试听，不修改应用。目标是比较不同设备采集模型能否扩大基础音色范围；不再把揉弦、压缩或回音混入音箱对比。

1. `python experiments/nam-amps/prepare.py` 下载固定版本的浏览器引擎与四个社区模型至忽略目录。
2. `node experiments/nam-amps/bench.mjs` 检查模型兼容性及 WASM 处理速度。
3. `node experiments/nam-amps/render.mjs` 静音验证真实 AudioWorklet，并以相同直录演奏导出对比。
4. `python experiments/nam-amps/finalize.py` 匹配整版响度，生成 `experiments/.runtime/nam-amps/试听.html`。

`node experiments/nam-amps/check-browser.mjs` 检查本地文件播放、同位置切换、独占播放和总音量。

## 收尖、驱动与空间的独立对比

用户反馈 C／D／E 偏尖后，新增 `refine-render.mjs`、`refine-finalize.py` 和 `check-refined.mjs`，依次运行即可生成并验证 `experiments/.runtime/nam-amps/refined/试听.html`。第一轮 NAM 支路未包含原版音箱的后级均衡与高频削减；本轮保留原始结果，再分别比较收尖、降低 6 dB 输入、另一箱体。A／B 不改音色，继续作为参考。

空间效果为独立开关，使用上一轮的低量并行回音与短混响；直接声增益不改变，开启后不重新归一化。各音色只按完整干版计算一个增益，用于全部片段及开关两种状态。检查原始结果逐样本一致、空间关闭时直接声不变、相对高频能量下降和导出尾音。频谱指标仅辅助定位，不能代替试听。[Celestion 对拾音位置与箱体选择的说明](https://www.celestionplus.com/news/crafting-your-guitar-tone-the-importance-of-microphone-positions/)支持优先选择合适基础音色，再少量后处理的路线。

A 为应用现有轻过载 55／明亮度 50；B 为 JVM Clean；C 为 Bugera 333 Crunch；D 为 JVM OD1 Green；E 为 Bugera 6262 Lead。设备名称和无箱体标注来自采集者，不宣称独立验证设备或复刻具体歌曲。所有版本使用相同演奏和 British 4×12 箱体；未增加揉弦、回音、混响或噪声门。一个整体增益用于每个版本的全部片段，不逐音调整；末音保留自然衰减。

运行库：[TONE3000 NAM WASM](https://github.com/tone-3000/neural-amp-modeler-wasm) 2.0.1，核对 npm SHA-512；包内声明 ISC，仓库许可 MIT，均保留原件。底层 [NAM Core](https://github.com/sdatkinson/NeuralAmpModelerCore) 为 MIT。模型来自 [pelennor2170/NAM_models](https://github.com/pelennor2170/NAM_models)，仓库声明 GPL-3.0；下载时保存 GPL、模型 SHA-256 与来源。资源仅作本机实验，未加入应用安装器或公开资源包。

本轮旧模型未包含采样率和输入电平标定信息：按 NAM 旧模型惯例使用 48 kHz，相同输入增益为 1；结果不能当作实际设备增益旋钮的校准。一次简短工作线程出声检查与处理速度测试也不等于长期播放无卡顿；正式接入前仍需验证暂停、尾音、切换、持续负载和不同采样率。采集模型通常对应固定设置，后续应采用“模型预设 + 输入增益 + 均衡 + 箱体”，不能把前后级均衡标成原机旋钮。

# 吉他音源独立试听

清晰度诊断另运行 `node experiments/guitar-banks/clarity.mjs` 和 `python experiments/guitar-banks/clarity.py`，打开输出目录下 `clarity/试听.html`。分别比较民谣的少量 EQ／更明亮的录音层，以及电吉他的明亮度／绕过箱体；后者仅作诊断。各版共享演奏计划，每版只用一个固定响度补偿，不改主应用或原始录音。

此实验复用当前 `timeline`、`voicePlan` 与采样发声实现。只新增实验脚本；不修改网页、正式采样和用户乐谱。

在项目根目录依次运行：

```text
node experiments/guitar-banks/score.mjs --write
python experiments/guitar-banks/prepare.py
node experiments/guitar-banks/render.mjs
python experiments/guitar-banks/finalize.py
```

需要现有 Python 依赖、Node、Playwright 与本机 Chrome。`TABLENS_CHROME` 可指定 Chrome 路径。录音、下载记录、原始授权、渲染中间文件和试听 WAV 都写入已忽略的 `experiments/.runtime/guitar-banks/`。最后打开该目录中的 `试听.html`。

- A：当前吉他音源，保留网页现有的上扫轻奏混合。
- B：[Meta Steel Guitar](https://github.com/facebookincubator/Meta-open-sound/tree/main/systems/instruments/meta-steel-guitar)。本轮下载官方 OGG 试听版，按弦、音高匹配三个真实力度层。每个组合只有一份录音。正式采用前应验证 24-bit/48 kHz WAV 原版。
- C：[FreePats FSBS Clean](https://github.com/freepats/electric-guitar-FSBS-clean)。无损 FLAC，遵照该库 SFZ 的键位与力度映射，按固定顺序交替使用四份录音。部分高音只有一档真实力度；并非所有音高都有每根弦的对应录音。保留 `sourceMidi` 和 `recordedString`，不把移调采样伪装成实际弦品录音。

B、C 均为 CC0，本轮只下载所需录音，授权原文保存在输出目录。采样清单与 SHA-256 记录可核查实际来源。

三种音源使用相同原创片段：单音、分解和弦、连续扫弦、击勾弦/滑弦/推弦、轻中重力度。现有技巧算法仅用于初步兼容试听，不代表真实技巧录音。B/C 的起音只做保守静音对齐；对音高已知、周期估计稳定的录音校准轻微音准偏差。不沿用针对旧采样调好的上扫叠层，也不增加混响、音箱模拟或降噪。每套只应用一个固定音量补偿，不单独归一化每个音，防止抹掉力度层次；采用门控 RMS 大致匹配响度，不宣称达到 LUFS 匹配。

`render.mjs` 在临时本地服务中仅替换采样器的清单地址与解码入口，复用发声及技巧处理；这些改动仅存在于试听模块的内存副本中。试听期间新音源采用其自身的力度层和重复采样。输出指标会检查非有限值、空音频和削波，但最终音色仍由人工试听决定。

## 民谣快扫延音实验

在首轮素材与输出保留的情况下，运行：

```text
node experiments/guitar-banks/render.mjs --sustain=original
node experiments/guitar-banks/render.mjs --sustain=join
node experiments/guitar-banks/render.mjs --sustain=body
python experiments/guitar-banks/sustain.py
```

打开输出目录的 `民谣延音试听.html`。B1 是上一轮 B 的同段原版；B2 只在快扫的同弦同音接续处让旧音保持到触弦，再淡出 45 毫秒；B3 还在轻奏快扫起音后抬高琴身部分，最大约 3.8 dB，随后回到正常增益。换音时不叠留旧音，不循环采样，不加混响，不修改节奏或已有力度。三版沿用同一音量补偿，便于检查起音不变时的衔接与延音差异。

打包时检查 B1 与首轮渲染一致、首个拨弦起音一致、连接仅涉及同音且不超过 45 毫秒、输出无削波。原有 A/B/C 文件和正式应用均不改动。

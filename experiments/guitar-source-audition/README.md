# 新电吉他音源独立试听

运行 `render.py --karoryfer "Black And Green目录" --soundfonts "electric-guitar-soundfonts目录"`，再运行 `finalize.py`。输出位于被 Git 忽略的 `experiments/.runtime/guitar-source-audition/`，打开其中的 `试听.html`。

沿用上一轮 `sf2-audition/performance.json` 的单音、分解、扫弦与独奏计划。A 原样采用上次中等拨弦；B/C 为 Green/Black twang；D–H 为五个 SF3 Standard 预设。新库使用中等 MIDI 力度（基础74，保留演奏起伏），不外加音箱、均衡或空间效果。每个版本仅一次全局响度匹配，不逐音拉平。

SF3 使用之前准备的便携 FluidSynth 2.6.1。SFZ 使用 [sfizz 1.2.3 官方 win64 包](https://github.com/sfztools/sfizz/releases/tag/1.2.3)，放入输出目录的 `tools/`，压缩包 SHA256 为 `7431cbe9b7f2e71a9ff4b12fbbe82c766dbf75b1eedecca627e7506cb06a9fcc`。保留原始 SFZ 区域、包络与松弦采样，仅在内存中把负向弯音映射改为向下，以适配双向揉弦。未安装 Sforzando，不包含其专用界面；各弦分别渲染后相加，避免弯音影响其他弦。

不修改原音源或应用。来源、音频指标与许可副本随实验保存在输出目录中；不向 Git 加入音源或试听产物。

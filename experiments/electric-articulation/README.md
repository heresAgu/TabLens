# 电吉他延音对比

独立试听实验，不修改主应用。原创短句，非已发行歌曲转录。

- A：现有自然延音；B：现有按时值止音。
- 同一采样、音箱（轻过载 55 / 明亮度 50）、起音、力度与音量；仅止音规则不同。
- 检查换弦、休止、完整长音，以及击勾弦、滑弦和同时弹。
- 需要已安装电吉他直出采样及音箱资源、Chrome、Playwright、Python 和 NumPy。
- 运行本目录的 `render.mjs`，再运行 `finalize.py`；打开 `experiments/.runtime/electric-articulation/试听.html`。
- 导出只施加统一的防削波音量及片段结尾淡出，不分别归一化 A/B，也不在音符间额外门限处理。
- 末音收尾对比：运行 `render.mjs --ending` 后运行 `finalize_ending.py`，打开输出下 `ending/试听.html`。新增 C 只给最后一个发声位置设置自然延音，导出完整录音衰减，不增加中间延音、不在末音后硬截断。

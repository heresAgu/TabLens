# TabLens 独立调音实验台

用于验证电吉他音色的可调范围：同一段直接输入演奏，实时调整音箱、箱体、均衡及空间效果。当前与正式应用独立。

## 打开

双击 `experiments/.runtime/tone-lab/调音实验台.html`。页面使用本地嵌入音频，不需要服务或 API。运行数据已由项目 `.gitignore` 排除。

A/B 分别记住音色和音源，切换保持乐句进度；保存的音色保留在当前浏览器，也可导出 `.tone-lab.json` 并重新导入。该文件是实验参数，不是乐谱。

## 重建与验证

在项目根目录运行 `python experiments/tone-lab/build.py` 重建页面及音频，再运行 `node experiments/tone-lab/verify.mjs` 验证。重建依赖此前 `guitar-source-audition`、`sf2-audition`、`clean-amp-audition` 的本机材料和用户提供的音源；需要 NumPy、imageio-ffmpeg、FluidSynth，浏览器测试使用 Playwright 和 Chrome。

## 声音处理

- F：Telecaster 琴颈 Direct In，原生 FluidSynth 演奏；被同弦新音替换的旧音单独淡出 8 ms，不削弱新音起音，保留推弦和揉弦曲线。
- C：Karoryfer Black/Hofner，复用此前 sfizz 原生演奏作为另一种琴的参照，未声称已应用 SF3 的淡出调度。
- 通用数字音箱沿用已有清音／轻过载／摇滚的放大级；箱体独立。不是固定 NAM 快照，也不是特定品牌电路的完整复刻。
- 失真前输入增益与固定响度补偿按分贝平滑变化，试听音量位于处理链末尾。所有音色共用 +6 dB 试听基准，不逐音归一化。
- 并行合唱、滤波反馈延迟、确定性房间混响；输出峰值显示及接近上限时的保护。
- 自动化验证覆盖 48 组音源／乐句／预设、完整绕过、音量与失真的分离、动态失真切换、保存恢复、导入校验及界面尺寸。

音源和箱体仅用于本机实验；来源许可保存在运行目录 `licenses/`，当前没有新增正式应用预设或改写乐谱格式。
